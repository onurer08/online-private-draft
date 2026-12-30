import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { ConfirmModal } from '../components/ShellChrome';
import { useAppStore } from '../store/useAppStore';

export function CleanSquadsScreen() {
  const { t } = useTranslation();
  const files = useAppStore((s) => s.cleanableFiles);
  const refresh = useAppStore((s) => s.refreshCleanableFiles);
  const cleanSelected = useAppStore((s) => s.cleanSelectedFiles);

  const [selected, setSelected] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    setSelected((prev) => prev.filter((name) => files.some((f) => f.fileName === name)));
  }, [files]);

  const toggle = (name: string): void => {
    setSelected((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]));
  };

  return (
    <div className="flex h-full w-full flex-col gap-3 px-6 py-4 lg:px-8">
      <div className="flex shrink-0 items-center justify-between border border-white/10 bg-[#101419] px-5 py-3">
        <div>
          <h1 className="font-display text-3xl font-extrabold italic uppercase">{t('clean.title')}</h1>
          <p className="text-xs text-[#98A2B3]">{t('clean.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refresh()}
            className="flex items-center gap-1.5 border border-white/15 bg-[#171D24] px-3 py-2 font-display text-xs font-bold uppercase hover:border-white/40"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t('clean.refresh')}
          </button>
          <button
            type="button"
            disabled={selected.length === 0}
            onClick={() => setConfirmOpen(true)}
            className={`chamfer-sm flex items-center gap-1.5 px-4 py-2 font-display text-xs font-extrabold uppercase ${
              selected.length > 0
                ? 'bg-[#E5484D] text-white'
                : 'cursor-not-allowed bg-white/10 text-white/30'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('clean.deleteSelected', { count: selected.length })}
          </button>
        </div>
      </div>

      <div className="chamfer-sm flex min-h-0 flex-1 flex-col border border-white/10 bg-[#101419] p-4">
        <div className="mb-3 flex shrink-0 items-center gap-2 border border-[#B8FF2C]/30 bg-[#151D0A] px-3 py-2 text-xs text-[#E8FFBA]">
          <ShieldCheck className="h-4 w-4 text-[#B8FF2C]" />
          <span>{t('clean.subtitle')}</span>
        </div>

        {files.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-[#98A2B3]">
            {t('clean.empty')}
          </div>
        ) : (
          <div className="opd-scroll flex flex-1 flex-col gap-2 pr-1">
            {files.map((f) => {
              const checked = selected.includes(f.fileName);
              return (
                <button
                  key={f.fileName}
                  type="button"
                  onClick={() => toggle(f.fileName)}
                  className={`flex items-center justify-between border px-4 py-3 text-left transition-colors ${
                    checked
                      ? 'border-[#E5484D] bg-[#211013]'
                      : 'border-white/10 bg-[#0B0F14] hover:border-white/30'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`h-4 w-4 border ${
                        checked ? 'border-[#E5484D] bg-[#E5484D]' : 'border-white/30'
                      }`}
                    />
                    <div>
                      <div className="flex items-center gap-2 font-display text-lg font-extrabold tracking-wide">
                        <span>{f.fileName}</span>
                        {f.isActiveSession && (
                          <span className="flex items-center gap-1 bg-[#F5A623] px-1.5 py-0 font-display text-[10px] font-extrabold text-[#080A0D]">
                            <AlertTriangle className="h-3 w-3" />
                            {t('clean.activeWarning')}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#98A2B3] tabular-nums">
                        {new Date(f.modifiedAt).toLocaleString()} · {(f.byteLength / (1024 * 1024)).toFixed(2)} MB
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmOpen}
        title={t('clean.confirmTitle')}
        description={t('clean.confirmDesc', { count: selected.length })}
        confirmLabel={t('app.remove')}
        danger
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          void cleanSelected(selected);
          setSelected([]);
          setConfirmOpen(false);
        }}
      />
    </div>
  );
}
