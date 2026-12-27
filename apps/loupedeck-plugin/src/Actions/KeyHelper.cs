// What ShowSteward's keys and switches share: their faces, redrawing only what changed, and pressing
// (with a second press to confirm anything that costs something, such as an ad). A toggle says how it
// should be after, from what the key showed, so a press that arrives late or twice never turns it back.
namespace Loupedeck.ShowStewardPlugin;

using System.Collections.Concurrent;
using Loupedeck.ShowStewardPlugin.Remote;

internal static class KeyImage
{
    /// <summary>Draws a face at the device's key size with the SDK's own renderer.</summary>
    public static BitmapImage Draw(Face face, PluginImageSize imageSize)
    {
        using var builder = new BitmapBuilder(imageSize == PluginImageSize.None ? PluginImageSize.Width90 : imageSize);
        using var picture = BitmapImage.FromSvg(KeyArt.Svg(face, builder.Width));
        builder.Clear(BitmapColor.Black);
        builder.DrawImage(picture, 0, 0, builder.Width, builder.Height);
        return builder.ToImage();
    }
}

internal sealed class KeyHelper : IDisposable
{
    /// <summary>How often keys that count down (a part of the show) are looked at again.</summary>
    private static readonly TimeSpan TickEvery = TimeSpan.FromSeconds(5);

    /// <summary>How long "Press again" waits for the second press.</summary>
    private static readonly TimeSpan ConfirmWindow = TimeSpan.FromSeconds(4);

    private readonly ConcurrentDictionary<string, Face> shown = new();
    private readonly ConcurrentDictionary<string, (Face Face, DateTime Until)> flashes = new();
    private readonly ConcurrentDictionary<string, DateTime> confirming = new();
    private readonly Func<ShowStewardPlugin?> plugin;
    private readonly Action<string> redraw;
    private readonly HoldLatch holds;
    private readonly Timer tick;

    public KeyHelper(Func<ShowStewardPlugin?> plugin, Action<string> redraw)
    {
        this.plugin = plugin;
        this.redraw = redraw;
        this.holds = new((param, down) => SendHold(plugin, param, down));
        this.tick = new(_ => this.Tick(), null, TickEvery, TickEvery);
    }

    /// <summary>The face to draw now, remembered so a later change can redraw just this key.</summary>
    public Face FaceFor(string param)
    {
        var face = this.Compute(param);
        this.shown[param] = face;
        return face;
    }

    /// <summary>The connection or the state changed: redraw the keys whose faces are different now.</summary>
    public void Refresh()
    {
        if (this.plugin()?.Session is { } session)
        {
            this.holds.Look(
                session.Status == LinkStatus.Connected,
                param => session.State is { } state && ActionParam.TryDecode(param, out var id, out var input) ? Faces.Lit(id, input, state) : null);
        }

        this.RedrawChanged();
    }

    private void RedrawChanged()
    {
        foreach (var (param, last) in this.shown)
        {
            var next = this.Compute(param);
            if (next != last)
            {
                this.shown[param] = next;
                this.redraw(param);
            }
        }
    }

    private void Tick()
    {
        try
        {
            this.RedrawChanged();
        }
        catch (Exception ex)
        {
            PluginLog.Error(ex, "A ShowSteward key could not be drawn again.");
        }
    }

    public async void Press(string param, bool showDone)
    {
        try
        {
            await this.PressAsync(param, showDone).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            PluginLog.Error(ex, "A ShowSteward key press failed.");
        }
    }

    private async Task PressAsync(string param, bool showDone)
    {
        if (this.plugin()?.Session is not { } session || !ActionParam.TryDecode(param, out var id, out var input))
        {
            return;
        }

        if (session.Status != LinkStatus.Connected)
        {
            // The key already says why; try again now in case ShowSteward has just started.
            session.Wake();
            return;
        }

        var info = session.Catalogue.Action(id);
        var confirmed = this.confirming.TryRemove(param, out var until) && until > DateTime.UtcNow;
        // Panic is on already: a press can't set it off twice, so there is nothing to ask.
        confirmed |= id == "panic.press" && session.State?.Panic?.IsSetOff == true;
        if (info?.AskFirst == true && !confirmed)
        {
            this.AskToConfirm(param, info);
            return;
        }

        var result = info?.Kind == "hold"
            ? await this.holds.Press(param).ConfigureAwait(false)
            : await session.RunAsync(id, input, confirmed, on: info?.Kind == "toggle" && session.State is { } state ? !Faces.Lit(id, input, state) : null).ConfigureAwait(false);
        if (result.NeedsConfirm && !confirmed)
        {
            this.AskToConfirm(param, info);
        }
        else if (!result.Ok)
        {
            PluginLog.Info($"{info?.Label ?? id}: {result.Message}");
            // Late isn't failed: it may be happening, so a second press could do it twice.
            var face = result.Late ? new Face("clock", "No answer yet", "Look first", FaceStyle.Warn) : new Face("alert", result.Message, null, FaceStyle.Bad);
            this.Flash(param, face, TimeSpan.FromSeconds(3));
        }
        else if (showDone)
        {
            this.Flash(param, new Face("check", info?.Short ?? "Done", "Done", FaceStyle.Good), TimeSpan.FromMilliseconds(900));
        }
    }

    /// <summary>The plugin is going: its holds are not kept up any more, and ShowSteward ends them.</summary>
    public void Dispose()
    {
        this.tick.Dispose();
        this.holds.Dispose();
    }

    private static Task<RunResult> SendHold(Func<ShowStewardPlugin?> plugin, string param, bool down) =>
        plugin()?.Session is { } session && ActionParam.TryDecode(param, out var id, out var input)
            ? session.RunAsync(id, input, down: down)
            : Task.FromResult(new RunResult(false, "ShowSteward isn't running"));

    private void AskToConfirm(string param, RemoteActionInfo? info)
    {
        this.confirming[param] = DateTime.UtcNow + ConfirmWindow;
        this.Flash(param, new Face(info?.Icon ?? "alert", "Press again", "to confirm", FaceStyle.Warn), ConfirmWindow);
    }

    private void Flash(string param, Face face, TimeSpan duration)
    {
        this.flashes[param] = (face, DateTime.UtcNow + duration);
        this.shown[param] = face;
        this.redraw(param);
        _ = Task.Delay(duration + TimeSpan.FromMilliseconds(50)).ContinueWith(
            _task =>
            {
                if (this.flashes.TryGetValue(param, out var f) && f.Until <= DateTime.UtcNow)
                {
                    this.flashes.TryRemove(param, out _);
                    this.shown.TryRemove(param, out var _);
                    this.redraw(param);
                }
            },
            TaskScheduler.Default);
    }

    private Face Compute(string param)
    {
        if (this.flashes.TryGetValue(param, out var flash) && flash.Until > DateTime.UtcNow)
        {
            return flash.Face;
        }

        if (this.plugin()?.Session is not { } session)
        {
            return Faces.ForStatus(LinkStatus.Starting)!;
        }

        return Faces.ForStatus(session.Status) ?? Faces.ForKey(param, session.Catalogue, session.State);
    }
}
