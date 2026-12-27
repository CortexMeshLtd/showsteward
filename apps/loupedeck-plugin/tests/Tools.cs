namespace Loupedeck.ShowStewardPlugin.Tests;

using Loupedeck;
using Loupedeck.ShowStewardPlugin.Remote;

/// <summary>Development tools: pictures drawn with the SDK's own renderer, and a check against a running ShowSteward.</summary>
internal static class Tools
{
    /// <summary>Draws sample faces, and a Loupedeck Live's twelve keys as one sheet, into <paramref name="folder"/>.</summary>
    public static int Preview(string folder)
    {
        Directory.CreateDirectory(folder);
        var c = Tests.SampleCatalogue();
        var state = RemoteJson.Parse<RemoteState>(Tests.StateJson)!;
        Face Key(string param) => Faces.ForKey(param, c, state);

        var live = new[]
        {
            Key("alerts.pause"),
            Key("alerts.skip"),
            Key("alerts.hold"),
            Key("music.play-pause"),
            Key(ActionParam.Encode("obs.scene", new ActionInput("Just Chatting | Q&A"))),
            Key(ActionParam.Encode("obs.scene", new ActionInput("Starting Soon"))),
            Key("obs.mic"),
            Key("chat.slow"),
            Key(ActionParam.Encode("counters.add", new ActionInput("deaths"))),
            Key(ActionParam.Encode("twitch.ad", new ActionInput(Value: 90))),
            Faces.ForStatus(LinkStatus.NotRunning)!,
            Faces.ForStatus(LinkStatus.Refused)!,
        };
        var more = new[]
        {
            new Face("megaphone", "Press again", "to confirm", FaceStyle.Warn),
            new Face("alert", "That playlist has been deleted. Choose another.", null, FaceStyle.Bad),
            new Face("check", "Skip alert", "Done", FaceStyle.Good),
            Faces.ForDial("music.stream-volume", c, 40),
            Faces.ForDial(ActionParam.Encode("counters.set", new ActionInput("deaths")), c, 1234),
            Faces.ForMixerDial(ActionParam.Encode("mixer.volume", new ActionInput("game")), c, state, null),
            Faces.ForMixerDial(ActionParam.Encode("mixer.volume", new ActionInput("mic")), c, state, null),
            Faces.ForMixerDial(ActionParam.Encode("mixer.ears-volume", new ActionInput("game")), c, state, null),
            Faces.ForMixerDial(ActionParam.Encode("mixer.ears-volume", new ActionInput("mic")), c, state, null),
            Faces.ForMixerDial(ActionParam.Encode("mixer.volume", new ActionInput("game")), c, null, null),
            Key(ActionParam.Encode("mixer.mute", new ActionInput("mic"))),
            Faces.ForKey("obs.record", c, new RemoteState()),
            Key(ActionParam.Encode("commands.run", new ActionInput("cmd1"))),
            Faces.ForStatus(LinkStatus.Starting)!,
        };

        Sheet(live, 4, PluginImageSize.Width90, Path.Combine(folder, "live-keys.png"));
        Sheet(more, 4, PluginImageSize.Width90, Path.Combine(folder, "more-keys.png"));
        Sheet(live.Take(9).ToArray(), 3, PluginImageSize.Width116, Path.Combine(folder, "mx-creative-keypad.png"));
        Console.WriteLine($"Pictures written to {folder}");
        return 0;
    }

    /// <summary>The plugin icon: <paramref name="svgFile"/> drawn in the middle 192 px of a clear 256 px square (Logitech's guideline).</summary>
    public static int Icon(string svgFile, string pngFile)
    {
        using var art = BitmapImage.FromSvg(File.ReadAllText(svgFile));
        using var builder = new BitmapBuilder(256, 256);
        builder.Clear(BitmapColor.Transparent);
        builder.DrawImage(art, 32, 32, 192, 192);
        using var image = builder.ToImage();
        return image.SaveToFile(pngFile) ? 0 : 1;
    }

    /// <summary>Connects to a running ShowSteward the way the plugin does, and presses a few things.</summary>
    public static async Task<int> Live(string connectionFolder)
    {
        using var session = new RemoteSession(new SessionOptions { ConnectionFolder = connectionFolder, Version = "1.4.0", FollowEvery = TimeSpan.FromMilliseconds(500), Log = text => Console.WriteLine($"  log: {text}") });
        var ok = true;
        void Expect(bool good, string what)
        {
            ok &= good;
            Console.WriteLine($"  {(good ? "ok  " : "FAIL")}  {what}");
        }

        async Task<bool> Until(Func<bool> condition, int seconds = 10)
        {
            for (var i = 0; i < seconds * 20 && !condition(); i++)
            {
                await Task.Delay(50);
            }

            return condition();
        }

        session.Start();
        Expect(await Until(() => session.Status == LinkStatus.Connected && session.State is not null), $"connected, with the state from the feed (status {session.Status})");
        Expect(await Until(() => session.Catalogue.Entries.Count > 0), $"the action list arrived: {string.Join(", ", Enum.GetValues<EntryKind>().Select(k => $"{session.Catalogue.OfKind(k).Count()} {k}"))}");

        var paused = session.State?.Alerts?.Paused == true;
        var run = await session.RunAsync("alerts.pause", new ActionInput());
        Expect(run.Ok, $"pause alerts ran: {run.Message}");
        Expect(await Until(() => session.State?.Alerts?.Paused == !paused, 3), "the feed shows the change");
        Expect(Faces.ForKey("alerts.pause", session.Catalogue, session.State).Style == (paused ? FaceStyle.Normal : FaceStyle.Lit), "the key lights up");
        await session.RunAsync("alerts.pause", new ActionInput());

        var ad = await session.RunAsync("twitch.ad", new ActionInput(Value: 90));
        Expect(ad.NeedsConfirm, $"an ad asks first: {ad.Message}");

        var volume = await session.RunAsync("music.stream-volume", new ActionInput(Value: 33));
        Expect(volume.Ok, $"the stream volume dial sets a level: {volume.Message}");
        Expect(await Until(() => session.State?.Music?.StreamVolume == 33, 3), $"the feed shows the new level ({session.State?.Music?.StreamVolume})");

        var counterDial = session.Catalogue.OfKind(EntryKind.CounterDial).FirstOrDefault();
        Expect(counterDial is not null, "a counter has a dial");
        if (counterDial is not null)
        {
            var start = session.State?.Counters?.FirstOrDefault(c => c.Id == counterDial.Input.Target)?.Value ?? 0;
            var set = await session.RunAsync("counters.add", counterDial.Input with { Value = 2 });
            Expect(set.Ok, $"turning a counter's dial adds to the count: {set.Message}");
            Expect(
                await Until(() => session.State?.Counters?.FirstOrDefault(c => c.Id == counterDial.Input.Target)?.Value == start + 2, 3),
                "the feed shows the new count");
        }

        var missing = await session.RunAsync("commands.run", new ActionInput("no-such-command"));
        Expect(!missing.Ok, $"a deleted command says why: {missing.Message}");

        // live-check.mjs starts a second ShowSteward when it sees this line: the last started wins.
        var before = ConnectionFile.Read(connectionFolder);
        Console.WriteLine("START-ANOTHER");
        Expect(await Until(() => ConnectionFile.Read(connectionFolder) is { } now && now != before, 20), "a second ShowSteward took over the connection file");
        Expect(await Until(() => session.Status == LinkStatus.Connected && session.State?.Counters?.Any(c => c.Name == "Second") == true, 10), "the plugin follows it");

        // Then stops every ShowSteward, and starts one again: a new port and a new key.
        Console.WriteLine("STOP-ALL");
        Expect(await Until(() => session.Status == LinkStatus.NotRunning, 20), $"ShowSteward closed shows \"ShowSteward not running\" ({session.Status})");
        Console.WriteLine("START-AGAIN");
        Expect(await Until(() => session.Status == LinkStatus.Connected && session.State is not null, 30), $"ShowSteward started again: connected again by itself ({session.Status})");
        Expect((await session.RunAsync("alerts.pause", new ActionInput())).Ok, "and a press works");

        session.Stop();
        Console.WriteLine(ok ? "Live check passed." : "Live check FAILED.");
        return ok ? 0 : 1;
    }

    private static void Sheet(Face[] faces, int columns, PluginImageSize size, string file)
    {
        using var probe = new BitmapBuilder(size);
        var px = probe.Width;
        const int gap = 6;
        var rows = (faces.Length + columns - 1) / columns;
        using var sheet = new BitmapBuilder((columns * (px + gap)) + gap, (rows * (px + gap)) + gap);
        sheet.Clear(new BitmapColor(10, 10, 12));
        for (var i = 0; i < faces.Length; i++)
        {
            using var picture = BitmapImage.FromSvg(KeyArt.Svg(faces[i], px));
            sheet.DrawImage(picture, gap + ((i % columns) * (px + gap)), gap + ((i / columns) * (px + gap)), px, px);
        }

        using var image = sheet.ToImage();
        image.SaveToFile(file);
    }
}
