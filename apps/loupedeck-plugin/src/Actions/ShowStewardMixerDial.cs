// A dial for each of the mixer's sounds (decision 81, K-07): the microphone, the game, alerts, music and
// any added since. Turning sets its volume, pressing mutes or unmutes it, and the dial shows its name and
// its volume, red while it is muted. Each sound has a second dial for the streamer's own headphones.
namespace Loupedeck.ShowStewardPlugin;

using System.Collections.Concurrent;
using Loupedeck.ShowStewardPlugin.Remote;

public class ShowStewardMixerDial : PluginDynamicAdjustment
{
    /// <summary>Two per click on a 0 to 100 volume, as the music's dials.</summary>
    private const int Step = 2;

    private readonly DialHelper dials;

    /// <summary>What each dial shows now, so that only one whose name, volume or mute changed is drawn again.</summary>
    private readonly ConcurrentDictionary<string, Face> drawn = new();

    public ShowStewardMixerDial()
        : base(hasReset: true)
    {
        this.dials = new DialHelper(() => this.Plugin as ShowStewardPlugin, StateValue, _ => this.Refresh(), SendVolume, settled: this.Refresh);
    }

    private static Task<RunResult> SendVolume(RemoteSession session, string param, double level)
    {
        ActionParam.TryDecode(param, out var id, out var input);
        return session.RunAsync(id, input with { Value = level });
    }

    private static double? StateValue(string param, RemoteSession session) => Faces.MixerLevel(param, session.State);

    private ShowStewardPlugin? Owner => this.Plugin as ShowStewardPlugin;

    protected override bool OnLoad()
    {
        if (this.Owner is { } owner)
        {
            owner.StatusChanged += this.Refresh;
            owner.StateChanged += this.Refresh;
            owner.CatalogueChanged += this.Rebuild;
        }

        this.Rebuild();
        return true;
    }

    protected override bool OnUnload()
    {
        if (this.Owner is { } owner)
        {
            owner.StatusChanged -= this.Refresh;
            owner.StateChanged -= this.Refresh;
            owner.CatalogueChanged -= this.Rebuild;
        }

        return true;
    }

    protected override void ApplyAdjustment(string actionParameter, int diff)
    {
        if (this.dials.Session is not { } session)
        {
            return;
        }

        if (session.Status != LinkStatus.Connected)
        {
            session.Wake();
            return;
        }

        // Off, taken out, or not known yet: the dial says so already.
        if (this.dials.Value(actionParameter) is not { } level || Faces.MixerLevel(actionParameter, session.State) is null)
        {
            return;
        }

        var next = Math.Clamp(Math.Round(level) + ((double)diff * Step), 0, 100);
        this.dials.Turn(actionParameter, next, next);
    }

    // Pressing the dial (the Loupedeck's "reset") mutes or unmutes the sound. It says which, from what the dial showed.
    protected override async void RunCommand(string actionParameter)
    {
        try
        {
            if (this.dials.Session is not { } session || !ActionParam.TryDecode(actionParameter, out var id, out var input))
            {
                return;
            }

            if (session.Status != LinkStatus.Connected)
            {
                session.Wake();
                return;
            }

            var mute = MixerActions.MuteOf(id);
            var muted = session.State is { } state ? Faces.Lit(mute, input, state) : null;
            var result = await session.RunAsync(mute, input, on: !muted).ConfigureAwait(false);
            if (!result.Ok)
            {
                PluginLog.Info($"{actionParameter}: {result.Message}");
            }
        }
        catch (Exception ex)
        {
            PluginLog.Error(ex, "A ShowSteward dial press failed.");
        }
    }

    protected override string GetAdjustmentValue(string actionParameter)
    {
        var face = this.FaceFor(actionParameter);
        return face.Big ?? face.Title;
    }

    protected override string GetAdjustmentDisplayName(string actionParameter, PluginImageSize imageSize)
    {
        if (!ActionParam.TryDecode(actionParameter, out var id, out var input))
        {
            return "Sound";
        }

        var name = this.dials.Session?.State?.Mixer?.Sound(input.Target)?.Name ?? this.dials.Session?.Catalogue.TargetName(id, input.Target) ?? "Sound";
        return MixerActions.IsEars(id) ? $"{name}, you" : name;
    }

    protected override BitmapImage GetAdjustmentImage(string actionParameter, PluginImageSize imageSize) => KeyImage.Draw(this.FaceFor(actionParameter), imageSize);

    /// <summary>The face to draw now, remembered so that a later change draws just this dial again.</summary>
    private Face FaceFor(string param)
    {
        var face = this.Compute(param);
        this.drawn[param] = face;
        return face;
    }

    private Face Compute(string param) =>
        this.dials.Session is not { } session
            ? Faces.ForStatus(LinkStatus.Starting)!
            : Faces.ForStatus(session.Status) ?? Faces.ForMixerDial(param, session.Catalogue, session.State, this.dials.Turned(param));

    private void Refresh()
    {
        foreach (var (param, last) in this.drawn)
        {
            var next = this.Compute(param);
            if (next != last)
            {
                this.drawn[param] = next;
                this.AdjustmentValueChanged(param);
            }
        }
    }

    private void Rebuild()
    {
        if (this.Owner?.Session.Catalogue is not { } catalogue)
        {
            return;
        }

        this.RemoveAllParameters();
        foreach (var entry in catalogue.OfKind(EntryKind.MixerDial))
        {
            this.AddParameter(entry.Param, entry.DisplayName, entry.Group);
        }

        this.ParametersChanged();
        this.Refresh();
    }
}
