// What the plugin offers in the Loupedeck app's action list, made from ShowSteward's own action list
// (GET /actions, the deck's list) and what its actions can point at (GET /choices). So the Loupedeck
// offers the same actions as hotkeys, the web deck and the Stream Deck, with nothing configured twice.
namespace Loupedeck.ShowStewardPlugin.Remote;

using System.Globalization;
using System.Text;

/// <summary>An action's input, as POST /actions/run takes it. <see cref="Layout"/>: "Show or hide a widget" in that layout only.</summary>
public sealed record ActionInput(string? Target = null, string? Source = null, double? Value = null, string? Layout = null);

/// <summary>Which of the plugin's Loupedeck actions an entry belongs to.</summary>
public enum EntryKind
{
    /// <summary>A key that does something once (ShowStewardKey).</summary>
    Key,

    /// <summary>A key that is on or off, with two states (ShowStewardSwitch).</summary>
    Switch,

    /// <summary>A dial for anything the action list marks as a slider (ShowStewardDial).</summary>
    Dial,

    /// <summary>A dial that counts a counter up and down (ShowStewardCounterDial).</summary>
    CounterDial,

    /// <summary>A dial for one of the mixer's sounds: its volume, and its mute when pressed (ShowStewardMixerDial).</summary>
    MixerDial,
}

/// <summary>One item in the Loupedeck's action list. <see cref="Param"/> is what the Loupedeck saves on the key.</summary>
public sealed record Entry(string Param, string ActionId, ActionInput Input, string DisplayName, string Group, EntryKind Kind);

/// <summary>
/// The text the Loupedeck stores for a key: the action's id, then its input. "alerts.pause",
/// "obs.scene|t:Just%20Chatting", "twitch.ad|v:90", "overlay.widget|t:chat|l:brb". Stable, so a key keeps working when lists change.
/// </summary>
public static class ActionParam
{
    public static string Encode(string actionId, ActionInput? input = null)
    {
        var text = new StringBuilder(actionId);
        if (input?.Target is { } target)
        {
            text.Append("|t:").Append(Uri.EscapeDataString(target));
        }

        if (input?.Source is { } source)
        {
            text.Append("|s:").Append(Uri.EscapeDataString(source));
        }

        if (input?.Value is { } value)
        {
            text.Append("|v:").Append(value.ToString(CultureInfo.InvariantCulture));
        }

        if (input?.Layout is { } layout)
        {
            text.Append("|l:").Append(Uri.EscapeDataString(layout));
        }

        return text.ToString();
    }

    public static bool TryDecode(string? param, out string actionId, out ActionInput input)
    {
        actionId = "";
        input = new ActionInput();
        if (string.IsNullOrWhiteSpace(param))
        {
            return false;
        }

        var parts = param.Split('|');
        actionId = parts[0];
        if (actionId.Length == 0 || actionId.Length > 64)
        {
            return false;
        }

        string? target = null, source = null, layout = null;
        double? value = null;
        foreach (var part in parts.Skip(1))
        {
            if (part.Length < 2 || part[1] != ':')
            {
                return false;
            }

            var rest = part[2..];
            switch (part[0])
            {
                case 't':
                    target = Uri.UnescapeDataString(rest);
                    break;
                case 's':
                    source = Uri.UnescapeDataString(rest);
                    break;
                case 'l':
                    layout = Uri.UnescapeDataString(rest);
                    break;
                case 'v' when double.TryParse(rest, NumberStyles.Float, CultureInfo.InvariantCulture, out var v):
                    value = v;
                    break;
                default:
                    return false;
            }
        }

        input = new ActionInput(target, source, value, layout);
        return true;
    }
}

/// <summary>The mixer's actions come twice: for the stream, and ("mixer.ears-mute") for the streamer's own headphones.</summary>
public static class MixerActions
{
    private const string Ears = "mixer.ears-";

    public static bool IsEars(string id) => id.StartsWith(Ears, StringComparison.Ordinal);

    /// <summary>What a dial's press runs: the mute of the side that it turns.</summary>
    public static string MuteOf(string id) => IsEars(id) ? "mixer.ears-mute" : "mixer.mute";

    /// <summary>A sound as this action's side hears it.</summary>
    public static MixerHeardState HeardBy(string id, MixerSoundState sound) => IsEars(id) ? sound.Ears : sound;
}

public sealed class Catalogue
{
    /// <summary>Twitch's ad lengths: "Run an ad" is offered once for each.</summary>
    public static readonly int[] AdLengths = [30, 60, 90, 120, 180];

    public static readonly Catalogue Empty = new(new RemoteActionList(), new RemoteChoices());

    private readonly Dictionary<string, RemoteActionInfo> actions;
    private readonly Dictionary<string, string> groupLabels;

    private Catalogue(RemoteActionList list, RemoteChoices choices)
    {
        this.List = list;
        this.Choices = choices;
        this.actions = list.Actions.GroupBy(a => a.Id).ToDictionary(g => g.Key, g => g.First());
        this.groupLabels = list.Groups.GroupBy(g => g.Id).ToDictionary(g => g.Key, g => g.First().Label);
        this.Entries = this.Build();
    }

    public RemoteActionList List { get; }

    public RemoteChoices Choices { get; }

    public IReadOnlyList<Entry> Entries { get; }

    public IEnumerable<Entry> OfKind(EntryKind kind) => this.Entries.Where(e => e.Kind == kind);

    public RemoteActionInfo? Action(string id) => this.actions.GetValueOrDefault(id);

    public static Catalogue Create(RemoteActionList? list, RemoteChoices? choices) => new(list ?? new RemoteActionList(), choices ?? new RemoteChoices());

    /// <summary>Which of the plugin's Loupedeck actions runs this action id: toggles (and the hold action, latched) are switches.</summary>
    public static EntryKind KindOf(RemoteActionInfo info) => info.Kind switch
    {
        "toggle" or "hold" => EntryKind.Switch,
        "slider" when info.Target == "mixer-channel" => EntryKind.MixerDial,
        "slider" => EntryKind.Dial,
        _ => EntryKind.Key,
    };

    /// <summary>The name of what an action points at ("Gameplay", "Deaths"), or null.</summary>
    public string? TargetName(string actionId, string? target)
    {
        if (target is null || this.Action(actionId)?.Target is not { } kind)
        {
            return target;
        }

        return kind switch
        {
            "command" => this.Choices.Commands.FirstOrDefault(c => c.Id == target)?.Name,
            "rule" => this.Choices.Rules.FirstOrDefault(c => c.Id == target)?.Name,
            "animation" => this.Choices.Animations.FirstOrDefault(c => c.Id == target)?.Name,
            "counter" => this.Choices.Counters.FirstOrDefault(c => c.Id == target)?.Name,
            "playlist" => this.Choices.Playlists.FirstOrDefault(c => c.Id == target)?.Name,
            "wheel" => this.Choices.Wheels.FirstOrDefault(c => c.Id == target)?.Name,
            "giveaway" => this.Choices.Giveaways.FirstOrDefault(c => c.Id == target)?.Name,
            "game-layout" => this.Choices.GameLayouts.FirstOrDefault(c => c.Id == target)?.Name,
            "mixer-channel" => this.Choices.MixerChannels.FirstOrDefault(c => c.Id == target)?.Name,
            "widget" => this.Choices.Widgets.FirstOrDefault(c => c.Id == target)?.Name,
            _ => target,
        };
    }

    public int CounterStep(string counterId) => Math.Max(1, this.Choices.Counters.FirstOrDefault(c => c.Id == counterId)?.Step ?? 1);

    /// <summary>The lowest a counter goes, or null when ShowSteward doesn't say.</summary>
    public long? CounterMin(string counterId) => this.Choices.Counters.FirstOrDefault(c => c.Id == counterId)?.Min;

    private string GroupLabel(RemoteActionInfo info) => this.groupLabels.GetValueOrDefault(info.Group) ?? info.Group;

    private List<Entry> Build()
    {
        var entries = new List<Entry>();
        foreach (var info in this.List.Actions)
        {
            var group = this.GroupLabel(info);
            var kind = KindOf(info);
            void Add(ActionInput input, string name) => entries.Add(new Entry(ActionParam.Encode(info.Id, input), info.Id, input, name, group, kind));

            switch (info.Target)
            {
                case null when info.Id == "twitch.ad":
                    foreach (var seconds in AdLengths.Where(s => info.Value is null || (s >= info.Value.Min && s <= info.Value.Max)))
                    {
                        Add(new ActionInput(Value: seconds), $"Run a {seconds} second ad");
                    }

                    break;
                case null:
                    Add(new ActionInput(), info.Label);
                    break;
                case "scene":
                    foreach (var scene in this.Choices.Scenes)
                    {
                        Add(new ActionInput(scene), $"{info.Label}: {scene}");
                    }

                    break;
                case "input":
                    if (info.TargetOptional)
                    {
                        Add(new ActionInput(), $"{info.Label}: the first mic");
                    }

                    foreach (var mic in this.Choices.Inputs)
                    {
                        Add(new ActionInput(mic), $"{info.Label}: {mic}");
                    }

                    break;
                case "counter" when info.Id == "counters.set":
                    // Keys don't set a counter to a number; a counter's dial does (below).
                    break;
                case "counter":
                    foreach (var counter in this.Choices.Counters)
                    {
                        Add(new ActionInput(counter.Id), $"{info.Label}: {counter.Name}");
                    }

                    break;
                case "command":
                    foreach (var c in this.Choices.Commands)
                    {
                        Add(new ActionInput(c.Id), $"{info.Label}: {c.Name}");
                    }

                    break;
                case "rule":
                    foreach (var c in this.Choices.Rules)
                    {
                        Add(new ActionInput(c.Id), $"{info.Label}: {c.Name}");
                    }

                    break;
                case "animation":
                    foreach (var c in this.Choices.Animations)
                    {
                        Add(new ActionInput(c.Id), $"{info.Label}: {c.Name}");
                    }

                    break;
                case "playlist":
                    foreach (var c in this.Choices.Playlists)
                    {
                        Add(new ActionInput(c.Id), $"{info.Label}: {c.Name}");
                    }

                    break;
                case "wheel":
                    foreach (var c in this.Choices.Wheels)
                    {
                        Add(new ActionInput(c.Id), $"{info.Label}: {c.Name}");
                    }

                    break;

                // Decision 68: a key for each saved giveaway.
                case "giveaway":
                    foreach (var c in this.Choices.Giveaways)
                    {
                        Add(new ActionInput(c.Id), $"{info.Label}: {c.Name}");
                    }

                    break;

                // Decision 77: a key for Default and one for each game.
                case "game-layout":
                    foreach (var c in this.Choices.GameLayouts)
                    {
                        Add(new ActionInput(c.Id), $"{info.Label}: {c.Name}");
                    }

                    break;

                // Decision 81: for each of the mixer's sounds a dial named after it, Louder and Quieter keys, and a Mute
                // switch; and the same for the streamer's own headphones.
                case "mixer-channel":
                    foreach (var c in this.Choices.MixerChannels)
                    {
                        Add(
                            new ActionInput(c.Id),
                            kind != EntryKind.MixerDial ? $"{info.Label}: {c.Name}" : MixerActions.IsEars(info.Id) ? $"{c.Name}, in your headphones" : c.Name);
                    }

                    break;

                // Decision record 48: each widget in every layout that has it, and in each one alone when it is in more than one.
                // A switch: one press shows it, the next hides it. A time to put it back needs a deck button's settings.
                case "widget":
                    foreach (var w in this.Choices.Widgets)
                    {
                        Add(new ActionInput(w.Id), $"{info.Label}: {w.Name}");
                        if (w.Layouts.Count < 2)
                        {
                            continue;
                        }

                        foreach (var layout in this.Choices.Layouts.Where(l => w.Layouts.Contains(l.Id)))
                        {
                            Add(new ActionInput(w.Id, Layout: layout.Id), $"{info.Label}: {w.Name}, only in {layout.Name}");
                        }
                    }

                    break;

                // A filter needs its OBS source and name typed in, and a saved poll or prediction is
                // written in the deck editor: the Loupedeck has nowhere to keep those, so they stay on
                // the web deck and Stream Deck.
                default:
                    break;
            }
        }

        // A dial for each counter. Its saved text is "counters.set", as version 1.0 wrote it, though turning
        // one adds and takes away (ShowStewardCounterDial).
        if (this.Action("counters.set") is { } set)
        {
            foreach (var counter in this.Choices.Counters)
            {
                var input = new ActionInput(counter.Id);
                entries.Add(new Entry(ActionParam.Encode(set.Id, input), set.Id, input, counter.Name, this.GroupLabel(set), EntryKind.CounterDial));
            }
        }

        return entries;
    }
}
