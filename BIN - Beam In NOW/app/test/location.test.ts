import { describe, expect, it } from 'vitest';
import { betterFix, describeProblem, isPreciseEnough, type Fix } from '../src/core/location';

const fix = (accuracy: number, at = 0): Fix => ({ lat: 38.7, lon: -9.1, accuracy, source: 'browser', at });

describe('location precision', () => {
  it('accepts GPS-grade fixes and rejects IP-grade guesses', () => {
    expect(isPreciseEnough(fix(12))).toBe(true);
    expect(isPreciseEnough(fix(450))).toBe(true);
    expect(isPreciseEnough(fix(3000))).toBe(false);
    expect(isPreciseEnough(fix(0))).toBe(false);
    expect(isPreciseEnough(fix(Number.NaN))).toBe(false);
  });

  it('keeps the more accurate fix, but lets a much newer one replace a stale one', () => {
    expect(betterFix(fix(50), fix(10)).accuracy).toBe(10);
    expect(betterFix(fix(10, 0), fix(50, 1000)).accuracy).toBe(10);
    expect(betterFix(fix(10, 0), fix(15, 120_000)).accuracy).toBe(15);
  });

  it('explains an imprecise fix with its accuracy', () => {
    expect(describeProblem('imprecise', fix(2400))).toContain('2400');
  });
});
