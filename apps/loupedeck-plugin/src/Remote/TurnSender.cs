// Sends a dial's turns without flooding ShowSteward: while one request is on its way, later turns are
// gathered into the next. A volume sends the level it was turned to last; a counter adds its clicks up.
namespace Loupedeck.ShowStewardPlugin.Remote;

using System.Collections.Concurrent;

public sealed class TurnSender(Func<string, double, Task> send, bool adds)
{
    private readonly ConcurrentDictionary<string, double> pending = new();
    private readonly ConcurrentDictionary<string, byte> sending = new();

    public void Turn(string param, double amount)
    {
        this.pending.AddOrUpdate(param, amount, (_, waiting) => adds ? waiting + amount : amount);
        if (this.sending.TryAdd(param, 0))
        {
            _ = this.SendAsync(param);
        }
    }

    private async Task SendAsync(string param)
    {
        try
        {
            while (this.pending.TryRemove(param, out var amount))
            {
                // Turned up and back down again: nothing to say.
                if (!adds || amount != 0)
                {
                    await send(param, amount).ConfigureAwait(false);
                }
            }
        }
        finally
        {
            this.sending.TryRemove(param, out _);
            if (this.pending.ContainsKey(param) && this.sending.TryAdd(param, 0))
            {
                _ = this.SendAsync(param);
            }
        }
    }
}
