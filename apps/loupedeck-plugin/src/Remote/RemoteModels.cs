// What ShowSteward's Remote API sends (docs/v2/12-remote-api.md; packages/protocol/src/remote-actions.ts).
// Read with System.Text.Json's web defaults (camelCase). Fields the plugin doesn't use are left out.
//
// The plugin and ShowSteward are installed apart, so their versions can differ: lists are read item by
// item and the state part by part, and what can't be read is left out or not known, never guessed.
namespace Loupedeck.ShowStewardPlugin.Remote;

using System.Text.Json;
using System.Text.Json.Serialization;

public static class RemoteJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) { RespectNullableAnnotations = true };

    public static T? Parse<T>(string json) where T : class
    {
        try
        {
            return JsonSerializer.Deserialize<T>(json, Options);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>The text as an object, read by <paramref name="read"/>; null when it isn't one.</summary>
    public static T? ParseObject<T>(string json, Func<JsonElement, T?> read) where T : class
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            return doc.RootElement.ValueKind == JsonValueKind.Object ? read(doc.RootElement) : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>One part of an object; null when it is missing, null or not as the plugin knows it.</summary>
    public static T? Part<T>(JsonElement from, string name)
    {
        try
        {
            return from.TryGetProperty(name, out var part) ? part.Deserialize<T>(Options) : default;
        }
        catch (JsonException)
        {
            return default;
        }
    }

    /// <summary>The items of a list the plugin can read; null when it isn't a list.</summary>
    public static List<T>? Items<T>(JsonElement from, string name) where T : class
    {
        if (!from.TryGetProperty(name, out var list) || list.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        var items = new List<T>();
        foreach (var item in list.EnumerateArray())
        {
            try
            {
                if (item.Deserialize<T>(Options) is { } read)
                {
                    items.Add(read);
                }
            }
            catch (JsonException)
            {
            }
        }

        return items;
    }
}

// ---------------------------------------------------------------- GET /actions

public sealed class RemoteActionValue
{
    public string Label { get; set; } = "";
    public double Min { get; set; }
    public double Max { get; set; }
    public double? Default { get; set; }
}

public sealed class RemoteActionInfo
{
    [JsonRequired]
    public string Id { get; set; } = "";
    public string Group { get; set; } = "";
    /// <summary>S-20's and S-22's words: "Pause or resume alerts".</summary>
    public string Label { get; set; } = "";
    /// <summary>A deck key's words: "Pause alerts".</summary>
    public string Short { get; set; } = "";
    public string Icon { get; set; } = "";
    /// <summary>press, toggle, slider or hold.</summary>
    public string Kind { get; set; } = "press";
    public string Scope { get; set; } = "control";
    public string? Target { get; set; }
    public bool TargetOptional { get; set; }
    public RemoteActionValue? Value { get; set; }
    public bool AskFirst { get; set; }
}

public sealed class RemoteActionGroup
{
    public string Id { get; set; } = "";
    public string Label { get; set; } = "";
}

public sealed class RemoteActionList
{
    public List<RemoteActionGroup> Groups { get; set; } = [];
    public List<RemoteActionInfo> Actions { get; set; } = [];

    /// <summary>Null when it isn't an action list at all.</summary>
    public static RemoteActionList? Read(string json) => RemoteJson.ParseObject(
        json,
        o => RemoteJson.Items<RemoteActionInfo>(o, "actions") is { } actions
            ? new RemoteActionList { Groups = RemoteJson.Items<RemoteActionGroup>(o, "groups") ?? [], Actions = actions }
            : null);
}

// ---------------------------------------------------------------- GET /choices

public sealed class NamedChoice
{
    [JsonRequired]
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
}

public sealed class CounterChoice
{
    [JsonRequired]
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public int Step { get; set; } = 1;

    /// <summary>The lowest it goes; null when ShowSteward doesn't say.</summary>
    public long? Min { get; set; }
}

/// <summary>A widget on the overlay (decision record 48), once whatever layouts it is in.</summary>
public sealed class WidgetChoice
{
    [JsonRequired]
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";

    /// <summary>The layouts (by id) that have it.</summary>
    public List<string> Layouts { get; set; } = [];
}

public sealed class RemoteChoices
{
    public List<NamedChoice> Commands { get; set; } = [];
    public List<NamedChoice> Rules { get; set; } = [];
    public List<NamedChoice> Animations { get; set; } = [];
    public List<string> Scenes { get; set; } = [];
    public List<string> Inputs { get; set; } = [];
    public List<CounterChoice> Counters { get; set; } = [];
    public List<NamedChoice> Playlists { get; set; } = [];
    public List<NamedChoice> Wheels { get; set; } = [];

    /// <summary>Decision 68: the saved giveaways, for "Run a giveaway"; none from an older ShowSteward.</summary>
    public List<NamedChoice> Giveaways { get; set; } = [];

    /// <summary>Decision 77: Default, then the games, for "Game layout"; none before a game is added, or from an older ShowSteward.</summary>
    public List<NamedChoice> GameLayouts { get; set; } = [];

    /// <summary>Decision 81: the mixer's sounds, in its order, whether or not it is on; none where it can't run, or from an older ShowSteward.</summary>
    public List<NamedChoice> MixerChannels { get; set; } = [];

    /// <summary>The overlay's layouts, in tab order; none from an older ShowSteward.</summary>
    public List<NamedChoice> Layouts { get; set; } = [];

    /// <summary>What "Show or hide a widget" can point at.</summary>
    public List<WidgetChoice> Widgets { get; set; } = [];

    /// <summary>Null when it isn't a set of choices at all.</summary>
    public static RemoteChoices? Read(string json) => RemoteJson.ParseObject(
        json,
        o => new RemoteChoices
        {
            Commands = RemoteJson.Items<NamedChoice>(o, "commands") ?? [],
            Rules = RemoteJson.Items<NamedChoice>(o, "rules") ?? [],
            Animations = RemoteJson.Items<NamedChoice>(o, "animations") ?? [],
            Scenes = RemoteJson.Items<string>(o, "scenes") ?? [],
            Inputs = RemoteJson.Items<string>(o, "inputs") ?? [],
            Counters = RemoteJson.Items<CounterChoice>(o, "counters") ?? [],
            Playlists = RemoteJson.Items<NamedChoice>(o, "playlists") ?? [],
            Wheels = RemoteJson.Items<NamedChoice>(o, "wheels") ?? [],
            Giveaways = RemoteJson.Items<NamedChoice>(o, "giveaways") ?? [],
            GameLayouts = RemoteJson.Items<NamedChoice>(o, "gameLayouts") ?? [],
            MixerChannels = RemoteJson.Items<NamedChoice>(o, "mixerChannels") ?? [],
            Layouts = RemoteJson.Items<NamedChoice>(o, "layouts") ?? [],
            Widgets = RemoteJson.Items<WidgetChoice>(o, "widgets") ?? [],
        });
}

// ---------------------------------------------------------------- GET /state and the feed

public sealed class AlertsState
{
    [JsonRequired]
    public bool Paused { get; set; }
    [JsonRequired]
    public bool Held { get; set; }
    public int HeldCount { get; set; }
    [JsonRequired]
    public bool SoundsMuted { get; set; }
}

public sealed class MusicState
{
    [JsonRequired]
    public bool Playing { get; set; }
    public string? Title { get; set; }
    public string? Artist { get; set; }
    [JsonRequired]
    public double StreamVolume { get; set; }
    [JsonRequired]
    public double ListenVolume { get; set; }
    [JsonRequired]
    public bool Lowered { get; set; }
}

public sealed class MicState
{
    [JsonRequired]
    public string Name { get; set; } = "";
    [JsonRequired]
    public bool Muted { get; set; }
}

public sealed class ObsState
{
    public string? Scene { get; set; }
    public List<string> Scenes { get; set; } = [];
    public List<MicState> Mics { get; set; } = [];
    [JsonRequired]
    public bool Recording { get; set; }
}

public sealed class ChatState
{
    [JsonRequired]
    public int? SlowSeconds { get; set; }
    [JsonRequired]
    public bool FollowersOnly { get; set; }
    [JsonRequired]
    public bool SubsOnly { get; set; }
    [JsonRequired]
    public bool EmotesOnly { get; set; }
    [JsonRequired]
    public bool Unique { get; set; }
}

/// <summary>The panic button, as far as a key shows it.</summary>
public sealed class PanicState
{
    /// <summary>off, running, on, undoing or undone.</summary>
    [JsonRequired]
    public string Phase { get; set; } = "off";
    public int? Held { get; set; }

    /// <summary>A press does nothing more. While it is being undone, a press sets it off again.</summary>
    public bool IsSetOff => this.Phase is "running" or "on";
    public bool IsOn => this.IsSetOff || this.Phase == "undoing";
}

/// <summary>The show that is running. Times are the PC's, in milliseconds since 1970.</summary>
public sealed class ShowState
{
    [JsonRequired]
    public string Part { get; set; } = "";
    public int Number { get; set; }
    public int Parts { get; set; }
    /// <summary>Null when the part has no length.</summary>
    public long? PartEndsAt { get; set; }
}

public sealed class PollState
{
    [JsonRequired]
    public bool Running { get; set; }
    public string Question { get; set; } = "";
}

public sealed class PredictionState
{
    [JsonRequired]
    public string Status { get; set; } = "";
    public string Question { get; set; } = "";
}

public sealed class CounterState
{
    [JsonRequired]
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    [JsonRequired]
    public long Value { get; set; }
}

/// <summary>Decision 68: the giveaway running now: the saved one it is a run of, its phase, how many are in, and its times.</summary>
public sealed class GiveawayState
{
    /// <summary>The saved giveaway's id; null for Pick someone in chat now.</summary>
    public string? Giveaway { get; set; }

    /// <summary>"open", "closed", "drawing", "winner" or "done".</summary>
    [JsonRequired]
    public string Phase { get; set; } = "";
    public int Count { get; set; }

    /// <summary>When entries close by themselves; null without a timer.</summary>
    public long? EndsAt { get; set; }

    /// <summary>When the latest winner's time to answer runs out; null when nobody is waiting.</summary>
    public long? ClaimUntil { get; set; }
}

/// <summary>A sound's volume and mute, for viewers or in the streamer's own headphones.</summary>
public class MixerHeardState
{
    [JsonRequired]
    public double Volume { get; set; }
    [JsonRequired]
    public bool Muted { get; set; }
}

/// <summary>One of the mixer's sounds (decision 81), as a dial or a key shows it: as viewers hear it, and in the headphones.</summary>
public sealed class MixerSoundState : MixerHeardState
{
    [JsonRequired]
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";

    /// <summary>One of the app's icons: "mic", "monitor", "bell", "music".</summary>
    public string Icon { get; set; } = "";
    [JsonRequired]
    public MixerHeardState Ears { get; set; } = new();
}

/// <summary>Decision 81: the mixer's sounds, in its order. A press while it is off only says that it is off.</summary>
public sealed class MixerState
{
    [JsonRequired]
    public bool On { get; set; }
    public List<MixerSoundState> Channels { get; set; } = [];

    public MixerSoundState? Sound(string? id) => id is null ? null : this.Channels.FirstOrDefault(c => c.Id == id);
}

/// <summary>The warnings on now (D-45): how many, and the first one's short name and icon.</summary>
public sealed class WarningsState
{
    [JsonRequired]
    public int Count { get; set; }
    public WarningFirst? First { get; set; }
}

public sealed class WarningFirst
{
    public string Short { get; set; } = "";
    public string Icon { get; set; } = "alert";
}

/// <summary>A widget on the overlay: the layouts it is showing in, and hidden in.</summary>
public sealed class WidgetShownState
{
    [JsonRequired]
    public string Id { get; set; } = "";
    public List<string> On { get; set; } = [];
    public List<string> Off { get; set; } = [];
}

/// <summary>What the overlay shows (decision record 48).</summary>
public sealed class OverlayState
{
    /// <summary>panic or rule while the whole overlay is hidden; null while it shows.</summary>
    public string? HiddenBy { get; set; }

    /// <summary>The layouts, the one that decides which way a switch goes first.</summary>
    public List<string> Order { get; set; } = [];
    public List<WidgetShownState> Widgets { get; set; } = [];

    /// <summary>Whether a widget is showing, in this layout or the first in Order that has it; null when it is in none.</summary>
    public bool? Shown(string widget, string? layout)
    {
        var w = this.Widgets.FirstOrDefault(x => x.Id == widget);
        if (w is null)
        {
            return null;
        }

        var where = layout ?? this.Order.FirstOrDefault(l => w.On.Contains(l) || w.Off.Contains(l));
        if (where is null)
        {
            return null;
        }

        return w.On.Contains(where) ? true : w.Off.Contains(where) ? false : null;
    }
}

/// <summary>Each part is null while it isn't known: OBS not connected, not signed in, or a part this version can't read.</summary>
public sealed class RemoteState
{
    public AlertsState? Alerts { get; set; }
    public MusicState? Music { get; set; }
    public ObsState? Obs { get; set; }
    public ChatState? Chat { get; set; }
    public bool? Shield { get; set; }
    public PanicState? Panic { get; set; }
    public ShowState? Show { get; set; }
    public PollState? Poll { get; set; }
    public PredictionState? Prediction { get; set; }
    public bool? ReadingAloud { get; set; }
    public bool? ReadAloudPaused { get; set; }
    public List<CounterState>? Counters { get; set; }
    public WarningsState? Warnings { get; set; }
    public OverlayState? Overlay { get; set; }
    public GiveawayState? Giveaway { get; set; }

    /// <summary>Null where the mixer can't run, or from an older ShowSteward.</summary>
    public MixerState? Mixer { get; set; }

    public static RemoteState? Read(JsonElement state) => state.ValueKind != JsonValueKind.Object ? null : new RemoteState
    {
        Alerts = RemoteJson.Part<AlertsState>(state, "alerts"),
        Music = RemoteJson.Part<MusicState>(state, "music"),
        Obs = RemoteJson.Part<ObsState>(state, "obs"),
        Chat = RemoteJson.Part<ChatState>(state, "chat"),
        Shield = RemoteJson.Part<bool?>(state, "shield"),
        Panic = RemoteJson.Part<PanicState>(state, "panic"),
        Show = RemoteJson.Part<ShowState>(state, "show"),
        Poll = RemoteJson.Part<PollState>(state, "poll"),
        Prediction = RemoteJson.Part<PredictionState>(state, "prediction"),
        ReadingAloud = RemoteJson.Part<bool?>(state, "readingAloud"),
        ReadAloudPaused = RemoteJson.Part<bool?>(state, "readAloudPaused"),
        Counters = RemoteJson.Items<CounterState>(state, "counters"),
        Warnings = RemoteJson.Part<WarningsState>(state, "warnings"),
        Overlay = RemoteJson.Part<OverlayState>(state, "overlay"),
        Giveaway = RemoteJson.Part<GiveawayState>(state, "giveaway"),
        Mixer = RemoteJson.Part<MixerState>(state, "mixer"),
    };
}

// ---------------------------------------------------------------- the feed's messages

/// <summary>
/// One message from the feed: "hello" (with the version of the API), "state", and others the plugin
/// has no use for (the web deck's layout, and "beat", which only says ShowSteward is still there).
/// </summary>
public sealed record FeedMessage(string Type, int? Version, RemoteState? State)
{
    public static FeedMessage? Read(string json) => RemoteJson.ParseObject(
        json,
        o => RemoteJson.Part<string>(o, "type") is { } type
            ? new FeedMessage(type, RemoteJson.Part<int?>(o, "version"), o.TryGetProperty("state", out var state) ? RemoteState.Read(state) : null)
            : null);
}

public sealed class ErrorReply
{
    public sealed class ErrorBody
    {
        public string Code { get; set; } = "";
        public string Message { get; set; } = "";
    }

    public ErrorBody? Error { get; set; }
}
