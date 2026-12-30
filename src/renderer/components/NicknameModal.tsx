import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UserCheck } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { useAppStore } from '../store/useAppStore';

interface NicknameModalProps {
  open: boolean;
  isFirstRun: boolean;
  onClose?: () => void;
}

export function NicknameModal({ open, isFirstRun, onClose }: NicknameModalProps) {
  const { t } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const patchSettings = useAppStore((s) => s.patchSettings);
  const [name, setName] = useState(
    settings?.hasSetNickname ? (settings.eaId ?? '') : '',
  );

  useEffect(() => {
    if (open) {
      setName(settings?.hasSetNickname ? (settings.eaId ?? '') : '');
    }
  }, [open, settings?.hasSetNickname, settings?.eaId]);

  if (!open || !settings) return null;

  const submit = async (): Promise<void> => {
    const cleaned = name.trim().slice(0, 24);
    if (!cleaned) return;
    await patchSettings({ eaId: cleaned, hasSetNickname: true });
    audioEngine.play('confirm');
    onClose?.();
  };

  return (
    <div
      data-gp-modal="true"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#05070A]/90 p-4"
    >
      <div className="w-full max-w-md rounded-[4px] border border-white/15 bg-[#101419] p-7 shadow-2xl">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[3px] bg-[#B8FF2C] text-[#080A0D]">
            <UserCheck className="h-5 w-5" strokeWidth={2.2} />
          </div>
          <div>
            <h2 className="font-display text-3xl font-extrabold uppercase leading-none tracking-wide text-[#F4F6F8]">
              {isFirstRun ? t('welcome.title') : t('welcome.renameTitle')}
            </h2>
          </div>
        </div>
        <p className="mb-5 text-sm leading-relaxed text-[#98A2B3]">{t('welcome.subtitle')}</p>

        <input
          autoFocus
          type="text"
          maxLength={24}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
            if (e.key === 'Escape' && !isFirstRun) onClose?.();
          }}
          placeholder={t('welcome.placeholder')}
          className="h-12 w-full rounded-[3px] border border-white/20 bg-[#080A0D] px-4 font-display text-2xl font-bold tracking-wide text-[#F4F6F8] placeholder:text-white/25 focus:border-[#B8FF2C] focus:outline-none"
        />

        <div className="mt-6 flex justify-end gap-2.5">
          {!isFirstRun && (
            <button
              type="button"
              data-gp-cancel="true"
              onClick={onClose}
              className="rounded-[3px] border border-white/15 bg-[#171D24] px-4 py-2.5 font-display text-sm font-bold uppercase tracking-wider text-[#F4F6F8] hover:border-white/40"
            >
              {t('app.cancel')}
            </button>
          )}
          <button
            type="button"
            disabled={!name.trim()}
            onClick={() => void submit()}
            className="rounded-[3px] bg-[#B8FF2C] px-7 py-2.5 font-display text-base font-extrabold uppercase tracking-wider text-[#080A0D] transition-colors hover:bg-[#ccff66] disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/30"
          >
            {isFirstRun ? t('welcome.confirm') : t('app.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
