//! The main window's position and size, kept on this computer only.
//!
//! `windowState` lives in the local `settings.json`, next to `explorerSession`.
//! It is not part of the portable settings file, so another computer does not
//! inherit this screen.

use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{
    AppHandle, PhysicalPosition, PhysicalSize, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    Wry,
};

const KEY: &str = "windowState";
const MIN_WIDTH: u32 = 900;
const MIN_HEIGHT: u32 = 560;
/// How much of the window must still sit on a monitor to count as the same screen.
const TITLE_BAR: i32 = 48;
/// Windows parks a minimized window at this position.
const MINIMIZED_SENTINEL: i32 = -32_000;
const MAX_SIDE: u32 = 16_384;
const ABSURD_DISTANCE: i32 = 100_000;
/// A maximized client area can differ from the monitor by a few pixels.
const MONITOR_SLOP: u32 = 16;
const SAVE_AFTER: Duration = Duration::from_millis(400);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowPlace {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    #[serde(default)]
    maximized: bool,
}

impl WindowPlace {
    const fn empty() -> Self {
        Self {
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            maximized: false,
        }
    }
}

/// A monitor rectangle in physical pixels. `x` may be negative.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Screen {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

/// Where the main window should open. A missing monitor recenters on `primary`.
fn decide(saved: WindowPlace, primary: Screen, monitors: &[Screen]) -> WindowPlace {
    if lands_on_a_monitor(&saved, monitors) {
        return WindowPlace {
            x: saved.x,
            y: saved.y,
            width: saved.width.max(MIN_WIDTH),
            height: saved.height.max(MIN_HEIGHT),
            maximized: saved.maximized,
        };
    }
    let (width, height) = fit_on(saved, &primary);
    WindowPlace {
        x: primary.x + (primary.width as i32 - width as i32) / 2,
        y: primary.y + (primary.height as i32 - height as i32) / 2,
        width,
        height,
        maximized: false,
    }
}

struct Sample {
    position: Option<(i32, i32)>,
    size: Option<(u32, u32)>,
    minimized: bool,
    maximized: bool,
    monitors: Vec<Screen>,
}

/// Folds a live window reading onto the last restored bounds.
///
/// A maximized or minimized window must not replace those bounds: Windows
/// reports the monitor-sized frame, or the off-screen minimized position.
fn reconcile(previous: WindowPlace, sample: &Sample) -> WindowPlace {
    let (Some((x, y)), Some((width, height))) = (sample.position, sample.size) else {
        return previous;
    };
    if sample.minimized || minimized_position(x, y) {
        return previous;
    }
    if sample.maximized || covers_monitor(width, height, &sample.monitors) {
        let mut place = previous;
        place.maximized = true;
        return place;
    }
    WindowPlace {
        x,
        y,
        width,
        height,
        maximized: false,
    }
}

fn lands_on_a_monitor(place: &WindowPlace, monitors: &[Screen]) -> bool {
    usable_position(place)
        && usable_size(place.width, place.height)
        && monitors.iter().any(|screen| overlaps(place, screen))
}

fn overlaps(place: &WindowPlace, screen: &Screen) -> bool {
    overlap_span(place.x, place.width, screen.x, screen.width) >= TITLE_BAR
        && overlap_span(place.y, place.height, screen.y, screen.height) >= TITLE_BAR
}

fn overlap_span(origin: i32, length: u32, screen_origin: i32, screen_length: u32) -> i32 {
    let start = origin.max(screen_origin);
    let end = origin
        .saturating_add(length as i32)
        .min(screen_origin.saturating_add(screen_length as i32));
    end.saturating_sub(start)
}

fn covers_monitor(width: u32, height: u32, monitors: &[Screen]) -> bool {
    monitors.iter().any(|screen| {
        screen.width > 0
            && screen.height > 0
            && width.abs_diff(screen.width) <= MONITOR_SLOP
            && height.abs_diff(screen.height) <= MONITOR_SLOP
    })
}

fn usable_position(place: &WindowPlace) -> bool {
    !minimized_position(place.x, place.y)
        && place.x.abs() <= ABSURD_DISTANCE
        && place.y.abs() <= ABSURD_DISTANCE
}

fn minimized_position(x: i32, y: i32) -> bool {
    x <= MINIMIZED_SENTINEL || y <= MINIMIZED_SENTINEL
}

fn usable_size(width: u32, height: u32) -> bool {
    width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE
}

fn savable(place: &WindowPlace) -> bool {
    usable_position(place) && usable_size(place.width, place.height)
}

fn fit_on(saved: WindowPlace, screen: &Screen) -> (u32, u32) {
    let (width, height) = if usable_size(saved.width, saved.height) {
        (saved.width, saved.height)
    } else {
        (MIN_WIDTH, MIN_HEIGHT)
    };
    (
        clamp_axis(width, MIN_WIDTH, screen.width.max(1)),
        clamp_axis(height, MIN_HEIGHT, screen.height.max(1)),
    )
}

fn clamp_axis(value: u32, min: u32, max: u32) -> u32 {
    let floor = min.min(max);
    value.clamp(floor, max.max(floor))
}

fn place_from_json(value: &Value) -> Option<WindowPlace> {
    serde_json::from_value(value.clone()).ok()
}

fn read_place(app: &AppHandle) -> Option<WindowPlace> {
    place_from_json(&crate::app_settings::read_local_value(app, KEY)?)
}

fn write_place(app: &AppHandle, place: &WindowPlace) -> Result<(), String> {
    let value = serde_json::to_value(place).map_err(|error| error.to_string())?;
    crate::app_settings::write_machine_value(app, KEY, value)
}

fn work_screen(monitor: &tauri::Monitor) -> Screen {
    let area = monitor.work_area();
    if area.size.width == 0 || area.size.height == 0 {
        return Screen {
            x: monitor.position().x,
            y: monitor.position().y,
            width: monitor.size().width,
            height: monitor.size().height,
        };
    }
    Screen {
        x: area.position.x,
        y: area.position.y,
        width: area.size.width,
        height: area.size.height,
    }
}

fn monitor_sizes(window: &WebviewWindow) -> Vec<Screen> {
    let Ok(monitors) = window.available_monitors() else {
        return Vec::new();
    };
    let mut sizes = Vec::with_capacity(monitors.len() * 2);
    for monitor in &monitors {
        sizes.push(Screen {
            x: monitor.position().x,
            y: monitor.position().y,
            width: monitor.size().width,
            height: monitor.size().height,
        });
        sizes.push(work_screen(monitor));
    }
    sizes
}

fn sample(window: &WebviewWindow) -> Sample {
    Sample {
        position: window
            .outer_position()
            .ok()
            .map(|position| (position.x, position.y)),
        size: window
            .inner_size()
            .ok()
            .map(|size| (size.width, size.height)),
        minimized: window.is_minimized().unwrap_or(false),
        maximized: window.is_maximized().unwrap_or(false),
        monitors: monitor_sizes(window),
    }
}

/// The saved place, checked against the monitors connected now, and the scale of the one it is on.
///
/// Needs no window, so the main window can be created in place instead of moved there.
pub fn opening(app: &AppHandle) -> Option<(WindowPlace, f64)> {
    let saved = read_place(app)?;
    let monitors: Vec<(Screen, f64)> = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|monitor| (work_screen(monitor), monitor.scale_factor()))
        .collect();
    let screens: Vec<Screen> = monitors.iter().map(|(screen, _)| *screen).collect();
    let primary = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|monitor| work_screen(&monitor))
        .or_else(|| screens.first().copied())?;
    let place = decide(saved, primary, &screens);
    let scale = scale_at(&place, &monitors);
    Some((place, scale))
}

/// The scale of the monitor that holds most of `place`.
fn scale_at(place: &WindowPlace, monitors: &[(Screen, f64)]) -> f64 {
    let area = |screen: &Screen| {
        let width = overlap_span(place.x, place.width, screen.x, screen.width).max(0);
        let height = overlap_span(place.y, place.height, screen.y, screen.height).max(0);
        i64::from(width) * i64::from(height)
    };
    monitors
        .iter()
        .max_by_key(|(screen, _)| area(screen))
        .map(|(_, scale)| *scale)
        .filter(|scale| *scale > 0.0)
        .unwrap_or(1.0)
}

/// Gives the builder the saved bounds. It takes logical pixels.
pub fn place_builder<'a>(
    builder: WebviewWindowBuilder<'a, Wry, AppHandle>,
    place: &WindowPlace,
    scale: f64,
) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    builder
        .position(f64::from(place.x) / scale, f64::from(place.y) / scale)
        .inner_size(
            f64::from(place.width) / scale,
            f64::from(place.height) / scale,
        )
        .maximized(place.maximized)
}

/// Corrects a window that opened a little off its saved bounds. With monitors at
/// different scales, one logical position can match more than one of them.
///
/// The window has been on screen for a moment by now, so with one scale, where it
/// cannot be off, it stays wherever the user has put it.
pub fn settle(window: &WebviewWindow, place: &WindowPlace) {
    let monitors = window.available_monitors().unwrap_or_default();
    let one_scale = monitors
        .windows(2)
        .all(|pair| pair[0].scale_factor() == pair[1].scale_factor());
    if place.maximized || one_scale {
        return;
    }
    let position = PhysicalPosition::new(place.x, place.y);
    if window.outer_position().is_ok_and(|now| now != position) {
        let _ = window.set_position(position);
    }
    let size = PhysicalSize::new(place.width, place.height);
    if window.inner_size().is_ok_and(|now| now != size) {
        let _ = window.set_size(size);
    }
}

struct Memo {
    place: WindowPlace,
    generation: u64,
    sleeping: bool,
}

struct Saver {
    app: AppHandle,
    window: WebviewWindow,
    memo: Mutex<Memo>,
    wake: Condvar,
}

impl Saver {
    fn lock(&self) -> MutexGuard<'_, Memo> {
        self.memo.lock().unwrap_or_else(|error| error.into_inner())
    }

    fn on_event(self: &Arc<Self>, event: &WindowEvent) {
        match event {
            WindowEvent::Moved(position) if minimized_position(position.x, position.y) => {}
            WindowEvent::Moved(_) | WindowEvent::Resized(_) => self.poke(),
            WindowEvent::CloseRequested { .. } => self.flush(),
            _ => {}
        }
    }

    fn poke(self: &Arc<Self>) {
        let mut memo = self.lock();
        memo.generation = memo.generation.wrapping_add(1);
        if memo.sleeping {
            self.wake.notify_one();
            return;
        }
        memo.sleeping = true;
        let saver = Arc::clone(self);
        let spawned = std::thread::Builder::new()
            .name("window-place".into())
            .spawn(move || saver.run())
            .is_ok();
        if !spawned {
            memo.sleeping = false;
        }
    }

    fn run(&self) {
        let mut guard = self.lock();
        loop {
            if !guard.sleeping {
                return;
            }
            let generation = guard.generation;
            let waited = self.wake.wait_timeout(guard, SAVE_AFTER);
            let (next, result) = match waited {
                Ok(pair) => pair,
                Err(poisoned) => poisoned.into_inner(),
            };
            guard = next;
            if !guard.sleeping {
                return;
            }
            if guard.generation != generation || !result.timed_out() {
                continue;
            }
            drop(guard);
            let sample = sample(&self.window);
            guard = self.lock();
            if !guard.sleeping || guard.generation != generation {
                continue;
            }
            let next = reconcile(guard.place, &sample);
            let changed = next != guard.place;
            guard.place = next;
            guard.sleeping = false;
            if changed && savable(&next) {
                self.persist(&next);
            }
            return;
        }
    }

    fn flush(&self) {
        {
            let mut memo = self.lock();
            memo.generation = memo.generation.wrapping_add(1);
            memo.sleeping = false;
            self.wake.notify_all();
        }
        let sample = sample(&self.window);
        let mut memo = self.lock();
        let next = reconcile(memo.place, &sample);
        memo.place = next;
        if savable(&next) {
            self.persist(&next);
        }
    }

    fn persist(&self, place: &WindowPlace) {
        if let Err(error) = write_place(&self.app, place) {
            eprintln!("ce-file-explorer couldn't save the window place: {error}");
        }
    }
}

/// Remembers the main window until it closes. `seed` is the place just restored.
pub fn watch(app: &AppHandle, window: &WebviewWindow, seed: Option<WindowPlace>) {
    let place = seed.unwrap_or_else(|| {
        let captured = reconcile(WindowPlace::empty(), &sample(window));
        if savable(&captured) {
            captured
        } else {
            WindowPlace::empty()
        }
    });
    let saver = Arc::new(Saver {
        app: app.clone(),
        window: window.clone(),
        memo: Mutex::new(Memo {
            place,
            generation: 0,
            sleeping: false,
        }),
        wake: Condvar::new(),
    });
    let listener = Arc::clone(&saver);
    window.on_window_event(move |event| listener.on_event(event));
}

#[cfg(test)]
mod tests {
    use super::{
        MIN_HEIGHT, MIN_WIDTH, Sample, Screen, WindowPlace, covers_monitor, decide,
        place_from_json, reconcile, scale_at,
    };
    use serde_json::json;

    fn primary() -> Screen {
        Screen {
            x: 0,
            y: 0,
            width: 1920,
            height: 1080,
        }
    }

    fn side() -> Screen {
        Screen {
            x: -1920,
            y: 0,
            width: 1920,
            height: 1080,
        }
    }

    fn place(x: i32, y: i32, width: u32, height: u32, maximized: bool) -> WindowPlace {
        WindowPlace {
            x,
            y,
            width,
            height,
            maximized,
        }
    }

    #[test]
    fn second_monitor_is_kept() {
        let saved = place(-1280, 80, 1600, 1000, false);
        let restored = decide(saved, primary(), &[primary(), side()]);
        assert_eq!(restored, saved);
    }

    #[test]
    fn the_scale_comes_from_the_monitor_holding_most_of_the_window() {
        let monitors = [(primary(), 1.0), (side(), 1.5)];
        assert_eq!(
            scale_at(&place(-1500, 80, 1600, 1000, false), &monitors),
            1.5
        );
        assert_eq!(
            scale_at(&place(-100, 80, 1600, 1000, false), &monitors),
            1.0
        );
        assert_eq!(scale_at(&place(0, 0, 900, 560, false), &[]), 1.0);
    }

    #[test]
    fn missing_monitor_centers_on_the_primary() {
        let saved = place(4000, 80, 1600, 1000, true);
        let restored = decide(saved, primary(), &[primary()]);
        assert_eq!(restored, place(160, 40, 1600, 1000, false));
    }

    #[test]
    fn minimized_position_is_rejected() {
        let saved = place(-32000, -32000, 1440, 900, true);
        let restored = decide(saved, primary(), &[primary()]);
        assert_eq!(restored, place(240, 90, 1440, 900, false));
    }

    #[test]
    fn tiny_size_is_clamped() {
        let saved = place(100, 80, 100, 100, false);
        let restored = decide(saved, primary(), &[primary()]);
        assert_eq!(restored, place(100, 80, MIN_WIDTH, MIN_HEIGHT, false));
    }

    #[test]
    fn a_huge_window_is_clamped_to_the_primary() {
        let saved = place(5000, 80, 3000, 2000, false);
        let restored = decide(saved, primary(), &[primary()]);
        assert_eq!(restored, place(0, 0, 1920, 1080, false));
    }

    #[test]
    fn a_sliver_off_the_screen_is_recentered() {
        let saved = place(1873, 80, 1600, 1000, false);
        let restored = decide(saved, primary(), &[primary()]);
        assert_eq!(restored.x, 160);
        assert!(!restored.maximized);
    }

    #[test]
    fn maximized_on_the_same_screen_is_kept() {
        let saved = place(-1600, 40, 1400, 900, true);
        let restored = decide(saved, primary(), &[primary(), side()]);
        assert_eq!(restored, saved);
    }

    #[test]
    fn a_bad_place_is_ignored() {
        assert!(place_from_json(&json!("nope")).is_none());
        assert!(place_from_json(&json!({"x": 1, "y": 2})).is_none());
    }

    #[test]
    fn a_place_without_maximized_stays_restored() {
        let loaded =
            place_from_json(&json!({"x": 10, "y": 20, "width": 1440, "height": 900})).unwrap();
        assert_eq!(loaded, place(10, 20, 1440, 900, false));
    }

    #[test]
    fn a_monitor_sized_frame_does_not_replace_the_restored_bounds() {
        let previous = place(40, 50, 1440, 900, false);
        let sample = Sample {
            position: Some((0, 0)),
            size: Some((1920, 1080)),
            minimized: false,
            maximized: false,
            monitors: vec![primary()],
        };
        assert!(covers_monitor(1920, 1080, &[primary()]));
        assert_eq!(reconcile(previous, &sample), place(40, 50, 1440, 900, true));
    }

    #[test]
    fn a_minimized_reading_keeps_the_previous_place() {
        let previous = place(40, 50, 1440, 900, true);
        let sample = Sample {
            position: Some((-32000, -32000)),
            size: Some((160, 28)),
            minimized: true,
            maximized: false,
            monitors: vec![primary()],
        };
        assert_eq!(reconcile(previous, &sample), previous);
    }

    #[test]
    fn a_restored_reading_stores_the_new_bounds() {
        let previous = place(40, 50, 1440, 900, true);
        let sample = Sample {
            position: Some((80, 90)),
            size: Some((1500, 960)),
            minimized: false,
            maximized: false,
            monitors: vec![primary()],
        };
        assert_eq!(
            reconcile(previous, &sample),
            place(80, 90, 1500, 960, false)
        );
    }
}
