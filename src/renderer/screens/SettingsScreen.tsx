import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Database,
  FolderOpen,
  Gamepad2,
  HardDrive,
  RefreshCw,
  Settings,
  Trash2,
  Wifi,
} from 'lucide-react';
import { APP_VERSION } from '../../shared/constants';
import { ConfirmModal } from '../components/ShellChrome';
import { useAppStore } from '../store/useAppStore';

export function SettingsScreen() {
  const { t } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const pathStatus = useAppStore((s) => s.pathStatus);
  const patchSettings = useAppStore((s) => s.patchSettings);
  const pickSettingsFolder = useAppStore((s) => s.pickSettingsFolder);
  const pickBaseSquadFile = useAppStore((s) => s.pickBaseSquadFile);
  const loadCatalog = useAppStore((s) => s.loadCatalog);
  const pushToast = useAppStore((s) => s.pushToast);

  const [eaIdInput, setEaIdInput] = useState(settings?.eaId ?? 'Player');
  const [turnUrls, setTurnUrls] = useState(settings?.turnConfig?.urls ?? '');
  const [turnUser, setTurnUser] = useState(settings?.turnConfig?.username ?? '');
  const [turnPass, setTurnPass] = useState(settings?.turnConfig?.credential ?? '');
  const [fc27CacheModalOpen, setFc27CacheModalOpen] = useState(false);

  if (!settings) return null;

  const saveTurn = async (): Promise<void> => {
    if (!turnUrls.trim()) {
      await patchSettings({ turnConfig: null });
    } else {
      await patchSettings({
        turnConfig: { urls: turnUrls.trim(), username: turnUser.trim(), credential: turnPass },
      });
    }
    pushToast('success', t('app.save'));
  };

  return (
    <div className="flex h-full w-full flex-col gap-3 px-6 py-4 lg:px-8">
      <div className="flex shrink-0 items-center gap-3 border border-white/10 bg-[#101419] px-5 py-3">
        <Settings className="h-5 w-5 text-[#B8FF2C]" />
        <h1 className="font-display text-3xl font-extrabold italic uppercase">
          {t('settings.title')}
        </h1>
      </div>

      <div className="opd-scroll grid min-h-0 flex-1 grid-cols-1 gap-4 pr-1 lg:grid-cols-2">
        {/* Profile */}
        <section className="chamfer-sm border border-white/10 bg-[#101419] p-4">
          <div className="mb-3 flex items-center gap-2 font-display text-lg font-extrabold uppercase text-[#B8FF2C]">
            <Gamepad2 className="h-4 w-4" />
            {t('settings.profileSection')}
          </div>
          <div className="flex flex-col gap-3 text-xs">
            <div>
              <label className="mb-1 block text-[#98A2B3]">{t('settings.eaId')}</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={32}
                  value={eaIdInput}
                  onChange={(e) => setEaIdInput(e.target.value)}
                  className="h-9 flex-1 border border-white/15 bg-[#080A0D] px-3 text-sm font-semibold focus:border-[#B8FF2C] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void patchSettings({ eaId: eaIdInput.trim() || 'Player', hasSetNickname: true })}
                  className="rounded-[3px] bg-[#B8FF2C] px-4 font-display text-xs font-extrabold uppercase text-[#080A0D]"
                >
                  {t('app.save')}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[#98A2B3]">{t('settings.language')}</span>
              <div className="flex gap-1">
                {(['en', 'tr'] as const).map((lng) => (
                  <button
                    key={lng}
                    type="button"
                    onClick={() => void patchSettings({ locale: lng })}
                    className={`border px-3 py-1 font-display text-xs font-bold uppercase ${
                      settings.locale === lng
                        ? 'border-[#B8FF2C] bg-[#B8FF2C] text-[#080A0D]'
                        : 'border-white/15 bg-[#080A0D] text-[#98A2B3]'
                    }`}
                  >
                    {lng.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[#98A2B3]">{t('settings.gamepadStyle')}</span>
              <div className="flex gap-1">
                {(['PS', 'XBOX'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => void patchSettings({ gamepadStyle: st })}
                    className={`border px-3 py-1 font-display text-xs font-bold uppercase ${
                      settings.gamepadStyle === st
                        ? 'border-[#B8FF2C] bg-[#B8FF2C] text-[#080A0D]'
                        : 'border-white/15 bg-[#080A0D] text-[#98A2B3]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[#98A2B3]">{t('settings.audioMuted')}</span>
              <button
                type="button"
                onClick={() => void patchSettings({ muted: !settings.muted })}
                className={`border px-3 py-1 font-display text-xs font-bold uppercase ${
                  settings.muted
                    ? 'border-[#E5484D] bg-[#E5484D] text-white'
                    : 'border-white/15 bg-[#080A0D] text-[#98A2B3]'
                }`}
              >
                {settings.muted ? t('app.on') : t('app.off')}
              </button>
            </div>
          </div>
        </section>

        {/* Paths */}
        <section className="chamfer-sm border border-white/10 bg-[#101419] p-4">
          <div className="mb-3 flex items-center gap-2 font-display text-lg font-extrabold uppercase text-[#B8FF2C]">
            <HardDrive className="h-4 w-4" />
            {t('settings.pathsSection')}
          </div>
          <div className="flex flex-col gap-3 text-xs">
            <div>
              <div className="mb-1 text-[#98A2B3]">{t('settings.settingsDir')}</div>
              <div className="flex gap-2">
                <div className="flex-1 truncate border border-white/10 bg-[#080A0D] px-2.5 py-2 text-[#C6D0DC]">
                  {pathStatus?.settingsDir ?? '—'}
                </div>
                <button
                  type="button"
                  onClick={() => void pickSettingsFolder()}
                  className="border border-white/15 bg-[#171D24] px-3 font-display text-xs font-bold uppercase hover:border-[#B8FF2C]"
                >
                  {t('settings.browse')}
                </button>
                <button
                  type="button"
                  onClick={() => void window.opdApi.openSettingsFolder()}
                  className="border border-white/15 bg-[#171D24] px-2.5 hover:border-[#B8FF2C]"
                  title={t('settings.openFolder')}
                >
                  <FolderOpen className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div>
              <div className="mb-1 text-[#98A2B3]">{t('settings.baseSquad')}</div>
              <div className="flex gap-2">
                <div className="flex-1 truncate border border-white/10 bg-[#080A0D] px-2.5 py-2 text-[#C6D0DC]">
                  {pathStatus?.baseFileName ?? '—'}
                </div>
                <button
                  type="button"
                  onClick={() => void pickBaseSquadFile()}
                  className="border border-white/15 bg-[#171D24] px-3 font-display text-xs font-bold uppercase hover:border-[#B8FF2C]"
                >
                  {t('settings.browse')}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[#98A2B3]">{t('settings.remoteOnly')}</span>
              <button
                type="button"
                onClick={() => void patchSettings({ remoteOnlyMode: !settings.remoteOnlyMode })}
                className={`border px-3 py-1 font-display text-xs font-bold uppercase ${
                  settings.remoteOnlyMode
                    ? 'border-[#B8FF2C] bg-[#B8FF2C] text-[#080A0D]'
                    : 'border-white/15 bg-[#080A0D] text-[#98A2B3]'
                }`}
              >
                {settings.remoteOnlyMode ? t('app.on') : t('app.off')}
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                void loadCatalog(true).then((ok) => {
                  if (ok) {
                    const count = useAppStore.getState().catalog?.players.length ?? 0;
                    pushToast('success', t('settings.catalogRebuilt', { players: count }));
                  }
                })
              }
              className="flex items-center justify-center gap-2 border border-white/15 bg-[#171D24] py-2 font-display text-xs font-bold uppercase hover:border-[#B8FF2C]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t('settings.refreshCatalog')}
            </button>
          </div>
        </section>

        {/* Optional TURN */}
        <section className="chamfer-sm border border-white/10 bg-[#101419] p-4">
          <div className="mb-3 flex items-center gap-2 font-display text-lg font-extrabold uppercase text-[#B8FF2C]">
            <Wifi className="h-4 w-4" />
            {t('settings.networkSection')}
          </div>
          <div className="flex flex-col gap-2 text-xs">
            <input
              type="text"
              placeholder="turn:your-turn-server:3478"
              value={turnUrls}
              onChange={(e) => setTurnUrls(e.target.value)}
              className="h-9 border border-white/15 bg-[#080A0D] px-3 focus:border-[#B8FF2C] focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder={t('settings.turnUser')}
                value={turnUser}
                onChange={(e) => setTurnUser(e.target.value)}
                className="h-9 border border-white/15 bg-[#080A0D] px-3 focus:border-[#B8FF2C] focus:outline-none"
              />
              <input
                type="password"
                placeholder={t('settings.turnPass')}
                value={turnPass}
                onChange={(e) => setTurnPass(e.target.value)}
                className="h-9 border border-white/15 bg-[#080A0D] px-3 focus:border-[#B8FF2C] focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#6E7785]">{t('settings.turnNote')}</span>
              <button
                type="button"
                onClick={() => void saveTurn()}
                className="bg-[#B8FF2C] px-4 py-1.5 font-display text-xs font-extrabold uppercase text-[#080A0D]"
              >
                {t('app.save')}
              </button>
            </div>
          </div>
        </section>

        {/* Maintenance & About */}
        <section className="chamfer-sm flex flex-col justify-between border border-white/10 bg-[#101419] p-4">
          <div>
            <div className="mb-3 flex items-center gap-2 font-display text-lg font-extrabold uppercase text-[#B8FF2C]">
              <Database className="h-4 w-4" />
              {t('settings.maintenanceSection')}
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  void window.opdApi.checkSchemaUpdate().then((res) => {
                    pushToast(
                      res.updated ? 'success' : 'info',
                      res.updated
                        ? t('settings.schemaUpdated', { version: res.version })
                        : res.message ?? t('settings.schemaUpToDate'),
                    );
                  })
                }
                className="border border-white/15 bg-[#171D24] px-3 py-2 font-display font-bold uppercase hover:border-[#B8FF2C]"
              >
                {t('settings.checkSchema')}
              </button>
              <button
                type="button"
                onClick={() =>
                  void window.opdApi.checkAppUpdate().then((res) => {
                    pushToast(
                      res.hasUpdate ? 'success' : 'info',
                      res.hasUpdate
                        ? t('app.updateAvailable', { version: res.latestVersion })
                        : t('settings.upToDate', { version: res.currentVersion }),
                    );
                  })
                }
                className="border border-white/15 bg-[#171D24] px-3 py-2 font-display font-bold uppercase hover:border-[#B8FF2C]"
              >
                {t('settings.checkAppUpdate')}
              </button>
              <button
                type="button"
                onClick={() =>
                  void window.opdApi.clearImageCache().then((res) => {
                    pushToast(
                      'success',
                      t('settings.cacheCleared', {
                        files: res.removedFiles,
                        mb: (res.freedBytes / (1024 * 1024)).toFixed(2),
                      }),
                    );
                  })
                }
                className="flex items-center justify-center gap-1.5 border border-white/15 bg-[#171D24] px-3 py-2 font-display font-bold uppercase hover:border-[#F5A623]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t('settings.clearCache')}
              </button>
              <button
                type="button"
                onClick={() => void window.opdApi.openLogsFolder()}
                className="flex items-center justify-center gap-1.5 border border-white/15 bg-[#171D24] px-3 py-2 font-display font-bold uppercase hover:border-white/40"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                {t('settings.openLogs')}
              </button>
              <button
                type="button"
                onClick={() => setFc27CacheModalOpen(true)}
                className="col-span-2 flex items-center justify-center gap-1.5 border border-[#F5A623]/45 bg-[#1A1409] px-3 py-2 font-display font-bold uppercase text-[#FFE4AD] hover:border-[#F5A623]"
              >
                <Trash2 className="h-3.5 w-3.5 text-[#F5A623]" />
                {t('settings.clearFc27Cache')}
              </button>
            </div>
          </div>

          <div className="mt-4 border-t border-white/[0.08] pt-3 text-[11px] leading-relaxed text-[#98A2B3]">
            <div className="font-bold text-[#F4F6F8]">
              {t('settings.version', { version: APP_VERSION })}
            </div>
            <div>{t('app.unofficialNotice')}</div>
          </div>
        </section>
      </div>

      <ConfirmModal
        open={fc27CacheModalOpen}
        title={t('settings.clearFc27CacheConfirmTitle')}
        description={t('settings.clearFc27CacheConfirmDesc')}
        confirmLabel={t('settings.clearFc27Cache')}
        danger
        onCancel={() => setFc27CacheModalOpen(false)}
        onConfirm={() => {
          setFc27CacheModalOpen(false);
          void window.opdApi.clearFc27Cache().then((res) => {
            if (res.ok) {
              pushToast(
                'success',
                t('settings.clearFc27CacheSuccess', {
                  files: res.removedFiles,
                  mb: (res.freedBytes / (1024 * 1024)).toFixed(2),
                }),
              );
            } else if (res.reason === 'GAME_RUNNING') {
              pushToast('warn', t('settings.clearFc27CacheGameRunning'));
            } else if (res.reason === 'DIR_NOT_FOUND') {
              pushToast('error', t('settings.clearFc27CacheNotFound'));
            } else {
              pushToast('error', res.message ?? t('errors.UNKNOWN'));
            }
          });
        }}
      />
    </div>
  );
}
