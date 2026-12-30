import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, utilityProcess } from 'electron';
import { CATALOG_SCHEMA_VERSION } from '../../shared/constants';
import type {
  AppSettings,
  CatalogPayload,
  ExportRequest,
  ExportResult,
  OpdErrorCode,
} from '../../shared/types';
import { syncEaRatingsCache } from './eaRatingsSync';
import { logger } from './logger';
import { getSchemaOverridePath } from './schemaUpdater';
import { allocateNextOpdFileSlot, computeFileSha256, resolveSquadPaths } from './squadsPath';
import type { WorkerRequest, WorkerResponse } from './squadsWorker';
import type { UserDataStorage } from './storage';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveWorkerScriptPath(): string {
  return path.join(__dirname, 'squadsWorker.js');
}

function runInShortLivedWorker(payload: WorkerRequest): Promise<WorkerResponse> {
  return new Promise((resolve) => {
    const workerPath = resolveWorkerScriptPath();
    let settled = false;
    const finish = (resp: WorkerResponse): void => {
      if (settled) return;
      settled = true;
      resolve(resp);
    };

    try {
      const child = utilityProcess.fork(workerPath, [], {
        serviceName: 'OPD Squads Worker',
      });

      child.once('message', (msg: WorkerResponse) => {
        finish(msg);
      });

      child.once('exit', (code) => {
        if (!settled) {
          logger.error(`squadsWorker exited unexpectedly with code ${code}`);
          finish({
            ok: false,
            code: 'WORKER_CRASHED',
            message: `Squads worker exited unexpectedly (code ${code}).`,
          });
        }
      });

      child.postMessage(payload);
    } catch (err) {
      logger.error('Failed spawning squadsWorker', err);
      finish({
        ok: false,
        code: 'WORKER_CRASHED',
        message: (err as Error)?.message ?? 'Failed to start squads worker.',
      });
    }
  });
}

export class SquadsEngineService {
  private readonly storage: UserDataStorage;

  constructor(storage: UserDataStorage) {
    this.storage = storage;
  }

  public async loadCatalog(
    settings: AppSettings,
    onProgress?: (pct: number) => void,
    forceRefresh = false,
  ): Promise<
    | { ok: true; catalog: CatalogPayload; fromCache: boolean }
    | { ok: false; code: OpdErrorCode; message: string }
  > {
    const registry = await this.storage.loadRegistry();
    const pathStatus = await resolveSquadPaths(settings, registry);
    if (!pathStatus.found || !pathStatus.baseFilePath) {
      return {
        ok: false,
        code: pathStatus.errorCode ?? 'SETTINGS_FOLDER_NOT_FOUND',
        message: 'EA SPORTS FC 27 settings folder or base Squads file not found.',
      };
    }

    onProgress?.(10);
    const { sha256 } = await computeFileSha256(pathStatus.baseFilePath);

    if (!forceRefresh) {
      const cached = await this.storage.loadCatalogCache(sha256, CATALOG_SCHEMA_VERSION);
      if (cached && cached.players.length > 0 && cached.clubs.length > 0) {
        onProgress?.(100);
        logger.info(`Catalog loaded from cache (${cached.players.length} players, ${cached.clubs.length} clubs)`);
        return { ok: true, catalog: cached, fromCache: true };
      }
    }

    onProgress?.(25);
    const ratingsCache = await syncEaRatingsCache(
      this.storage,
      (p) => onProgress?.(25 + Math.round(p * 0.45)),
      forceRefresh,
    );
    const schemaOverridePath = await getSchemaOverridePath(this.storage);
    const bundledSchemaPath = app.isPackaged
      ? path.join(process.resourcesPath, 'schemas', 'fifa_ng_db-meta.xml')
      : null;
    onProgress?.(75);

    const resp = await runInShortLivedWorker({
      kind: 'extractCatalog',
      baseFilePath: pathStatus.baseFilePath,
      schemaOverridePath,
      bundledSchemaPath,
      ratingsCache,
    });

    if (!resp.ok) {
      return { ok: false, code: resp.code, message: resp.message };
    }
    if (resp.kind !== 'extractCatalog') {
      return { ok: false, code: 'WORKER_CRASHED', message: 'Unexpected worker response.' };
    }

    await this.storage.saveCatalogCache(resp.catalog);
    onProgress?.(100);
    logger.info(
      `Catalog extracted via utilityProcess (${resp.catalog.players.length} players, ${resp.catalog.clubs.length} clubs)`,
    );
    return { ok: true, catalog: resp.catalog, fromCache: false };
  }

  public async exportDraftSquad(
    settings: AppSettings,
    sessionId: string | null,
    input: Omit<ExportRequest, 'fileName' | 'displayName' | 'outputDir'> & {
      outputDir?: string;
    },
  ): Promise<{ ok: true; result: ExportResult } | { ok: false; code: OpdErrorCode; message: string }> {
    const registry = await this.storage.loadRegistry();
    const pathStatus = await resolveSquadPaths(settings, registry);
    const outputDir = input.outputDir ?? pathStatus.settingsDir;
    if (!outputDir) {
      return {
        ok: false,
        code: 'SETTINGS_FOLDER_NOT_FOUND',
        message: 'Target EA SPORTS FC 27 settings folder not found.',
      };
    }

    const slot = await allocateNextOpdFileSlot(outputDir);
    if (!slot) {
      return {
        ok: false,
        code: 'OPD_SLOT_LIMIT_REACHED',
        message: 'All Squads_OPD_01..99 slots are occupied. Clean old OPD squads first.',
      };
    }

    const schemaOverridePath = await getSchemaOverridePath(this.storage);
    const bundledSchemaPath = app.isPackaged
      ? path.join(process.resourcesPath, 'schemas', 'fifa_ng_db-meta.xml')
      : null;
    const resp = await runInShortLivedWorker({
      kind: 'exportSquad',
      schemaOverridePath,
      bundledSchemaPath,
      request: {
        ...input,
        outputDir,
        fileName: slot.fileName,
        displayName: slot.displayName,
      },
    });

    if (!resp.ok) {
      return { ok: false, code: resp.code, message: resp.message };
    }
    if (resp.kind !== 'exportSquad') {
      return { ok: false, code: 'WORKER_CRASHED', message: 'Unexpected worker response.' };
    }

    await this.storage.registerOpdFile({
      fileName: resp.result.fileName,
      displayName: resp.result.displayName,
      directory: outputDir,
      byteLength: resp.result.byteLength,
      sha256: resp.result.sha256,
      createdAt: new Date().toISOString(),
      sessionId,
    });

    logger.info(`Exported ${resp.result.fileName} (${resp.result.sha256.slice(0, 12)}...)`);
    return { ok: true, result: resp.result };
  }

  public async readExportedSquadBytes(fileName: string, settings: AppSettings): Promise<Uint8Array> {
    if (!/^Squads_OPD_\d{2}$/.test(fileName) && !/^Squads\d{17}$/.test(fileName)) {
      throw new Error('Invalid squad filename requested.');
    }
    const registry = await this.storage.loadRegistry();
    const status = await resolveSquadPaths(settings, registry);
    if (!status.settingsDir) throw new Error('Settings directory not found.');
    const buf = await fs.readFile(path.join(status.settingsDir, fileName));
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  /**
   * Writes a received P2P `.squads` file (zero-copy Uint8Array) atomically with SHA-256 verification.
   * - If identical file already exists (matching SHA-256), skips write and returns `status: 'SYNCED'`.
   * - If different file exists with same name and `overwrite` is false, returns `status: 'CONFLICT'`.
   */
  public async writeReceivedSquad(
    settings: AppSettings,
    fileName: string,
    displayName: string,
    expectedSha256: string,
    bytes: Uint8Array,
    overwrite: boolean,
    sessionId: string | null,
  ): Promise<
    | { ok: true; status: 'SYNCED' | 'CONFLICT'; filePath: string; sha256: string }
    | { ok: false; code: OpdErrorCode; message: string }
  > {
    if (!/^Squads_OPD_\d{2}$/.test(fileName) && !/^Squads\d{17}$/.test(fileName)) {
      return { ok: false, code: 'INVALID_STATE', message: 'Invalid OPD squad filename.' };
    }

    const actualSha = createHash('sha256').update(bytes).digest('hex');
    if (actualSha !== expectedSha256) {
      return {
        ok: false,
        code: 'SHA256_MISMATCH',
        message: 'Received squad file failed SHA-256 integrity check.',
      };
    }

    const registry = await this.storage.loadRegistry();
    const status = await resolveSquadPaths(settings, registry);
    const targetDir = status.settingsDir;
    if (!targetDir) {
      return {
        ok: false,
        code: 'SETTINGS_FOLDER_NOT_FOUND',
        message: 'Select your EA SPORTS FC 27 settings folder first.',
      };
    }

    const finalPath = path.join(targetDir, fileName);
    try {
      const existing = await computeFileSha256(finalPath);
      if (existing.sha256 === expectedSha256) {
        return { ok: true, status: 'SYNCED', filePath: finalPath, sha256: actualSha };
      }
      if (!overwrite) {
        return { ok: true, status: 'CONFLICT', filePath: finalPath, sha256: existing.sha256 };
      }
    } catch {
      // Does not exist yet — safe to write
    }

    const tmpPath = path.join(targetDir, `${fileName}.tmp`);
    try {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.rm(tmpPath, { force: true });
      await fs.writeFile(tmpPath, bytes);
      const written = await computeFileSha256(tmpPath);
      if (written.sha256 !== expectedSha256) {
        await fs.rm(tmpPath, { force: true });
        return { ok: false, code: 'SHA256_MISMATCH', message: 'Disk verification failed after write.' };
      }
      await fs.rename(tmpPath, finalPath);
    } catch (err) {
      await fs.rm(tmpPath, { force: true }).catch(() => undefined);
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
        return { ok: false, code: 'FILE_LOCKED', message: 'Squad file is locked by EA SPORTS FC 27.' };
      }
      if (code === 'ENOSPC') {
        return { ok: false, code: 'DISK_FULL', message: 'Disk full while saving squad file.' };
      }
      return { ok: false, code: 'UNKNOWN', message: (err as Error)?.message ?? 'Write failed.' };
    }

    await this.storage.registerOpdFile({
      fileName,
      displayName,
      directory: targetDir,
      byteLength: bytes.byteLength,
      sha256: actualSha,
      createdAt: new Date().toISOString(),
      sessionId,
    });

    return { ok: true, status: 'SYNCED', filePath: finalPath, sha256: actualSha };
  }
}
