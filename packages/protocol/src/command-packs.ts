/**
 * Ready-made chat commands (W-10, and S-12 "Add from a pack"). A pack's commands become ordinary
 * commands of the streamer's own: nothing remembers afterwards that they came from one.
 */
import { z } from "zod";

export const COMMAND_PACK_IDS = ["reactions", "replies", "looking-after"] as const;
export const commandPackIdSchema = z.enum(COMMAND_PACK_IDS);
export type CommandPackId = z.output<typeof commandPackIdSchema>;

export const commandPackSchema = z.object({
  id: commandPackIdSchema,
  /** "Command reactions". */
  name: z.string().min(1).max(60),
  /** "Each one plays a short animation on stream." */
  text: z.string().max(200),
  commands: z
    .array(
      z.object({
        /** Without the "!": "hype". */
        name: z.string().min(1).max(50),
        /** Viewers can already type this word and something answers (theirs, a built-in, a counter): adding the pack leaves it alone. */
        taken: z.boolean(),
        /** Needs one of the two links to say anything. */
        link: z.enum(["discord", "socials"]).nullable(),
      }),
    )
    .max(20),
});
export type CommandPack = z.output<typeof commandPackSchema>;
export const commandPacksSchema = z.object({ packs: z.array(commandPackSchema).max(20) });

const link = z.string().trim().max(300).default("");
export const addCommandPacksParamsSchema = z.object({
  packs: z.array(commandPackIdSchema).min(1).max(COMMAND_PACK_IDS.length),
  /** The two boxes, for !discord and !socials. Left empty, that command is added switched off. */
  discord: link,
  socials: link,
});
export const addCommandPacksResultSchema = z.object({
  /** Names added, without the "!". */
  added: z.array(z.string().max(50)).max(100),
  /** Already taken, so left alone. */
  skipped: z.array(z.string().max(50)).max(100),
  /** Of those added, the ones switched off until their link is filled in. */
  off: z.array(z.string().max(50)).max(100),
  /** It stopped part way: what was added, and why it stopped, in plain words. Null when it got to the end. */
  problem: z.string().max(600).nullable(),
});
export type AddCommandPacksResult = z.output<typeof addCommandPacksResultSchema>;
