// What ShowSteward's dials share: the level each shows (ShowSteward's, or the one just turned to)
// and sending the turns (TurnSender).
namespace Loupedeck.ShowStewardPlugin;

using System.Collections.Concurrent;
using Loupedeck.ShowStewardPlugin.Remote;

internal sealed class DialHelper
{
    /// <summary>After a turn, the dial shows its own level for this long before ShowSteward's feed takes over again.</summary>
    private static readonly TimeSpan HoldLocal = TimeSpan.FromSeconds(1.5);

    private readonly Func<ShowStewardPlugin?> plugin;
    private readonly Func<string, RemoteSession, double?> stateValue;
    private readonly Action<string> changed;
    private readonly Action? settled;
    private readonly TurnSender sender;
    private readonly ConcurrentDictionary<string, (double Value, DateTime At)> local = new();
    private readonly ConcurrentDictionary<string, double?> shown = new();

    /// <param name="send">Sends one dial's turn: the level, or how far with <paramref name="adds"/>.</param>
    /// <param name="settled">Called once a turned dial goes back to ShowSteward's own level, also when that is the same.</param>
    public DialHelper(
        Func<ShowStewardPlugin?> plugin,
        Func<string, RemoteSession, double?> stateValue,
        Action<string> changed,
        Func<RemoteSession, string, double, Task<RunResult>> send,
        bool adds = false,
        Action? settled = null)
    {
        this.settled = settled;
        this.plugin = plugin;
        this.stateValue = stateValue;
        this.changed = changed;
        this.sender = new TurnSender((param, amount) => this.SendAsync(send, param, amount), adds);
    }

    public RemoteSession? Session => this.plugin()?.Session;

    /// <summary>The level a dial was just turned to; null once ShowSteward's own is shown again.</summary>
    public double? Turned(string param) =>
        this.local.TryGetValue(param, out var mine) && DateTime.UtcNow - mine.At < HoldLocal ? mine.Value : null;

    /// <summary>The level to show: the one just turned to, else ShowSteward's; null when unknown.</summary>
    public double? Value(string param) =>
        this.Turned(param) ?? (this.Session is { Status: LinkStatus.Connected } session ? this.stateValue(param, session) : null);

    public double? Shown(string param)
    {
        var value = this.Value(param);
        this.shown[param] = value;
        return value;
    }

    /// <summary>The feed or the connection changed: tell the Loupedeck about dials whose level is different now.</summary>
    public void Refresh()
    {
        foreach (var (param, last) in this.shown)
        {
            var next = this.Value(param);
            if (next != last)
            {
                this.shown[param] = next;
                this.changed(param);
            }
        }
    }

    /// <summary>Turned to <paramref name="value"/>: show it at once, and send <paramref name="amount"/>.</summary>
    public void Turn(string param, double value, double amount)
    {
        this.local[param] = (value, DateTime.UtcNow);
        this.shown[param] = value;
        this.changed(param);
        this.sender.Turn(param, amount);

        // When the dial stops turning it shows ShowSteward's level again, even if no new state came.
        _ = Task.Delay(HoldLocal + TimeSpan.FromMilliseconds(50)).ContinueWith(
            _ =>
            {
                try
                {
                    this.Refresh();
                    this.settled?.Invoke();
                }
                catch (Exception ex)
                {
                    PluginLog.Error(ex, "A ShowSteward dial could not be drawn again.");
                }
            },
            TaskScheduler.Default);
    }

    private async Task SendAsync(Func<RemoteSession, string, double, Task<RunResult>> send, string param, double amount)
    {
        if (this.Session is not { } session)
        {
            return;
        }

        try
        {
            var result = await send(session, param, amount).ConfigureAwait(false);
            if (!result.Ok)
            {
                PluginLog.Info($"{param}: {result.Message}");
            }
        }
        catch (Exception ex)
        {
            PluginLog.Error(ex, "A ShowSteward dial turn failed.");
        }
    }
}
