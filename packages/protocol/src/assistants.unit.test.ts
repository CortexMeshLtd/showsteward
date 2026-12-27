import { describe, expect, it } from "vitest";
import { ASSISTANT_ACTION_ASK_FIRST, ASSISTANT_ACTIONS } from "./assistant-run-and-setup.js";
import {
  ASSISTANT_APP_CHOICES,
  ASSISTANT_APP_GUIDES,
  ASSISTANT_TOOLS,
  assistantSetupLine,
  assistantToolJsonSchema,
  maskKey,
  type AssistantLaunch,
} from "./assistants.js";

const packaged: AssistantLaunch = {
  command: "C:\\Program Files\\ShowSteward\\ShowSteward.exe",
  args: ["C:\\Program Files\\ShowSteward\\resources\\app.asar\\node_modules\\@showsteward\\core\\dist\\mcp-bridge\\main.js"],
  env: { ELECTRON_RUN_AS_NODE: "1", SHOWSTEWARD_DATA_DIR: "C:\\Users\\Sam\\AppData\\Roaming\\ShowSteward" },
};
const key = "ssk_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";

describe("AI assistant setup lines and tools", () => {
  it("gives each assistant app a setup line that starts the bridge with its key, and masks the key for the screen", () => {
    const desktop = JSON.parse(assistantSetupLine("claude-desktop", packaged, key) ?? "") as {
      mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }>;
    };
    expect(desktop.mcpServers.showsteward).toEqual({
      command: packaged.command,
      args: packaged.args,
      env: { ...packaged.env, SHOWSTEWARD_ASSISTANT_KEY: key },
    });

    const entry = desktop.mcpServers.showsteward;
    const line = (app: Parameters<typeof assistantSetupLine>[0]): string => assistantSetupLine(app, packaged, key) ?? "";
    expect(JSON.parse(line("other"))).toEqual(desktop);
    expect(JSON.parse(line("devin"))).toEqual(desktop);
    // Copilot (VS Code) wants the transport named; LM Studio and Zed take what goes inside a JSON object they already have.
    expect(JSON.parse(line("vscode"))).toEqual({ mcpServers: { showsteward: { type: "stdio", ...entry } } });
    expect(JSON.parse(`{${line("lm-studio")}}`)).toEqual({ showsteward: entry });
    expect(JSON.parse(`{${line("zed")}}`)).toEqual({ context_servers: { showsteward: entry } });
    expect(line("codex")).toBe(
      "codex mcp add showsteward --env ELECTRON_RUN_AS_NODE=1 --env SHOWSTEWARD_DATA_DIR=C:\\Users\\Sam\\AppData\\Roaming\\ShowSteward " +
        `--env SHOWSTEWARD_ASSISTANT_KEY=${key} -- ` +
        '"C:\\Program Files\\ShowSteward\\ShowSteward.exe" "C:\\Program Files\\ShowSteward\\resources\\app.asar\\node_modules\\@showsteward\\core\\dist\\mcp-bridge\\main.js"',
    );
    expect(line("gemini-cli")).toMatch(
      /^gemini mcp add --scope user -e ELECTRON_RUN_AS_NODE=1 -e SHOWSTEWARD_DATA_DIR=\S+ -e SHOWSTEWARD_ASSISTANT_KEY=ssk_\w+ showsteward "C:/,
    );
    // ChatGPT reaches only servers on the internet: no line, and the dialog says so.
    expect(assistantSetupLine("chatgpt", packaged, key)).toBeNull();
    expect(ASSISTANT_APP_GUIDES.chatgpt.how).toBe("none");
    for (const app of ASSISTANT_APP_CHOICES) expect(ASSISTANT_APP_GUIDES[app].lineLabel === null, app).toBe(app === "chatgpt");

    // Claude's options before the name; --env takes several values, so --scope sits between them and the name.
    const code = assistantSetupLine("claude-code", packaged, key) ?? "";
    expect(code).toBe(
      "claude mcp add --transport stdio --env ELECTRON_RUN_AS_NODE=1 --env SHOWSTEWARD_DATA_DIR=C:\\Users\\Sam\\AppData\\Roaming\\ShowSteward " +
        `--env SHOWSTEWARD_ASSISTANT_KEY=${key} --scope user showsteward -- ` +
        '"C:\\Program Files\\ShowSteward\\ShowSteward.exe" "C:\\Program Files\\ShowSteward\\resources\\app.asar\\node_modules\\@showsteward\\core\\dist\\mcp-bridge\\main.js"',
    );

    const masked = maskKey(code, key);
    expect(masked).not.toContain(key);
    expect(masked).toContain("SHOWSTEWARD_ASSISTANT_KEY=ssk_••••");
  });

  it("describes every tool's input as a JSON Schema object", () => {
    for (const tool of ASSISTANT_TOOLS) {
      const schema = assistantToolJsonSchema(tool.name);
      expect(schema.type, tool.name).toBe("object");
      expect(schema).not.toHaveProperty("$schema");
    }
    const create = assistantToolJsonSchema("create_animation_from_template") as unknown as { properties: { template: { enum: string[] } }; required: string[] };
    expect(create.required).toEqual(["template"]);
    expect(create.properties.template.enum).toContain("text-pop");
  });

  it("asks the streamer first for an ad, a raid, a ban, clearing chat and deleting, and marks the tools that reach Twitch", () => {
    const asks = ASSISTANT_TOOLS.filter((t) => t.askFirst).map((t) => t.name);
    expect(asks.sort()).toEqual(
      [
        "add_music_source",
        "ban_viewer",
        "clear_chat",
        "delete_animation_set",
        "delete_channel_reward",
        "delete_command_group",
        "delete_game_layout",
        "delete_layout_group",
        "delete_overlay_layout",
        "delete_rule",
        "remove_made_in_obs",
        "remove_overlay_from_obs",
        "run_ad",
        "save_hotkey",
        "start_raid",
      ].sort(),
    );
    // The stream controls ask only for what costs something: the panic button, an ad, a prediction, recording, the show.
    const control = ASSISTANT_TOOLS.find((t) => t.name === "run_action")!;
    const moderate = ASSISTANT_TOOLS.find((t) => t.name === "run_moderation_action")!;
    expect(moderate.askFirstFor?.({ action: "panic.press" }, [])).toBeTruthy();
    expect(moderate.askFirstFor?.({ action: "twitch.ad", value: 90 }, [])).toBeTruthy();
    expect(control.askFirstFor?.({ action: "predictions.start" }, [])).toBeTruthy();
    expect(control.askFirstFor?.({ action: "effects.play", target: "confetti" }, [])).toBeNull();
    // Each action it asks about is one an assistant can run.
    expect(ASSISTANT_ACTIONS.map((a) => a.id)).toEqual(expect.arrayContaining(Object.keys(ASSISTANT_ACTION_ASK_FIRST)));
    // Setting things up reaches what keeps the chat safe only with a yes, unless the assistant may Moderate.
    const setup = ASSISTANT_TOOLS.find((t) => t.name === "change_setup")!;
    const word = ASSISTANT_TOOLS.find((t) => t.name === "add_blocked_word")!;
    for (const part of ["panic", "chat-filters"]) {
      expect(setup.askFirstFor?.({ part }, ["setup"]), part).toBeTruthy();
      expect(setup.askFirstFor?.({ part }, ["setup", "moderate"]), part).toBeNull();
    }
    expect(setup.askFirstFor?.({ part: "music" }, ["setup"])).toBeNull();
    expect([word.askFirstFor?.({}, ["setup"]), word.askFirstFor?.({}, ["setup", "moderate"])]).toEqual([expect.any(String), null]);
    // Everything that may remove something asks first; a timeout (it ends by itself) does not.
    for (const tool of ASSISTANT_TOOLS.filter((t) => t.destructive)) expect(tool.askFirst, tool.name).toBeTruthy();
    expect(ASSISTANT_TOOLS.find((t) => t.name === "timeout_viewer")?.askFirst).toBeUndefined();
    for (const tool of ASSISTANT_TOOLS.filter((t) => t.group === "moderate")) expect(tool.openWorld, tool.name).toBe(true);
  });
});
