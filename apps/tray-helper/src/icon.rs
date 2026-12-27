//! The tray icon: ShowSteward's simplified tray mark, with a small status dot in the corner: amber
//! when something needs attention, red when something failed or the panic button is on, pink while
//! live (mock-up D-26), and none when all is well and not live. Attention wins over live.
//!
//! The PNGs are embedded at build time straight from assets/brand/png (16, 24 and 32 px); they are
//! not copied or changed. Rebuild the helper after the brand files change.

use crate::protocol::State;

const MARKS: [(u32, &[u8]); 3] = [
    (16, include_bytes!("../../../assets/brand/png/icon-16.png")),
    (24, include_bytes!("../../../assets/brand/png/icon-24.png")),
    (32, include_bytes!("../../../assets/brand/png/icon-32.png")),
];

/// A square RGBA image, 8 bits per channel, rows top to bottom.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rgba {
    pub size: u32,
    pub data: Vec<u8>,
}

/// Decodes a square 8-bit RGBA PNG; None for anything else.
pub fn decode(bytes: &[u8]) -> Option<Rgba> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().ok()?;
    let mut data = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut data).ok()?;
    if info.color_type != png::ColorType::Rgba || info.width != info.height {
        return None;
    }
    data.truncate((info.width * info.height * 4) as usize);
    Some(Rgba {
        size: info.width,
        data,
    })
}

/// The mark for a tray slot of `pixels` (the system's small-icon size): the smallest that is at
/// least that big, else the largest. Windows scales it to fit the slot.
pub fn mark(pixels: u32) -> Rgba {
    let (_, bytes) = MARKS
        .iter()
        .find(|(size, _)| *size >= pixels)
        .unwrap_or(&MARKS[MARKS.len() - 1]);
    decode(bytes).expect("embedded tray mark is a square RGBA PNG")
}

/// The live dot's colour: the brand's marquee pink (--accent).
pub const LIVE_PINK: [u8; 3] = [255, 95, 168];

/// The mark with a status dot in the bottom-right corner: a filled circle with a thin dark ring so
/// it stays visible on light and dark taskbars. Unchanged when the state is Ok and not live.
pub fn with_status(mut image: Rgba, state: State, live: bool) -> Rgba {
    let colour: [u8; 3] = match (state, live) {
        (State::Ok, false) => return image,
        (State::Ok, true) => LIVE_PINK,
        (State::Degraded, _) => [245, 166, 35],
        (State::Failed, _) => [229, 72, 77],
    };
    let size = image.size as f32;
    let radius = (size * 0.22).max(3.0);
    let ring = (size / 16.0).max(1.0);
    let centre = size - radius - ring;
    for y in 0..image.size {
        for x in 0..image.size {
            let (dx, dy) = (x as f32 + 0.5 - centre, y as f32 + 0.5 - centre);
            let distance = (dx * dx + dy * dy).sqrt();
            let pixel = match distance {
                d if d <= radius => [colour[0], colour[1], colour[2], 255],
                d if d <= radius + ring => [20, 16, 28, 255],
                _ => continue,
            };
            let at = ((y * image.size + x) * 4) as usize;
            image.data[at..at + 4].copy_from_slice(&pixel);
        }
    }
    image
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_marks_decode_and_the_right_size_is_picked() {
        for (pixels, expected) in [(16, 16), (20, 24), (24, 24), (32, 32), (48, 32)] {
            let image = mark(pixels);
            assert_eq!(image.size, expected);
            assert_eq!(image.data.len(), (expected * expected * 4) as usize);
        }
        assert_eq!(decode(b"not a png"), None);
    }

    #[test]
    fn status_dot_marks_only_the_corner() {
        let plain = mark(32);
        assert_eq!(with_status(plain.clone(), State::Ok, false), plain);
        let failed = with_status(plain.clone(), State::Failed, false);
        let pixel =
            |image: &Rgba, x: u32, y: u32| image.data[((y * 32 + x) * 4) as usize..][..4].to_vec();
        assert_eq!(pixel(&failed, 24, 24), vec![229, 72, 77, 255]);
        assert_eq!(pixel(&failed, 4, 4), pixel(&plain, 4, 4));
        assert_ne!(with_status(plain.clone(), State::Degraded, false), failed);
        // Live: pink while all is well; a problem's colour wins.
        let live = with_status(plain.clone(), State::Ok, true);
        assert_eq!(
            pixel(&live, 24, 24),
            vec![LIVE_PINK[0], LIVE_PINK[1], LIVE_PINK[2], 255]
        );
        assert_eq!(with_status(plain.clone(), State::Failed, true), failed);
    }
}
