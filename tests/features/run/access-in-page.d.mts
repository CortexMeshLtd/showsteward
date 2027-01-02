export interface Wrong {
  /** "name", "id", "ref", "headings", "contrast", "edge", "keyboard", "nested", "hidden-focus", "image", "small", "side"; from Tab "focus", "trap" and "reach". */
  rule: string;
  /** The element, as "button.btn.icon#id 'its words'". */
  what: string;
  why: string;
}
export function wrongOnThePage(viewers: string): Wrong[];
export function startsTabbing(within: string | null): void;
export function tabbed(): boolean;
export function stopsTabbing(): Wrong[];
export function stillMoving(): string[];
