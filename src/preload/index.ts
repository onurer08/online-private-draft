import { contextBridge, ipcRenderer } from 'electron';
import { APP_VERSION } from '../shared/constants';
import type {
  AppSettings,
  CatalogPayload,
  CleanResultItem,
  CleanableFileInfo,
  ClearFc27CacheResult,
  ExportResult,
  ExportTeamInput,
  HistoryEntry,
  HistoryFile,
  OpdErrorCode,
  RoomState,
  SchemaUpdateResult,
  SquadPathStatus,
  UpdateCheckResult,
} from '../shared/types';

export interface StorageCorruptNotice {
  readonly fileName: string;
  readonly backupPath: string;
}

export interface ImportedSquadFile {
  readonly filePath: string;
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

export interface OpdApi {
  readonly platform: NodeJS.Platform;
  readonly appVersion: string;
  getSettings(): Promise<AppSettings>;
  patchSettings(patch: Partial<Omit<AppSettings, 'schemaVersion' | 'playerToken'>>): Promise<AppSettings>;
  getCorruptNotices(): Promise<StorageCorruptNotice[]>;
  getSquadPathStatus(): Promise<SquadPathStatus>;
  pickSettingsFolder(): Promise<string | null>;
  pickBaseSquadFile(): Promise<string | null>;
  pickSaveSquadPath(defaultFileName: string): Promise<string | null>;
  pickImportSquadFile(): Promise<ImportedSquadFile | null>;
  loadCatalog(
    forceRefresh?: boolean,
  ): Promise<
    | { ok: true; catalog: CatalogPayload; fromCache: boolean }
    | { ok: false; code: OpdErrorCode; message: string }
  >;
  onCatalogProgress(cb: (pct: number) => void): () => void;
  exportSquad(input: {
    sessionId: string | null;
    baseFilePath: string;
    expectedBaseSha256: string;
    teams: readonly ExportTeamInput[];
  }): Promise<{ ok: true; result: ExportResult } | { ok: false; code: OpdErrorCode; message: string }>;
  readExportedSquadBytes(fileName: string): Promise<Uint8Array>;
  writeReceivedSquad(input: {
    fileName: string;
    displayName: string;
    expectedSha256: string;
    bytes: Uint8Array;
    overwrite: boolean;
    sessionId: string | null;
  }): Promise<
    | { ok: true; status: 'SYNCED' | 'CONFLICT'; filePath: string; sha256: string }
    | { ok: false; code: OpdErrorCode; message: string }
  >;
  saveSquadToPath(
    filePath: string,
    bytes: Uint8Array,
  ): Promise<{ ok: true; filePath: string } | { ok: false; message: string }>;
  listCleanableSquads(): Promise<CleanableFileInfo[]>;
  cleanSquads(fileNames: string[]): Promise<CleanResultItem[]>;
  setActiveSessionInfo(info: { active: boolean; fileName: string | null }): Promise<void>;
  loadHistory(): Promise<HistoryFile>;
  appendHistory(entry: HistoryEntry): Promise<void>;
  deleteHistoryEntry(id: string): Promise<HistoryFile>;
  clearHistory(): Promise<void>;
  listSavedSessions(): Promise<RoomState[]>;
  saveSessionSnapshot(state: RoomState): Promise<void>;
  deleteSessionSnapshot(roomCode: string): Promise<void>;
  detectEaId(): Promise<string>;
  clearImageCache(): Promise<{ freedBytes: number; removedFiles: number }>;
  clearFc27Cache(): Promise<ClearFc27CacheResult>;
  checkAppUpdate(): Promise<UpdateCheckResult>;
  checkSchemaUpdate(): Promise<SchemaUpdateResult>;
  openExternalUrl(url: string): Promise<boolean>;
  openLogsFolder(): Promise<boolean>;
  openSettingsFolder(): Promise<boolean>;
  confirmWindowClose(): Promise<void>;
  onWindowFocusChange(cb: (focused: boolean) => void): () => void;
  onCloseRequested(cb: () => void): () => void;
}

const api: OpdApi = {
  platform: process.platform,
  appVersion: APP_VERSION,
  getSettings: () => ipcRenderer.invoke('opd:getSettings'),
  patchSettings: (patch) => ipcRenderer.invoke('opd:patchSettings', patch),
  getCorruptNotices: () => ipcRenderer.invoke('opd:getCorruptNotices'),
  getSquadPathStatus: () => ipcRenderer.invoke('opd:getSquadPathStatus'),
  pickSettingsFolder: () => ipcRenderer.invoke('opd:pickSettingsFolder'),
  pickBaseSquadFile: () => ipcRenderer.invoke('opd:pickBaseSquadFile'),
  pickSaveSquadPath: (defaultFileName) => ipcRenderer.invoke('opd:pickSaveSquadPath', defaultFileName),
  pickImportSquadFile: () => ipcRenderer.invoke('opd:pickImportSquadFile'),
  loadCatalog: (forceRefresh) => ipcRenderer.invoke('opd:loadCatalog', forceRefresh),
  onCatalogProgress: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, pct: number): void => cb(pct);
    ipcRenderer.on('opd:catalogProgress', handler);
    return () => ipcRenderer.removeListener('opd:catalogProgress', handler);
  },
  exportSquad: (input) => ipcRenderer.invoke('opd:exportSquad', input),
  readExportedSquadBytes: (fileName) => ipcRenderer.invoke('opd:readExportedSquadBytes', fileName),
  writeReceivedSquad: (input) => ipcRenderer.invoke('opd:writeReceivedSquad', input),
  saveSquadToPath: (filePath, bytes) => ipcRenderer.invoke('opd:saveSquadToPath', filePath, bytes),
  listCleanableSquads: () => ipcRenderer.invoke('opd:listCleanableSquads'),
  cleanSquads: (fileNames) => ipcRenderer.invoke('opd:cleanSquads', fileNames),
  setActiveSessionInfo: (info) => ipcRenderer.invoke('opd:setActiveSessionInfo', info),
  loadHistory: () => ipcRenderer.invoke('opd:loadHistory'),
  appendHistory: (entry) => ipcRenderer.invoke('opd:appendHistory', entry),
  deleteHistoryEntry: (id) => ipcRenderer.invoke('opd:deleteHistoryEntry', id),
  clearHistory: () => ipcRenderer.invoke('opd:clearHistory'),
  listSavedSessions: () => ipcRenderer.invoke('opd:listSavedSessions'),
  saveSessionSnapshot: (state) => ipcRenderer.invoke('opd:saveSessionSnapshot', state),
  deleteSessionSnapshot: (roomCode) => ipcRenderer.invoke('opd:deleteSessionSnapshot', roomCode),
  detectEaId: () => ipcRenderer.invoke('opd:detectEaId'),
  clearImageCache: () => ipcRenderer.invoke('opd:clearImageCache'),
  clearFc27Cache: () => ipcRenderer.invoke('opd:clearFc27Cache'),
  checkAppUpdate: () => ipcRenderer.invoke('opd:checkAppUpdate'),
  checkSchemaUpdate: () => ipcRenderer.invoke('opd:checkSchemaUpdate'),
  openExternalUrl: (url) => ipcRenderer.invoke('opd:openExternalUrl', url),
  openLogsFolder: () => ipcRenderer.invoke('opd:openLogsFolder'),
  openSettingsFolder: () => ipcRenderer.invoke('opd:openSettingsFolder'),
  confirmWindowClose: () => ipcRenderer.invoke('opd:confirmWindowClose'),
  onWindowFocusChange: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, focused: boolean): void => cb(focused);
    ipcRenderer.on('opd:windowFocusChange', handler);
    return () => ipcRenderer.removeListener('opd:windowFocusChange', handler);
  },
  onCloseRequested: (cb) => {
    const handler = (): void => cb();
    ipcRenderer.on('opd:closeRequested', handler);
    return () => ipcRenderer.removeListener('opd:closeRequested', handler);
  },
};

contextBridge.exposeInMainWorld('opdApi', api);
