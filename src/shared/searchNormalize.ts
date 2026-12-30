/**
 * Turkish & Unicode diacritic-insensitive text normalizer for club/league/player search.
 * Examples:
 *   "Mbappé"     -> "mbappe"
 *   "Özil"       -> "ozil"
 *   "Güler"      -> "guler"
 *   "İstanbul"   -> "istanbul"
 *   "Łódź"       -> "lodz"
 *   "Fenerbahçe" -> "fenerbahce"
 */
export function normalizeSearchText(input: string): string {
  return input
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .replace(/Ł/g, 'l')
    .replace(/ł/g, 'l')
    .replace(/Đ/g, 'd')
    .replace(/đ/g, 'd')
    .replace(/Ø/g, 'o')
    .replace(/ø/g, 'o')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function matchesSearch(haystack: string, query: string): boolean {
  const q = normalizeSearchText(query);
  if (!q) return true;
  return normalizeSearchText(haystack).includes(q);
}

/**
 * Normalize pasted/typed room codes into `OPD-XXXX`.
 * Strips spaces/symbols and prefixes `OPD-` if only the 4-char suffix was pasted.
 */
export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = cleaned.startsWith('OPD') && cleaned.length >= 7 ? cleaned.slice(3, 7) : cleaned.slice(0, 4);
  if (body.length === 0) return '';
  return `OPD-${body}`;
}

export function isValidRoomCode(code: string): boolean {
  return /^OPD-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/.test(code);
}
