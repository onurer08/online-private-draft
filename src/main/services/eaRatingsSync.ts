import { NETWORK_TIMEOUTS } from '../../shared/constants';
import { FC27_ASSETS } from '../../shared/fc27Schema';
import { logger } from './logger';
import type { RatingsCacheFile, UserDataStorage } from './storage';

interface EaRatingItem {
  id?: number;
  firstName?: string | null;
  lastName?: string | null;
  commonName?: string | null;
  team?: { id?: number; imageUrl?: string | null } | null;
  nationality?: { id?: number; imageUrl?: string | null } | null;
}

interface EaRatingsResponse {
  items?: EaRatingItem[];
  totalItems?: number;
}

const PAGE_LIMIT = 100;
const MAX_PAGES = 165; // ~16,228 men's players (gender=0)
const BATCH_SIZE = 8;
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function fetchRatingsPage(offset: number): Promise<EaRatingsResponse | null> {
  const url = `${FC27_ASSETS.ratingsApiBaseUrl}?locale=en&limit=${PAGE_LIMIT}&offset=${offset}&gender=0&sort=overallRating`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(NETWORK_TIMEOUTS.ratingsFetchMs),
      });
      if (!res.ok) {
        logger.warn(`EA ratings API returned HTTP ${res.status} at offset ${offset} (attempt ${attempt})`);
        if (attempt === 2) return null;
        await new Promise((r) => setTimeout(r, 350 * attempt));
        continue;
      }
      return (await res.json()) as EaRatingsResponse;
    } catch (err) {
      if (attempt === 2) {
        logger.warn(`EA ratings API fetch error at offset ${offset}`, err);
        return null;
      }
      await new Promise((r) => setTimeout(r, 350 * attempt));
    }
  }
  return null;
}

export async function syncEaRatingsCache(
  storage: UserDataStorage,
  onProgress?: (percent: number) => void,
  forceRefresh = false,
): Promise<RatingsCacheFile> {
  const existing = await storage.loadRatingsCache();
  if (!forceRefresh && existing) {
    const ageMs = Date.now() - Date.parse(existing.fetchedAt);
    if (Number.isFinite(ageMs) && ageMs < CACHE_TTL_MS && Object.keys(existing.players).length > 10000) {
      return existing;
    }
  }

  const players: Record<string, { name: string; shortName: string }> = { ...(existing?.players ?? {}) };
  const crests: Record<string, string> = { ...(existing?.crests ?? {}) };
  const flags: Record<string, string> = { ...(existing?.flags ?? {}) };

  try {
    let totalItems = MAX_PAGES * PAGE_LIMIT;
    let firstBatch = true;

    for (let startPage = 0; startPage < MAX_PAGES; startPage += BATCH_SIZE) {
      const pagesToFetch: number[] = [];
      for (let i = 0; i < BATCH_SIZE; i++) {
        const p = startPage + i;
        if (p < MAX_PAGES && p * PAGE_LIMIT < totalItems) {
          pagesToFetch.push(p);
        }
      }
      if (pagesToFetch.length === 0) break;

      const results = await Promise.all(pagesToFetch.map((p) => fetchRatingsPage(p * PAGE_LIMIT)));
      let stopEarly = false;

      for (const data of results) {
        if (!data) continue;
        if (firstBatch && typeof data.totalItems === 'number' && data.totalItems > 0) {
          totalItems = Math.min(MAX_PAGES * PAGE_LIMIT, data.totalItems);
          firstBatch = false;
        }
        const items = data.items ?? [];
        if (items.length === 0) {
          stopEarly = true;
          continue;
        }

        for (const item of items) {
          if (typeof item.id !== 'number') continue;
          const first = (item.firstName ?? '').trim();
          const last = (item.lastName ?? '').trim();
          const common = (item.commonName ?? '').trim();
          const fullName = common || [first, last].filter(Boolean).join(' ') || `Player ${item.id}`;
          const shortName = common || last || first || `P${item.id}`;
          players[String(item.id)] = { name: fullName, shortName };

          if (item.team && typeof item.team.id === 'number' && typeof item.team.imageUrl === 'string') {
            crests[String(item.team.id)] = item.team.imageUrl;
          }
          if (
            item.nationality &&
            typeof item.nationality.id === 'number' &&
            typeof item.nationality.imageUrl === 'string'
          ) {
            flags[String(item.nationality.id)] = item.nationality.imageUrl;
          }
        }

        if (items.length < PAGE_LIMIT) stopEarly = true;
      }

      const estimatedPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));
      const donePages = Math.min(estimatedPages, startPage + pagesToFetch.length);
      onProgress?.(Math.min(99, Math.round((donePages / estimatedPages) * 100)));
      if (stopEarly) break;
    }

    const updated: RatingsCacheFile = {
      schemaVersion: 1,
      fetchedAt: new Date().toISOString(),
      players,
      crests,
      flags,
    };
    await storage.saveRatingsCache(updated);
    onProgress?.(100);
    logger.info(
      `EA ratings cache synced (gender=0): ${Object.keys(players).length} players, ${Object.keys(crests).length} crests, ${Object.keys(flags).length} flags`,
    );
    return updated;
  } catch (err) {
    logger.warn('EA ratings API sync skipped (offline or timeout); using cached fallback', err);
    return (
      existing ?? {
        schemaVersion: 1,
        fetchedAt: new Date(0).toISOString(),
        players: {},
        crests: {},
        flags: {},
      }
    );
  }
}
