import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { protocol, session } from 'electron';
import { MAX_ASSET_LRU_ENTRIES, NETWORK_TIMEOUTS } from '../../shared/constants';
import { FC27_ASSETS } from '../../shared/fc27Schema';
import { logger } from './logger';

const ALLOWED_HOSTS = new Set<string>(FC27_ASSETS.allowedHosts);

/** Small in-memory LRU cache (keeps decoded asset RAM bounded at ~60 images max) */
class BoundedLru {
  private readonly max: number;
  private readonly map = new Map<string, { data: Uint8Array; contentType: string }>();

  constructor(max: number) {
    this.max = max;
  }

  public get(key: string): { data: Uint8Array; contentType: string } | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }

  public set(key: string, value: { data: Uint8Array; contentType: string }): void {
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
          return new Response(Buffer.from(memHit.data), {
            status: 200,
            headers: {
              'content-type': memHit.contentType,
              'cache-control': 'public, max-age=604800',
            },
          });
        }

        const diskDataPath = path.join(this.cacheDir, `${key}.bin`);
        const diskMetaPath = path.join(this.cacheDir, `${key}.meta`);
        try {
          const [diskBytes, diskType] = await Promise.all([
            fs.readFile(diskDataPath),
            fs.readFile(diskMetaPath, 'utf8'),
          ]);
          const entry = { data: diskBytes, contentType: diskType.trim() || 'image/webp' };
          this.lru.set(key, entry);
          return new Response(Buffer.from(entry.data), {
            status: 200,
            headers: {
              'content-type': entry.contentType,
              'cache-control': 'public, max-age=604800',
            },
          });
        } catch {
          // cache miss; fetch from allowed EA CDN
        }

        const res = await fetch(targetUrl.toString(), {
          signal: AbortSignal.timeout(NETWORK_TIMEOUTS.assetFetchMs),
          headers: { Accept: 'image/webp,image/png,image/*;q=0.8' },
        });
        if (!res.ok) {
          return new Response('Not Found', { status: res.status });
        }
        const contentType = res.headers.get('content-type') ?? 'image/webp';
        const arrayBuf = await res.arrayBuffer();
        const bytes = new Uint8Array(arrayBuf);
        if (bytes.byteLength === 0) {
          return new Response('Empty image', { status: 404 });
        }

        await fs.mkdir(this.cacheDir, { recursive: true });
        await Promise.all([
          fs.writeFile(diskDataPath, bytes),
          fs.writeFile(diskMetaPath, contentType, 'utf8'),
        ]);
        this.lru.set(key, { data: bytes, contentType });

        return new Response(Buffer.from(bytes), {
          status: 200,
          headers: {
            'content-type': contentType,
            'cache-control': 'public, max-age=604800',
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
