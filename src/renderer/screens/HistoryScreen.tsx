import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { History, Trash2, Trophy } from 'lucide-react';
import { computeHeadToHead } from '../../shared/bracketEngine';
import { ConfirmModal } from '../components/ShellChrome';
import { useAppStore } from '../store/useAppStore';

export function HistoryScreen() {
  const { t } = useTranslation();
  const history = useAppStore((s) => s.history);
  const settings = useAppStore((s) => s.settings);
  const loadHistory = useAppStore((s) => s.loadHistory);
  const unloadHistory = useAppStore((s) => s.unloadHistory);
  const deleteHistoryEntry = useAppStore((s) => s.deleteHistoryEntry);
  const clearHistory = useAppStore((s) => s.clearHistory);

  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    void loadHistory();
    return () => unloadHistory(); // Lazy RAM release on unmount
  }, []);

  const h2h = useMemo(() => {
    if (!history) return [];
    return computeHeadToHead(history.entries, settings?.eaId ?? 'Player');
  }, [history, settings?.eaId]);

  const entries = history?.entries ?? [];

  return (
    <div className="flex h-full w-full flex-col gap-3 px-6 py-4 lg:px-8">
      <div className="flex shrink-0 items-center justify-between border border-white/10 bg-[#101419] px-5 py-3">
        <div className="flex items-center gap-3">
          <History className="h-5 w-5 text-[#B8FF2C]" />
          <h1 className="font-display text-3xl font-extrabold italic uppercase">
            {t('history.title')}
          </h1>
        </div>
        {entries.length > 0 && (
          <button
            type="button"
            onClick={() => setConfirmClearAll(true)}
            className="flex items-center gap-1.5 border border-[#E5484D]/50 bg-[#1F1012] px-3.5 py-1.5 font-display text-xs font-bold uppercase text-[#FFD7D9] hover:border-[#E5484D]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('app.clearAll')}
          </button>
        )}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-12 gap-4">
        {/* Sessions List */}
        <div className="chamfer-sm col-span-12 flex min-h-0 flex-col border border-white/10 bg-[#101419] p-4 lg:col-span-8">
          {entries.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-[#98A2B3]">
              {t('history.empty')}
            </div>
          ) : (
            <div className="opd-scroll flex flex-1 flex-col gap-2 pr-1">
              {entries.map((entry) => {
                const champ = entry.participants.find((p) => p.id === entry.tournament.championId);
                return (
                  <div
                    key={entry.id}
                    className="border border-white/10 bg-[#0B0F14] px-4 py-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span className="chamfer-badge bg-[#171D24] px-2 py-0.5 font-display text-[11px] font-bold uppercase text-[#B8FF2C]">
                          {entry.gameMode}
                        </span>
                        <span className="text-xs text-[#98A2B3] tabular-nums">
                          {new Date(entry.createdAt).toLocaleString()}
                        </span>
                        {champ && (
                          <span className="flex items-center gap-1 font-display text-sm font-extrabold uppercase text-[#F4D980]">
                            <Trophy className="h-3.5 w-3.5" />
                            {champ.name}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(entry.id)}
                        className="text-xs text-[#98A2B3] hover:text-[#E5484D]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs text-[#C6D0DC]">
                      {entry.participants.map((p) => (
                        <span
                          key={p.id}
                          className="border border-white/[0.08] bg-[#101419] px-2 py-0.5 tabular-nums"
                        >
                          {p.name} · {p.clubName} ({p.avgOverall})
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* H2H Stats */}
        <div className="chamfer-sm col-span-12 flex min-h-0 flex-col border border-white/10 bg-[#101419] p-4 lg:col-span-4">
          <h2 className="mb-3 font-display text-xl font-extrabold uppercase text-[#B8FF2C]">
            {t('history.h2hTitle')}
          </h2>
          {h2h.length === 0 ? (
            <div className="text-xs text-[#98A2B3]">{t('history.noH2h')}</div>
          ) : (
            <div className="opd-scroll flex flex-1 flex-col gap-1.5 pr-1">
              {h2h.map((row) => (
                <div
                  key={row.opponentName}
                  className="flex items-center justify-between border border-white/[0.07] bg-[#0B0F14] px-3 py-2 text-xs tabular-nums"
                >
                  <span className="truncate font-bold">{row.opponentName}</span>
                  <div className="flex items-center gap-2 font-display text-sm font-extrabold">
                    <span className="text-[#B8FF2C]">{row.wins}{t('history.wins')}</span>
                    <span className="text-[#98A2B3]">{row.draws}{t('history.draws')}</span>
                    <span className="text-[#E5484D]">{row.losses}{t('history.losses')}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={confirmClearAll}
        title={t('app.clearAll')}
        description={t('history.confirmClearAll')}
        confirmLabel={t('app.clearAll')}
        danger
        onCancel={() => setConfirmClearAll(false)}
        onConfirm={() => {
          void clearHistory();
          setConfirmClearAll(false);
        }}
      />
      <ConfirmModal
        open={confirmDeleteId !== null}
        title={t('history.deleteEntry')}
        description={t('history.confirmDelete')}
        confirmLabel={t('app.remove')}
        danger
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId) void deleteHistoryEntry(confirmDeleteId);
          setConfirmDeleteId(null);
        }}
      />
    </div>
  );
}
