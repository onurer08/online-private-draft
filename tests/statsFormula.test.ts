import { describe, expect, it } from 'vitest';
import { computeFaceStats } from '../src/shared/statsFormula';

describe('statsFormula', () => {
  it('uses verified FC 27 precomputed face stats when present', () => {
    const res = computeFaceStats({
      preferredposition1: 25,
      pacdiv: 96,
      shohan: 91,
      paskic: 80,
      driref: 92,
      defspe: 29,
      phypos: 76,
    });
    expect(res).toEqual({ pac: 96, sho: 91, pas: 80, dri: 92, def: 29, phy: 76, isGk: false });
  });

  it('falls back cleanly without NaN when fields are missing and clamps to [1, 99]', () => {
    const outfield = computeFaceStats({ preferredposition1: 14, acceleration: 120, sprintspeed: 120 });
    expect(outfield.isGk).toBe(false);
    for (const key of ['pac', 'sho', 'pas', 'dri', 'def', 'phy'] as const) {
      expect(Number.isNaN(outfield[key])).toBe(false);
      expect(outfield[key]).toBeGreaterThanOrEqual(1);
      expect(outfield[key]).toBeLessThanOrEqual(99);
    }
    expect(outfield.pac).toBe(99);

    const gk = computeFaceStats({ preferredposition1: 0, gkdiving: 0, gkhandling: 90, gkkicking: 75, gkreflexes: 92, sprintspeed: 50, acceleration: 40, gkpositioning: 88 });
    expect(gk.isGk).toBe(true);
    expect(gk.pac).toBe(1);
    expect(gk.sho).toBe(90);
    expect(gk.dri).toBe(92);
    expect(gk.phy).toBe(88);
  });
});
