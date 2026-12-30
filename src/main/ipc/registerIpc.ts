import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { app, dialog, ipcMain, shell, type BrowserWindow } from 'electron';
import { z } from 'zod';
import {
  appLocaleSchema,
  gamepadStyleSchema,
  historyEntrySchema,
  roomStateSchema,
  turnConfigSchema,
  windowBoundsSchema,
} from '../../shared/schemas';
import type { AppSettings, ExportTeamInput } from '../../shared/types';
import type { AssetCacheService } from '../services/assetCache';
import { detectEaId } from '../services/eaIdDetector';
import { clearFc27RuntimeCache } from '../services/fc27CacheCleaner';
import { getLogsDir, logger } from '../services/logger';
import { checkAndUpdateSchemas } from '../services/schemaUpdater';
import { cleanOpdSquads, listCleanableOpdSquads } from '../services/squadsCleaner';
import type { SquadsEngineService } from '../services/squadsEngine';
import { resolveSquadPaths } from '../services/squadsPath';
import type { UserDataStorage } from '../services/storage';
import { checkForAppUpdate } from '../services/updater';

const settingsPatchSchema = z.object({
  locale: appLocaleSchema.optional(),
  muted: z.boolean().optional(),
  gamepadStyle: gamepadStyleSchema.optional(),
  eaId: z.string().min(1).max(32).optional(),
  hasSetNickname: z.boolean().optional(),
  customSettingsDir: z.string().nullable().optional(),
  customBaseSquadPath: z.string().nullable().optional(),
  remoteOnlyMode: z.boolean().optional(),
  turnConfig: turnConfigSchema.nullable().optional(),
  windowBounds: windowBoundsSchema.optional(),
});

const exportInputSchema = z.object({
  sessionId: z.string().nullable(),
  baseFilePath: z.string().min(1),
  expectedBaseSha256: z.string().length(64),
  teams: z
    .array(
      z.object({
        participantId: z.string().min(1),
        clubId: z.number().int().positive(),
        formationId: z.number().int().positive(),
        captainPlayerId: z.number().int().positive(),
        managerId: z.number().int().positive().nullable(),
        squadPlayerIds: z.array(z.number().int().positive()).length(23),
      }),
    )
    .min(1)
    .max(8),
});

const writeReceivedSchema = z.object({
  fileName: z.string().min(1).max(64),
  displayName: z.string().min(1).max(32),
  expectedSha256: z.string().length(64),
  bytes: z.instanceof(Uint8Array),
  overwrite: z.boolean(),
  sessionId: z.string().nullable(),
});

export interface ActiveSessionState {
  active: boolean;
  fileName: string | null;
}

export interface RegisterIpcDeps {
  getWindow: () => BrowserWindow | null;
  storage: UserDataStorage;
  squadsEngine: SquadsEngineService;
  assetCache: AssetCacheService;
  activeSession: ActiveSessionState;
  allowCloseNow: () => void;
}

export function registerIpcHandlers(deps: RegisterIpcDeps): void {
  const { getWindow, storage, squadsEngine, assetCache, activeSession, allowCloseNow } = deps;

  const currentSettings = async (): Promise<AppSettings> => {
    return storage.loadSettings('Player');
  };

  ipcMain.handle('opd:getSettings', async () => {
    return currentSettings();
  });

  ipcMain.handle('opd:patchSettings', async (_event, rawPatch: unknown) => {
    const patch = settingsPatchSchema.parse(rawPatch);
    return storage.patchSettings(patch, 'Player');
  });

  ipcMain.handle('opd:getCorruptNotices', async () => {
    return storage.drainCorruptNotices();
  });

  ipcMain.handle('opd:getSquadPathStatus', async () => {
    const settings = await currentSettings();
    const registry = await storage.loadRegistry();
    return resolveSquadPaths(settings, registry);
  });

  ipcMain.handle('opd:pickSettingsFolder', async () => {
    const win = getWindow();
    const options: Electron.OpenDialogOptions = {
      properties: ['openDirectory'],
      title: 'Select EA SPORTS FC 27 settings folder',
    };
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (res.canceled || !res.filePaths[0]) return null;
    const picked = res.filePaths[0];
    await storage.patchSettings({ customSettingsDir: picked });
    return picked;
  });

  ipcMain.handle('opd:pickBaseSquadFile', async () => {
    const win = getWindow();
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      title: 'Select base FC 27 Squads file',
    };
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (res.canceled || !res.filePaths[0]) return null;
    const picked = res.filePaths[0];
    await storage.patchSettings({ customBaseSquadPath: picked });
    return picked;
  });

  ipcMain.handle('opd:pickSaveSquadPath', async (_event, rawName: unknown) => {
    const defaultName = z.string().min(1).max(64).parse(rawName);
    const win = getWindow();
    const options: Electron.SaveDialogOptions = {
      defaultPath: defaultName,
      title: 'Save OPD Squad File',
    };
    const res = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) return null;
    return res.filePath;
  });

  ipcMain.handle('opd:pickImportSquadFile', async () => {
    const win = getWindow();
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      title: 'Import Received OPD Squad File',
    };
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (res.canceled || !res.filePaths[0]) return null;
    const filePath = res.filePaths[0];
    const buf = await fs.readFile(filePath);
    const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    return { filePath, fileName: path.basename(filePath), bytes, sha256 };
  });

  ipcMain.handle('opd:loadCatalog', async (_event, rawForce?: unknown) => {
    const force = z.boolean().optional().parse(rawForce) ?? false;
    const settings = await currentSettings();
    return squadsEngine.loadCatalog(
      settings,
      (pct) => {
        const win = getWindow();
        if (win && !win.isDestroyed()) {
          win.webContents.send('opd:catalogProgress', pct);
        }
      },
      force,
    );
  });

  ipcMain.handle('opd:exportSquad', async (_event, rawInput: unknown) => {
    const parsed = exportInputSchema.parse(rawInput);
    const settings = await currentSettings();
    const teams: ExportTeamInput[] = parsed.teams.map((t) => ({
      participantId: t.participantId,
      clubId: t.clubId,
      formationId: t.formationId,
      captainPlayerId: t.captainPlayerId,
      managerId: t.managerId,
      squadPlayerIds: t.squadPlayerIds,
    }));
    return squadsEngine.exportDraftSquad(settings, parsed.sessionId, {
      baseFilePath: parsed.baseFilePath,
      expectedBaseSha256: parsed.expectedBaseSha256,
      teams,
    });
  });

  ipcMain.handle('opd:readExportedSquadBytes', async (_event, rawFileName: unknown) => {
    const fileName = z.string().min(1).max(64).parse(rawFileName);
    const settings = await currentSettings();
    return squadsEngine.readExportedSquadBytes(fileName, settings);
  });

  ipcMain.handle('opd:writeReceivedSquad', async (_event, rawInput: unknown) => {
    const parsed = writeReceivedSchema.parse(rawInput);
    const settings = await currentSettings();
    return squadsEngine.writeReceivedSquad(
      settings,
      parsed.fileName,
      parsed.displayName,
      parsed.expectedSha256,
      parsed.bytes,
      parsed.overwrite,
      parsed.sessionId,
    );
  });

  ipcMain.handle('opd:saveSquadToPath', async (_event, rawPath: unknown, rawBytes: unknown) => {
    const filePath = z.string().min(1).parse(rawPath);
    const bytes = z.instanceof(Uint8Array).parse(rawBytes);
    try {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, bytes);
      return { ok: true as const, filePath };
    } catch (err) {
      logger.warn('Manual saveSquadToPath failed', err);
      return { ok: false as const, message: (err as Error)?.message ?? 'Failed to save file.' };
    }
  });

  ipcMain.handle('opd:listCleanableSquads', async () => {
    const settings = await currentSettings();
    const registry = await storage.loadRegistry();
    const status = await resolveSquadPaths(settings, registry);
    if (!status.settingsDir) return [];
    return listCleanableOpdSquads(status.settingsDir, storage, activeSession.fileName);
  });

  ipcMain.handle('opd:cleanSquads', async (_event, rawNames: unknown) => {
    const fileNames = z.array(z.string().min(1).max(128)).parse(rawNames);
    const settings = await currentSettings();
    const registry = await storage.loadRegistry();
    const status = await resolveSquadPaths(settings, registry);
    if (!status.settingsDir) return [];
    return cleanOpdSquads(status.settingsDir, fileNames, storage);
  });

  ipcMain.handle('opd:setActiveSessionInfo', async (_event, rawInfo: unknown) => {
    const info = z
      .object({ active: z.boolean(), fileName: z.string().nullable() })
      .parse(rawInfo);
    activeSession.active = info.active;
    activeSession.fileName = info.fileName;
  });

  ipcMain.handle('opd:loadHistory', async () => {
    return storage.loadHistory();
  });

  ipcMain.handle('opd:appendHistory', async (_event, rawEntry: unknown) => {
    const entry = historyEntrySchema.parse(rawEntry);
    await storage.appendHistory(entry);
  });

  ipcMain.handle('opd:deleteHistoryEntry', async (_event, rawId: unknown) => {
    const id = z.string().min(1).parse(rawId);
    return storage.deleteHistoryEntry(id);
  });

  ipcMain.handle('opd:clearHistory', async () => {
    await storage.clearHistory();
  });

  ipcMain.handle('opd:listSavedSessions', async () => {
    return storage.listSavedSessions();
  });

  ipcMain.handle('opd:saveSessionSnapshot', async (_event, rawState: unknown) => {
    const state = roomStateSchema.parse(rawState);
    await storage.saveSessionSnapshot(state);
  });

  ipcMain.handle('opd:deleteSessionSnapshot', async (_event, rawCode: unknown) => {
    const code = z.string().min(1).max(32).parse(rawCode);
    await storage.deleteSessionSnapshot(code);
  });

  ipcMain.handle('opd:detectEaId', async () => {
    return detectEaId();
  });

  ipcMain.handle('opd:clearImageCache', async () => {
    return assetCache.clearImageCache();
  });

  ipcMain.handle('opd:clearFc27Cache', async () => {
    const settings = await currentSettings();
    const registry = await storage.loadRegistry();
    const status = await resolveSquadPaths(settings, registry);
    return clearFc27RuntimeCache(status.settingsDir);
  });

  ipcMain.handle('opd:checkAppUpdate', async () => {
    return checkForAppUpdate();
  });

  ipcMain.handle('opd:checkSchemaUpdate', async () => {
    return checkAndUpdateSchemas(storage);
  });

  ipcMain.handle('opd:openExternalUrl', async (_event, rawUrl: unknown) => {
    const url = z.string().url().parse(rawUrl);
    if (!url.startsWith('https://')) {
      return false;
    }
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('opd:openLogsFolder', async () => {
    const dir = getLogsDir() ?? path.join(app.getPath('userData'), 'logs');
    await fs.mkdir(dir, { recursive: true });
    await shell.openPath(dir);
    return true;
  });

  ipcMain.handle('opd:openSettingsFolder', async () => {
    const settings = await currentSettings();
    const registry = await storage.loadRegistry();
    const status = await resolveSquadPaths(settings, registry);
    if (!status.settingsDir) return false;
    await shell.openPath(status.settingsDir);
    return true;
  });

  ipcMain.handle('opd:confirmWindowClose', async () => {
    allowCloseNow();
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.close();
    }
  });
}
