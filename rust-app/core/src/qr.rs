//! QR encoding and reading.
use qrcodegen::{QrCode, QrCodeEcc, QrSegment, Version};
use rxing::{
    BinaryBitmap, Binarizer, DecodeHints, Luma8LuminanceSource, Reader,
    common::{GlobalHistogramBinarizer, HybridBinarizer},
    qrcode::{QRCodeReader, cpp_port::QrReader},
};

pub struct Matrix(QrCode);

impl Matrix {
    /// `version` 0 picks the smallest code that fits; 1 to 40 asks for that exact size.
    pub fn encode(text: &str, robust: bool, version: u8) -> Option<Self> {
        let level = if robust { QrCodeEcc::High } else { QrCodeEcc::Low };
        let (min, max) = match version {
            0 => (Version::MIN, Version::MAX),
            1..=40 => (Version::new(version), Version::new(version)),
            _ => return None,
        };
        QrCode::encode_segments_advanced(&QrSegment::make_segments(text), level, min, max, None, false).ok().map(Self)
    }

    pub fn size(&self) -> usize {
        self.0.size() as usize
    }

    pub fn dark(&self, x: usize, y: usize) -> bool {
        self.0.get_module(x as i32, y as i32)
    }

    /// The three large corner frames are drawn separately, as whole shapes.
    pub fn in_corner(&self, x: usize, y: usize) -> bool {
        let far = self.size() - 7;
        (y < 7 && (x < 7 || x >= far)) || (y >= far && x < 7)
    }
}

/// Finds a QR code anywhere in an RGBA picture, dark on light or light on dark.
pub fn read(rgba: &[u8], width: usize) -> Option<String> {
    let height = rgba.len() / 4 / width.max(1);
    // Transparent areas count as white, as they look on a page.
    let mut luma: Vec<u8> = rgba
        .chunks_exact(4)
        .map(|p| {
            let gray = (u32::from(p[0]) * 299 + u32::from(p[1]) * 587 + u32::from(p[2]) * 114) / 1000;
            (gray * u32::from(p[3]) / 255 + 255 - u32::from(p[3])) as u8
        })
        .collect();
    read_dark(&luma, width, height).or_else(|| {
        luma.iter_mut().for_each(|gray| *gray = 255 - *gray);
        read_dark(&luma, width, height)
    })
}

/// Each attempt reads pictures the others miss: uneven light, small or blurred codes, and steep angles.
fn read_dark(luma: &[u8], width: usize, height: usize) -> Option<String> {
    let source = || Luma8LuminanceSource::new(luma.to_vec(), width as u32, height as u32).ok();
    attempt(QrReader::default(), HybridBinarizer::new(source()?))
        .or_else(|| attempt(QrReader::default(), GlobalHistogramBinarizer::new(source()?)))
        .or_else(|| attempt(QRCodeReader::new(), HybridBinarizer::new(source()?)))
}
fn attempt(mut reader: impl Reader, picture: impl Binarizer) -> Option<String> {
    let hints = DecodeHints { TryHarder: Some(true), ..Default::default() };
    let found = reader.decode_with_hints(&mut BinaryBitmap::new(picture), &hints).ok()?;
    Some(found.getText().to_owned()).filter(|text| !text.is_empty())
}

/// Brightness difference between two `#rrggbb` colours, 0 to 255.
pub fn contrast(first: &str, second: &str) -> u32 {
    let luma = |color: &str| {
        let part = |at: usize| color.get(at..at + 2).and_then(|hex| u32::from_str_radix(hex, 16).ok()).unwrap_or(0);
        (part(1) * 299 + part(3) * 587 + part(5) * 114) / 1000
    };
    luma(first).abs_diff(luma(second))
}
/// Below about a quarter of the full range, cameras struggle even when a perfect picture can be read.
pub const MIN_CONTRAST: u32 = 64;

/// What a scanned text is for, or None for plain text. Web addresses are recognised by the browser instead.
pub fn purpose(text: &str) -> Option<&'static str> {
    const TYPES: [(&str, &str); 7] = [
        ("WIFI:", "เครือข่าย Wi-Fi"),
        ("BEGIN:VCARD", "ข้อมูลติดต่อ"),
        ("BEGIN:VEVENT", "กิจกรรม"),
        ("MAILTO:", "อีเมล"),
        ("TEL:", "เบอร์โทรศัพท์"),
        ("SMSTO:", "ข้อความ SMS"),
        ("GEO:", "ตำแหน่งแผนที่"),
    ];
    let starts = |prefix: &str| text.get(..prefix.len()).is_some_and(|start| start.eq_ignore_ascii_case(prefix));
    TYPES.into_iter().find(|(prefix, _)| starts(prefix)).map(|(_, name)| name)
}

#[cfg(test)]
mod tests {
    use super::*;

    const UNIT: f64 = 6.0;

    struct Look {
        dark: u8,
        light: u8,
        logo: f64,
        angle: f64,
        round: bool,
    }
    const PLAIN: Look = Look { dark: 0, light: 255, logo: 0.0, angle: 0.0, round: false };

    /// Draws a code in the middle of a square picture. `round` makes every module and corner frame a circle.
    fn draw(matrix: &Matrix, look: Look) -> (Vec<u8>, usize) {
        let count = matrix.size() as f64;
        let room = if look.angle == 0.0 { 8.0 } else { count * 0.5 + 8.0 };
        let width = ((count + room) * UNIT) as usize;
        let middle = width as f64 / 2.0;
        let disc = |x: f64, y: f64, size: f64| (x - size / 2.0).hypot(y - size / 2.0) <= size / 2.0;
        let on = |x: f64, y: f64| {
            if x < 0.0 || y < 0.0 || x >= count || y >= count {
                return false;
            }
            if look.round {
                for (left, top) in [(0.0, 0.0), (count - 7.0, 0.0), (0.0, count - 7.0)] {
                    let (x, y) = (x - left, y - top);
                    if (0.0..7.0).contains(&x) && (0.0..7.0).contains(&y) {
                        return disc(x, y, 7.0) && !disc(x - 1.0, y - 1.0, 5.0) || disc(x - 2.0, y - 2.0, 3.0);
                    }
                }
            }
            matrix.dark(x as usize, y as usize) && (!look.round || disc(x.fract(), y.fract(), 1.0))
        };
        let mut rgba = vec![255; width * width * 4];
        for (index, pixel) in rgba.chunks_exact_mut(4).enumerate() {
            let (x, y) = ((index % width) as f64 + 0.5 - middle, (index / width) as f64 + 0.5 - middle);
            let covered = x.abs().max(y.abs()) < middle * look.logo;
            let (sin, cos) = look.angle.sin_cos();
            let (x, y) = ((x * cos + y * sin) / UNIT + count / 2.0, (y * cos - x * sin) / UNIT + count / 2.0);
            pixel[..3].fill(if !covered && on(x, y) { look.dark } else { look.light });
        }
        (rgba, width)
    }
    fn round_trip(text: &str, robust: bool, look: Look) -> Option<String> {
        let (rgba, width) = draw(&Matrix::encode(text, robust, 0).unwrap(), look);
        read(&rgba, width)
    }

    #[test]
    fn reads_what_it_writes() {
        for text in [
            "https://example.com/page?q=1", "0123456789", "HELLO WORLD", "สวัสดีประเทศไทย", "ก", "ไทย", "🎬 ตั๋วหนัง", "é",
            "  แชตและเรื่องที่ชอบ  ", "WIFI:T:WPA;S:บ้าน;P:1234;;",
        ] {
            for robust in [false, true] {
                assert_eq!(round_trip(text, robust, PLAIN).as_deref(), Some(text));
                assert_eq!(round_trip(text, robust, Look { round: true, ..PLAIN }).as_deref(), Some(text), "round");
            }
            assert_eq!(round_trip(text, false, Look { dark: 255, light: 0, ..PLAIN }).as_deref(), Some(text), "inverted");
            for angle in [0.3, 1.6, 3.5] {
                assert_eq!(round_trip(text, false, Look { angle, ..PLAIN }).as_deref(), Some(text), "turned by {angle}");
            }
        }
    }

    #[test]
    fn a_logo_may_cover_only_a_little() {
        let text = "https://taithai.app/some/longer/address?with=parameters";
        assert_eq!(round_trip(text, true, Look { logo: 0.2, ..PLAIN }).as_deref(), Some(text));
        assert_eq!(round_trip(text, true, Look { logo: 0.6, ..PLAIN }), None);
    }

    #[test]
    fn pictures_without_a_code_are_safe() {
        assert_eq!(read(&[], 0), None);
        for width in [1, 2, 7, 40, 200] {
            assert_eq!(read(&vec![255; width * width * 4], width), None);
            let mut seed = 7u32;
            let noise: Vec<u8> = (0..width * width * 4)
                .map(|_| {
                    seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    (seed >> 24) as u8
                })
                .collect();
            assert_eq!(read(&noise, width), None);
        }
    }

    #[test]
    fn measures_contrast() {
        assert_eq!(contrast("#000000", "#ffffff"), 255);
        assert!(contrast("#eeeeee", "#ffffff") < MIN_CONTRAST);
    }

    #[test]
    fn names_the_purpose() {
        assert_eq!(purpose("wifi:T:WPA;S:x;;"), Some("เครือข่าย Wi-Fi"));
        assert_eq!(purpose("tel:0812345678"), Some("เบอร์โทรศัพท์"));
        assert_eq!(purpose("สวัสดี"), None);
    }

    #[test]
    fn honours_the_requested_size() {
        assert_eq!(Matrix::encode("https://x.co", false, 1).unwrap().size(), 21);
        assert_eq!(Matrix::encode("test", false, 4).unwrap().size(), 33);
        assert_eq!(Matrix::encode("test", true, 40).unwrap().size(), 177);
        assert!(Matrix::encode(&"x".repeat(100), false, 1).is_none());
        assert!(Matrix::encode(&"x".repeat(5000), false, 0).is_none());
        assert!(Matrix::encode("x", false, 41).is_none());
    }
}
