use std::io::{BufReader, Read};

#[derive(Debug, PartialEq)]
pub enum Update<'a> {
    Totals(u64, u64),
    Started,
    Progress(u8, u64, &'a str),
}

fn totals(line: &str) -> Option<(u64, u64)> {
    let (counts, size) = line.rsplit_once(" file")?;
    let files = counts.split_whitespace().last()?.parse().ok()?;
    let bytes = size
        .split_once(", ")?
        .1
        .split_once(" bytes")?
        .0
        .parse()
        .ok()?;
    Some((files, bytes))
}

pub fn parse(stdout: impl Read, mut send: impl FnMut(Update<'_>)) {
    let mut line = Vec::new();
    let mut started = false;
    let mut files = 0;
    let mut percent = 0;
    // 7-Zip redraws progress with backspaces or carriage returns. Emit at
    // the percent sign so we don't wait for the next redraw to show it.
    for byte in BufReader::new(stdout)
        .bytes()
        .map_while(Result::ok)
        .chain([b'\n'])
    {
        if !matches!(byte, b'\r' | b'\n' | 8) {
            if started
                && byte == b'%'
                && let Ok(n) = String::from_utf8_lossy(&line).trim().parse::<u8>()
                && n <= 100
            {
                percent = n;
                send(Update::Progress(n, files, ""));
            }
            line.push(byte);
            continue;
        }
        if line.is_empty() {
            continue;
        }
        let text = String::from_utf8_lossy(&line);
        let text = text.trim();
        if !started {
            if text.starts_with("Creating archive:") || text.starts_with("Add new data") {
                started = true;
                send(Update::Started);
            } else if let Some((count, bytes)) = totals(text) {
                send(Update::Totals(count, bytes));
            }
        } else if let Some(name) = text.strip_prefix("+ ") {
            send(Update::Progress(percent, files, name));
        } else if let Some((_, tail)) = text.split_once('%') {
            if let Some(count) = tail.split_whitespace().next().and_then(|s| s.parse().ok()) {
                files = count;
            }
            let name = tail.split_once(" + ").map_or("", |(_, name)| name);
            send(Update::Progress(percent, files, name));
        }
        line.clear();
    }
}

#[test]
fn scan_counts() {
    assert_eq!(
        totals("2 folders, 143 files, 10947904 bytes (10 MiB)"),
        Some((143, 10947904))
    );
    assert_eq!(totals("1 file, 10 bytes (1 KiB)"), Some((1, 10)));
    assert_eq!(totals("Archive size: 50 bytes"), None);
}

#[test]
fn reads_redraws_and_unicode_names() {
    let log = "2 files, 1000 bytes\r\nCreating archive: sample.zip\r\n+ 音楽.mp3\r\n  1%\x08\x08\x08 12% 1";
    let mut updates = Vec::new();
    parse(log.as_bytes(), |update| updates.push(format!("{update:?}")));
    assert_eq!(updates[0], "Totals(2, 1000)");
    assert_eq!(updates[1], "Started");
    assert_eq!(updates[2], "Progress(0, 0, \"音楽.mp3\")");
    assert_eq!(updates.last().unwrap(), "Progress(12, 1, \"\")");
}
