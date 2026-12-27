/**
 * Colours for the lights steps (decision record 63). A step keeps a colour as "#ff5ca8"; Hue takes CIE xy and
 * Home Assistant takes RGB. Whites (LIGHT_WHITES) are sent as a colour temperature instead.
 */
import { LIGHT_WHITES } from "@showsteward/protocol";

export function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace(/^#/, ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** sRGB to CIE xy with the usual gamma and the wide-gamut D65 matrix, as lighting systems document it. Black gives the white point. */
export function hexToXy(hex: string): { x: number; y: number } {
  const lin = (c: number): number => {
    const v = c / 255;
    return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92;
  };
  const [r, g, b] = hexToRgb(hex).map(lin) as [number, number, number];
  const X = r * 0.664511 + g * 0.154324 + b * 0.162028;
  const Y = r * 0.283881 + g * 0.668433 + b * 0.047685;
  const Z = r * 0.000088 + g * 0.07231 + b * 0.986039;
  const sum = X + Y + Z;
  if (sum === 0) return { x: 0.3127, y: 0.329 };
  const round = (v: number): number => Math.round(v * 10_000) / 10_000;
  return { x: round(X / sum), y: round(Y / sum) };
}

/** The white a colour stands for (LIGHT_WHITES), in kelvin; null for a colour that isn't one of them. */
export function whiteKelvin(hex: string): number | null {
  return LIGHT_WHITES.find((w) => w.colour.toLowerCase() === hex.toLowerCase())?.kelvin ?? null;
}

/** Kelvin to mirek, kept inside what the light says it can do (Hue's `mirek_schema`). */
export function kelvinToMirek(kelvin: number, min = 153, max = 500): number {
  return Math.min(max, Math.max(min, Math.round(1_000_000 / kelvin)));
}
