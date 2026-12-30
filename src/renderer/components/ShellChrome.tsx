import { useTranslation } from 'react-i18next';
import {
  ArrowUpCircle,
  Settings,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAppStore, type AppScreen } from '../store/useAppStore';

export function TitleBar({ onOpenRename }: { onOpenRename: () => void }) {
  const { t } = useTranslation();
  const screen = useAppStore((s) => s.screen);
  const setScreen = useAppStore((s) => s.setScreen);
  const settings = useAppStore((s) => s.settings);
  const roomState = useAppStore((s) => s.roomState);
  const updateInfo = useAppStore((s) => s.updateInfo);
  const toggleMute = useAppStore((s) => s.toggleMute);
  const toggleLocale = useAppStore((s) => s.toggleLocale);

  const isMac = window.opdApi.platform === 'darwin';
  const isWin = window.opdApi.platform === 'win32';
  const gp = settings?.gamepadStyle ?? 'PS';

  const tabs: { id: AppScreen; label: string; enabled: boolean }[] = roomState
    ? [
        { id: 'LOBBY', label: t('nav.lobby'), enabled: true },
        { id: 'DRAFT', label: t('nav.draft'), enabled: roomState.phase !== 'LOBBY' && roomState.phase !== 'TEAM_SELECT' },
        ...(roomState.settings.enablePesTrade && roomState.playMode !== 'LOCAL_SOLO'
          ? [{ id: 'TRADE' as AppScreen, label: t('nav.trade'), enabled: Boolean(roomState.trade) }]
          : []),
        { id: 'SYNC', label: t('nav.sync'), enabled: Boolean(roomState.syncMeta) || roomState.phase === 'EXPORTING' || roomState.phase === 'SYNCING_SQUAD' },
        ...(roomState.playMode !== 'LOCAL_SOLO'
          ? [{ id: 'TOURNAMENT' as AppScreen, label: t('nav.tournament'), enabled: Boolean(roomState.tournament) }]
          : []),
      ]
    : [
        { id: 'HOME', label: t('nav.home'), enabled: true },
        { id: 'HISTORY', label: t('nav.history'), enabled: true },
        { id: 'CLEAN', label: t('nav.clean'), enabled: true },
      ];

  return (
    <header
      className="app-drag flex h-[52px] w-full shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#080A0D]/95 px-4"
      style={{
        paddingLeft: isMac ? '82px' : '16px',
        paddingRight: isWin ? '146px' : '16px',
      }}
    >
      {/* Left Brand Mark */}
      <button
        type="button"
        onClick={() => setScreen('HOME')}
        className="app-no-drag flex items-center gap-2.5 text-left focus:outline-none"
      >
        <div className="chamfer-badge flex h-7 items-center bg-[#B8FF2C] px-2.5 font-display text-[17px] font-extrabold italic tracking-tight text-[#080A0D]">
          OPD
        </div>
        <div className="hidden leading-none sm:block">
          <div className="font-display text-[16px] font-extrabold tracking-wide text-[#F4F6F8]">
            {t('app.name')}
          </div>
          <div className="text-[9px] font-medium tracking-[0.22em] text-[#98A2B3]">
            {t('app.subtitle')}
          </div>
        </div>
      </button>

      {/* Center Console Tabs */}
      {screen !== 'SPLASH' && (
        <nav className="app-no-drag flex h-full items-center gap-1">
          <span className="mr-1 hidden border border-white/15 bg-white/[0.04] px-1.5 py-0.5 font-display text-[10px] font-bold text-[#98A2B3] md:inline">
            {gp === 'PS' ? 'L1' : 'LB'}
          </span>
          {tabs.map((tab) => {
            const active = screen === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={!tab.enabled}
                onClick={() => tab.enabled && setScreen(tab.id)}
                className={`relative flex h-full items-center px-3 font-display text-[15px] font-bold uppercase tracking-wider transition-colors ${
                  active
                    ? 'text-[#F4F6F8]'
                    : tab.enabled
                      ? 'text-[#98A2B3] hover:text-white'
                      : 'cursor-not-allowed text-white/20'
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute right-1.5 bottom-0 left-1.5 h-[2px] bg-[#B8FF2C]" />
                )}
              </button>
            );
          })}
          <span className="ml-1 hidden border border-white/15 bg-white/[0.04] px-1.5 py-0.5 font-display text-[10px] font-bold text-[#98A2B3] md:inline">
            {gp === 'PS' ? 'R1' : 'RB'}
          </span>
        </nav>
      )}

      {/* Right Status Controls */}
      <div className="app-no-drag flex items-center gap-2">
        {updateInfo?.hasUpdate && updateInfo.releaseUrl && (
          <button
            type="button"
            onClick={() => void window.opdApi.openExternalUrl(updateInfo.releaseUrl!)}
            className="chamfer-badge flex items-center gap-1 bg-[#B8FF2C] px-2.5 py-1 font-display text-[11px] font-extrabold uppercase tracking-wider text-[#080A0D]"
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            {t('app.updateAvailable', { version: updateInfo.latestVersion })}
          </button>
        )}

        <button
          type="button"
          onClick={onOpenRename}
          title={t('welcome.renameTitle')}
          className="app-no-drag hidden max-w-[140px] truncate rounded-[3px] border border-white/10 bg-[#101419] px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#F4F6F8] transition-colors hover:border-[#B8FF2C] lg:block"
        >
          {settings?.eaId ?? 'Player'}
        </button>

        <button
          type="button"
          onClick={() => void toggleLocale()}
          className="h-7 border border-white/10 bg-[#101419] px-2 font-display text-[12px] font-bold uppercase tracking-wider text-[#F4F6F8] hover:border-[#B8FF2C]"
        >
          {settings?.locale === 'tr' ? 'TR' : 'EN'}
        </button>

        <button
          type="button"
          onClick={() => void toggleMute()}
          aria-label="Mute"
          className="flex h-7 w-7 items-center justify-center border border-white/10 bg-[#101419] text-[#F4F6F8] hover:border-[#B8FF2C]"
        >
          {settings?.muted ? <VolumeX className="h-3.5 w-3.5 text-[#98A2B3]" /> : <Volume2 className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => setScreen('SETTINGS')}
          aria-label="Settings"
          className={`flex h-7 w-7 items-center justify-center border transition-colors ${
            screen === 'SETTINGS'
              ? 'border-[#B8FF2C] bg-[#B8FF2C] text-[#080A0D]'
              : 'border-white/10 bg-[#101419] text-[#F4F6F8] hover:border-[#B8FF2C]'
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}

export function ControlLegend() {
  const { t } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const screen = useAppStore((s) => s.screen);
  const gp = settings?.gamepadStyle ?? 'PS';

  const items: { key: string; label: string }[] = [
    { key: gp === 'PS' ? '✕' : 'A', label: t('legend.select') },
    { key: gp === 'PS' ? '◯' : 'B', label: t('legend.back') },
    { key: gp === 'PS' ? 'L1 / R1' : 'LB / RB', label: t('legend.switchTab') },
    ...(screen === 'DRAFT'
      ? [
          { key: gp === 'PS' ? '△' : 'Y', label: t('legend.compare') },
          { key: gp === 'PS' ? 'L2 / R2' : 'LT / RT', label: t('legend.spectate') },
        ]
      : []),
    { key: 'M', label: t('legend.mute') },
  ];

  return (
    <footer className="flex h-[34px] w-full shrink-0 items-center justify-between gap-6 border-t border-white/[0.07] bg-[#080A0D] px-5 text-[11px] text-[#98A2B3]">
      <div className="flex shrink-0 items-center gap-3 lg:gap-4">
        {items.map((it) => (
          <div key={it.label} className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-flex min-w-[20px] items-center justify-center border border-white/20 bg-[#171D24] px-1.5 py-0.5 font-display text-[11px] font-bold leading-none text-[#F4F6F8]">
              {it.key}
            </span>
            <span className="font-medium tracking-wide uppercase">{it.label}</span>
          </div>
        ))}
      </div>
      <div className="hidden min-w-0 flex-1 truncate text-right text-[10px] tracking-wide text-[#6E7785] md:block">
        {t('app.unofficialNotice')}
      </div>
    </footer>
  );
}

export function ToastStack() {
  const { t } = useTranslation();
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-5 bottom-12 z-50 flex w-[360px] max-w-[90vw] flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto chamfer-sm flex items-start justify-between gap-3 border px-3.5 py-2.5 text-xs shadow-lg ${
            toast.kind === 'error'
              ? 'border-[#E5484D]/70 bg-[#1E1012] text-[#FFD7D9]'
              : toast.kind === 'warn'
                ? 'border-[#F5A623]/70 bg-[#1F180A] text-[#FFE8BC]'
                : toast.kind === 'success'
                  ? 'border-[#B8FF2C]/70 bg-[#151D0A] text-[#E8FFBA]'
                  : 'border-white/20 bg-[#171D24] text-[#F4F6F8]'
          }`}
        >
          <span className="leading-snug">{toast.text}</span>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label={t('app.dismiss')}
            className="shrink-0 opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const { t } = useTranslation();
  if (!open) return null;

  return (
    <div
      data-gp-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-md rounded-[4px] border border-white/15 bg-[#101419] p-6 shadow-2xl">
        <h2 className="font-display text-2xl font-extrabold uppercase tracking-wide text-[#F4F6F8]">
          {title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#98A2B3]">{description}</p>
        <div className="mt-6 flex justify-end gap-2.5">
          <button
            type="button"
            data-gp-cancel="true"
            onClick={onCancel}
            className="rounded-[3px] border border-white/15 bg-[#171D24] px-4 py-2 font-display text-sm font-bold uppercase tracking-wider text-[#F4F6F8] hover:border-white/40"
          >
            {cancelLabel ?? t('app.cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-[3px] px-5 py-2 font-display text-sm font-extrabold uppercase tracking-wider ${
              danger ? 'bg-[#E5484D] text-white' : 'bg-[#B8FF2C] text-[#080A0D]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
