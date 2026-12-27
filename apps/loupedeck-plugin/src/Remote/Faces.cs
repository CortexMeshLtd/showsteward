// What each key and dial shows: worked out from the action, ShowSteward's state feed and the
// connection, then drawn by KeyArt. Words follow the app's: British English, plain, short.
namespace Loupedeck.ShowStewardPlugin.Remote;

using System.Globalization;

/// <summary>Where the plugin is with ShowSteward.</summary>
public enum LinkStatus
{
    /// <summary>Just started: no answer yet.</summary>
    Starting,

    /// <summary>No connection file, a stale one, or nothing answering on its port.</summary>
    NotRunning,

    /// <summary>ShowSteward is running but said no, though the plugin has the key it wrote.</summary>
    Refused,

    /// <summary>ShowSteward asked the plugin to wait after too many tries; it tries again by itself.</summary>
    Waiting,

    /// <summary>ShowSteward is newer than this plugin understands.</summary>
    UpdatePlugin,

    /// <summary>ShowSteward is too old for this plugin.</summary>
    UpdateShowSteward,

    Connected,
}

public enum FaceStyle
{
    Normal,

    /// <summary>On: the app's accent, as a lit web deck key.</summary>
    Lit,

    /// <summary>Not available now (OBS not connected, nothing to skip).</summary>
    Dim,

    /// <summary>Needs the streamer: press again to confirm, ShowSteward refused to connect.</summary>
    Warn,

    /// <summary>The action could not run.</summary>
    Bad,

    /// <summary>Done.</summary>
    Good,
}

/// <summary>A key or dial picture: an icon, a title, a smaller line, or a big number in place of the icon.</summary>
/// <param name="Bar">A level from 0 to 100, drawn as a bar under the big number in place of the smaller line.</param>
public sealed record Face(string Icon, string Title, string? Sub, FaceStyle Style, string? Big = null, double? Bar = null);

public static class Faces
{
    /// <summary>The key's face while there's no connection: the same on every ShowSteward key.</summary>
    public static Face? ForStatus(LinkStatus status) => status switch
    {
        LinkStatus.Starting => new Face("refresh", "ShowSteward", "Connecting", FaceStyle.Dim),
        LinkStatus.NotRunning => new Face("power", "ShowSteward", "not running", FaceStyle.Dim),
        LinkStatus.Refused => new Face("plug", "ShowSteward", "can't connect", FaceStyle.Warn),
        LinkStatus.Waiting => new Face("refresh", "ShowSteward", "waiting", FaceStyle.Dim),
        LinkStatus.UpdatePlugin => new Face("refresh", "ShowSteward", "update plugin", FaceStyle.Warn),
        LinkStatus.UpdateShowSteward => new Face("refresh", "ShowSteward", "update the app", FaceStyle.Warn),
        _ => null,
    };

    /// <summary>The words for the Loupedeck app's plugin list, or null when all is well.</summary>
    public static string? StatusMessage(LinkStatus status) => status switch
    {
        LinkStatus.NotRunning => "ShowSteward isn't running. Start it and your keys come back on their own.",
        LinkStatus.Refused => "ShowSteward is running but refused to connect. Quit it and start it again.",
        LinkStatus.Waiting => "ShowSteward asked this plugin to wait. It tries again in a minute.",
        LinkStatus.UpdatePlugin => "Update the plugin: this one is too old for the ShowSteward on this PC.",
        LinkStatus.UpdateShowSteward => "Update ShowSteward: the one on this PC is too old for this plugin.",
        _ => null,
    };

    /// <summary>
    /// Whether a toggle is on, from the state feed; null when it can't be known. The same answers as
    /// remoteActionLit in packages/protocol/src/remote-actions.ts, so every deck's lights agree.
    /// </summary>
    public static bool? Lit(string id, ActionInput input, RemoteState state)
    {
        switch (id)
        {
            case "alerts.pause":
                return state.Alerts?.Paused;
            case "alerts.mute-sounds":
                return state.Alerts?.SoundsMuted;
            case "alerts.hold":
                return state.Alerts?.Held;
            case "read-aloud.pause":
                return state.ReadAloudPaused;
            case "music.play-pause":
                return state.Music?.Playing;
            case "music.mute":
                return state.Music is null ? null : state.Music.StreamVolume == 0;
            case "music.lower":
                return state.Music?.Lowered;
            case "obs.scene":
                return state.Obs is not null && input.Target is not null ? state.Obs.Scene == input.Target : null;
            case "obs.mic":
            {
                if (state.Obs is null)
                {
                    return null;
                }

                var mic = input.Target is not null ? state.Obs.Mics.FirstOrDefault(m => m.Name == input.Target) : state.Obs.Mics.FirstOrDefault();
                return mic?.Muted;
            }

            case "obs.record":
                return state.Obs?.Recording;
            case "chat.slow":
                return state.Chat is null ? null : state.Chat.SlowSeconds is not null;
            case "chat.followers-only":
                return state.Chat?.FollowersOnly;
            case "chat.subs-only":
                return state.Chat?.SubsOnly;
            case "chat.emotes-only":
                return state.Chat?.EmotesOnly;
            case "chat.unique":
                return state.Chat?.Unique;
            case "shield.toggle":
                return state.Shield;
            case "panic.press":
                return state.Panic?.IsSetOff;
            case "shows.start-end":
                return state.Show is not null;
            case "warnings.show":
                return state.Warnings is null ? null : state.Warnings.Count > 0;
            case "overlay.whole":
                return state.Overlay is null ? null : state.Overlay.HiddenBy is not null;
            case "overlay.widget":
                return state.Overlay is not null && input.Target is not null ? state.Overlay.Shown(input.Target, input.Layout) : null;
            case "mixer.mute":
            case "mixer.ears-mute":
                // While the mixer is off it mutes nothing, so the key is dark.
                return state.Mixer is { On: false } ? false : state.Mixer?.Sound(input.Target) is { } sound ? MixerActions.HeardBy(id, sound).Muted : null;
            default:
                return null;
        }
    }

    /// <summary>A key's face while connected. <paramref name="state"/> is null until the first state arrives.</summary>
    public static Face ForKey(string param, Catalogue catalogue, RemoteState? state)
    {
        if (!ActionParam.TryDecode(param, out var id, out var input))
        {
            return new Face("help", "Choose an action", null, FaceStyle.Dim);
        }

        var info = catalogue.Action(id);
        var icon = info?.Icon is { Length: > 0 } i ? i : "grid";
        var title = info?.Short is { Length: > 0 } s ? s : id;
        var target = catalogue.TargetName(id, input.Target);
        if (info is null && catalogue.List.Actions.Count > 0)
        {
            return new Face("alert", title, "Not in this version", FaceStyle.Dim);
        }

        if (state is null)
        {
            return new Face(icon, target ?? title, null, FaceStyle.Normal);
        }

        var lit = Lit(id, input, state);
        var style = lit == true ? FaceStyle.Lit : FaceStyle.Normal;
        string? sub = lit switch
        {
            true => "On",
            false => "Off",
            null => null,
        };

        switch (id)
        {
            // Red while it is on, as on the dashboard. Pressing it again never undoes it: "Undo panic" does.
            case "panic.press":
                return lit == true ? new Face(icon, "Panic on", state.Panic?.Held is > 0 and var held ? $"{held} held" : null, FaceStyle.Bad) : new Face(icon, title, "Press twice", FaceStyle.Normal);
            case "panic.undo":
                return new Face(icon, title, state.Panic?.IsOn == true ? "Panic is on" : "Panic is off", state.Panic?.IsOn == true ? FaceStyle.Warn : FaceStyle.Dim);
            // D-45: "All good", or red with what is wrong.
            case "warnings.show" when state.Warnings is { } warnings:
                if (warnings.Count == 0)
                {
                    return new Face("check", "All good", null, FaceStyle.Normal);
                }

                return warnings.Count == 1 && warnings.First is { } first
                    ? new Face(first.Icon, first.Short, "Press to see", FaceStyle.Bad)
                    : new Face("alert", $"{warnings.Count} problems", "Press to see", FaceStyle.Bad);
            case "shows.next" or "shows.back" when state.Show is null:
                return new Face(icon, title, "No show running", FaceStyle.Dim);
            case "shows.next":
                return new Face(icon, title, TimeLeft(state.Show!, DateTimeOffset.UtcNow) ?? state.Show!.Part, FaceStyle.Normal);
            case "shows.start-end":
                return state.Show is { } show ? new Face(icon, show.Part, $"Part {show.Number} of {show.Parts}", style) : new Face(icon, title, null, style);
            case "obs.scene":
                return state.Obs is null
                    ? new Face(icon, input.Target ?? title, "OBS not connected", FaceStyle.Dim)
                    : new Face(icon, input.Target ?? title, lit == true ? "Showing" : null, style);
            case "obs.mic":
                if (state.Obs is null)
                {
                    return new Face("micoff", target ?? "Mic", "OBS not connected", FaceStyle.Dim);
                }

                return lit is null
                    ? new Face("micoff", target ?? "Mic", "No mic found", FaceStyle.Dim)
                    : new Face(lit == true ? "micoff" : "mic", target ?? "Mic", lit == true ? "Muted" : "Live", style);
            case "obs.record" or "obs.chapter" or "obs.replay" when state.Obs is null:
                return new Face(icon, title, "OBS not connected", FaceStyle.Dim);
            case "music.play-pause" when state.Music is { } music:
                return new Face(music.Playing ? "pause" : "play", "Music", music.Playing ? NowPlaying(music) ?? "Playing" : "Paused", style);
            case "music.next" or "music.previous":
                return new Face(icon, title, state.Music is { Playing: true } playing ? NowPlaying(playing) : null, FaceStyle.Normal);
            case "music.mute":
                return new Face(lit == true ? "volumeoff" : "volume", title, lit == true ? "Muted" : null, style);
            case "music.lower":
                return new Face(icon, title, lit == true ? "Lowered" : null, style);
            case "alerts.hold" when state.Alerts is { } alerts:
                return new Face(icon, title, lit == true ? $"{alerts.HeldCount} waiting" : null, style);
            case "alerts.pause" when lit is not null:
                return new Face(lit == true ? "play" : "pause", lit == true ? "Alerts paused" : title, null, style);
            case "chat.slow" when state.Chat?.SlowSeconds is { } seconds:
                return new Face(icon, title, $"On, {seconds}s", style);
            case "twitch.ad" when input.Value is { } adSeconds:
                return new Face(icon, title, $"{adSeconds.ToString(CultureInfo.InvariantCulture)} seconds", FaceStyle.Normal);
            case "polls.end":
                return state.Poll?.Running == true ? new Face(icon, title, "Poll running", FaceStyle.Normal) : new Face(icon, title, "No poll", FaceStyle.Dim);
            case "predictions.lock":
                return state.Prediction?.Status == "open"
                    ? new Face(icon, title, "Taking bets", FaceStyle.Normal)
                    : new Face(icon, title, state.Prediction?.Status == "locked" ? "Locked" : "No prediction", FaceStyle.Dim);
            case "read-aloud.skip":
                return new Face(icon, title, state.ReadingAloud == true ? "Reading" : null, state.ReadingAloud == false ? FaceStyle.Dim : FaceStyle.Normal);
            case "read-aloud.pause" when lit is not null:
                return new Face(lit == true ? "play" : "pause", lit == true ? "Reading paused" : title, null, style);
            case "counters.add" or "counters.subtract" or "counters.reset" or "counters.set" when state.Counters is { } counters:
            {
                var counter = counters.FirstOrDefault(c => c.Id == input.Target);
                return counter is null
                    ? new Face(icon, target ?? "Counter", "Deleted", FaceStyle.Dim)
                    : new Face(icon, counter.Name, title, FaceStyle.Normal, counter.Value.ToString("N0", CultureInfo.InvariantCulture));
            }

            // Decision 81: Mute is lit while its sound is muted; Louder and Quieter show how loud it is. The same for the headphones.
            case "mixer.mute" or "mixer.louder" or "mixer.quieter" or "mixer.ears-mute" or "mixer.ears-louder" or "mixer.ears-quieter":
            {
                if (state.Mixer is null)
                {
                    return new Face(icon, target ?? title, "Not known", FaceStyle.Dim);
                }

                var sound = state.Mixer.Sound(input.Target);
                var name = sound?.Name ?? target ?? "Sound";
                if (!state.Mixer.On)
                {
                    return new Face(icon, name, "Mixer is off", FaceStyle.Dim);
                }

                if (sound is null)
                {
                    return new Face(icon, name, "Taken out", FaceStyle.Dim);
                }

                var heard = MixerActions.HeardBy(id, sound);
                var level = Percent(heard.Volume);
                return id == MixerActions.MuteOf(id)
                    ? new Face(SoundIcon(id, sound), name, heard.Muted ? "Muted" : level, style)
                    : new Face(icon, name, heard.Muted ? $"{title}, muted" : title, FaceStyle.Normal, level);
            }

            // Decision record 48: lit while it shows; the whole overlay's key is lit while it is hidden, red when the panic button hides it.
            case "overlay.widget" when state.Overlay is not null:
                return lit is null
                    ? new Face("eyeoff", target ?? "Widget", "Not in a layout", FaceStyle.Dim)
                    : new Face(lit == true ? "eye" : "eyeoff", target ?? title, lit == true ? "Showing" : "Hidden", style);
            case "overlay.whole" when state.Overlay is { } overlay:
                return overlay.HiddenBy switch
                {
                    "panic" => new Face("eyeoff", "Overlay hidden", "By panic", FaceStyle.Bad),
                    null => new Face("eye", title, "Showing", FaceStyle.Normal),
                    _ => new Face("eyeoff", "Overlay hidden", null, FaceStyle.Lit),
                };
            // Decision 68 (S-22-giveaways): the count and time left while it is open, the claim countdown while a winner waits.
            case "giveaways.run":
                if (target is null)
                {
                    return new Face(icon, title, "Deleted", FaceStyle.Dim);
                }

                return state.Giveaway is { Phase: "open" } running && running.Giveaway == input.Target
                    ? new Face(icon, target, Countdown(running.EndsAt, " left") ?? "Open", FaceStyle.Lit, Count(running))
                    : new Face(icon, target, title, FaceStyle.Normal);
            case "giveaways.close":
                return state.Giveaway is { Phase: "open" } open
                    ? new Face(icon, title, Countdown(open.EndsAt, " left") ?? "Open", FaceStyle.Lit, Count(open))
                    : new Face(icon, title, "No giveaway open", FaceStyle.Dim);
            case "giveaways.draw":
                return state.Giveaway?.Phase switch
                {
                    "closed" => new Face(icon, title, $"{Count(state.Giveaway)} in", FaceStyle.Lit),
                    "open" => new Face(icon, title, "Entries open", FaceStyle.Dim),
                    "winner" => new Face(icon, title, "Waiting for Accept", FaceStyle.Dim),
                    _ => new Face(icon, title, "No giveaway open", FaceStyle.Dim),
                };
            case "giveaways.accept" or "giveaways.redraw":
                return state.Giveaway is { Phase: "winner", ClaimUntil: { } until }
                    ? new Face("clock", title, "to answer", FaceStyle.Lit, Countdown(until, "") ?? "0:00")
                    : new Face(icon, title, "No winner waiting", FaceStyle.Dim);
            case "commands.run" or "effects.play" or "rules.run" or "music.playlist" or "wheels.spin" or "overlay.game":
                return target is null ? new Face(icon, title, "Deleted", FaceStyle.Dim) : new Face(icon, target, title, FaceStyle.Normal);
        }

        if (info?.Kind == "toggle" && lit is null)
        {
            var why = id.Split('.')[0] switch
            {
                "obs" => "OBS not connected",
                "chat" or "shield" => "Waiting for Twitch",
                _ => "Not known",
            };
            return new Face(icon, title, why, FaceStyle.Dim);
        }

        return new Face(icon, title, sub, style);
    }

    /// <summary>A dial's face: what it sets and its level now.</summary>
    public static Face ForDial(string param, Catalogue catalogue, double? value)
    {
        ActionParam.TryDecode(param, out var id, out var input);
        var info = catalogue.Action(id);
        if (id == "counters.set")
        {
            var name = catalogue.TargetName(id, input.Target) ?? "Counter";
            return new Face("hash", name, "Turn to count", FaceStyle.Normal, value?.ToString("N0", CultureInfo.InvariantCulture) ?? "-");
        }

        var title = info?.Short is { Length: > 0 } s ? s : id;
        var big = value is null ? "-" : FormatLevel(id, value.Value);
        return new Face(info?.Icon is { Length: > 0 } i ? i : "sliders", title, info?.Value?.Label, FaceStyle.Normal, big);
    }

    /// <summary>
    /// Decision 81: the dial of one of the mixer's sounds: its name, its volume and a bar with its icon, red while viewers can't
    /// hear it. One for the headphones has those for its icon, and is dimmed while it is silent there.
    /// <paramref name="level"/>: the level just turned to, before ShowSteward's own has come back; null for the feed's.
    /// </summary>
    public static Face ForMixerDial(string param, Catalogue catalogue, RemoteState? state, double? level)
    {
        ActionParam.TryDecode(param, out var id, out var input);
        var sound = state?.Mixer?.Sound(input.Target);
        var name = sound?.Name ?? catalogue.TargetName(id, input.Target) ?? "Sound";
        if (state?.Mixer is { On: false })
        {
            return new Face("sliders", name, "Mixer is off", FaceStyle.Dim, "Off");
        }

        if (sound is null)
        {
            return new Face("sliders", name, state?.Mixer is null ? null : "Taken out", FaceStyle.Dim, "-");
        }

        var heard = MixerActions.HeardBy(id, sound);
        var volume = level ?? heard.Volume;
        var style = !heard.Muted ? FaceStyle.Normal : MixerActions.IsEars(id) ? FaceStyle.Dim : FaceStyle.Bad;
        return new Face(SoundIcon(id, sound), name, null, style, heard.Muted && level is null ? "Muted" : Percent(volume), volume);
    }

    /// <summary>The level one of the mixer's dials starts turning from; null while it can't be turned (off, taken out, not known).</summary>
    public static double? MixerLevel(string param, RemoteState? state) =>
        ActionParam.TryDecode(param, out var id, out var input) && state?.Mixer is { On: true } mixer && mixer.Sound(input.Target) is { } sound
            ? MixerActions.HeardBy(id, sound).Volume
            : null;

    /// <summary>The sound's own icon, or the headphones; crossed out while it is muted (mixerMuteIcon in packages/protocol/src/remote-actions.ts).</summary>
    private static string SoundIcon(string id, MixerSoundState sound) => (MixerActions.IsEars(id), MixerActions.HeardBy(id, sound).Muted) switch
    {
        (true, true) => "volumeoff",
        (true, false) => "headphones",
        (false, true) => sound.Icon == "mic" ? "micoff" : "volumeoff",
        _ => sound.Icon is { Length: > 0 } i ? i : "volume",
    };

    private static string Percent(double value) => $"{Math.Round(value).ToString(CultureInfo.InvariantCulture)}%";

    /// <summary>The level as the dial shows it: volumes are percentages.</summary>
    public static string FormatLevel(string id, double value)
    {
        var rounded = Math.Round(value).ToString(CultureInfo.InvariantCulture);
        return id.StartsWith("music.", StringComparison.Ordinal) && id.EndsWith("-volume", StringComparison.Ordinal) ? $"{rounded}%" : rounded;
    }

    /// <summary>How long the part still has, as every deck says it: showTimeLeft in packages/protocol/src/remote-actions.ts.</summary>
    public static string? TimeLeft(ShowState show, DateTimeOffset now)
    {
        if (show.PartEndsAt is not { } endsAt)
        {
            return null;
        }

        var left = endsAt - now.ToUnixTimeMilliseconds();
        if (left > 0)
        {
            return $"{(left + 59_999) / 60_000}m left";
        }

        return -left < 60_000 ? "Time's up" : $"{-left / 60_000}m over";
    }

    /// <summary>"3:12 left" or "0:42": the time to a moment, as m:ss, never below 0:00; null without one.</summary>
    public static string? Countdown(long? at, string words)
    {
        if (at is not { } when)
        {
            return null;
        }

        var seconds = Math.Max(0, (when - DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 999) / 1000);
        return $"{seconds / 60}:{(seconds % 60).ToString("00", CultureInfo.InvariantCulture)}{words}";
    }

    private static string Count(GiveawayState giveaway) => giveaway.Count.ToString("N0", CultureInfo.InvariantCulture);

    private static string? NowPlaying(MusicState music) => string.IsNullOrWhiteSpace(music.Title) ? null : music.Title;
}
