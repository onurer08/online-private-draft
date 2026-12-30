import fs from 'node:fs/promises';
import path from 'node:path';
import {
  GITHUB_REPO_OWNER,
  GITHUB_SCHEMA_MANIFEST_URL,
  NETWORK_TIMEOUTS,
} from '../../shared/constants';
import type { SchemaUpdateResult } from '../../shared/types';
import { logger } from './logger';
import type { UserDataStorage } from './storage';

interface SchemaManifest {
  version: string;
  xmlUrl: string;
  fileName?: string;
}

/**
 * Layer 1 Runtime XML Schema Updater.
 * Downloads ONLY passive XML descriptor data into `userData/schemas/` — never executes code.
 */
export async function checkAndUpdateSchemas(storage: UserDataStorage): Promise<SchemaUpdateResult> {
  if (GITHUB_REPO_OWNER.includes('PLACEHOLDER')) {
    return { updated: false, message: 'No remote schema repository configured yet.' };
  }

  try {
    const manifestRes = await fetch(GITHUB_SCHEMA_MANIFEST_URL, {
      signal: AbortSignal.timeout(NETWORK_TIMEOUTS.updaterFetchMs),
    });
    if (!manifestRes.ok) {
      return { updated: false, message: `Schema manifest returned HTTP ${manifestRes.status}.` };
    }
    const manifest = (await manifestRes.json()) as SchemaManifest;
    if (!manifest.version || !manifest.xmlUrl || !manifest.xmlUrl.startsWith('https://')) {
      return { updated: false, errorCode: 'SCHEMA_ASSETS_MISSING', message: 'Invalid schema manifest.' };
    }

    const xmlRes = await fetch(manifest.xmlUrl, {
      signal: AbortSignal.timeout(NETWORK_TIMEOUTS.ratingsFetchMs),
    });
    if (!xmlRes.ok) {
      return { updated: false, message: `Schema XML download returned HTTP ${xmlRes.status}.` };
    }
    const xmlText = await xmlRes.text();
    // Basic structural XML sanity check before storing
    if (!xmlText.includes('<database') && !xmlText.includes('<table')) {
      return {
        updated: false,
        errorCode: 'SCHEMA_ASSETS_MISSING',
        message: 'Downloaded file is not a valid FC 27 XML descriptor.',
      };
    }

    const dir = storage.schemasDir();
    await fs.mkdir(dir, { recursive: true });
    const targetName = 'fifa_ng_db-meta.xml';
    const tmp = path.join(dir, `${targetName}.tmp`);
    await fs.writeFile(tmp, xmlText, 'utf8');
    await fs.rename(tmp, path.join(dir, targetName));
    await fs.writeFile(
      path.join(dir, 'manifest.json'),
      JSON.stringify({ version: manifest.version, updatedAt: new Date().toISOString() }, null, 2),
      'utf8',
    );
    logger.info(`Updated FC 27 XML schema override to v${manifest.version}`);
    return { updated: true, version: manifest.version };
  } catch (err) {
    logger.warn('Schema update check failed', err);
    return { updated: false, message: (err as Error)?.message ?? 'Schema update failed.' };
  }
}

export async function getSchemaOverridePath(storage: UserDataStorage): Promise<string | null> {
  const overridePath = path.join(storage.schemasDir(), 'fifa_ng_db-meta.xml');
  try {
    await fs.access(overridePath);
    return overridePath;
  } catch {
    return null;
  }
}
