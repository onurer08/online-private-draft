import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GamepadFocusOverlay } from './components/GamepadFocusOverlay';
import { NicknameModal } from './components/NicknameModal';
import { ConfirmModal, ControlLegend, TitleBar, ToastStack } from './components/ShellChrome';
import { useGamepad, type GamepadAction } from './hooks/useGamepad';
import {
  focusBestElementInScope,
  handleSpatialGamepadAction,
  installPointerClearListener,
} from './hooks/useSpatialGamepad';
import { HomeScreen } from './screens/HomeScreen';
import { SplashScreen } from './screens/SplashScreen';
import { useAppStore, type AppScreen } from './store/useAppStore';

// Lazy-loaded secondary screens to minimize initial startup parse time & idle memory
const CleanSquadsScreen = lazy(() =>
  import('./screens/CleanSquadsScreen').then((m) => ({ default: m.CleanSquadsScreen })),
);
const DraftScreen = lazy(() =>
  import('./screens/DraftScreen').then((m) => ({ default: m.DraftScreen })),
);
const HistoryScreen = lazy(() =>
  import('./screens/HistoryScreen').then((m) => ({ default: m.HistoryScreen })),
);
const LobbyScreen = lazy(() =>
  import('./screens/LobbyScreen').then((m) => ({ default: m.LobbyScreen })),
);
const PesTradeScreen = lazy(() =>
  import('./screens/PesTradeScreen').then((m) => ({ default: m.PesTradeScreen })),
);
const SettingsScreen = lazy(() =>
  import('./screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen })),
);
const SyncSquadScreen = lazy(() =>
  import('./screens/SyncSquadScreen').then((m) => ({ default: m.SyncSquadScreen })),
);
const TournamentScreen = lazy(() =>
  import('./screens/TournamentScreen').then((m) => ({ default: m.TournamentScreen })),
);

export function App() {
  const { t } = useTranslation();
  const boot = useAppStore((s) => s.boot);
  const screen = useAppStore((s) => s.screen);
  const setScreen = useAppStore((s) => s.setScreen);
  const settings = useAppStore((s) => s.settings);
  const windowFocused = useAppStore((s) => s.windowFocused);
  const toggleMute = useAppStore((s) => s.toggleMute);
  const toggleCompareMode = useAppStore((s) => s.toggleCompareMode);
  const roomState = useAppStore((s) => s.roomState);
  const conflictPrompt = useAppStore((s) => s.conflictPrompt);
  const resolveConflictOverwrite = useAppStore((s) => s.resolveConflictOverwrite);
  const dismissConflict = useAppStore((s) => s.dismissConflict);
  const handoverPrompt = useAppStore((s) => s.handoverPrompt);
  const acceptHandover = useAppStore((s) => s.acceptHandover);
  const declineHandover = useAppStore((s) => s.declineHandover);
  const closeConfirmOpen = useAppStore((s) => s.closeConfirmOpen);
  const dismissCloseConfirm = useAppStore((s) => s.dismissCloseConfirm);
  const confirmCloseApp = useAppStore((s) => s.confirmCloseApp);

  const [renameOpen, setRenameOpen] = useState(false);

  useEffect(() => {
    void boot();
    installPointerClearListener();
  }, [boot]);

  const cycleTab = useCallback(
    (dir: -1 | 1): void => {
      const available: AppScreen[] = roomState
        ? (['LOBBY', 'DRAFT', 'TRADE', 'SYNC', 'TOURNAMENT'].filter((s) => {
            if (s === 'DRAFT') return roomState.phase !== 'LOBBY' && roomState.phase !== 'TEAM_SELECT';
            if (s === 'TRADE') return Boolean(roomState.trade);
            if (s === 'SYNC') return Boolean(roomState.syncMeta);
            if (s === 'TOURNAMENT') return Boolean(roomState.tournament);
            return true;
          }) as AppScreen[])
        : ['HOME', 'HISTORY', 'CLEAN'];
      if (available.length === 0) return;
      const idx = available.indexOf(screen);
      const nextIdx = (idx + dir + available.length) % available.length;
      const next = available[nextIdx];
      if (next) setScreen(next);
    },
    [roomState, screen, setScreen],
  );

  // Trade shortcut combos active in BOTH Online rooms AND Local Hotseat!
  const comboModeActive =
    screen === 'TRADE' &&
    roomState?.trade?.subPhase === 'SELECTING';

  // Global keyboard shortcuts (disabled while typing inside inputs or during Trade shortcut input)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (comboModeActive) return;
      const tag = (document.activeElement?.tagName ?? '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      if (k === 'm') void toggleMute();
      else if (k === 'c' && screen === 'DRAFT') toggleCompareMode();
      else if (k === 'q') cycleTab(-1);
      else if (k === 'e') cycleTab(1);
      else if (k === 'escape' && (screen === 'SETTINGS' || screen === 'HISTORY' || screen === 'CLEAN')) {
        setScreen(roomState ? 'LOBBY' : 'HOME');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [comboModeActive, cycleTab, roomState, screen, setScreen, toggleCompareMode, toggleMute]);

  // Universal full-app Gamepad polling (paused on blur / Alt+Tab and zero-CPU when disconnected)
  useGamepad(
    windowFocused && screen !== 'SPLASH',
    (action: GamepadAction) => {
      const ev = new CustomEvent('opd:gamepad', { detail: action, cancelable: true });
      window.dispatchEvent(ev);
      if (ev.defaultPrevented) return;

      if (action === 'L1') {
        cycleTab(-1);
        return;
      }
      if (action === 'R1') {
        cycleTab(1);
        return;
      }
      if (action === 'COMPARE' && screen === 'DRAFT') {
        toggleCompareMode();
        return;
      }

      handleSpatialGamepadAction(action, () => {
        if (screen === 'SETTINGS' || screen === 'HISTORY' || screen === 'CLEAN') {
          setScreen(roomState ? 'LOBBY' : 'HOME');
        }
      });
    },
    comboModeActive,
    (comboId: string) => {
      window.dispatchEvent(new CustomEvent('opd:gamepad-combo', { detail: comboId }));
    },
  );

  const showFirstRunNickname =
    screen !== 'SPLASH' && settings !== null && !settings.hasSetNickname;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      focusBestElementInScope();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [
    screen,
    roomState?.phase,
    roomState?.trade?.subPhase,
    roomState?.trade?.selectionStep,
    renameOpen,
    showFirstRunNickname,
    conflictPrompt,
    handoverPrompt,
    closeConfirmOpen,
  ]);

  const renderScreen = () => {
    switch (screen) {
      case 'SPLASH':
        return <SplashScreen />;
      case 'HOME':
        return <HomeScreen />;
      case 'LOBBY':
        return <LobbyScreen />;
      case 'DRAFT':
        return <DraftScreen />;
      case 'TRADE':
        return <PesTradeScreen />;
      case 'SYNC':
        return <SyncSquadScreen />;
      case 'TOURNAMENT':
        return <TournamentScreen />;
      case 'HISTORY':
        return <HistoryScreen />;
      case 'CLEAN':
        return <CleanSquadsScreen />;
      case 'SETTINGS':
        return <SettingsScreen />;
    }
  };

  return (
    <ErrorBoundary onGoHome={() => setScreen('HOME')}>
      <div
        className={`stadium-canvas flex h-screen w-screen flex-col overflow-hidden text-[#F4F6F8] ${
          !windowFocused ? 'opd-low-load' : ''
        }`}
      >
        <TitleBar onOpenRename={() => setRenameOpen(true)} />
        <main className="min-h-0 flex-1 overflow-hidden">
          <Suspense fallback={null}>{renderScreen()}</Suspense>
        </main>
        <ControlLegend />
        <ToastStack />

        <NicknameModal
          open={showFirstRunNickname || renameOpen}
          isFirstRun={showFirstRunNickname}
          onClose={() => setRenameOpen(false)}
        />

        <ConfirmModal
          open={conflictPrompt !== null}
          title={t('sync.conflictTitle')}
          description={t('sync.conflictDesc', { fileName: conflictPrompt?.fileName ?? '' })}
          confirmLabel={t('sync.conflictOverwrite')}
          danger
          onCancel={dismissConflict}
          onConfirm={() => void resolveConflictOverwrite()}
        />

        <ConfirmModal
          open={handoverPrompt !== null}
          title={t('lobby.handoverTitle')}
          description={t('lobby.handoverDesc', { name: handoverPrompt?.fromHostName ?? 'Host' })}
          confirmLabel={t('lobby.handoverAccept')}
          cancelLabel={t('lobby.handoverDecline')}
          onCancel={declineHandover}
          onConfirm={acceptHandover}
        />

        <ConfirmModal
          open={closeConfirmOpen}
          title={t('modals.closeTitle')}
          description={t('modals.closeDesc')}
          confirmLabel={t('modals.closeConfirm')}
          danger
          onCancel={dismissCloseConfirm}
          onConfirm={() => void confirmCloseApp()}
        />

        <GamepadFocusOverlay />
      </div>
    </ErrorBoundary>
  );
}
