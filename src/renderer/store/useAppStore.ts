import { create } from 'zustand';
import i18n from '../i18n';
import { audioEngine } from '../audio/audioEngine';
import { RoomController } from '../net/roomController';
import type {
  AppSettings,
  CatalogPayload,
  CleanableFileInfo,
  ClubEntry,
  HistoryEntry,
  HistoryFile,
  ManagerEntry,
  OpdError,
  P2PConnectionStage,
  PlayerCatalogEntry,
  PlayMode,
  RoomSettings,
  RoomState,
  SquadPathStatus,
  UpdateCheckResult,
} from '../../shared/types';

export type AppScreen =
  | 'SPLASH'
  | 'HOME'
  | 'LOBBY'
  | 'DRAFT'
  | 'TRADE'
  | 'SYNC'
  | 'TOURNAMENT'
  | 'HISTORY'
  | 'CLEAN'
  | 'SETTINGS';

export interface ToastItem {
  readonly id: string;
  readonly kind: 'info' | 'error' | 'warn' | 'success';
  readonly text: string;
}

export interface SquadConflictPrompt {
  readonly fileName: string;
  readonly displayName: string;
  readonly sha256: string;
  readonly bytes: Uint8Array;
}

export interface HandoverPrompt {
  readonly handoverId: string;
  readonly fromHostName: string;
}

interface AppStoreState {
  initialized: boolean;
  windowFocused: boolean;
  screen: AppScreen;
  settings: AppSettings | null;
  pathStatus: SquadPathStatus | null;
  catalog: CatalogPayload | null;
  catalogLoading: boolean;
  catalogProgress: number;
  catalogError: OpdError | null;
  loadedBaseSignature: string | null;
  playerMap: Map<number, PlayerCatalogEntry>;
  clubMap: Map<number, ClubEntry>;
  managerMap: Map<number, ManagerEntry>;
  roomState: RoomState | null;
  p2pStage: P2PConnectionStage;
  natWarning: boolean;
  savedSessions: RoomState[];
  history: HistoryFile | null;
  cleanableFiles: CleanableFileInfo[];
  updateInfo: UpdateCheckResult | null;
  toasts: ToastItem[];
  conflictPrompt: SquadConflictPrompt | null;
  handoverPrompt: HandoverPrompt | null;
  closeConfirmOpen: boolean;
  compareMode: 'HOVER' | 'BEST';

  // Actions
  boot: () => Promise<void>;
  setScreen: (screen: AppScreen) => void;
  toggleCompareMode: () => void;
  pushToast: (kind: ToastItem['kind'], text: string) => void;
  dismissToast: (id: string) => void;
  patchSettings: (patch: Partial<Omit<AppSettings, 'schemaVersion' | 'playerToken'>>) => Promise<void>;
  loadCatalog: (forceRefresh?: boolean) => Promise<boolean>;
  refreshPathStatus: () => Promise<void>;
  pickSettingsFolder: () => Promise<void>;
  pickBaseSquadFile: () => Promise<void>;
  enableRemoteOnlyAndEnter: () => Promise<void>;
  createOnlineRoom: () => Promise<void>;
  joinOnlineRoom: (code: string) => Promise<void>;
  resumeSavedSession: (saved: RoomState) => Promise<void>;
  discardSavedSession: (roomCode: string) => Promise<void>;
  startLocalSession: (mode: Extract<PlayMode, 'LOCAL_HOTSEAT' | 'LOCAL_SOLO'>, names: string[]) => void;
  leaveRoomToHome: () => Promise<void>;
  loadHistory: () => Promise<void>;
  unloadHistory: () => void;
  deleteHistoryEntry: (id: string) => Promise<void>;
  clearHistory: () => Promise<void>;
  refreshCleanableFiles: () => Promise<void>;
  cleanSelectedFiles: (names: string[]) => Promise<void>;
  acceptHandover: () => void;
  declineHandover: () => void;
  resolveConflictOverwrite: () => Promise<void>;
  dismissConflict: () => void;
  dismissCloseConfirm: () => void;
  confirmCloseApp: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleLocale: () => Promise<void>;
}

let controllerSingleton: RoomController | null = null;

export function getRoomController(): RoomController {
  if (!controllerSingleton) {
    throw new Error('RoomController not initialized');
  }
  return controllerSingleton;
}

function screenForPhase(phase: RoomState['phase']): AppScreen {
  switch (phase) {
    case 'LOBBY':
    case 'TEAM_SELECT':
      return 'LOBBY';
    case 'DRAFTING':
      return 'DRAFT';
    case 'PES_TRADE':
      return 'TRADE';
    case 'EXPORTING':
    case 'SYNCING_SQUAD':
      return 'SYNC';
    case 'TOURNAMENT':
    case 'FINISHED':
      return 'TOURNAMENT';
  }
}

export const useAppStore = create<AppStoreState>((set, get) => {
  const pushToast = (kind: ToastItem['kind'], text: string): void => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }));
    if (kind !== 'error') {
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 4200);
    }
  };

  controllerSingleton = new RoomController({
    onStateChange: (roomState) => {
      const prev = get().roomState;
      set({ roomState });
      if (roomState) {
        const active =
          roomState.phase === 'DRAFTING' ||
          roomState.phase === 'PES_TRADE' ||
          roomState.phase === 'EXPORTING' ||
          roomState.phase === 'SYNCING_SQUAD' ||
          roomState.phase === 'TOURNAMENT';
        void window.opdApi.setActiveSessionInfo({
          active,
          fileName: roomState.exportedFileName,
        });
        if (!prev || prev.phase !== roomState.phase) {
          set({ screen: screenForPhase(roomState.phase) });
        }
      } else {
        void window.opdApi.setActiveSessionInfo({ active: false, fileName: null });
      }
    },
    onStageChange: (p2pStage) => set({ p2pStage }),
    onError: (err) => {
      audioEngine.play('error');
      const translated = i18n.t(`errors.${err.code}`, { defaultValue: err.message });
      pushToast('error', translated);
      if (
        !get().roomState &&
        get().screen === 'LOBBY' &&
        (err.code === 'ROOM_NOT_FOUND_OR_HOST_OFFLINE' ||
          err.code === 'ROOM_FULL' ||
          err.code === 'DRAFT_ALREADY_STARTED' ||
          err.code === 'APP_VERSION_MISMATCH')
      ) {
        void controllerSingleton?.leaveRoom();
        set({ screen: 'HOME', natWarning: false });
      }
    },
    onNatWarning: () => {
      set({ natWarning: true });
      pushToast('warn', i18n.t('lobby.natWarning'));
    },
    onHandoverRequest: (req) => set({ handoverPrompt: req }),
    onHistoryRecord: (entry: HistoryEntry) => {
      void window.opdApi.appendHistory(entry);
    },
    onAutosave: (state) => {
      if (state.phase === 'FINISHED') {
        void window.opdApi.deleteSessionSnapshot(state.roomCode);
      } else {
        void window.opdApi.saveSessionSnapshot(state);
      }
    },
    onSquadConflict: (info) => set({ conflictPrompt: info }),
    onCatalogRefreshNeeded: () => {
      void get().loadCatalog(true);
    },
    onCatalogSynced: (cat) => {
      const playerMap = new Map(cat.players.map((p) => [p.playerId, p]));
      const clubMap = new Map(cat.clubs.map((c) => [c.teamId, c]));
      const managerMap = new Map(cat.managers.map((m) => [m.managerId, m]));
      set({ catalog: cat, playerMap, clubMap, managerMap });
    },
  });

  return {
    initialized: false,
    windowFocused: true,
    screen: 'SPLASH',
    settings: null,
    pathStatus: null,
    catalog: null,
    catalogLoading: false,
    catalogProgress: 0,
    catalogError: null,
    loadedBaseSignature: null,
    playerMap: new Map(),
    clubMap: new Map(),
    managerMap: new Map(),
    roomState: null,
    p2pStage: 'IDLE',
    natWarning: false,
    savedSessions: [],
    history: null,
    cleanableFiles: [],
    updateInfo: null,
    toasts: [],
    conflictPrompt: null,
    handoverPrompt: null,
    closeConfirmOpen: false,
    compareMode: 'HOVER',

    boot: async () => {
      if (get().initialized) return;
      set({ initialized: true });

      window.opdApi.onWindowFocusChange((focused) => {
        set({ windowFocused: focused });
        if (focused) {
          audioEngine.resume();
          if (get().screen === 'HOME' && !get().catalogLoading) {
            void window.opdApi.getSquadPathStatus().then((status) => {
              if (!status.found) return;
              const sig = `${status.baseFileName ?? ''}:${status.baseFileMtimeMs ?? 0}`;
              const prevSig = get().loadedBaseSignature;
              if (prevSig && sig !== prevSig) {
                set({ pathStatus: status });
                void get().loadCatalog(false).then((ok) => {
                  if (ok) pushToast('success', i18n.t('home.catalogAutoUpdated'));
                });
              }
            });
          }
        } else {
          audioEngine.suspend();
        }
      });
      window.opdApi.onCloseRequested(() => {
        set({ closeConfirmOpen: true });
      });
      window.opdApi.onCatalogProgress((pct) => {
        set({ catalogProgress: pct });
      });

      const settings = await window.opdApi.getSettings();
      await i18n.changeLanguage(settings.locale);
      audioEngine.setMuted(settings.muted);
      controllerSingleton?.setAppSettings(settings);
      set({ settings });

      const notices = await window.opdApi.getCorruptNotices();
      for (const n of notices) {
        pushToast('warn', i18n.t('modals.corruptNotice', { file: n.fileName }));
      }

      const [pathStatus, savedSessions] = await Promise.all([
        window.opdApi.getSquadPathStatus(),
        window.opdApi.listSavedSessions(),
      ]);
      set({ pathStatus, savedSessions });

      // Non-blocking background GitHub Release check
      void window.opdApi.checkAppUpdate().then((info) => {
        if (info.hasUpdate) set({ updateInfo: info });
      });

      if (pathStatus.found) {
        const ok = await get().loadCatalog(false);
        if (ok) {
          setTimeout(() => {
            if (get().screen === 'SPLASH') set({ screen: 'HOME' });
          }, 220);
        }
      } else if (settings.remoteOnlyMode) {
        setTimeout(() => {
          if (get().screen === 'SPLASH') set({ screen: 'HOME' });
        }, 220);
      }
    },

    setScreen: (screen) => {
      audioEngine.play('tick');
      if (get().screen === 'HISTORY' && screen !== 'HISTORY') {
        set({ history: null }); // Free lazy-loaded history RAM on exit
      }
      set({ screen });
    },

    toggleCompareMode: () => {
      audioEngine.play('tick');
      set((s) => ({ compareMode: s.compareMode === 'HOVER' ? 'BEST' : 'HOVER' }));
    },

    pushToast,
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    patchSettings: async (patch) => {
      const updated = await window.opdApi.patchSettings(patch);
      if (patch.locale) await i18n.changeLanguage(patch.locale);
      if (patch.muted !== undefined) audioEngine.setMuted(patch.muted);
      controllerSingleton?.setAppSettings(updated);
      set({ settings: updated });
    },

    refreshPathStatus: async () => {
      const pathStatus = await window.opdApi.getSquadPathStatus();
      set({ pathStatus });
    },

    loadCatalog: async (forceRefresh = false) => {
      set({ catalogLoading: true, catalogProgress: 5, catalogError: null });
      const res = await window.opdApi.loadCatalog(forceRefresh);
      if (!res.ok) {
        set({
          catalogLoading: false,
          catalogProgress: 0,
          catalogError: { code: res.code, message: res.message },
        });
        return false;
      }
      const cat = res.catalog;
      const latestStatus = await window.opdApi.getSquadPathStatus().catch(() => get().pathStatus);
      const sig = latestStatus?.found
        ? `${latestStatus.baseFileName ?? ''}:${latestStatus.baseFileMtimeMs ?? 0}`
        : `${cat.baseFileName}:0`;
      const playerMap = new Map(cat.players.map((p) => [p.playerId, p]));
      const clubMap = new Map(cat.clubs.map((c) => [c.teamId, c]));
      const managerMap = new Map(cat.managers.map((m) => [m.managerId, m]));
      controllerSingleton?.setCatalog(cat);
      set({
        catalog: cat,
        pathStatus: latestStatus ?? get().pathStatus,
        loadedBaseSignature: sig,
        playerMap,
        clubMap,
        managerMap,
        catalogLoading: false,
        catalogProgress: 100,
        catalogError: null,
      });
      return true;
    },

    pickSettingsFolder: async () => {
      const picked = await window.opdApi.pickSettingsFolder();
      if (!picked) return;
      await get().patchSettings({ customSettingsDir: picked });
      await get().refreshPathStatus();
      if (get().pathStatus?.found) {
        const ok = await get().loadCatalog(false);
        if (ok && get().screen === 'SPLASH') set({ screen: 'HOME' });
      }
    },

    pickBaseSquadFile: async () => {
      const picked = await window.opdApi.pickBaseSquadFile();
      if (!picked) return;
      await get().patchSettings({ customBaseSquadPath: picked });
      await get().refreshPathStatus();
      if (get().pathStatus?.found) {
        const ok = await get().loadCatalog(true);
        if (ok && get().screen === 'SPLASH') set({ screen: 'HOME' });
      }
    },

    enableRemoteOnlyAndEnter: async () => {
      await get().patchSettings({ remoteOnlyMode: true });
      set({ screen: 'HOME' });
    },

    createOnlineRoom: async () => {
      audioEngine.play('confirm');
      set({ natWarning: false });
      const code = await controllerSingleton?.createOnlineRoom();
      if (code) {
        set({ screen: 'LOBBY' });
      }
    },

    joinOnlineRoom: async (code) => {
      audioEngine.play('confirm');
      set({ natWarning: false });
      await controllerSingleton?.joinOnlineRoom(code);
      set({ screen: 'LOBBY' });
    },

    resumeSavedSession: async (saved) => {
      audioEngine.play('confirm');
      const code = await controllerSingleton?.resumeOnlineRoomAsHost(saved);
      if (code) {
        set({ screen: screenForPhase(saved.phase) });
      }
    },

    discardSavedSession: async (roomCode) => {
      await window.opdApi.deleteSessionSnapshot(roomCode);
      set((s) => ({ savedSessions: s.savedSessions.filter((x) => x.roomCode !== roomCode) }));
    },

    startLocalSession: (mode, names) => {
      audioEngine.play('confirm');
      controllerSingleton?.createLocalSession(mode, names);
    },

    leaveRoomToHome: async () => {
      audioEngine.play('back');
      await controllerSingleton?.leaveRoom();
      const savedSessions = await window.opdApi.listSavedSessions();
      set({ screen: 'HOME', savedSessions, natWarning: false });
    },

    loadHistory: async () => {
      const history = await window.opdApi.loadHistory();
      set({ history });
    },

    unloadHistory: () => set({ history: null }),

    deleteHistoryEntry: async (id) => {
      const next = await window.opdApi.deleteHistoryEntry(id);
      set({ history: next });
    },

    clearHistory: async () => {
      await window.opdApi.clearHistory();
      set({ history: { schemaVersion: 1, entries: [] } });
    },

    refreshCleanableFiles: async () => {
      const cleanableFiles = await window.opdApi.listCleanableSquads();
      set({ cleanableFiles });
    },

    cleanSelectedFiles: async (names) => {
      const results = await window.opdApi.cleanSquads(names);
      const deletedCount = results.filter((r) => r.deleted).length;
      const failed = results.filter((r) => !r.deleted);
      if (deletedCount > 0) {
        audioEngine.play('confirm');
        pushToast('success', `${i18n.t('clean.deletedOk')}: ${deletedCount}`);
      }
      for (const f of failed) {
        pushToast('error', `${f.fileName}: ${f.message ?? i18n.t('clean.deleteFailed')}`);
      }
      await get().refreshCleanableFiles();
    },

    acceptHandover: () => {
      set({ handoverPrompt: null });
      controllerSingleton?.respondToHandover(true);
      audioEngine.play('confirm');
    },

    declineHandover: () => {
      set({ handoverPrompt: null });
      controllerSingleton?.respondToHandover(false);
    },

    resolveConflictOverwrite: async () => {
      const c = get().conflictPrompt;
      if (!c) return;
      set({ conflictPrompt: null });
      await controllerSingleton?.resolveSquadConflictOverwrite(c);
    },

    dismissConflict: () => set({ conflictPrompt: null }),
    dismissCloseConfirm: () => set({ closeConfirmOpen: false }),
    confirmCloseApp: async () => {
      const rs = get().roomState;
      if (rs && rs.phase !== 'FINISHED') {
        await window.opdApi.saveSessionSnapshot(rs);
      }
      await window.opdApi.confirmWindowClose();
    },

    toggleMute: async () => {
      const next = !(get().settings?.muted ?? false);
      await get().patchSettings({ muted: next });
      if (!next) audioEngine.play('tick');
    },

    toggleLocale: async () => {
      const next = get().settings?.locale === 'tr' ? 'en' : 'tr';
      await get().patchSettings({ locale: next });
      audioEngine.play('tick');
    },
  };
});

export function updateRoomSettings(settings: RoomSettings): void {
  controllerSingleton?.updateSettings(settings);
}
