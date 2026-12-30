import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { History, LogIn, MonitorPlay, Play, Plus, RefreshCw, Trash2, Users, X } from 'lucide-react';
import { isValidRoomCode, normalizeRoomCode } from '../../shared/searchNormalize';
import heroHostImg from '../assets/tiles/hero-host.webp';
import tileJoinImg from '../assets/tiles/tile-join.webp';
import tileLocalImg from '../assets/tiles/tile-local.webp';
import tileHistoryImg from '../assets/tiles/tile-history.jpg';
import tileCleanImg from '../assets/tiles/tile-clean.webp';
import { useAppStore } from '../store/useAppStore';

export function HomeScreen() {
  const { t } = useTranslation();
  const catalog = useAppStore((s) => s.catalog);
  const catalogLoading = useAppStore((s) => s.catalogLoading);
  const loadCatalog = useAppStore((s) => s.loadCatalog);
  const pushToast = useAppStore((s) => s.pushToast);
  const settings = useAppStore((s) => s.settings);
  const savedSessions = useAppStore((s) => s.savedSessions);
  const createOnlineRoom = useAppStore((s) => s.createOnlineRoom);
  const joinOnlineRoom = useAppStore((s) => s.joinOnlineRoom);
  const resumeSavedSession = useAppStore((s) => s.resumeSavedSession);
  const discardSavedSession = useAppStore((s) => s.discardSavedSession);
  const startLocalSession = useAppStore((s) => s.startLocalSession);
  const setScreen = useAppStore((s) => s.setScreen);

  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState(false);
  const [localOpen, setLocalOpen] = useState(false);
  const [localCount, setLocalCount] = useState(2);
  const [localNames, setLocalNames] = useState<string[]>([
    settings?.eaId ?? 'Player 1',
    'Player 2',
    'Player 3',
    'Player 4',
    'Player 5',
    'Player 6',
    'Player 7',
    'Player 8',
  ]);

  const handleJoin = (): void => {
    const normalized = normalizeRoomCode(joinInput);
    if (!isValidRoomCode(normalized)) {
      setJoinError(true);
      return;
    }
    setJoinError(false);
    void joinOnlineRoom(normalized);
  };

  const handleLaunchLocal = (): void => {
    if (localCount === 1) {
      startLocalSession('LOCAL_SOLO', [localNames[0] || settings?.eaId || 'Player 1']);
    } else {
      startLocalSession(
        'LOCAL_HOTSEAT',
        localNames
          .slice(0, localCount)
          .map((n, i) => n.trim() || t('home.localPlayerName', { index: i + 1 })),
      );
    }
    setLocalOpen(false);
  };

  const latestSaved = savedSessions[0] ?? null;

  return (
    <div className="flex h-full w-full flex-col justify-between px-6 py-4 lg:px-9 lg:py-5">
      {/* Top Broadcast Header */}
      <div className="flex shrink-0 items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="h-[2px] w-7 bg-[#B8FF2C]" />
            <span className="font-display text-xs font-bold uppercase tracking-[0.26em] text-[#B8FF2C]">
              {t('home.eyebrow')}
            </span>
          </div>
          <h1 className="mt-1 font-display text-4xl font-extrabold italic uppercase leading-none tracking-tight text-[#F4F6F8] lg:text-5xl">
            {t('app.name')}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <div className="rounded-[3px] border border-white/12 bg-[#101419]/90 px-3.5 py-1.5 font-display text-xs font-bold uppercase tracking-widest text-[#D0D7E2] tabular-nums">
            {catalog
              ? t('home.catalogReady', {
                  players: catalog.players.length,
                  clubs: catalog.clubs.length,
                })
              : t('home.catalogMissing')}
          </div>
          <button
            type="button"
            disabled={catalogLoading}
            title={t('settings.refreshCatalog')}
            onClick={() =>
              void loadCatalog(true).then((ok) => {
                if (ok) {
                  const count = useAppStore.getState().catalog?.players.length ?? 0;
                  pushToast('success', t('settings.catalogRebuilt', { players: count }));
                }
              })
            }
            className="flex h-[30px] w-[30px] items-center justify-center rounded-[3px] border border-white/12 bg-[#101419]/90 text-[#C6D0DC] transition-colors hover:border-[#B8FF2C] hover:text-[#B8FF2C] disabled:opacity-45"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${catalogLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Resume Unfinished Autosave Banner */}
      {latestSaved && (
        <div className="mt-3 flex shrink-0 items-center justify-between gap-4 rounded-[3px] border border-[#F5A623]/45 bg-[#1A1409] px-4 py-2">
          <div className="flex items-center gap-3 text-sm">
            <Play className="h-4 w-4 text-[#F5A623]" />
            <span className="font-medium text-[#FFE6B5]">
              {t('home.resumeBanner', { code: latestSaved.roomCode, phase: latestSaved.phase })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void resumeSavedSession(latestSaved)}
              className="rounded-[3px] bg-[#F5A623] px-3.5 py-1 font-display text-xs font-extrabold uppercase tracking-wider text-[#080A0D]"
            >
              {t('home.resumeBtn')}
            </button>
            <button
              type="button"
              onClick={() => void discardSavedSession(latestSaved.roomCode)}
              className="rounded-[3px] border border-white/15 px-3 py-1 font-display text-xs font-bold uppercase tracking-wider text-[#C6D0DC] hover:border-white/40"
            >
              {t('home.discardBtn')}
            </button>
          </div>
        </div>
      )}

      {/* EA FC Photographic Editorial Tile Grid */}
      <div className="mt-4 grid min-h-0 flex-1 grid-cols-12 grid-rows-2 gap-3.5">
        {/* Dominant Hero Tile: Create Online Room */}
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          onClick={() => void createOnlineRoom()}
          className="group relative col-span-12 row-span-1 flex flex-col justify-between overflow-hidden rounded-[4px] border border-white/15 bg-[#0B0F14] p-6 text-left transition-colors hover:border-[#B8FF2C] md:col-span-6 md:row-span-2 lg:p-7"
        >
          <img
            src={heroHostImg}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover brightness-[0.58] contrast-[1.08] saturate-[0.8] transition-transform duration-300 ease-out group-hover:scale-[1.04]"
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(8,10,13,0.32) 0%, rgba(8,10,13,0.58) 46%, rgba(8,10,13,0.95) 100%)',
            }}
          />
          <div className="relative z-10 flex items-center justify-between">
            <span className="rounded-[2px] bg-[#B8FF2C] px-2.5 py-0.5 font-display text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#080A0D]">
              {t('home.createTag')}
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-[3px] border border-white/25 bg-black/45 text-[#B8FF2C] transition-colors group-hover:bg-[#B8FF2C] group-hover:text-[#080A0D]">
              <Plus className="h-5 w-5" strokeWidth={2.2} />
            </span>
          </div>
          <div className="relative z-10 mt-auto">
            <div className="mb-2 h-[3px] w-14 bg-[#B8FF2C]" />
            <h2 className="font-display text-5xl font-extrabold italic uppercase leading-none text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] lg:text-6xl">
              {t('home.createTitle')}
            </h2>
            <p className="mt-2.5 max-w-md text-sm font-medium leading-relaxed text-[#E2E7EE]">
              {t('home.createDesc')}
            </p>
          </div>
        </motion.button>

        {/* Top-Right Tile: Join Room */}
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, delay: 0.02, ease: [0.22, 1, 0.36, 1] }}
          className="group relative col-span-12 flex flex-col justify-between overflow-hidden rounded-[4px] border border-white/15 bg-[#0B0F14] p-5 md:col-span-6"
        >
          <img
            src={tileJoinImg}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover brightness-[0.5] contrast-[1.1] saturate-[0.75] transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(8,10,13,0.38) 0%, rgba(8,10,13,0.72) 50%, rgba(8,10,13,0.95) 100%)',
            }}
          />
          <div className="relative z-10 flex items-center justify-between">
            <span className="font-display text-xs font-bold uppercase tracking-[0.22em] text-[#E2E7EE]">
              {t('home.joinTag')}
            </span>
            <LogIn className="h-5 w-5 text-white/80" strokeWidth={1.7} />
          </div>
          <div className="relative z-10 mt-auto">
            <h2 className="font-display text-3xl font-extrabold uppercase leading-none text-white">
              {t('home.joinTitle')}
            </h2>
            <p className="mt-1 text-xs text-[#D0D7E2]">{t('home.joinDesc')}</p>
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                value={joinInput}
                onChange={(e) => {
                  setJoinInput(e.target.value.toUpperCase());
                  setJoinError(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleJoin();
                }}
                placeholder={t('home.joinPlaceholder')}
                className={`h-10 flex-1 rounded-[3px] border bg-[#080A0D]/90 px-3 font-display text-lg font-extrabold uppercase tracking-[0.18em] text-[#F4F6F8] placeholder:text-white/30 focus:outline-none ${
                  joinError ? 'border-[#E5484D]' : 'border-white/25 focus:border-[#B8FF2C]'
                }`}
              />
              <button
                type="button"
                onClick={handleJoin}
                className="h-10 rounded-[3px] bg-white px-5 font-display text-sm font-extrabold uppercase tracking-wider text-[#080A0D] transition-colors hover:bg-[#B8FF2C]"
              >
                {t('home.joinAction')}
              </button>
            </div>
          </div>
        </motion.div>

        {/* Bottom-Right Trio with Real Photographic Backdrops */}
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, delay: 0.03, ease: [0.22, 1, 0.36, 1] }}
          onClick={() => {
            setLocalNames((prev) => {
              const next = [...prev];
              if (settings?.eaId) next[0] = settings.eaId;
              return next;
            });
            setLocalOpen(true);
          }}
          className="group relative col-span-12 flex flex-col justify-between overflow-hidden rounded-[4px] border border-white/15 bg-[#0B0F14] p-4 text-left transition-colors hover:border-[#B8FF2C] md:col-span-2"
        >
          <img
            src={tileLocalImg}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover brightness-[0.5] contrast-[1.08] transition-transform duration-300 group-hover:scale-[1.05]"
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: 'linear-gradient(180deg, rgba(8,10,13,0.28) 0%, rgba(8,10,13,0.92) 100%)',
            }}
          />
          <MonitorPlay className="relative z-10 h-5 w-5 text-[#B8FF2C]" strokeWidth={1.8} />
          <div className="relative z-10 mt-auto">
            <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#D0D7E2]">
              {t('home.localTag')}
            </div>
            <div className="font-display text-lg font-extrabold uppercase leading-tight text-white xl:text-xl">
              {t('home.localTitle')}
            </div>
          </div>
        </motion.button>

        <motion.button
          type="button"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
          onClick={() => setScreen('HISTORY')}
          className="group relative col-span-6 flex flex-col justify-between overflow-hidden rounded-[4px] border border-white/15 bg-[#0B0F14] p-4 text-left transition-colors hover:border-white/60 md:col-span-2"
        >
          <img
            src={tileHistoryImg}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover brightness-[0.5] contrast-[1.1] transition-transform duration-300 group-hover:scale-[1.05]"
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: 'linear-gradient(180deg, rgba(8,10,13,0.28) 0%, rgba(8,10,13,0.92) 100%)',
            }}
          />
          <History className="relative z-10 h-5 w-5 text-white" strokeWidth={1.8} />
          <div className="relative z-10 mt-auto">
            <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#D0D7E2]">
              {t('home.historyTag')}
            </div>
            <div className="font-display text-lg font-extrabold uppercase leading-tight text-white xl:text-xl">
              {t('home.historyTitle')}
            </div>
          </div>
        </motion.button>

        <motion.button
          type="button"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, delay: 0.07, ease: [0.22, 1, 0.36, 1] }}
          onClick={() => setScreen('CLEAN')}
          className="group relative col-span-6 flex flex-col justify-between overflow-hidden rounded-[4px] border border-white/15 bg-[#0B0F14] p-4 text-left transition-colors hover:border-[#F5A623] md:col-span-2"
        >
          <img
            src={tileCleanImg}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover brightness-[0.46] contrast-[1.12] saturate-[0.7] transition-transform duration-300 group-hover:scale-[1.05]"
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: 'linear-gradient(180deg, rgba(8,10,13,0.34) 0%, rgba(8,10,13,0.94) 100%)',
            }}
          />
          <Trash2 className="relative z-10 h-5 w-5 text-[#F5A623]" strokeWidth={1.8} />
          <div className="relative z-10 mt-auto">
            <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#D0D7E2]">
              {t('home.cleanTag')}
            </div>
            <div className="font-display text-lg font-extrabold uppercase leading-tight text-white xl:text-xl">
              {t('home.cleanTitle')}
            </div>
          </div>
        </motion.button>
      </div>

      {/* Local / Couch Play Setup Modal */}
      {localOpen && (
        <div
          data-gp-modal="true"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4"
        >
          <div className="w-full max-w-lg rounded-[4px] border border-white/15 bg-[#101419] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Users className="h-5 w-5 text-[#B8FF2C]" />
                <h2 className="font-display text-2xl font-extrabold uppercase tracking-wide">
                  {t('home.localTitle')}
                </h2>
              </div>
              <button
                type="button"
                data-gp-cancel="true"
                onClick={() => setLocalOpen(false)}
                className="p-1 text-[#98A2B3] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-[#98A2B3]">{t('home.localDesc')}</p>

            <div className="mt-4 flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setLocalCount(n)}
                  className={`h-9 min-w-[44px] rounded-[3px] border px-2 font-display text-sm font-extrabold uppercase tabular-nums ${
                    localCount === n
                      ? 'border-[#B8FF2C] bg-[#B8FF2C] text-[#080A0D]'
                      : 'border-white/15 bg-[#171D24] text-[#F4F6F8] hover:border-white/40'
                  }`}
                >
                  {n === 1 ? '1P' : `${n}P`}
                </button>
              ))}
            </div>

            <div className="opd-scroll mt-4 grid max-h-48 grid-cols-2 gap-2 pr-1">
              {Array.from({ length: localCount }).map((_, idx) => (
                <input
                  key={idx}
                  type="text"
                  maxLength={24}
                  value={localNames[idx] ?? ''}
                  onChange={(e) => {
                    const next = [...localNames];
                    next[idx] = e.target.value;
                    setLocalNames(next);
                  }}
                  placeholder={t('home.localPlayerName', { index: idx + 1 })}
                  className="h-9 rounded-[3px] border border-white/15 bg-[#080A0D] px-3 text-xs font-semibold text-[#F4F6F8] focus:border-[#B8FF2C] focus:outline-none"
                />
              ))}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                data-gp-cancel="true"
                onClick={() => setLocalOpen(false)}
                className="rounded-[3px] border border-white/15 bg-[#171D24] px-4 py-2 font-display text-sm font-bold uppercase tracking-wider"
              >
                {t('app.cancel')}
              </button>
              <button
                type="button"
                onClick={handleLaunchLocal}
                className="rounded-[3px] bg-[#B8FF2C] px-5 py-2 font-display text-sm font-extrabold uppercase tracking-wider text-[#080A0D]"
              >
                {t('home.localStart')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
