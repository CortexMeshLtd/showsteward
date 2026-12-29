//! 127.0.0.1 only. It carries the microphone, so every address needs its key, and no website gets in: a page's Origin has to be the
//! engine's own, or the overlay server's for the pages that send. The Core sends no Origin, and /control refuses any. On /control no key
//! is sent at all: each end proves to the other that it has it, the engine first (`knock`). And nobody gets the mix unless the Core has
//! said that the mixer is on (`Joined::set_mixing`): with it off, the engine is there to try the microphone, for the streamer alone.
use crate::dsp::Feed;
use crate::wire::{Answer, Command, Knock, Message, Pages, VERSION, proof_text};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Arc, Mutex, OnceLock, mpsc};
use std::time::{Duration, Instant};
use tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tungstenite::protocol::{Role, WebSocketConfig};
use tungstenite::{Message as Frame, WebSocket};
use windows::Win32::Security::Cryptography::{
    BCRYPT_HMAC_SHA256_ALG_HANDLE, BCRYPT_USE_SYSTEM_PREFERRED_RNG, BCryptGenRandom, BCryptHash,
};

/// The program file's size and when it was made (engine-link.ts reads the file the same way). Asked for first as the engine starts: an
/// update puts another file in its place while this one goes on.
pub fn build() -> &'static str {
    static BUILD: OnceLock<String> = OnceLock::new();
    BUILD.get_or_init(|| {
        let file = std::env::current_exe().and_then(std::fs::metadata).ok();
        let made = file
            .as_ref()
            .and_then(|f| f.modified().ok())
            .and_then(|at| at.duration_since(std::time::UNIX_EPOCH).ok());
        file.zip(made)
            .map(|(f, at)| format!("{}-{}", f.len(), at.as_secs()))
            .unwrap_or_default()
    })
}

pub struct Keys {
    pub mix: String,
    pub input: String,
    pub control: String,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Page {
    Alerts,
    Music,
}
impl Page {
    pub fn of(kind: crate::wire::Kind) -> Option<Self> {
        match kind {
            crate::wire::Kind::Alerts => Some(Self::Alerts),
            crate::wire::Kind::Music => Some(Self::Music),
            _ => None,
        }
    }
}
/// How long a client has for each message until it is known who it is. The tests give a busy computer longer.
const PATIENCE: Duration = Duration::from_secs(if cfg!(test) { 60 } else { 5 });
type Block = Arc<[u8]>;
const FRAME_MOST: usize = 512 * 1024;

/// Who is connected. A page that stops reading is dropped, so it can't hold the mix up.
#[derive(Default)]
pub struct Joined {
    pub mix: Mutex<Vec<mpsc::SyncSender<Block>>>,
    /// Changed, and asked before a page is let in, only with `mix` locked: no page joins as the mixer goes off.
    mixing: AtomicBool,
    pub music_back: Mutex<Vec<mpsc::SyncSender<Block>>>,
    pub sending: Mutex<Vec<(Page, Arc<Mutex<Feed>>)>>,
    pub core: Mutex<Vec<mpsc::SyncSender<String>>>,
    pub overlay_port: AtomicU16,
    last: Mutex<Option<Instant>>,
}
impl Joined {
    /// Off, and until the Core has said that it is on, no page gets the mix, and those that had it are cut off.
    pub fn set_mixing(&self, on: bool) {
        let mut mix = self.mix.lock().unwrap();
        self.mixing.store(on, Ordering::Relaxed);
        if !on {
            mix.clear();
        }
    }
    /// The mix from now on, for a page that has just come. None: the mixer isn't on.
    fn join_mix(&self) -> Option<mpsc::Receiver<Block>> {
        let mut mix = self.mix.lock().unwrap();
        if !self.mixing.load(Ordering::Relaxed) {
            return None;
        }
        let (tell, told) = mpsc::sync_channel::<Block>(30);
        mix.push(tell);
        Some(told)
    }
    pub fn send(to: &Mutex<Vec<mpsc::SyncSender<Block>>>, samples: &[f32]) {
        let mut to = to.lock().unwrap();
        if to.is_empty() {
            return;
        }
        let bytes: Block = samples.iter().flat_map(|x| x.to_le_bytes()).collect();
        to.retain(|page| page.try_send(bytes.clone()).is_ok());
    }
    pub fn tell(&self, message: &Message) {
        let text = serde_json::to_string(message).unwrap_or_default();
        self.core
            .lock()
            .unwrap()
            .retain(|core| core.try_send(text.clone()).is_ok());
    }
    pub fn pages(&self) -> Pages {
        let sending = self.sending.lock().unwrap();
        let count = |page| sending.iter().filter(|(p, _)| *p == page).count();
        Pages {
            mix: self.mix.lock().unwrap().len(),
            alerts: count(Page::Alerts),
            music: count(Page::Music),
        }
    }
    /// How long there has been neither the Core nor a page.
    pub fn alone_for(&self) -> Duration {
        let mut last = self.last.lock().unwrap();
        if !self.core.lock().unwrap().is_empty() || self.pages() != Pages::default() {
            *last = None;
        } else if last.is_none() {
            *last = Some(Instant::now());
        }
        last.map_or(Duration::ZERO, |t| t.elapsed())
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Way {
    MixPage,
    Script(&'static str),
    MixSound,
    Sends(Page),
    Control,
}

/// Compares every byte, so the time taken says nothing about a key.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && !b.is_empty()
        && a.bytes()
            .zip(b.bytes())
            .fold(0, |all, (x, y)| all | (x ^ y))
            == 0
}
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
/// HMAC-SHA-256 with the key, by Windows itself.
pub fn prove(key: &str, text: &str) -> Option<String> {
    let mut out = [0u8; 32];
    unsafe {
        BCryptHash(
            BCRYPT_HMAC_SHA256_ALG_HANDLE,
            Some(key.as_bytes()),
            text.as_bytes(),
            &mut out,
        )
    }
    .is_ok()
    .then(|| hex(&out))
}
fn random() -> Option<String> {
    let mut out = [0u8; 32];
    unsafe { BCryptGenRandom(None, &mut out, BCRYPT_USE_SYSTEM_PREFERRED_RNG) }
        .is_ok()
        .then(|| hex(&out))
}
/// `beside`: the key given as the WebSocket's subprotocol. The pages in OBS do that, as OBS's log gets the address of every connection
/// that fails. /control takes no key: whoever comes that way has to prove it has it.
fn way(
    target: &str,
    beside: Option<&str>,
    host: Option<&str>,
    origin: Option<&str>,
    port: u16,
    overlay: u16,
    keys: &Keys,
) -> Option<Way> {
    let ours = |p: u16| [format!("127.0.0.1:{p}"), format!("localhost:{p}")];
    if !host.is_some_and(|h| ours(port).iter().any(|o| o == h)) {
        return None;
    }
    let from =
        |p: u16| origin.is_none_or(|o| ours(p).iter().any(|name| o == format!("http://{name}")));
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    let key = query
        .split('&')
        .find_map(|part| part.strip_prefix("key="))
        .or(beside)
        .unwrap_or("");
    match path {
        "/mix" if from(port) && same(key, &keys.mix) => Some(Way::MixPage),
        // Says nothing by itself, and a page's own script can't be given a key.
        "/mix.js" if from(port) => Some(Way::Script(include_str!("page/mix.js"))),
        "/feed.js" if from(port) => Some(Way::Script(include_str!("page/feed.js"))),
        "/sound/mix" if origin.is_some() && from(port) && same(key, &keys.mix) => {
            Some(Way::MixSound)
        }
        "/sound/in/alerts" if origin.is_some() && from(overlay) && same(key, &keys.input) => {
            Some(Way::Sends(Page::Alerts))
        }
        "/sound/in/music" if origin.is_some() && from(overlay) && same(key, &keys.input) => {
            Some(Way::Sends(Page::Music))
        }
        "/control" if origin.is_none() && !keys.control.is_empty() => Some(Way::Control),
        _ => None,
    }
}

pub fn serve(
    listener: TcpListener,
    port: u16,
    keys: Keys,
    joined: Arc<Joined>,
    commands: mpsc::Sender<Command>,
) {
    let keys = Arc::new(keys);
    for client in listener.incoming().flatten() {
        let (keys, joined, commands) = (keys.clone(), joined.clone(), commands.clone());
        std::thread::spawn(move || {
            let _ = client.set_nodelay(true);
            let _ = client.set_read_timeout(Some(PATIENCE));
            let _ = client.set_write_timeout(Some(Duration::from_secs(2)));
            let _ = answer(client, port, &keys, &joined, &commands);
        });
    }
}

fn answer(
    mut client: TcpStream,
    port: u16,
    keys: &Keys,
    joined: &Joined,
    commands: &mpsc::Sender<Command>,
) -> Option<()> {
    let head = peek(&client)?;
    let overlay = joined.overlay_port.load(Ordering::Relaxed);
    let mut lines = head.split("\r\n");
    let target = lines
        .next()?
        .strip_prefix("GET ")?
        .split(' ')
        .next()?
        .to_owned();
    let header = |name: &str| {
        head.split("\r\n")
            .skip(1)
            .filter_map(|l| l.split_once(':'))
            .find(|(n, _)| n.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.trim())
    };
    let found = way(
        &target,
        header("sec-websocket-protocol"),
        header("host"),
        header("origin"),
        port,
        overlay,
        keys,
    );
    if !header("upgrade").is_some_and(|u| u.eq_ignore_ascii_case("websocket")) {
        let mut read = vec![0u8; head.len()];
        client.read_exact(&mut read).ok()?;
        let (status, kind, body) = match found {
            Some(Way::MixPage) => (
                "200 OK",
                "text/html; charset=utf-8",
                include_str!("page/mix.html"),
            ),
            Some(Way::Script(text)) => ("200 OK", "text/javascript; charset=utf-8", text),
            _ => ("404 Not Found", "text/plain; charset=utf-8", "Not found"),
        };
        let policy = format!(
            "default-src 'none'; script-src 'self'; connect-src ws://127.0.0.1:{port} ws://localhost:{port}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
        );
        let answer = format!(
            "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nContent-Security-Policy: {policy}\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Resource-Policy: same-origin\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        return client.write_all(answer.as_bytes()).ok();
    }
    let found = found.filter(|w| matches!(w, Way::MixSound | Way::Sends(_) | Way::Control))?;
    if found == Way::MixSound && !joined.mixing.load(Ordering::Relaxed) {
        return None;
    }
    // One frame is at most a second of sound, or the Core's settings. Before it is known to be the Core, a proof.
    let most = Some(if found == Way::Control {
        1024
    } else {
        FRAME_MOST
    });
    let limits = WebSocketConfig::default()
        .max_message_size(most)
        .max_frame_size(most);
    #[allow(clippy::result_large_err, clippy::unnecessary_wraps)]
    fn take(request: &Request, mut response: Response) -> Result<Response, ErrorResponse> {
        // A browser that offers one hangs up unless it is said back.
        if let Some(chosen) = request.headers().get("sec-websocket-protocol") {
            response
                .headers_mut()
                .insert("sec-websocket-protocol", chosen.clone());
        }
        Ok(response)
    }
    let mut socket = tungstenite::accept_hdr_with_config(client, take, Some(limits)).ok()?;
    if found == Way::Control {
        // Within the time each message gets (PATIENCE).
        knock(&mut socket, port, &keys.control)?;
        socket.set_config(|c| {
            (c.max_message_size, c.max_frame_size) = (Some(FRAME_MOST), Some(FRAME_MOST))
        });
    }
    let _ = socket.get_ref().set_read_timeout(None);
    match found {
        Way::MixSound => {
            // Asked again: it may have gone off meanwhile. It ends when the mixer does.
            for block in joined.join_mix()? {
                socket.send(Frame::binary(block.to_vec())).ok()?;
            }
        }
        Way::Sends(page) => sends(&mut socket, page, joined)?,
        Way::Control => control(&mut socket, joined, commands)?,
        Way::MixPage | Way::Script(_) => {}
    }
    Some(())
}

/// The request's head, left where it is for the WebSocket handshake to read.
fn peek(client: &TcpStream) -> Option<String> {
    let mut head = [0u8; 8192];
    let from = Instant::now();
    while from.elapsed() < PATIENCE {
        let n = client.peek(&mut head).ok()?;
        if n == 0 {
            return None;
        }
        if let Some(end) = head[..n].windows(4).position(|w| w == b"\r\n\r\n") {
            return String::from_utf8(head[..end + 4].to_vec()).ok();
        }
        if n == head.len() {
            return None;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    None
}

fn sends(socket: &mut WebSocket<TcpStream>, page: Page, joined: &Joined) -> Option<()> {
    // The music's page plays in bigger lumps than the overlay's, and nobody notices music that is a moment later.
    let feed = Arc::new(Mutex::new(Feed::new(if page == Page::Music {
        60.0
    } else {
        25.0
    })));
    joined.sending.lock().unwrap().push((page, feed.clone()));
    if page == Page::Music {
        let (tell, told) = mpsc::sync_channel::<Block>(30);
        joined.music_back.lock().unwrap().push(tell);
        let mut back =
            WebSocket::from_raw_socket(socket.get_ref().try_clone().ok()?, Role::Server, None);
        std::thread::spawn(move || {
            for block in told {
                if back.send(Frame::binary(block.to_vec())).is_err() {
                    let _ = back.get_ref().shutdown(std::net::Shutdown::Both);
                    break;
                }
            }
        });
    }
    let mut samples = Vec::new();
    while let Ok(frame) = socket.read() {
        if let Frame::Binary(bytes) = frame {
            samples.clear();
            // What isn't a number, or is far too loud, is silence.
            samples.extend(
                bytes
                    .chunks_exact(4)
                    .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
                    .map(|x| {
                        if x.is_finite() && x.abs() < 8.0 {
                            x
                        } else {
                            0.0
                        }
                    }),
            );
            feed.lock().unwrap().push(&samples);
        } else if frame.is_close() {
            break;
        }
    }
    joined
        .sending
        .lock()
        .unwrap()
        .retain(|(_, f)| !Arc::ptr_eq(f, &feed));
    Some(())
}

/// The Core asks for a proof, gets the engine's, and gives its own. Neither says the key, so a program that has taken the port
/// learns nothing; and what it hears is of no use anywhere else, as the port and both ends' random numbers are in it.
fn knock(socket: &mut WebSocket<TcpStream>, port: u16, key: &str) -> Option<()> {
    let next = |socket: &mut WebSocket<TcpStream>| match socket.read() {
        Ok(Frame::Text(text)) => serde_json::from_str::<Knock>(&text).ok(),
        _ => None,
    };
    let Knock::Prove { nonce: core } = next(socket)? else {
        return None;
    };
    if core.len() != 64 || !core.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let engine = random()?;
    let proof = prove(key, &proof_text("engine", port, &core, &engine))?;
    socket
        .send(Frame::text(
            serde_json::to_string(&Answer::Proof {
                nonce: &engine,
                proof: &proof,
            })
            .ok()?,
        ))
        .ok()?;
    let Knock::Proof { proof } = next(socket)? else {
        return None;
    };
    same(
        &proof,
        &prove(key, &proof_text("core", port, &core, &engine))?,
    )
    .then_some(())
}

fn control(
    socket: &mut WebSocket<TcpStream>,
    joined: &Joined,
    commands: &mpsc::Sender<Command>,
) -> Option<()> {
    let (tell, told) = mpsc::sync_channel::<String>(200);
    let mut out =
        WebSocket::from_raw_socket(socket.get_ref().try_clone().ok()?, Role::Server, None);
    tell.send(
        serde_json::to_string(&Message::Hello {
            version: VERSION,
            pid: std::process::id(),
            build: build().into(),
        })
        .ok()?,
    )
    .ok()?;
    joined.core.lock().unwrap().push(tell);
    std::thread::spawn(move || {
        for text in told {
            if out.send(Frame::text(text)).is_err() {
                let _ = out.get_ref().shutdown(std::net::Shutdown::Both);
                break;
            }
        }
    });
    while let Ok(frame) = socket.read() {
        match frame {
            Frame::Text(text) => match serde_json::from_str::<Command>(&text) {
                Ok(command) => commands.send(command).ok()?,
                Err(e) => crate::log(&format!("a message from the Core could not be read: {e}")),
            },
            Frame::Close(_) => break,
            _ => {}
        }
    }
    let _ = socket.get_ref().shutdown(std::net::Shutdown::Both);
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::ErrorKind;
    use tungstenite::HandshakeError;

    #[test]
    fn each_address_needs_its_own_key_and_no_website_gets_in() {
        let keys = Keys {
            mix: "m".repeat(43),
            input: "i".repeat(43),
            control: "c".repeat(43),
        };
        let ask = |path: &str, key: &str, host: &str, origin: Option<&str>| {
            way(
                &format!("{path}?key={key}"),
                None,
                Some(host),
                origin,
                8318,
                8317,
                &keys,
            )
        };
        let (host, own, overlay) = (
            "127.0.0.1:8318",
            Some("http://127.0.0.1:8318"),
            Some("http://127.0.0.1:8317"),
        );
        assert_eq!(ask("/mix", &keys.mix, host, None), Some(Way::MixPage));
        assert_eq!(ask("/sound/mix", &keys.mix, host, own), Some(Way::MixSound));
        assert_eq!(
            ask("/sound/in/alerts", &keys.input, host, overlay),
            Some(Way::Sends(Page::Alerts))
        );
        assert_eq!(
            ask(
                "/sound/in/music",
                &keys.input,
                host,
                Some("http://localhost:8317")
            ),
            Some(Way::Sends(Page::Music))
        );
        // What comes this way has to prove it has the key: see below.
        assert_eq!(ask("/control", "", host, None), Some(Way::Control));
        // The key beside the address, as the pages give it.
        let beside = |key: &str, origin| {
            way(
                "/sound/in/alerts",
                Some(key),
                Some(host),
                origin,
                8318,
                8317,
                &keys,
            )
        };
        assert_eq!(beside(&keys.input, overlay), Some(Way::Sends(Page::Alerts)));
        assert_eq!(
            [
                beside(&keys.mix, overlay),
                beside("", overlay),
                beside(&keys.input, own),
                beside(&keys.input, None)
            ],
            [None, None, None, None]
        );

        for origin in [
            None,
            Some("https://evil.test"),
            Some("null"),
            Some("http://127.0.0.1:8317"),
            Some("http://127.0.0.1:8318.evil.test"),
        ] {
            assert_eq!(
                ask("/sound/mix", &keys.mix, host, origin),
                None,
                "{origin:?}"
            );
        }
        for origin in [None, own, Some("https://evil.test"), Some("null")] {
            assert_eq!(
                ask("/sound/in/music", &keys.input, host, origin),
                None,
                "{origin:?}"
            );
        }
        assert_eq!(
            [
                ask("/control", "", host, own),
                ask("/control", "", "evil.test:8318", None)
            ],
            [None, None]
        );
        // A page that may only send can't listen, and nobody gets in with no key at all.
        for key in ["", "m", keys.input.as_str(), keys.control.as_str()] {
            assert_eq!(ask("/sound/mix", key, host, own), None);
            assert_eq!(ask("/mix", key, host, None), None);
        }
        // DNS rebinding: another name for this computer.
        assert_eq!(ask("/mix", &keys.mix, "evil.test:8318", None), None);
        assert_eq!(way("/mix.js", None, None, None, 8318, 8317, &keys), None);
        let none = Keys {
            mix: String::new(),
            input: String::new(),
            control: String::new(),
        };
        assert_eq!(
            way("/control?key=", None, Some(host), None, 8318, 8317, &none),
            None
        );
    }

    /// The whole server on a port of its own, with no sound: only who is let in.
    fn serving() -> (u16, Arc<Joined>, mpsc::Receiver<Command>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let (joined, (send, commands)) = (Arc::new(Joined::default()), mpsc::channel());
        let keys = Keys {
            mix: "m".repeat(43),
            input: "i".repeat(43),
            control: "c".repeat(43),
        };
        let j = joined.clone();
        std::thread::spawn(move || serve(listener, port, keys, j, send));
        (port, joined, commands)
    }
    /// Longer than the engine waits itself, and only reached by a test that fails.
    const LIMIT: Duration = Duration::from_secs(90);
    /// The next message; None once the engine has cut this connection off. Silence is neither, so it fails the test.
    fn hear(socket: &mut WebSocket<TcpStream>) -> Option<Frame> {
        match socket.read() {
            Ok(frame) => Some(frame),
            Err(tungstenite::Error::Io(e))
                if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) =>
            {
                panic!("neither a message nor the end of the connection")
            }
            Err(_) => None,
        }
    }
    fn open(port: u16, path: &str, origin: Option<String>) -> Option<WebSocket<TcpStream>> {
        let stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.set_read_timeout(Some(LIMIT)).unwrap();
        let mut request = tungstenite::handshake::client::Request::builder()
            .uri(format!("ws://127.0.0.1:{port}{path}"))
            .header("Host", format!("127.0.0.1:{port}"))
            .header("Connection", "Upgrade")
            .header("Upgrade", "websocket")
            .header("Sec-WebSocket-Version", "13")
            .header(
                "Sec-WebSocket-Key",
                tungstenite::handshake::client::generate_key(),
            );
        if let Some(origin) = origin {
            request = request.header("Origin", origin);
        }
        match tungstenite::client(request.body(()).unwrap(), stream) {
            Ok((socket, _)) => Some(socket),
            Err(HandshakeError::Interrupted(_)) => panic!("neither let in nor turned away"),
            Err(HandshakeError::Failure(_)) => None,
        }
    }

    #[test]
    fn nobody_gets_the_mix_until_the_mixer_is_on_and_it_ends_with_it() {
        let (port, joined, _commands) = serving();
        let page = || {
            open(
                port,
                &format!("/sound/mix?key={}", "m".repeat(43)),
                Some(format!("http://127.0.0.1:{port}")),
            )
        };
        assert!(page().is_none(), "before the Core has said anything");
        joined.set_mixing(false);
        assert!(page().is_none(), "with the mixer off");
        joined.set_mixing(true);
        let mut there = page().expect("with the mixer on");
        // It has been answered, and the engine puts it with the others just after that.
        let from = Instant::now();
        while joined.pages().mix == 0 {
            assert!(from.elapsed() < LIMIT, "it never joined the mix");
            std::thread::yield_now();
        }
        Joined::send(&joined.mix, &[0.5, -0.5]);
        assert_eq!(hear(&mut there).unwrap().into_data().len(), 8);
        joined.set_mixing(false);
        assert_eq!(joined.pages().mix, 0);
        assert!(
            hear(&mut there).is_none(),
            "a page that was there is cut off"
        );
        assert!(page().is_none());
    }

    #[test]
    fn the_core_is_let_in_once_both_ends_have_proved_they_have_the_key() {
        let (port, joined, commands) = serving();
        let say = |socket: &mut WebSocket<TcpStream>, value: serde_json::Value| {
            socket.send(Frame::text(value.to_string())).unwrap()
        };
        let hear = |socket: &mut WebSocket<TcpStream>| {
            hear(socket)
                .filter(|frame| !frame.is_close())
                .map(|f| serde_json::from_str::<serde_json::Value>(f.to_text().unwrap()).unwrap())
        };
        let nonce = "ab".repeat(32);
        // As far as the engine's own proof, which is right; then this end's, made with `key` for `said_port`.
        let come = |key: &str, said_port: u16| {
            let mut socket = open(port, "/control", None).unwrap();
            say(
                &mut socket,
                serde_json::json!({ "kind": "prove", "nonce": nonce }),
            );
            let answer = hear(&mut socket).unwrap();
            let engine = answer["nonce"].as_str().unwrap().to_owned();
            assert_eq!(
                answer["proof"],
                prove(
                    &"c".repeat(43),
                    &proof_text("engine", port, &nonce, &engine)
                )
                .unwrap()
            );
            assert!(!answer.to_string().contains(&"c".repeat(43)));
            say(
                &mut socket,
                serde_json::json!({ "kind": "proof", "proof": prove(key, &proof_text("core", said_port, &nonce, &engine)).unwrap() }),
            );
            (hear(&mut socket), socket)
        };
        assert!(come(&"x".repeat(43), port).0.is_none(), "another key");
        assert!(
            come(&"c".repeat(43), port - 1).0.is_none(),
            "a proof for another port"
        );
        let (hello, mut socket) = come(&"c".repeat(43), port);
        assert_eq!(hello.unwrap()["kind"], "hello");
        say(&mut socket, serde_json::json!({ "kind": "choices" }));
        assert!(matches!(commands.recv_timeout(LIMIT), Ok(Command::Choices)));
        assert!(!joined.core.lock().unwrap().is_empty());

        // A command before the proof does nothing, and neither does sending the engine's own proof back to it.
        let mut early = open(port, "/control", None).unwrap();
        say(&mut early, serde_json::json!({ "kind": "stop" }));
        assert!(hear(&mut early).is_none());
        let mut echo = open(port, "/control", None).unwrap();
        say(
            &mut echo,
            serde_json::json!({ "kind": "prove", "nonce": nonce }),
        );
        let answer = hear(&mut echo).unwrap();
        say(
            &mut echo,
            serde_json::json!({ "kind": "proof", "proof": answer["proof"] }),
        );
        assert!(hear(&mut echo).is_none());
        assert!(commands.try_recv().is_err());
    }
}
