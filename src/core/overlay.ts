/**
 * Rules for the in-game quick-log overlay: which key combinations may open it,
 * and when it may be shown at all. Pure — the Overwolf plumbing lives in
 * `src/main/overlay/`.
 */

/** A global hotkey: a W3C `KeyboardEvent.code` (layout-independent) plus modifiers. */
export interface Hotkey {
  code: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  meta?: boolean;
}

export const DEFAULT_OVERLAY_HOTKEY: Hotkey = { code: 'KeyL', ctrl: true, shift: true };

/**
 * Keys that may be the main key. Overwolf's `hotkeys.register` throws on a code
 * it does not know, so only codes it documents are allowed. Escape (closes the
 * overlay) and the typing keys (Tab, Enter, Space, Backspace) are left out.
 */
const MAIN_KEY = /^(Key[A-Z]|Digit\d|F([1-9]|1\d|2[0-4])|Numpad\d|Arrow(Up|Down|Left|Right)|Backquote|Minus|Equal|Bracket(Left|Right)|Semicolon|Quote|Comma|Period|Slash|Backslash|Home|End|PageUp|PageDown|Insert|Delete)$/;

/**
 * A hotkey is blocked from reaching the game while it is registered, so a bare
 * key would be swallowed mid-match: at least one modifier is required.
 */
export function isValidHotkey(h: Hotkey): boolean {
  return MAIN_KEY.test(h.code) && Boolean(h.ctrl || h.alt || h.shift || h.meta);
}

/** The hotkey a keydown describes, or undefined for a modifier-only or unusable press. */
export function hotkeyFromEvent(e: { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): Hotkey | undefined {
  const hotkey: Hotkey = {
    code: e.code,
    ...(e.ctrlKey ? { ctrl: true } : {}),
    ...(e.altKey ? { alt: true } : {}),
    ...(e.shiftKey ? { shift: true } : {}),
    ...(e.metaKey ? { meta: true } : {}),
  };
  return isValidHotkey(hotkey) ? hotkey : undefined;
}

/** "Ctrl+Shift+L" — how a hotkey reads in Settings. */
export function hotkeyLabel(h: Hotkey): string {
  return [
    h.ctrl && 'Ctrl', h.alt && 'Alt', h.shift && 'Shift', h.meta && 'Win',
    h.code.replace(/^(Key|Digit)/, ''),
  ].filter(Boolean).join('+');
}

/**
 * Whether the overlay may open right now. The overlay is a between-matches
 * tool: Overwolf only allows overlays after a match, between matches and on
 * loading screens, and Vantage never shows anything live. So it must be switched
 * on, and Vantage must be able to SEE that no match is running — when GEP isn't
 * attached it can't, and the answer is no.
 */
export function overlayMayShow(s: { enabled: boolean; gepAttached: boolean; matchLive: boolean }): boolean {
  return s.enabled && s.gepAttached && !s.matchLive;
}
