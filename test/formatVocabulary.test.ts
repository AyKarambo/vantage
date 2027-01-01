import { describe, it, expect } from 'vitest';
import { dayTicks, games, net, points, ratio, shortDate, signed, winrateVerdict, RELATION_LABEL } from '../renderer/src/format';
import { clockText, formatPlayedTime, parsePlayedTime } from '../renderer/src/format';

/**
 * K7: one spelling per quantity. `signed` switches to the real minus sign
 * (U+2212) so it can't drift from Mental/the readiness wiki, which already
 * hand-wrote it; `games`/`net`/`points`/`ratio` are the vocabulary every view
 * should reach for instead of a template string.
 */
describe('format.ts — one vocabulary (K7)', () => {
  it('signed() uses U+2212 for negatives, "+" for positives, plain "0" for zero', () => {
    expect(signed(3)).toBe('+3');
    expect(signed(-3)).toBe('−3');
    expect(signed(0)).toBe('0');
  });

  it('games() pluralizes correctly', () => {
    expect(games(1)).toBe('1 game');
    expect(games(8)).toBe('8 games');
    expect(games(0)).toBe('0 games');
  });

  it('net() says a win/loss differential in plain words', () => {
    expect(net(3)).toBe('3 more wins');
    expect(net(-4)).toBe('4 more losses');
    expect(net(1)).toBe('1 more win');
    expect(net(-1)).toBe('1 more loss');
    expect(net(0)).toBe('even');
  });

  it('winrateVerdict() reads a winrate in words, with the same band as its colour', () => {
    expect(winrateVerdict(0.5)).toBe('About even');
    expect(winrateVerdict(0.54)).toBe('About even');
    expect(winrateVerdict(0.55)).toBe('Winning more than you lose');
    expect(winrateVerdict(0.45)).toBe('Losing more than you win');
  });

  it('points() signs and labels a winrate-point delta', () => {
    expect(points(18)).toBe('+18 points');
    expect(points(-1)).toBe('−1 point');
  });

  it('shortDate() names the year only when it is not this one', () => {
    const year = new Date().getFullYear();
    expect(shortDate(`${year}-03-05`)).not.toContain(String(year));
    expect(shortDate('2020-03-05')).toContain('2020');
    expect(shortDate(new Date(2020, 2, 5).getTime())).toBe(shortDate('2020-03-05'));
    expect(shortDate('Week 1')).toBe('Week 1');
  });

  it('dayTicks() names a year once, where it changes', () => {
    const labels = dayTicks(['2020-12-20', '2020-12-28', '2021-01-05', '2021-01-13']);
    expect(labels.map((l) => /20\d\d/.test(l))).toEqual([true, false, true, false]);
  });

  it('ratio() always shows one decimal with the multiplier sign', () => {
    expect(ratio(0.76)).toBe('0.8×');
    expect(ratio(1)).toBe('1.0×');
    expect(ratio(0.755)).toBe('0.8×');
  });

  it('RELATION_LABEL gives one wording for the with/against relation', () => {
    expect(RELATION_LABEL.with).toEqual({ long: 'With you', short: 'with' });
    expect(RELATION_LABEL.against).toEqual({ long: 'Against you', short: 'vs' });
  });
});

describe('parsePlayedTime / formatPlayedTime — the editor played-time field', () => {
  it('reads mm:ss and plain minutes', () => {
    expect(parsePlayedTime('20:06')).toBeCloseTo(20.1, 6);
    expect(parsePlayedTime(' 9:30 ')).toBe(9.5);
    expect(parsePlayedTime('20')).toBe(20);
    expect(parsePlayedTime('12,5')).toBe(12.5);
  });

  it('is undefined for blank input and null for anything that is not a time', () => {
    expect(parsePlayedTime('  ')).toBeUndefined();
    for (const bad of ['abc', '20:6', '20:60', '0', '0:00', '-5']) expect(parsePlayedTime(bad)).toBeNull();
  });

  it('formats minutes back as mm:ss, round-tripping a typed value', () => {
    expect(formatPlayedTime(20.1)).toBe('20:06');
    expect(formatPlayedTime(9.5)).toBe('9:30');
    expect(formatPlayedTime(parsePlayedTime('17:59')!)).toBe('17:59');
  });
});

describe('clockText — the live round clock', () => {
  it('formats a duration as mm:ss, flooring partial seconds and never negative', () => {
    expect(clockText(754_000)).toBe('12:34');
    expect(clockText(59_999)).toBe('0:59');
    expect(clockText(20 * 60_000 + 6_000)).toBe('20:06');
    expect(clockText(-5)).toBe('0:00');
  });
});
