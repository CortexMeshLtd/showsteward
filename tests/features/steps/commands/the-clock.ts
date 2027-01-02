/** The clock of my computer, when it isn't as it was. */
import { vi } from "vitest";
import { When } from "../../run/steps.js";

// The time of day alone: how long it is since something was, the computer still knows.
When("my computer's clock goes back an hour", () => void vi.setSystemTime(Date.now() - 60 * 60_000));
