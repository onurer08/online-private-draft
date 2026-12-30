import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Crown,
  Eye,
  Lock,
  UserCheck,
  UserMinus,
} from 'lucide-react';
import { FORMATIONS_CATALOG, POSITION_LABELS, getFormationById } from '../../shared/constants';
import { computeTeamAverageOverall } from '../../shared/draftEngine';
import type { PlayerCatalogEntry } from '../../shared/types';
import { audioEngine } from '../audio/audioEngine';
import { PlayerPortrait } from '../components/AssetImage';
import { ClubCrest } from '../components/ClubCrest';
import { MiniPitchCard, PlayerCard } from '../components/PlayerCard';
import { clearGamepadFocusElement, focusBestElementInScope } from '../hooks/useSpatialGamepad';
import { getRoomController, useAppStore } from '../store/useAppStore';

function computePitchPositions(
  coords: readonly (readonly [number, number])[],
): { leftPct: number; topPct: number }[] {
  const pts = coords.map(([x, y]) => ({
    leftPct: 8 + x * 84,
    topPct: 90 - ((y - 0.02) / (0.87 - 0.02)) * 80,
  }));
  const minDx = 11.5;
  const minDy = 17.5;
  for (let iter = 0; iter < 12; iter++) {
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const pi = pts[i]!;
        const pj = pts[j]!;
        const dx = Math.abs(pi.leftPct - pj.leftPct);
        const dy = pj.topPct - pi.topPct;
        if (dx < minDx && Math.abs(dy) < minDy) {
          const push = (minDy - Math.abs(dy)) / 2 + 0.2;
          const sign = dy >= 0 ? 1 : -1;
          if (i === 0) {
            pj.topPct -= push * 2;
          } else {
            pi.topPct -= sign * push;
            pj.topPct += sign * push;
          }
        }
      }
    }
    for (const pt of pts) {
      pt.topPct = Math.max(9.5, Math.min(90.5, pt.topPct));
    }
  }
  return pts;
}

export function DraftScreen() {
  const { t } = useTranslation();
  const roomState = useAppStore((s) => s.roomState);
  const playerMap = useAppStore((s) => s.playerMap);
  const clubMap = useAppStore((s) => s.clubMap);
  const compareMode = useAppStore((s) => s.compareMode);

  const [hotseatId, setHotseatId] = useState<string | null>(null);
  const [spectatingId, setSpectatingId] = useState<string | null>(null);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [swapSourceSlot, setSwapSourceSlot] = useState<number | null>(null);

  const ctrl = getRoomController();
  const isHost = ctrl.isLocalHost();
  const myActorId =
    roomState?.playMode === 'LOCAL_HOTSEAT'
      ? (hotseatId ?? roomState.participants[0]?.id ?? '')
      : ctrl.getSelfParticipantId();

  const canSpectate = Boolean(roomState?.settings.liveDraftFeed);
  const effectiveSpectateId =
    canSpectate && spectatingId && spectatingId !== myActorId && roomState?.participants.some((p) => p.id === spectatingId)
      ? spectatingId
      : null;
  const isSpectating = effectiveSpectateId !== null;
  const displayedId = effectiveSpectateId ?? myActorId;

  const displayedParticipant = roomState
    ? (roomState.participants.find((p) => p.id === displayedId) ?? roomState.participants[0])
    : undefined;
  const offer = isSpectating ? null : (displayedParticipant?.activeOffer ?? null);

  // Trigger walkout chime when a fresh 88+ offer arrives (own seat only)
  useEffect(() => {
    if (!offer) {
      if (!isSpectating) {
        const timer = window.setTimeout(() => {
          focusBestElementInScope('[data-slot-empty="true"]');
        }, 50);
        return () => window.clearTimeout(timer);
      }
      return;
    }
    if (isSpectating) return;
    clearGamepadFocusElement();
    setFocusedIdx(0);
    if (offer.kind !== 'CAPTAIN' && offer.kind !== 'PLAYER') {
      audioEngine.play('tick');
      return;
    }
    const hasElite = offer.candidateIds.some((id) => (playerMap.get(id)?.overall ?? 0) >= 88);
    if (hasElite) audioEngine.play('walkout_88plus');
    else audioEngine.play('tick');
    return undefined;
  }, [offer?.offerId, Boolean(offer), isSpectating, playerMap]);

  // Cycle spectated friend via L2 / R2 gamepad triggers
  useEffect(() => {
    if (!roomState || !canSpectate) return;
    const onGp = (e: Event): void => {
      const ce = e as CustomEvent<string>;
      const action = ce.detail;
      if (action === 'L2' || action === 'R2') {
        const list = roomState.participants;
        if (list.length < 2) return;
        ce.preventDefault();
        const curIdx = list.findIndex((p) => p.id === displayedId);
        const dir = action === 'R2' ? 1 : -1;
        const nextIdx = (curIdx + dir + list.length) % list.length;
        const target = list[nextIdx];
        if (!target) return;
        setSpectatingId(target.id === myActorId ? null : target.id);
        setSwapSourceSlot(null);
        audioEngine.play('tick');
      } else if (action === 'BACK' && isSpectating) {
        ce.preventDefault();
        setSpectatingId(null);
        audioEngine.play('back');
      }
    };
    window.addEventListener('opd:gamepad', onGp);
    return () => window.removeEventListener('opd:gamepad', onGp);
  }, [roomState, canSpectate, displayedId, myActorId, isSpectating]);

  // Keyboard & Gamepad navigation inside active 5-card Offer Overlay
  useEffect(() => {
    if (!offer || isSpectating) return;
    const count = offer.candidateIds.length;
    if (count === 0) return;

    const confirmCurrent = (): void => {
      const candidateId = offer.candidateIds[focusedIdx] ?? offer.candidateIds[0];
      if (candidateId === undefined) return;
      audioEngine.play('confirm');
      ctrl.pickCard(offer.offerId, candidateId, myActorId);
    };

    const onKey = (e: KeyboardEvent): void => {
      const tag = (document.activeElement?.tagName ?? '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') {
        e.preventDefault();
        setFocusedIdx((prev) => (prev - 1 + count) % count);
        audioEngine.play('tick');
      } else if (k === 'arrowright' || k === 'd') {
        e.preventDefault();
        setFocusedIdx((prev) => (prev + 1) % count);
        audioEngine.play('tick');
      } else if (k === 'enter' || k === ' ') {
        e.preventDefault();
        confirmCurrent();
      }
    };

    const onGamepad = (e: Event): void => {
      const ce = e as CustomEvent<string>;
      const action = ce.detail;
      if (action === 'LEFT') {
        ce.preventDefault();
        setFocusedIdx((prev) => (prev - 1 + count) % count);
        audioEngine.play('tick');
      } else if (action === 'RIGHT') {
        ce.preventDefault();
        setFocusedIdx((prev) => (prev + 1) % count);
        audioEngine.play('tick');
      } else if (action === 'CONFIRM') {
        ce.preventDefault();
        confirmCurrent();
      }
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('opd:gamepad', onGamepad);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('opd:gamepad', onGamepad);
    };
  }, [offer, isSpectating, focusedIdx, myActorId, ctrl]);

  const offerPlayers = useMemo(() => {
    if (!offer || (offer.kind !== 'CAPTAIN' && offer.kind !== 'PLAYER')) return [];
    return offer.candidateIds
      .map((id) => playerMap.get(id))
      .filter((p): p is PlayerCatalogEntry => Boolean(p));
  }, [offer, playerMap]);

  const refPlayer = useMemo(() => {
    if (offerPlayers.length === 0) return null;
    if (compareMode === 'BEST') {
      return [...offerPlayers].sort((a, b) => b.overall - a.overall)[0] ?? null;
    }
    return offerPlayers[focusedIdx] ?? offerPlayers[0] ?? null;
  }, [offerPlayers, compareMode, focusedIdx]);

  const activeFormation = getFormationById(displayedParticipant?.roster.formationId ?? null);
  const pitchPositions = useMemo(
    () => (activeFormation ? computePitchPositions(activeFormation.coords) : []),
    [activeFormation],
  );

  if (!roomState || !displayedParticipant) return null;

  const club = displayedParticipant.clubId !== null ? clubMap.get(displayedParticipant.clubId) : undefined;
  const formation = activeFormation;
  const xiAvg = computeTeamAverageOverall(displayedParticipant.roster, playerMap, true);
  const squadAvg = computeTeamAverageOverall(displayedParticipant.roster, playerMap, false);
  const readyCount = roomState.participants.filter((p) => p.roster.isReady).length;
  const allFilled =
    displayedParticipant.roster.formationId !== null &&
    displayedParticipant.roster.captainPlayerId !== null &&
    displayedParticipant.roster.slots.every((s) => s.playerId !== null);
  const insufficientOnline = roomState.playMode === 'ONLINE' && roomState.participants.length < 2;
  const nextEmptySlotIndex =
    !isSpectating && !offer
      ? (displayedParticipant.roster.slots.find((s) => s.playerId === null)?.slotIndex ?? null)
      : null;

  const handleSlotClick = (slotIndex: number): void => {
    if (offer || isSpectating) return;
    const slot = displayedParticipant.roster.slots[slotIndex];
    if (!slot) return;
    if (slot.playerId === null) {
      if (displayedParticipant.roster.formationId === null) {
        ctrl.requestOffer('FORMATION', null, myActorId);
      } else if (displayedParticipant.roster.captainPlayerId === null) {
        ctrl.requestOffer('CAPTAIN', null, myActorId);
      } else {
        ctrl.requestOffer('PLAYER', slotIndex, myActorId);
      }
      return;
    }
    if (swapSourceSlot === null) {
      setSwapSourceSlot(slotIndex);
      audioEngine.play('tick');
    } else if (swapSourceSlot === slotIndex) {
      setSwapSourceSlot(null);
    } else {
      ctrl.swapSlots(swapSourceSlot, slotIndex, myActorId);
      setSwapSourceSlot(null);
      audioEngine.play('confirm');
    }
  };

  const statRows = refPlayer
    ? refPlayer.stats.isGk
      ? ([
          ['DIV', refPlayer.stats.pac],
          ['HAN', refPlayer.stats.sho],
          ['KIC', refPlayer.stats.pas],
          ['REF', refPlayer.stats.dri],
          ['SPD', refPlayer.stats.def],
          ['POS', refPlayer.stats.phy],
        ] as const)
      : ([
          ['PAC', refPlayer.stats.pac],
          ['SHO', refPlayer.stats.sho],
          ['PAS', refPlayer.stats.pas],
          ['DRI', refPlayer.stats.dri],
          ['DEF', refPlayer.stats.def],
          ['PHY', refPlayer.stats.phy],
        ] as const)
    : [];

  return (
    <div className="relative flex h-full w-full flex-col gap-2 px-4 py-2.5 lg:px-6">
      {/* Insufficient Players Banner */}
      {insufficientOnline && isHost && (
        <div className="flex shrink-0 items-center justify-between gap-3 rounded-[3px] border border-[#E5484D]/60 bg-[#221013] px-4 py-1.5 text-xs">
          <span className="font-semibold text-[#FFD7D9]">{t('lobby.insufficientPlayersBanner')}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => ctrl.returnToLobby()}
              className="rounded-[2px] border border-white/20 bg-[#171D24] px-3 py-1 font-display text-[11px] font-bold uppercase text-white"
            >
              {t('lobby.returnToLobby')}
            </button>
            <button
              type="button"
              onClick={() => ctrl.convertToSoloExport()}
              className="rounded-[2px] bg-[#B8FF2C] px-3 py-1 font-display text-[11px] font-extrabold uppercase text-[#080A0D]"
            >
              {t('lobby.continueSolo')}
            </button>
          </div>
        </div>
      )}

      {/* Live Spectating Active Banner */}
      {isSpectating && (
        <div className="flex shrink-0 items-center justify-between rounded-[3px] border border-[#B8FF2C]/55 bg-[#16200B] px-4 py-1.5 text-xs">
          <div className="flex items-center gap-2 font-display text-sm font-extrabold uppercase tracking-wider text-[#B8FF2C]">
            <Eye className="h-4 w-4" />
            <span>
              {t('draft.spectating', {
                name: displayedParticipant.name,
                picked: displayedParticipant.pickedCount,
              })}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSpectatingId(null)}
            className="flex items-center gap-1.5 rounded-[2px] bg-white px-3 py-1 font-display text-xs font-extrabold uppercase text-[#080A0D] hover:bg-[#B8FF2C]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('draft.returnMySquad')}
          </button>
        </div>
      )}

      {/* Top Compact Status Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[3px] border border-white/10 bg-[#101419] px-3.5 py-1.5">
        <div className="flex items-center gap-3">
          <ClubCrest club={club} size={30} />
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-lg font-extrabold uppercase tracking-wide lg:text-xl">
                {club?.name ?? 'Club'}
              </span>
              <span className="text-xs font-semibold text-[#98A2B3]">
                {displayedParticipant.name}
              </span>
              {formation && (
                <span className="rounded-[2px] bg-white/10 px-2 py-0.5 font-display text-[11px] font-bold text-[#B8FF2C]">
                  {formation.label}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 text-[10.5px] font-semibold uppercase tracking-wider text-[#98A2B3] tabular-nums">
              <span>
                {t('draft.startingXi')}: <strong className="text-[#F4D980]">{xiAvg || '--'}</strong>
              </span>
              <span>
                {t('draft.squadAvg')}: <strong className="text-[#F4F6F8]">{squadAvg || '--'}</strong>
              </span>
              <span>{t('draft.progress', { picked: displayedParticipant.pickedCount })}</span>
            </div>
          </div>
        </div>

        {/* Local Hotseat Seat Switcher */}
        {roomState.playMode === 'LOCAL_HOTSEAT' && (
          <div className="flex flex-wrap items-center gap-1">
            {roomState.participants.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setHotseatId(p.id);
                  setSpectatingId(null);
                  ctrl.setHotseatActorId(p.id);
                  setSwapSourceSlot(null);
                }}
                className={`rounded-[2px] border px-2.5 py-0.5 font-display text-[11px] font-bold uppercase ${
                  p.id === myActorId && !isSpectating
                    ? 'border-[#B8FF2C] bg-[#B8FF2C] text-[#080A0D]'
                    : 'border-white/15 bg-[#080A0D] text-[#98A2B3]'
                }`}
              >
                {p.name} ({p.pickedCount}/23)
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-1.5 rounded-[2px] border border-[#F5A623]/30 bg-[#1A1409] px-2.5 py-1 text-[10px] font-semibold text-[#FFE4AD] xl:flex">
            <AlertTriangle className="h-3 w-3 shrink-0 text-[#F5A623]" />
            <span>{t('draft.formationRule')}</span>
          </div>

          {!isSpectating && allFilled && (
            <button
              type="button"
              onClick={() => {
                audioEngine.play('confirm');
                ctrl.setReady(!displayedParticipant.roster.isReady, myActorId);
              }}
              className={`flex items-center gap-1.5 rounded-[3px] px-4 py-1.5 font-display text-sm font-extrabold uppercase tracking-wider ${
                displayedParticipant.roster.isReady
                  ? 'border border-[#B8FF2C] bg-[#1C2610] text-[#B8FF2C]'
                  : 'bg-[#B8FF2C] text-[#080A0D] hover:bg-[#ccff66]'
              }`}
            >
              <Check className="h-4 w-4" />
              {displayedParticipant.roster.isReady ? t('draft.unready') : t('draft.ready')}
            </button>
          )}
        </div>
      </div>

      {/* Main Split Grid */}
      <div className="grid min-h-0 flex-1 grid-cols-12 gap-2.5">
        {/* Left Pitch Area */}
        <div className="col-span-12 flex min-h-0 flex-col gap-2 lg:col-span-9">
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-[4px] border border-white/10 pitch-surface">
            <svg
              viewBox="0 0 100 64"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full opacity-20"
            >
              <rect x="2" y="2" width="96" height="60" fill="none" stroke="#FFFFFF" strokeWidth="0.4" />
              <line x1="2" y1="32" x2="98" y2="32" stroke="#FFFFFF" strokeWidth="0.35" />
              <circle cx="50" cy="32" r="9" fill="none" stroke="#FFFFFF" strokeWidth="0.35" />
              <rect x="26" y="2" width="48" height="12" fill="none" stroke="#FFFFFF" strokeWidth="0.35" />
              <rect x="26" y="50" width="48" height="12" fill="none" stroke="#FFFFFF" strokeWidth="0.35" />
            </svg>

            <div className="relative z-10 h-full w-full">
              {displayedParticipant.roster.slots.slice(0, 11).map((slot) => {
                const pos = pitchPositions[slot.slotIndex] ?? { leftPct: 50, topPct: 50 };
                const leftPct = pos.leftPct;
                const topPct = pos.topPct;
                const p = slot.playerId !== null ? playerMap.get(slot.playerId) : undefined;
                const posLbl =
                  slot.requiredPos !== null
                    ? (POSITION_LABELS[slot.requiredPos] ?? slot.requiredGroup)
                    : slot.requiredGroup;

                return (
                  <div
                    key={slot.slotIndex}
                    style={{
                      position: 'absolute',
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      transform: 'translate(-50%, -50%)',
                    }}
                  >
                    <MiniPitchCard
                      player={p}
                      posLabel={posLbl}
                      isCaptain={p !== undefined && p.playerId === displayedParticipant.roster.captainPlayerId}
                      selected={swapSourceSlot === slot.slotIndex}
                      recommended={nextEmptySlotIndex === slot.slotIndex}
                      emptyActionLabel={
                        !isSpectating && !offer && displayedParticipant.roster.formationId !== null
                          ? '+'
                          : undefined
                      }
                      disabled={isSpectating}
                      onClick={() => handleSlotClick(slot.slotIndex)}
                    />
                  </div>
                );
              })}

              {!isSpectating && displayedParticipant.roster.isReady && (
                <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#080A0D]/72">
                  <div className="rounded-[4px] border border-[#B8FF2C]/60 bg-[#101419] px-8 py-5 text-center">
                    <UserCheck className="mx-auto mb-2 h-7 w-7 text-[#B8FF2C]" />
                    <div className="font-display text-2xl font-extrabold uppercase">
                      {t('draft.waitingReady', {
                        ready: readyCount,
                        total: roomState.participants.length,
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Live Spectating Preview Banner if friend currently has 5 cards open */}
              {isSpectating && displayedParticipant.activeOffer && (
                <div className="absolute right-3 bottom-3 z-20 rounded-[3px] border border-[#B8FF2C]/50 bg-[#080A0D]/92 px-3 py-2">
                  <div className="mb-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#B8FF2C]">
                    {t('draft.currentlyChoosing')}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {displayedParticipant.activeOffer.kind === 'PLAYER' ||
                    displayedParticipant.activeOffer.kind === 'CAPTAIN' ? (
                      displayedParticipant.activeOffer.candidateIds.map((cid) => {
                        const cp = playerMap.get(cid);
                        if (!cp) return null;
                        return (
                          <div
                            key={cid}
                            className="flex w-[44px] flex-col items-center rounded-[2px] border border-[#D9B24C]/50 bg-[#1A1508] p-0.5"
                          >
                            <PlayerPortrait
                              url={cp.portraitUrl}
                              alt={cp.shortName}
                              className="h-8 w-8 object-contain"
                            />
                            <span className="font-display text-[10px] font-extrabold text-[#F4D980] tabular-nums">
                              {cp.overall}
                            </span>
                          </div>
                        );
                      })
                    ) : (
                      <span className="text-xs font-semibold text-[#C6D0DC]">
                        {displayedParticipant.activeOffer.kind === 'FORMATION'
                          ? t('draft.pickFormation')
                          : t('draft.pickPlayer', { pos: 'POS' })}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Bench (7) + Reserves (5) + Manager Strip with MINIFACES */}
          <div className="flex shrink-0 items-center gap-1 overflow-hidden rounded-[3px] border border-white/10 bg-[#101419] px-2 py-1.5">
            <span className="shrink-0 pr-0.5 font-display text-[10px] font-bold uppercase tracking-wider text-[#98A2B3]">
              SUB
            </span>
            {displayedParticipant.roster.slots.slice(11, 18).map((slot) => (
              <CompactStripSlot
                key={slot.slotIndex}
                player={slot.playerId !== null ? playerMap.get(slot.playerId) : undefined}
                posLabel={slot.requiredGroup}
                isCaptain={slot.playerId !== null && slot.playerId === displayedParticipant.roster.captainPlayerId}
                selected={swapSourceSlot === slot.slotIndex}
                recommended={nextEmptySlotIndex === slot.slotIndex}
                disabled={isSpectating}
                onClick={() => handleSlotClick(slot.slotIndex)}
              />
            ))}
            <span className="mx-0.5 h-8 w-[1px] shrink-0 bg-white/15" />
            <span className="shrink-0 pr-0.5 font-display text-[10px] font-bold uppercase tracking-wider text-[#98A2B3]">
              RES
            </span>
            {displayedParticipant.roster.slots.slice(18, 23).map((slot) => (
              <CompactStripSlot
                key={slot.slotIndex}
                player={slot.playerId !== null ? playerMap.get(slot.playerId) : undefined}
                posLabel={slot.requiredGroup}
                isCaptain={slot.playerId !== null && slot.playerId === displayedParticipant.roster.captainPlayerId}
                selected={swapSourceSlot === slot.slotIndex}
                recommended={nextEmptySlotIndex === slot.slotIndex}
                disabled={isSpectating}
                onClick={() => handleSlotClick(slot.slotIndex)}
              />
            ))}
          </div>

          {!isSpectating && swapSourceSlot !== null && (
            <div className="flex shrink-0 items-center justify-between rounded-[3px] border border-[#B8FF2C]/40 bg-[#161E0B] px-3 py-1 text-xs">
              <span>{t('draft.swapHint')}</span>
              {displayedParticipant.roster.slots[swapSourceSlot]?.playerId && (
                <button
                  type="button"
                  onClick={() => {
                    const pid = displayedParticipant.roster.slots[swapSourceSlot]?.playerId;
                    if (pid) ctrl.setCaptain(pid, myActorId);
                    setSwapSourceSlot(null);
                  }}
                  className="flex items-center gap-1 rounded-[2px] bg-[#B8FF2C] px-2.5 py-0.5 font-display text-[11px] font-extrabold uppercase text-[#080A0D]"
                >
                  <Crown className="h-3 w-3" />
                  {t('draft.setCaptain')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right Panel: Live Squad Spectating Selector (NO text log!) */}
        <div className="col-span-12 flex min-h-0 flex-col gap-2.5 lg:col-span-3">
          <div className="flex min-h-0 flex-1 flex-col rounded-[4px] border border-white/10 bg-[#101419] p-3">
            <div className="mb-1 flex shrink-0 items-center justify-between">
              <div className="flex items-center gap-1.5 font-display text-sm font-extrabold uppercase tracking-wider text-[#B8FF2C]">
                <Eye className="h-4 w-4" />
                <span>{t('draft.feedTitle')}</span>
              </div>
              <span className="font-display text-xs font-bold text-[#98A2B3] tabular-nums">
                {readyCount}/{roomState.participants.length}
              </span>
            </div>
            <p className="mb-2.5 shrink-0 text-[11px] text-[#98A2B3]">
              {canSpectate ? t('draft.clickToSpectate') : t('draft.feedHidden')}
            </p>

            <div className="opd-scroll flex flex-1 flex-col gap-1.5 pr-1">
              {roomState.participants.map((p) => {
                const isSelf = p.id === myActorId;
                const isActiveView = p.id === displayedId;
                const pClub = p.clubId !== null ? clubMap.get(p.clubId) : undefined;
                const pct = Math.round((p.pickedCount / 23) * 100);
                return (
                  <div
                    key={p.id}
                    className={`rounded-[3px] border p-2 transition-colors ${
                      isActiveView
                        ? 'border-[#B8FF2C] bg-[#18210E]'
                        : 'border-white/[0.08] bg-[#0B0F14] hover:border-white/30'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={!canSpectate && !isSelf}
                      onClick={() => {
                        if (isSelf) setSpectatingId(null);
                        else if (canSpectate) setSpectatingId(p.id);
                        setSwapSourceSlot(null);
                        audioEngine.play('tick');
                      }}
                      className="flex w-full items-center justify-between gap-2 text-left"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <ClubCrest club={pClub} size={26} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-[#F4F6F8]">{p.name}</span>
                            {p.roster.isReady && (
                              <Check className="h-3.5 w-3.5 shrink-0 text-[#B8FF2C]" />
                            )}
                          </div>
                          <div className="text-[10px] text-[#98A2B3] tabular-nums">
                            {p.pickedCount}/23
                            {!p.connected ? ' · ...' : ''}
                          </div>
                        </div>
                      </div>
                      {!isSelf && (
                        canSpectate ? (
                          <Eye
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isActiveView ? 'text-[#B8FF2C]' : 'text-[#98A2B3]'
                            }`}
                          />
                        ) : (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-[#6E7785]" />
                        )
                      )}
                    </button>

                    <div className="mt-1.5 h-1 w-full bg-white/[0.08]">
                      <div className="h-full bg-[#B8FF2C]" style={{ width: `${pct}%` }} />
                    </div>

                    {isHost && !isSelf && (
                      <div className="mt-1.5 flex items-center justify-end gap-1">
                        {p.activeOffer && (
                          <button
                            type="button"
                            onClick={() => ctrl.releaseOffer(p.id)}
                            className="rounded-[2px] border border-[#F5A623]/50 px-1.5 py-0.5 font-display text-[9px] font-bold uppercase text-[#F5A623]"
                          >
                            {t('draft.releaseOffer')}
                          </button>
                        )}
                        {roomState.playMode === 'ONLINE' && (
                          <button
                            type="button"
                            title={t('lobby.kickPlayer')}
                            onClick={() => ctrl.kickParticipant(p.id)}
                            className="rounded-[2px] border border-[#E5484D]/40 p-1 text-[#FFD7D9] hover:border-[#E5484D]"
                          >
                            <UserMinus className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* CLEAN FULL-WIDTH 5-CARD OFFER OVERLAY (NO diff pills, NO ▲ SELECTED text!) */}
      {offer && (
        <div
          data-gp-offer-overlay="true"
          className="absolute inset-0 z-30 flex flex-col justify-between bg-[#080A0D] px-5 py-4 lg:px-8 lg:py-5"
        >
          {/* Top Offer Header */}
          <div className="flex shrink-0 items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="h-7 w-1 bg-[#B8FF2C]" />
              <h2 className="font-display text-3xl font-extrabold italic uppercase leading-none tracking-wide text-[#F4F6F8] lg:text-4xl">
                {offer.kind === 'FORMATION'
                  ? t('draft.pickFormation')
                  : offer.kind === 'CAPTAIN'
                    ? t('draft.pickCaptain')
                    : t('draft.pickPlayer', {
                        pos:
                          offer.slotIndex !== null &&
                          displayedParticipant.roster.slots[offer.slotIndex]?.requiredPos !== null
                            ? (POSITION_LABELS[displayedParticipant.roster.slots[offer.slotIndex]!.requiredPos!] ?? 'POS')
                            : (displayedParticipant.roster.slots[offer.slotIndex ?? 0]?.requiredGroup ?? 'ANY'),
                      })}
              </h2>
              {offer.relaxedFrom && (
                <span className="rounded-[2px] bg-[#F5A623] px-2.5 py-0.5 font-display text-[11px] font-extrabold uppercase text-[#080A0D]">
                  {t('draft.relaxedBadge', { from: offer.relaxedFrom })}
                </span>
              )}
            </div>
          </div>

          {/* Centered Clean 5-Card Row */}
          <div className="flex min-h-0 flex-1 items-center justify-center gap-3 overflow-hidden py-2 lg:gap-5">
            {offer.kind === 'FORMATION' &&
              offer.candidateIds.map((fid, i) => {
                const def = FORMATIONS_CATALOG.find((f) => f.id === fid);
                if (!def) return null;
                const active = focusedIdx === i;
                return (
                  <motion.button
                    key={fid}
                    type="button"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, delay: i * 0.03 }}
                    onMouseEnter={() => setFocusedIdx(i)}
                    onClick={() => {
                      audioEngine.play('confirm');
                      ctrl.pickCard(offer.offerId, fid, myActorId);
                    }}
                    className={`flex h-[242px] w-[166px] flex-col items-center justify-between rounded-[4px] border p-3.5 transition-transform ${
                      active
                        ? 'scale-[1.05] border-[#B8FF2C] bg-[#182012]'
                        : 'border-white/15 bg-[#101419] opacity-75 hover:border-white/40'
                    }`}
                  >
                    <div className="font-display text-2xl font-extrabold text-[#B8FF2C]">{def.name}</div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#98A2B3]">
                      {def.label}
                    </div>
                    <svg viewBox="0 0 100 120" className="h-[118px] w-[98px] border border-white/10 bg-[#0D1A12]">
                      <line x1="0" y1="60" x2="100" y2="60" stroke="rgba(255,255,255,0.2)" strokeWidth="1" />
                      {def.coords.map((c, idx) => (
                        <circle
                          key={idx}
                          cx={12 + c[0] * 76}
                          cy={108 - c[1] * 94}
                          r={idx === 0 ? 4.2 : 3.6}
                          fill={idx === 0 ? '#F5A623' : '#B8FF2C'}
                        />
                      ))}
                    </svg>
                    <span className="font-display text-xs font-extrabold uppercase tracking-widest text-white">
                      {t('draft.selectFormationAction')}
                    </span>
                  </motion.button>
                );
              })}

            {(offer.kind === 'CAPTAIN' || offer.kind === 'PLAYER') &&
              offerPlayers.map((p, i) => (
                <motion.div
                  key={p.playerId}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, delay: i * 0.03 }}
                  className="relative flex flex-col items-center pt-5"
                >
                  <div
                    className={`pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 font-display text-sm font-extrabold leading-none transition-opacity duration-150 ${
                      focusedIdx === i ? 'text-[#B8FF2C] opacity-100 drop-shadow-[0_0_8px_rgba(184,255,44,0.85)]' : 'opacity-0'
                    }`}
                  >
                    ▼
                  </div>
                  <PlayerCard
                    player={p}
                    club={clubMap.get(p.fromTeamId)}
                    size="md"
                    selected={focusedIdx === i}
                    dimmed={focusedIdx !== i}
                    sheen={p.overall >= 88}
                    onMouseEnter={() => setFocusedIdx(i)}
                    onClick={() => {
                      audioEngine.play('confirm');
                      ctrl.pickCard(offer.offerId, p.playerId, myActorId);
                    }}
                  />
                </motion.div>
              ))}
          </div>

          {/* Sleek Single-Row Selected Player Footer */}
          {refPlayer && (offer.kind === 'CAPTAIN' || offer.kind === 'PLAYER') && (
            <div className="flex shrink-0 items-center justify-between gap-4 rounded-[4px] border border-white/10 bg-[#101419] px-5 py-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <ClubCrest club={clubMap.get(refPlayer.fromTeamId)} size={28} />
                <div className="min-w-0">
                  <div className="truncate font-display text-xl font-extrabold uppercase leading-none text-[#F4F6F8]">
                    {refPlayer.name}
                  </div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#98A2B3] tabular-nums">
                    {POSITION_LABELS[refPlayer.primaryPos] ?? 'CM'} · OVR{' '}
                    <strong className="text-[#F4D980]">{refPlayer.overall}</strong> ·{' '}
                    {t('draft.age', { age: refPlayer.age })}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 tabular-nums lg:gap-5">
                {statRows.map(([lbl, val]) => (
                  <div key={lbl} className="text-center">
                    <div className="font-display text-2xl font-extrabold leading-none text-[#F4F6F8]">
                      {val}
                    </div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#98A2B3]">
                      {t(`draft.stats.${lbl}`)}
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  const candidate = offerPlayers[focusedIdx] ?? offerPlayers[0];
                  if (!candidate) return;
                  audioEngine.play('confirm');
                  ctrl.pickCard(offer.offerId, candidate.playerId, myActorId);
                }}
                className="shrink-0 rounded-[3px] bg-[#B8FF2C] px-6 py-2 font-display text-sm font-extrabold uppercase tracking-wider text-[#080A0D] hover:bg-[#ccff66]"
              >
                {t('draft.pickAction')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CompactStripSlot({
  player,
  posLabel,
  isCaptain,
  selected,
  recommended,
  disabled,
  onClick,
}: {
  player?: PlayerCatalogEntry;
  posLabel: string;
  isCaptain: boolean;
  selected: boolean;
  recommended: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-slot-empty={!player ? 'true' : undefined}
      disabled={disabled}
      onClick={onClick}
      className={`relative flex h-[52px] min-w-0 flex-1 flex-col items-center justify-end overflow-hidden rounded-[3px] border px-0.5 pb-0.5 text-center transition-colors ${
        selected
          ? 'border-[#B8FF2C] bg-[#1F2710] text-white'
          : recommended
            ? 'border-[#B8FF2C] bg-[#16200B] text-[#B8FF2C]'
            : player
              ? 'border-[#D9B24C]/70 bg-gradient-to-b from-[#2A220D] to-[#120F06] text-[#F4F6F8] hover:border-[#B8FF2C]'
              : 'border-dashed border-white/20 bg-[#0B0F14] text-[#98A2B3] hover:border-[#B8FF2C]'
      }`}
    >
      {isCaptain && (
        <span className="absolute top-0 right-0 z-20 bg-[#B8FF2C] px-1 font-display text-[8px] font-extrabold text-[#080A0D]">
          C
        </span>
      )}
      {player ? (
        <>
          <div className="pointer-events-none flex h-[30px] w-full items-end justify-center overflow-hidden">
            <PlayerPortrait
              url={player.portraitUrl}
              alt={player.shortName}
              className="h-[30px] w-[30px] object-contain object-bottom"
            />
          </div>
          <div className="flex w-full items-center justify-center gap-0.5 leading-none">
            <span className="font-display text-[9.5px] font-extrabold text-[#F4D980] tabular-nums">
              {player.overall}
            </span>
            <span className="truncate font-display text-[8.5px] font-bold uppercase">
              {player.shortName || player.name}
            </span>
          </div>
        </>
      ) : (
        <span className="my-auto font-display text-[10px] font-bold uppercase">{posLabel}</span>
      )}
    </button>
  );
}
