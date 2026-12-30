import { describe, expect, it } from 'vitest';
import {
  isValidRoomCode,
  matchesSearch,
  normalizeRoomCode,
  normalizeSearchText,
} from '../src/shared/searchNormalize';

describe('searchNormalize & room codes', () => {
  it('handles Turkish and European diacritics cleanly', () => {
    expect(normalizeSearchText('Mbappé')).toBe('mbappe');
    expect(normalizeSearchText('Özil')).toBe('ozil');
    expect(normalizeSearchText('Güler')).toBe('guler');
    expect(normalizeSearchText('İSTANBUL')).toBe('istanbul');
    expect(normalizeSearchText('Fenerbahçe')).toBe('fenerbahce');
    expect(matchesSearch('Kylian Mbappé', 'mbappe')).toBe(true);
    expect(matchesSearch('Arda Güler', 'guler')).toBe(true);
    expect(matchesSearch('Lech Poznań', 'poznan')).toBe(true);
  });

  it('normalizes pasted room codes to OPD-XXXX and validates alphabet', () => {
    expect(normalizeRoomCode('k7m2')).toBe('OPD-K7M2');
    expect(normalizeRoomCode('  opd k7m2  ')).toBe('OPD-K7M2');
    expect(isValidRoomCode('OPD-K7M2')).toBe(true);
    expect(isValidRoomCode('OPD-01OI')).toBe(false);
  });
});
