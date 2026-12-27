// The plugin's one connection to ShowSteward: a thin client of the loopback Remote API
// (docs/v2/12-remote-api.md). It connects by itself (decision 44): ShowSteward's connection file says
// where it is and holds its key, both new each time ShowSteward starts, so every attempt reads it
// again. It reads the action list and choices, keeps the state feed open, and runs actions with POST
// /actions/run. When ShowSteward isn't running it says so and looks again quietly: a change shows on
// the keys, and only changes are logged.
//
// Only the feed says whether ShowSteward is there: a press that fails or is answered late says
// something about that press and never drops the connection (a refused key aside).
namespace Loupedeck.ShowStewardPlugin.Remote;

using System.Net;
using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

public sealed class SessionOptions
{
    /// <summary>The folder ShowSteward writes its connection file to (ConnectionFile.Folder).</summary>
    public required string ConnectionFolder { get; init; }

    /// <summary>This plugin's version, which ShowSteward shows on its Decks page.</summary>
    public required string Version { get; init; }

    /// <summary>Where the last action list and choices are kept, so keys have names before ShowSteward starts.</summary>
    public string? CacheFolder { get; init; }

    public Action<string>? Log { get; init; }

    /// <summary>Tests: whether a process id is running (the connection file's pid).</summary>
    public Func<int, bool>? IsRunning { get; init; }

    public TimeSpan RequestTimeout { get; init; } = TimeSpan.FromSeconds(5);

    /// <summary>How long a press waits for its answer (REMOTE_RUN_TIMEOUT_MS in packages/protocol).</summary>
    public TimeSpan RunTimeout { get; init; } = TimeSpan.FromSeconds(10);

    /// <summary>How long to wait before looking again while ShowSteward isn't running.</summary>
    public TimeSpan NotRunningRetry { get; init; } = TimeSpan.FromSeconds(2);

    /// <summary>How long to wait when ShowSteward says it has had too many wrong keys.</summary>
    public TimeSpan BusyRetry { get; init; } = TimeSpan.FromSeconds(60);

    /// <summary>How often the connection file is read while connected, to follow a copy of ShowSteward started since.</summary>
    public TimeSpan FollowEvery { get; init; } = TimeSpan.FromSeconds(5);

    /// <summary>How often the choices (commands, effects, playlists) are read again while connected.</summary>
    public TimeSpan ChoicesRefresh { get; init; } = TimeSpan.FromSeconds(60);
}

/// <summary>What happened to one press.</summary>
/// <param name="Late">No answer in time: it may still happen.</param>
public sealed record RunResult(bool Ok, string Message, bool NeedsConfirm = false, bool Late = false);

public sealed class RemoteSession : IDisposable
{
    public const string FeedProtocol = "showsteward.v1";

    /// <summary>The version of ShowSteward's API this plugin speaks (REMOTE_API_VERSION in packages/protocol).</summary>
    public const int ApiVersion = 1;

    /// <summary>A press with no answer in time (REMOTE_LATE_WORDS in packages/protocol).</summary>
    public const string LateWords = "ShowSteward has not answered yet. It may still happen, so look before you press again.";

    private const int MaxFeedMessage = 4 * 1024 * 1024;

    private readonly SessionOptions options;
    private readonly HttpClient http;
    private readonly SemaphoreSlim wake = new(0);
    private readonly object gate = new();
    private CancellationTokenSource? stop;
    private CancellationTokenSource? link;
    private Task? loop;
    private Connection? current;
    private Connection? refused;

    /// <summary>A ShowSteward whose version doesn't go with this plugin's: not asked again until another one starts.</summary>
    private (Connection By, LinkStatus Status)? unfit;
    private int refreshing;
    private string catalogueSignature = "";

    public RemoteSession(SessionOptions options)
    {
        this.options = options;
        this.http = new HttpClient(new SocketsHttpHandler { UseProxy = false, PooledConnectionLifetime = TimeSpan.FromMinutes(1) })
        {
            // Each request has its own limit (SendAsync).
            Timeout = Timeout.InfiniteTimeSpan,
        };
        this.Catalogue = this.LoadCache();
        this.catalogueSignature = Signature(this.Catalogue);
    }

    public event Action? StatusChanged;

    public event Action? StateChanged;

    public event Action? CatalogueChanged;

    public LinkStatus Status { get; private set; } = LinkStatus.Starting;

    public Catalogue Catalogue { get; private set; }

    /// <summary>The latest state from the feed; null until the first arrives.</summary>
    public RemoteState? State { get; private set; }

    public void Start()
    {
        lock (this.gate)
        {
            if (this.loop is not null)
            {
                return;
            }

            this.stop = new CancellationTokenSource();
            var token = this.stop.Token;
            this.loop = Task.Run(() => this.RunLoop(token));
        }
    }

    public void Stop()
    {
        Task? running;
        lock (this.gate)
        {
            this.stop?.Cancel();
            this.link?.Cancel();
            running = this.loop;
            this.loop = null;
        }

        try
        {
            running?.Wait(TimeSpan.FromSeconds(3));
        }
        catch (AggregateException)
        {
        }
    }

    /// <summary>Try again now: a key was pressed while not connected.</summary>
    public void Wake() => this.wake.Release();

    /// <summary>Drop the connection, find ShowSteward and start again.</summary>
    private void Reconnect()
    {
        lock (this.gate)
        {
            this.link?.Cancel();
        }

        this.Wake();
    }

    public void Dispose()
    {
        this.Stop();
        this.http.Dispose();
        this.wake.Dispose();
    }

    // ---------------------------------------------------------------- running actions

    /// <summary>Runs one action (POST /actions/run). Never throws: a refusal says why in plain words.</summary>
    /// <param name="on">For a toggle: how it should be after, from what the key showed. Null flips it.</param>
    public async Task<RunResult> RunAsync(string actionId, ActionInput input, bool confirmed = false, bool? down = null, bool? on = null)
    {
        var to = this.current;
        if (this.Status != LinkStatus.Connected || to is null)
        {
            this.Wake();
            return new RunResult(false, this.Status switch
            {
                LinkStatus.Refused => "ShowSteward refused to connect",
                LinkStatus.Waiting or LinkStatus.UpdatePlugin or LinkStatus.UpdateShowSteward => Faces.StatusMessage(this.Status)!,
                _ => "ShowSteward isn't running",
            });
        }

        var inputJson = new JsonObject();
        if (input.Target is not null)
        {
            inputJson["target"] = input.Target;
        }

        if (input.Source is not null)
        {
            inputJson["source"] = input.Source;
        }

        if (input.Layout is not null)
        {
            inputJson["layout"] = input.Layout;
        }

        if (input.Value is not null)
        {
            inputJson["value"] = input.Value;
        }

        var body = new JsonObject { ["action"] = actionId, ["input"] = inputJson };
        if (confirmed)
        {
            body["confirmed"] = true;
        }

        if (down is not null)
        {
            body["down"] = down;
        }

        if (on is not null)
        {
            body["on"] = on;
        }

        try
        {
            using var request = this.Request(HttpMethod.Post, to, "/actions/run");
            request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
            using var response = await this.SendAsync(request, this.options.RunTimeout, CancellationToken.None).ConfigureAwait(false);
            var text = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
            if (response.IsSuccessStatusCode)
            {
                return new RunResult(true, RemoteJson.ParseObject(text, o => RemoteJson.Part<string>(o, "done")) ?? "Done");
            }

            var error = RemoteJson.Parse<ErrorReply>(text)?.Error;
            var message = error?.Message is { Length: > 0 } m ? m : "ShowSteward could not do that.";
            if (response.StatusCode == HttpStatusCode.Unauthorized)
            {
                // Another copy of ShowSteward has that port now.
                this.Reconnect();
                return new RunResult(false, "ShowSteward isn't answering");
            }

            return new RunResult(false, message, error?.Code == "needs-confirm");
        }
        catch (OperationCanceledException)
        {
            return new RunResult(false, LateWords, Late: true);
        }
        catch (HttpRequestException)
        {
            return new RunResult(false, "ShowSteward isn't answering");
        }
    }

    // ---------------------------------------------------------------- the connection

    /// <summary>The header that says which app this is, "loupedeck.1.4.0" (localAppText in packages/protocol/src/local-apps.ts).</summary>
    private const string AppHeader = "ShowSteward-App";

    private string AppText => $"loupedeck.{this.options.Version}";

    /// <summary>Sends a request and reads its whole answer, or throws OperationCanceledException after <paramref name="limit"/>.</summary>
    private async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, TimeSpan limit, CancellationToken token)
    {
        using var timed = CancellationTokenSource.CreateLinkedTokenSource(token);
        timed.CancelAfter(limit);
        return await this.http.SendAsync(request, timed.Token).ConfigureAwait(false);
    }

    private HttpRequestMessage Request(HttpMethod method, Connection to, string path)
    {
        var request = new HttpRequestMessage(method, to.BaseUrl + path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", to.Key);
        request.Headers.Add(AppHeader, this.AppText);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        return request;
    }

    private async Task RunLoop(CancellationToken stopping)
    {
        while (!stopping.IsCancellationRequested)
        {
            try
            {
                var wait = await this.ConnectOnce(stopping).ConfigureAwait(false);
                if (wait > TimeSpan.Zero)
                {
                    await this.WaitAsync(wait, stopping).ConfigureAwait(false);
                }
            }
            catch (OperationCanceledException) when (stopping.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                this.options.Log?.Invoke($"ShowSteward connection: {ex.GetType().Name}: {ex.Message}");
                this.SetStatus(LinkStatus.NotRunning);
                await this.WaitAsync(this.options.NotRunningRetry, stopping).ConfigureAwait(false);
            }
        }
    }

    /// <summary>One go: returns how long to wait before the next.</summary>
    private async Task<TimeSpan> ConnectOnce(CancellationToken stopping)
    {
        var found = ConnectionFile.Read(this.options.ConnectionFolder, this.options.IsRunning);
        if (found is null)
        {
            this.SetStatus(LinkStatus.NotRunning);
            return this.options.NotRunningRetry;
        }

        if (found == this.refused)
        {
            // Refused with this very key: not asked again until the file changes, so the plugin
            // never runs into ShowSteward's limit on wrong keys.
            this.SetStatus(LinkStatus.Refused);
            return this.options.NotRunningRetry;
        }

        if (this.unfit is { } no && no.By == found)
        {
            this.SetStatus(no.Status);
            return this.options.NotRunningRetry;
        }

        CancellationTokenSource thisLink;
        lock (this.gate)
        {
            this.link?.Dispose();
            this.link = CancellationTokenSource.CreateLinkedTokenSource(stopping);
            thisLink = this.link;
        }

        var token = thisLink.Token;

        try
        {
            using var request = this.Request(HttpMethod.Get, found, "/whoami");
            using var response = await this.SendAsync(request, this.options.RequestTimeout, token).ConfigureAwait(false);
            if (!response.IsSuccessStatusCode)
            {
                return this.Turned(response.StatusCode, found);
            }
        }
        catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException && !stopping.IsCancellationRequested)
        {
            this.SetStatus(LinkStatus.NotRunning);
            return this.options.NotRunningRetry;
        }

        this.current = found;
        await this.RefreshCatalogue(token).ConfigureAwait(false);
        return await this.RunFeed(found, token, stopping).ConfigureAwait(false);
    }

    /// <summary>ShowSteward answered no: what that means, and how long to wait.</summary>
    private TimeSpan Turned(HttpStatusCode? answer, Connection by)
    {
        switch (answer)
        {
            case HttpStatusCode.Unauthorized:
                // Perhaps ShowSteward restarted since the file was read: look again straight away.
                this.refused = by;
                return TimeSpan.FromMilliseconds(300);
            case HttpStatusCode.TooManyRequests:
                this.SetStatus(LinkStatus.Waiting);
                return this.options.BusyRetry;
            default:
                this.SetStatus(LinkStatus.NotRunning);
                return this.options.NotRunningRetry;
        }
    }

    private async Task<TimeSpan> RunFeed(Connection to, CancellationToken token, CancellationToken stopping)
    {
        using var ws = new ClientWebSocket();
        ws.Options.Proxy = null;
        ws.Options.CollectHttpResponseDetails = true;
        ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(20);
        ws.Options.SetRequestHeader("Authorization", $"Bearer {to.Key}");
        ws.Options.SetRequestHeader(AppHeader, this.AppText);
        ws.Options.AddSubProtocol(FeedProtocol);
        try
        {
            using var connectTimeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            connectTimeout.CancelAfter(this.options.RequestTimeout);
            await ws.ConnectAsync(new Uri(to.FeedUrl), connectTimeout.Token).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is WebSocketException or OperationCanceledException && !stopping.IsCancellationRequested)
        {
            return this.Turned(ws.HttpStatusCode, to);
        }

        var buffer = new byte[16 * 1024];
        using var message = new MemoryStream();

        // Commands, effects and playlists can change without the feed showing it: read the choices
        // again now and then while connected.
        using var connected = CancellationTokenSource.CreateLinkedTokenSource(token);
        _ = Task.Run(
            async () =>
            {
                using var timer = new PeriodicTimer(this.options.ChoicesRefresh);
                while (await timer.WaitForNextTickAsync(connected.Token).ConfigureAwait(false))
                {
                    await this.RefreshCatalogue(connected.Token).ConfigureAwait(false);
                }
            },
            connected.Token).ContinueWith(_ => { }, TaskScheduler.Default);

        // A copy of ShowSteward started since has replaced the connection file: follow it.
        _ = Task.Run(
            async () =>
            {
                using var timer = new PeriodicTimer(this.options.FollowEvery);
                while (await timer.WaitForNextTickAsync(connected.Token).ConfigureAwait(false))
                {
                    if (ConnectionFile.Read(this.options.ConnectionFolder, this.options.IsRunning) is { } now && now != to)
                    {
                        this.Reconnect();
                        return;
                    }
                }
            },
            connected.Token).ContinueWith(_ => { }, TaskScheduler.Default);

        try
        {
            while (ws.State == WebSocketState.Open && !token.IsCancellationRequested)
            {
                message.SetLength(0);
                WebSocketReceiveResult part;
                do
                {
                    part = await ws.ReceiveAsync(buffer, token).ConfigureAwait(false);
                    if (part.MessageType == WebSocketMessageType.Close)
                    {
                        break;
                    }

                    message.Write(buffer, 0, part.Count);
                    if (message.Length > MaxFeedMessage)
                    {
                        return this.options.NotRunningRetry;
                    }
                }
                while (!part.EndOfMessage);

                if (part.MessageType == WebSocketMessageType.Close)
                {
                    break;
                }

                var feed = FeedMessage.Read(Encoding.UTF8.GetString(message.GetBuffer(), 0, (int)message.Length));
                if (feed is { Type: "hello", Version: { } version } && version != ApiVersion)
                {
                    this.unfit = (to, version > ApiVersion ? LinkStatus.UpdatePlugin : LinkStatus.UpdateShowSteward);
                    this.SetStatus(this.unfit.Value.Status);
                    return this.options.NotRunningRetry;
                }

                this.SetStatus(LinkStatus.Connected);
                if (feed is { Type: "state", State: not null })
                {
                    this.State = feed.State;
                    this.Raise(this.StateChanged);
                    if (ChoicesLookOld(this.Catalogue.Choices, feed.State))
                    {
                        _ = this.RefreshCatalogue(token);
                    }
                }
            }
        }
        catch (Exception ex) when (ex is WebSocketException or OperationCanceledException && !stopping.IsCancellationRequested)
        {
        }
        finally
        {
            connected.Cancel();
        }

        // Closed: ShowSteward stopped, or another copy has started. Look again straight away.
        this.SetStatus(LinkStatus.Starting);
        return TimeSpan.FromMilliseconds(300);
    }

    /// <summary>The feed shows counters, scenes or sounds the choices don't have: read the choices again.</summary>
    public static bool ChoicesLookOld(RemoteChoices choices, RemoteState state)
    {
        if (state.Counters is { } counters
            && (counters.Count != choices.Counters.Count || counters.Zip(choices.Counters).Any(pair => pair.First.Id != pair.Second.Id || pair.First.Name != pair.Second.Name)))
        {
            return true;
        }

        // Decision 81: a sound added to the mixer has its dial at once.
        if (state.Mixer is { } mixer && !mixer.Channels.Select(c => (c.Id, c.Name)).SequenceEqual(choices.MixerChannels.Select(c => (c.Id, c.Name))))
        {
            return true;
        }

        return state.Obs is not null && !state.Obs.Scenes.SequenceEqual(choices.Scenes);
    }

    private async Task RefreshCatalogue(CancellationToken token)
    {
        var to = this.current;
        if (to is null || Interlocked.Exchange(ref this.refreshing, 1) == 1)
        {
            return;
        }

        try
        {
            var actionsJson = await this.GetText(to, "/actions", token).ConfigureAwait(false);
            var choicesJson = await this.GetText(to, "/choices", token).ConfigureAwait(false);
            var list = actionsJson is null ? null : RemoteActionList.Read(actionsJson);
            var choices = choicesJson is null ? null : RemoteChoices.Read(choicesJson);
            if (list is null || choices is null)
            {
                return;
            }

            // While OBS is away its scenes and mics drop out of the choices: keep the last ones, so
            // the action list doesn't lose them.
            var old = this.Catalogue.Choices;
            if (choices.Scenes.Count == 0 && choices.Inputs.Count == 0 && this.State?.Obs is null)
            {
                choices.Scenes = old.Scenes;
                choices.Inputs = old.Inputs;
            }

            this.SetCatalogue(Catalogue.Create(list, choices));
            this.SaveCache(list, choices);
        }
        catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
        {
        }
        finally
        {
            Volatile.Write(ref this.refreshing, 0);
        }
    }

    private async Task<string?> GetText(Connection to, string path, CancellationToken token)
    {
        using var request = this.Request(HttpMethod.Get, to, path);
        using var response = await this.SendAsync(request, this.options.RequestTimeout, token).ConfigureAwait(false);
        return response.IsSuccessStatusCode ? await response.Content.ReadAsStringAsync(token).ConfigureAwait(false) : null;
    }

    private void SetCatalogue(Catalogue next)
    {
        var signature = Signature(next);
        this.Catalogue = next;
        if (signature != this.catalogueSignature)
        {
            this.catalogueSignature = signature;
            this.Raise(this.CatalogueChanged);
        }
    }

    private static string Signature(Catalogue catalogue) =>
        string.Join("\n", catalogue.Entries.Select(e => $"{e.Kind}\t{e.Param}\t{e.DisplayName}\t{e.Group}"));

    private void SetStatus(LinkStatus status)
    {
        if (this.Status == status)
        {
            return;
        }

        var was = this.Status;
        this.Status = status;
        if (status != LinkStatus.Connected)
        {
            this.State = null;
        }

        // Quiet: a reconnect passes through Starting, which isn't worth a line.
        if (status != LinkStatus.Starting)
        {
            this.options.Log?.Invoke($"ShowSteward connection: {status}");
        }

        this.Raise(this.StatusChanged);
    }

    private void Raise(Action? listeners) => RaiseEach(listeners, this.options.Log);

    /// <summary>
    /// Tells each listener by itself. One that throws (a device unplugged while its keys are drawn) is
    /// logged, and neither the others nor the connection notice.
    /// </summary>
    public static void RaiseEach(Action? listeners, Action<string>? log)
    {
        foreach (var listener in listeners?.GetInvocationList() ?? [])
        {
            try
            {
                ((Action)listener)();
            }
            catch (Exception ex)
            {
                log?.Invoke($"Keys could not be updated: {ex.GetType().Name}: {ex.Message}");
            }
        }
    }

    private async Task WaitAsync(TimeSpan wait, CancellationToken stopping)
    {
        try
        {
            await this.wake.WaitAsync(wait, stopping).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (stopping.IsCancellationRequested)
        {
        }

        // Several wakes in a row are one wake.
        while (this.wake.CurrentCount > 0 && this.wake.Wait(0))
        {
        }
    }

    // ---------------------------------------------------------------- the cache

    private const string ActionsCache = "actions.json";
    private const string ChoicesCache = "choices.json";

    private Catalogue LoadCache()
    {
        if (this.options.CacheFolder is not { } folder)
        {
            return Catalogue.Empty;
        }

        try
        {
            var list = RemoteActionList.Read(File.ReadAllText(Path.Combine(folder, ActionsCache)));
            var choices = RemoteChoices.Read(File.ReadAllText(Path.Combine(folder, ChoicesCache)));
            return Catalogue.Create(list, choices);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return Catalogue.Empty;
        }
    }

    private void SaveCache(RemoteActionList list, RemoteChoices choices)
    {
        if (this.options.CacheFolder is not { } folder)
        {
            return;
        }

        try
        {
            Directory.CreateDirectory(folder);
            File.WriteAllText(Path.Combine(folder, ActionsCache), JsonSerializer.Serialize(list, RemoteJson.Options));
            File.WriteAllText(Path.Combine(folder, ChoicesCache), JsonSerializer.Serialize(choices, RemoteJson.Options));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
        }
    }
}
