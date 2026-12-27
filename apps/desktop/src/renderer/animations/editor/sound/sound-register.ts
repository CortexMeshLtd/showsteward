/**
 * Plugs Sound configuration (mock-up S-A09) into the editor (editor-registry.ts): the "sound"
 * screen, which brings the Simple view's Sound "More" and the inspector's "Sound settings" to life.
 * The timeline draws a sound's waveform itself (sound-timeline.tsx).
 */
import { registerEditorScreen } from "../editor-registry.js";
import { SoundScreen } from "./sound-view.js";

registerEditorScreen({ id: "sound", crumb: "Sound", Component: SoundScreen });
