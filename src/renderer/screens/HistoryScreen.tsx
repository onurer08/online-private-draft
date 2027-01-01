import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Crown, History, Trash2, Trophy, Users, X } from 'lucide-react';
import { computeHeadToHead } from '../../shared/bracketEngine';
import { POSITION_LABELS, positionGroupOf } from '../../shared/constants';
import type {
  BracketMatch,
  ClubEntry,
  HistoryEntry,
  HistoryParticipantSnapshot,
  HistoryPlayerSnapshot,
  PlayerCatalogEntry,
} from '../../shared/types';
import { PlayerPortrait } from '../components/AssetImage';
import { ClubCrest } from '../components/ClubCrest';
import { ConfirmModal } from '../components/ShellChrome';
import { useAppStore } from '../store/useAppStore';

interface SelectedMatchView {
  readonly entry: HistoryEntry;
  readonly match: BracketMatch | null;
  readonly teamA: HistoryParticipantSnapshot | null;
  readonly teamB: HistoryParticipantSnapshot | null;
}

function posColorClass(primaryPos: number): string {
  const grp = positionGroupOf(primaryPos);
  if (grp === 'FWD') return 'text-[#F87171]';
  if (grp === 'MID') return 'text-[#4ADE80]';
  if (grp === 'DEF') return 'text-[#38BDF8]';
  return 'text-[#FACC15]';
}

function resolveSnapshotPlayers(
  participant: HistoryParticipantSnapshot,
  playerMap: ReadonlyMap<number, PlayerCatalogEntry>,
): HistoryPlayerSnapshot[] {
  if (participant.players && participant.players.length > 0) {
    return [...participant.players];
  }
  return participant.playerIds.map((id, idx) => {
    const p = playerMap.get(id);
    const slotKind = idx < 11 ? 'XI' : idx < 18 ? 'BENCH' : 'RESERVE';
    return {
      playerId: id,
      name: p?.name ?? `#${id}`,
      shortName: p?.shortName ?? p?.name ?? `#${id}`,
      overall: p?.overall ?? 0,
      primaryPos: p?.primaryPos ?? 14,
      portraitUrl: p?.portraitUrl ?? '',
      slotKind,
    };
  });
}

export function HistoryScreen() {
  const { t } = useTranslation();
  const history = useAppStore((s) => s.history);
  const settings = useAppStore((s) => s.settings);
  const clubMap = useAppStore((s) => s.clubMap);
  const playerMap = useAppStore((s) => s.playerMap);
  const loadHistory = useAppStore((s) => s.loadHistory);
  const unloadHistory = useAppStore((s) => s.unloadHistory);
  const deleteHistoryEntry = useAppStore((s) => s.deleteHistoryEntry);
  const clearHistory = useAppStore((s) => s.clearHistory);

  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [selectedView, setSelectedView] = useState<SelectedMatchView | null>(null);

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
        {/* Sessions & Match Scores List */}
        <div className="chamfer-sm col-span-12 flex min-h-0 flex-col border border-white/10 bg-[#101419] p-4 lg:col-span-8">
          {entries.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-[#98A2B3]">
              {t('history.empty')}
            </div>
          ) : (
            <div className="opd-scroll flex flex-1 flex-col gap-2.5 pr-1">
              {entries.map((entry) => {
                const pById = new Map(entry.participants.map((p) => [p.id, p]));
                const champ = entry.tournament.championId
                  ? pById.get(entry.tournament.championId)
                  : undefined;
                const playedMatches = entry.tournament.matches.filter(
                  (m) =>
                    m.status === 'DONE' &&
                    m.participantAId &&
                    m.participantBId &&
                    m.scoreA !== null &&
                    m.scoreB !== null,
                );

                return (
                  <div
                    key={entry.id}
                    className="rounded-[3px] border border-white/10 bg-[#0B0F14] px-4 py-3"
                  >
                    {/* Session Header */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="chamfer-badge bg-[#171D24] px-2 py-0.5 font-display text-[11px] font-bold uppercase text-[#B8FF2C]">
                          {entry.gameMode === 'FRIENDLY_1V1'
                            ? t('lobby.friendly1v1')
                            : t('lobby.tournament')}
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
                        className="p-1 text-xs text-[#98A2B3] hover:text-[#E5484D]"
                        title={t('history.deleteEntry')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Clickable Match Score Rows */}
                    {playedMatches.length > 0 ? (
                      <div className="mt-2.5 flex flex-col gap-1.5">
                        {playedMatches.map((m) => {
                          const teamA = m.participantAId ? (pById.get(m.participantAId) ?? null) : null;
                          const teamB = m.participantBId ? (pById.get(m.participantBId) ?? null) : null;
                          if (!teamA || !teamB) return null;
                          const aWon = m.winnerId === teamA.id;
                          const bWon = m.winnerId === teamB.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setSelectedView({ entry, match: m, teamA, teamB })}
                              className="group flex w-full items-center justify-between gap-2 rounded-[3px] border border-white/[0.08] bg-[#101419] px-3 py-2 text-left transition-colors hover:border-[#B8FF2C]/70 hover:bg-[#151D24]"
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                {playedMatches.length > 1 && (
                                  <span className="shrink-0 rounded-[2px] bg-white/[0.07] px-1.5 py-0.5 font-display text-[10px] font-bold uppercase text-[#98A2B3]">
                                    {t(`tournament.rounds.${m.round}`)}
                                  </span>
                                )}
                                <ClubCrest club={clubMap.get(teamA.clubId)} size={22} />
                                <div className="min-w-0">
                                  <div
                                    className={`truncate font-display text-sm font-extrabold uppercase leading-tight ${
                                      aWon ? 'text-[#B8FF2C]' : 'text-[#F4F6F8]'
                                    }`}
                                  >
                                    {teamA.name}
                                  </div>
                                  <div className="truncate text-[10px] text-[#98A2B3]">
                                    {teamA.clubName}
                                  </div>
                                </div>
                              </div>

                              {/* Scoreboard Pill */}
                              <div className="flex shrink-0 flex-col items-center rounded-[2px] border border-white/12 bg-[#080A0D] px-3 py-1 tabular-nums">
                                <div className="flex items-center gap-1.5 font-display text-lg font-extrabold leading-none text-white">
                                  <span className={aWon ? 'text-[#B8FF2C]' : ''}>{m.scoreA}</span>
                                  <span className="text-xs text-[#6E7785]">-</span>
                                  <span className={bWon ? 'text-[#B8FF2C]' : ''}>{m.scoreB}</span>
                                </div>
                                {m.penA !== null && m.penB !== null && (
                                  <span className="mt-0.5 font-display text-[9.5px] font-bold text-[#F5A623]">
                                    ({m.penA}-{m.penB} P)
                                  </span>
                                )}
                              </div>

                              <div className="flex min-w-0 flex-1 items-center justify-end gap-2 text-right">
                                <div className="min-w-0">
                                  <div
                                    className={`truncate font-display text-sm font-extrabold uppercase leading-tight ${
                                      bWon ? 'text-[#B8FF2C]' : 'text-[#F4F6F8]'
                                    }`}
                                  >
                                    {teamB.name}
                                  </div>
                                  <div className="truncate text-[10px] text-[#98A2B3]">
                                    {teamB.clubName}
                                  </div>
                                </div>
                                <ClubCrest club={clubMap.get(teamB.clubId)} size={22} />
                                <ChevronRight className="h-4 w-4 shrink-0 text-[#6E7785] transition-transform group-hover:translate-x-0.5 group-hover:text-[#B8FF2C]" />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-2 text-xs text-[#C6D0DC]">
                        {entry.participants.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              setSelectedView({
                                entry,
                                match: null,
                                teamA: p,
                                teamB: entry.participants.find((x) => x.id !== p.id) ?? null,
                              })
                            }
                            className="border border-white/[0.08] bg-[#101419] px-2.5 py-1 tabular-nums hover:border-[#B8FF2C]"
                          >
                            {p.name} · {p.clubName} ({p.avgOverall})
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="mt-2 flex items-center justify-between text-[10px] text-[#6E7785]">
                      <span className="flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        {t('history.clickMatchForSquads')}
                      </span>
                      <span className="tabular-nums">
                        {entry.participants.map((p) => `${p.name} (${p.avgOverall})`).join(' · ')}
                      </span>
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
                  <div className="min-w-0">
                    <div className="truncate font-bold">{row.opponentName}</div>
                    <div className="text-[10px] text-[#6E7785]">
                      {row.goalsFor}:{row.goalsAgainst}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 font-display text-sm font-extrabold">
                    <span className="text-[#B8FF2C]">
                      {row.wins}
                      {t('history.wins')}
                    </span>
                    <span className="text-[#98A2B3]">
                      {row.draws}
                      {t('history.draws')}
                    </span>
                    <span className="text-[#E5484D]">
                      {row.losses}
                      {t('history.losses')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Match Detail & Drafted Squads Viewer Modal */}
      {selectedView && (
        <MatchSquadsModal
          view={selectedView}
          clubMap={clubMap}
          playerMap={playerMap}
          onClose={() => setSelectedView(null)}
        />
      )}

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

function MatchSquadsModal({
  view,
  clubMap,
  playerMap,
  onClose,
}: {
  view: SelectedMatchView;
  clubMap: ReadonlyMap<number, ClubEntry>;
  playerMap: ReadonlyMap<number, PlayerCatalogEntry>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { entry, match, teamA, teamB } = view;
  const aWon = Boolean(match && teamA && match.winnerId === teamA.id);
  const bWon = Boolean(match && teamB && match.winnerId === teamB.id);

  return (
    <div
      data-gp-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex h-[88vh] w-full max-w-[1060px] flex-col overflow-hidden rounded-[4px] border border-white/20 bg-[#101419] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Match Scoreboard Banner */}
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 bg-[#0B0F14] px-5 py-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {teamA && <ClubCrest club={clubMap.get(teamA.clubId)} size={38} />}
            <div className="min-w-0">
              <div
                className={`truncate font-display text-2xl font-extrabold uppercase leading-none ${
                  aWon ? 'text-[#B8FF2C]' : 'text-white'
                }`}
              >
                {teamA?.name ?? '—'}
              </div>
              <div className="mt-0.5 truncate text-xs text-[#98A2B3]">
                {teamA ? `${teamA.clubName} · ${teamA.formationName} · ${teamA.avgOverall}` : ''}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-center px-4">
            {match && (
              <span className="mb-1 rounded-[2px] bg-[#171D24] px-2 py-0.5 font-display text-[10px] font-extrabold uppercase tracking-wider text-[#B8FF2C]">
                {t(`tournament.rounds.${match.round}`)}
              </span>
            )}
            <div className="flex items-center gap-2 font-display text-4xl font-extrabold leading-none text-white tabular-nums">
              <span className={aWon ? 'text-[#B8FF2C]' : ''}>{match?.scoreA ?? '-'}</span>
              <span className="text-xl text-[#6E7785]">-</span>
              <span className={bWon ? 'text-[#B8FF2C]' : ''}>{match?.scoreB ?? '-'}</span>
            </div>
            {match && match.penA !== null && match.penB !== null && (
              <span className="mt-1 font-display text-xs font-bold text-[#F5A623] tabular-nums">
                PEN ({match.penA} - {match.penB})
              </span>
            )}
            <span className="mt-1 text-[10px] text-[#6E7785] tabular-nums">
              {new Date(entry.createdAt).toLocaleString()}
            </span>
          </div>

          <div className="flex min-w-0 flex-1 items-center justify-end gap-3 text-right">
            <div className="min-w-0">
              <div
                className={`truncate font-display text-2xl font-extrabold uppercase leading-none ${
                  bWon ? 'text-[#B8FF2C]' : 'text-white'
                }`}
              >
                {teamB?.name ?? '—'}
              </div>
              <div className="mt-0.5 truncate text-xs text-[#98A2B3]">
                {teamB ? `${teamB.clubName} · ${teamB.formationName} · ${teamB.avgOverall}` : ''}
              </div>
            </div>
            {teamB && <ClubCrest club={clubMap.get(teamB.clubId)} size={38} />}
            <button
              type="button"
              data-gp-cancel="true"
              data-gp-initial="true"
              onClick={onClose}
              aria-label={t('app.close')}
              className="ml-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-[3px] border border-white/15 bg-[#171D24] text-[#C6D0DC] hover:border-[#B8FF2C] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Side-by-Side Drafted Squads */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 p-4 md:grid-cols-2">
          {teamA && (
            <HistorySquadColumn
              participant={teamA}
              club={clubMap.get(teamA.clubId)}
              players={resolveSnapshotPlayers(teamA, playerMap)}
              winner={aWon}
            />
          )}
          {teamB && (
            <HistorySquadColumn
              participant={teamB}
              club={clubMap.get(teamB.clubId)}
              players={resolveSnapshotPlayers(teamB, playerMap)}
              winner={bWon}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function HistorySquadColumn({
  participant,
  club,
  players,
  winner,
}: {
  participant: HistoryParticipantSnapshot;
  club?: ClubEntry;
  players: readonly HistoryPlayerSnapshot[];
  winner: boolean;
}) {
  const { t } = useTranslation();
  const xi = players.filter((p) => p.slotKind === 'XI');
  const subs = players.filter((p) => p.slotKind !== 'XI');

  return (
    <div
      className={`flex min-h-0 flex-col rounded-[4px] border bg-[#0B0F14] p-3 ${
        winner ? 'border-[#B8FF2C]/45' : 'border-white/10'
      }`}
    >
      <div className="mb-2 flex shrink-0 items-center justify-between border-b border-white/[0.08] pb-2">
        <div className="flex items-center gap-2">
          <ClubCrest club={club} size={24} />
          <span className="font-display text-lg font-extrabold uppercase text-white">
            {participant.name} · {participant.clubName}
          </span>
        </div>
        <span className="rounded-[2px] bg-[#171D24] px-2 py-0.5 font-display text-xs font-bold text-[#F4D980] tabular-nums">
          {participant.formationName} · {participant.avgOverall}
        </span>
      </div>

      <div className="opd-scroll flex flex-1 flex-col gap-2 pr-1">
        <div className="font-display text-[11px] font-bold uppercase tracking-widest text-[#B8FF2C]">
          {t('history.startingXi')} ({xi.length})
        </div>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {xi.map((p) => (
            <HistoryPlayerRow
              key={p.playerId}
              player={p}
              isCaptain={participant.captainPlayerId === p.playerId}
            />
          ))}
        </div>

        {subs.length > 0 && (
          <>
            <div className="mt-1 font-display text-[11px] font-bold uppercase tracking-widest text-[#98A2B3]">
              {t('history.subsAndReserves')} ({subs.length})
            </div>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {subs.map((p) => (
                <HistoryPlayerRow
                  key={p.playerId}
                  player={p}
                  isCaptain={participant.captainPlayerId === p.playerId}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function HistoryPlayerRow({
  player,
  isCaptain,
}: {
  player: HistoryPlayerSnapshot;
  isCaptain: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-[2px] border border-white/[0.06] bg-[#101419] px-2 py-1">
      <div className="flex min-w-0 items-center gap-2">
        <PlayerPortrait
          url={player.portraitUrl}
          alt={player.shortName}
          className="h-7 w-7 shrink-0 object-contain object-bottom"
        />
        <span
          className={`w-7 shrink-0 font-display text-[11px] font-extrabold uppercase ${posColorClass(player.primaryPos)}`}
        >
          {POSITION_LABELS[player.primaryPos] ?? 'CM'}
        </span>
        <span className="truncate text-xs font-semibold text-[#F4F6F8]">
          {player.shortName || player.name}
        </span>
        {isCaptain && <Crown className="h-3 w-3 shrink-0 text-[#F4D980]" />}
      </div>
      <span className="shrink-0 font-display text-base font-extrabold text-[#F4D980] tabular-nums">
        {player.overall || '--'}
      </span>
    </div>
  );
}
