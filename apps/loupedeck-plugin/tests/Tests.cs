namespace Loupedeck.ShowStewardPlugin.Tests;

using System.Reflection;
using System.Text.Json;
using System.Xml.Linq;
using Loupedeck.ShowStewardPlugin.Remote;

/// <summary>The plugin's own logic: what it offers, what keys show, how it finds ShowSteward. Grouped, no framework.</summary>
internal static class Tests
{
    private static int failures;
    private static int passes;

    public static int RunAll()
    {
        Group("Keys are saved on the Loupedeck as stable text", ActionParams);
        Group("The action list offers ShowSteward's own actions", CatalogueOffersTheDeckList);
        Group("Everything the plugin reads is in what ShowSteward sends", ReadsWhatIsSent);
        Group("Keys show what ShowSteward's feed says", KeysFollowTheFeed);
        Group("A dial for each of the mixer's sounds", MixerDials);
        Group("Key pictures are well-formed and fit", KeyPictures);
        Group("ShowSteward is found through its connection file, with nothing to paste", FindingShowSteward);
        Group("A refused key is sent once, until ShowSteward writes a new one", () => RefusedKeyIsNotSentAgain().GetAwaiter().GetResult());
        Group("A state from another version is read part by part", OtherVersions);
        Group("Only the feed decides whether ShowSteward is there", () => SlowPressKeepsTheConnection().GetAwaiter().GetResult());
        Group("A hold is this plugin's own", () => HoldsAreOwned().GetAwaiter().GetResult());
        Group("Turns are gathered while one is on its way", () => TurnsAreGathered().GetAwaiter().GetResult());
        Console.WriteLine();
        Console.WriteLine(failures == 0 ? $"All {passes} checks passed." : $"{failures} of {passes + failures} checks failed.");
        return failures == 0 ? 0 : 1;
    }

    private static void Group(string name, Action body)
    {
        Console.WriteLine(name);
        try
        {
            body();
        }
        catch (Exception ex)
        {
            Fail($"threw {ex.GetType().Name}: {ex.Message}");
        }
    }

    private static void Check(bool ok, string what)
    {
        if (ok)
        {
            passes++;
            Console.WriteLine($"  ok    {what}");
        }
        else
        {
            Fail(what);
        }
    }

    private static void Equal<T>(T expected, T actual, string what) =>
        Check(EqualityComparer<T>.Default.Equals(expected, actual), $"{what} (expected {expected}, got {actual})");

    /// <summary>Waits until something is so, however long that takes on a busy computer. The minute is only for a test that fails.</summary>
    private static async Task Until(Func<bool> done)
    {
        using var limit = new CancellationTokenSource(TimeSpan.FromMinutes(1));
        while (!done())
        {
            await Task.Delay(5, limit.Token);
        }
    }

    private static void Fail(string what)
    {
        failures++;
        Console.WriteLine($"  FAIL  {what}");
    }

    // ------------------------------------------------------------------ the samples (as GET /actions, /choices, /state answer)

    internal const string ActionsJson = """
        {"groups":[{"id":"alerts","label":"Alerts"},{"id":"music","label":"Music"},{"id":"mixer","label":"Mixer"},{"id":"commands","label":"Commands and effects"},{"id":"obs","label":"OBS"},{"id":"twitch","label":"Twitch"},{"id":"chat","label":"Chat"},{"id":"polls","label":"Polls, predictions and shield"},{"id":"counters","label":"Counters"},{"id":"overlay","label":"Overlay"}],
         "actions":[
          {"id":"shows.next","group":"shows","label":"Next part","short":"Next part","icon":"right","kind":"press","scope":"control","surfaces":["hotkey","deck"]},
          {"id":"shows.start-end","group":"shows","label":"Start or end the show","short":"Show","icon":"flag","kind":"toggle","scope":"control","surfaces":["hotkey","deck"]},
          {"id":"alerts.pause","group":"alerts","label":"Pause or resume alerts","short":"Pause alerts","icon":"pause","kind":"toggle","scope":"control","surfaces":["hotkey","deck"]},
          {"id":"alerts.skip","group":"alerts","label":"Skip this alert","short":"Skip alert","icon":"skip","kind":"press","scope":"control","surfaces":["hotkey","deck"]},
          {"id":"alerts.hold","group":"alerts","label":"Hold alerts, or catch up","short":"Hold alerts","icon":"clock","kind":"toggle","scope":"control","surfaces":["hotkey","deck"]},
          {"id":"music.play-pause","group":"music","label":"Play or pause","short":"Music","icon":"play","kind":"toggle","scope":"control","surfaces":["hotkey","deck"]},
          {"id":"music.stream-volume","group":"music","label":"Stream volume slider","short":"Stream","icon":"volume","kind":"slider","scope":"control","value":{"label":"Volume","min":0,"max":100,"default":null},"surfaces":["deck"]},
          {"id":"music.lower","group":"music","label":"Hold to lower music","short":"Lower music","icon":"mic","kind":"hold","scope":"control","surfaces":["deck"]},
          {"id":"music.playlist","group":"music","label":"Play a playlist","short":"Playlist","icon":"music","kind":"press","scope":"control","target":"playlist","surfaces":["hotkey","deck"]},
          {"id":"mixer.volume","group":"mixer","label":"Sound's volume slider","short":"Volume","icon":"sliders","kind":"slider","scope":"control","target":"mixer-channel","value":{"label":"Volume","min":0,"max":100,"default":null},"surfaces":["deck"]},
          {"id":"mixer.louder","group":"mixer","label":"Louder","short":"Louder","icon":"volume","kind":"press","scope":"control","target":"mixer-channel","surfaces":["hotkey","deck"]},
          {"id":"mixer.mute","group":"mixer","label":"Mute a sound","short":"Mute","icon":"volumeoff","kind":"toggle","scope":"control","target":"mixer-channel","surfaces":["hotkey","deck"]},
          {"id":"mixer.ears-volume","group":"mixer","label":"Sound's volume slider in your headphones","short":"For me","icon":"headphones","kind":"slider","scope":"control","target":"mixer-channel","value":{"label":"Volume","min":0,"max":100,"default":null},"surfaces":["deck"]},
          {"id":"mixer.ears-louder","group":"mixer","label":"Louder in your headphones","short":"Louder for me","icon":"headphones","kind":"press","scope":"control","target":"mixer-channel","surfaces":["hotkey","deck"]},
          {"id":"mixer.ears-mute","group":"mixer","label":"Mute a sound in your headphones","short":"Mute for me","icon":"headphones","kind":"toggle","scope":"control","target":"mixer-channel","surfaces":["hotkey","deck"]},
          {"id":"commands.run","group":"commands","label":"Run a command","short":"Command","icon":"command","kind":"press","scope":"control","target":"command","surfaces":["hotkey","deck"]},
          {"id":"obs.scene","group":"obs","label":"Switch scene","short":"Scene","icon":"obs","kind":"press","scope":"control","target":"scene","surfaces":["hotkey","deck"]},
          {"id":"obs.mic","group":"obs","label":"Mute or unmute mic","short":"Mute mic","icon":"micoff","kind":"toggle","scope":"control","target":"input","targetOptional":true,"surfaces":["hotkey","deck"]},
          {"id":"obs.filter","group":"obs","label":"Turn a filter on or off","short":"Filter","icon":"filter","kind":"toggle","scope":"control","target":"filter","surfaces":["hotkey","deck"]},
          {"id":"obs.record","group":"obs","label":"Start or stop recording","short":"Record","icon":"disc","kind":"toggle","scope":"control","surfaces":["hotkey","deck"]},
          {"id":"twitch.ad","group":"twitch","label":"Run an ad","short":"Run ad","icon":"megaphone","kind":"press","scope":"moderate","value":{"label":"Seconds","min":30,"max":180,"default":90},"askFirst":true,"surfaces":["hotkey","deck"]},
          {"id":"chat.slow","group":"chat","label":"Slow mode on or off","short":"Slow mode","icon":"clock","kind":"toggle","scope":"moderate","value":{"label":"Seconds","min":3,"max":120,"default":10},"surfaces":["hotkey","deck"]},
          {"id":"polls.start","group":"polls","label":"Start a saved poll","short":"Poll","icon":"sort","kind":"press","scope":"control","target":"poll","surfaces":["hotkey","deck"]},
          {"id":"counters.add","group":"counters","label":"Add to a counter","short":"Add","icon":"plus","kind":"press","scope":"control","target":"counter","surfaces":["hotkey","deck"]},
          {"id":"overlay.widget","group":"overlay","label":"Show or hide a widget","short":"Widget","icon":"eye","kind":"toggle","scope":"control","target":"widget","value":{"label":"Then put it back after (seconds)","min":1,"max":3600,"default":null},"surfaces":["hotkey","deck"]},
          {"id":"overlay.whole","group":"overlay","label":"Hide or show the whole overlay","short":"Hide overlay","icon":"eyeoff","kind":"toggle","scope":"control","value":{"label":"Then put it back after (seconds)","min":1,"max":3600,"default":null},"surfaces":["hotkey","deck"]},
          {"id":"overlay.game","group":"overlay","label":"Game layout","short":"Game layout","icon":"gamepad","kind":"press","scope":"control","target":"game-layout","surfaces":["hotkey","deck"]},
          {"id":"giveaways.run","group":"giveaways","label":"Run a giveaway","short":"Run","icon":"gift","kind":"press","scope":"control","target":"giveaway","surfaces":["hotkey","deck"]},
          {"id":"giveaways.draw","group":"giveaways","label":"Draw a winner","short":"Draw","icon":"dice","kind":"press","scope":"control","surfaces":["hotkey","deck"]},
          {"id":"giveaways.accept","group":"giveaways","label":"Accept the winner","short":"Accept","icon":"check","kind":"press","scope":"control","surfaces":["hotkey","deck"]},
          {"id":"counters.set","group":"counters","label":"Set a counter","short":"Set","icon":"hash","kind":"press","scope":"control","target":"counter","value":{"label":"Count","min":-999999999,"max":999999999,"default":0},"surfaces":["deck"]}
         ]}
        """;

    /// <summary>
    /// tests/samples.json: a state message, the choices and the answer to a press. ShowSteward's own tests hold the same
    /// file to its schemas (packages/core/src/remote-actions/plugins.unit.test.ts), so a field renamed there fails here.
    /// </summary>
    private static readonly JsonElement Samples = ReadSamples();
    internal static readonly string StateMessageJson = Samples.GetProperty("state").GetRawText();
    internal static readonly string StateJson = Samples.GetProperty("state").GetProperty("state").GetRawText();
    internal static readonly string ChoicesJson = Samples.GetProperty("choices").GetRawText();
    private static readonly string PressJson = Samples.GetProperty("press").GetRawText();

    private static JsonElement ReadSamples()
    {
        using var file = Assembly.GetExecutingAssembly().GetManifestResourceStream("samples.json")!;
        using var doc = JsonDocument.Parse(file);
        return doc.RootElement.Clone();
    }

    internal static Catalogue SampleCatalogue() =>
        Catalogue.Create(RemoteActionList.Read(ActionsJson), RemoteChoices.Read(ChoicesJson));

    private static RemoteState State(string json) => FeedMessage.Read($$"""{"type":"state","state":{{json}}}""")!.State!;

    // ------------------------------------------------------------------ the groups

    private static void ActionParams()
    {
        var awkward = new ActionInput("Just Chatting | Q&A: 100% ✨", "Cam|1", 90);
        var text = ActionParam.Encode("obs.scene", awkward);
        Check(ActionParam.TryDecode(text, out var id, out var back) && id == "obs.scene" && back == awkward, $"a scene name with | : % and emoji comes back as it was ({text})");
        Equal("alerts.pause", ActionParam.Encode("alerts.pause"), "an action with no input is just its id");
        var oneLayout = new ActionInput("chat", Layout: "brb right");
        var layoutText = ActionParam.Encode("overlay.widget", oneLayout);
        Check(ActionParam.TryDecode(layoutText, out _, out var layoutBack) && layoutBack == oneLayout, $"a widget key keeps the layout it changes ({layoutText})");
        Check(!ActionParam.TryDecode("", out _, out _) && !ActionParam.TryDecode("obs.scene|x", out _, out _) && !ActionParam.TryDecode("a|v:abc", out _, out _), "junk is refused");
    }

    private static void CatalogueOffersTheDeckList()
    {
        var c = SampleCatalogue();
        string[] Names(EntryKind kind) => c.OfKind(kind).Select(e => e.DisplayName).ToArray();

        Check(Names(EntryKind.Key).Contains("Switch scene: Just Chatting | Q&A") && Names(EntryKind.Key).Contains("Switch scene: Starting Soon"), "a key for each OBS scene");
        Check(Names(EntryKind.Key).Contains("Run a command: !hype") && Names(EntryKind.Key).Contains("Play a playlist: Chill"), "a key for each command and playlist");
        Check(Names(EntryKind.Key).Contains("Run a giveaway: Elden Ring key"), "a key for each saved giveaway");
        Check(Names(EntryKind.Key).Contains("Game layout: Default") && Names(EntryKind.Key).Contains("Game layout: Minecraft"), "a key for Default and for each game");
        Check(Names(EntryKind.Key).Contains("Add to a counter: Deaths") && Names(EntryKind.Key).Contains("Add to a counter: Wins"), "counter keys for each counter");
        Check(c.OfKind(EntryKind.Key).Where(e => e.ActionId == "twitch.ad").Select(e => e.Input.Value).SequenceEqual([30.0, 60, 90, 120, 180]), "an ad key for each Twitch ad length");
        Check(Names(EntryKind.Switch).Contains("Pause or resume alerts") && Names(EntryKind.Switch).Contains("Slow mode on or off"), "toggles are switches");
        Check(Names(EntryKind.Switch).Contains("Hold to lower music"), "the hold action is a (latching) switch");
        Check(Names(EntryKind.Switch).Contains("Mute or unmute mic: the first mic") && Names(EntryKind.Switch).Contains("Mute or unmute mic: Mic/Aux"), "the mic: the first one, or a named one");
        Check(Names(EntryKind.Dial).SequenceEqual(["Stream volume slider"]), "sliders are dials");
        Check(Names(EntryKind.CounterDial).SequenceEqual(["Deaths", "Wins"]), "a dial for each counter");
        Check(Names(EntryKind.MixerDial).SequenceEqual(["Microphone", "Game", "Microphone, in your headphones", "Game, in your headphones"]), "a dial for each of the mixer's sounds, by its name, and one for the headphones");
        Check(Names(EntryKind.Key).Contains("Louder: Game") && Names(EntryKind.Switch).Contains("Mute a sound: Microphone"), "and its Louder key and Mute switch");
        Equal("mixer.ears-volume|t:game", c.OfKind(EntryKind.MixerDial).Last().Param, "kept by the sound's id, so renaming it keeps the dial");
        Check(!c.Entries.Any(e => e.ActionId is "obs.filter" or "polls.start"), "filters and saved polls (set up on the web deck) are not offered");
        Check(!c.OfKind(EntryKind.Key).Any(e => e.ActionId == "counters.set"), "setting a counter is a dial, not a key");
        Check(c.Entries.Select(e => e.Param).Distinct().Count() == c.Entries.Count, "every item's saved text is different");
        Check(Names(EntryKind.Switch).Contains("Show or hide a widget: Chat") && Names(EntryKind.Switch).Contains("Show or hide a widget: Chat, only in Be right back") && Names(EntryKind.Switch).Contains("Show or hide a widget: Text: Socials"), "a switch for each widget, and for each of its layouts when it is in more than one");
        Check(!Names(EntryKind.Switch).Contains("Show or hide a widget: Text: Socials, only in Main"), "a widget in one layout has no \"only in\" switch");
        Check(Names(EntryKind.Switch).Contains("Hide or show the whole overlay"), "the whole overlay is a switch");
        Equal("OBS", c.OfKind(EntryKind.Key).First(e => e.ActionId == "obs.scene").Group, "items are grouped with ShowSteward's group names");
    }

    private static void ReadsWhatIsSent()
    {
        Equal("", string.Join(", ", NotSent(typeof(RemoteState), Samples.GetProperty("state").GetProperty("state"), "state")), "every part of the state the plugin reads is sent");
        Equal("", string.Join(", ", NotSent(typeof(RemoteChoices), Samples.GetProperty("choices"), "choices")), "and every choice");
        var state = FeedMessage.Read(StateMessageJson)!.State!;
        Equal("", string.Join(", ", typeof(RemoteState).GetProperties().Where(p => p.GetValue(state) is null).Select(p => p.Name)), "and every part can be read");
    }

    /// <summary>The fields a model reads that the sample doesn't have, looking inside its objects and the first item of its lists.</summary>
    private static IEnumerable<string> NotSent(Type model, JsonElement sample, string where)
    {
        foreach (var property in model.GetProperties().Where(p => p.CanWrite))
        {
            var name = $"{where}.{JsonNamingPolicy.CamelCase.ConvertName(property.Name)}";
            if (!sample.TryGetProperty(JsonNamingPolicy.CamelCase.ConvertName(property.Name), out var value))
            {
                yield return name;
                continue;
            }

            var type = property.PropertyType;
            if (type.IsGenericType && type.GetGenericTypeDefinition() == typeof(List<>))
            {
                type = type.GetGenericArguments()[0];
                if (value.GetArrayLength() == 0)
                {
                    yield return $"{name} (empty in the sample)";
                    continue;
                }

                value = value[0];
            }

            if (type.Namespace != typeof(RemoteState).Namespace)
            {
                continue;
            }

            foreach (var inside in value.ValueKind == JsonValueKind.Object ? NotSent(type, value, name) : [$"{name} (null in the sample)"])
            {
                yield return inside;
            }
        }
    }

    private static void KeysFollowTheFeed()
    {
        var c = SampleCatalogue();
        var state = State(StateJson);
        Face Key(string param) => Faces.ForKey(param, c, state);

        Equal(true, Faces.Lit("obs.scene", new ActionInput("Just Chatting | Q&A"), state), "the current scene is lit");
        Equal(false, Faces.Lit("obs.scene", new ActionInput("Starting Soon"), state), "another scene isn't");
        Equal(true, Faces.Lit("obs.mic", new ActionInput(), state), "the first mic is lit while muted");
        Equal(true, Faces.Lit("chat.slow", new ActionInput(), state), "slow mode is on");
        Equal<bool?>(null, Faces.Lit("obs.record", new ActionInput(), new RemoteState()), "OBS's toggles are unknown while OBS isn't connected");
        var panic = new RemoteState { Panic = new PanicState { Phase = "on", Held = 3 } };
        Equal(true, Faces.Lit("panic.press", new ActionInput(), panic), "the panic key is lit while panic is on");
        Equal(false, Faces.Lit("panic.press", new ActionInput(), new RemoteState { Panic = new PanicState { Phase = "undone" } }), "and not once it is undone");
        Equal(false, Faces.Lit("panic.press", new ActionInput(), new RemoteState { Panic = new PanicState { Phase = "undoing" } }), "nor while it is being undone, when a press sets it off again");

        var deaths = Key(ActionParam.Encode("counters.add", new ActionInput("deaths")));
        Check(deaths.Big == "1,234" && deaths.Title == "Deaths", $"a counter key shows the count ({deaths})");
        var music = Key("music.play-pause");
        Check(music.Sub == "Night Drive" && music.Style == FaceStyle.Lit && music.Icon == "pause", $"the music key shows what's playing ({music})");
        var held = Key("alerts.hold");
        Check(held.Sub == "3 waiting" && held.Style == FaceStyle.Lit, "held alerts show how many are waiting");
        Check(Key("chat.slow").Sub == "On, 30s", "slow mode shows its seconds");
        Check(Faces.ForKey("obs.record", c, new RemoteState()).Sub == "OBS not connected", "OBS keys say when OBS isn't connected");
        var show = State("""{"show":{"name":"Friday","part":"Gameplay","number":2,"parts":4,"startedAt":0,"partStartedAt":0,"partEndsAt":600000,"movesOn":false}}""");
        Equal(true, Faces.Lit("shows.start-end", new ActionInput(), show), "the show's key is lit while a show runs");
        Equal(false, Faces.Lit("shows.start-end", new ActionInput(), new RemoteState()), "and not when none does");
        Check(Faces.ForKey("shows.start-end", c, show) is { Title: "Gameplay", Sub: "Part 2 of 4", Style: FaceStyle.Lit }, "it names the part that is on");
        Check(Faces.ForKey("shows.next", c, new RemoteState()) is { Sub: "No show running", Style: FaceStyle.Dim }, "Next part says when no show runs");
        string? Left(long now) => Faces.TimeLeft(show.Show!, DateTimeOffset.FromUnixTimeMilliseconds(now));
        Check(Left(0) == "10m left" && Left(590_000) == "1m left" && Left(630_000) == "Time's up" && Left(730_000) == "2m over", "the time a part has left, in whole minutes");
        Check(Key(ActionParam.Encode("commands.run", new ActionInput("gone"))).Sub == "Deleted", "a key for a deleted command says so");
        Check(Faces.ForStatus(LinkStatus.NotRunning) is { Title: "ShowSteward", Sub: "not running" }, "keys say \"ShowSteward not running\"");
        Check(Enum.GetValues<LinkStatus>().All(s => s == LinkStatus.Connected || Faces.ForStatus(s) is { Title: "ShowSteward" }), "every state but connected has a face");
        var overlay = State("""{"overlay":{"hiddenBy":null,"order":["main","brb"],"widgets":[{"id":"chat","on":["main"],"off":["brb"]},{"id":"socials","on":[],"off":["main"]}]}}""");
        Equal(true, Faces.Lit("overlay.widget", new ActionInput("chat"), overlay), "a widget is lit while it shows in the layout that is on");
        Equal(false, Faces.Lit("overlay.widget", new ActionInput("chat", Layout: "brb"), overlay), "and its key for one layout follows that layout");
        Check(Faces.ForKey(ActionParam.Encode("overlay.widget", new ActionInput("socials")), c, overlay) is { Title: "Text: Socials", Sub: "Hidden", Icon: "eyeoff" }, "a hidden widget's key says so");
        Check(Faces.ForKey(ActionParam.Encode("overlay.widget", new ActionInput("gone")), c, overlay) is { Sub: "Not in a layout", Style: FaceStyle.Dim }, "a widget no layout has says so");
        Equal(false, Faces.Lit("overlay.whole", new ActionInput(), overlay), "the whole overlay's key is dark while it shows");
        var panicked = State("""{"overlay":{"hiddenBy":"panic","order":[],"widgets":[]}}""");
        Check(Faces.ForKey("overlay.whole", c, panicked) is { Sub: "By panic", Style: FaceStyle.Bad }, "and says when the panic button hid it");
        Equal("40%", Faces.ForDial("music.stream-volume", c, 40).Big, "a volume dial shows a percentage");

        // Decision 68: a giveaway's keys show the count while it is open, and the claim countdown while a winner waits.
        var soon = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 3_600_000;
        var open = State("""{"giveaway":{"giveaway":"gv-elden01","phase":"open","count":214,"endsAt":null,"claimUntil":null}}""");
        var run = ActionParam.Encode("giveaways.run", new ActionInput("gv-elden01"));
        Check(Faces.ForKey(run, c, open) is { Title: "Elden Ring key", Big: "214", Sub: "Open", Style: FaceStyle.Lit }, "the open giveaway's Run key shows how many are in");
        Check(Faces.ForKey(run, c, new RemoteState()) is { Title: "Elden Ring key", Style: FaceStyle.Normal }, "and is plain when nothing runs");
        Check(Faces.ForKey("giveaways.draw", c, open) is { Sub: "Entries open", Style: FaceStyle.Dim }, "Draw is dimmed while entries are open");
        var waiting = State($$$"""{"giveaway":{"giveaway":"gv-elden01","phase":"winner","count":214,"endsAt":null,"claimUntil":{{{soon}}}}}""");
        // The key reads the real clock: right for the moment before it was drawn, the moment after, or one between.
        long Seconds() => (soon - DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 999) / 1000;
        var most = Seconds();
        var accept = Faces.ForKey("giveaways.accept", c, waiting);
        var least = Seconds();
        Check(accept is { Icon: "clock", Sub: "to answer", Style: FaceStyle.Lit }, "Accept shows that the winner has to answer");
        Check(Enumerable.Range((int)least, (int)(most - least) + 1).Any(s => accept.Big == $"{s / 60}:{s % 60:00}"), $"and the time left for it ({accept.Big})");
        Check(Faces.ForKey("giveaways.draw", c, waiting) is { Sub: "Waiting for Accept", Style: FaceStyle.Dim }, "and Draw waits for it");
        Equal("0:00", Faces.Countdown(1, ""), "a countdown never goes below 0:00");
    }

    private static void MixerDials()
    {
        var c = SampleCatalogue();
        var state = State(StateJson);
        string Param(string action, string sound) => ActionParam.Encode(action, new ActionInput(sound));
        Face Dial(string sound, RemoteState? from, double? turned = null) => Faces.ForMixerDial(Param("mixer.volume", sound), c, from, turned);

        Check(Dial("game", state) is { Title: "Game", Icon: "monitor", Big: "64%", Bar: 64, Style: FaceStyle.Normal }, "a dial shows its sound's name, icon and volume");
        Check(Dial("mic", state) is { Title: "Microphone", Icon: "micoff", Big: "Muted", Bar: 82, Style: FaceStyle.Bad }, "red while it is muted, with the volume it goes back to");
        Check(Dial("game", state, 70) is { Big: "70%", Bar: 70 } && Dial("mic", state, 84) is { Big: "84%", Style: FaceStyle.Bad }, "and the level just turned to, muted or not");
        Equal(64.0, Faces.MixerLevel(Param("mixer.volume", "game"), state), "it turns from ShowSteward's level");

        Face Ears(string sound, double? turned = null) => Faces.ForMixerDial(Param("mixer.ears-volume", sound), c, state, turned);
        Check(Ears("game") is { Title: "Game", Icon: "headphones", Big: "85%", Bar: 85, Style: FaceStyle.Normal }, "a headphones dial shows what the streamer hears");
        Check(Ears("mic") is { Icon: "volumeoff", Big: "Muted", Bar: 60, Style: FaceStyle.Dim }, "dimmed while it is silent there, never red: viewers may hear it");
        Equal(85.0, Faces.MixerLevel(Param("mixer.ears-volume", "game"), state), "it turns from the headphones' level");
        Equal("mixer.ears-mute", MixerActions.MuteOf("mixer.ears-volume"), "pressing it mutes the headphones");
        Equal("mixer.mute", MixerActions.MuteOf("mixer.volume"), "and the other the stream");
        Equal(false, Faces.Lit("mixer.ears-mute", new ActionInput("game"), state), "its Mute key follows the headphones");
        Check(Faces.ForKey(Param("mixer.ears-mute", "game"), c, state) is { Title: "Game", Icon: "headphones", Sub: "85%" }, "and shows them");

        var off = State("""{"mixer":{"on":false,"channels":[{"id":"game","name":"Game","icon":"monitor","volume":64,"muted":true,"ears":{"volume":50,"muted":true}}]}}""");
        Check(Dial("game", off) is { Title: "Game", Big: "Off", Sub: "Mixer is off", Style: FaceStyle.Dim }, "a dial says that the mixer is off");
        Equal(null, Faces.MixerLevel(Param("mixer.volume", "game"), off), "and then it doesn't turn");
        Equal(false, Faces.Lit("mixer.mute", new ActionInput("game"), off), "nor is Mute lit");
        Check(Faces.ForKey(Param("mixer.mute", "game"), c, off) is { Title: "Game", Sub: "Mixer is off", Style: FaceStyle.Dim }, "and the keys say so too");

        Check(Dial("gone", state) is { Sub: "Taken out", Style: FaceStyle.Dim } && Faces.MixerLevel(Param("mixer.volume", "gone"), state) is null, "a dial for a sound that was taken out says so");
        Check(Dial("game", new RemoteState()) is { Title: "Game", Big: "-", Style: FaceStyle.Dim }, "and one keeps its name before the state is known");

        Equal(true, Faces.Lit("mixer.mute", new ActionInput("mic"), state), "Mute is lit while its sound is muted");
        Check(Faces.ForKey(Param("mixer.mute", "mic"), c, state) is { Title: "Microphone", Icon: "micoff", Sub: "Muted", Style: FaceStyle.Lit }, "with the microphone's own icon");
        Check(Faces.ForKey(Param("mixer.louder", "game"), c, state) is { Title: "Game", Sub: "Louder", Big: "64%" }, "Louder shows how loud it is");

        var choices = RemoteChoices.Read(ChoicesJson)!;
        Check(!RemoteSession.ChoicesLookOld(choices, State("""{"mixer":{"on":true,"channels":[{"id":"mic","name":"Microphone","volume":1,"muted":false,"ears":{"volume":1,"muted":false}},{"id":"game","name":"Game","volume":1,"muted":false,"ears":{"volume":1,"muted":false}}]}}""")), "the same sounds need no new list");
        Check(RemoteSession.ChoicesLookOld(choices, State("""{"mixer":{"on":true,"channels":[{"id":"mic","name":"Microphone","volume":1,"muted":false,"ears":{"volume":1,"muted":false}}]}}""")), "one taken out does");
    }

    private static void KeyPictures()
    {
        Face[] faces =
        [
            new("pause", "Pause alerts", null, FaceStyle.Normal),
            new("obs", "Just Chatting & <friends>", "Showing", FaceStyle.Lit),
            new("hash", "Deaths", "Add", FaceStyle.Normal, "1,234,567"),
            new("alert", "That playlist has been deleted. Choose another.", null, FaceStyle.Bad),
            new("no-such-icon", "Supercalifragilisticexpialidocious", "x", FaceStyle.Dim),
            new("monitor", "Game", null, FaceStyle.Normal, "64%", 64),
        ];
        foreach (var face in faces)
        {
            var svg = KeyArt.Svg(face, 116);
            Check(TryParse(svg), $"{face.Title}: valid SVG");
        }

        Check(KeyArt.Wrap("That playlist has been deleted. Choose another.", 12, 2) is { Count: 2 } lines && lines[1].EndsWith('…'), "long words wrap to two lines and end with …");
        Check(KeyArt.Wrap("Supercalifragilisticexpialidocious", 12, 2).All(l => KeyArt.Measure(l, 12) <= KeyArt.TextWidth), "a long word is cut to fit");
        var emoji = string.Concat(Enumerable.Repeat("👩‍🚀", 12));
        Check(KeyArt.Wrap(emoji, 12, 1)[0].TrimEnd('…') is { Length: > 0 } kept && kept.Length % "👩‍🚀".Length == 0, "an emoji is never cut in half");
        Check(Icons.Shapes.ContainsKey("pause") && Icons.Shapes.ContainsKey("megaphone") && Icons.Shapes.ContainsKey("power"), "the app's icons are there");
    }

    private static readonly string SampleKey = "ssr_" + new string('A', 43);

    private static string ConnectionJson(int pid, int port, string key) => $$"""{"pid":{{pid}},"port":{{port}},"key":"{{key}}"}""";

    private static void FindingShowSteward()
    {
        Equal(new Connection(42, 8318, SampleKey), ConnectionFile.Parse(ConnectionJson(42, 8318, SampleKey)), "the connection file is read");
        Equal("http://127.0.0.1:8318/api/v1", ConnectionFile.Parse(ConnectionJson(42, 8318, SampleKey))!.BaseUrl, "the key only ever goes to 127.0.0.1");
        Check(!$"{ConnectionFile.Parse(ConnectionJson(42, 8318, SampleKey))}".Contains("ssr_"), "the key never ends up in a log by printing the connection");
        string[] bad = ["not json", "[]", "{}", ConnectionJson(42, 70000, SampleKey), ConnectionJson(0, 8318, SampleKey), ConnectionJson(42, 8318, "ssr_short"), """{"pid":"42","port":8318,"key":1}"""];
        Check(bad.All(text => ConnectionFile.Parse(text) is null), "a bad file means not running");

        var folder = Directory.CreateTempSubdirectory("showsteward-loupedeck-");
        try
        {
            Check(ConnectionFile.Read(folder.FullName) is null, "no file means not running");
            var file = Path.Combine(folder.FullName, ConnectionFile.Name);
            File.WriteAllText(file, ConnectionJson(12345, 8319, SampleKey));
            Check(ConnectionFile.Read(folder.FullName, _ => false) is null, "a file left by a ShowSteward that has gone means not running");
            Equal(8319, ConnectionFile.Read(folder.FullName, _ => true)?.Port, "a running ShowSteward's port is used");
            using var writing = new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite);
            Check(ConnectionFile.Read(folder.FullName, _ => true) is not null, "reading works while another program has the file open");
        }
        finally
        {
            folder.Delete(true);
        }

        Equal(Path.GetFullPath("/tmp/ss"), ConnectionFile.Folder(name => name == "SHOWSTEWARD_CONNECTION_DIR" ? "/tmp/ss" : null), "SHOWSTEWARD_CONNECTION_DIR is honoured, as the app does");
        if (OperatingSystem.IsWindows())
        {
            Equal(
                @"C:\Users\x\AppData\Local\ShowSteward",
                ConnectionFile.Folder(name => name switch { "LOCALAPPDATA" => @"C:\Users\x\AppData\Local", "SHOWSTEWARD_DATA_DIR" => @"D:\dev", _ => null }),
                "on Windows it is %LOCALAPPDATA%\\ShowSteward, whichever data folder ShowSteward uses");
        }
    }

    /// <summary>A stand-in for ShowSteward on a loopback port that refuses every key, and notes what it was sent.</summary>
    private static async Task RefusedKeyIsNotSentAgain()
    {
        var listener = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
        listener.Start();
        var port = ((System.Net.IPEndPoint)listener.LocalEndpoint).Port;
        var seen = new System.Collections.Concurrent.ConcurrentQueue<string>();
        using var stopServer = new CancellationTokenSource();
        var server = Task.Run(async () =>
        {
            while (!stopServer.IsCancellationRequested)
            {
                using var client = await listener.AcceptTcpClientAsync(stopServer.Token);
                var stream = client.GetStream();
                var buffer = new byte[8192];
                var read = await stream.ReadAsync(buffer, stopServer.Token);
                seen.Enqueue(System.Text.Encoding.ASCII.GetString(buffer, 0, read));
                await stream.WriteAsync("HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}"u8.ToArray(), stopServer.Token);
            }
        });

        var folder = Directory.CreateTempSubdirectory("showsteward-loupedeck-");
        try
        {
            var file = Path.Combine(folder.FullName, ConnectionFile.Name);
            File.WriteAllText(file, ConnectionJson(Environment.ProcessId, port, SampleKey));
            // Each time it reads the connection file it asks whether that process is running.
            var looks = 0;
            using var session = new RemoteSession(new SessionOptions
            {
                ConnectionFolder = folder.FullName,
                Version = "1.4.0",
                NotRunningRetry = TimeSpan.FromMilliseconds(50),
                IsRunning = _ => Interlocked.Increment(ref looks) > 0,
            });
            session.Start();
            await Until(() => session.Status == LinkStatus.Refused);

            // It has looked again and again since, at the same key.
            var before = Volatile.Read(ref looks);
            await Until(() => Volatile.Read(ref looks) >= before + 4);
            Equal(LinkStatus.Refused, session.Status, "the keys say ShowSteward can't connect");
            Equal(1, seen.Count, "the key is sent once");
            Check(seen.TryPeek(out var first) && first.Contains("ShowSteward-App: loupedeck.1.4.0"), "the plugin says which app it is");

            var newKey = "ssr_" + new string('B', 43);
            File.WriteAllText(file, ConnectionJson(Environment.ProcessId, port, newKey));
            await Until(() => seen.Count > 1);
            Check(seen.Last().Contains(newKey), "a new key in the file is tried at once");
            session.Stop();
        }
        finally
        {
            stopServer.Cancel();
            listener.Stop();
            await server.ContinueWith(_ => { });
            folder.Delete(true);
        }
    }

    private static void OtherVersions()
    {
        var c = SampleCatalogue();
        var state = State("""{"alerts":{"paused":"perhaps"},"music":{"playing":true,"streamVolume":40,"listenVolume":70,"lowered":false},"obs":7,"prediction":{"status":"thinking","question":"?"},"counters":[{"id":1},{"id":"deaths","name":"Deaths","value":3}]}""");
        Equal<bool?>(null, Faces.Lit("alerts.pause", new ActionInput(), state), "a light that can't be read isn't guessed");
        Equal("Not known", Faces.ForKey("alerts.pause", c, state).Sub, "and its key says so");
        Equal(true, Faces.Lit("music.play-pause", new ActionInput(), state), "the rest still works");
        Equal("3", Faces.ForKey(ActionParam.Encode("counters.add", new ActionInput("deaths")), c, state).Big, "one odd counter doesn't hide the others");
        var list = RemoteActionList.Read("""{"groups":[],"actions":[{"id":"alerts.skip","kind":"press"},{"name":"?"},{"id":"new.thing","value":"odd"}]}""");
        Check(list?.Actions.Select(a => a.Id).SequenceEqual(["alerts.skip"]) == true, "an action it can't read is left out");
        Check(FeedMessage.Read("""{"type":"beat"}""") is { Type: "beat", State: null } && FeedMessage.Read("[1]") is null, "a beat is only a sign of life");
    }

    /// <summary>A stand-in ShowSteward: answers the lists, opens the feed, and leaves "alerts.skip" without an answer.</summary>
    private static async Task SlowPressKeepsTheConnection()
    {
        var listener = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
        listener.Start();
        var seen = new System.Collections.Concurrent.ConcurrentQueue<string>();
        var apiVersion = 1;
        var sayMore = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var stopServer = new CancellationTokenSource();
        async Task Serve(System.Net.Sockets.TcpClient client)
        {
            using var _ = client;
            var stream = client.GetStream();
            var text = "";
            var buffer = new byte[8192];
            int Wanted() => System.Text.RegularExpressions.Regex.Match(text, "Content-Length: (\\d+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase) is { Success: true } m ? int.Parse(m.Groups[1].Value) : 0;
            while (text.IndexOf("\r\n\r\n", StringComparison.Ordinal) is var end && (end < 0 || text.Length < end + 4 + Wanted()))
            {
                var read = await stream.ReadAsync(buffer, stopServer.Token);
                if (read == 0)
                {
                    return;
                }

                text += System.Text.Encoding.ASCII.GetString(buffer, 0, read);
            }

            seen.Enqueue(text);
            if (text.Contains("Sec-WebSocket-Key: "))
            {
                var key = System.Text.RegularExpressions.Regex.Match(text, "Sec-WebSocket-Key: (\\S+)").Groups[1].Value;
                var accept = Convert.ToBase64String(System.Security.Cryptography.SHA1.HashData(System.Text.Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
                await stream.WriteAsync(System.Text.Encoding.ASCII.GetBytes($"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Protocol: showsteward.v1\r\nSec-WebSocket-Accept: {accept}\r\n\r\n"), stopServer.Token);
                using var ws = System.Net.WebSockets.WebSocket.CreateFromStream(stream, true, "showsteward.v1", TimeSpan.FromSeconds(30));
                foreach (var message in new[] { $$"""{"type":"hello","version":{{apiVersion}}}""", """{"type":"beat"}""", StateMessageJson })
                {
                    await ws.SendAsync(System.Text.Encoding.UTF8.GetBytes(message), System.Net.WebSockets.WebSocketMessageType.Text, true, stopServer.Token);
                }

                await sayMore.Task.WaitAsync(stopServer.Token);
                await ws.SendAsync(System.Text.Encoding.UTF8.GetBytes(StateMessageJson), System.Net.WebSockets.WebSocketMessageType.Text, true, stopServer.Token);

                await Task.Delay(Timeout.Infinite, stopServer.Token);
            }

            if (text.Contains("alerts.skip"))
            {
                await Task.Delay(Timeout.Infinite, stopServer.Token);
            }

            var body = text.StartsWith("GET /api/v1/actions ", StringComparison.Ordinal) ? ActionsJson : text.StartsWith("GET /api/v1/choices ", StringComparison.Ordinal) ? ChoicesJson : PressJson;
            var bytes = System.Text.Encoding.UTF8.GetBytes(body);
            await stream.WriteAsync(System.Text.Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {bytes.Length}\r\nConnection: close\r\n\r\n"), stopServer.Token);
            await stream.WriteAsync(bytes, stopServer.Token);
        }

        _ = Task.Run(async () =>
        {
            while (!stopServer.IsCancellationRequested)
            {
                _ = Serve(await listener.AcceptTcpClientAsync(stopServer.Token)).ContinueWith(_ => { });
            }
        });

        var port = ((System.Net.IPEndPoint)listener.LocalEndpoint).Port;
        var folder = Directory.CreateTempSubdirectory("showsteward-loupedeck-");
        try
        {
            File.WriteAllText(Path.Combine(folder.FullName, ConnectionFile.Name), ConnectionJson(Environment.ProcessId, port, SampleKey));
            var looks = 0;
            SessionOptions Options() => new()
            {
                ConnectionFolder = folder.FullName,
                Version = "1.4.0",
                NotRunningRetry = TimeSpan.FromMilliseconds(50),
                IsRunning = _ => Interlocked.Increment(ref looks) > 0,
            };
            var options = Options();

            // How long a press waits for its answer: short for the one that never gets any, and longer than any computer needs for the other.
            void WaitForAnswers(TimeSpan limit) => typeof(SessionOptions).GetProperty(nameof(SessionOptions.RunTimeout))!.SetValue(options, limit);
            using (var session = new RemoteSession(options))
            {
                var told = 0;
                session.StateChanged += () => throw new InvalidOperationException("the device has gone");
                session.StateChanged += () => told++;
                session.Start();
                await Until(() => session.State is not null && told > 0);
                Check(session.Status == LinkStatus.Connected && told == 1, "a listener that throws stops neither the others nor the connection");

                WaitForAnswers(TimeSpan.FromMilliseconds(100));
                var late = await session.RunAsync("alerts.skip", new ActionInput());
                Check(late is { Ok: false, Late: true, Message: RemoteSession.LateWords }, "a press with no answer yet says it may still happen");
                WaitForAnswers(TimeSpan.FromMinutes(1));
                var resumed = await session.RunAsync("alerts.pause", new ActionInput(), on: false);
                Check(resumed is { Ok: true, Message: "Alerts resumed" } && seen.Last().Contains("\"on\":false"), "a toggle says how it should be after");

                // What ShowSteward says next still comes over the same connection.
                sayMore.SetResult();
                await Until(() => told == 2);
                Equal(1, seen.Count(s => s.Contains("Sec-WebSocket-Key: ")), "the connection was never dropped");
                session.Stop();
            }

            apiVersion = RemoteSession.ApiVersion + 1;
            using (var session = new RemoteSession(Options()))
            {
                session.Start();
                await Until(() => session.Status == LinkStatus.UpdatePlugin);
                var before = Volatile.Read(ref looks);
                await Until(() => Volatile.Read(ref looks) >= before + 4);
                Equal(LinkStatus.UpdatePlugin, session.Status, "a newer ShowSteward says to update the plugin");
                Equal(2, seen.Count(s => s.Contains("Sec-WebSocket-Key: ")), "and isn't asked again");
                Equal(Faces.StatusMessage(LinkStatus.UpdatePlugin), (await session.RunAsync("alerts.pause", new ActionInput())).Message, "a press says so too");
                session.Stop();
            }
        }
        finally
        {
            stopServer.Cancel();
            listener.Stop();
            folder.Delete(true);
        }
    }

    private static async Task HoldsAreOwned()
    {
        var sent = new List<bool>();
        var ok = true;
        using var latch = new HoldLatch(
            (_, down) =>
            {
                lock (sent)
                {
                    sent.Add(down);
                }

                return Task.FromResult(new RunResult(ok, ""));
            },
            TimeSpan.FromMilliseconds(150));

        // The light is on for another deck's hold: this key's first press is still a hold of its own.
        latch.Look(true, _ => true);
        await latch.Press("music.lower");
        await latch.Press("music.lower");
        Check(sent.SequenceEqual([true, false]), "a press holds, the next lets go");

        await latch.Press("music.lower");
        latch.Look(true, _ => false);
        Check(latch.IsHeld("music.lower"), "an old state doesn't end a hold that has just begun");
        await Until(() =>
        {
            lock (sent)
            {
                return sent.Count >= 5;
            }
        });
        lock (sent)
        {
            Check(sent.Skip(2).All(down => down), "a hold left on is said again now and then");
        }

        latch.Look(true, _ => true);
        latch.Look(true, _ => false);
        Check(!latch.IsHeld("music.lower"), "a hold ShowSteward ended is over here too");

        await latch.Press("music.lower");
        ok = false;
        await latch.Press("music.lower");
        Check(latch.IsHeld("music.lower"), "a release that failed can be pressed again");
        latch.Look(false, _ => null);
        Check(!latch.IsHeld("music.lower"), "a hold ends with the connection");
    }

    private static async Task TurnsAreGathered()
    {
        async Task<List<double>> Sent(bool adds, params double[] turns)
        {
            var sent = new List<double>();
            var answer = new TaskCompletionSource();
            var sender = new TurnSender(
                (_, amount) =>
                {
                    sent.Add(amount);
                    return answer.Task;
                },
                adds);
            foreach (var turn in turns)
            {
                sender.Turn("dial", turn);
            }

            // What waited for the answer goes on inside SetResult, so all of it has been sent when that is done.
            answer.SetResult();
            await answer.Task;
            return sent;
        }

        Check((await Sent(true, 1, 1, 5, -2)).SequenceEqual([1.0, 4]), "a counter's clicks add up");
        Check((await Sent(false, 42, 44, 46)).SequenceEqual([42.0, 46]), "a volume sends the last level");
    }

    private static bool TryParse(string xml)
    {
        try
        {
            XDocument.Parse(xml);
            return true;
        }
        catch (System.Xml.XmlException)
        {
            return false;
        }
    }
}
