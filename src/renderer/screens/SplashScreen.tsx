import { useTranslation } from 'react-i18next';
import { FolderOpen, FileCode2, Globe, ArrowRight } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export function SplashScreen() {
  const { t } = useTranslation();
  const pathStatus = useAppStore((s) => s.pathStatus);
  const catalogLoading = useAppStore((s) => s.catalogLoading);
  const catalogProgress = useAppStore((s) => s.catalogProgress);
  const catalogError = useAppStore((s) => s.catalogError);
  const pickSettingsFolder = useAppStore((s) => s.pickSettingsFolder);
  const pickBaseSquadFile = useAppStore((s) => s.pickBaseSquadFile);
  const enableRemoteOnlyAndEnter = useAppStore((s) => s.enableRemoteOnlyAndEnter);
  const setScreen = useAppStore((s) => s.setScreen);

  const needsSetup = !catalogLoading && (catalogError !== null || (pathStatus !== null && !pathStatus.found));

  return (
    <div className="stadium-canvas flex h-full w-full flex-col items-center justify-center px-8">
      <div className="w-full max-w-xl">
        {/* Sharp Emblem */}
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="chamfer-badge mb-3 inline-flex bg-[#B8FF2C] px-4 py-1 font-display text-sm font-extrabold tracking-[0.28em] text-[#080A0D]">
            {t('app.subtitle')}
          </div>
          <h1 className="font-display text-6xl font-extrabold italic leading-none tracking-tight text-[#F4F6F8] sm:text-7xl">
            {t('app.name')}
          </h1>
          <div className="mt-4 h-[2px] w-24 bg-[#B8FF2C]" />
        </div>

        {!needsSetup ? (
          <div className="chamfer-sm border border-white/10 bg-[#101419] p-6">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-widest text-[#98A2B3]">
              <span>
                {catalogLoading
                  ? t('splash.readingCatalog')
                  : pathStatus?.found
                    ? t('splash.ready')
                    : t('splash.checkingPaths')}
              </span>
              <span className="font-display text-sm font-extrabold text-[#B8FF2C] tabular-nums">
                {catalogProgress}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden bg-white/[0.08]">
              <div
                className="h-full bg-[#B8FF2C] transition-[width] duration-200"
                style={{ width: `${Math.max(8, catalogProgress)}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="chamfer-md border border-[#F5A623]/40 bg-[#101419] p-6">
            <h2 className="font-display text-2xl font-extrabold uppercase tracking-wide text-[#F4F6F8]">
              {catalogError
                ? t(`errors.${catalogError.code}`, { defaultValue: catalogError.message })
                : pathStatus?.errorCode
                  ? t(`errors.${pathStatus.errorCode}`, { defaultValue: t('splash.pathMissingTitle') })
                  : t('splash.pathMissingTitle')}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#98A2B3]">
              {t('splash.pathMissingDesc')}
            </p>
            <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void pickSettingsFolder()}
                className="chamfer-sm flex items-center justify-center gap-2 bg-[#B8FF2C] px-4 py-3 font-display text-sm font-extrabold uppercase tracking-wider text-[#080A0D] hover:bg-[#c8ff57]"
              >
                <FolderOpen className="h-4 w-4" />
                {t('splash.selectFolder')}
              </button>
              <button
                type="button"
                onClick={() => void pickBaseSquadFile()}
                className="chamfer-sm flex items-center justify-center gap-2 border border-white/15 bg-[#171D24] px-4 py-3 font-display text-sm font-bold uppercase tracking-wider text-[#F4F6F8] hover:border-[#B8FF2C]"
              >
                <FileCode2 className="h-4 w-4" />
                {t('splash.selectBaseFile')}
              </button>
              <button
                type="button"
                onClick={() => void enableRemoteOnlyAndEnter()}
                className="chamfer-sm flex items-center justify-center gap-2 border border-white/15 bg-[#171D24] px-4 py-2.5 font-display text-xs font-bold uppercase tracking-wider text-[#C6D0DC] hover:border-white/40"
              >
                <Globe className="h-3.5 w-3.5" />
                {t('splash.continueRemote')}
              </button>
              <button
                type="button"
                onClick={() => setScreen('HOME')}
                className="chamfer-sm flex items-center justify-center gap-2 border border-white/10 bg-transparent px-4 py-2.5 font-display text-xs font-bold uppercase tracking-wider text-[#98A2B3] hover:text-white"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                {t('splash.skipToHome')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
