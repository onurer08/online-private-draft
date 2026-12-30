import {
  APP_VERSION,
  GITHUB_RELEASES_API,
  GITHUB_REPO_OWNER,
  NETWORK_TIMEOUTS,
} from '../../shared/constants';
import type { UpdateCheckResult } from '../../shared/types';

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

/**
 * Checks GitHub Releases API for a newer version.
 * Silently skips on placeholder repo, offline network, timeout (5s), 403/404, or rate limits.
 */
export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  if (GITHUB_REPO_OWNER.includes('PLACEHOLDER')) {
    return { hasUpdate: false, currentVersion: APP_VERSION };
  }

  try {
    const res = await fetch(GITHUB_RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(NETWORK_TIMEOUTS.updaterFetchMs),
    });
    if (!res.ok) {
      return { hasUpdate: false, currentVersion: APP_VERSION };
    }
    const json = (await res.json()) as { tag_name?: string; html_url?: string };
    const latest = json.tag_name?.replace(/^v/i, '').trim();
    if (!latest || !json.html_url || !json.html_url.startsWith('https://')) {
      return { hasUpdate: false, currentVersion: APP_VERSION };
    }
    if (compareSemver(latest, APP_VERSION) > 0) {
      return {
        hasUpdate: true,
        currentVersion: APP_VERSION,
        latestVersion: latest,
        releaseUrl: json.html_url,
      };
    }
  } catch {
    // Silent skip — never block boot or pop an error modal on network/rate-limit
  }

  return { hasUpdate: false, currentVersion: APP_VERSION };
}
