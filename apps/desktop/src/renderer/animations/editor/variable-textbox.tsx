/**
 * S-A05's (and S-A10's) text box: the words of a text layer, with each {variable} shown as a blue
 * chip (`.vchip`) that is filled in when the animation plays. Type around the chips; a chip goes
 * as one piece with Backspace or Delete; "Add: {user}" puts one where the caret is.
 *
 * The box is a contenteditable element whose chips cannot be edited inside. What it holds is read
 * back as plain text ("{user} just followed") on every change; the DOM is rebuilt only when the text
 * changes from outside (undo, another panel), so the caret stays where it is while typing.
 */
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type ClipboardEvent, type KeyboardEvent } from "react";

const TOKEN = /\{[A-Za-z0-9_]{1,32}(?:\|[^{}|]*\|[^{}|]*)?\}/g;

/** The words in the box, as the document writes them. */
export function readTextbox(root: Node): string {
  let out = "";
  root.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) out += (node.nodeValue ?? "").replace(/\u00a0/g, " ");
    else if (node instanceof HTMLElement && node.dataset.token) out += node.dataset.token;
    else if (node instanceof HTMLElement && node.tagName === "BR") out += "";
    else out += readTextbox(node);
  });
  return out;
}

function chip(doc: Document, token: string): HTMLElement {
  const el = doc.createElement("span");
  el.className = "vchip";
  el.contentEditable = "false";
  el.dataset.token = token;
  el.textContent = token.replace(/\|.*\}$/, "}");
  return el;
}

function fill(root: HTMLElement, text: string): void {
  const doc = root.ownerDocument;
  const parts: Node[] = [];
  let at = 0;
  for (const match of text.matchAll(TOKEN)) {
    if (match.index > at) parts.push(doc.createTextNode(text.slice(at, match.index)));
    parts.push(chip(doc, match[0]));
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push(doc.createTextNode(text.slice(at)));
  root.replaceChildren(...parts);
}

export interface VariableTextboxHandle {
  /** Puts "{name}" at the caret (or the end) and reports the new text. */
  insert(name: string): void;
}

export interface VariableTextboxProps {
  value: string;
  onChange: (text: string) => void;
  /** Typing has stopped for now (blur): the next change is a new undo step. */
  onSettle?: () => void;
  id?: string;
  labelledBy?: string;
  disabled?: boolean;
  maxLength?: number;
}

export const VariableTextbox = forwardRef<VariableTextboxHandle, VariableTextboxProps>(function VariableTextbox(
  { value, onChange, onSettle, id, labelledBy, disabled, maxLength = 500 },
  ref,
) {
  const box = useRef<HTMLDivElement>(null);
  const caret = useRef<Range | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (el && readTextbox(el) !== value) fill(el, value);
  }, [value]);

  const report = (): void => {
    const el = box.current;
    if (!el) return;
    const text = readTextbox(el).slice(0, maxLength);
    if (text !== value) onChange(text);
  };

  const remember = (): void => {
    const selection = box.current?.ownerDocument.getSelection();
    if (selection && selection.rangeCount > 0 && box.current?.contains(selection.anchorNode)) caret.current = selection.getRangeAt(0).cloneRange();
  };

  useImperativeHandle(ref, () => ({
    insert(name: string) {
      const el = box.current;
      if (!el || disabled) return;
      const doc = el.ownerDocument;
      const range = caret.current && el.contains(caret.current.startContainer) ? caret.current : null;
      const node = chip(doc, `{${name}}`);
      if (range) {
        range.deleteContents();
        range.insertNode(node);
      } else el.append(node);
      const after = doc.createRange();
      after.setStartAfter(node);
      after.collapse(true);
      caret.current = after;
      report();
    },
  }));

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // One line of words: Enter does not start a new line.
    if (event.key === "Enter") event.preventDefault();
  };

  const onPaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain").replace(/[\r\n]+/g, " ");
    const selection = box.current?.ownerDocument.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const node = box.current!.ownerDocument.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    report();
  };

  return (
    <div
      ref={box}
      id={id}
      className="textbox ed-textbox"
      role="textbox"
      aria-labelledby={labelledBy}
      aria-disabled={disabled ? "true" : undefined}
      contentEditable={disabled ? false : "plaintext-only"}
      suppressContentEditableWarning
      tabIndex={0}
      spellCheck={false}
      onInput={report}
      onKeyDown={onKeyDown}
      onKeyUp={remember}
      onMouseUp={remember}
      onPaste={onPaste}
      onBlur={() => {
        remember();
        onSettle?.();
      }}
    />
  );
});
