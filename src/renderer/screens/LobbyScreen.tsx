import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  LogOut,
  Search,
  Shield,
  Shuffle,
  Wifi,
  X,
} from 'lucide-react';
import { matchesSearch } from '../../shared/searchNormalize';
import { audioEngine } from '../audio/audioEngine';
import { ClubCrest } from '../components/ClubCrest';
import { ConfirmModal } from '../components/ShellChrome';
import { getGamepadFocusState, setGamepadFocusElement } from '../hooks/useSpatialGamepad';
import { getRoomController, updateRoomSettings, useAppStore } from '../store/useAppStore';

export function LobbyScreen() {
  const { t } = useTranslation();
  const roomState = useAppStore((s) => s.roomState);
  const p2pStage = useAppStore((s) => s.p2pStage);
  const natWarning = useAppStore((s) => s.natWarning);
  const catalog = useAppStore((s) => s.catalog);
  const clubMap = useAppStore((s) => s.clubMap);
  const leaveRoomToHome = useAppStore((s) => s.leaveRoomToHome);

  const [copied, setCopied] = useState(false);
  const [leagueFilter, setLeagueFilter] = useState<number | 'ALL'>('ALL');
  const [clubQuery, setClubQuery] = useState('');
  const [focusedClubIdx, setFocusedClubIdx] = useState(0);
  const [handoverTarget, setHandoverTarget] = useState<{ id: string; name: string; remoteOnly: boolean } | null>(null);
  const [hotseatPickerId, setHotseatPickerId] = useState<string | null>(null);

  const leagueBarRef = useRef<HTMLDivElement>(null);
  const clubCardRef = useRef<HTMLDivElement>(null);
  const syncedActorRef = useRef<string | null>(null);
  const prevFilterKeyRef = useRef<string>('ALL|');

  const leagueMap = useMemo(
    () => new Map((catalog?.leagues ?? []).map((l) => [l.leagueId, l.name])),
    [catalog?.leagues],
  );

  const availableLeagues = useMemo(() => {
    const ids = new Set((catalog?.clubs ?? []).map((c) => c.leagueId));
    return (catalog?.leagues ?? [])
      .filter((l) => ids.has(l.leagueId))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [catalog?.clubs, catalog?.leagues]);

  const filteredClubs = useMemo(() => {
    return (catalog?.clubs ?? [])
      .filter((c) => leagueFilter === 'ALL' || c.leagueId === leagueFilter)
      .filter((c) => {
        if (!clubQuery.trim()) return true;
        const lName = leagueMap.get(c.leagueId) ?? '';
        return matchesSearch(`${c.name} ${lName}`, clubQuery);
      })
      .sort((a, b) => b.overall - a.overall || a.name.localeCompare(b.name));
  }, [catalog?.clubs, leagueFilter, clubQuery, leagueMap]);

  const safeIdx =
    filteredClubs.length > 0 ? Math.min(focusedClubIdx, filteredClubs.length - 1) : 0;
  const currentClub = filteredClubs[safeIdx] ?? null;

  const ctrl = getRoomController();
  const activeActorId = roomState
    ? roomState.playMode === 'LOCAL_HOTSEAT'
      ? (hotseatPickerId ?? roomState.participants[0]?.id ?? '')
      : ctrl.getSelfParticipantId()
    : '';

  const takenClubOwners = useMemo(() => {
    const map = new Map<number, { id: string; name: string }>();
    for (const p of roomState?.participants ?? []) {
      if (p.clubId !== null) map.set(p.clubId, { id: p.id, name: p.name });
    }
    return map;
  }, [roomState?.participants]);

  const selectClubIfFree = useCallback(
    (club: (typeof filteredClubs)[number] | null | undefined, actorId: string): void => {
      if (!club || !actorId || !roomState) return;
      const owner = takenClubOwners.get(club.teamId);
      if (owner && owner.id !== actorId) return;
      const actor = roomState.participants.find((p) => p.id === actorId);
      if (actor && actor.clubId === club.teamId) return;
      ctrl.selectClub(club.teamId, actorId);
    },
    [ctrl, roomState, takenClubOwners],
  );

  // Sync carousel & auto-select first untaken club on Lobby entry or Hotseat seat switch
  useEffect(() => {
    if (!roomState || !activeActorId || filteredClubs.length === 0) return;
    if (syncedActorRef.current === activeActorId) return;
    syncedActorRef.current = activeActorId;

    const actor = roomState.participants.find((p) => p.id === activeActorId);
    if (actor?.clubId !== null && actor?.clubId !== undefined) {
      const idx = filteredClubs.findIndex((c) => c.teamId === actor.clubId);
      if (idx >= 0) {
        setFocusedClubIdx(idx);
        return;
      }
    }

    const firstUntakenIdx = filteredClubs.findIndex((c) => {
      const owner = takenClubOwners.get(c.teamId);
      return !owner || owner.id === activeActorId;
    });
    const pickIdx = firstUntakenIdx >= 0 ? firstUntakenIdx : 0;
    setFocusedClubIdx(pickIdx);
    selectClubIfFree(filteredClubs[pickIdx], activeActorId);
  }, [activeActorId, filteredClubs, roomState, selectClubIfFree, takenClubOwners]);

  // Auto-select first untaken club whenever user changes league or search filter
  useEffect(() => {
    const key = `${leagueFilter}|${clubQuery}`;
    if (prevFilterKeyRef.current === key) return;
    prevFilterKeyRef.current = key;
    if (!roomState || !activeActorId || filteredClubs.length === 0) return;

    const firstUntakenIdx = filteredClubs.findIndex((c) => {
      const owner = takenClubOwners.get(c.teamId);
      return !owner || owner.id === activeActorId;
    });
    const pickIdx = firstUntakenIdx >= 0 ? firstUntakenIdx : 0;
    setFocusedClubIdx(pickIdx);
    selectClubIfFree(filteredClubs[pickIdx], activeActorId);
  }, [leagueFilter, clubQuery, filteredClubs, activeActorId, roomState, selectClubIfFree, takenClubOwners]);

  const cycleClub = useCallback(
    (delta: -1 | 1): void => {
      if (filteredClubs.length <= 1) return;
      audioEngine.play('tick');
      const nextIdx = (safeIdx + delta + filteredClubs.length) % filteredClubs.length;
      setFocusedClubIdx(nextIdx);
      selectClubIfFree(filteredClubs[nextIdx], activeActorId);
    },
    [filteredClubs, safeIdx, activeActorId, selectClubIfFree],
  );

  const cycleLeague = useCallback(
    (delta: -1 | 1): void => {
      const list: (number | 'ALL')[] = ['ALL', ...availableLeagues.map((l) => l.leagueId)];
      if (list.length <= 1) return;
      audioEngine.play('tick');
      const cur = list.indexOf(leagueFilter);
      const next = list[(cur + delta + list.length) % list.length] ?? 'ALL';
      setLeagueFilter(next);
      setFocusedClubIdx(0);
    },
    [availableLeagues, leagueFilter],
  );

  const randomiseClub = useCallback((): void => {
    if (filteredClubs.length === 0 || !activeActorId) return;
    const untaken = filteredClubs
      .map((c, idx) => ({ c, idx }))
      .filter(({ c }) => {
        const owner = takenClubOwners.get(c.teamId);
        return !owner || owner.id === activeActorId;
      });
    if (untaken.length === 0) return;
    const picked = untaken[Math.floor(Math.random() * untaken.length)]!;
    audioEngine.play('confirm');
    setFocusedClubIdx(picked.idx);
    ctrl.selectClub(picked.c.teamId, activeActorId);
  }, [filteredClubs, activeActorId, takenClubOwners, ctrl]);

  const isHostNow = ctrl.isLocalHost();
  const canStartNow = Boolean(
    roomState &&
      isHostNow &&
      roomState.participants.every((p) => p.clubId !== null) &&
      (roomState.playMode !== 'ONLINE' ||
        (roomState.settings.gameMode === 'FRIENDLY_1V1'
          ? roomState.participants.length === 2
          : roomState.participants.length >= 2)),
  );

  // Authentic EA FC 27 Gamepad controls:
  // - D-pad / Left Stick LEFT & RIGHT directly cycle Clubs (on Club Card) or Leagues (on League Bar)
  // - L2 / R2 quick-cycles Leagues from anywhere in Lobby
  // - Square / X randomises Club
  // - Confirm on Club Card starts Draft if ready
  useEffect(() => {
    const onGp = (e: Event): void => {
      const ce = e as CustomEvent<string>;
      const action = ce.detail;
      if (document.querySelector('[data-gp-modal="true"]')) return;

      if (action === 'SQUARE') {
        ce.preventDefault();
        randomiseClub();
        return;
      }
      if (action === 'L2') {
        ce.preventDefault();
        cycleLeague(-1);
        return;
      }
      if (action === 'R2') {
        ce.preventDefault();
        cycleLeague(1);
        return;
      }

      const gpEl = getGamepadFocusState().element;
      const focused = (gpEl && gpEl.isConnected ? gpEl : document.activeElement) as HTMLElement | null;
      const carousel = focused?.dataset?.gpCarousel ?? null;

      if (action === 'LEFT' || action === 'RIGHT') {
        const delta = action === 'RIGHT' ? 1 : -1;
        if (carousel === 'league') {
          ce.preventDefault();
          cycleLeague(delta);
          return;
        }
        if (carousel === 'club') {
          ce.preventDefault();
          cycleClub(delta);
          return;
        }
        // Instant pickup: if user entered Lobby with mouse and flicks stick/D-pad Left/Right first,
        // snap directly onto the Club Showcase Card and flip to next/prev club with zero dead press!
        if (!gpEl && clubCardRef.current) {
          ce.preventDefault();
          setGamepadFocusElement(clubCardRef.current);
          cycleClub(delta);
          return;
        }
      }

      if (action === 'CONFIRM' && carousel === 'club') {
        ce.preventDefault();
        if (canStartNow) {
          audioEngine.play('confirm');
          ctrl.startDraft();
        } else if (currentClub) {
          selectClubIfFree(currentClub, activeActorId);
        }
      }
    };

    const onKey = (e: KeyboardEvent): void => {
      const tag = (document.activeElement?.tagName ?? '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.querySelector('[data-gp-modal="true"]')) return;
      const active = document.activeElement as HTMLElement | null;
      const carousel = active?.dataset?.gpCarousel ?? null;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        if (carousel === 'league') {
          e.preventDefault();
          cycleLeague(delta);
        } else if (carousel === 'club' || !carousel) {
          e.preventDefault();
          cycleClub(delta);
        }
      }
    };

    window.addEventListener('opd:gamepad', onGp);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('opd:gamepad', onGp);
      window.removeEventListener('keydown', onKey);
    };
  }, [
    activeActorId,
    canStartNow,
    ctrl,
    currentClub,
    cycleClub,
    cycleLeague,
    randomiseClub,
    selectClubIfFree,
  ]);

  // Connecting state when client joined room and is awaiting HOST_HELLO / STATE_SNAPSHOT
  if (!roomState) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-6 text-center">
        <Wifi className="h-10 w-10 animate-pulse text-[#B8FF2C]" />
        <h2 className="font-display text-3xl font-extrabold uppercase tracking-wider text-white">
          {t(`lobby.stages.${p2pStage}`)}
        </h2>
        {natWarning && (
          <div className="max-w-md border border-[#F5A623]/50 bg-[#1F1709] px-4 py-2 text-xs text-[#FFE5B0]">
            {t('lobby.natWarning')}
          </div>
        )}
        <button
          type="button"
          onClick={() => void leaveRoomToHome()}
          className="mt-2 flex items-center gap-1.5 border border-white/15 bg-[#171D24] px-4 py-2 font-display text-xs font-bold uppercase tracking-wider text-[#C6D0DC] hover:border-[#E5484D] hover:text-white"
        >
          <LogOut className="h-3.5 w-3.5" />
          {t('lobby.leaveLobby')}
        </button>
      </div>
    );
  }

  const isHost = ctrl.isLocalHost();
  const isLocal = roomState.playMode !== 'ONLINE';
  const activeActor = roomState.participants.find((p) => p.id === activeActorId);

  const allPickedClubs = roomState.participants.every((p) => p.clubId !== null);
  const count = roomState.participants.length;
  const canStartOnline =
    roomState.playMode !== 'ONLINE' ||
    (roomState.settings.gameMode === 'FRIENDLY_1V1' ? count === 2 : count >= 2);
  const canStartDraft = isHost && allPickedClubs && canStartOnline;

  const handleCopyCode = (): void => {
    void navigator.clipboard.writeText(roomState.roomCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const currentOwner = currentClub ? takenClubOwners.get(currentClub.teamId) : undefined;
  const isCurrentMine = Boolean(currentOwner && currentOwner.id === activeActorId);
  const isCurrentTakenByOther = Boolean(currentOwner && currentOwner.id !== activeActorId);

  // Build centered 7-club quick ribbon around safeIdx
  const ribbonClubs = (() => {
    const total = filteredClubs.length;
    if (total === 0) return [];
    const span = Math.min(7, total);
    const half = Math.floor(span / 2);
    const out: { club: (typeof filteredClubs)[number]; idx: number }[] = [];
    const seen = new Set<number>();
    for (let offset = -half; offset <= half && out.length < span; offset++) {
      const idx = (safeIdx + offset + total) % total;
      if (seen.has(idx)) continue;
      seen.add(idx);
      const club = filteredClubs[idx];
      if (club) out.push({ club, idx });
    }
    return out;
  })();

  const c1 = currentClub?.color1 ?? { r: 22, g: 163, b: 74 };
  const clubGlow = `rgba(${c1.r}, ${c1.g}, ${c1.b}, 0.24)`;

  return (
    <div className="flex h-full w-full flex-col gap-3 px-5 py-3.5 lg:px-7">
      {/* Top Room Header Strip */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border border-white/10 bg-[#101419] px-4 py-2">
        <div className="flex items-center gap-4">
          {roomState.playMode === 'ONLINE' ? (
            <>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#98A2B3]">
                  {t('lobby.roomCode')}
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-2xl font-extrabold tracking-[0.14em] text-[#B8FF2C] tabular-nums">
                    {roomState.roomCode}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="flex items-center gap-1 border border-white/15 bg-[#171D24] px-2 py-0.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#F4F6F8] hover:border-[#B8FF2C]"
                  >
                    {copied ? <Check className="h-3 w-3 text-[#B8FF2C]" /> : <Copy className="h-3 w-3" />}
                    {copied ? t('app.copied') : t('app.copy')}
                  </button>
                </div>
              </div>
              <div className="h-8 w-[1px] bg-white/10" />
              <div className="flex items-center gap-2 text-xs">
                <Wifi
                  className={`h-4 w-4 ${
                    p2pStage === 'CONNECTED'
                      ? 'text-[#B8FF2C]'
                      : p2pStage === 'HOST_DISCONNECTED' || p2pStage === 'ERROR'
                        ? 'text-[#E5484D]'
                        : 'text-[#F5A623]'
                  }`}
                />
                <span className="font-medium text-[#C6D0DC]">{t(`lobby.stages.${p2pStage}`)}</span>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2.5">
              <span className="chamfer-badge bg-[#B8FF2C] px-2.5 py-0.5 font-display text-xs font-extrabold uppercase text-[#080A0D]">
                {roomState.playMode === 'LOCAL_SOLO' ? 'SOLO TEST' : 'LOCAL HOTSEAT'}
              </span>
              <span className="font-display text-xl font-extrabold uppercase">
                {t('lobby.teamSelectHeader')}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => void leaveRoomToHome()}
          className="flex items-center gap-1.5 border border-white/15 bg-[#171D24] px-3 py-1.5 font-display text-xs font-bold uppercase tracking-wider text-[#C6D0DC] hover:border-[#E5484D] hover:text-white"
        >
          <LogOut className="h-3.5 w-3.5" />
          {t('lobby.leaveLobby')}
        </button>
      </div>

      {natWarning && (
        <div className="shrink-0 border border-[#F5A623]/50 bg-[#1F1709] px-4 py-1.5 text-xs text-[#FFE5B0]">
          {t('lobby.natWarning')}
        </div>
      )}

      {/* Main Split Body */}
      <div className="grid min-h-0 flex-1 grid-cols-12 gap-3.5">
        {/* Left: Players & Match Rules */}
        <div className="col-span-12 flex min-h-0 flex-col gap-3 md:col-span-4">
          {/* Players List */}
          <div className="chamfer-sm flex min-h-0 flex-1 flex-col border border-white/10 bg-[#101419] p-3.5">
            <div className="mb-2 flex shrink-0 items-center justify-between">
              <h2 className="font-display text-lg font-extrabold uppercase tracking-wider text-[#F4F6F8]">
                {t('lobby.playersHeader', { count: roomState.participants.length })}
              </h2>
            </div>
            <div className="opd-scroll flex flex-1 flex-col gap-1.5 pr-1">
              {roomState.participants.map((p) => {
                const club = p.clubId !== null ? clubMap.get(p.clubId) : undefined;
                const isSelectedSeat = roomState.playMode === 'LOCAL_HOTSEAT' && p.id === activeActorId;
                return (
                  <div
                    key={p.id}
                    tabIndex={roomState.playMode === 'LOCAL_HOTSEAT' ? 0 : undefined}
                    data-gp-focusable={roomState.playMode === 'LOCAL_HOTSEAT' ? 'true' : undefined}
                    onKeyDown={(e) => {
                      if (roomState.playMode === 'LOCAL_HOTSEAT' && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        setHotseatPickerId(p.id);
                        ctrl.setHotseatActorId(p.id);
                      }
                    }}
                    onClick={() => {
                      if (roomState.playMode === 'LOCAL_HOTSEAT') {
                        setHotseatPickerId(p.id);
                        ctrl.setHotseatActorId(p.id);
                      }
                    }}
                    className={`flex items-center justify-between gap-2 border px-2.5 py-1.5 ${
                      isSelectedSeat
                        ? 'cursor-pointer border-[#B8FF2C] bg-[#19200F]'
                        : roomState.playMode === 'LOCAL_HOTSEAT'
                          ? 'cursor-pointer border-white/10 bg-[#0B0F14] hover:border-white/30'
                          : 'border-white/10 bg-[#0B0F14]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ClubCrest club={club} size={26} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-[#F4F6F8]">{p.name}</span>
                          {p.isHost && (
                            <span className="inline-flex items-center gap-0.5 bg-[#B8FF2C] px-1.5 py-0 font-display text-[10px] font-extrabold text-[#080A0D]">
                              <Crown className="h-2.5 w-2.5" />
                              {t('lobby.hostBadge')}
                            </span>
                          )}
                          {p.remoteOnly && (
                            <span className="bg-white/15 px-1.5 font-display text-[10px] font-bold text-[#C6D0DC]">
                              {t('lobby.remoteBadge')}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-[#98A2B3]">
                          {!p.connected
                            ? t('lobby.reconnecting')
                            : club
                              ? club.name
                              : '—'}
                        </div>
                      </div>
                    </div>

                    {isHost && !p.isHost && !isLocal && (
                      <div className="flex shrink-0 items-center gap-1">
                        {p.connected && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setHandoverTarget({ id: p.id, name: p.name, remoteOnly: p.remoteOnly });
                            }}
                            className="border border-white/15 bg-[#171D24] px-2 py-1 font-display text-[10px] font-bold uppercase tracking-wider text-[#C6D0DC] hover:border-[#B8FF2C] hover:text-[#B8FF2C]"
                          >
                            {t('lobby.makeHost')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            ctrl.kickParticipant(p.id);
                          }}
                          className="border border-[#E5484D]/40 bg-[#1F1012] px-2 py-1 font-display text-[10px] font-bold uppercase tracking-wider text-[#FFD7D9] hover:border-[#E5484D]"
                        >
                          {t('lobby.kickPlayer')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Match Rules */}
          <div className="chamfer-sm shrink-0 border border-white/10 bg-[#101419] p-3.5">
            <div className="mb-2 flex items-center gap-1.5">
              <Shield className="h-4 w-4 text-[#B8FF2C]" />
              <h2 className="font-display text-lg font-extrabold uppercase tracking-wider">
                {t('lobby.settingsHeader')}
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-2 text-xs">
              {roomState.playMode !== 'LOCAL_SOLO' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#98A2B3]">{t('lobby.gameMode')}</span>
                    <div className="flex gap-1">
                      {(['FRIENDLY_1V1', 'TOURNAMENT'] as const).map((gm) => (
                        <button
                          key={gm}
                          type="button"
                          disabled={!isHost}
                          onClick={() => updateRoomSettings({ ...roomState.settings, gameMode: gm })}
                          className={`border px-2 py-1 font-display text-[11px] font-bold uppercase ${
                            roomState.settings.gameMode === gm
                              ? 'border-[#B8FF2C] bg-[#B8FF2C] text-[#080A0D]'
                              : 'border-white/15 bg-[#0B0F14] text-[#98A2B3]'
                          }`}
                        >
                          {gm === 'FRIENDLY_1V1' ? t('lobby.friendly1v1') : t('lobby.tournament')}
                        </button>
                      ))}
                    </div>
                  </div>

                  {roomState.settings.gameMode === 'TOURNAMENT' && (
                    <ToggleRow
                      label={t('lobby.thirdPlace')}
                      value={roomState.settings.enableThirdPlace && count >= 4}
                      disabled={!isHost || count < 4}
                      hint={count < 4 ? t('lobby.thirdPlaceHint') : undefined}
                      onToggle={() =>
                        updateRoomSettings({
                          ...roomState.settings,
                          enableThirdPlace: !roomState.settings.enableThirdPlace,
                        })
                      }
                    />
                  )}

                  <ToggleRow
                    label={t('lobby.liveFeed')}
                    value={roomState.settings.liveDraftFeed}
                    disabled={!isHost}
                    onToggle={() =>
                      updateRoomSettings({
                        ...roomState.settings,
                        liveDraftFeed: !roomState.settings.liveDraftFeed,
                      })
                    }
                  />

                  <ToggleRow
                    label={t('lobby.pesTrade')}
                    value={roomState.settings.enablePesTrade}
                    disabled={!isHost}
                    onToggle={() =>
                      updateRoomSettings({
                        ...roomState.settings,
                        enablePesTrade: !roomState.settings.enablePesTrade,
                      })
                    }
                  />

                  {roomState.settings.enablePesTrade && (
                    <div className="flex items-center justify-between">
                      <span className="text-[#98A2B3]">{t('lobby.tradeRounds')}</span>
                      <div className="flex gap-1">
                        {([1, 2, 3] as const).map((rc) => (
                          <button
                            key={rc}
                            type="button"
                            disabled={!isHost}
                            onClick={() =>
                              updateRoomSettings({ ...roomState.settings, tradeRoundCount: rc })
                            }
                            className={`w-8 rounded-[2px] border py-0.5 font-display text-xs font-extrabold ${
                              roomState.settings.tradeRoundCount === rc
                                ? 'border-[#B8FF2C] bg-[#B8FF2C] text-[#080A0D]'
                                : 'border-white/15 bg-[#0B0F14] text-[#98A2B3]'
                            }`}
                          >
                            {rc}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: EA FC 27 Arena Glassmorphic Club Select */}
        <div
          className="relative col-span-12 flex min-h-0 flex-col justify-between overflow-hidden rounded-[4px] border border-white/12 p-4 md:col-span-8"
          style={{
            background: `radial-gradient(ellipse 75% 65% at 50% 42%, rgba(28, 138, 86, 0.30) 0%, rgba(12, 42, 32, 0.55) 48%, rgba(8, 11, 14, 0.98) 100%)`,
          }}
        >
          {/* Subtle EA FC 27 Geometric Side Trim Lines */}
          <div className="pointer-events-none absolute inset-y-4 left-2.5 w-[2px] bg-gradient-to-b from-transparent via-[#B8FF2C]/35 to-transparent" />
          <div className="pointer-events-none absolute inset-y-4 right-2.5 w-[2px] bg-gradient-to-b from-transparent via-[#B8FF2C]/35 to-transparent" />

          {/* Top Bar: Header + Search + Randomise */}
          <div className="relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-2xl font-extrabold italic uppercase tracking-wide text-white">
                {t('lobby.teamSelectHeader')}
              </h2>
              {roomState.playMode === 'LOCAL_HOTSEAT' && activeActor && (
                <span className="rounded-[2px] bg-[#B8FF2C]/20 px-2 py-0.5 font-display text-xs font-extrabold uppercase text-[#B8FF2C]">
                  {activeActor.name}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative w-[195px] sm:w-[225px]">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-[#C6D0DC]" />
                <input
                  type="text"
                  value={clubQuery}
                  onChange={(e) => {
                    setClubQuery(e.target.value);
                    setFocusedClubIdx(0);
                  }}
                  placeholder={t('lobby.searchClub')}
                  className="h-8 w-full rounded-[4px] border border-white/18 bg-[#080C0E]/75 pr-7 pl-8 text-xs text-white placeholder:text-white/40 backdrop-blur-sm focus:border-[#B8FF2C] focus:outline-none"
                />
                {clubQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setClubQuery('');
                      setFocusedClubIdx(0);
                    }}
                    className="absolute top-2 right-2 text-white/50 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={randomiseClub}
                className="flex h-8 items-center gap-1.5 rounded-[4px] border border-white/20 bg-white/[0.08] px-3 font-display text-xs font-bold uppercase tracking-wider text-white backdrop-blur-sm transition-colors hover:border-[#B8FF2C] hover:bg-white/[0.14]"
              >
                <Shuffle className="h-3.5 w-3.5 text-[#B8FF2C]" />
                {t('lobby.randomiseClub')}
              </button>
            </div>
          </div>

          {/* Centerpiece: EA FC 27 Stacked Frosted Glass Selector */}
          <div className="relative z-10 mx-auto my-2 flex min-h-0 w-full max-w-[440px] flex-1 flex-col items-center justify-center gap-2">
            {/* Row 1: League Selector Glass Bar (◀  League Name  ▶) — D-pad Left/Right cycles leagues directly */}
            <div
              ref={leagueBarRef}
              tabIndex={0}
              data-gp-focusable="true"
              data-gp-carousel="league"
              className="flex w-full items-center gap-1.5 rounded-[6px] border border-white/18 bg-[#0B1414]/65 px-2 py-1.5 backdrop-blur-md focus:outline-none"
            >
              <button
                type="button"
                tabIndex={-1}
                data-gp-skip="true"
                onClick={() => cycleLeague(-1)}
                aria-label="Previous League"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] text-white/75 transition-colors hover:bg-white/10 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1 truncate text-center font-display text-sm font-extrabold uppercase tracking-wider text-white">
                {leagueFilter === 'ALL'
                  ? t('lobby.allLeagues')
                  : (leagueMap.get(leagueFilter) ?? t('lobby.allLeagues'))}
              </div>
              <button
                type="button"
                tabIndex={-1}
                data-gp-skip="true"
                onClick={() => cycleLeague(1)}
                aria-label="Next League"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] text-white/75 transition-colors hover:bg-white/10 hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Row 2: EA FC 27 Large Frosted Glass Club Showcase Card — auto-selects & D-pad Left/Right cycles clubs */}
            {currentClub ? (
              <div
                ref={clubCardRef}
                tabIndex={0}
                data-gp-focusable="true"
                data-gp-initial="true"
                data-gp-carousel="club"
                className={`relative flex w-full flex-1 max-h-[250px] flex-col items-center justify-center gap-3 overflow-hidden rounded-[8px] border px-5 py-4 backdrop-blur-md transition-colors focus:outline-none ${
                  isCurrentTakenByOther
                    ? 'border-[#E5484D]/55 bg-[#140E10]/75'
                    : isCurrentMine
                      ? 'border-[#B8FF2C]/85 bg-[#0E1E16]/75 shadow-[0_0_28px_rgba(184,255,44,0.16)]'
                      : 'border-white/35 bg-[#10201C]/65 shadow-[0_14px_38px_rgba(0,0,0,0.45)]'
                }`}
                style={{
                  backgroundImage: `radial-gradient(circle at 50% 48%, ${clubGlow} 0%, transparent 66%)`,
                }}
              >
                {/* Club Name */}
                <div className="w-full truncate text-center font-display text-2xl font-extrabold uppercase tracking-wide text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)] lg:text-3xl">
                  {currentClub.name}
                </div>

                {/* Crest flanked by EA FC 27 white triangular carousel arrows */}
                <div className="flex w-full items-center justify-between gap-4 py-1">
                  <button
                    type="button"
                    tabIndex={-1}
                    data-gp-skip="true"
                    onClick={() => cycleClub(-1)}
                    aria-label="Previous Club"
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white/85 transition-transform hover:scale-110 hover:text-[#B8FF2C]"
                  >
                    <span className="inline-block border-y-[8px] border-r-[12px] border-y-transparent border-r-current" />
                  </button>

                  <div
                    className={`flex flex-col items-center justify-center p-1 ${
                      isCurrentTakenByOther ? 'opacity-45 grayscale' : ''
                    }`}
                  >
                    <ClubCrest
                      club={currentClub}
                      size={114}
                      className="drop-shadow-[0_10px_22px_rgba(0,0,0,0.65)]"
                    />
                  </div>

                  <button
                    type="button"
                    tabIndex={-1}
                    data-gp-skip="true"
                    onClick={() => cycleClub(1)}
                    aria-label="Next Club"
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white/85 transition-transform hover:scale-110 hover:text-[#B8FF2C]"
                  >
                    <span className="inline-block border-y-[8px] border-l-[12px] border-y-transparent border-l-current" />
                  </button>
                </div>

                {/* Only show badge when taken by another player (auto-selected otherwise!) */}
                {isCurrentTakenByOther && (
                  <span className="rounded-[3px] border border-[#E5484D]/50 bg-[#261114]/90 px-4 py-1 font-display text-xs font-extrabold uppercase tracking-wider text-[#FFB4B8]">
                    {t('lobby.clubTakenBy', { name: currentOwner?.name ?? '' })}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex h-[200px] w-full items-center justify-center rounded-[8px] border border-white/15 bg-[#0B1414]/65 text-sm text-[#98A2B3]">
                {t('lobby.noClubs')}
              </div>
            )}

            {/* Row 3: EA FC 27 League Banner Glass Box */}
            {currentClub && (
              <div className="flex w-full items-center justify-between rounded-[6px] border border-white/15 bg-[#0B1414]/65 px-4 py-2 backdrop-blur-md">
                <div className="min-w-0">
                  <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#98A2B3]">
                    {t('lobby.leagueLabel')}
                  </div>
                  <div className="truncate font-display text-base font-extrabold uppercase tracking-wide text-white">
                    {leagueMap.get(currentClub.leagueId) ?? ''}
                  </div>
                </div>
                <span className="shrink-0 rounded-[2px] bg-white/10 px-2 py-0.5 font-display text-xs font-bold text-[#C6D0DC] tabular-nums">
                  {safeIdx + 1} / {filteredClubs.length}
                </span>
              </div>
            )}

            {/* Row 4: Quick-Jump Crest Ribbon */}
            {ribbonClubs.length > 1 && (
              <div className="flex w-full items-center justify-center gap-1.5 pt-0.5">
                {ribbonClubs.map(({ club, idx }) => {
                  const isFocused = idx === safeIdx;
                  const owner = takenClubOwners.get(club.teamId);
                  const isTakenOther = Boolean(owner && owner.id !== activeActorId);
                  return (
                    <button
                      key={club.teamId}
                      type="button"
                      tabIndex={-1}
                      data-gp-skip="true"
                      title={club.name}
                      onClick={() => {
                        setFocusedClubIdx(idx);
                        if (!isTakenOther) {
                          audioEngine.play('confirm');
                          ctrl.selectClub(club.teamId, activeActorId);
                        } else {
                          audioEngine.play('tick');
                        }
                      }}
                      className={`flex h-11 w-11 items-center justify-center rounded-[5px] border transition-all ${
                        isFocused
                          ? 'scale-110 border-[#B8FF2C] bg-[#162712]/90 shadow-[0_0_12px_rgba(184,255,44,0.3)]'
                          : isTakenOther
                            ? 'border-white/10 bg-[#0A0E12]/60 opacity-40 grayscale'
                            : 'border-white/12 bg-[#0B1414]/65 opacity-80 hover:border-white/40 hover:opacity-100'
                      }`}
                    >
                      <ClubCrest club={club} size={28} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom Start Action */}
          <div className="relative z-10 mt-1 flex shrink-0 items-center justify-between gap-3 border-t border-white/10 pt-2.5">
            <div className="text-xs font-medium text-[#C6D0DC]">
              {!canStartOnline
                ? roomState.settings.gameMode === 'FRIENDLY_1V1'
                  ? t('lobby.needExactTwo')
                  : t('lobby.needAtLeastTwo')
                : !allPickedClubs
                  ? t('lobby.needClubs')
                  : !isHost
                    ? t('lobby.waitingHostStart')
                    : ''}
            </div>

            {isHost && (
              <button
                type="button"
                disabled={!canStartDraft}
                onClick={() => ctrl.startDraft()}
                className={`chamfer-sm px-7 py-2 font-display text-lg font-extrabold italic uppercase tracking-wider transition-colors ${
                  canStartDraft
                    ? 'bg-[#B8FF2C] text-[#080A0D] hover:bg-[#cbff63]'
                    : 'cursor-not-allowed bg-white/10 text-white/30'
                }`}
              >
                {t('lobby.startDraft')}
              </button>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        open={handoverTarget !== null}
        title={t('lobby.makeHost')}
        description={
          handoverTarget?.remoteOnly
            ? t('lobby.makeHostWarnRemote')
            : `${handoverTarget?.name ?? ''} -> ${t('lobby.hostBadge')}`
        }
        confirmLabel={t('lobby.makeHost')}
        onCancel={() => setHandoverTarget(null)}
        onConfirm={() => {
          if (handoverTarget) ctrl.requestHostTransfer(handoverTarget.id);
          setHandoverTarget(null);
        }}
      />
    </div>
  );
}

function ToggleRow({
  label,
  value,
  disabled,
  hint,
  onToggle,
}: {
  label: string;
  value: boolean;
  disabled: boolean;
  hint?: string;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-between gap-2" title={hint}>
      <span className="text-[#98A2B3]">{label}</span>
      <button
        type="button"
        disabled={disabled}
        onClick={onToggle}
        className={`border px-2.5 py-0.5 font-display text-[11px] font-bold uppercase ${
          value
            ? 'border-[#B8FF2C] bg-[#B8FF2C] text-[#080A0D]'
            : 'border-white/15 bg-[#0B0F14] text-[#98A2B3]'
        } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
      >
        {value ? t('app.on') : t('app.off')}
      </button>
    </div>
  );
}
