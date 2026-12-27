/**
 * Windows' own voices (decision record 40, "On this PC"): System.Speech (SAPI) and
 * Windows.Media.SpeechSynthesis (OneCore), through one long-lived Windows PowerShell 5.1 helper,
 * which alone can load the Windows Runtime types. Started the first time it is needed, it reads one
 * JSON request a line and answers one JSON line; requests go one at a time. If it stops it is
 * started again for the next request; it is ended when the Core stops.
 *
 * The script is passed with -EncodedCommand, so no script file is written or run from disk.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import type { VoiceId } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { windowsProgram } from "../windows-programs/index.js";
import { languageName, type EngineVoice, type SystemEngine } from "./engines.js";
import { decodeWav, type Audio } from "./wav.js";

/** The helper (spike 0.11's voices.ps1). */
export const WINDOWS_VOICES_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation${"`"}1'
  })[0]
function Wait-WinRt($op, [Type]$resultType) {
  $task = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($op))
  $null = $task.Wait(-1)
  $task.Result
}
$sapi = New-Object System.Speech.Synthesis.SpeechSynthesizer
$onecore = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
function Get-Voices {
  $list = @()
  foreach ($v in $sapi.GetInstalledVoices()) {
    if (-not $v.Enabled) { continue }
    $i = $v.VoiceInfo
    $list += [ordered]@{ engine = 'sapi'; id = $i.Name; name = $i.Name; lang = $i.Culture.Name }
  }
  foreach ($v in [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices) {
    $list += [ordered]@{ engine = 'onecore'; id = $v.Id; name = $v.DisplayName; lang = $v.Language }
  }
  $list
}
function Invoke-Sapi($req) {
  $sapi.SelectVoice($req.voice)
  $r = [Math]::Round([Math]::Log([double]$req.rate, 2) * 5)
  $sapi.Rate = [Math]::Max(-10, [Math]::Min(10, [int]$r))
  $sapi.SetOutputToWaveFile($req.out)
  try { $sapi.Speak([string]$req.text) } finally { $sapi.SetOutputToNull() }
}
function Invoke-OneCore($req) {
  $voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.Id -eq $req.voice } | Select-Object -First 1
  if (-not $voice) { throw "Voice not found" }
  $onecore.Voice = $voice
  $onecore.Options.SpeakingRate = [double]$req.rate
  $stream = Wait-WinRt ($onecore.SynthesizeTextToStreamAsync([string]$req.text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  try {
    $size = [uint32]$stream.Size
    $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
    $null = Wait-WinRt ($reader.LoadAsync($size)) ([uint32])
    $bytes = New-Object byte[] $size
    $reader.ReadBytes($bytes)
    [IO.File]::WriteAllBytes($req.out, $bytes)
    $reader.Dispose()
  } finally { $stream.Dispose() }
}
[Console]::Out.WriteLine((@{ ready = $true } | ConvertTo-Json -Compress))
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if (-not $line.Trim()) { continue }
  $answer = $null
  try {
    $req = $line | ConvertFrom-Json
    switch ($req.op) {
      'list' { $answer = @{ ok = $true; voices = @(Get-Voices) } }
      'speak' {
        if ($req.engine -eq 'sapi') { Invoke-Sapi $req } else { Invoke-OneCore $req }
        $answer = @{ ok = $true }
      }
      default { $answer = @{ ok = $false; error = 'Unknown request' } }
    }
  } catch {
    $answer = @{ ok = $false; error = "$($_.Exception.Message)" }
  }
  [Console]::Out.WriteLine(($answer | ConvertTo-Json -Compress -Depth 5))
  [Console]::Out.Flush()
}
`;

/** How long the helper may take to start (loading the speech assemblies), and to answer one request. */
const START_MS = 30_000;
const ANSWER_MS = 60_000;

export interface WindowsEngineDeps {
  /** Tests: how long an answer may take. */
  answerMs?: number;
  tempDir: string;
  logger: Logger;
  /** Tests: replaces starting powershell.exe. */
  spawnHelper?: () => ChildProcessWithoutNullStreams;
}

interface Pending {
  resolve: (answer: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** "Microsoft Hazel Desktop" is SAPI's name for the voice OneCore calls "Microsoft Hazel": shown once. */
export function windowsVoices(raw: readonly { engine?: unknown; id?: unknown; name?: unknown; lang?: unknown }[]): EngineVoice[] {
  const onecore = raw.filter((v) => v.engine === "onecore" && typeof v.id === "string" && typeof v.name === "string");
  const onecoreNames = new Set(onecore.map((v) => String(v.name).toLowerCase()));
  const out: EngineVoice[] = [];
  for (const v of raw) {
    if (typeof v.id !== "string" || typeof v.name !== "string" || !v.id || !v.name) continue;
    if (v.engine === "sapi") {
      if (onecoreNames.has(v.name.replace(/\s+Desktop$/i, "").toLowerCase())) continue;
    } else if (v.engine !== "onecore") continue;
    const id = `${v.engine}:${v.id}`;
    if (id.length > 200 || /\p{Cc}/u.test(id)) continue;
    out.push({ id, name: v.name.slice(0, 80), group: "system", language: typeof v.lang === "string" ? languageName(v.lang) : "" });
  }
  return out;
}

export function createWindowsEngine(deps: WindowsEngineDeps): SystemEngine {
  let child: ChildProcessWithoutNullStreams | null = null;
  let ready: Promise<void> | null = null;
  let buffer = "";
  let pending: Pending | null = null;
  let stopped = false;
  /** One request at a time. */
  let chain: Promise<unknown> = Promise.resolve();

  function spawnHelper(): ChildProcessWithoutNullStreams {
    if (deps.spawnHelper) return deps.spawnHelper();
    const encoded = Buffer.from(WINDOWS_VOICES_SCRIPT, "utf16le").toString("base64");
    return spawn(windowsProgram("powershell"), ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
  }

  function fail(err: Error): void {
    const waiting = pending;
    pending = null;
    if (waiting) {
      clearTimeout(waiting.timer);
      waiting.reject(err);
    }
  }

  /** A stuck helper is ended and forgotten at once, so the next request starts a new one instead of writing to it. */
  function giveUp(proc: ChildProcessWithoutNullStreams): void {
    if (child === proc) {
      child = null;
      ready = null;
    }
    proc.kill();
  }

  function start(): Promise<void> {
    if (ready) return ready;
    ready = new Promise<void>((resolve, reject) => {
      const proc = spawnHelper();
      child = proc;
      buffer = "";
      let started = false;
      const startTimer = setTimeout(() => {
        if (!started) {
          reject(new Error("Windows' voices took too long to start."));
          giveUp(proc);
        }
      }, START_MS);
      proc.stdout.setEncoding("utf8");
      proc.stdout.on("data", (chunk: string) => {
        // A late answer from a helper that was given up is not the new one's.
        if (child !== proc) return;
        buffer += chunk;
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          let message: Record<string, unknown>;
          try {
            message = JSON.parse(line.replace(/^\uFEFF/, "")) as Record<string, unknown>;
          } catch {
            deps.logger.debug("Windows voices helper wrote something that is not an answer", { line: line.slice(0, 200) });
            continue;
          }
          if (message.ready === true && !started) {
            started = true;
            clearTimeout(startTimer);
            resolve();
            continue;
          }
          const waiting = pending;
          pending = null;
          if (waiting) {
            clearTimeout(waiting.timer);
            waiting.resolve(message);
          }
        }
      });
      proc.stderr.setEncoding("utf8");
      proc.stderr.on("data", (chunk: string) => deps.logger.debug("Windows voices helper", { stderr: chunk.slice(0, 500) }));
      const ended = (why: string): void => {
        const current = child === proc;
        if (current) {
          child = null;
          ready = null;
        }
        clearTimeout(startTimer);
        if (!started) reject(new Error("Windows' voices couldn't start."));
        // A helper already given up takes nothing down with it: the waiting request is the new one's.
        if (!current) return;
        fail(new Error(`Windows' voices stopped (${why}).`));
        if (!stopped) deps.logger.warn("the Windows voices helper ended; it starts again when next needed", { why });
      };
      // Writing to a helper that is closing fails here; its end is reported below.
      proc.stdin.on("error", (err) => deps.logger.debug("Windows voices helper: could not write", { error: err.message }));
      proc.on("error", (err) => ended(err.message));
      proc.on("exit", (code) => ended(`exit ${String(code)}`));
    });
    // A start that failed is tried again on the next request.
    ready.catch(() => undefined);
    return ready;
  }

  /** One request, in its turn; `prepare` runs first, in the same turn. */
  function ask(request: Record<string, unknown>, prepare?: () => Promise<unknown>): Promise<Record<string, unknown>> {
    const run = chain.then(async () => {
      if (stopped) throw new Error("Read aloud has stopped.");
      await prepare?.();
      await start();
      const proc = child;
      if (!proc) throw new Error("Windows' voices couldn't start.");
      return new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => {
          fail(new Error("Windows' voices took too long to answer."));
          giveUp(proc);
        }, deps.answerMs ?? ANSWER_MS);
        pending = { resolve, reject, timer };
        proc.stdin.write(`${JSON.stringify(request)}\n`);
      });
    });
    chain = run.catch(() => undefined);
    return run;
  }

  return {
    async list() {
      const answer = await ask({ op: "list" });
      if (answer.ok !== true) throw new Error(typeof answer.error === "string" ? answer.error : "Windows couldn't list its voices.");
      const raw = Array.isArray(answer.voices) ? (answer.voices as Record<string, unknown>[]) : answer.voices ? [answer.voices as Record<string, unknown>] : [];
      return windowsVoices(raw);
    },
    async speak(voice: VoiceId, text: string, speed: number): Promise<Audio> {
      const colon = voice.indexOf(":");
      const engine = voice.slice(0, colon);
      if (engine !== "sapi" && engine !== "onecore") throw new Error("That isn't one of Windows' voices.");
      const out = path.join(deps.tempDir, `win-${randomUUID()}.wav`);
      try {
        const answer = await ask({ op: "speak", engine, voice: voice.slice(colon + 1), rate: speed, text, out }, () =>
          mkdir(deps.tempDir, { recursive: true }),
        );
        if (answer.ok !== true) throw new Error("That Windows voice couldn't read it. Try Look again, or another voice.");
        return decodeWav(await readFile(out));
      } finally {
        await rm(out, { force: true }).catch(() => undefined);
      }
    },
    stop() {
      stopped = true;
      fail(new Error("Read aloud has stopped."));
      const proc = child;
      child = null;
      ready = null;
      if (proc && proc.exitCode === null) {
        proc.stdin.end();
        proc.kill();
      }
      return Promise.resolve();
    },
  };
}
