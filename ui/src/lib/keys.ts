// Browser key codes -> Windows virtual-key codes for the listening shortcut.
// The rule (Esc is the stop key; typing keys need a double tap) mirrors
// valid_hotkey in src/trigger/hotkey.py and src-tauri/src/engine.rs.

const NAMED: Record<string, [number, string]> = {
  ControlLeft: [0xa2, "Left Ctrl"], ControlRight: [0xa3, "Right Ctrl"],
  ShiftLeft: [0xa0, "Left Shift"], ShiftRight: [0xa1, "Right Shift"],
  AltLeft: [0xa4, "Left Alt"], AltRight: [0xa5, "Right Alt"],
  CapsLock: [0x14, "Caps Lock"], Pause: [0x13, "Pause"], ScrollLock: [0x91, "Scroll Lock"],
  Insert: [0x2d, "Insert"], Home: [0x24, "Home"], End: [0x23, "End"],
  PageUp: [0x21, "Page Up"], PageDown: [0x22, "Page Down"], ContextMenu: [0x5d, "Menu key"],
  Space: [0x20, "Space"], Enter: [0x0d, "Enter"], Tab: [0x09, "Tab"], Backspace: [0x08, "Backspace"],
  Delete: [0x2e, "Delete"], Backquote: [0xc0, "`"], Minus: [0xbd, "-"], Equal: [0xbb, "="],
  BracketLeft: [0xdb, "["], BracketRight: [0xdd, "]"], Backslash: [0xdc, "\\"], Semicolon: [0xba, ";"],
  Quote: [0xde, "'"], Comma: [0xbc, ","], Period: [0xbe, "."], Slash: [0xbf, "/"],
  ArrowLeft: [0x25, "Left arrow"], ArrowUp: [0x26, "Up arrow"], ArrowRight: [0x27, "Right arrow"], ArrowDown: [0x28, "Down arrow"],
};

export interface PickedKey {
  vk: number;
  label: string;
}

/** null for keys that can't be the shortcut (Esc, the Windows key, unknown keys). */
export function keyFromEvent(e: KeyboardEvent): PickedKey | null {
  const code = e.code;
  if (code === "Escape" || code === "MetaLeft" || code === "MetaRight") return null;
  if (NAMED[code]) return { vk: NAMED[code][0], label: NAMED[code][1] };
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return { vk: m[1].charCodeAt(0), label: m[1] };
  m = /^Digit(\d)$/.exec(code);
  if (m) return { vk: 0x30 + Number(m[1]), label: m[1] };
  m = /^F(\d{1,2})$/.exec(code);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 24) return { vk: 0x6f + Number(m[1]), label: `F${m[1]}` };
  m = /^Numpad(\d)$/.exec(code);
  if (m) return { vk: 0x60 + Number(m[1]), label: `Numpad ${m[1]}` };
  return null;
}

export function isTypingKey(vk: number): boolean {
  return (
    (vk >= 0x30 && vk <= 0x39) || (vk >= 0x41 && vk <= 0x5a) || (vk >= 0x60 && vk <= 0x6f) ||
    [0x08, 0x09, 0x0d, 0x20, 0x2e].includes(vk) || (vk >= 0xba && vk <= 0xc0) || (vk >= 0xdb && vk <= 0xdf)
  );
}

export function validShortcut(vk: number, taps: number): boolean {
  if (vk <= 0 || vk >= 0xff || vk === 0x1b || (taps !== 1 && taps !== 2)) return false;
  return !(taps === 1 && isTypingKey(vk));
}

export function shortcutPhrase(label: string, taps: number): string {
  return `${taps === 2 ? "Double-tap" : "Tap"} ${label}`;
}
