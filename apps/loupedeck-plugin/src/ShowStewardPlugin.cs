// The plugin (Logi Actions SDK): one connection to ShowSteward's Remote API, shared by every action.
namespace Loupedeck.ShowStewardPlugin;

using Loupedeck.ShowStewardPlugin.Remote;

public class ShowStewardPlugin : Plugin
{
    private RemoteSession? session;

    public ShowStewardPlugin()
    {
        PluginLog.Init(this.Log);
    }

    /// <summary>The plugin talks to ShowSteward over its own API, never with keyboard shortcuts.</summary>
    public override bool UsesApplicationApiOnly => true;

    /// <summary>A universal plugin: its actions work whichever app is in front.</summary>
    public override bool HasNoApplication => true;

    internal event Action? StatusChanged;

    internal event Action? StateChanged;

    internal event Action? CatalogueChanged;

    internal RemoteSession Session => this.session ??= this.CreateSession();

    public override void Load()
    {
        this.Session.StatusChanged += this.OnStatusChanged;
        this.Session.StateChanged += this.OnStateChanged;
        this.Session.CatalogueChanged += this.OnCatalogueChanged;
        this.Session.Start();
        this.ReportStatus();

        // Version 1.0 kept a pasted key in the plugin's settings: it isn't used any more, so it goes.
        if (this.TryGetPluginSetting("RemoteKey", out _))
        {
            this.DeletePluginSetting("RemoteKey");
        }
    }

    public override void Unload()
    {
        if (this.session is { } s)
        {
            s.StatusChanged -= this.OnStatusChanged;
            s.StateChanged -= this.OnStateChanged;
            s.CatalogueChanged -= this.OnCatalogueChanged;
            s.Dispose();
            this.session = null;
        }
    }

    private RemoteSession CreateSession()
    {
        string? cache = null;
        try
        {
            cache = Path.Combine(this.GetPluginDataDirectory(), "remote");
        }
        catch (Exception ex)
        {
            PluginLog.Warning(ex, "No plugin data folder: the action list won't be kept between runs.");
        }

        return new RemoteSession(new SessionOptions
        {
            ConnectionFolder = ConnectionFile.Folder(),
            Version = typeof(ShowStewardPlugin).Assembly.GetName().Version?.ToString(3) ?? "0",
            CacheFolder = cache,
            Log = text => PluginLog.Info(text),
        });
    }

    private void OnStatusChanged()
    {
        this.ReportStatus();
        Raise(this.StatusChanged);
    }

    private void OnStateChanged() => Raise(this.StateChanged);

    private void OnCatalogueChanged() => Raise(this.CatalogueChanged);

    private static void Raise(Action? listeners) => RemoteSession.RaiseEach(listeners, PluginLog.Warning);

    /// <summary>Shown in the Loupedeck app's plugin list: a warning while ShowSteward isn't running, an error if it refuses to connect or the versions don't go together.</summary>
    private void ReportStatus()
    {
        var status = this.Session.Status;
        var message = Faces.StatusMessage(status);
        var level = status switch
        {
            LinkStatus.Refused or LinkStatus.UpdatePlugin or LinkStatus.UpdateShowSteward => Loupedeck.PluginStatus.Error,
            LinkStatus.NotRunning or LinkStatus.Waiting => Loupedeck.PluginStatus.Warning,
            _ => Loupedeck.PluginStatus.Normal,
        };
        this.OnPluginStatusChanged(level, message);
    }
}
