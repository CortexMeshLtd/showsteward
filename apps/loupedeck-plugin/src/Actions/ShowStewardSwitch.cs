// "ShowSteward" switches: actions that are on or off (pause alerts, mute the mic, slow mode, shield
// mode, record). Two states, Off and On, kept in step with ShowSteward's state feed, so the key lights
// up while it is on (and a round button's colour can follow the state in the Loupedeck app).
namespace Loupedeck.ShowStewardPlugin;

using Loupedeck.ShowStewardPlugin.Remote;

public class ShowStewardSwitch : PluginMultistateDynamicCommand
{
    private const int Off = 0;
    private const int On = 1;

    private readonly KeyHelper keys;

    public ShowStewardSwitch()
        : base()
    {
        this.AddState("Off", "Off", "ShowSteward says this is off");
        this.AddState("On", "On", "ShowSteward says this is on");
        this.keys = new KeyHelper(() => this.Plugin as ShowStewardPlugin, this.ActionImageChanged);
    }

    private ShowStewardPlugin? Owner => this.Plugin as ShowStewardPlugin;

    protected override bool OnLoad()
    {
        if (this.Owner is { } owner)
        {
            owner.StatusChanged += this.Refresh;
            owner.StateChanged += this.Refresh;
            owner.CatalogueChanged += this.Rebuild;
        }

        this.Rebuild();
        return true;
    }

    protected override bool OnUnload()
    {
        if (this.Owner is { } owner)
        {
            owner.StatusChanged -= this.Refresh;
            owner.StateChanged -= this.Refresh;
            owner.CatalogueChanged -= this.Rebuild;
        }

        this.keys.Dispose();
        return true;
    }

    // ShowSteward's feed sets the state; a press only asks ShowSteward to change it.
    protected override void RunCommand(string actionParameter) => this.keys.Press(actionParameter, showDone: false);

    protected override string GetCommandDisplayName(string actionParameter, PluginImageSize imageSize) => this.keys.FaceFor(actionParameter).Title;

    protected override string GetCommandDisplayName(string actionParameter, int stateIndex, PluginImageSize imageSize) =>
        this.keys.FaceFor(actionParameter).Title;

    protected override BitmapImage GetCommandImage(string actionParameter, PluginImageSize imageSize) =>
        KeyImage.Draw(this.keys.FaceFor(actionParameter), imageSize);

    protected override BitmapImage GetCommandImage(string actionParameter, int stateIndex, PluginImageSize imageSize)
    {
        var face = this.keys.FaceFor(actionParameter);

        // The Loupedeck app may ask for either state's picture (its editor shows both): draw the
        // state asked for when it isn't the one ShowSteward reports.
        if (face.Style is FaceStyle.Normal or FaceStyle.Lit && (stateIndex == On) != (face.Style == FaceStyle.Lit))
        {
            face = face with { Style = stateIndex == On ? FaceStyle.Lit : FaceStyle.Normal, Sub = stateIndex == On ? "On" : "Off" };
        }

        return KeyImage.Draw(face, imageSize);
    }

    private void Refresh()
    {
        if (this.Owner?.Session is { } session && session.State is { } state && session.Status == LinkStatus.Connected)
        {
            foreach (var entry in session.Catalogue.OfKind(EntryKind.Switch))
            {
                var wanted = Faces.Lit(entry.ActionId, entry.Input, state) == true ? On : Off;
                if (!this.TryGetCurrentStateIndex(entry.Param, out var current) || current != wanted)
                {
                    this.SetCurrentState(entry.Param, wanted);
                }
            }
        }

        this.keys.Refresh();
    }

    private void Rebuild()
    {
        if (this.Owner?.Session.Catalogue is not { } catalogue)
        {
            return;
        }

        this.RemoveAllParameters();
        foreach (var entry in catalogue.OfKind(EntryKind.Switch))
        {
            this.AddParameter(entry.Param, entry.DisplayName, entry.Group);
        }

        this.ParametersChanged();
        this.Refresh();
    }
}
