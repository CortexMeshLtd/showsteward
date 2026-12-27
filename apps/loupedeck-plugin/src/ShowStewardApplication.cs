// The SDK asks every plugin for its client application. ShowSteward's plugin is universal
// (HasNoApplication), so this only names the app's process for the Loupedeck software.
namespace Loupedeck.ShowStewardPlugin;

public class ShowStewardApplication : ClientApplication
{
    protected override string GetProcessName() => "ShowSteward";

    protected override string GetBundleName() => "com.showsteward.app";
}
