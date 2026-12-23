//! QR encoding and the scan check.
use qrcodegen::{QrCode, QrCodeEcc, QrSegment, Version};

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

/// A drawn code: RGBA pixels, image width, modules per side, pixels per module and the offset of the first module.
pub struct Drawing<'a> {
    pub rgba: &'a [u8],
    pub width: usize,
    pub count: usize,
    pub unit: usize,
    pub offset: usize,
}

impl Drawing<'_> {
    fn luma(&self, column: isize, row: isize) -> Option<u32> {
        let at = |index: isize| (self.offset + self.unit / 2).checked_add_signed(index * self.unit as isize);
        let (x, y) = (at(column)?, at(row)?);
        let p = self.rgba.get((y * self.width + x) * 4..)?.get(..3)?;
        (x < self.width).then(|| (u32::from(p[0]) * 299 + u32::from(p[1]) * 587 + u32::from(p[2]) * 114) / 1000)
    }

    /// Reads the text back from the finished picture, so logos, colours and shapes are all taken into account.
    /// Scanners find a code by the 1:1:3:1:1 stripes through each corner frame, so those must survive too.
    pub fn read(&self) -> Option<String> {
        let count = self.count as isize;
        let quiet = self.luma(-1, -1)?;
        let frame = self.luma(0, 3)?;
        // About a quarter of the full range, below which cameras struggle.
        if quiet.abs_diff(frame) < 64 {
            return None;
        }
        let middle = (quiet + frame) / 2;
        let dark = |x: isize, y: isize| self.luma(x, y).map(|luma| (luma < middle) == (frame < quiet));

        let stripes = [false, true, false, true, true, true, false, true, false];
        for (left, top) in [(0, 0), (count - 7, 0), (0, count - 7)] {
            for (step, expected) in (-1..).zip(stripes) {
                if dark(left + step, top + 3)? != expected || dark(left + 3, top + step)? != expected {
                    return None;
                }
            }
        }
        let grid = rqrr::SimpleGrid::from_func(self.count, |x, y| dark(x as isize, y as isize).unwrap_or(false));
        rqrr::Grid::new(grid).decode().ok().map(|(_, text)| text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const UNIT: usize = 6;

    /// Draws square modules, with an optional blank box over the middle like a logo.
    fn draw(matrix: &Matrix, dark: u8, light: u8, logo: f64) -> Vec<u8> {
        let width = (matrix.size() + 8) * UNIT;
        let cover = (width as f64 * logo / 2.0) as usize;
        let mut rgba = vec![255; width * width * 4];
        for y in 0..width {
            for x in 0..width {
                let (mx, my) = ((x / UNIT).wrapping_sub(4), (y / UNIT).wrapping_sub(4));
                let covered = x.abs_diff(width / 2) < cover && y.abs_diff(width / 2) < cover;
                let on = !covered && mx < matrix.size() && my < matrix.size() && matrix.dark(mx, my);
                rgba[(y * width + x) * 4..][..3].fill(if on { dark } else { light });
            }
        }
        rgba
    }
    fn read(matrix: &Matrix, rgba: &[u8]) -> Option<String> {
        let count = matrix.size();
        Drawing { rgba, width: (count + 8) * UNIT, count, unit: UNIT, offset: 4 * UNIT }.read()
    }

    #[test]
    fn round_trips_text() {
        for text in ["https://example.com/page?q=1", "สวัสดีประเทศไทย", "0123456789", "HELLO WORLD", "🎬 ตั๋วหนัง"] {
            for robust in [false, true] {
                let matrix = Matrix::encode(text, robust, 0).unwrap();
                let image = draw(&matrix, 0, 255, 0.0);
                assert_eq!(read(&matrix, &image).as_deref(), Some(text));
                // The same picture must also be found by a reader that knows nothing about how it was drawn.
                let width = (matrix.size() + 8) * UNIT;
                let mut photo = rqrr::PreparedImage::prepare_from_greyscale(width, width, |x, y| image[(y * width + x) * 4]);
                assert_eq!(photo.detect_grids()[0].decode().unwrap().1, text);
            }
        }
    }

    #[test]
    fn reports_pictures_that_will_not_scan() {
        let text = "https://taithai.app/some/longer/address?with=parameters";
        let matrix = Matrix::encode(text, true, 0).unwrap();
        assert_eq!(read(&matrix, &draw(&matrix, 0, 255, 0.2)).as_deref(), Some(text), "a small logo is fine");
        assert_eq!(read(&matrix, &draw(&matrix, 0, 255, 0.6)), None, "a huge logo is not");
        assert_eq!(read(&matrix, &draw(&matrix, 200, 230, 0.0)), None, "pale on white is not");
        assert_eq!(read(&matrix, &draw(&matrix, 255, 0, 0.0)).as_deref(), Some(text), "inverted is readable");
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
