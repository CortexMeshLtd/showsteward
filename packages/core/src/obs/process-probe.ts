/**
 * Is OBS running? Asked only after a refused connection, to tell "OBS is not open" from "OBS is open but its
 * remote control is off", and on Windows to find a portable install's settings from the running program's path.
 * The real one is `ObsComputer.probe` (../obs-setup/computer.ts), given only by the process entry.
 */
export interface ObsProcessInfo {
  running: boolean;
  /** Running OBS programs, where the system says. */
  programs: ObsProgramFile[];
}

/** An OBS program: its full path, and the arguments it was started with. */
export interface ObsProgramFile {
  exe: string;
  args: readonly string[];
}

/** null: could not tell. */
export type ObsProcessProbe = () => Promise<ObsProcessInfo | null>;

/** Runs a program and returns its standard output. Rejects on failure or timeout. */
export type RunText = (file: string, args: readonly string[]) => Promise<string>;
