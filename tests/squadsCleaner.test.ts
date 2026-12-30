import { describe, expect, it } from 'vitest';
import { isCleanableOpdFile } from '../src/shared/cleanMatcher';
import type { OpdFileRecord } from '../src/shared/types';

describe('cleanMatcher', () => {
  const registry: OpdFileRecord[] = [
    {
      fileName: 'Squads20261230190000123',
      displayName: 'OPD_03',
      directory: 'C:/settings',
      byteLength: 10844447,
      sha256: 'a'.repeat(64),
      createdAt: '2026-12-30T19:00:00.000Z',
      sessionId: 's1',
    },
  ];

  it('matches Squads_OPD_XX and registered timestamp files, NEVER user originals', () => {
    expect(isCleanableOpdFile('Squads_OPD_01', registry)).toBe(true);
    expect(isCleanableOpdFile('Squads_OPD_99', registry)).toBe(true);
    expect(isCleanableOpdFile('Squads20261230190000123', registry)).toBe(true);

    // Must NEVER match original user saves or other FC 27 files
    expect(isCleanableOpdFile('Squads20261230174447482', registry)).toBe(false);
    expect(isCleanableOpdFile('Squads20261010103923955', registry)).toBe(false);
    expect(isCleanableOpdFile('SquadOnline20261218203727863', registry)).toBe(false);
    expect(isCleanableOpdFile('Settings20261230174729250', registry)).toBe(false);
    expect(isCleanableOpdFile('Squads_OPD_1', registry)).toBe(false);
    expect(isCleanableOpdFile('Squads_OPD_001', registry)).toBe(false);
    expect(isCleanableOpdFile('Squads_OPD_01.tmp', registry)).toBe(false);
  });
});
