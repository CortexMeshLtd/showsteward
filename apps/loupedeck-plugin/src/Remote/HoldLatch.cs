// "Hold to lower music" on a Loupedeck: a touch key can't be held reliably on every one, so a press
// starts the hold and the next press ends it. The hold is this plugin's own: ShowSteward ends it when
// the plugin goes, or when nobody has said for ten minutes that it is still wanted, so a hold left on
// is said again now and then. Another deck's hold is never mistaken for this one.
namespace Loupedeck.ShowStewardPlugin.Remote;

public sealed class HoldLatch(Func<string, bool, Task<RunResult>> send, TimeSpan? renewEvery = null) : IDisposable
{
    private readonly TimeSpan every = renewEvery ?? TimeSpan.FromMinutes(4);
    private readonly object gate = new();
    private readonly Dictionary<string, Held> held = [];

    private sealed class Held
    {
        public Timer? Renew { get; set; }

        /// <summary>ShowSteward's state has shown it on, so showing it off later means it has ended.</summary>
        public bool Seen { get; set; }
    }

    public bool IsHeld(string param)
    {
        lock (this.gate)
        {
            return this.held.ContainsKey(param);
        }
    }

    /// <summary>A press: lets it go when this plugin holds it, else holds it.</summary>
    public async Task<RunResult> Press(string param)
    {
        Held? mine;
        lock (this.gate)
        {
            if (this.held.Remove(param, out mine))
            {
                mine.Renew?.Dispose();
            }
            else
            {
                this.held[param] = this.Hold(param);
            }
        }

        var result = await send(param, mine is null).ConfigureAwait(false);
        if (!result.Ok)
        {
            // It didn't happen: the next press tries the same thing again.
            lock (this.gate)
            {
                if (mine is null)
                {
                    this.Drop(param);
                }
                else
                {
                    this.held.TryAdd(param, this.Hold(param));
                }
            }
        }

        return result;
    }

    /// <summary>The state or the connection changed. <paramref name="on"/>: whether ShowSteward shows it held; null when not known.</summary>
    public void Look(bool connected, Func<string, bool?> on)
    {
        lock (this.gate)
        {
            foreach (var (param, mine) in this.held.ToArray())
            {
                var now = connected ? on(param) : false;
                if (now == true)
                {
                    mine.Seen = true;
                }
                else if (!connected || (now == false && mine.Seen))
                {
                    this.Drop(param);
                }
            }
        }
    }

    public void Dispose()
    {
        lock (this.gate)
        {
            foreach (var param in this.held.Keys.ToArray())
            {
                this.Drop(param);
            }
        }
    }

    private Held Hold(string param) => new() { Renew = new Timer(_ => this.Renew(param), null, this.every, this.every) };

    private void Renew(string param)
    {
        if (this.IsHeld(param))
        {
            _ = send(param, true);
        }
    }

    private void Drop(string param)
    {
        if (this.held.Remove(param, out var mine))
        {
            mine.Renew?.Dispose();
        }
    }
}
