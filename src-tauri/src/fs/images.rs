//! Quick image conversion and resizing powered by the `image` crate.

use std::fs::File;
use std::io::BufWriter;
use std::path::Path;

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{GenericImageView, ImageFormat};
use serde::{Deserialize, Serialize};

use super::list::normalize_path;
use super::ops::free_name;
use crate::storage::walk;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageTransformRequest {
    pub paths: Vec<String>,
    pub format: String,
    #[serde(default)]
    pub max_width: Option<u32>,
    #[serde(default)]
    pub max_height: Option<u32>,
    #[serde(default)]
    pub scale_percent: Option<u32>,
    #[serde(default)]
    pub quality: Option<u8>,
    #[serde(default)]
    pub overwrite: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageTransformFailed {
    pub path: String,
    pub reason: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageTransformResult {
    pub created: Vec<String>,
    pub failed: Vec<ImageTransformFailed>,
}

/// Reads an image's `(width, height)` from its header without decoding pixels.
pub fn dimensions(path: &str) -> Option<(u32, u32)> {
    image::image_dimensions(walk::long_path(path)).ok()
}

pub fn save_png_copy(path: &str, encoded: &str) -> Result<(), String> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    use std::io::Write;

    if !path.to_ascii_lowercase().ends_with(".png") {
        return Err("Choose a .png file name.".into());
    }
    let bytes = STANDARD.decode(encoded).map_err(|err| err.to_string())?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Unable to encode the image as PNG.".into());
    }
    let target = walk::long_path(path);
    let mut file = File::create_new(&target).map_err(|err| match err.kind() {
        std::io::ErrorKind::AlreadyExists => "Choose a new name for the image copy.".into(),
        _ => err.to_string(),
    })?;
    if let Err(err) = file.write_all(&bytes) {
        drop(file);
        let _ = std::fs::remove_file(target);
        return Err(err.to_string());
    }
    Ok(())
}

pub fn transform(req: ImageTransformRequest) -> ImageTransformResult {
    let mut created = Vec::new();
    let mut failed = Vec::new();
    for raw in &req.paths {
        let normalized = normalize_path(raw);
        match transform_one(&normalized, &req) {
            Ok(out_path) => created.push(out_path),
            Err(reason) => failed.push(ImageTransformFailed {
                path: normalized,
                reason,
            }),
        }
    }
    ImageTransformResult { created, failed }
}

fn target_format(req_format: &str, path: &Path) -> Result<(ImageFormat, String), String> {
    let fmt = req_format.trim().to_ascii_lowercase();
    match fmt.as_str() {
        "png" => Ok((ImageFormat::Png, "png".into())),
        "jpg" | "jpeg" => Ok((ImageFormat::Jpeg, "jpg".into())),
        "webp" => Ok((ImageFormat::WebP, "webp".into())),
        "keep" | "" => {
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let parsed = ImageFormat::from_extension(&ext)
                .ok_or_else(|| format!("Unsupported image format: .{ext}"))?;
            Ok((parsed, ext))
        }
        other => Err(format!("Unsupported output format: {other}")),
    }
}

fn transform_one(path: &str, req: &ImageTransformRequest) -> Result<String, String> {
    let src_path = Path::new(path);
    let parent = src_path
        .parent()
        .ok_or_else(|| "File has no parent folder.".to_string())?
        .to_string_lossy()
        .to_string();
    let stem = src_path
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("image");
    let (format, ext) = target_format(&req.format, src_path)?;

    let mut img =
        image::open(walk::long_path(path)).map_err(|err| format!("Couldn't open image: {err}"))?;
    let (orig_w, orig_h) = img.dimensions();

    if let Some(pct) = req.scale_percent {
        let pct = pct.clamp(1, 400);
        if pct != 100 {
            let target_w = ((orig_w as f64) * (pct as f64) / 100.0).round().max(1.0) as u32;
            let target_h = ((orig_h as f64) * (pct as f64) / 100.0).round().max(1.0) as u32;
            img = img.resize_exact(target_w, target_h, FilterType::Lanczos3);
        }
    } else if req.max_width.is_some() || req.max_height.is_some() {
        let max_w = req.max_width.filter(|w| *w > 0).unwrap_or(u32::MAX);
        let max_h = req.max_height.filter(|h| *h > 0).unwrap_or(u32::MAX);
        if orig_w > max_w || orig_h > max_h {
            img = img.resize(max_w, max_h, FilterType::Lanczos3);
        }
    }

    let same_ext = src_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case(&ext))
        .unwrap_or(false);
    let resized = img.dimensions() != (orig_w, orig_h);
    let dest = if req.overwrite && same_ext {
        path.to_string()
    } else {
        let base_stem = if req.format.eq_ignore_ascii_case("keep") && resized {
            format!("{stem}_resized")
        } else {
            stem.to_string()
        };
        free_name(&parent, &format!("{base_stem}.{ext}"))
    };

    let out_long = walk::long_path(&dest);
    if format == ImageFormat::Jpeg {
        let file = File::create(&out_long).map_err(|err| err.to_string())?;
        let mut writer = BufWriter::new(file);
        let quality = req.quality.unwrap_or(88).clamp(1, 100);
        let rgb = img.to_rgb8();
        let encoder = JpegEncoder::new_with_quality(&mut writer, quality);
        rgb.write_with_encoder(encoder)
            .map_err(|err| format!("Couldn't encode JPEG: {err}"))?;
    } else {
        img.save_with_format(&out_long, format)
            .map_err(|err| format!("Couldn't save image: {err}"))?;
    }

    if req.overwrite && !same_ext {
        let _ = std::fs::remove_file(walk::long_path(path));
    }

    Ok(normalize_path(&dest))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgba};

    #[test]
    fn converts_and_resizes_png_to_jpg_and_webp() {
        let dir = std::env::temp_dir().join(format!("ce-images-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let src = dir.join("sample.png");
        let buf: ImageBuffer<Rgba<u8>, Vec<u8>> =
            ImageBuffer::from_pixel(20, 10, Rgba([20, 140, 220, 255]));
        buf.save(&src).unwrap();

        assert_eq!(dimensions(&src.to_string_lossy()), Some((20, 10)));

        let jpg_res = transform(ImageTransformRequest {
            paths: vec![src.to_string_lossy().into_owned()],
            format: "jpg".into(),
            max_width: None,
            max_height: None,
            scale_percent: Some(50),
            quality: Some(85),
            overwrite: false,
        });
        assert!(jpg_res.failed.is_empty(), "{:?}", jpg_res.failed);
        assert_eq!(jpg_res.created.len(), 1);
        assert_eq!(dimensions(&jpg_res.created[0]), Some((10, 5)));

        let webp_res = transform(ImageTransformRequest {
            paths: vec![src.to_string_lossy().into_owned()],
            format: "webp".into(),
            max_width: Some(8),
            max_height: Some(8),
            scale_percent: None,
            quality: None,
            overwrite: false,
        });
        assert!(webp_res.failed.is_empty(), "{:?}", webp_res.failed);
        assert_eq!(webp_res.created.len(), 1);
        assert_eq!(dimensions(&webp_res.created[0]), Some((8, 4)));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
