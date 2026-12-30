import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowLeftRight, Check, Lock, Shield, ShieldCheck, Zap } from 'lucide-react';
import { POSITION_LABELS, positionGroupOf } from '../../shared/constants';
import { computeTeamAverageOverall } from '../../shared/draftEngine';
import type { ClubEntry, GamepadButtonStyle, Participant, PlayerCatalogEntry } from '../../shared/types';
import { audioEngine } from '../audio/audioEngine';
import { PlayerPortrait } from '../components/AssetImage';
import { ClubCrest } from '../components/ClubCrest';
import { getRoomController, useAppStore } from '../store/useAppStore';

interface ComboDef {
  readonly id: string;
  readonly key: string;
  readonly ps: string;
  readonly xbox: string;
}

/** 23 deterministic PES 2018-style secret controller combos (1 per squad slot) */
const SECRET_COMBOS: readonly ComboDef[] = [
  { id: 'L1+UP', key: '1', ps: 'L1+↑', xbox: 'LB+↑' },
  { id: 'L1+RIGHT', key: '2', ps: 'L1+→', xbox: 'LB+→' },
  { id: 'L1+DOWN', key: '3', ps: 'L1+↓', xbox: 'LB+↓' },
  { id: 'L1+LEFT', key: '4', ps: 'L1+←', xbox: 'LB+←' },
  { id: 'R1+UP', key: '5', ps: 'R1+↑', xbox: 'RB+↑' },
  { id: 'R1+RIGHT', key: '6', ps: 'R1+→', xbox: 'RB+→' },
  { id: 'R1+DOWN', key: '7', ps: 'R1+↓', xbox: 'RB+↓' },
  { id: 'R1+LEFT', key: '8', ps: 'R1+←', xbox: 'RB+←' },
  { id: 'L2+UP', key: '9', ps: 'L2+↑', xbox: 'LT+↑' },
  { id: 'L2+RIGHT', key: '0', ps: 'L2+→', xbox: 'LT+→' },
  { id: 'L2+DOWN', key: 'q', ps: 'L2+↓', xbox: 'LT+↓' },
  { id: 'L2+LEFT', key: 'w', ps: 'L2+←', xbox: 'LT+←' },
  { id: 'R2+UP', key: 'e', ps: 'R2+↑', xbox: 'RT+↑' },
  { id: 'R2+RIGHT', key: 'r', ps: 'R2+→', xbox: 'RT+→' },
  { id: 'R2+DOWN', key: 't', ps: 'R2+↓', xbox: 'RT+↓' },
  { id: 'R2+LEFT', key: 'y', ps: 'R2+←', xbox: 'RT+←' },
  { id: 'L1+TRIANGLE', key: 'a', ps: 'L1+△', xbox: 'LB+Y' },
  { id: 'L1+CIRCLE', key: 's', ps: 'L1+◯', xbox: 'LB+B' },
  { id: 'L1+CROSS', key: 'd', ps: 'L1+✕', xbox: 'LB+A' },
  { id: 'L1+SQUARE', key: 'f', ps: 'L1+□', xbox: 'LB+X' },
  { id: 'R1+TRIANGLE', key: 'g', ps: 'R1+△', xbox: 'RB+Y' },
  { id: 'R1+CIRCLE', key: 'h', ps: 'R1+◯', xbox: 'RB+B' },
  { id: 'R1+CROSS', key: 'j', ps: 'R1+✕', xbox: 'RB+A' },
];

type WizardStep = 'TARGET' | 'PROTECT' | 'UNWANTED';

function posColorClass(primaryPos: number): string {
  const grp = positionGroupOf(primaryPos);
  if (grp === 'FWD') return 'text-[#F87171]';
  if (grp === 'MID') return 'text-[#4ADE80]';
  if (grp === 'DEF') return 'text-[#38BDF8]';
  return 'text-[#FACC15]';
}

function getOrderedSquad(
  participant: Participant,
  playerMap: ReadonlyMap<number, PlayerCatalogEntry>,
): PlayerCatalogEntry[] {
  return participant.roster.slots
    .map((s) => (s.playerId !== null ? playerMap.get(s.playerId) : undefined))
    .filter((p): p is PlayerCatalogEntry => Boolean(p))
    .sort((a, b) => b.overall - a.overall || a.name.localeCompare(b.name));
}

export function PesTradeScreen() {
  const { t } = useTranslation();
  const roomState = useAppStore((s) => s.roomState);
  const playerMap = useAppStore((s) => s.playerMap);
  const clubMap = useAppStore((s) => s.clubMap);
  const settings = useAppStore((s) => s.settings);

  const trade = roomState?.trade;
  const ctrl = getRoomController();
  const isHost = ctrl.isLocalHost();
  const isHotseat = roomState?.playMode === 'LOCAL_HOTSEAT';
  const gpStyle: GamepadButtonStyle = settings?.gamepadStyle ?? 'PS';

  const activeSeatId = useMemo(() => {
    if (!roomState || !trade) return '';
    if (!isHotseat) return ctrl.getSelfParticipantId();
    const pending = roomState.participants.find(
      (p) => !trade.submittedParticipantIds.includes(p.id),
    );
    return pending?.id ?? roomState.participants[0]?.id ?? '';
  }, [roomState, trade, isHotseat, ctrl]);

  const me = roomState?.participants.find((p) => p.id === activeSeatId) ?? roomState?.participants[0];
  const opponents = useMemo(
    () => (roomState?.participants ?? []).filter((p) => p.id !== me?.id),
    [roomState?.participants, me?.id],
  );

  // Authentic PES 2018 order: 1. TARGET (opponent left) -> 2. PROTECT (own left) -> 3. UNWANTED (own left)
  const [step, setStep] = useState<WizardStep>('TARGET');
  const [selectedOpponentId, setSelectedOpponentId] = useState<string>('');
  const [targetPlayerId, setTargetPlayerId] = useState<number | null>(null);
  const [protectedId, setProtectedId] = useState<number | null>(null);
  const [unwantedId, setUnwantedId] = useState<number | null>(null);
  const [usedSecretComboInProtect, setUsedSecretComboInProtect] = useState(false);
  const [inspectedPlayerId, setInspectedPlayerId] = useState<number | null>(null);
  const [blindFlash, setBlindFlash] = useState(false);

  // Reset wizard whenever round changes or Hotseat seat switches
  useEffect(() => {
    setStep('TARGET');
    setTargetPlayerId(null);
    setProtectedId(null);
    setUnwantedId(null);
    setUsedSecretComboInProtect(false);
    setSelectedOpponentId(opponents[0]?.id ?? '');
    setInspectedPlayerId(null);
  }, [trade?.currentRound, activeSeatId]);

  useEffect(() => {
    if (trade?.subPhase !== 'SELECTING') {
      setBlindFlash(false);
    }
    if (trade?.subPhase === 'REVEAL_RESULTS') {
      const anyBlocked = trade.revealedResults.some((r) => r.status === 'BLOCKED');
      const anyStolen = trade.revealedResults.some((r) => r.status === 'STOLEN');
      if (anyStolen) audioEngine.play('trade');
      else if (anyBlocked) audioEngine.play('blocked');
    } else if (trade?.subPhase === 'REVEAL_TARGETS') {
      audioEngine.play('lock');
    }
  }, [trade?.subPhase]);

  const mySquad = useMemo(
    () => (me ? getOrderedSquad(me, playerMap) : []),
    [me, playerMap],
  );

  const activeOpponent =
    opponents.find((o) => o.id === selectedOpponentId) ?? opponents[0] ?? null;

  const oppSquad = useMemo(
    () => (activeOpponent ? getOrderedSquad(activeOpponent, playerMap) : []),
    [activeOpponent, playerMap],
  );

  const acquiredIds = useMemo(() => {
    const set = new Set<number>();
    for (const tr of trade?.completedTrades ?? []) {
      set.add(tr.takenPlayerId);
    }
    return set;
  }, [trade?.completedTrades]);

  const hasSubmitted = Boolean(me && trade?.submittedParticipantIds.includes(me.id));

  const triggerBlindFlash = (): void => {
    setBlindFlash(true);
    audioEngine.play('lock');
    setTimeout(() => setBlindFlash(false), 600);
  };

  // Secret couch combo input (Local Hotseat): advances blindly without exposing cursor!
  useEffect(() => {
    if (!isHotseat || !trade || trade.subPhase !== 'SELECTING' || !me || hasSubmitted) return;

    const handleIndexPick = (idx: number): void => {
      if (step === 'TARGET') {
        const player = oppSquad[idx];
        if (!player || !activeOpponent) return;
        setTargetPlayerId(player.playerId);
        triggerBlindFlash();
        setStep('PROTECT');
      } else if (step === 'PROTECT') {
        const player = mySquad[idx];
        if (!player) return;
        setProtectedId(player.playerId);
        setUsedSecretComboInProtect(true);
        triggerBlindFlash();
        setStep('UNWANTED');
      } else if (step === 'UNWANTED') {
        const player = mySquad[idx];
        if (!player || player.playerId === protectedId) {
          audioEngine.play('error');
          return;
        }
        if (!activeOpponent || !targetPlayerId || !protectedId) return;
        setUnwantedId(player.playerId);
        triggerBlindFlash();
        ctrl.submitBlindTrade(
          {
            protectedPlayerIds: [protectedId],
            targetParticipantId: activeOpponent.id,
            targetPlayerId,
            unwantedPlayerId: player.playerId,
          },
          me.id,
        );
      }
    };

    const onCombo = (e: Event): void => {
      const comboId = (e as CustomEvent<string>).detail;
      const idx = SECRET_COMBOS.findIndex((c) => c.id === comboId);
      if (idx >= 0) handleIndexPick(idx);
    };

    const onKey = (e: KeyboardEvent): void => {
      const tag = (document.activeElement?.tagName ?? '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const key = e.key.toLowerCase();
      const idx = SECRET_COMBOS.findIndex((c) => c.key === key);
      if (idx >= 0) {
        e.preventDefault();
        handleIndexPick(idx);
      }
    };

    window.addEventListener('opd:gamepad-combo', onCombo);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('opd:gamepad-combo', onCombo);
      window.removeEventListener('keydown', onKey);
    };
  }, [
    isHotseat,
    trade,
    me,
    hasSubmitted,
    step,
    mySquad,
    oppSquad,
    protectedId,
    activeOpponent,
    targetPlayerId,
    ctrl,
  ]);

  if (!roomState || !trade || !me) return null;

  const pMap = new Map(roomState.participants.map((p) => [p.id, p]));
  const homeParticipant = roomState.participants[0] ?? me;
  const awayParticipant =
    activeOpponent && activeOpponent.id !== homeParticipant.id
      ? activeOpponent
      : (roomState.participants[1] ?? roomState.participants[0] ?? me);

  // During SELECTING, active team is ALWAYS on the LEFT (exact PES 2018 behavior!)
  const isSelecting = trade.subPhase === 'SELECTING';
  const leftParticipant =
    isSelecting && step === 'TARGET' ? (activeOpponent ?? awayParticipant) : isSelecting ? me : homeParticipant;
  const rightParticipant =
    isSelecting && step === 'TARGET' ? me : isSelecting ? (activeOpponent ?? awayParticipant) : awayParticipant;

  const leftSquad =
    leftParticipant.id === me.id
      ? mySquad
      : leftParticipant.id === activeOpponent?.id
        ? oppSquad
        : getOrderedSquad(leftParticipant, playerMap);
  const rightSquad =
    rightParticipant.id === me.id
      ? mySquad
      : rightParticipant.id === activeOpponent?.id
        ? oppSquad
        : getOrderedSquad(rightParticipant, playerMap);

  const activeHeaderText =
    step === 'TARGET'
      ? t('trade.selectTargetHeader')
      : step === 'PROTECT'
        ? t('trade.selectProtectHeader')
        : t('trade.selectUnwantedHeader');

  const currentCheckedId =
    step === 'TARGET' ? targetPlayerId : step === 'PROTECT' ? protectedId : unwantedId;

  const canConfirmStep =
    step === 'TARGET'
      ? targetPlayerId !== null && activeOpponent !== null
      : step === 'PROTECT'
        ? protectedId !== null
        : unwantedId !== null && targetPlayerId !== null && protectedId !== null && activeOpponent !== null;

  const handleConfirmStep = (): void => {
    if (!canConfirmStep) return;
    audioEngine.play('lock');
    if (step === 'TARGET') {
      setStep('PROTECT');
    } else if (step === 'PROTECT') {
      setStep('UNWANTED');
    } else if (activeOpponent && targetPlayerId && protectedId && unwantedId) {
      ctrl.submitBlindTrade(
        {
          protectedPlayerIds: [protectedId],
          targetParticipantId: activeOpponent.id,
          targetPlayerId,
          unwantedPlayerId: unwantedId,
        },
        me.id,
      );
    }
  };

  const handleSelectCard = (pid: number): void => {
    if (!isSelecting || hasSubmitted) return;
    setInspectedPlayerId(pid);
    if (step === 'TARGET') {
      audioEngine.play('tick');
      setTargetPlayerId((prev) => (prev === pid ? null : pid));
    } else if (step === 'PROTECT') {
      audioEngine.play('lock');
      setUsedSecretComboInProtect(false);
      setProtectedId((prev) => {
        const next = prev === pid ? null : pid;
        if (next === unwantedId) setUnwantedId(null);
        return next;
      });
    } else if (step === 'UNWANTED') {
      if (pid === protectedId) return;
      audioEngine.play('tick');
      setUnwantedId((prev) => (prev === pid ? null : pid));
    }
  };

  const inspectedPlayer =
    (inspectedPlayerId !== null ? playerMap.get(inspectedPlayerId) : undefined) ??
    (currentCheckedId !== null && !isHotseat ? playerMap.get(currentCheckedId) : undefined) ??
    leftSquad[0] ??
    null;

  const detailStats = inspectedPlayer
    ? inspectedPlayer.stats.isGk
      ? ([
          ['DIV', inspectedPlayer.stats.pac],
          ['HAN', inspectedPlayer.stats.sho],
          ['KIC', inspectedPlayer.stats.pas],
          ['REF', inspectedPlayer.stats.dri],
          ['SPD', inspectedPlayer.stats.def],
          ['POS', inspectedPlayer.stats.phy],
        ] as const)
      : ([
          ['PAC', inspectedPlayer.stats.pac],
          ['SHO', inspectedPlayer.stats.sho],
          ['PAS', inspectedPlayer.stats.pas],
          ['DRI', inspectedPlayer.stats.dri],
          ['DEF', inspectedPlayer.stats.def],
          ['PHY', inspectedPlayer.stats.phy],
        ] as const)
    : [];

  return (
    <div className="relative flex h-full w-full flex-col gap-2 px-4 py-2.5 lg:px-6">
      {roomState.playMode === 'ONLINE' && roomState.participants.length < 2 && isHost && (
        <div className="flex shrink-0 items-center justify-between gap-3 rounded-[3px] border border-[#E5484D]/60 bg-[#221013] px-4 py-1 text-xs">
          <span className="font-semibold text-[#FFD7D9]">{t('lobby.insufficientPlayersBanner')}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => ctrl.returnToLobby()}
              className="rounded-[2px] border border-white/20 bg-[#171D24] px-3 py-0.5 font-display text-[11px] font-bold uppercase text-white"
            >
              {t('lobby.returnToLobby')}
            </button>
            <button
              type="button"
              onClick={() => ctrl.convertToSoloExport()}
              className="rounded-[2px] bg-[#B8FF2C] px-3 py-0.5 font-display text-[11px] font-extrabold uppercase text-[#080A0D]"
            >
              {t('lobby.continueSolo')}
            </button>
          </div>
        </div>
      )}

      {/* Compact Top Broadcast Header + 3-Step Indicator */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[3px] border border-white/10 bg-[#101419] px-3.5 py-2">
        <div className="flex items-center gap-2.5">
          <ArrowLeftRight className="h-4.5 w-4.5 text-[#B8FF2C]" />
          <h1 className="font-display text-xl font-extrabold italic uppercase leading-none lg:text-2xl">
            {t('trade.title')}
          </h1>
          <span className="rounded-[2px] bg-[#B8FF2C] px-2 py-0.5 font-display text-[11px] font-extrabold uppercase text-[#080A0D] tabular-nums">
            {t('trade.roundBadge', { current: trade.currentRound, total: trade.totalRounds })}
          </span>
        </div>

        {isSelecting && (
          <div className="flex items-center gap-1">
            {([
              ['TARGET', t('trade.step1Short')],
              ['PROTECT', t('trade.step2Short')],
              ['UNWANTED', t('trade.step3Short')],
            ] as const).map(([s, label]) => (
              <span
                key={s}
                className={`rounded-[2px] border px-2.5 py-0.5 font-display text-[11px] font-extrabold uppercase tracking-wider ${
                  step === s
                    ? 'border-[#B8FF2C] bg-[#B8FF2C] text-[#080A0D]'
                    : 'border-white/12 bg-[#080A0D] text-[#98A2B3]'
                }`}
              >
                {label}
              </span>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2">
          {isSelecting && step === 'TARGET' && opponents.length > 1 && (
            <div className="flex items-center gap-1">
              {opponents.map((opp) => (
                <button
                  key={opp.id}
                  type="button"
                  onClick={() => {
                    setSelectedOpponentId(opp.id);
                    setTargetPlayerId(null);
                  }}
                  className={`flex items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[11px] font-bold ${
                    activeOpponent?.id === opp.id
                      ? 'border-[#B8FF2C] bg-[#18210E] text-white'
                      : 'border-white/15 bg-[#080A0D] text-[#98A2B3]'
                  }`}
                >
                  <ClubCrest club={opp.clubId ? clubMap.get(opp.clubId) : undefined} size={14} />
                  <span>{opp.name}</span>
                </button>
              ))}
            </div>
          )}
          <span className="rounded-[2px] border border-white/15 bg-[#080A0D] px-2.5 py-0.5 font-display text-xs font-bold uppercase text-[#B8FF2C] tabular-nums">
            {me.name} · {trade.submittedParticipantIds.length}/{roomState.participants.length}
          </span>
        </div>
      </div>

      {/* Blind combo confirmation flash (positioned away from top step tabs!) */}
      {blindFlash && (
        <div className="pointer-events-none fixed right-5 bottom-12 z-50">
          <div className="flex items-center gap-2 rounded-[3px] border border-[#B8FF2C] bg-[#141E09] px-4 py-1.5 font-display text-sm font-extrabold uppercase tracking-wider text-[#B8FF2C] shadow-xl">
            <Check className="h-4 w-4" />
            {t('trade.secretSubmitted')}
          </div>
        </div>
      )}

      {/* ALWAYS-VISIBLE SIDE-BY-SIDE 4x6 PES 2018 DUAL-SQUAD BOARD */}
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-2.5">
        <SquadBoardPanel
          participant={leftParticipant}
          club={leftParticipant.clubId ? clubMap.get(leftParticipant.clubId) : undefined}
          squad={leftSquad}
          playerMap={playerMap}
          avgOverall={computeTeamAverageOverall(leftParticipant.roster, playerMap, false)}
          subHeader={isSelecting ? activeHeaderText : t('trade.sideHome')}
          active={isSelecting && !hasSubmitted}
          dimmed={!isSelecting || hasSubmitted}
          showCheckboxes={isSelecting && !hasSubmitted}
          hideCheckedVisual={false}
          checkedId={currentCheckedId}
          disabledProtectedId={step === 'UNWANTED' && !usedSecretComboInProtect ? protectedId : null}
          acquiredIds={acquiredIds}
          showCombos={isHotseat && isSelecting && !hasSubmitted}
          gpStyle={gpStyle}
          onHoverPlayer={(pid) => setInspectedPlayerId(pid)}
          onClickPlayer={handleSelectCard}
          footerBar={
            isSelecting && !hasSubmitted ? (
              <div className="mt-1.5 flex shrink-0 items-center gap-1.5">
                {step !== 'TARGET' && (
                  <button
                    type="button"
                    onClick={() => {
                      audioEngine.play('back');
                      setStep((prev) => (prev === 'UNWANTED' ? 'PROTECT' : 'TARGET'));
                    }}
                    className="flex h-8 shrink-0 items-center gap-1 rounded-[3px] border border-white/15 bg-[#171D24] px-3 font-display text-xs font-bold uppercase text-[#C6D0DC] hover:border-white/40"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    {t('trade.backStep')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!canConfirmStep}
                  onClick={handleConfirmStep}
                  className={`h-8 flex-1 rounded-[3px] font-display text-sm font-extrabold uppercase tracking-[0.18em] transition-colors ${
                    canConfirmStep
                      ? 'bg-[#B8FF2C] text-[#080A0D] hover:bg-[#ccff66]'
                      : 'cursor-not-allowed bg-[#2A3038] text-white/30'
                  }`}
                >
                  {t('trade.okConfirm')}
                </button>
              </div>
            ) : undefined
          }
        />

        <SquadBoardPanel
          participant={rightParticipant}
          club={rightParticipant.clubId ? clubMap.get(rightParticipant.clubId) : undefined}
          squad={rightSquad}
          playerMap={playerMap}
          avgOverall={computeTeamAverageOverall(rightParticipant.roster, playerMap, false)}
          subHeader={
            !isSelecting
              ? t('trade.sideAway')
              : step === 'TARGET'
                ? t('trade.yourSquad')
                : t('trade.opponentSquad')
          }
          active={false}
          dimmed
          showCheckboxes={false}
          hideCheckedVisual
          checkedId={null}
          disabledProtectedId={null}
          acquiredIds={acquiredIds}
          showCombos={false}
          gpStyle={gpStyle}
          onHoverPlayer={(pid) => setInspectedPlayerId(pid)}
        />
      </div>

      {/* Bottom Compact Player Details Strip (PES △ Details equivalent) */}
      {isSelecting && inspectedPlayer && (
        <div className="flex h-[38px] shrink-0 items-center justify-between gap-4 rounded-[3px] border border-white/10 bg-[#101419] px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <ClubCrest club={clubMap.get(inspectedPlayer.fromTeamId)} size={20} />
            <span className="truncate font-display text-base font-extrabold uppercase text-white">
              {inspectedPlayer.name}
            </span>
            <span className={`font-display text-xs font-extrabold uppercase ${posColorClass(inspectedPlayer.primaryPos)}`}>
              {POSITION_LABELS[inspectedPlayer.primaryPos] ?? 'CM'}
            </span>
            <span className="font-display text-sm font-extrabold text-[#F4D980] tabular-nums">
              {inspectedPlayer.overall}
            </span>
            {isHotseat && (
              <span className="hidden text-[10px] text-[#98A2B3] xl:inline">
                {t('trade.secretComboHint')}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-3 tabular-nums">
            {detailStats.map(([lbl, val]) => (
              <div key={lbl} className="flex items-baseline gap-1">
                <span className="font-display text-sm font-extrabold text-white">{val}</span>
                <span className="text-[9px] font-bold text-[#98A2B3]">
                  {t(`draft.stats.${lbl}`)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Online waiting overlay after submitting secret choices */}
      {isSelecting && hasSubmitted && !isHotseat && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#080A0D]/72 backdrop-blur-[2px]">
          <div className="rounded-[4px] border border-[#B8FF2C]/50 bg-[#101419] px-10 py-7 text-center shadow-2xl">
            <ShieldCheck className="mx-auto mb-3 h-11 w-11 text-[#B8FF2C]" />
            <h2 className="font-display text-3xl font-extrabold uppercase text-white">
              {t('trade.secretSubmitted')}
            </h2>
            <p className="mt-2 text-sm text-[#98A2B3]">
              {t('trade.waitingOthers', {
                done: trade.submittedParticipantIds.length,
                total: roomState.participants.length,
              })}
            </p>
          </div>
        </div>
      )}

      {/* REVEAL_TARGETS FLOATING SPOTLIGHT MODAL OVER DIMMED DUAL SQUADS */}
      {trade.subPhase === 'REVEAL_TARGETS' && (
        <div
          data-gp-modal="true"
          className="absolute inset-0 z-30 flex items-center justify-center bg-[#080A0D]/72 p-6 backdrop-blur-[2px]"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.22 }}
            className="w-full max-w-[680px] overflow-hidden rounded-[4px] border border-white/20 bg-[#101419] shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
          >
            {/* Stadium Floodlight Spotlight Banner */}
            <div
              className="relative flex flex-wrap items-end justify-center gap-6 px-6 pt-5 pb-4"
              style={{
                background:
                  'radial-gradient(ellipse 35% 90% at 15% 0%, rgba(255,255,255,0.22), transparent 65%), radial-gradient(ellipse 35% 90% at 85% 0%, rgba(255,255,255,0.22), transparent 65%), linear-gradient(180deg, #101419 0%, #192228 76%, #18361c 100%)',
              }}
            >
              {trade.revealedTargets.map((item) => {
                const stealer = pMap.get(item.participantId);
                const owner = pMap.get(item.targetParticipantId);
                const targetPlayer = playerMap.get(item.targetPlayerId);
                if (!targetPlayer) return null;
                return (
                  <div key={item.participantId} className="flex flex-col items-center text-center">
                    <span className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#B8FF2C]">
                      {stealer?.name} ← {owner?.name}
                    </span>
                    <div className="relative flex items-end gap-2">
                      <PlayerPortrait
                        url={targetPlayer.portraitUrl}
                        alt={targetPlayer.shortName}
                        className="h-[74px] w-[74px] object-contain object-bottom drop-shadow-[0_6px_14px_rgba(0,0,0,0.75)]"
                      />
                      <div className="pb-1 text-left leading-none">
                        <div className="font-display text-3xl font-extrabold text-[#F4D980] tabular-nums">
                          {targetPlayer.overall}
                        </div>
                        <div className={`font-display text-xs font-extrabold uppercase ${posColorClass(targetPlayer.primaryPos)}`}>
                          {POSITION_LABELS[targetPlayer.primaryPos]}
                        </div>
                      </div>
                    </div>
                    <div className="mt-1 font-display text-lg font-extrabold uppercase text-white">
                      {targetPlayer.shortName}
                    </div>
                    <div className="mt-1 inline-flex items-center gap-1 rounded-[2px] border border-[#F5A623]/45 bg-[#1D1609]/90 px-2 py-0.5 font-display text-[10px] font-extrabold uppercase tracking-wider text-[#F5A623]">
                      <Lock className="h-3 w-3" />
                      {t('trade.protectionUnknown')}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col items-center gap-3 px-6 py-5 text-center">
              <h2 className="font-display text-3xl font-extrabold italic uppercase leading-none text-white">
                {t('trade.revealTargetsTitle')}
              </h2>
              <div className="flex flex-col gap-1 text-xs text-[#C6D0DC]">
                {trade.revealedTargets.map((item) => (
                  <div key={item.participantId}>
                    {t('trade.targetLine', {
                      stealer: pMap.get(item.participantId)?.name ?? '?',
                      owner: pMap.get(item.targetParticipantId)?.name ?? '?',
                      player: playerMap.get(item.targetPlayerId)?.name ?? `#${item.targetPlayerId}`,
                    })}
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-[#98A2B3]">{t('trade.revealTargetsSub')}</p>

              {isHost ? (
                <button
                  type="button"
                  data-gp-initial="true"
                  onClick={() => ctrl.advanceTradeReveal()}
                  className="mt-1 h-11 w-full rounded-[3px] bg-[#B8FF2C] font-display text-xl font-extrabold italic uppercase tracking-[0.16em] text-[#080A0D] hover:bg-[#ccff66]"
                >
                  {t('trade.revealResultsBtn')}
                </button>
              ) : (
                <div className="text-xs text-[#98A2B3]">{t('trade.waitingHostReveal')}</div>
              )}
            </div>
          </motion.div>
        </div>
      )}

      {/* REVEAL_RESULTS FLOATING SPOTLIGHT MODAL OVER UPDATED DUAL SQUADS */}
      {trade.subPhase === 'REVEAL_RESULTS' && (
        <div
          data-gp-modal="true"
          className="absolute inset-0 z-30 flex items-center justify-center bg-[#080A0D]/72 p-6 backdrop-blur-[2px]"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.22 }}
            className="w-full max-w-[740px] overflow-hidden rounded-[4px] border border-white/20 bg-[#101419] shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
          >
            <div
              className="relative flex flex-wrap items-stretch justify-center gap-4 px-5 pt-5 pb-4"
              style={{
                background:
                  'radial-gradient(ellipse 35% 90% at 15% 0%, rgba(255,255,255,0.2), transparent 65%), radial-gradient(ellipse 35% 90% at 85% 0%, rgba(255,255,255,0.2), transparent 65%), linear-gradient(180deg, #101419 0%, #192228 76%, #18361c 100%)',
              }}
            >
              {trade.revealedResults.map((res) => {
                const stealer = pMap.get(res.stealerId);
                const victim = pMap.get(res.victimId);
                const target = playerMap.get(res.targetPlayerId);
                const sentBack = res.sentBackPlayerId ? playerMap.get(res.sentBackPlayerId) : null;
                const protectedNames = res.protectedByVictimIds
                  .map((id) => playerMap.get(id)?.shortName ?? `#${id}`)
                  .join(', ');
                const stolen = res.status === 'STOLEN';
                return (
                  <div
                    key={res.stealerId}
                    className={`flex w-[280px] flex-col items-center rounded-[4px] border p-3.5 text-center ${
                      stolen ? 'border-[#B8FF2C]/70 bg-[#111A09]/92' : 'border-[#E5484D]/70 bg-[#1F0F12]/92'
                    }`}
                  >
                    <div
                      className={`mb-2 inline-flex items-center gap-1 rounded-[2px] px-2.5 py-0.5 font-display text-xs font-extrabold uppercase tracking-wider ${
                        stolen ? 'bg-[#B8FF2C] text-[#080A0D]' : 'bg-[#E5484D] text-white'
                      }`}
                    >
                      {stolen ? <Zap className="h-3.5 w-3.5" /> : <Shield className="h-3.5 w-3.5" />}
                      {stolen ? t('trade.statusStolen') : t('trade.statusBlocked')}
                    </div>

                    <div className="text-[11px] font-semibold text-[#C6D0DC]">
                      {stealer?.name} ← {victim?.name}
                    </div>

                    {target && (
                      <div className="my-2 flex items-center gap-2.5">
                        <PlayerPortrait
                          url={target.portraitUrl}
                          alt={target.shortName}
                          className="h-14 w-14 object-contain object-bottom"
                        />
                        <div className="text-left leading-tight">
                          <div className="font-display text-xl font-extrabold uppercase text-white">
                            {target.shortName}
                          </div>
                          <div className="font-display text-xs font-extrabold tabular-nums">
                            <span className="text-[#F4D980]">{target.overall}</span>{' '}
                            <span className={posColorClass(target.primaryPos)}>
                              {POSITION_LABELS[target.primaryPos]}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {stolen && sentBack && (
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#D0D7E2]">
                        <PlayerPortrait
                          url={sentBack.portraitUrl}
                          alt={sentBack.shortName}
                          className="h-7 w-7 object-contain"
                        />
                        <span>
                          {res.swapMode === 'MUTUAL'
                            ? t('trade.mutualSwap', { name: sentBack.shortName })
                            : t('trade.unwantedSent', { name: sentBack.shortName })}
                        </span>
                      </div>
                    )}

                    <div className="mt-1.5 text-[10px] text-[#98A2B3]">
                      {t('trade.protectedList', { names: protectedNames })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col items-center gap-3 px-6 py-4 text-center">
              <h2 className="font-display text-3xl font-extrabold italic uppercase leading-none text-white">
                {t('trade.revealResultsTitle')}
              </h2>

              {isHost ? (
                <button
                  type="button"
                  data-gp-initial="true"
                  onClick={() => ctrl.advanceTradeReveal()}
                  className="h-11 w-full rounded-[3px] bg-[#B8FF2C] font-display text-xl font-extrabold italic uppercase tracking-[0.16em] text-[#080A0D] hover:bg-[#ccff66]"
                >
                  {trade.currentRound < trade.totalRounds
                    ? t('trade.nextRoundBtn')
                    : t('trade.finishTradeBtn')}
                </button>
              ) : (
                <div className="text-xs text-[#98A2B3]">{t('trade.waitingHostReveal')}</div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}

interface SquadBoardPanelProps {
  participant: Participant;
  club?: ClubEntry;
  squad: readonly PlayerCatalogEntry[];
  playerMap: ReadonlyMap<number, PlayerCatalogEntry>;
  avgOverall: number;
  subHeader: string;
  active: boolean;
  dimmed: boolean;
  showCheckboxes: boolean;
  hideCheckedVisual: boolean;
  checkedId: number | null;
  disabledProtectedId: number | null;
  acquiredIds: ReadonlySet<number>;
  showCombos: boolean;
  gpStyle: GamepadButtonStyle;
  onHoverPlayer: (playerId: number) => void;
  onClickPlayer?: (playerId: number) => void;
  footerBar?: React.ReactNode;
}

function SquadBoardPanel({
  participant,
  club,
  squad,
  avgOverall,
  subHeader,
  active,
  dimmed,
  showCheckboxes,
  hideCheckedVisual,
  checkedId,
  disabledProtectedId,
  acquiredIds,
  showCombos,
  gpStyle,
  onHoverPlayer,
  onClickPlayer,
  footerBar,
}: SquadBoardPanelProps) {
  const { t } = useTranslation();
  const c1 = club?.color1 ?? { r: 22, g: 38, b: 48 };
  const accentHex = `rgb(${c1.r}, ${c1.g}, ${c1.b})`;

  return (
    <div
      className={`flex min-h-0 flex-col overflow-hidden rounded-[4px] border p-2 ${
        active
          ? 'border-[#B8FF2C]/55 bg-[#101419]'
          : 'border-white/10 bg-[#0B0E12]'
      } ${dimmed ? 'opacity-65' : 'opacity-100'}`}
    >
      {/* Club Header Banner */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 rounded-t-[2px] border-l-4 px-2.5 py-1.5"
        style={{
          borderLeftColor: active ? '#B8FF2C' : accentHex,
          background: active
            ? 'linear-gradient(90deg, rgba(184,255,44,0.16) 0%, rgba(23,29,36,0.95) 60%)'
            : 'linear-gradient(90deg, rgba(255,255,255,0.06) 0%, rgba(16,20,25,0.95) 65%)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <ClubCrest club={club} size={26} />
          <div className="min-w-0">
            <div className="truncate font-display text-base font-extrabold uppercase leading-none text-white lg:text-lg">
              {club?.name ?? participant.name}
            </div>
            <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-[#B8FF2C]">
              {participant.name}
            </div>
          </div>
        </div>
        <span className="shrink-0 font-display text-[11px] font-bold uppercase tracking-wider text-[#C6D0DC] tabular-nums">
          {t('trade.squadSummary', { avg: avgOverall || '--' })}
        </span>
      </div>

      {/* Sub-header Bar */}
      <div
        className={`mb-1.5 shrink-0 rounded-b-[2px] px-2.5 py-0.5 font-display text-[11px] font-extrabold uppercase tracking-[0.14em] ${
          active ? 'bg-[#1D2A10] text-[#B8FF2C]' : 'bg-[#151A22] text-[#98A2B3]'
        }`}
      >
        {subHeader}
      </div>

      {/* PES 2018 4x6 Grid (23 Players + 1 Squad Summary Tile) */}
      <div className="grid min-h-0 flex-1 grid-cols-4 grid-rows-6 gap-1">
        {squad.slice(0, 23).map((p, idx) => {
          const isChecked = !hideCheckedVisual && checkedId === p.playerId;
          const isLockedProtected = disabledProtectedId === p.playerId;
          const isAcquired = acquiredIds.has(p.playerId);
          const combo = SECRET_COMBOS[idx];

          return (
            <button
              key={p.playerId}
              type="button"
              disabled={!onClickPlayer || isLockedProtected}
              onMouseEnter={() => onHoverPlayer(p.playerId)}
              onFocus={() => onHoverPlayer(p.playerId)}
              onClick={() => onClickPlayer?.(p.playerId)}
              className={`group relative flex min-h-0 flex-col justify-between overflow-hidden rounded-[2px] border px-1.5 py-1 text-left transition-colors ${
                isLockedProtected
                  ? 'cursor-not-allowed border-white/[0.06] bg-[#0B0D11] opacity-35 grayscale'
                  : isChecked
                    ? 'border-[#B8FF2C] bg-[#1C270D]'
                    : active
                      ? 'border-white/12 bg-[#161C24] hover:border-[#B8FF2C]/70 hover:bg-[#1E2630]'
                      : 'cursor-default border-white/[0.07] bg-[#11151B]'
              }`}
            >
              {/* Top Row: Checkbox / Combo / Lock */}
              <div className="flex shrink-0 items-center justify-between gap-1">
                {showCheckboxes && !isLockedProtected ? (
                  <span
                    className={`flex h-3 w-3 shrink-0 items-center justify-center rounded-[1px] border ${
                      isChecked
                        ? 'border-[#B8FF2C] bg-[#B8FF2C] text-[#080A0D]'
                        : 'border-white/35 bg-black/50'
                    }`}
                  >
                    {isChecked && <Check className="h-2.5 w-2.5" strokeWidth={3.5} />}
                  </span>
                ) : isLockedProtected ? (
                  <Lock className="h-3 w-3 text-[#F5A623]" />
                ) : (
                  <span className="h-3 w-3" />
                )}

                {showCombos && combo && !isLockedProtected ? (
                  <span className="rounded-[1px] bg-white/12 px-1 font-display text-[8.5px] font-bold leading-tight text-[#E2E8F0]">
                    {gpStyle === 'PS' ? combo.ps : combo.xbox}
                    <span className="ml-0.5 font-mono text-[7.5px] text-[#98A2B3] uppercase">
                      {combo.key}
                    </span>
                  </span>
                ) : isAcquired ? (
                  <span className="rounded-[1px] bg-[#B8FF2C]/20 px-1 font-display text-[8px] font-extrabold text-[#B8FF2C]">
                    {t('trade.acquiredTag')}
                  </span>
                ) : null}
              </div>

              {/* Middle: Pos + Miniface + OVR */}
              <div className="relative flex min-h-0 flex-1 items-end justify-between gap-0.5">
                <span className={`z-10 font-display text-[9px] font-extrabold uppercase leading-none ${posColorClass(p.primaryPos)}`}>
                  {POSITION_LABELS[p.primaryPos] ?? 'CM'}
                </span>
                <PlayerPortrait
                  url={p.portraitUrl}
                  alt={p.shortName}
                  className="pointer-events-none h-[34px] w-[34px] object-contain object-bottom xl:h-[42px] xl:w-[42px]"
                />
                <span className="z-10 font-display text-[17px] font-extrabold leading-none text-[#F4D980] tabular-nums xl:text-[20px]">
                  {p.overall}
                </span>
              </div>

              {/* Bottom Nameplate */}
              <div className="truncate text-center font-display text-[10px] font-bold uppercase leading-none tracking-tight text-[#F1F5F9]">
                {p.shortName || p.name}
              </div>
            </button>
          );
        })}

        {/* 24th Cell: Squad Summary Card */}
        <div className="flex flex-col items-center justify-center rounded-[2px] border border-dashed border-white/10 bg-[#0D1116] p-1 text-center">
          <ClubCrest club={club} size={22} />
          <div className="mt-1 font-display text-xs font-extrabold text-[#F4D980] tabular-nums">
            {avgOverall || '--'}
          </div>
          <div className="text-[8px] font-bold uppercase tracking-wider text-[#6E7785]">
            23 / 23
          </div>
        </div>
      </div>

      {footerBar}
    </div>
  );
}
