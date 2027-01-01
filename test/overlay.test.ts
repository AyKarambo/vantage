import { describe, it, expect } from 'vitest';
import {
  DEFAULT_OVERLAY_HOTKEY, hotkeyFromEvent, hotkeyLabel, isValidHotkey, overlayMayShow,
} from '../src/core/overlay';

const press = (code: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) =>
  ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

describe('overlay hotkeys', () => {
  it('ships a valid default', () => {
    expect(isValidHotkey(DEFAULT_OVERLAY_HOTKEY)).toBe(true);
  });

  it('requires a modifier, so a bare key is never swallowed from the game', () => {
    expect(isValidHotkey({ code: 'KeyL' })).toBe(false);
    expect(isValidHotkey({ code: 'F5' })).toBe(false);
    expect(isValidHotkey({ code: 'F5', alt: true })).toBe(true);
  });

  it('rejects keys Overwolf cannot register or that the overlay itself needs', () => {
    for (const code of ['Escape', 'Enter', 'Space', 'Tab', 'Backspace', 'ControlLeft', 'ShiftRight', 'Bogus', '']) {
      expect(isValidHotkey({ code, ctrl: true })).toBe(false);
    }
  });

  it('accepts letters, digits, F-keys, numpad, arrows and punctuation', () => {
    for (const code of ['KeyZ', 'Digit7', 'F12', 'F24', 'Numpad3', 'ArrowUp', 'Backquote', 'PageDown']) {
      expect(isValidHotkey({ code, ctrl: true })).toBe(true);
    }
    expect(isValidHotkey({ code: 'F25', ctrl: true })).toBe(false);
  });

  it('builds a hotkey from a keydown, keeping only the held modifiers', () => {
    expect(hotkeyFromEvent(press('KeyQ', { ctrlKey: true, altKey: true }))).toEqual({ code: 'KeyQ', ctrl: true, alt: true });
  });

  it('ignores a modifier-only press and a press with no modifier', () => {
    expect(hotkeyFromEvent(press('ControlLeft', { ctrlKey: true }))).toBeUndefined();
    expect(hotkeyFromEvent(press('KeyQ'))).toBeUndefined();
  });

  it('labels a hotkey the way Settings shows it', () => {
    expect(hotkeyLabel({ code: 'KeyL', ctrl: true, shift: true })).toBe('Ctrl+Shift+L');
    expect(hotkeyLabel({ code: 'Digit5', alt: true, meta: true })).toBe('Alt+Win+5');
    expect(hotkeyLabel({ code: 'F9', ctrl: true })).toBe('Ctrl+F9');
  });
});

describe('overlayMayShow', () => {
  it('opens between matches when switched on and GEP can see the game', () => {
    expect(overlayMayShow({ enabled: true, gepAttached: true, matchLive: false })).toBe(true);
  });

  it('never opens during a match', () => {
    expect(overlayMayShow({ enabled: true, gepAttached: true, matchLive: true })).toBe(false);
  });

  it('never opens when GEP is not attached — it cannot tell a match is running', () => {
    expect(overlayMayShow({ enabled: true, gepAttached: false, matchLive: false })).toBe(false);
  });

  it('never opens when switched off', () => {
    expect(overlayMayShow({ enabled: false, gepAttached: true, matchLive: false })).toBe(false);
  });
});
