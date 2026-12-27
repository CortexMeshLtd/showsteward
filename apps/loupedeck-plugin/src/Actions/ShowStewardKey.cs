// "ShowSteward" keys that do something once: skip an alert, switch scene, run a command, add to a
// counter, make a clip. One Loupedeck action, with an item for each of ShowSteward's press actions
// (and each scene, command, effect, rule, playlist and counter they can point at).
namespace Loupedeck.ShowStewardPlugin;

using Loupedeck.ShowStewardPlugin.Remote;

public class ShowStewardKey : PluginDynamicCommand
{
    private readonly KeyHelper keys;

    public ShowStewardKey()
        : base()
    {
        this.keys = new KeyHelper(() => this.Plugin as ShowStewardPlugin, this.ActionImageChanged);
    }

    private ShowStewardPlugin? Owner => this.Plugin as ShowStewardPlugin;

    protected override bool OnLoad()
    {
        if (this.Owner is { } owner)
        {
            owner.StatusChanged += this.keys.Refresh;
            owner.StateChanged += this.keys.Refresh;
            owner.CatalogueChanged += this.Rebuild;
        }

        this.Rebuild();
        return true;
    }

    protected override bool OnUnload()
    {
        if (this.Owner is { } owner)
        {
            owner.StatusChanged -= this.keys.Refresh;
            owner.StateChanged -= this.keys.Refresh;
            owner.CatalogueChanged -= this.Rebuild;
        }

        return true;
    }

    protected override void RunCommand(string actionParameter) => this.keys.Press(actionParameter, showDone: true);

    protected override string GetCommandDisplayName(string actionParameter, PluginImageSize imageSize) => this.keys.FaceFor(actionParameter).Title;

    protected override BitmapImage GetCommandImage(string actionParameter, PluginImageSize imageSize) =>
        KeyImage.Draw(this.keys.FaceFor(actionParameter), imageSize);

    private void Rebuild()
    {
        if (this.Owner?.Session.Catalogue is not { } catalogue)
        {
            return;
        }

        this.RemoveAllParameters();
        foreach (var entry in catalogue.OfKind(EntryKind.Key))
        {
            this.AddParameter(entry.Param, entry.DisplayName, entry.Group);
        }

        this.ParametersChanged();
        this.keys.Refresh();
    }
}
