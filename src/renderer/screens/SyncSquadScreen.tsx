import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  Download,
  HardDriveUpload,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trophy,
  Upload,
} from 'lucide-react';
import { ClubCrest } from '../components/ClubCrest';
import { getRoomController, useAppStore } from '../store/useAppStore';

export function SyncSquadScreen() {
  const { t } = useTranslation();
  const roomState = useAppStore((s) => s.roomState);
  const clubMap = useAppStore((s) => s.clubMap);
  const leaveRoomToHome = useAppStore((s) => s.leaveRoomToHome);

  if (!roomState) return null;
  const ctrl = getRoomController();
  const isHost = ctrl.isLocalHost();
  const meta = roomState.syncMeta;
  const isExporting = roomState.phase === 'EXPORTING';
  const isSolo = roomState.playMode === 'LOCAL_SOLO';
  const allReady =
    Boolean(meta) &&
    roomState.participants.every(
      (p) => p.syncStatus === 'SYNCED' || p.syncStatus === 'SKIPPED_REMOTE',
    );

  return (
    <div className="flex h-full w-full flex-col gap-3 px-6 py-4 lg:px-8">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border border-white/10 bg-[#101419] px-5 py-3">
        <div>
          <h1 className="font-display text-3xl font-extrabold italic uppercase leading-none text-[#F4F6F8]">
            {isSolo ? t('sync.soloSummaryTitle') : t('sync.title')}
          </h1>
          {meta && (
            <div className="mt-1 flex flex-wrap items-center gap-4 text-[11px] font-semibold text-[#98A2B3] tabular-nums">
              <span>
                {t('sync.fileLabel')}: <strong className="text-[#F4F6F8]">{meta.fileName}</strong>
              </span>
              <span>
                {t('sync.inGameName')}: <strong className="text-[#B8FF2C]">{meta.displayName}</strong>
              </span>
              <span className="flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-[#B8FF2C]" />
                {meta.sha256.slice(0, 16)}…
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isHost && !meta && !isExporting && (
            <button
              type="button"
              onClick={() => void ctrl.runHostExport()}
              className="chamfer-sm flex items-center gap-1.5 bg-[#B8FF2C] px-4 py-2 font-display text-sm font-extrabold uppercase text-[#080A0D]"
            >
              <RefreshCw className="h-4 w-4" />
              {t('sync.exportAgain')}
            </button>
          )}
          {meta && (
            <button
              type="button"
              onClick={() => void ctrl.saveExportedSquadManually()}
              className="flex items-center gap-1.5 border border-white/15 bg-[#171D24] px-3 py-2 font-display text-xs font-bold uppercase tracking-wider hover:border-[#B8FF2C]"
            >
              <Download className="h-3.5 w-3.5" />
              {t('sync.manualSave')}
            </button>
          )}
          {!isHost && meta && (
            <button
              type="button"
              onClick={() => void ctrl.importSquadManually()}
              className="flex items-center gap-1.5 border border-white/15 bg-[#171D24] px-3 py-2 font-display text-xs font-bold uppercase tracking-wider hover:border-[#B8FF2C]"
            >
              <Upload className="h-3.5 w-3.5" />
              {t('sync.manualImport')}
            </button>
          )}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-12 gap-4">
        {/* Left: Sync Progress Table */}
        <div className="chamfer-sm col-span-12 flex min-h-0 flex-col border border-white/10 bg-[#101419] p-4 lg:col-span-6">
          {isExporting ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="h-10 w-10 animate-spin text-[#B8FF2C]" />
              <div className="font-display text-xl font-extrabold uppercase">{t('sync.exporting')}</div>
            </div>
          ) : (
            <div className="opd-scroll flex flex-1 flex-col gap-2 pr-1">
              {roomState.participants.map((p) => {
                const statusColor =
                  p.syncStatus === 'SYNCED'
                    ? 'text-[#B8FF2C]'
                    : p.syncStatus === 'FAILED' || p.syncStatus === 'CONFLICT'
                      ? 'text-[#E5484D]'
                      : p.syncStatus === 'SKIPPED_REMOTE'
                        ? 'text-[#98A2B3]'
                        : 'text-[#F5A623]';
                return (
                  <div
                    key={p.id}
                    className="border border-white/10 bg-[#0B0F14] px-3.5 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <ClubCrest club={p.clubId ? clubMap.get(p.clubId) : undefined} size={28} />
                        <div>
                          <div className="font-display text-lg font-extrabold uppercase leading-none">
                            {p.name}
                          </div>
                          <div className="text-[10px] uppercase tracking-wider text-[#98A2B3]">
                            {p.clubId ? clubMap.get(p.clubId)?.name : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`font-display text-sm font-extrabold uppercase tabular-nums ${statusColor}`}>
                          {p.syncStatus === 'TRANSFERRING'
                            ? t('sync.status.TRANSFERRING', { pct: p.syncProgress })
                            : t(`sync.status.${p.syncStatus}`)}
                        </span>
                        {p.syncStatus === 'SYNCED' && <CheckCircle2 className="h-4 w-4 text-[#B8FF2C]" />}
                        {isHost && p.syncStatus === 'FAILED' && (
                          <button
                            type="button"
                            onClick={() => void ctrl.retrySendToPeer(p.id)}
                            className="border border-[#F5A623]/60 px-2 py-0.5 font-display text-[10px] font-bold uppercase text-[#F5A623]"
                          >
                            {t('sync.retrySend')}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mt-2 h-1 w-full bg-white/[0.08]">
                      <div
                        className={`h-full transition-[width] duration-200 ${
                          p.syncStatus === 'SYNCED'
                            ? 'bg-[#B8FF2C]'
                            : p.syncStatus === 'FAILED'
                              ? 'bg-[#E5484D]'
                              : 'bg-[#F5A623]'
                        }`}
                        style={{ width: `${p.syncProgress}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {isHost && meta && (
            <div className="mt-4 flex shrink-0 justify-end">
              {isSolo ? (
                <button
                  type="button"
                  onClick={() => void leaveRoomToHome()}
                  className="chamfer-sm bg-[#B8FF2C] px-6 py-2.5 font-display text-base font-extrabold uppercase tracking-wider text-[#080A0D]"
                >
                  {t('sync.finishSolo')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => ctrl.startTournament()}
                  className={`chamfer-sm flex items-center gap-2 px-6 py-2.5 font-display text-base font-extrabold italic uppercase tracking-wider ${
                    allReady
                      ? 'bg-[#B8FF2C] text-[#080A0D]'
                      : 'border border-[#B8FF2C]/50 bg-[#1B2410] text-[#B8FF2C]'
                  }`}
                >
                  <Trophy className="h-4 w-4" />
                  {t('sync.proceedTournament')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right: Step-by-Step EA SPORTS FC 27 In-Game Guide */}
        <div className="chamfer-sm col-span-12 flex flex-col justify-between border border-white/10 bg-[#101419] p-5 lg:col-span-6">
          <div>
            <div className="mb-3 flex items-center gap-2 text-[#B8FF2C]">
              <HardDriveUpload className="h-5 w-5" />
              <h2 className="font-display text-xl font-extrabold uppercase tracking-wide">
                {t('sync.guideTitle')}
              </h2>
            </div>

            <div className="flex flex-col gap-3">
              {[
                t('sync.guideStep1', { name: meta?.displayName ?? 'OPD_XX' }),
                t('sync.guideStep2'),
                t('sync.guideStep3'),
                t('sync.guideStep4'),
              ].map((step, i) => (
                <div
                  key={i}
                  className="flex items-start gap-3 border-l-2 border-[#B8FF2C] bg-[#0B0F14] px-3.5 py-3"
                >
                  <span className="font-display text-2xl font-extrabold leading-none text-[#B8FF2C] tabular-nums">
                    0{i + 1}
                  </span>
                  <p className="text-sm leading-snug text-[#E1E6EC]">{step}</p>
                </div>
              ))}
            </div>
          </div>

          {isSolo && (
            <div className="mt-4 border border-[#B8FF2C]/30 bg-[#151D0A] p-3 text-xs text-[#E8FFBA]">
              {t('sync.soloSummaryDesc')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
