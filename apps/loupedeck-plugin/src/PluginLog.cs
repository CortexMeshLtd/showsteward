// Writes to the plugin's log file in the Logi Plugin Service's logs (the SDK's template helper).
namespace Loupedeck.ShowStewardPlugin;

internal static class PluginLog
{
    private static PluginLogFile? logFile;

    public static void Init(PluginLogFile file) => logFile = file;

    public static void Info(string text) => logFile?.Info(text);

    public static void Warning(string text) => logFile?.Warning(text);

    public static void Warning(Exception ex, string text) => logFile?.Warning(ex, text);

    public static void Error(Exception ex, string text) => logFile?.Error(ex, text);
}
