// "ShowSteward" dials for the sliders of ShowSteward's action list with nothing to choose for them: the
// music's stream and listen volumes today, and any added later (the mixer's sounds have dials of their
// own, ShowStewardMixerDial). Turning sets the level; pressing a music dial plays or pauses the music.
namespace Loupedeck.ShowStewardPlugin;

using Loupedeck.ShowStewardPlugin.Remote;

public class ShowStewardDial : PluginDynamicAdjustment
{
    private readonly DialHelper dials;

    public ShowStewardDial()
        : base(hasReset: true)
    {
        this.dials = new DialHelper(() => this.Plugin as ShowStewardPlugin, StateValue, this.AdjustmentValueChanged, SendLevel);
    }

    private static Task<RunResult> SendLevel(RemoteSession session, string param, double level)
    {
        ActionParam.TryDecode(param, out var id, out var input);
        return session.RunAsync(id, input with { Value = level });
    }

    private ShowStewardPlugin? Owner => this.Plugin as ShowStewardPlugin;

    /// <summary>A slider's level in ShowSteward's state, for the sliders the state carries.</summary>
    internal static double? StateValue(string param, RemoteSession session)
    {
        ActionParam.TryDecode(param, out var id, out _);
        return id switch
        {
            "music.stream-volume" => session.State?.Music?.StreamVolume,
            "music.listen-volume" => session.State?.Music?.ListenVolume,
            _ => null,
        };
    }

    protected override bool OnLoad()
    {
        if (this.Owner is { } owner)
        {
            owner.StatusChanged += this.dials.Refresh;
            owner.StateChanged += this.dials.Refresh;
            owner.CatalogueChanged += this.Rebuild;
        }

        this.Rebuild();
        return true;
    }

    protected override bool OnUnload()
    {
        if (this.Owner is { } owner)
        {
            owner.StatusChanged -= this.dials.Refresh;
            owner.StateChanged -= this.dials.Refresh;
            owner.CatalogueChanged -= this.Rebuild;
        }

        return true;
    }

    protected override void ApplyAdjustment(string actionParameter, int diff)
    {
        if (this.dials.Session is not { } session || !ActionParam.TryDecode(actionParameter, out var id, out _))
        {
            return;
        }

        if (session.Status != LinkStatus.Connected)
        {
            session.Wake();
            return;
        }

        var range = session.Catalogue.Action(id)?.Value;
        var (min, max) = (range?.Min ?? 0, range?.Max ?? 100);
        var start = this.dials.Value(actionParameter) ?? range?.Default ?? min;

        // Two per click on a 0 to 100 volume: about two turns of a Loupedeck dial from silent to full.
        var step = max - min >= 50 ? 2 : 1;
        var next = Math.Clamp(Math.Round(start) + (diff * step), min, max);
        this.dials.Turn(actionParameter, next, next);
    }

    // Pressing the dial (the Loupedeck's "reset").
    protected override void RunCommand(string actionParameter)
    {
        if (ActionParam.TryDecode(actionParameter, out var id, out _) && id.StartsWith("music.", StringComparison.Ordinal) && this.dials.Session is { } session)
        {
            _ = session.RunAsync("music.play-pause", new ActionInput(), on: !session.State?.Music?.Playing);
        }
    }

    protected override string GetAdjustmentValue(string actionParameter)
    {
        var value = this.dials.Shown(actionParameter);
        if (this.dials.Session is { Status: not LinkStatus.Connected } session)
        {
            return Faces.ForStatus(session.Status)?.Title ?? "";
        }

        ActionParam.TryDecode(actionParameter, out var id, out _);
        return value is null ? "-" : Faces.FormatLevel(id, value.Value);
    }

    protected override string GetAdjustmentDisplayName(string actionParameter, PluginImageSize imageSize) =>
        this.dials.Session?.Catalogue is { } catalogue && ActionParam.TryDecode(actionParameter, out var id, out _)
            ? catalogue.Action(id)?.Short ?? id
            : "ShowSteward";

    protected override BitmapImage GetAdjustmentImage(string actionParameter, PluginImageSize imageSize)
    {
        var session = this.dials.Session;
        var face = (session is null ? null : Faces.ForStatus(session.Status))
            ?? Faces.ForDial(actionParameter, session?.Catalogue ?? Catalogue.Empty, this.dials.Shown(actionParameter));
        return KeyImage.Draw(face, imageSize);
    }

    private void Rebuild()
    {
        if (this.Owner?.Session.Catalogue is not { } catalogue)
        {
            return;
        }

        this.RemoveAllParameters();
        foreach (var entry in catalogue.OfKind(EntryKind.Dial))
        {
            this.AddParameter(entry.Param, entry.DisplayName, entry.Group);
        }

        this.ParametersChanged();
    }
}
