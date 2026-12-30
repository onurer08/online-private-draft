import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Crown, LogOut, Search, Shield, Wifi } from 'lucide-react';
import { matchesSearch } from '../../shared/searchNormalize';
import { ClubCrest } from '../components/ClubCrest';
import { DarkDropdown } from '../components/DarkDropdown';
import { ConfirmModal } from '../components/ShellChrome';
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
  const [clubScrollTop, setClubScrollTop] = useState(0);
  const [handoverTarget, setHandoverTarget] = useState<{ id: string; name: string; remoteOnly: boolean } | null>(null);
  const [hotseatPickerId, setHotseatPickerId] = useState<string | null>(null);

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

  if (!roomState) return null;
  const ctrl = getRoomController();
  const isHost = ctrl.isLocalHost();
  const isLocal = roomState.playMode !== 'ONLINE';
  const activeActorId =
    roomState.playMode === 'LOCAL_HOTSEAT'
      ? (hotseatPickerId ?? roomState.participants[0]?.id ?? '')
      : ctrl.getSelfParticipantId();

  // Lightweight fixed-row virtualization (only ~16 visible DOM rows)
  const ROW_H = 54;
  const VISIBLE_COUNT = 12;
  const startIdx = Math.max(0, Math.floor(clubScrollTop / ROW_H) - 2);
  const endIdx = Math.min(filteredClubs.length, startIdx + VISIBLE_COUNT + 4);
  const visibleClubs = filteredClubs.slice(startIdx, endIdx);

  const takenClubOwners = new Map<number, string>();
  for (const p of roomState.participants) {
    if (p.clubId !== null) takenClubOwners.set(p.clubId, p.id);
  }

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

  return (
    <div className="flex h-full w-full flex-col gap-3 px-5 py-4 lg:px-7">
      {/* Top Room Header Strip */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border border-white/10 bg-[#101419] px-4 py-2.5">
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

        {/* Right: Kick-Off Style Club Select (Virtualized) */}
        <div className="chamfer-sm col-span-12 flex min-h-0 flex-col border border-white/10 bg-[#101419] p-3.5 md:col-span-8">
          <div className="mb-2.5 flex shrink-0 flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-extrabold uppercase tracking-wide">
              {t('lobby.teamSelectHeader')}
            </h2>
            <div className="flex flex-1 flex-wrap justify-end gap-2">
              <DarkDropdown
                value={leagueFilter === 'ALL' ? 'ALL' : String(leagueFilter)}
                options={[
                  { value: 'ALL', label: t('lobby.allLeagues') },
                  ...availableLeagues.map((l) => ({ value: String(l.leagueId), label: l.name })),
                ]}
                onChange={(v) => {
                  setLeagueFilter(v === 'ALL' ? 'ALL' : Number(v));
                  setClubScrollTop(0);
                }}
                className="w-[195px]"
              />

              <div className="relative min-w-[200px] flex-1 max-w-[280px]">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-[#98A2B3]" />
                <input
                  type="text"
                  value={clubQuery}
                  onChange={(e) => {
                    setClubQuery(e.target.value);
                    setClubScrollTop(0);
                  }}
                  placeholder={t('lobby.searchClub')}
                  className="h-9 w-full border border-white/15 bg-[#080A0D] pr-3 pl-8 text-xs text-[#F4F6F8] placeholder:text-white/30 focus:border-[#B8FF2C] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Virtualized Club List */}
          <div
            onScroll={(e) => setClubScrollTop(e.currentTarget.scrollTop)}
            className="opd-scroll relative min-h-0 flex-1 border border-white/[0.07] bg-[#0B0F14]"
          >
            {filteredClubs.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-[#98A2B3]">
                {t('lobby.noClubs')}
              </div>
            ) : (
              <div style={{ height: `${filteredClubs.length * ROW_H}px`, position: 'relative' }}>
                {visibleClubs.map((club, localIdx) => {
                  const actualIdx = startIdx + localIdx;
                  const owner = takenClubOwners.get(club.teamId);
                  const isMine = owner === activeActorId;
                  const isTakenByOther = Boolean(owner && owner !== activeActorId);
                  return (
                    <button
                      key={club.teamId}
                      type="button"
                      disabled={isTakenByOther}
                      onClick={() => ctrl.selectClub(club.teamId, activeActorId)}
                      style={{
                        position: 'absolute',
                        top: `${actualIdx * ROW_H}px`,
                        left: 0,
                        right: 0,
                        height: `${ROW_H - 2}px`,
                      }}
                      className={`flex items-center justify-between border-b border-white/[0.06] px-3.5 text-left transition-colors ${
                        isMine
                          ? 'bg-[#1B2410] text-white'
                          : isTakenByOther
                            ? 'cursor-not-allowed bg-[#0D0F13] opacity-45'
                            : 'hover:bg-[#171D24]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="h-7 w-[3px] shrink-0"
                          style={{
                            backgroundColor: `rgb(${club.color1.r}, ${club.color1.g}, ${club.color1.b})`,
                          }}
                        />
                        <ClubCrest club={club} size={34} />
                        <div className="min-w-0">
                          <div className="truncate font-display text-lg font-extrabold uppercase leading-tight tracking-wide">
                            {club.name}
                          </div>
                          <div className="truncate text-[10px] font-medium uppercase tracking-wider text-[#98A2B3]">
                            {leagueMap.get(club.leagueId) ?? ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {isMine && (
                          <span className="rounded-[2px] bg-[#B8FF2C] px-2.5 py-0.5 font-display text-[11px] font-extrabold text-[#080A0D]">
                            {t('lobby.selectedClub')}
                          </span>
                        )}
                        {isTakenByOther && (
                          <span className="rounded-[2px] bg-white/10 px-2.5 py-0.5 font-display text-[11px] font-bold text-[#E5484D]">
                            {t('lobby.clubTaken')}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom Start Action */}
          <div className="mt-3 flex shrink-0 items-center justify-between gap-3">
            <div className="text-xs font-medium text-[#98A2B3]">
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
                className={`chamfer-sm px-7 py-2.5 font-display text-lg font-extrabold italic uppercase tracking-wider transition-colors ${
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
