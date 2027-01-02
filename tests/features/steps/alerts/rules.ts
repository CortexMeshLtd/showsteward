/** Steps of a rule that only the stories about alerts' rules have. */
import { actionStep, aStep } from "../../run/rules-world.js";

/** What did it came with something that isn't here any more. */
aStep(/^(?:Steps: )?one that comes from something gone$/, () => actionStep("addon.missing", {}));
