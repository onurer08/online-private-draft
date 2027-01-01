import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { protocol, session } from 'electron';
import { MAX_ASSET_LRU_ENTRIES, NETWORK_TIMEOUTS } from '../../shared/constants';
import { FC27_ASSETS } from '../../shared/fc27Schema';
import { logger } from './logger';

const ALLOWED_HOSTS = new Set<string>(FC27_ASSETS.allowedHosts);
const CACHE_CONTROL_HEADER = 'public, max-age=604800, immutable';

interface AssetEntry {
  readonly data: Buffer;
  readonly contentType: string;
}

/** Small in-memory LRU cache (keeps decoded asset RAM bounded at ~120 small WebPs max) */
class BoundedLru {
  private readonly max: number;
  private readonly map = new Map<string, AssetEntry>();

  constructor(max: number) {
    this.max = max;
  }

  public get(key: string): AssetEntry | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }

  public set(key: string, value: AssetEntry): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
  }

  public clear(): void {
    this.map.clear();
  }
}

export class AssetCacheService {
  private readonly cacheDir: string;
  private readonly lru = new BoundedLru(MAX_ASSET_LRU_ENTRIES);
  private readonly inFlight = new Map<string, Promise<AssetEntry | null>>();
  private cacheDirReady = false;

  constructor(cacheDir: string) {
    this.cacheDir = cacheDir;
  }

  public configureRefererStrip(): void {
    session.defaultSession.webRequest.onBeforeSendHeaders(
      {
        urls: [
          'https://ratings-images-prod.pulse.ea.com/*',
          'https://drop-assets.ea.com/*',
          'https://drop-api.ea.com/*',
          'https://cdn.easysbc.io/*',
          'https://cdn.futwiz.com/*',
        ],
      },
      (details, callback) => {
        const headers = { ...details.requestHeaders };
        delete headers.Referer;
        delete headers.referer;
        callback({ requestHeaders: headers });
      },
    );
  }

  private async ensureCacheDir(): Promise<void> {
    if (this.cacheDirReady) return;
    await fs.mkdir(this.cacheDir, { recursive: true });
    this.cacheDirReady = true;
  }

  private async loadOrFetch(key: string, targetUrl: string): Promise<AssetEntry | null> {
    const diskDataPath = path.join(this.cacheDir, `${key}.bin`);
    const diskMetaPath = path.join(this.cacheDir, `${key}.meta`);

    try {
      const [diskBytes, diskType] = await Promise.all([
        fs.readFile(diskDataPath),
        fs.readFile(diskMetaPath, 'utf8'),
      ]);
      const entry: AssetEntry = { data: diskBytes, contentType: diskType.trim() || 'image/webp' };
      this.lru.set(key, entry);
      return entry;
    } catch {
      // cache miss; fetch from allowed EA CDN
    }

    const res = await fetch(targetUrl, {
      signal: AbortSignal.timeout(NETWORK_TIMEOUTS.assetFetchMs),
      headers: { Accept: 'image/webp,image/png,image/*;q=0.8' },
    });
    if (!res.ok) return null;

    const contentType = res.headers.get('content-type') ?? 'image/webp';
    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0) return null;
    const data = Buffer.from(arrayBuf);
    const entry: AssetEntry = { data, contentType };
    this.lru.set(key, entry);

    // Atomic background disk write so renderer gets image bytes immediately without waiting for disk flush
    void this.persistToDisk(diskDataPath, diskMetaPath, data, contentType);
    return entry;
  }

  private async persistToDisk(
    dataPath: string,
    metaPath: string,
    data: Buffer,
    contentType: string,
  ): Promise<void> {
    try {
      await this.ensureCacheDir();
      const suffix = `.${process.pid}.${Date.now()}.tmp`;
      await Promise.all([
        fs.writeFile(`${dataPath}${suffix}`, data).then(() => fs.rename(`${dataPath}${suffix}`, dataPath)),
        fs
          .writeFile(`${metaPath}${suffix}`, contentType, 'utf8')
          .then(() => fs.rename(`${metaPath}${suffix}`, metaPath)),
      ]);
    } catch {
      // non-fatal disk cache write failure
    }
  }

  public registerProtocol(): void {
    protocol.handle('opd-asset', async (request) => {
      try {
        const parsed = new URL(request.url);
        const target = parsed.searchParams.get('url');
        if (!target) {
          return new Response('Missing url parameter', { status: 400 });
        }
        const targetUrl = new URL(target);
        if (targetUrl.protocol !== 'https:' || !ALLOWED_HOSTS.has(targetUrl.hostname)) {
          return new Response('Disallowed asset host', { status: 403 });
        }

        const key = createHash('sha1').update(targetUrl.toString()).digest('hex');
        const memHit = this.lru.get(key);
        if (memHit) {
          return new Response(new Uint8Array(memHit.data), {
            status: 200,
            headers: {
              'content-type': memHit.contentType,
              'cache-control': CACHE_CONTROL_HEADER,
            },
          });
        }

        // Deduplicate concurrent fetches for the same portrait / crest
        let pending = this.inFlight.get(key);
        if (!pending) {
          pending = this.loadOrFetch(key, targetUrl.toString()).finally(() => {
            this.inFlight.delete(key);
          });
          this.inFlight.set(key, pending);
        }

        const entry = await pending;
        if (!entry) {
          return new Response('Not Found', { status: 404 });
        }

        return new Response(new Uint8Array(entry.data), {
          status: 200,
          headers: {
            'content-type': entry.contentType,
            'cache-control': CACHE_CONTROL_HEADER,
          },
        });
      } catch (err) {
        logger.warn('opd-asset fetch error', err);
        return new Response('Asset unavailable', { status: 502 });
      }
    });
  }

  public async clearImageCache(): Promise<{ freedBytes: number; removedFiles: number }> {
    this.lru.clear();
    this.cacheDirReady = false;
    let freedBytes = 0;
    let removedFiles = 0;
    try {
      const entries = await fs.readdir(this.cacheDir);
      for (const name of entries) {
        const full = path.join(this.cacheDir, name);
        try {
          const st = await fs.stat(full);
          await fs.rm(full, { force: true });
          freedBytes += st.size;
          removedFiles++;
        } catch {
          // skip locked/missing file
        }
      }
    } catch {
      // cache dir may not exist yet
    }
    return { freedBytes, removedFiles };
  }
}
