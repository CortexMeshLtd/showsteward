// How the plugin finds ShowSteward on this computer, with nothing to paste (decision 44): while it
// runs, ShowSteward writes local-connection.json as { "pid", "port", "key" } to a fixed place in the
// user's own folders, whichever data folder it uses. The key is made fresh at each start
// (docs/v2/12-remote-api.md, "ShowSteward's own plugins").
namespace Loupedeck.ShowStewardPlugin.Remote;

using System.Diagnostics;
using System.Text.Json;

public sealed record Connection(int Pid, int Port, string Key)
{
    /// <summary>Always loopback: the key is only ever sent to this computer.</summary>
    public string BaseUrl => $"http://127.0.0.1:{this.Port}/api/v1";

    public string FeedUrl => $"ws://127.0.0.1:{this.Port}/api/v1/feed";

    /// <summary>Never the key: a record's own ToString would print it into a log.</summary>
    public override string ToString() => $"ShowSteward on port {this.Port} (process {this.Pid})";
}

public static class ConnectionFile
{
    /// <summary>LOCAL_CONNECTION_FILE in packages/protocol/src/local-apps.ts.</summary>
    public const string Name = "local-connection.json";

    /// <summary>
    /// The folder ShowSteward writes it to, as packages/core/src/app/data-root.ts works it out:
    /// SHOWSTEWARD_CONNECTION_DIR if set (tests and throwaway copies), %LOCALAPPDATA%\ShowSteward on
    /// Windows, ~/Library/Application Support/ShowSteward on a Mac.
    /// </summary>
    public static string Folder(Func<string, string?>? env = null)
    {
        env ??= Environment.GetEnvironmentVariable;
        var overridden = env("SHOWSTEWARD_CONNECTION_DIR");
        if (!string.IsNullOrWhiteSpace(overridden))
        {
            return Path.GetFullPath(overridden);
        }

        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (OperatingSystem.IsWindows())
        {
            var local = env("LOCALAPPDATA");
            return Path.Combine(string.IsNullOrEmpty(local) ? Path.Combine(home, "AppData", "Local") : local, "ShowSteward");
        }

        if (OperatingSystem.IsMacOS())
        {
            return Path.Combine(home, "Library", "Application Support", "ShowSteward");
        }

        var config = env("XDG_CONFIG_HOME");
        return Path.Combine(string.IsNullOrEmpty(config) ? Path.Combine(home, ".config") : config, "ShowSteward");
    }

    /// <summary>Where ShowSteward is and its key, or null when it isn't running (no file, a bad file, or a stale one).</summary>
    public static Connection? Read(string folder, Func<int, bool>? isRunning = null)
    {
        string text;
        try
        {
            // Shared for writing and deleting, so reading never stops ShowSteward replacing or removing it.
            using var stream = new FileStream(Path.Combine(folder, Name), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var reader = new StreamReader(stream);
            text = reader.ReadToEnd();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return null;
        }

        // A file left behind by a ShowSteward that crashed names a process that has gone.
        return Parse(text) is { } found && (isRunning ?? ProcessIsRunning)(found.Pid) ? found : null;
    }

    public static Connection? Parse(string text)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement;
            return root.ValueKind == JsonValueKind.Object
                && root.TryGetProperty("pid", out var pidEl) && pidEl.ValueKind == JsonValueKind.Number && pidEl.TryGetInt32(out var pid) && pid > 0
                && root.TryGetProperty("port", out var portEl) && portEl.ValueKind == JsonValueKind.Number && portEl.TryGetInt32(out var port) && port is >= 1 and <= 65535
                && root.TryGetProperty("key", out var keyEl) && keyEl.ValueKind == JsonValueKind.String && keyEl.GetString() is { } key && LooksLikeKey(key)
                    ? new Connection(pid, port, key)
                    : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>A Remote API key's shape: "ssr_" and 43 base64url characters (tokens.ts looksLikeToken).</summary>
    private static bool LooksLikeKey(string text) =>
        text.Length == 47 && text.StartsWith("ssr_", StringComparison.Ordinal) && text[4..].All(ch => char.IsAsciiLetterOrDigit(ch) || ch is '-' or '_');

    private static bool ProcessIsRunning(int pid)
    {
        try
        {
            using var process = Process.GetProcessById(pid);
            return !process.HasExited;
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
        {
            return false;
        }
        catch (System.ComponentModel.Win32Exception)
        {
            return true;
        }
    }
}
