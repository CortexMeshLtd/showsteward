// A dial for each of ShowSteward's counters (deaths, wins, anything counted on stream): turning one
// click adds or takes away the counter's step, and the dial shows the count from ShowSteward's feed.
// It sends how far it was turned, not the count it worked out, so a "!deaths +" in chat meanwhile counts too.
namespace Loupedeck.ShowStewardPlugin;

using Loupedeck.ShowStewardPlugin.Remote;

public class ShowStewardCounterDial : PluginDynamicAdjustment
{
    private readonly DialHelper dials;

    public ShowStewardCounterDial()
        : base(hasReset: false)
    {
        this.dials = new DialHelper(() => this.Plugin as ShowStewardPlugin, StateValue, this.AdjustmentValueChanged, SendTurn, adds: true);
    }

    private static Task<RunResult> SendTurn(RemoteSession session, string param, double by)
    {
        ActionParam.TryDecode(param, out _, out var input);
        return session.RunAsync(by > 0 ? "counters.add" : "counters.subtract", input with { Value = Math.Abs(by) });
    }

    private ShowStewardPlugin? Owner => this.Plugin as ShowStewardPlugin;

    internal static double? StateValue(string param, RemoteSession session)
    {
        ActionParam.TryDecode(param, out _, out var input);
        return session.State?.Counters?.FirstOrDefault(c => c.Id == input.Target)?.Value;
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
        if (this.dials.Session is not { } session || !ActionParam.TryDecode(actionParameter, out var id, out var input) || input.Target is null)
        {
            return;
        }

        if (session.Status != LinkStatus.Connected)
        {
            session.Wake();
            return;
        }

        if (this.dials.Value(actionParameter) is not { } current)
        {
            return; // The counter has been deleted, or its count hasn't arrived yet.
        }

        var range = session.Catalogue.Action(id)?.Value;
        var lowest = Math.Max(range?.Min ?? -999_999_999, session.Catalogue.CounterMin(input.Target) ?? double.MinValue);
        var next = Math.Clamp(current + ((long)diff * session.Catalogue.CounterStep(input.Target)), lowest, Math.Max(lowest, range?.Max ?? 999_999_999));
        if (next != current)
        {
            this.dials.Turn(actionParameter, next, next - current);
        }
    }

    protected override string GetAdjustmentValue(string actionParameter)
    {
        var value = this.dials.Shown(actionParameter);
        if (this.dials.Session is { Status: not LinkStatus.Connected } session)
        {
            return Faces.ForStatus(session.Status)?.Title ?? "";
        }

        return value is null ? "-" : Faces.FormatLevel("counters.set", value.Value);
    }

    protected override string GetAdjustmentDisplayName(string actionParameter, PluginImageSize imageSize) =>
        this.dials.Session?.Catalogue is { } catalogue && ActionParam.TryDecode(actionParameter, out var id, out var input)
            ? catalogue.TargetName(id, input.Target) ?? "Counter"
            : "Counter";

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
        foreach (var entry in catalogue.OfKind(EntryKind.CounterDial))
        {
            this.AddParameter(entry.Param, entry.DisplayName, entry.Group);
        }

        this.ParametersChanged();
    }
}
