import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Award, Lock, Pencil, Play, Trash2, Trophy, Home } from 'lucide-react';
import type { BracketMatch } from '../../shared/types';
import { audioEngine } from '../audio/audioEngine';
import { ClubCrest } from '../components/ClubCrest';
import { getRoomController, useAppStore } from '../store/useAppStore';

export function TournamentScreen() {
  const { t } = useTranslation();
  const roomState = useAppStore((s) => s.roomState);
  const clubMap = useAppStore((s) => s.clubMap);
  const leaveRoomToHome = useAppStore((s) => s.leaveRoomToHome);
  const setScreen = useAppStore((s) => s.setScreen);

  const [editingMatch, setEditingMatch] = useState<{ match: BracketMatch; isEdit: boolean } | null>(null);
  const [scoreA, setScoreA] = useState('0');
  const [scoreB, setScoreB] = useState('0');
  const [penA, setPenA] = useState('');
  const [penB, setPenB] = useState('');

  const tournament = roomState?.tournament;
  const championId = tournament?.championId ?? null;

  useEffect(() => {
    if (championId) {
      audioEngine.play('champion');
    }
  }, [championId]);

  if (!roomState || !tournament) return null;
  const ctrl = getRoomController();
  const isHost = ctrl.isLocalHost();
  const pMap = new Map(roomState.participants.map((p) => [p.id, p]));

  const rounds: BracketMatch['round'][] = ['QF', 'SF', 'THIRD_PLACE', 'FINAL', 'FRIENDLY'];
  const grouped = rounds
    .map((r) => ({ round: r, matches: tournament.matches.filter((m) => m.round === r) }))
    .filter((g) => g.matches.length > 0);

  const openScoreModal = (match: BracketMatch, isEdit: boolean): void => {
    setScoreA(match.scoreA !== null ? String(match.scoreA) : '0');
    setScoreB(match.scoreB !== null ? String(match.scoreB) : '0');
    setPenA(match.penA !== null ? String(match.penA) : '');
    setPenB(match.penB !== null ? String(match.penB) : '');
    setEditingMatch({ match, isEdit });
  };

  const handleConfirmScore = (): void => {
    if (!editingMatch) return;
    const sa = Number.parseInt(scoreA, 10);
    const sb = Number.parseInt(scoreB, 10);
    const pa = penA.trim() === '' ? null : Number.parseInt(penA, 10);
    const pb = penB.trim() === '' ? null : Number.parseInt(penB, 10);
    const ok = ctrl.submitScore(editingMatch.match.id, sa, sb, pa, pb, editingMatch.isEdit);
    if (ok) {
      audioEngine.play('confirm');
      setEditingMatch(null);
    }
  };

  const champion = tournament.championId ? pMap.get(tournament.championId) : undefined;
  const runnerUp = tournament.runnerUpId ? pMap.get(tournament.runnerUpId) : undefined;
  const thirdPlace = tournament.thirdPlaceId ? pMap.get(tournament.thirdPlaceId) : undefined;

  return (
    <div className="flex h-full w-full flex-col gap-3 px-6 py-4 lg:px-8">
      {roomState.playMode === 'ONLINE' && roomState.participants.length < 2 && isHost && (
        <div className="flex shrink-0 items-center justify-between gap-3 border border-[#E5484D]/60 bg-[#221013] px-4 py-1.5 text-xs">
          <span className="font-semibold text-[#FFD7D9]">{t('lobby.insufficientPlayersBanner')}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => ctrl.returnToLobby()}
              className="border border-white/20 bg-[#171D24] px-3 py-1 font-display text-[11px] font-bold uppercase text-white"
            >
              {t('lobby.returnToLobby')}
            </button>
            <button
              type="button"
              onClick={() => ctrl.convertToSoloExport()}
              className="bg-[#B8FF2C] px-3 py-1 font-display text-[11px] font-extrabold uppercase text-[#080A0D]"
            >
              {t('lobby.continueSolo')}
            </button>
          </div>
        </div>
      )}
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border border-white/10 bg-[#101419] px-5 py-3">
        <div className="flex items-center gap-3">
          <Trophy className="h-6 w-6 text-[#D9B24C]" />
          <h1 className="font-display text-3xl font-extrabold italic uppercase">
            {tournament.gameMode === 'FRIENDLY_1V1'
              ? t('tournament.friendlyTitle')
              : t('tournament.title')}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {isHost && roomState.phase === 'FINISHED' && (
            <button
              type="button"
              onClick={() => ctrl.startNewDraftSameLobby()}
              className="chamfer-sm flex items-center gap-1.5 bg-[#B8FF2C] px-4 py-2 font-display text-sm font-extrabold uppercase text-[#080A0D]"
            >
              <Play className="h-4 w-4" />
              {t('tournament.newDraftSameLobby')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setScreen('CLEAN')}
            className="flex items-center gap-1.5 border border-white/15 bg-[#171D24] px-3 py-2 font-display text-xs font-bold uppercase hover:border-[#F5A623]"
          >
            <Trash2 className="h-3.5 w-3.5 text-[#F5A623]" />
            {t('tournament.openClean')}
          </button>
          <button
            type="button"
            onClick={() => void leaveRoomToHome()}
            className="flex items-center gap-1.5 border border-white/15 bg-[#171D24] px-3 py-2 font-display text-xs font-bold uppercase hover:border-white/40"
          >
            <Home className="h-3.5 w-3.5" />
            {t('tournament.goHome')}
          </button>
        </div>
      </div>

      {/* Champion Podium Banner */}
      {roomState.phase === 'FINISHED' && champion && (
        <div className="chamfer-md flex shrink-0 flex-wrap items-center justify-between gap-4 border border-[#D9B24C]/70 bg-[#1B1609] px-6 py-4">
          <div className="flex items-center gap-4">
            <Award className="h-10 w-10 text-[#F4D980]" />
            <div>
              <div className="font-display text-xs font-bold uppercase tracking-[0.28em] text-[#F4D980]">
                {t('tournament.championTitle')}
              </div>
              <div className="font-display text-4xl font-extrabold italic uppercase leading-none text-white">
                {champion.name}
              </div>
            </div>
          </div>
          <div className="flex gap-6 text-xs uppercase tracking-wider text-[#C6D0DC]">
            {runnerUp && (
              <div>
                <div className="text-[10px] text-[#98A2B3]">{t('tournament.runnerUp')}</div>
                <div className="font-display text-xl font-extrabold">{runnerUp.name}</div>
              </div>
            )}
            {thirdPlace && (
              <div>
                <div className="text-[10px] text-[#98A2B3]">{t('tournament.thirdPlace')}</div>
                <div className="font-display text-xl font-extrabold">{thirdPlace.name}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bracket Columns */}
      <div className="opd-scroll grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        {grouped.map((g) => (
          <div key={g.round} className="flex flex-col gap-2.5">
            <div className="border-b border-[#B8FF2C]/40 pb-1 font-display text-sm font-extrabold uppercase tracking-[0.2em] text-[#B8FF2C]">
              {t(`tournament.rounds.${g.round}`)}
            </div>
            {g.matches.map((m) => {
              const pA = m.participantAId ? pMap.get(m.participantAId) : undefined;
              const pB = m.participantBId ? pMap.get(m.participantBId) : undefined;
              const isLocked = m.status === 'LOCKED_FOR_THIRD_PLACE';
              const isBye = m.status === 'BYE';
              const isDone = m.status === 'DONE';
              const canEdit =
                isHost &&
                isDone &&
                !(
                  (m.nextWinMatchId && tournament.matches.find((x) => x.id === m.nextWinMatchId)?.status === 'DONE') ||
                  (m.nextLoseMatchId && tournament.matches.find((x) => x.id === m.nextLoseMatchId)?.status === 'DONE')
                );

              return (
                <div
                  key={m.id}
                  className={`chamfer-sm border p-3 ${
                    isLocked
                      ? 'border-[#F5A623]/40 bg-[#18130A]'
                      : isDone
                        ? 'border-[#B8FF2C]/35 bg-[#101419]'
                        : isBye
                          ? 'border-white/[0.06] bg-[#0C0F14] opacity-70'
                          : m.status === 'READY'
                            ? 'border-white/25 bg-[#141A22]'
                            : 'border-white/[0.08] bg-[#0F1318]'
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
                    <span className="text-[#98A2B3]">{m.id}</span>
                    {isBye && (
                      <span className="bg-white/15 px-1.5 py-0.5 text-[#C6D0DC]">
                        {t('tournament.bye')}
                      </span>
                    )}
                    {isLocked && (
                      <span className="flex items-center gap-1 text-[#F5A623]">
                        <Lock className="h-3 w-3" />
                        {t('tournament.lockedForThird')}
                      </span>
                    )}
                  </div>

                  {/* Team A */}
                  <div className="flex items-center justify-between border-b border-white/[0.06] py-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <ClubCrest club={pA?.clubId ? clubMap.get(pA.clubId) : undefined} size={22} />
                      <span
                        className={`truncate font-display text-lg font-bold uppercase ${
                          m.winnerId && m.winnerId === pA?.id ? 'text-[#B8FF2C]' : 'text-[#F4F6F8]'
                        }`}
                      >
                        {pA?.name ?? '—'}
                      </span>
                    </div>
                    <span className="font-display text-xl font-extrabold tabular-nums">
                      {m.scoreA ?? '-'}
                      {m.penA !== null && (
                        <span className="ml-1 text-xs text-[#F5A623]">({m.penA})</span>
                      )}
                    </span>
                  </div>

                  {/* Team B */}
                  <div className="flex items-center justify-between py-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <ClubCrest club={pB?.clubId ? clubMap.get(pB.clubId) : undefined} size={22} />
                      <span
                        className={`truncate font-display text-lg font-bold uppercase ${
                          m.winnerId && m.winnerId === pB?.id ? 'text-[#B8FF2C]' : 'text-[#F4F6F8]'
                        }`}
                      >
                        {pB?.name ?? (isBye ? t('tournament.bye') : '—')}
                      </span>
                    </div>
                    <span className="font-display text-xl font-extrabold tabular-nums">
                      {isBye ? '' : (m.scoreB ?? '-')}
                      {m.penB !== null && (
                        <span className="ml-1 text-xs text-[#F5A623]">({m.penB})</span>
                      )}
                    </span>
                  </div>

                  {isHost && m.status === 'READY' && (
                    <button
                      type="button"
                      onClick={() => openScoreModal(m, false)}
                      className="chamfer-sm mt-2 w-full bg-[#B8FF2C] py-1.5 font-display text-xs font-extrabold uppercase tracking-wider text-[#080A0D]"
                    >
                      {t('tournament.enterScore')}
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openScoreModal(m, true)}
                      className="mt-2 flex w-full items-center justify-center gap-1 border border-white/15 bg-[#171D24] py-1 font-display text-[11px] font-bold uppercase tracking-wider text-[#C6D0DC] hover:border-[#B8FF2C]"
                    >
                      <Pencil className="h-3 w-3" />
                      {t('tournament.editScore')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Score Input Modal */}
      {editingMatch && (
        <div
          data-gp-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="chamfer-md w-full max-w-sm border border-white/15 bg-[#101419] p-6">
            <h2 className="font-display text-2xl font-extrabold uppercase">
              {t(`tournament.rounds.${editingMatch.match.round}`)}
            </h2>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-[#98A2B3]">
                  {pMap.get(editingMatch.match.participantAId ?? '')?.name ?? 'A'}
                </label>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={scoreA}
                  onChange={(e) => setScoreA(e.target.value)}
                  className="mt-1 h-12 w-full border border-white/20 bg-[#080A0D] text-center font-display text-3xl font-extrabold tabular-nums focus:border-[#B8FF2C] focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#98A2B3]">
                  {pMap.get(editingMatch.match.participantBId ?? '')?.name ?? 'B'}
                </label>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={scoreB}
                  onChange={(e) => setScoreB(e.target.value)}
                  className="mt-1 h-12 w-full border border-white/20 bg-[#080A0D] text-center font-display text-3xl font-extrabold tabular-nums focus:border-[#B8FF2C] focus:outline-none"
                />
              </div>
            </div>

            {editingMatch.match.round !== 'FRIENDLY' && scoreA === scoreB && (
              <div className="mt-4 border border-[#F5A623]/40 bg-[#1A1409] p-3">
                <div className="mb-2 text-[11px] font-bold uppercase text-[#F5A623]">
                  {t('tournament.penalties')}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="number"
                    min={0}
                    max={99}
                    placeholder={t('tournament.penPlaceholder')}
                    value={penA}
                    onChange={(e) => setPenA(e.target.value)}
                    className="h-10 border border-white/20 bg-[#080A0D] text-center font-display text-xl font-extrabold tabular-nums focus:border-[#F5A623] focus:outline-none"
                  />
                  <input
                    type="number"
                    min={0}
                    max={99}
                    placeholder={t('tournament.penPlaceholder')}
                    value={penB}
                    onChange={(e) => setPenB(e.target.value)}
                    className="h-10 border border-white/20 bg-[#080A0D] text-center font-display text-xl font-extrabold tabular-nums focus:border-[#F5A623] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                data-gp-cancel="true"
                onClick={() => setEditingMatch(null)}
                className="border border-white/15 bg-[#171D24] px-4 py-2 font-display text-xs font-bold uppercase"
              >
                {t('app.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmScore}
                className="chamfer-sm bg-[#B8FF2C] px-5 py-2 font-display text-xs font-extrabold uppercase text-[#080A0D]"
              >
                {t('tournament.submitScore')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
