import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { z } from 'zod';
import {
  appSettingsSchema,
  historyFileSchema,
  opdFilesRegistrySchema,
  roomStateSchema,
} from '../../shared/schemas';
import type {
  AppSettings,
  CatalogPayload,
  HistoryEntry,
  HistoryFile,
  OpdFileRecord,
  RoomState,
} from '../../shared/types';
import { logger } from './logger';

export interface RatingsCacheEntry {
  readonly name: string;
  readonly shortName: string;
  readonly crestUrl?: string;
  readonly teamId?: number;
  readonly flagUrl?: string;
  readonly nationalityId?: number;
}

export interface RatingsCacheFile {
  readonly schemaVersion: 1;
  readonly fetchedAt: string;
  readonly players: Record<string, { readonly name: string; readonly shortName: string }>;
  readonly crests: Record<string, string>;
  readonly flags: Record<string, string>;
}

export interface StorageCorruptNotice {
  readonly fileName: string;
  readonly backupPath: string;
}

const DEFAULT_WINDOW_BOUNDS = { width: 1280, height: 720, isMaximized: false };

function createDefaultSettings(defaultEaId = 'Player'): AppSettings {
  return {
    schemaVersion: 1,
    locale: 'en',
    muted: false,
    gamepadStyle: 'PS',
    eaId: defaultEaId.slice(0, 32) || 'Player',
    hasSetNickname: false,
    playerToken: randomUUID(),
    customSettingsDir: null,
    customBaseSquadPath: null,
    remoteOnlyMode: false,
    turnConfig: null,
    windowBounds: DEFAULT_WINDOW_BOUNDS,
  };
}

export class UserDataStorage {
  private readonly root: string;
  private readonly corruptNotices: StorageCorruptNotice[] = [];

  constructor(userDataPath: string) {
    this.root = userDataPath;
  }

  public getRoot(): string {
    return this.root;
  }

  public drainCorruptNotices(): StorageCorruptNotice[] {
    const copy = [...this.corruptNotices];
    this.corruptNotices.length = 0;
    return copy;
  }

  private async atomicWriteJson(filePath: string, data: unknown): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    const serialized = JSON.stringify(data, null, 2);
    await fs.writeFile(tmpPath, serialized, 'utf8');
    await fs.rename(tmpPath, filePath);
  }

  private async readJsonValidated<T>(
    filePath: string,
    schema: z.ZodType<T>,
    fallback: () => T,
  ): Promise<T> {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      const result = schema.safeParse(parsed);
      if (result.success) return result.data;
      logger.warn(`Schema validation failed for ${path.basename(filePath)}`, result.error.issues);
      await this.backupCorruptFile(filePath);
      return fallback();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOENT') {
        return fallback();
      }
      logger.warn(`Failed reading ${path.basename(filePath)}; backing up as corrupt`, err);
      await this.backupCorruptFile(filePath);
      return fallback();
    }
  }

  private async backupCorruptFile(filePath: string): Promise<void> {
    try {
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = `${filePath}.corrupt-${ts}.bak`;
      await fs.rename(filePath, backupPath);
      this.corruptNotices.push({ fileName: path.basename(filePath), backupPath });
      logger.warn(`Backed up corrupt JSON to ${backupPath}`);
    } catch {
      // ignore backup failure
    }
  }

  public settingsPath(): string {
    return path.join(this.root, 'settings.json');
  }

  public historyPath(): string {
    return path.join(this.root, 'history.json');
  }

  public registryPath(): string {
    return path.join(this.root, 'opd-files-registry.json');
  }

  public sessionsDir(): string {
    return path.join(this.root, 'sessions');
  }

  public catalogCachePath(): string {
    return path.join(this.root, 'cache', 'catalog-cache.json');
  }

  public ratingsCachePath(): string {
    return path.join(this.root, 'cache', 'ea-ratings-cache.json');
  }

  public schemasDir(): string {
    return path.join(this.root, 'schemas');
  }

  public assetsCacheDir(): string {
    return path.join(this.root, 'cache', 'assets');
  }

  public async loadSettings(defaultEaId = 'Player'): Promise<AppSettings> {
    const loaded = await this.readJsonValidated(
      this.settingsPath(),
      appSettingsSchema,
      () => createDefaultSettings(defaultEaId),
    );
    // Ensure settings.json exists with persisted playerToken on first boot
    try {
      await fs.access(this.settingsPath());
    } catch {
      await this.atomicWriteJson(this.settingsPath(), loaded);
    }
    return loaded;
  }

  public async saveSettings(settings: AppSettings): Promise<void> {
    const valid = appSettingsSchema.parse(settings);
    await this.atomicWriteJson(this.settingsPath(), valid);
  }

  public async patchSettings(patch: Partial<AppSettings>, defaultEaId = 'Player'): Promise<AppSettings> {
    const current = await this.loadSettings(defaultEaId);
    const merged: AppSettings = { ...current, ...patch, schemaVersion: 1 };
    await this.saveSettings(merged);
    return merged;
  }

  /** Lazy-loaded only when the History screen opens (keeps idle RAM low) */
  public async loadHistory(): Promise<HistoryFile> {
    return this.readJsonValidated(this.historyPath(), historyFileSchema, () => ({
      schemaVersion: 1,
      entries: [],
    }));
  }

  public async appendHistory(entry: HistoryEntry): Promise<void> {
    const file = await this.loadHistory();
    const existingIdx = file.entries.findIndex((e) => e.id === entry.id);
    const nextEntries =
      existingIdx >= 0
        ? file.entries.map((e, i) => (i === existingIdx ? entry : e))
        : [entry, ...file.entries];
    await this.atomicWriteJson(this.historyPath(), {
      schemaVersion: 1,
      entries: nextEntries,
    });
  }

  public async deleteHistoryEntry(id: string): Promise<HistoryFile> {
    const file = await this.loadHistory();
    const next: HistoryFile = {
      schemaVersion: 1,
      entries: file.entries.filter((e) => e.id !== id),
    };
    await this.atomicWriteJson(this.historyPath(), next);
    return next;
  }

  public async clearHistory(): Promise<void> {
    await this.atomicWriteJson(this.historyPath(), { schemaVersion: 1, entries: [] });
  }

  public async loadRegistry(): Promise<OpdFileRecord[]> {
    const reg = await this.readJsonValidated(this.registryPath(), opdFilesRegistrySchema, () => ({
      schemaVersion: 1 as const,
      files: [],
    }));
    return [...reg.files];
  }

  public async registerOpdFile(record: OpdFileRecord): Promise<void> {
    const files = await this.loadRegistry();
    const filtered = files.filter(
      (f) => !(f.fileName === record.fileName && f.directory === record.directory),
    );
    filtered.push(record);
    await this.atomicWriteJson(this.registryPath(), { schemaVersion: 1, files: filtered });
  }

  public async removeRegistryEntries(fileNames: readonly string[]): Promise<void> {
    const drop = new Set(fileNames);
    const files = await this.loadRegistry();
    const kept = files.filter((f) => !drop.has(f.fileName));
    await this.atomicWriteJson(this.registryPath(), { schemaVersion: 1, files: kept });
  }

  public async saveSessionSnapshot(state: RoomState): Promise<void> {
    const safeCode = state.roomCode.replace(/[^A-Z0-9-]/gi, '');
    if (!safeCode) return;
    const p = path.join(this.sessionsDir(), `${safeCode}.json`);
    await this.atomicWriteJson(p, state);
  }

  public async listSavedSessions(): Promise<RoomState[]> {
    try {
      const files = await fs.readdir(this.sessionsDir());
      const out: RoomState[] = [];
      for (const name of files) {
        if (!name.endsWith('.json')) continue;
        const full = path.join(this.sessionsDir(), name);
        const state = await this.readJsonValidated(full, roomStateSchema.nullable(), () => null);
        if (state && state.phase !== 'FINISHED') out.push(state);
      }
      return out.sort((a, b) => b.updatedAt - a.updatedAt);
    } catch {
      return [];
    }
  }

  public async deleteSessionSnapshot(roomCode: string): Promise<void> {
    const safeCode = roomCode.replace(/[^A-Z0-9-]/gi, '');
    if (!safeCode) return;
    await fs.rm(path.join(this.sessionsDir(), `${safeCode}.json`), { force: true });
  }

  public async loadCatalogCache(expectedSha256: string, schemaVersion: number): Promise<CatalogPayload | null> {
    try {
      const raw = await fs.readFile(this.catalogCachePath(), 'utf8');
      const data = JSON.parse(raw) as CatalogPayload;
      if (data.baseFileSha256 === expectedSha256 && data.schemaVersion === schemaVersion) {
        return data;
      }
      return null;
    } catch {
      return null;
    }
  }

  public async saveCatalogCache(payload: CatalogPayload): Promise<void> {
    await this.atomicWriteJson(this.catalogCachePath(), payload);
  }

  public async loadRatingsCache(): Promise<RatingsCacheFile | null> {
    try {
      const raw = await fs.readFile(this.ratingsCachePath(), 'utf8');
      const parsed = JSON.parse(raw) as RatingsCacheFile;
      if (parsed && parsed.schemaVersion === 1 && parsed.players && parsed.crests && parsed.flags) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  public async saveRatingsCache(cache: RatingsCacheFile): Promise<void> {
    await this.atomicWriteJson(this.ratingsCachePath(), cache);
  }
}
