//! The messages between the Core and the engine: packages/protocol/src/mixer.ts is the contract, and this follows it.
use crate::dsp::Voice;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const VERSION: u32 = 2;

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Device {
    pub id: String,
    pub name: String,
}
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct App {
    pub exe: String,
    pub name: String,
    pub playing: bool,
}
#[derive(Clone, Copy, PartialEq, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Mic,
    Game,
    App,
    Device,
    Rest,
    Alerts,
    Music,
}
#[derive(Clone, PartialEq, Debug, Deserialize)]
pub struct Channel {
    pub id: String,
    pub kind: Kind,
    pub volume01: f32,
    pub heard: bool,
    pub duck01: f32,
    pub even01: f32,
    pub ears01: f32,
    pub apps: Vec<String>,
    pub device: Option<Device>,
    pub voice: Option<Voice>,
}
#[derive(Clone, PartialEq, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub channels: Vec<Channel>,
    /// The mixer is on, or is being switched on. Without it nobody gets the mix (server.rs).
    #[serde(default)]
    pub mixing: bool,
    pub split_music: bool,
    /// Taken off the music's programs while an alert sounds: the page's own music dips by itself.
    pub dip_music01: f32,
    pub headphones: Option<Device>,
    pub ears_before: BTreeMap<String, f32>,
    pub fade_ms: f32,
    pub overlay_port: u16,
    pub never: Vec<String>,
    pub levels: bool,
}
#[derive(Clone, Copy, PartialEq, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum What {
    Mic,
    Again,
    Mix,
    Stop,
}
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Command {
    Set(Settings),
    Choices,
    Sample { what: What },
    Stop,
}

/// What the Core says on /control before it is let in, in this order. The key itself is never sent.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Knock {
    Prove { nonce: String },
    Proof { proof: String },
}
/// What it is answered.
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Answer<'a> {
    Proof { nonce: &'a str, proof: &'a str },
}
/// What each end works out its proof from (engineProofText in the contract). The port is in it, so a program on another port can't
/// have the engine answer for it.
pub fn proof_text(who: &str, port: u16, core: &str, engine: &str) -> String {
    format!("showsteward-mixer {who} {port} {core} {engine}")
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Status {
    pub state: &'static str,
    pub why: Option<String>,
    pub open: Vec<String>,
    pub ears01: Option<f32>,
}
#[derive(Clone, Copy, PartialEq, Default, Debug, Serialize)]
pub struct Pages {
    pub mix: usize,
    pub alerts: usize,
    pub music: usize,
}
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Message {
    Hello {
        version: u32,
        pid: u32,
        build: String,
    },
    Levels {
        levels: BTreeMap<String, f32>,
        inputs: BTreeMap<String, f32>,
        talking: bool,
    },
    #[serde(rename_all = "camelCase")]
    Status {
        channels: BTreeMap<String, Status>,
        headphones_missing: bool,
        ears_before: BTreeMap<String, f32>,
        pages: Pages,
    },
    Choices {
        devices: Vec<Device>,
        outputs: Vec<Device>,
        apps: Vec<App>,
    },
    Sample {
        what: &'static str,
        state: &'static str,
        kept: bool,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_the_core_sends_and_writes_what_it_reads() {
        // Written by packages/core/src/mixer/contract.unit.test.ts, which parses the same file with the contract.
        let sent = include_str!("../wire-examples.json");
        let all: serde_json::Value = serde_json::from_str(sent).unwrap();
        for command in all["commands"].as_array().unwrap() {
            serde_json::from_value::<Command>(command.clone()).unwrap();
        }
        let Command::Set(set) = serde_json::from_value(all["commands"][0].clone()).unwrap() else {
            panic!()
        };
        assert_eq!(
            (
                set.channels[0].kind,
                set.channels[0].voice.unwrap().low_cut_hz,
                set.split_music,
                set.mixing
            ),
            (Kind::Mic, 90.0, true, true)
        );
        // Not said, it isn't mixing.
        let mut without = all["commands"][0].clone();
        without.as_object_mut().unwrap().remove("mixing");
        assert!(
            matches!(serde_json::from_value(without).unwrap(), Command::Set(set) if !set.mixing)
        );
        let said = [
            Message::Hello {
                version: VERSION,
                pid: 42,
                build: "2219520-1798216008".into(),
            },
            Message::Levels {
                levels: BTreeMap::from([("mic".into(), 0.5)]),
                inputs: BTreeMap::from([("mic".into(), 0.25)]),
                talking: true,
            },
            Message::Status {
                channels: BTreeMap::from([(
                    "game".into(),
                    Status {
                        state: "waiting",
                        why: None,
                        open: vec!["javaw.exe".into()],
                        ears01: Some(0.5),
                    },
                )]),
                headphones_missing: false,
                ears_before: BTreeMap::from([("javaw.exe".into(), 0.5)]),
                pages: Pages {
                    mix: 1,
                    alerts: 2,
                    music: 0,
                },
            },
            Message::Choices {
                devices: vec![Device {
                    id: "{0}".into(),
                    name: "Shure MV7+".into(),
                }],
                outputs: vec![Device {
                    id: "{1}".into(),
                    name: "Arctis Nova 7".into(),
                }],
                apps: vec![App {
                    exe: "discord.exe".into(),
                    name: "Discord".into(),
                    playing: true,
                }],
            },
            Message::Sample {
                what: "mic",
                state: "recording",
                kept: false,
            },
        ];
        assert_eq!(serde_json::to_value(said).unwrap(), all["messages"]);
    }

    #[test]
    fn proves_it_has_the_key_as_the_core_does() {
        let all: serde_json::Value =
            serde_json::from_str(include_str!("../wire-examples.json")).unwrap();
        let (shake, text) = (&all["handshake"], |v: &serde_json::Value| {
            v.as_str().unwrap().to_owned()
        });
        let Knock::Prove { nonce } = serde_json::from_value(shake["knocks"][0].clone()).unwrap()
        else {
            panic!()
        };
        let Knock::Proof { proof } = serde_json::from_value(shake["knocks"][1].clone()).unwrap()
        else {
            panic!()
        };
        let (key, port, engine) = (
            text(&shake["key"]),
            u16::try_from(shake["port"].as_u64().unwrap()).unwrap(),
            text(&shake["answer"]["nonce"]),
        );
        let of = |who| crate::server::prove(&key, &proof_text(who, port, &nonce, &engine)).unwrap();
        assert_eq!(of("core"), proof);
        assert_eq!(
            serde_json::to_value(Answer::Proof {
                nonce: &engine,
                proof: &of("engine")
            })
            .unwrap(),
            shake["answer"]
        );
    }
}
