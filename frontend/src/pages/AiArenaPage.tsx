import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  ChevronRight,
  Heart,
  Layers,
  LogOut,
  Play,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Shuffle,
  Sparkles,
  Swords,
  Trophy,
  User,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import { decideAndRunNextAiStep } from '../engine/hocgAi';
import {
  type AiDifficulty,
  type DeckBuildInput,
  type DuelState,
  type Side,
  type StageHolomen,
  activateOshiSkill,
  allStageUnits,
  attachCheer,
  attachPendingLifeCard,
  autoSetupPlayerAndStart,
  batonPass,
  bloomUnit,
  canActivateOshiSkill,
  canAddToBack,
  canPlaySupport,
  canUnitBloomWith,
  canUnitUseArt,
  collabUnit,
  computeUnitArtDamage,
  confirmSetupAndStart,
  createInitialDuelState,
  endTurn,
  enterPerformancePhase,
  finishOwnUnitTarget,
  getEffectiveMaxHp,
  getEligiblePromoteUnits,
  isFirstPlayerTurn1,
  performAttack,
  performPlayerMulligan,
  placeSetupDebut,
  playDebutOrSpotToBack,
  playSupportCard,
  promoteToCenter,
  resolveDeckPick,
  resolveOppBackTarget,
  resolveOwnUnitTarget,
  sandboxAddCheer,
  sandboxAddHoloPower,
  sandboxAdjustDamage,
  sandboxDraw,
} from '../engine/hocgEngine';
import {
  getPassiveOshiGuideZh,
  hasOshiStageSkill,
  isBuzzHolomen,
  isHolomenCard,
  parseArts,
  parseBatonPassCost,
  parseOshiSkills,
  parseSupportEffect,
  resolveCardColor,
  summarizeOshiSkillZh,
} from '../engine/hocgParser';
import type { CardRecord, SearchableDeckItem } from '../types';
import { COLOR_META, displayCardName } from '../utils/format';

type Selection =
  | { kind: 'hand'; index: number }
  | { kind: 'unit'; side: Side; instanceId: string }
  | { kind: 'oshi'; side: Side }
  | null;

const PHASE_LABELS: { key: DuelState['phase']; label: string }[] = [
  { key: 'setup', label: '開場' },
  { key: 'cheer', label: '應援' },
  { key: 'main', label: '主要' },
  { key: 'performance', label: '藝能技' },
];

const PHASE_SHORT: Record<DuelState['phase'], string> = {
  setup: '開場',
  cheer: '應援',
  main: '主要',
  performance: '藝能技',
  gameover: '結束',
};

async function buildInputFromMetaDeck(code: string, fallbackLabel?: string): Promise<DeckBuildInput> {
  const res = await api.getMetaDeck(code);
  const mainDeck: CardRecord[] = [];
  res.main_cards.forEach(({ card, qty }) => {
    if (!card) return;
    for (let i = 0; i < qty; i++) mainDeck.push(card);
  });
  const yellDeck: CardRecord[] = [];
  res.yell_cards.forEach(({ card, qty }) => {
    if (!card) return;
    for (let i = 0; i < qty; i++) yellDeck.push(card);
  });
  return {
    label: fallbackLabel || res.deck.title || code,
    oshi: res.oshi_card,
    mainDeck,
    yellDeck,
  };
}

async function buildInputFromUserDeck(
  deckName: string,
  oshiId: string | null,
  mainCards: Record<string, number>,
  yellCards: Record<string, number>
): Promise<DeckBuildInput> {
  const ids = [
    ...(oshiId ? [oshiId] : []),
    ...Object.keys(mainCards),
    ...Object.keys(yellCards),
  ];
  const map = await api.getCardsByIds(ids);
  const mainDeck: CardRecord[] = [];
  Object.entries(mainCards).forEach(([cid, qty]) => {
    const c = map[cid];
    if (!c) return;
    for (let i = 0; i < qty; i++) mainDeck.push(c);
  });
  const yellDeck: CardRecord[] = [];
  Object.entries(yellCards).forEach(([cid, qty]) => {
    const c = map[cid];
    if (!c) return;
    for (let i = 0; i < qty; i++) yellDeck.push(c);
  });
  return {
    label: deckName,
    oshi: oshiId ? map[oshiId] || null : null,
    mainDeck,
    yellDeck,
  };
}

export const AiArenaPage: React.FC = () => {
  const {
    showTranslation,
    decks: userDecks,
    arenaPreset,
    setArenaPreset,
    setHideMobileNav,
    notify,
  } = useApp();

  // Lobby state
  const [metaDecks, setMetaDecks] = useState<SearchableDeckItem[]>([]);
  const [lobbyLoading, setLobbyLoading] = useState(true);
  const [playerDeckTab, setPlayerDeckTab] = useState<'meta' | 'user'>('meta');
  const [playerMetaQuery, setPlayerMetaQuery] = useState('');
  const [playerChoice, setPlayerChoice] = useState<{
    type: 'meta' | 'user';
    id: string;
    label: string;
  } | null>(null);
  const [aiChoice, setAiChoice] = useState<{
    mode: 'random' | 'meta';
    code?: string;
    label?: string;
  }>({ mode: 'random' });
  const [difficulty, setDifficulty] = useState<AiDifficulty>('smart');
  const [turnOrder, setTurnOrder] = useState<'random' | 'player' | 'ai'>('random');
  const [starting, setStarting] = useState(false);

  // Live duel state
  const [duel, setDuel] = useState<DuelState | null>(null);
  const [deckInputs, setDeckInputs] = useState<{
    player: DeckBuildInput;
    ai: DeckBuildInput;
  } | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [pendingBloomHandIdx, setPendingBloomHandIdx] = useState<number | null>(null);
  const [pendingEquipHandIdx, setPendingEquipHandIdx] = useState<number | null>(null);
  const [pendingBatonMode, setPendingBatonMode] = useState(false);
  const [pendingCollabMode, setPendingCollabMode] = useState(false);
  const [attackTargetSlot, setAttackTargetSlot] = useState<'center' | 'collab'>('center');
  const [deckPickSelected, setDeckPickSelected] = useState<number[]>([]);
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [mobileLogOpen, setMobileLogOpen] = useState(false);
  const [oshiGuideOpen, setOshiGuideOpen] = useState(false);
  const [archiveModalSide, setArchiveModalSide] = useState<Side | null>(null);
  const [archiveFilter, setArchiveFilter] = useState<'all' | 'holomen' | 'support' | 'yell'>('all');
  const [archiveInspectCard, setArchiveInspectCard] = useState<CardRecord | null>(null);
  const [skillToast, setSkillToast] = useState<{ id: number; text: string } | null>(null);
  const lastSkillToastLogIdRef = useRef<number>(0);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const mobileLogEndRef = useRef<HTMLDivElement | null>(null);

  // Hide global mobile bottom navigation while actively dueling
  useEffect(() => {
    setHideMobileNav(Boolean(duel));
    return () => setHideMobileNav(false);
  }, [duel, setHideMobileNav]);

  // Load tournament decks list for lobby
  useEffect(() => {
    setLobbyLoading(true);
    api
      .searchDecks({ sort: 'newest', limit: 300 })
      .then((res) => {
        setMetaDecks(res.decks);
        if (!arenaPreset && res.decks.length > 0) {
          setPlayerChoice((cur) =>
            cur || {
              type: 'meta',
              id: res.decks[0].deck_code,
              label: `${res.decks[0].oshi_zh || res.decks[0].title} (${res.decks[0].deck_code})`,
            }
          );
        }
      })
      .catch(() => {})
      .finally(() => setLobbyLoading(false));
  }, [arenaPreset]);

  // Apply arenaPreset sent from Deck Search / TournamentDeckModal / DecksPage
  useEffect(() => {
    if (!arenaPreset) return;
    if (arenaPreset.type === 'meta') {
      setPlayerDeckTab('meta');
      setPlayerChoice({
        type: 'meta',
        id: arenaPreset.deckCode,
        label: arenaPreset.label || arenaPreset.deckCode,
      });
    } else {
      const ud = userDecks.find((d) => d.deck.id === arenaPreset.deckId);
      setPlayerDeckTab('user');
      setPlayerChoice({
        type: 'user',
        id: arenaPreset.deckId,
        label: ud?.deck.name || '我的牌組',
      });
    }
    setDuel(null);
    setArenaPreset(null);
  }, [arenaPreset, userDecks, setArenaPreset]);

  // Auto-scroll battle logs
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    if (mobileLogOpen) {
      mobileLogEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [duel?.logs.length, mobileLogOpen]);

  // Show non-blocking callout toast whenever a skill triggers
  useEffect(() => {
    if (!duel || duel.turn <= 0 || duel.logs.length === 0) return;
    const latest = duel.logs[duel.logs.length - 1];
    if (latest.highlight === 'skill' && latest.id > lastSkillToastLogIdRef.current) {
      lastSkillToastLogIdRef.current = latest.id;
      setSkillToast({ id: latest.id, text: latest.text });
      const timer = window.setTimeout(() => {
        setSkillToast((cur) => (cur?.id === latest.id ? null : cur));
      }, 3400);
      return () => window.clearTimeout(timer);
    }
  }, [duel?.logs.length, duel?.turn]);

  // Reset deckPick checkbox state whenever a new pendingDeckPick arrives
  useEffect(() => {
    setDeckPickSelected([]);
  }, [duel?.pendingDeckPick?.title]);

  // Automated AI step loop
  useEffect(() => {
    if (!duel || duel.phase === 'setup' || duel.phase === 'gameover') return;
    if (duel.activeSide !== 'ai') return;
    if (
      duel.pendingLifeAttachSide === 'player' ||
      duel.pendingCenterPromoteSide === 'player' ||
      duel.pendingDeckPick?.side === 'player' ||
      duel.pendingOppBackTarget?.side === 'player' ||
      duel.pendingOwnUnitTarget?.side === 'player'
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      setDuel((prev) => {
        if (!prev || prev.activeSide !== 'ai' || prev.phase === 'gameover') return prev;
        return decideAndRunNextAiStep(prev);
      });
    }, 550);
    return () => window.clearTimeout(timer);
  }, [duel]);

  const filteredMetaDecks = useMemo(() => {
    const q = playerMetaQuery.trim().toLowerCase();
    if (!q) return metaDecks.slice(0, 30);
    return metaDecks
      .filter(
        (d) =>
          d.deck_code.toLowerCase().includes(q) ||
          d.oshi_zh.toLowerCase().includes(q) ||
          d.oshi_jp.toLowerCase().includes(q) ||
          d.title.toLowerCase().includes(q) ||
          d.event_title.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [metaDecks, playerMetaQuery]);

  const startMatch = async () => {
    if (!playerChoice) {
      notify('請先選擇一副你的牌組！');
      return;
    }
    if (!metaDecks.length && aiChoice.mode === 'random') {
      notify('尚未載入大賽牌組資料，請稍候重試');
      return;
    }
    setStarting(true);
    try {
      let pInput: DeckBuildInput;
      if (playerChoice.type === 'meta') {
        pInput = await buildInputFromMetaDeck(playerChoice.id, playerChoice.label);
      } else {
        const ud = userDecks.find((d) => d.deck.id === playerChoice.id);
        if (!ud) throw new Error('找不到該副「我的牌組」');
        pInput = await buildInputFromUserDeck(
          ud.deck.name,
          ud.deck.oshi_card_id,
          ud.deck.main_cards,
          ud.deck.yell_cards
        );
      }
      if (!pInput.mainDeck.length) throw new Error('玩家主牌組是空的，無法對戰！');

      let aiCode = aiChoice.code;
      let aiLabel = aiChoice.label;
      if (aiChoice.mode === 'random' || !aiCode) {
        const pool = metaDecks.filter((d) => d.main_count >= 40 && d.yell_count >= 10);
        const pick = pool[Math.floor(Math.random() * pool.length)] || metaDecks[0];
        aiCode = pick.deck_code;
        aiLabel = `${pick.oshi_zh || pick.title} (AI)`;
      }
      const aInput = await buildInputFromMetaDeck(aiCode, aiLabel);
      const first: Side =
        turnOrder === 'random' ? (Math.random() < 0.5 ? 'player' : 'ai') : turnOrder;

      setDeckInputs({ player: pInput, ai: aInput });
      setDuel(createInitialDuelState(pInput, aInput, first, difficulty));
      setSelection(null);
      setPendingBloomHandIdx(null);
      setPendingEquipHandIdx(null);
      setPendingBatonMode(false);
      setPendingCollabMode(false);
      setMobileLogOpen(false);
      setSandboxOpen(false);
      setOshiGuideOpen(false);
      setArchiveModalSide(null);
      setArchiveFilter('all');
      setArchiveInspectCard(null);
      setSkillToast(null);
      lastSkillToastLogIdRef.current = 0;
    } catch (e) {
      notify(`啟動對戰失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setStarting(false);
    }
  };

  const handleRematch = () => {
    if (!deckInputs) return;
    const first: Side =
      turnOrder === 'random' ? (Math.random() < 0.5 ? 'player' : 'ai') : turnOrder;
    setDuel(createInitialDuelState(deckInputs.player, deckInputs.ai, first, difficulty));
    setSelection(null);
    setPendingBloomHandIdx(null);
    setPendingEquipHandIdx(null);
    setPendingBatonMode(false);
    setPendingCollabMode(false);
    setMobileLogOpen(false);
    setSandboxOpen(false);
    setOshiGuideOpen(false);
    setArchiveModalSide(null);
    setArchiveFilter('all');
    setArchiveInspectCard(null);
    setSkillToast(null);
    lastSkillToastLogIdRef.current = 0;
  };

  const handleExitToLobby = () => {
    if (duel && duel.phase !== 'gameover') {
      if (!window.confirm('確定要離開目前對戰並返回牌組選擇嗎？')) return;
    }
    setDuel(null);
    setSelection(null);
    setPendingBloomHandIdx(null);
    setPendingEquipHandIdx(null);
    setPendingBatonMode(false);
    setPendingCollabMode(false);
    setMobileLogOpen(false);
    setSandboxOpen(false);
    setOshiGuideOpen(false);
    setArchiveModalSide(null);
    setArchiveFilter('all');
    setArchiveInspectCard(null);
    setSkillToast(null);
    lastSkillToastLogIdRef.current = 0;
  };

  // --- Computed helpers for live board ---
  const isPlayerTurn = duel?.activeSide === 'player';
  const isTurn1First = Boolean(duel && isFirstPlayerTurn1(duel));
  const isTargetingMode = Boolean(
    duel &&
      (pendingBloomHandIdx !== null ||
        pendingEquipHandIdx !== null ||
        pendingBatonMode ||
        pendingCollabMode ||
        (duel.phase === 'cheer' && isPlayerTurn && duel.pendingCheerCard) ||
        duel.pendingLifeAttachSide === 'player' ||
        duel.pendingCenterPromoteSide === 'player' ||
        duel.pendingOppBackTarget?.side === 'player' ||
        duel.pendingOwnUnitTarget?.side === 'player')
  );

  const canPlayHandCard = (index: number): boolean => {
    if (!duel) return false;
    const p = duel.players.player;
    const c = p.hand[index];
    if (!c) return false;
    if (duel.phase === 'setup') {
      return c.bloom_stage === 'Debut' || c.bloom_stage === 'Spot';
    }
    if (!isPlayerTurn || duel.phase !== 'main') return false;
    if (isHolomenCard(c)) {
      if ((c.bloom_stage === 'Debut' || c.bloom_stage === 'Spot') && canAddToBack(p)) return true;
      if (p.turnsTaken >= 2 && (c.bloom_stage === '1st' || c.bloom_stage === '2nd')) {
        return allStageUnits(p).some((u) => canUnitBloomWith(duel, 'player', u, c));
      }
      return false;
    }
    if (c.card_type === 'サポート') {
      return canPlaySupport(duel, 'player', c).ok;
    }
    return false;
  };

  const canUseAnyOshiSkill = useMemo(() => {
    if (!duel || !isPlayerTurn) return false;
    const p = duel.players.player;
    return parseOshiSkills(p.oshi).some((sk) => canActivateOshiSkill(duel, 'player', sk).ok);
  }, [duel, isPlayerTurn]);

  const clearPendingModes = () => {
    setPendingBloomHandIdx(null);
    setPendingEquipHandIdx(null);
    setPendingBatonMode(false);
    setPendingCollabMode(false);
  };

  const handleUnitClick = (side: Side, unit: StageHolomen) => {
    if (!duel) return;

    if (side === 'player') {
      if (duel.pendingOwnUnitTarget?.side === 'player') {
        const pt = duel.pendingOwnUnitTarget;
        if (pt.kind === 'move_yell_from' && unit.attachedYells.length === 0) return;
        if (pt.kind === 'move_yell_to' && unit.instanceId === pt.sourceInstanceId) return;
        if (pt.kind === 'unrest' && !unit.rested) return;
        if (pt.kind === 'free_switch_center') {
          const isActiveBack = duel.players.player.back.some(
            (u) => u.instanceId === unit.instanceId && !u.rested
          );
          if (!isActiveBack) return;
        }
        if (
          pt.kind === 'oshi_heal' &&
          allStageUnits(duel.players.player).some((u) => u.damage > 0) &&
          unit.damage === 0
        ) {
          return;
        }
        setDuel(resolveOwnUnitTarget(duel, unit.instanceId));
        return;
      }
      if (duel.pendingLifeAttachSide === 'player') {
        setDuel(attachPendingLifeCard(duel, unit.instanceId));
        return;
      }
      if (duel.pendingCenterPromoteSide === 'player') {
        const isBack = duel.players.player.back.some((u) => u.instanceId === unit.instanceId);
        if (isBack) {
          setDuel(promoteToCenter(duel, unit.instanceId));
          return;
        }
      }
      if (duel.phase === 'cheer' && isPlayerTurn && duel.pendingCheerCard) {
        setDuel(attachCheer(duel, unit.instanceId));
        return;
      }
      if (pendingBloomHandIdx !== null && isPlayerTurn && duel.phase === 'main') {
        const handCard = duel.players.player.hand[pendingBloomHandIdx];
        if (handCard && canUnitBloomWith(duel, 'player', unit, handCard)) {
          setDuel(bloomUnit(duel, pendingBloomHandIdx, unit.instanceId));
          setPendingBloomHandIdx(null);
          setSelection(null);
          return;
        }
      }
      if (pendingEquipHandIdx !== null && isPlayerTurn && duel.phase === 'main') {
        setDuel(playSupportCard(duel, pendingEquipHandIdx, unit.instanceId));
        setPendingEquipHandIdx(null);
        setSelection(null);
        return;
      }
      if (pendingCollabMode && isPlayerTurn && duel.phase === 'main') {
        const isBack = duel.players.player.back.some(
          (u) => u.instanceId === unit.instanceId && !u.rested
        );
        if (isBack && !duel.players.player.collab && !duel.players.player.collabUsedThisTurn) {
          setDuel(collabUnit(duel, unit.instanceId));
          setPendingCollabMode(false);
          setSelection(null);
          return;
        }
      }
      if (pendingBatonMode && isPlayerTurn && duel.phase === 'main') {
        const isBack = duel.players.player.back.some((u) => u.instanceId === unit.instanceId);
        if (isBack) {
          setDuel(batonPass(duel, unit.instanceId));
          setPendingBatonMode(false);
          setSelection(null);
          return;
        }
      }
    } else {
      if (duel.pendingOppBackTarget?.side === 'player') {
        const isOppBack = duel.players.ai.back.some((u) => u.instanceId === unit.instanceId);
        if (isOppBack) {
          setDuel(resolveOppBackTarget(duel, unit.instanceId));
          setSelection(null);
          return;
        }
      }
      if (duel.phase === 'performance' && isPlayerTurn) {
        if (duel.players.ai.center?.instanceId === unit.instanceId) setAttackTargetSlot('center');
        if (duel.players.ai.collab?.instanceId === unit.instanceId) setAttackTargetSlot('collab');
      }
    }

    setSelection({ kind: 'unit', side, instanceId: unit.instanceId });
  };

  const renderStageCard = (
    unit: StageHolomen | null,
    side: Side,
    slotLabel: string,
    compactBack: boolean,
    isTargetHighlight = false
  ) => {
    const sizeCls = compactBack
      ? 'w-full aspect-[5/7] lg:w-[88px] lg:h-[122px] lg:aspect-auto'
      : 'w-[74px] h-[102px] sm:w-[92px] sm:h-[128px]';

    if (!unit) {
      return (
        <div
          className={`${sizeCls} rounded-xl border border-dashed border-slate-600/60 bg-bn-rail/30 flex items-center justify-center text-[9px] sm:text-[10px] text-slate-500 font-semibold shrink-0 text-center px-0.5`}
        >
          {slotLabel}
        </div>
      );
    }

    const maxHp = getEffectiveMaxHp(unit);
    const remHp = Math.max(0, maxHp - unit.damage);
    const pct = Math.max(0, Math.min(100, (remHp / maxHp) * 100));
    const col = resolveCardColor(unit.card);
    const cm = COLOR_META[col];
    const selected =
      selection?.kind === 'unit' &&
      selection.side === side &&
      selection.instanceId === unit.instanceId;
    const isAiTargeted =
      side === 'ai' &&
      duel?.phase === 'performance' &&
      isPlayerTurn &&
      ((slotLabel === '中央' && attackTargetSlot === 'center') ||
        (slotLabel === '連動' && attackTargetSlot === 'collab'));

    return (
      <button
        onClick={() => handleUnitClick(side, unit)}
        className={`relative ${sizeCls} rounded-xl overflow-hidden border-2 transition-all shrink-0 text-left active:scale-95 ${
          unit.rested ? 'rotate-[4deg] opacity-80' : ''
        } ${
          isTargetHighlight
            ? 'border-bn-mint ring-2 ring-bn-mint/70 animate-pulse'
            : isAiTargeted
              ? 'border-rose-400 ring-2 ring-rose-400/60'
              : selected
                ? 'border-sky-300 ring-2 ring-sky-400/50 scale-[1.03]'
                : 'border-slate-600/70 hover:border-sky-400/70'
        }`}
      >
        {unit.card.primary_image_url ? (
          <img
            src={unit.card.primary_image_url}
            alt={displayCardName(unit.card, showTranslation)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-bn-surface flex items-center justify-center text-[9px] p-1 text-center text-white">
            {displayCardName(unit.card, showTranslation)}
          </div>
        )}

        {/* Top badges: stage + color dot */}
        <div className="absolute top-0.5 left-0.5 right-0.5 sm:top-1 sm:left-1 sm:right-1 flex items-center justify-between gap-0.5 pointer-events-none">
          <span
            className={`px-1 rounded text-[7.5px] sm:text-[8.5px] font-bold border leading-tight truncate max-w-[72%] ${
              isBuzzHolomen(unit.card)
                ? 'bg-amber-500/90 text-bn-rail border-amber-200'
                : 'bg-black/75 text-sky-200 border-white/15'
            }`}
          >
            {isBuzzHolomen(unit.card) ? 'Buzz' : unit.card.bloom_stage || slotLabel}
          </span>
          {cm && (
            <span
              className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full border border-white/70 shrink-0 ${cm.dot}`}
            />
          )}
        </div>

        {/* Attached Yell dots */}
        {unit.attachedYells.length > 0 && (
          <div className="absolute left-0.5 sm:left-1 bottom-6 sm:bottom-7 flex flex-wrap gap-0.5 max-w-[90%] pointer-events-none">
            {unit.attachedYells.map((y, idx) => {
              const ym = COLOR_META[resolveCardColor(y)];
              return (
                <span
                  key={`${y.card_id}-${idx}`}
                  className={`w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full border border-black/80 shadow ${ym?.dot || 'bg-slate-300'}`}
                />
              );
            })}
          </div>
        )}

        {/* Tool count */}
        {unit.attachedTools.length > 0 && (
          <span className="absolute right-0.5 bottom-6 sm:bottom-7 px-1 rounded bg-violet-600/90 text-[7.5px] sm:text-[8px] font-bold text-white pointer-events-none">
            裝×{unit.attachedTools.length}
          </span>
        )}

        {/* Rested (お休み) vs Attacked badge */}
        {unit.rested && (
          <span className="absolute top-5 left-0.5 px-1 rounded bg-slate-900/90 text-amber-300 border border-amber-400/50 text-[7px] sm:text-[8px] font-bold pointer-events-none">
            休息
          </span>
        )}
        {!unit.rested && unit.attackedThisTurn && (slotLabel === '中央' || slotLabel === '連動') && (
          <span className="absolute top-5 left-0.5 px-1 rounded bg-rose-950/90 text-rose-200 border border-rose-400/50 text-[7px] sm:text-[8px] font-bold pointer-events-none">
            已攻
          </span>
        )}

        {/* HP bar */}
        <div className="absolute inset-x-0 bottom-0 bg-black/85 px-1 sm:px-1.5 py-0.5 sm:py-1 pointer-events-none">
          <div className="flex items-center justify-between text-[7.5px] sm:text-[8.5px] font-mono font-bold text-white leading-none mb-0.5">
            <span className="hidden sm:inline">HP</span>
            <span className={remHp <= 50 ? 'text-rose-300' : 'text-bn-mint'}>
              {remHp}/{maxHp}
            </span>
          </div>
          <div className="w-full h-1 rounded-full bg-slate-700 overflow-hidden">
            <div
              className={`h-full transition-all ${
                pct > 50 ? 'bg-bn-mint' : pct > 25 ? 'bg-amber-400' : 'bg-rose-500'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </button>
    );
  };

  // --- Lobby view ---
  if (!duel) {
    return (
      <div className="p-4 md:p-7 pb-28 md:pb-8 space-y-5">
        <div className="prism-card border prism-border rounded-3xl p-4 md:p-7 space-y-2">
          <div className="flex items-center gap-2.5">
            <Swords className="w-5 h-5 md:w-6 md:h-6 text-bn-mint" />
            <h1 className="text-lg md:text-2xl font-extrabold prism-text">
              AI 對練場（實戰模擬）
            </h1>
            <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-400/35 text-[10px] font-bold">
              BETA
            </span>
          </div>
          <p className="text-xs text-bn-muted leading-relaxed">
            模擬真實 HOCG 對戰盤面與 5 步驟回合流程。手機版已最佳化直式一屏盤面、底部彈出操作面板、一鍵開場與即時戰報條。
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-5">
          {/* Player Deck Selector */}
          <div className="prism-card border border-slate-700/50 rounded-2xl p-4 md:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-extrabold text-white text-sm">
                <User className="w-4 h-4 text-sky-300" />
                選擇你的牌組
              </div>
              <div className="flex bg-bn-rail p-1 rounded-xl border border-bn-border text-xs">
                <button
                  onClick={() => setPlayerDeckTab('meta')}
                  className={`px-3 py-1.5 rounded-lg font-semibold min-h-[34px] ${
                    playerDeckTab === 'meta' ? 'bg-sky-500/25 text-sky-200' : 'text-bn-muted'
                  }`}
                >
                  大賽 ({metaDecks.length})
                </button>
                <button
                  onClick={() => setPlayerDeckTab('user')}
                  className={`px-3 py-1.5 rounded-lg font-semibold min-h-[34px] ${
                    playerDeckTab === 'user' ? 'bg-bn-mint/25 text-bn-mint' : 'text-bn-muted'
                  }`}
                >
                  我的 ({userDecks.length})
                </button>
              </div>
            </div>

            {playerChoice && (
              <div className="px-3.5 py-2.5 rounded-xl bg-sky-500/15 border border-sky-400/40 text-xs flex items-center justify-between">
                <span className="text-sky-200 font-semibold truncate">
                  已選：{playerChoice.label}
                </span>
                <span className="font-mono text-[10px] text-sky-300 shrink-0 ml-2">
                  {playerChoice.type === 'meta' ? playerChoice.id : '自組'}
                </span>
              </div>
            )}

            {playerDeckTab === 'meta' ? (
              <div className="space-y-2.5">
                <input
                  value={playerMetaQuery}
                  onChange={(e) => setPlayerMetaQuery(e.target.value)}
                  placeholder="搜尋大賽卡組（主推名 / 代碼 / 賽事）…"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-bn-rail border border-bn-border text-xs text-white focus:outline-none focus:border-sky-400"
                />
                <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                  {lobbyLoading ? (
                    <div className="py-8 text-center text-xs text-bn-muted">載入大賽卡組中…</div>
                  ) : (
                    filteredMetaDecks.map((d) => {
                      const active =
                        playerChoice?.type === 'meta' && playerChoice.id === d.deck_code;
                      const label = `${d.oshi_zh || d.title} (${d.deck_code})`;
                      return (
                        <button
                          key={d.deck_code}
                          onClick={() => setPlayerChoice({ type: 'meta', id: d.deck_code, label })}
                          className={`w-full min-h-[54px] flex items-center gap-3 p-2.5 rounded-xl border text-left transition active:scale-[0.99] ${
                            active
                              ? 'bg-sky-500/20 border-sky-400/70'
                              : 'bg-bn-rail/60 border-bn-border hover:border-slate-500'
                          }`}
                        >
                          {d.oshi_image && (
                            <img
                              src={d.oshi_image}
                              className="w-9 h-12 rounded-lg object-cover border border-bn-border shrink-0"
                            />
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {d.oshi_zh || d.title}
                              {d.rank === 1 && <span className="ml-1.5 text-amber-300">🥇</span>}
                            </div>
                            <div className="text-[10.5px] text-bn-muted truncate">
                              {d.event_date} · {d.deck_code} · {d.main_count}/{d.yell_count}
                            </div>
                          </div>
                          <div className="flex gap-1 shrink-0">
                            {d.colors.map((c) => (
                              <span
                                key={c}
                                className={`w-2.5 h-2.5 rounded-full ${COLOR_META[c]?.dot || 'bg-slate-400'}`}
                              />
                            ))}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
                {userDecks.length === 0 ? (
                  <div className="py-10 text-center text-xs text-bn-muted border border-dashed border-bn-border rounded-xl">
                    尚未建立個人牌組，可先至「牌組檢索」複製一副上位牌組！
                  </div>
                ) : (
                  userDecks.map(({ deck, validation }) => {
                    const active = playerChoice?.type === 'user' && playerChoice.id === deck.id;
                    return (
                      <button
                        key={deck.id}
                        onClick={() =>
                          setPlayerChoice({ type: 'user', id: deck.id, label: deck.name })
                        }
                        className={`w-full min-h-[56px] flex items-center justify-between p-3 rounded-xl border text-left transition ${
                          active
                            ? 'bg-bn-mint/20 border-bn-mint/70'
                            : 'bg-bn-rail/60 border-bn-border hover:border-slate-500'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-bold text-white">{deck.name}</div>
                          <div className="text-[11px] font-mono text-bn-muted mt-0.5">
                            主推 {validation.oshi_count}/1 · 主牌 {validation.main_count}/50 · 應援 {validation.yell_count}/20
                          </div>
                        </div>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                            validation.valid
                              ? 'bg-bn-mint/20 text-bn-mint'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {validation.valid ? '合規' : '待補'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* AI Opponent & Options */}
          <div className="prism-card border border-slate-700/50 rounded-2xl p-4 md:p-5 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center gap-2 font-extrabold text-white text-sm">
                <Bot className="w-4 h-4 text-violet-300" />
                AI 對手與規則設定
              </div>

              <div className="space-y-2">
                <label className="text-xs text-bn-muted font-semibold">對手牌組</label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    onClick={() => setAiChoice({ mode: 'random' })}
                    className={`min-h-[44px] flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl border text-xs font-bold transition ${
                      aiChoice.mode === 'random'
                        ? 'bg-violet-500/25 border-violet-400/60 text-violet-100'
                        : 'bg-bn-rail border-bn-border text-bn-muted'
                    }`}
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    隨機上位對手
                  </button>
                  <select
                    value={aiChoice.mode === 'meta' ? aiChoice.code || '' : ''}
                    onChange={(e) => {
                      const code = e.target.value;
                      if (!code) {
                        setAiChoice({ mode: 'random' });
                      } else {
                        const found = metaDecks.find((d) => d.deck_code === code);
                        setAiChoice({
                          mode: 'meta',
                          code,
                          label: found ? `${found.oshi_zh || found.title} (AI)` : `${code} (AI)`,
                        });
                      }
                    }}
                    className="min-h-[44px] flex-1 px-3 py-2 rounded-xl bg-bn-rail border border-bn-border text-xs text-white focus:outline-none focus:border-violet-400"
                  >
                    <option value="">指定大賽對手…</option>
                    {metaDecks.slice(0, 80).map((d) => (
                      <option key={d.deck_code} value={d.deck_code}>
                        {d.oshi_zh || d.title} ({d.deck_code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-bn-muted font-semibold">AI 思考難度</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setDifficulty('normal')}
                    className={`min-h-[58px] p-3 rounded-xl border text-left transition ${
                      difficulty === 'normal'
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-white'
                        : 'bg-bn-rail border-bn-border text-bn-muted'
                    }`}
                  >
                    <div className="text-xs font-bold">休閒練牌 AI</div>
                    <div className="text-[10.5px] opacity-80 mt-0.5">穩定出牌，適合熟悉連段</div>
                  </button>
                  <button
                    onClick={() => setDifficulty('smart')}
                    className={`min-h-[58px] p-3 rounded-xl border text-left transition ${
                      difficulty === 'smart'
                        ? 'bg-rose-500/20 border-rose-400/60 text-white'
                        : 'bg-bn-rail border-bn-border text-bn-muted'
                    }`}
                  >
                    <div className="text-xs font-bold">競技上位 AI</div>
                    <div className="text-[10.5px] opacity-80 mt-0.5">主動連動、交棒、算斬殺</div>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-bn-muted font-semibold">先後攻決定</label>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {(
                    [
                      ['random', '隨機'],
                      ['player', '玩家先攻'],
                      ['ai', 'AI 先攻'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => setTurnOrder(k)}
                      className={`min-h-[44px] py-2 rounded-xl border font-semibold transition ${
                        turnOrder === k
                          ? 'bg-sky-500/25 border-sky-400/60 text-sky-100'
                          : 'bg-bn-rail border-bn-border text-bn-muted'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              onClick={startMatch}
              disabled={starting || !playerChoice}
              className="hidden lg:flex w-full items-center justify-center gap-2 py-3.5 rounded-2xl bg-gradient-to-r from-sky-400 via-bn-mint to-violet-400 text-bn-rail font-extrabold text-base shadow-prism hover:brightness-110 transition disabled:opacity-50"
            >
              <Play className="w-5 h-5 fill-current" />
              {starting ? '正在準備牌組與場地…' : '開始對練！'}
            </button>
          </div>
        </div>

        {/* Sticky Start CTA for Mobile/Tablet */}
        <div className="lg:hidden fixed inset-x-0 bottom-14 z-20 px-4 pb-2 pointer-events-none">
          <button
            onClick={startMatch}
            disabled={starting || !playerChoice}
            className="pointer-events-auto w-full min-h-[50px] flex items-center justify-center gap-2 py-3 rounded-2xl bg-gradient-to-r from-sky-400 via-bn-mint to-violet-400 text-bn-rail font-extrabold text-base shadow-2xl active:scale-[0.99] transition disabled:opacity-50"
          >
            <Play className="w-5 h-5 fill-current" />
            {starting ? '正在準備場地…' : '開始對練！'}
          </button>
        </div>
      </div>
    );
  }

  // --- Inspector content (shared between Desktop Right Panel & Mobile Bottom Sheet) ---
  const pBoard = duel.players.player;
  const aiBoard = duel.players.ai;

  const selectedHandCard =
    selection?.kind === 'hand' ? pBoard.hand[selection.index] || null : null;
  const selectedUnitInfo = (() => {
    if (selection?.kind !== 'unit') return null;
    const b = duel.players[selection.side];
    if (b.center?.instanceId === selection.instanceId) {
      return { side: selection.side, slot: 'center' as const, unit: b.center };
    }
    if (b.collab?.instanceId === selection.instanceId) {
      return { side: selection.side, slot: 'collab' as const, unit: b.collab };
    }
    const back = b.back.find((u) => u.instanceId === selection.instanceId);
    if (back) return { side: selection.side, slot: 'back' as const, unit: back };
    return null;
  })();
  const selectedOshi = selection?.kind === 'oshi' ? duel.players[selection.side].oshi : null;

  const inspectorCard: CardRecord | null =
    selectedHandCard || selectedUnitInfo?.unit.card || selectedOshi || null;

  const showMobileSheet = Boolean(
    selection && !isTargetingMode && !duel.pendingDeckPick && duel.phase !== 'gameover'
  );
  const latestLog = duel.logs[duel.logs.length - 1] || null;

  const hasSetupDebut = pBoard.hand.some((c) => c.bloom_stage === 'Debut');

  const activeYellCard: CardRecord | null =
    duel.pendingLifeAttachSide === 'player' && duel.pendingLifeCard
      ? duel.pendingLifeCard
      : duel.phase === 'cheer' && isPlayerTurn && duel.pendingCheerCard
        ? duel.pendingCheerCard
        : null;

  const canQuickCollab = Boolean(
    isPlayerTurn &&
      duel.phase === 'main' &&
      !pBoard.collab &&
      !pBoard.collabUsedThisTurn &&
      pBoard.back.some((u) => !u.rested)
  );

  const playerSlotEntries: { side: Side; unit: StageHolomen; slotLabel: string }[] = [];
  if (pBoard.center) playerSlotEntries.push({ side: 'player', unit: pBoard.center, slotLabel: '中央' });
  if (pBoard.collab) playerSlotEntries.push({ side: 'player', unit: pBoard.collab, slotLabel: '連動' });
  pBoard.back.forEach((u, i) =>
    playerSlotEntries.push({ side: 'player', unit: u, slotLabel: `後${i + 1}` })
  );

  const bloomableHandEntries =
    isPlayerTurn && duel.phase === 'main' && pBoard.turnsTaken >= 2
      ? pBoard.hand
          .map((card, index) => ({ card, index }))
          .filter(
            ({ card }) =>
              isHolomenCard(card) &&
              (card.bloom_stage === '1st' || card.bloom_stage === '2nd') &&
              allStageUnits(pBoard).some((u) => canUnitBloomWith(duel, 'player', u, card))
          )
      : [];

  const targetCandidates: { side: Side; unit: StageHolomen; slotLabel: string }[] = (() => {
    if (!isTargetingMode) return [];
    if (duel.pendingOwnUnitTarget?.side === 'player') {
      const pt = duel.pendingOwnUnitTarget;
      if (pt.kind === 'oshi_cheer') return playerSlotEntries;
      if (pt.kind === 'oshi_heal') {
        const damaged = playerSlotEntries.filter((e) => e.unit.damage > 0);
        return damaged.length > 0 ? damaged : playerSlotEntries;
      }
      if (pt.kind === 'move_yell_from') {
        return playerSlotEntries.filter((e) => e.unit.attachedYells.length > 0);
      }
      if (pt.kind === 'move_yell_to') {
        return playerSlotEntries.filter((e) => e.unit.instanceId !== pt.sourceInstanceId);
      }
      if (pt.kind === 'archive_cheer') {
        const filtered = playerSlotEntries.filter((e) => {
          if (pt.filterTag && !e.unit.card.tags.some((t) => t.includes(pt.filterTag!))) return false;
          if (pt.filterColor && resolveCardColor(e.unit.card) !== pt.filterColor) return false;
          if (
            pt.filterNameSubstr &&
            !(e.unit.card.name_jp || '').replace(/\s+/g, '').includes(pt.filterNameSubstr.replace(/\s+/g, ''))
          ) {
            return false;
          }
          return true;
        });
        return filtered.length > 0 ? filtered : playerSlotEntries;
      }
      if (pt.kind === 'unrest') {
        const filtered = playerSlotEntries.filter((e) => {
          if (!e.unit.rested) return false;
          if (
            pt.filterNameSubstr &&
            !(e.unit.card.name_jp || '').replace(/\s+/g, '').includes(pt.filterNameSubstr.replace(/\s+/g, ''))
          ) {
            return false;
          }
          return true;
        });
        return filtered.length > 0 ? filtered : playerSlotEntries.filter((e) => e.unit.rested);
      }
      if (pt.kind === 'free_switch_center') {
        return playerSlotEntries.filter((e) => e.slotLabel.startsWith('後') && !e.unit.rested);
      }
    }
    if (duel.pendingOppBackTarget?.side === 'player') {
      return aiBoard.back.map((u, i) => ({ side: 'ai' as Side, unit: u, slotLabel: `敵後${i + 1}` }));
    }
    if (
      duel.pendingLifeAttachSide === 'player' ||
      (duel.phase === 'cheer' && isPlayerTurn && duel.pendingCheerCard) ||
      pendingEquipHandIdx !== null
    ) {
      return playerSlotEntries;
    }
    if (duel.pendingCenterPromoteSide === 'player') {
      const eligibleIds = new Set(getEligiblePromoteUnits(pBoard).map((u) => u.instanceId));
      return playerSlotEntries.filter((e) => eligibleIds.has(e.unit.instanceId));
    }
    if (pendingCollabMode) {
      return playerSlotEntries.filter((e) => e.slotLabel.startsWith('後') && !e.unit.rested);
    }
    if (pendingBatonMode) {
      return playerSlotEntries.filter((e) => e.slotLabel.startsWith('後'));
    }
    if (pendingBloomHandIdx !== null) {
      const handCard = pBoard.hand[pendingBloomHandIdx];
      if (!handCard) return [];
      return playerSlotEntries.filter((e) => canUnitBloomWith(duel, 'player', e.unit, handCard));
    }
    return [];
  })();

  const statusBanner = (() => {
    if (duel.phase === 'gameover') return `對戰結束：${duel.winReason}`;
    if (duel.pendingOwnUnitTarget?.side === 'player') {
      return `步驟引導：${duel.pendingOwnUnitTarget.title}`;
    }
    if (duel.pendingOppBackTarget?.side === 'player') {
      return duel.pendingOppBackTarget.title;
    }
    if (duel.pendingLifeAttachSide === 'player') {
      return '生命應援：選擇要幫哪一隻角色充能';
    }
    if (duel.pendingCenterPromoteSide === 'player') {
      return '重置遞補：選擇未休息的後台角色補上中央';
    }
    if (duel.phase === 'setup') {
      return pBoard.center
        ? `已就緒 (${allStageUnits(pBoard).length}/6)，可再放 Debut 或開始`
        : '點手牌 Debut 放中央，或按「一鍵開場」';
    }
    if (!isPlayerTurn) return 'AI 對手思考行動中…';
    if (duel.phase === 'cheer') {
      return `應援充能：選擇要幫哪一隻角色充能`;
    }
    if (pendingCollabMode) return '連動存能 (+1⚡)：選擇未休息的後台角色';
    if (pendingBloomHandIdx !== null) return '綻放升級：選擇要進化的目標角色';
    if (pendingEquipHandIdx !== null) return '裝備支援：選擇要裝備的角色';
    if (pendingBatonMode) return '交棒退場：選擇要換上中央的後台角色';
    if (duel.phase === 'main') {
      return isTurn1First
        ? '先攻第 1 回合（禁 LIMITED／禁 Bloom／禁攻擊，可出人／連動）'
        : `主要階段：舞台 ${allStageUnits(pBoard).length}/6 人`;
    }
    return '藝能技階段：點中央／連動成員發動攻擊';
  })();

  const renderTargetQuickPicker = (compact: boolean) => {
    if (!isTargetingMode || targetCandidates.length === 0) return null;
    const activeYellColor = activeYellCard ? resolveCardColor(activeYellCard) : '';
    const yellCm = activeYellColor ? COLOR_META[activeYellColor] : undefined;
    return (
      <div className="space-y-1.5">
        {activeYellCard && (
          <div className="flex items-center gap-2 px-1">
            {activeYellCard.primary_image_url ? (
              <img
                src={activeYellCard.primary_image_url}
                className="w-8 h-11 rounded-md object-cover border border-bn-mint/70 shrink-0 shadow"
              />
            ) : (
              <div className="w-8 h-11 rounded-md bg-bn-surface border border-bn-mint/70 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-bn-mint">
                {yellCm && (
                  <span className={`w-2.5 h-2.5 rounded-full border border-white/60 ${yellCm.dot}`} />
                )}
                <span className="truncate">
                  {duel.pendingLifeAttachSide === 'player' ? '❤️ 生命應援：' : '⚡ 翻出應援：'}
                  {displayCardName(activeYellCard, showTranslation)}
                </span>
              </div>
              <div className="text-[10px] text-slate-300">
                點擊下方任一角色按鈕（或場上發光卡）立即充能
              </div>
            </div>
          </div>
        )}
        <div
          className={`flex gap-2 overflow-x-auto pb-0.5 ${
            compact ? 'snap-x snap-mandatory' : 'flex-wrap'
          }`}
        >
          {targetCandidates.map(({ side: tSide, unit, slotLabel }) => {
            const cname = displayCardName(unit.card, showTranslation);
            return (
              <button
                key={unit.instanceId}
                onClick={() => handleUnitClick(tSide, unit)}
                className={`${
                  compact ? 'snap-start shrink-0 min-w-[122px]' : ''
                } flex items-center gap-2 px-2.5 py-2 rounded-xl bg-bn-rail border-2 ${
                  tSide === 'ai'
                    ? 'border-rose-400/80 hover:bg-rose-950/60'
                    : 'border-bn-mint/70 hover:bg-emerald-950/60'
                } active:scale-95 transition text-left`}
              >
                {unit.card.primary_image_url && (
                  <img
                    src={unit.card.primary_image_url}
                    className="w-7 h-10 rounded object-cover border border-slate-500 shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="px-1 rounded bg-sky-500/25 text-sky-200 text-[9px] font-bold">
                      {slotLabel}
                    </span>
                    <span className="text-[11px] font-bold text-white truncate max-w-[76px]">
                      {cname}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 mt-1">
                    {unit.attachedYells.length === 0 ? (
                      <span className="text-[9.5px] text-slate-400">無應援</span>
                    ) : (
                      unit.attachedYells.map((y, idx) => (
                        <span
                          key={`${y.card_id}-${idx}`}
                          className={`w-2.5 h-2.5 rounded-full border border-black/70 ${
                            COLOR_META[resolveCardColor(y)]?.dot || 'bg-slate-300'
                          }`}
                        />
                      ))
                    )}
                    <span className="text-[9px] text-bn-mint font-mono ml-1">
                      ({unit.attachedYells.length})
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const isOwnUnitTargetCandidate = (unitId: string): boolean => {
    if (duel.pendingOwnUnitTarget?.side !== 'player') return false;
    return targetCandidates.some((c) => c.side === 'player' && c.unit.instanceId === unitId);
  };

  const renderOshiSkillCards = (isMobileSheet: boolean) => {
    const touchCls = isMobileSheet ? 'min-h-[46px] text-sm' : 'py-2 text-xs';
    const passiveGuide = getPassiveOshiGuideZh(pBoard.oshi);
    const allSkills = parseOshiSkills(pBoard.oshi);
    const activeSkills = allSkills.filter((sk) => !sk.isPassive);
    const passiveSkills = allSkills.filter((sk) => sk.isPassive);

    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/35 font-mono font-bold">
            <Zap className="w-3 h-3" />
            目前 {pBoard.holoPower.length}⚡
          </span>
          <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-200 border border-sky-400/30 font-bold">
            階段：{PHASE_SHORT[duel.phase]}
          </span>
          {!isPlayerTurn && (
            <span className="px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-200 border border-violet-400/35 font-bold">
              對手回合
            </span>
          )}
        </div>

        {passiveGuide && (
          <div className="p-3 rounded-xl bg-violet-950/50 border border-violet-400/45 space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="px-1.5 py-0.5 rounded bg-violet-500/30 text-violet-100 text-[10px] font-bold">
                常駐 · {passiveGuide.timing}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  pBoard.stageSkillUsedThisTurn
                    ? 'bg-emerald-500/25 text-emerald-200'
                    : passiveGuide.automated
                      ? 'bg-sky-500/20 text-sky-200'
                      : 'bg-amber-500/20 text-amber-200'
                }`}
              >
                {pBoard.stageSkillUsedThisTurn
                  ? '本回合已觸發'
                  : passiveGuide.automated
                    ? '自動監聽中'
                    : '需沙盒輔助'}
              </span>
            </div>
            <div className="text-xs font-bold text-white leading-snug">{passiveGuide.summary}</div>
            {passiveSkills.map((psk, idx) => (
              <div
                key={idx}
                className="text-[10.5px] text-slate-300/90 whitespace-pre-wrap leading-relaxed pt-1 border-t border-violet-400/20"
              >
                {showTranslation ? psk.effectZh || psk.effectJp : psk.effectJp || psk.effectZh}
              </div>
            ))}
          </div>
        )}

        {activeSkills.map((sk, i) => {
          const check = canActivateOshiSkill(duel, 'player', sk);
          const enoughPower = pBoard.holoPower.length >= sk.cost;
          const summary = summarizeOshiSkillZh(sk);
          return (
            <div
              key={`${sk.id}-${i}`}
              className={`p-3 rounded-xl border space-y-2 ${
                check.ok
                  ? 'bg-sky-950/45 border-sky-400/60 shadow-[0_0_14px_rgba(56,189,248,0.16)]'
                  : 'bg-bn-rail border-slate-700/60'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-extrabold text-sky-100 flex items-center gap-1 flex-wrap">
                    <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span className="truncate">{showTranslation ? sk.nameZh || sk.nameJp : sk.nameJp}</span>
                    <span className="px-1.5 py-0.2 rounded bg-violet-500/25 text-violet-200 border border-violet-400/35 text-[9.5px] font-bold">
                      {sk.oncePerGame ? 'SP 整場1次' : '每回合1次'}
                    </span>
                  </div>
                </div>
                <span
                  className={`font-mono text-[11px] font-extrabold px-1.5 py-0.5 rounded shrink-0 ${
                    enoughPower
                      ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                      : 'bg-rose-500/20 text-rose-200 border border-rose-400/35'
                  }`}
                >
                  需 {sk.cost}⚡
                </span>
              </div>

              <div
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold ${
                  sk.autoKind === 'custom'
                    ? 'bg-slate-800/70 border-slate-600/60 text-slate-200'
                    : 'bg-amber-500/10 border-amber-400/30 text-amber-100'
                }`}
              >
                {sk.autoKind === 'custom' ? `手動輔助效果：${summary}` : `效果預覽：${summary}`}
              </div>

              <div className="text-[11px] text-bn-muted whitespace-pre-wrap leading-relaxed">
                {showTranslation ? sk.effectZh || sk.effectJp : sk.effectJp || sk.effectZh}
              </div>

              <button
                onClick={() => {
                  setDuel(activateOshiSkill(duel, sk.id));
                  setOshiGuideOpen(false);
                  if (isMobileSheet) setSelection(null);
                }}
                disabled={!check.ok}
                className={`w-full ${touchCls} px-3 rounded-xl font-extrabold transition ${
                  check.ok
                    ? 'bg-gradient-to-r from-sky-400 to-violet-400 text-bn-rail hover:brightness-110 active:scale-[0.99]'
                    : 'bg-bn-surface/70 border border-slate-600/60 text-slate-300 cursor-not-allowed'
                }`}
              >
                {check.ok ? `✨ 立即發動（消耗 ${sk.cost}⚡）` : check.reason || '目前無法發動'}
              </button>
            </div>
          );
        })}

        {allSkills.length === 0 && (
          <div className="p-3 rounded-xl bg-bn-rail border border-slate-700/60 text-xs text-bn-muted text-center">
            此主推卡暫無可解析的技能說明
          </div>
        )}
      </div>
    );
  };

  const renderGuidedPerformancePanel = (compact: boolean) => {
    if (duel.phase !== 'performance' || !isPlayerTurn || isTargetingMode || duel.pendingDeckPick) {
      return null;
    }
    const frontUnits: { slot: 'center' | 'collab'; label: string; unit: StageHolomen }[] = [];
    if (pBoard.center) frontUnits.push({ slot: 'center', label: '中央', unit: pBoard.center });
    if (pBoard.collab) frontUnits.push({ slot: 'collab', label: '連動', unit: pBoard.collab });

    const tgt = aiBoard[attackTargetSlot] || aiBoard.center || aiBoard.collab;
    const anyCanAttack =
      Boolean(tgt) &&
      frontUnits.some(({ unit }) =>
        parseArts(unit.card).some((art) => canUnitUseArt(duel, 'player', unit, art).ok)
      );

    return (
      <div className="space-y-2">
        {/* Target Bar + Quick Oshi Skill */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-bold text-rose-200">🎯 攻擊目標：</span>
            {aiBoard.center && (
              <button
                onClick={() => setAttackTargetSlot('center')}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold transition ${
                  attackTargetSlot === 'center'
                    ? 'bg-rose-500 text-white shadow'
                    : 'bg-bn-rail border border-slate-600 text-slate-300'
                }`}
              >
                中央 HP {Math.max(0, getEffectiveMaxHp(aiBoard.center) - aiBoard.center.damage)}
              </button>
            )}
            {aiBoard.collab && (
              <button
                onClick={() => setAttackTargetSlot('collab')}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold transition ${
                  attackTargetSlot === 'collab'
                    ? 'bg-rose-500 text-white shadow'
                    : 'bg-bn-rail border border-slate-600 text-slate-300'
                }`}
              >
                連動 HP {Math.max(0, getEffectiveMaxHp(aiBoard.collab) - aiBoard.collab.damage)}
              </button>
            )}
          </div>
          {canUseAnyOshiSkill && (
            <button
              onClick={() => setOshiGuideOpen(true)}
              className="min-h-[30px] px-2.5 rounded-lg bg-gradient-to-r from-amber-400/90 to-violet-400/90 text-bn-rail text-[11px] font-extrabold animate-pulse shrink-0"
            >
              ✨ 攻擊前可發動主推技！
            </button>
          )}
        </div>

        {/* Ready Art Cards */}
        {frontUnits.length === 0 ? (
          <div className="text-xs text-slate-300 py-2 text-center">
            前場沒有可攻擊的成員，請結束回合。
          </div>
        ) : (
          <div
            className={`flex gap-2 overflow-x-auto pb-0.5 ${
              compact ? 'snap-x snap-mandatory' : 'flex-wrap'
            }`}
          >
            {frontUnits.map(({ slot, label, unit }) => {
              const arts = parseArts(unit.card);
              return (
                <div
                  key={unit.instanceId}
                  className={`${
                    compact ? 'snap-start shrink-0 min-w-[235px] max-w-[280px]' : 'flex-1 min-w-[220px]'
                  } p-2 rounded-xl bg-bn-rail/90 border border-slate-700/70 space-y-1.5`}
                >
                  <div className="flex items-center gap-1.5">
                    {unit.card.primary_image_url && (
                      <img
                        src={unit.card.primary_image_url}
                        className="w-6 h-8 rounded object-cover border border-slate-500 shrink-0"
                      />
                    )}
                    <span className="px-1.5 py-0.2 rounded bg-sky-500/25 text-sky-200 text-[9.5px] font-bold shrink-0">
                      {label}
                    </span>
                    <span className="text-[11px] font-bold text-white truncate">
                      {displayCardName(unit.card, showTranslation)}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {arts.map((art, artIdx) => {
                      const useCheck = canUnitUseArt(duel, 'player', unit, art);
                      const dmgCalc = tgt
                        ? computeUnitArtDamage(duel, 'player', unit, art, tgt)
                        : { total: art.damage, tokkouApplied: false, stageSkillBonus: 0, artCondBonus: 0, giftReduction: 0 };
                      const targetRemHp = tgt
                        ? Math.max(0, getEffectiveMaxHp(tgt) - tgt.damage)
                        : 9999;
                      const isLethal = Boolean(tgt && dmgCalc.total >= targetRemHp);
                      return (
                        <button
                          key={artIdx}
                          disabled={!useCheck.ok || !tgt}
                          onClick={() =>
                            setDuel(performAttack(duel, slot, artIdx, attackTargetSlot))
                          }
                          className={`w-full min-h-[42px] px-2.5 py-1.5 rounded-lg border text-left transition active:scale-[0.98] ${
                            useCheck.ok && tgt
                              ? 'bg-gradient-to-r from-rose-500/25 to-amber-500/20 border-rose-400/55 hover:border-rose-300'
                              : 'bg-bn-surface/50 border-slate-700/60 opacity-50 cursor-not-allowed'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11.5px] font-extrabold text-white truncate">
                              {showTranslation ? art.nameZh || art.nameJp : art.nameJp}
                            </span>
                            <span className="font-mono text-xs font-extrabold text-amber-300 shrink-0">
                              {dmgCalc.total}
                              {dmgCalc.stageSkillBonus > 0 && (
                                <span className="text-violet-300 ml-1 text-[9.5px]">
                                  常駐+{dmgCalc.stageSkillBonus}
                                </span>
                              )}
                              {dmgCalc.artCondBonus > 0 && (
                                <span className="text-bn-mint ml-1 text-[9.5px]">
                                  效果+{dmgCalc.artCondBonus}
                                </span>
                              )}
                              {dmgCalc.tokkouApplied && (
                                <span className="text-rose-300 ml-1 text-[9.5px]">弱點+50!</span>
                              )}
                              {isLethal && (
                                <span className="ml-1 px-1 rounded bg-rose-500 text-white text-[9px]">
                                  擊倒!
                                </span>
                              )}
                            </span>
                          </div>
                          <div className="flex items-center flex-wrap gap-1 mt-0.5">
                            {art.cost.map((c, ci) => (
                              <span
                                key={ci}
                                className={`w-2.5 h-2.5 rounded-full border border-white/40 ${COLOR_META[c]?.dot || 'bg-zinc-400'}`}
                              />
                            ))}
                            <span className="text-[10px] text-slate-200 ml-0.5">
                              {useCheck.isExtraRepeatArt
                                ? '招式連擊：可再發動不同招式！'
                                : useCheck.isExtraTowaArt
                                  ? '常駐連擊：可再攻擊！'
                                  : useCheck.ok
                                    ? '點擊發動攻擊'
                                    : useCheck.reason || '無法攻擊'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!anyCanAttack && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-sky-500/15 border border-sky-400/40">
            <span className="text-[11px] font-semibold text-sky-100">
              本回合前場皆已行動完畢 → 點擊「結束回合」
            </span>
            <button
              onClick={() => {
                clearPendingModes();
                setSelection(null);
                setDuel(endTurn(duel));
              }}
              className="min-h-[34px] px-3 rounded-lg bg-sky-400 text-bn-rail text-xs font-extrabold shrink-0"
            >
              結束回合
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderPrimaryStageAction = (mobileCompact: boolean) => {
    const btnSize = mobileCompact ? 'min-h-[40px] px-3 text-xs' : 'px-3.5 py-1.5 text-xs';
    if (isTargetingMode) {
      if (
        duel.pendingOwnUnitTarget?.side === 'player' &&
        duel.pendingOwnUnitTarget.allowFinishEarly &&
        (duel.pendingOwnUnitTarget.attachedSoFar || 0) >= 1
      ) {
        return (
          <button
            onClick={() => setDuel(finishOwnUnitTarget(duel))}
            className={`${btnSize} rounded-xl bg-bn-mint text-bn-rail font-extrabold shrink-0`}
          >
            完成充能
          </button>
        );
      }
      if (
        pendingBloomHandIdx !== null ||
        pendingEquipHandIdx !== null ||
        pendingBatonMode ||
        pendingCollabMode
      ) {
        return (
          <button
            onClick={clearPendingModes}
            className={`${btnSize} rounded-xl bg-bn-rail border border-slate-400 font-bold text-slate-100 shrink-0`}
          >
            取消選擇
          </button>
        );
      }
      return null;
    }

    if (duel.phase === 'setup') {
      return (
        <div className="flex items-center gap-1.5 shrink-0">
          {!pBoard.mulliganUsed && (
            <button
              onClick={() => {
                setDuel(performPlayerMulligan(duel));
                setSelection(null);
              }}
              className={`${btnSize} flex items-center gap-1 rounded-xl bg-bn-rail border border-amber-400/50 text-amber-200 font-bold`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              重抽
            </button>
          )}
          {!pBoard.center ? (
            <button
              onClick={() => {
                setDuel(autoSetupPlayerAndStart(duel));
                setSelection(null);
              }}
              disabled={!hasSetupDebut}
              className={`${btnSize} rounded-xl bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail font-extrabold shadow disabled:opacity-40`}
            >
              一鍵開場
            </button>
          ) : (
            <button
              onClick={() => {
                setDuel(confirmSetupAndStart(duel));
                setSelection(null);
              }}
              className={`${btnSize} rounded-xl bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail font-extrabold shadow`}
            >
              開始對戰
            </button>
          )}
        </div>
      );
    }

    if (isPlayerTurn && duel.phase === 'main') {
      const hasAnyOshiSkill = Boolean(pBoard.oshi && parseOshiSkills(pBoard.oshi).length > 0);
      return (
        <div className="flex items-center gap-1.5 shrink-0">
          {hasAnyOshiSkill && (
            <button
              onClick={() => setOshiGuideOpen(true)}
              className={`${btnSize} flex items-center gap-1 rounded-xl font-bold whitespace-nowrap ${
                canUseAnyOshiSkill
                  ? 'bg-gradient-to-r from-amber-400 to-violet-400 text-bn-rail animate-pulse shadow'
                  : 'bg-violet-500/20 border border-violet-400/45 text-violet-100'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {canUseAnyOshiSkill ? '主推技(可用!)' : `主推技 ⚡${pBoard.holoPower.length}`}
            </button>
          )}
          {canQuickCollab && (
            <button
              onClick={() => {
                clearPendingModes();
                setSelection(null);
                setPendingCollabMode(true);
              }}
              className={`${btnSize} flex items-center gap-1 rounded-xl bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400/60 text-sky-100 font-bold whitespace-nowrap`}
            >
              <Zap className="w-3.5 h-3.5 text-amber-300" />
              連動存能
            </button>
          )}
          <button
            onClick={() => {
              clearPendingModes();
              const nextDuel = enterPerformancePhase(duel);
              setDuel(nextDuel);
              if (nextDuel.phase === 'performance') {
                const centerReady =
                  nextDuel.players.player.center &&
                  parseArts(nextDuel.players.player.center.card).some(
                    (a) =>
                      canUnitUseArt(
                        nextDuel,
                        'player',
                        nextDuel.players.player.center!,
                        a
                      ).ok
                  );
                const collabReady =
                  nextDuel.players.player.collab &&
                  parseArts(nextDuel.players.player.collab.card).some(
                    (a) =>
                      canUnitUseArt(
                        nextDuel,
                        'player',
                        nextDuel.players.player.collab!,
                        a
                      ).ok
                  );
                const pickUnit = centerReady
                  ? nextDuel.players.player.center
                  : collabReady
                    ? nextDuel.players.player.collab
                    : nextDuel.players.player.center || nextDuel.players.player.collab;
                setSelection(
                  pickUnit ? { kind: 'unit', side: 'player', instanceId: pickUnit.instanceId } : null
                );
              } else {
                setSelection(null);
              }
            }}
            className={`${btnSize} flex items-center gap-1 rounded-xl bg-gradient-to-r from-amber-400 to-rose-400 text-bn-rail font-extrabold shadow shrink-0 whitespace-nowrap`}
          >
            {isTurn1First ? '結束回合' : '藝能技'}
            {!isTurn1First && <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </div>
      );
    }

    if (isPlayerTurn && duel.phase === 'performance') {
      const hasAnyOshiSkill = Boolean(pBoard.oshi && parseOshiSkills(pBoard.oshi).length > 0);
      return (
        <div className="flex items-center gap-1.5 shrink-0">
          {hasAnyOshiSkill && (
            <button
              onClick={() => setOshiGuideOpen(true)}
              className={`${btnSize} flex items-center gap-1 rounded-xl font-bold whitespace-nowrap ${
                canUseAnyOshiSkill
                  ? 'bg-gradient-to-r from-amber-400 to-violet-400 text-bn-rail animate-pulse shadow'
                  : 'bg-violet-500/20 border border-violet-400/45 text-violet-100'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {canUseAnyOshiSkill ? '主推技(可用!)' : `主推技 ⚡${pBoard.holoPower.length}`}
            </button>
          )}
          <button
            onClick={() => {
              clearPendingModes();
              setSelection(null);
              setDuel(endTurn(duel));
            }}
            disabled={Boolean(
              duel.pendingLifeAttachSide ||
                duel.pendingCenterPromoteSide ||
                duel.pendingOwnUnitTarget
            )}
            className={`${btnSize} rounded-xl bg-sky-400 hover:bg-sky-300 text-bn-rail font-extrabold shadow disabled:opacity-40 shrink-0 whitespace-nowrap`}
          >
            結束回合
          </button>
        </div>
      );
    }

    return null;
  };

  const renderActionButtons = (isMobileSheet: boolean) => {
    const touchCls = isMobileSheet ? 'min-h-[46px] text-sm' : 'py-2 text-xs';
    return (
      <>
        {/* Hand card actions */}
        {selection?.kind === 'hand' && selectedHandCard && (
          <div className="space-y-2">
            {duel.phase === 'setup' && (
              <div className="flex gap-2">
                {selectedHandCard.bloom_stage === 'Debut' && (
                  <button
                    onClick={() => {
                      setDuel(placeSetupDebut(duel, selection.index, 'center'));
                      setSelection(null);
                    }}
                    className={`flex-1 ${touchCls} rounded-xl bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail font-extrabold`}
                  >
                    放上中央舞台
                  </button>
                )}
                {(selectedHandCard.bloom_stage === 'Debut' ||
                  selectedHandCard.bloom_stage === 'Spot') &&
                  canAddToBack(pBoard) && (
                    <button
                      onClick={() => {
                        setDuel(placeSetupDebut(duel, selection.index, 'back'));
                        setSelection(null);
                      }}
                      className={`flex-1 ${touchCls} rounded-xl bg-bn-surface border border-bn-mint/50 text-bn-mint font-bold`}
                    >
                      放到後台
                    </button>
                  )}
              </div>
            )}

            {duel.phase === 'main' && isPlayerTurn && isHolomenCard(selectedHandCard) && (
              <div className="flex flex-wrap gap-2">
                {(selectedHandCard.bloom_stage === 'Debut' ||
                  selectedHandCard.bloom_stage === 'Spot') && (
                    <button
                      disabled={!canAddToBack(pBoard)}
                      onClick={() => {
                        setDuel(playDebutOrSpotToBack(duel, selection.index));
                        setSelection(null);
                      }}
                      className={`flex-1 ${touchCls} rounded-xl bg-bn-mint text-bn-rail font-extrabold disabled:opacity-40`}
                    >
                      {canAddToBack(pBoard) ? '出到後台' : '舞台已滿 6/6 人'}
                    </button>
                  )}
                {(selectedHandCard.bloom_stage === '1st' ||
                  selectedHandCard.bloom_stage === '2nd') &&
                  (() => {
                    const validBloomTargets = allStageUnits(pBoard).filter((u) =>
                      canUnitBloomWith(duel, 'player', u, selectedHandCard)
                    );
                    const canBloomNow = pBoard.turnsTaken > 1 && validBloomTargets.length > 0;
                    return (
                      <div className="flex-1 space-y-1.5">
                        {canBloomNow && (
                          <div className="text-[10.5px] text-violet-200 bg-violet-500/10 border border-violet-400/30 rounded-lg px-2.5 py-1">
                            可綻放目標：
                            {validBloomTargets
                              .map((u) => displayCardName(u.card, showTranslation))
                              .join('、')}
                          </div>
                        )}
                        <button
                          onClick={() => {
                            if (validBloomTargets.length === 1) {
                              setDuel(
                                bloomUnit(duel, selection.index, validBloomTargets[0].instanceId)
                              );
                              setSelection(null);
                            } else {
                              setPendingBloomHandIdx(selection.index);
                              if (isMobileSheet) setSelection(null);
                            }
                          }}
                          disabled={!canBloomNow}
                          className={`w-full ${touchCls} rounded-xl bg-gradient-to-r from-violet-400 to-sky-400 text-bn-rail font-extrabold disabled:opacity-40`}
                        >
                          {pBoard.turnsTaken <= 1
                            ? '雙方第 1 回合不可綻放'
                            : validBloomTargets.length === 1
                              ? `綻放升級 → ${displayCardName(validBloomTargets[0].card, showTranslation)}`
                              : '綻放升級 (Bloom)'}
                        </button>
                      </div>
                    );
                  })()}
              </div>
            )}

            {selectedHandCard.card_type === 'サポート' &&
              (() => {
                const eff = parseSupportEffect(selectedHandCard);
                const playCheck = canPlaySupport(duel, 'player', selectedHandCard);
                return (
                  <div className="space-y-2">
                    <div className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-xl px-3 py-2">
                      {eff.isLimited && <span className="font-bold mr-1">[LIMITED]</span>}
                      {eff.summaryZh}
                    </div>
                    {duel.phase === 'main' && isPlayerTurn && (
                      <button
                        onClick={() => {
                          if (eff.isEquipment) {
                            setPendingEquipHandIdx(selection.index);
                            if (isMobileSheet) setSelection(null);
                          } else {
                            setDuel(playSupportCard(duel, selection.index));
                            setSelection(null);
                          }
                        }}
                        disabled={!playCheck.ok}
                        className={`w-full ${touchCls} rounded-xl bg-amber-400 text-bn-rail font-extrabold disabled:opacity-40`}
                      >
                        {!playCheck.ok
                          ? playCheck.reason || '目前無法使用'
                          : eff.isEquipment
                            ? '選擇場上成員裝備'
                            : '發動這張支援卡'}
                      </button>
                    )}
                  </div>
                );
              })()}
          </div>
        )}

        {/* Stage unit actions (Player units) */}
        {selectedUnitInfo && selectedUnitInfo.side === 'player' && isPlayerTurn && (
          <div className="space-y-2">
            {duel.phase === 'main' && (
              <div className="flex flex-wrap gap-2">
                {selectedUnitInfo.slot === 'back' &&
                  !pBoard.collab &&
                  !pBoard.collabUsedThisTurn && (
                    <button
                      disabled={selectedUnitInfo.unit.rested}
                      onClick={() => {
                        setDuel(collabUnit(duel, selectedUnitInfo.unit.instanceId));
                        setSelection(null);
                      }}
                      className={`flex-1 ${touchCls} rounded-xl bg-sky-400 text-bn-rail font-extrabold disabled:opacity-40`}
                    >
                      {selectedUnitInfo.unit.rested ? '休息中（不可連動）' : '連動 (Collab +1 HPwr)'}
                    </button>
                  )}
                {selectedUnitInfo.slot === 'center' &&
                  !pBoard.batonUsedThisTurn &&
                  pBoard.back.length > 0 && (
                    <button
                      onClick={() => {
                        setPendingBatonMode(true);
                        if (isMobileSheet) setSelection(null);
                      }}
                      disabled={
                        selectedUnitInfo.unit.attachedYells.length <
                        parseBatonPassCost(selectedUnitInfo.unit.card)
                      }
                      className={`flex-1 ${touchCls} rounded-xl bg-violet-400 text-bn-rail font-extrabold disabled:opacity-40`}
                    >
                      交棒退場 (需 {parseBatonPassCost(selectedUnitInfo.unit.card)} 應援)
                    </button>
                  )}
              </div>
            )}

            {/* Arts buttons during Performance step */}
            {(selectedUnitInfo.slot === 'center' || selectedUnitInfo.slot === 'collab') &&
              duel.phase === 'performance' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-bn-muted">
                    <span>攻擊目標：</span>
                    <div className="flex gap-1.5">
                      {aiBoard.center && (
                        <button
                          onClick={() => setAttackTargetSlot('center')}
                          className={`min-h-[34px] px-3 rounded-lg font-bold text-xs ${
                            attackTargetSlot === 'center'
                              ? 'bg-rose-500 text-white'
                              : 'bg-bn-rail text-bn-muted border border-bn-border'
                          }`}
                        >
                          中央 (HP {Math.max(0, getEffectiveMaxHp(aiBoard.center) - aiBoard.center.damage)})
                        </button>
                      )}
                      {aiBoard.collab && (
                        <button
                          onClick={() => setAttackTargetSlot('collab')}
                          className={`min-h-[34px] px-3 rounded-lg font-bold text-xs ${
                            attackTargetSlot === 'collab'
                              ? 'bg-rose-500 text-white'
                              : 'bg-bn-rail text-bn-muted border border-bn-border'
                          }`}
                        >
                          連動 (HP {Math.max(0, getEffectiveMaxHp(aiBoard.collab) - aiBoard.collab.damage)})
                        </button>
                      )}
                    </div>
                  </div>
                  {parseArts(selectedUnitInfo.unit.card).map((art, artIdx) => {
                    const useCheck = canUnitUseArt(
                      duel,
                      'player',
                      selectedUnitInfo.unit,
                      art
                    );
                    const tgt = aiBoard[attackTargetSlot] || aiBoard.center || aiBoard.collab;
                    const dmgCalc = tgt
                      ? computeUnitArtDamage(
                          duel,
                          'player',
                          selectedUnitInfo.unit,
                          art,
                          tgt
                        )
                      : { total: art.damage, tokkouApplied: false, stageSkillBonus: 0, artCondBonus: 0, giftReduction: 0 };
                    const targetRemHp = tgt
                      ? Math.max(0, getEffectiveMaxHp(tgt) - tgt.damage)
                      : 9999;
                    const isLethal = Boolean(tgt && dmgCalc.total >= targetRemHp);
                    return (
                      <button
                        key={artIdx}
                        disabled={
                          !useCheck.ok ||
                          !tgt ||
                          Boolean(duel.pendingLifeAttachSide)
                        }
                        onClick={() => {
                          setDuel(
                            performAttack(
                              duel,
                              selectedUnitInfo.slot as 'center' | 'collab',
                              artIdx,
                              attackTargetSlot
                            )
                          );
                          if (isMobileSheet) setSelection(null);
                        }}
                        className="w-full min-h-[54px] p-3 rounded-xl bg-gradient-to-r from-rose-500/25 to-amber-500/20 border border-rose-400/50 hover:border-rose-300 text-left transition disabled:opacity-40 active:scale-[0.99]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-extrabold text-white truncate">
                            {showTranslation ? art.nameZh || art.nameJp : art.nameJp}
                          </span>
                          <span className="font-mono text-sm font-extrabold text-amber-300 shrink-0">
                            {dmgCalc.total}
                            {dmgCalc.stageSkillBonus > 0 && (
                              <span className="text-violet-300 ml-1 text-[10px]">
                                常駐+{dmgCalc.stageSkillBonus}
                              </span>
                            )}
                            {dmgCalc.artCondBonus > 0 && (
                              <span className="text-bn-mint ml-1 text-[10px]">
                                效果+{dmgCalc.artCondBonus}
                              </span>
                            )}
                            {dmgCalc.tokkouApplied && (
                              <span className="text-rose-300 ml-1 text-xs">弱點+50!</span>
                            )}
                            {isLethal && (
                              <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-500 text-white text-[10px]">
                                擊倒!
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="flex items-center flex-wrap gap-1 mt-1">
                          {art.cost.map((c, ci) => (
                            <span
                              key={ci}
                              className={`w-3.5 h-3.5 rounded-full border border-white/40 ${COLOR_META[c]?.dot || 'bg-zinc-400'}`}
                              title={COLOR_META[c]?.label || c}
                            />
                          ))}
                          {art.tokkouColor && (
                            <span className="px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-200 border border-rose-400/35 text-[9.5px] font-bold">
                              特攻 {COLOR_META[art.tokkouColor]?.label || art.tokkouColor}+{art.tokkouBonus || 50}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-200 ml-1">
                            {useCheck.isExtraRepeatArt
                              ? '招式連擊：可再發動不同招式！'
                              : useCheck.isExtraTowaArt
                                ? '常駐連擊：可再攻擊！'
                                : useCheck.ok
                                  ? '點擊發動攻擊'
                                  : useCheck.reason || '無法攻擊'}
                          </span>
                        </div>
                        {(showTranslation ? art.effectZh || art.effectJp : art.effectJp) && (
                          <div className="text-[10.5px] text-slate-300 mt-1.5 leading-snug line-clamp-3">
                            {showTranslation ? art.effectZh || art.effectJp : art.effectJp}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
          </div>
        )}

        {/* Oshi Skill buttons */}
        {selection?.kind === 'oshi' && selection.side === 'player' &&
          renderOshiSkillCards(isMobileSheet)}
      </>
    );
  };

  const renderCardDetails = (card: CardRecord) => (
    <>
      <div className="flex gap-3">
        {card.primary_image_url && (
          <img
            src={card.primary_image_url}
            className="w-16 h-[88px] sm:w-20 sm:h-28 rounded-xl object-cover border border-bn-border shrink-0"
          />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-[10px] font-mono text-sky-300">
            {card.card_id} · {card.bloom_stage || card.support_type || card.card_type}
          </div>
          <h3 className="text-sm font-extrabold text-white leading-snug">
            {displayCardName(card, showTranslation)}
          </h3>
          {card.hp && (
            <div className="text-[11px] font-mono text-bn-mint">
              HP {card.hp} {card.baton_pass && `· 交棒 ${card.baton_pass}`}
            </div>
          )}
          {card.life && (
            <div className="text-[11px] font-mono text-rose-300">LIFE {card.life}</div>
          )}
        </div>
      </div>

      <div className="pt-2 border-t border-slate-700/50 text-[11.5px] text-slate-300 whitespace-pre-wrap leading-relaxed space-y-2">
        {isHolomenCard(card) && (
          <div className="space-y-1.5">
            <div className="text-sky-300 font-bold text-[11px]">藝能技（招式）</div>
            {parseArts(card).map((art, i) => {
              const title = showTranslation ? art.nameZh || art.nameJp : art.nameJp;
              const eff = showTranslation ? art.effectZh || art.effectJp : art.effectJp;
              return (
                <div
                  key={i}
                  className="p-2 rounded-xl bg-bn-rail/80 border border-slate-700/60 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 min-w-0">
                      {art.cost.map((c, ci) => (
                        <span
                          key={ci}
                          className={`w-3 h-3 rounded-full border border-white/40 shrink-0 ${COLOR_META[c]?.dot || 'bg-zinc-400'}`}
                          title={COLOR_META[c]?.label || c}
                        />
                      ))}
                      <span className="font-bold text-white truncate">{title}</span>
                    </div>
                    <div className="flex items-center gap-1 font-mono shrink-0">
                      <span className="text-amber-300 font-extrabold">
                        {art.damage}
                        {art.isPlus ? '+' : ''}
                      </span>
                      {art.tokkouColor && (
                        <span className="px-1 rounded bg-rose-500/20 text-rose-200 text-[9.5px] font-bold">
                          {COLOR_META[art.tokkouColor]?.label || art.tokkouColor}+{art.tokkouBonus || 50}
                        </span>
                      )}
                    </div>
                  </div>
                  {eff && <div className="text-[10.5px] text-slate-300 leading-snug">{eff}</div>}
                </div>
              );
            })}
          </div>
        )}
        {(card.effect_jp || card.text_jp) && (
          <div>
            <span className="text-bn-mint font-bold">效果：</span>
            {showTranslation && (card.translation?.effect_zh || card.translation?.text_zh)
              ? card.translation.effect_zh || card.translation.text_zh
              : card.effect_jp || card.text_jp}
          </div>
        )}
      </div>
    </>
  );

  const displayCardForDesktop = inspectorCard || pBoard.oshi;

  return (
    <div className="p-2 md:p-4 space-y-2 md:space-y-3 min-h-[100dvh] flex flex-col">
      {/* Compact Top Bar */}
      <div className="prism-card border prism-border rounded-2xl px-2.5 sm:px-4 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
          <div className="flex items-center gap-1 font-extrabold text-white text-xs sm:text-sm shrink-0">
            <Swords className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-bn-mint" />
            <span>T{duel.turn}</span>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-bold border shrink-0 ${
              isPlayerTurn
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                : 'bg-violet-500/20 text-violet-200 border-violet-400/40'
            }`}
          >
            {isPlayerTurn ? '你' : 'AI'} · {PHASE_SHORT[duel.phase]}
          </span>
          <div className="hidden md:flex items-center gap-1">
            {PHASE_LABELS.map((ph) => (
              <span
                key={ph.key}
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                  duel.phase === ph.key
                    ? 'bg-bn-mint text-bn-rail'
                    : 'bg-bn-rail/60 text-bn-muted'
                }`}
              >
                {ph.label}
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Mobile Battle Log toggle button */}
          <button
            onClick={() => setMobileLogOpen(true)}
            className="lg:hidden flex items-center gap-1 px-2 py-1.5 rounded-lg bg-bn-rail border border-sky-400/35 text-[10.5px] font-semibold text-sky-200"
            title="展開完整戰報"
          >
            <ScrollText className="w-3.5 h-3.5" />
            <span className="font-mono">{duel.logs.length}</span>
          </button>

          <div className="relative">
            <button
              onClick={() => setSandboxOpen((v) => !v)}
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-bn-rail border border-bn-border text-[10.5px] sm:text-[11px] font-semibold text-amber-200 hover:border-amber-400/60"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">沙盒輔助</span>
            </button>
            {sandboxOpen && (
              <div className="absolute right-0 mt-1.5 z-40 w-52 p-2.5 rounded-xl bg-bn-rail border border-amber-400/40 shadow-2xl space-y-1.5 text-xs">
                <div className="text-[10px] text-amber-300 font-bold mb-1">
                  特殊新彈卡手動補強
                </div>
                <button
                  onClick={() => {
                    setDuel(sandboxDraw(duel, 'player'));
                    setSandboxOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-lg bg-bn-surface hover:bg-bn-surface2 text-white"
                >
                  ＋ 額外抽 1 張牌
                </button>
                <button
                  onClick={() => {
                    setDuel(sandboxAddHoloPower(duel));
                    setSandboxOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-lg bg-bn-surface hover:bg-bn-surface2 text-white"
                >
                  ＋ 1 張 Holo Power
                </button>
                {pBoard.center && (
                  <>
                    <button
                      onClick={() => {
                        setDuel(sandboxAddCheer(duel, pBoard.center!.instanceId));
                        setSandboxOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-lg bg-bn-surface hover:bg-bn-surface2 text-white"
                    >
                      ＋ 補 1 應援給中央
                    </button>
                    <button
                      onClick={() => {
                        setDuel(
                          sandboxAdjustDamage(duel, 'player', pBoard.center!.instanceId, -20)
                        );
                        setSandboxOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-lg bg-bn-surface hover:bg-bn-surface2 text-white"
                    >
                      中央傷害 -20
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <button
            onClick={handleRematch}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-bn-rail border border-bn-border text-[10.5px] sm:text-[11px] font-semibold text-white hover:border-sky-400/60"
            title="重新開局"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">重開</span>
          </button>

          <button
            onClick={handleExitToLobby}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-bn-rail border border-bn-border text-[10.5px] sm:text-[11px] font-semibold text-bn-muted hover:text-white"
            title="返回大廳換牌組"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">換牌組</span>
          </button>
        </div>
      </div>

      {/* Main Arena Split */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-2.5 md:gap-3 items-start pb-[170px] lg:pb-0">
        {/* Left: Duel Mat */}
        <div className="lg:col-span-8 space-y-2 relative">
          {/* Non-blocking Floating Skill Activation Toast */}
          {skillToast && (
            <div className="sticky top-2 z-30 flex justify-center pointer-events-none px-2 -mb-2">
              <button
                onClick={() => setSkillToast(null)}
                className="pointer-events-auto max-w-full flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-gradient-to-r from-violet-950/95 via-sky-950/95 to-violet-950/95 border border-amber-300/70 shadow-[0_8px_28px_rgba(139,92,246,0.45)] text-xs font-bold text-amber-100 backdrop-blur-md active:scale-95 transition"
              >
                <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
                <span className="truncate">{skillToast.text}</span>
              </button>
            </div>
          )}
          {/* AI Half */}
          <div className="rounded-2xl bg-gradient-to-b from-violet-950/35 to-bn-rail/80 border border-violet-500/25 p-2 sm:p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[10.5px] sm:text-[11px]">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <button
                  onClick={() => setSelection({ kind: 'oshi', side: 'ai' })}
                  className="flex items-center gap-1.5 min-w-0 hover:text-violet-200 transition"
                >
                  {aiBoard.oshi?.primary_image_url && (
                    <img
                      src={aiBoard.oshi.primary_image_url}
                      className="w-6 h-8 sm:w-7 sm:h-10 rounded object-cover border border-violet-400/50 shrink-0"
                    />
                  )}
                  <span className="font-bold text-white truncate max-w-[82px] sm:max-w-none">
                    {aiBoard.label}
                  </span>
                </button>
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-200 font-mono font-bold shrink-0">
                  <Heart className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-rose-400 text-rose-400" />
                  {aiBoard.life.length}
                </span>
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 font-mono font-bold shrink-0">
                  <Zap className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                  {aiBoard.holoPower.length}
                </span>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 font-mono text-bn-muted text-[9.5px] sm:text-[10px] shrink-0">
                <span>手{aiBoard.hand.length}</span>
                <span>牌{aiBoard.deck.length}</span>
                <span>援{aiBoard.yellDeck.length}</span>
                <button
                  onClick={() => {
                    setArchiveModalSide('ai');
                    setArchiveFilter('all');
                    setArchiveInspectCard(null);
                  }}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-bn-rail border border-violet-400/40 text-violet-200 hover:border-violet-300 active:scale-95 transition font-mono font-bold"
                  title="查看 AI 棄牌區"
                >
                  <Layers className="w-2.5 h-2.5" />
                  棄{aiBoard.archive.length}
                </button>
              </div>
            </div>

            {/* AI Back Stage: 5-col responsive grid (zero horizontal scroll on phones!) */}
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2 w-full max-w-[490px] mx-auto">
              {[0, 1, 2, 3, 4].map((idx) => {
                const u = aiBoard.back[idx] || null;
                const hlOpp = Boolean(u && duel.pendingOppBackTarget?.side === 'player');
                return (
                  <React.Fragment key={idx}>
                    {renderStageCard(u, 'ai', `後${idx + 1}`, true, hlOpp)}
                  </React.Fragment>
                );
              })}
            </div>

            {/* AI Front Stage */}
            <div className="flex items-center justify-center gap-3 sm:gap-4">
              {renderStageCard(aiBoard.collab, 'ai', '連動', false)}
              {renderStageCard(aiBoard.center, 'ai', '中央', false)}
            </div>
          </div>

          {/* Mobile Live Action Ticker */}
          {latestLog && (
            <button
              onClick={() => setMobileLogOpen(true)}
              className={`lg:hidden w-full text-left px-3 py-1.5 rounded-xl border text-[11px] flex items-center justify-between gap-2 truncate ${
                latestLog.highlight === 'down'
                  ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                  : latestLog.highlight === 'attack'
                    ? 'bg-sky-500/15 border-sky-400/40 text-sky-100'
                    : latestLog.highlight === 'skill'
                      ? 'bg-violet-500/15 border-violet-400/40 text-violet-200'
                      : 'bg-bn-rail/80 border-slate-700/60 text-slate-300'
              }`}
            >
              <span className="truncate">
                <span className="font-mono text-[9.5px] opacity-65 mr-1">T{latestLog.turn}</span>
                {latestLog.text}
              </span>
              <span className="text-[10px] text-sky-300 shrink-0 font-semibold">戰報 ›</span>
            </button>
          )}

          {/* Center Phase Guidance Bar (Full controls & desktop target picker) */}
          <div
            className={`rounded-xl px-3 sm:px-4 py-2 space-y-2 border ${
              isTargetingMode
                ? 'bg-emerald-950/60 border-bn-mint/70 shadow-[0_0_16px_rgba(62,207,142,0.18)]'
                : 'bg-bn-surface/95 border-sky-400/35'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] sm:text-xs font-semibold text-sky-100 flex-1 min-w-0 leading-snug flex items-center gap-2 flex-wrap">
                <span>{statusBanner}</span>
                {bloomableHandEntries.length > 0 && !isTargetingMode && (
                  <button
                    onClick={() => {
                      const first = bloomableHandEntries[0];
                      const validTargets = allStageUnits(pBoard).filter((u) =>
                        canUnitBloomWith(duel, 'player', u, first.card)
                      );
                      if (bloomableHandEntries.length === 1 && validTargets.length > 1) {
                        clearPendingModes();
                        setSelection(null);
                        setPendingBloomHandIdx(first.index);
                      } else {
                        clearPendingModes();
                        setSelection({ kind: 'hand', index: first.index });
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/30 hover:bg-violet-500/45 border border-violet-300/60 text-violet-100 text-[10.5px] font-bold transition shrink-0"
                  >
                    🌸 可綻放 ({bloomableHandEntries.length})
                  </button>
                )}
              </div>
              <div className="hidden lg:flex items-center gap-2 shrink-0">
                {renderPrimaryStageAction(false)}
              </div>
              {isTargetingMode && (
                <div className="lg:hidden shrink-0">{renderPrimaryStageAction(true)}</div>
              )}
            </div>
            {isTargetingMode && (
              <div className="hidden lg:block">{renderTargetQuickPicker(false)}</div>
            )}
            {duel.phase === 'performance' && isPlayerTurn && !isTargetingMode && !duel.pendingDeckPick && (
              <div className="hidden lg:block">{renderGuidedPerformancePanel(false)}</div>
            )}
          </div>

          {/* Player Half */}
          <div className="rounded-2xl bg-gradient-to-t from-sky-950/35 to-bn-rail/80 border border-sky-500/25 p-2 sm:p-3 space-y-2">
            {/* Player Front Stage */}
            <div className="flex items-center justify-center gap-3 sm:gap-4">
                    {renderStageCard(
                pBoard.collab,
                'player',
                '連動',
                false,
                Boolean(
                  pBoard.collab &&
                    ((duel.phase === 'cheer' && isPlayerTurn) ||
                      duel.pendingLifeAttachSide === 'player' ||
                      isOwnUnitTargetCandidate(pBoard.collab.instanceId) ||
                      pendingEquipHandIdx !== null ||
                      (pendingBloomHandIdx !== null &&
                        canUnitBloomWith(
                          duel,
                          'player',
                          pBoard.collab,
                          pBoard.hand[pendingBloomHandIdx]
                        )))
                )
              )}
              {renderStageCard(
                pBoard.center,
                'player',
                '中央',
                false,
                Boolean(
                  pBoard.center &&
                    ((duel.phase === 'cheer' && isPlayerTurn) ||
                      duel.pendingLifeAttachSide === 'player' ||
                      isOwnUnitTargetCandidate(pBoard.center.instanceId) ||
                      pendingEquipHandIdx !== null ||
                      (pendingBloomHandIdx !== null &&
                        canUnitBloomWith(
                          duel,
                          'player',
                          pBoard.center,
                          pBoard.hand[pendingBloomHandIdx]
                        )))
                )
              )}
            </div>

            {/* Player Back Stage: 5-col responsive grid */}
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2 w-full max-w-[490px] mx-auto">
              {[0, 1, 2, 3, 4].map((idx) => {
                const u = pBoard.back[idx] || null;
                const promoteIds =
                  duel.pendingCenterPromoteSide === 'player'
                    ? new Set(getEligiblePromoteUnits(pBoard).map((x) => x.instanceId))
                    : null;
                const hl = Boolean(
                  u &&
                    ((duel.phase === 'cheer' && isPlayerTurn) ||
                      duel.pendingLifeAttachSide === 'player' ||
                      isOwnUnitTargetCandidate(u.instanceId) ||
                      (promoteIds && promoteIds.has(u.instanceId)) ||
                      pendingBatonMode ||
                      (pendingCollabMode && !u.rested) ||
                      pendingEquipHandIdx !== null ||
                      (pendingBloomHandIdx !== null &&
                        canUnitBloomWith(duel, 'player', u, pBoard.hand[pendingBloomHandIdx])))
                );
                return (
                  <React.Fragment key={idx}>
                    {renderStageCard(u, 'player', `後${idx + 1}`, true, hl)}
                  </React.Fragment>
                );
              })}
            </div>

            {/* Player stats row */}
            <div className="flex items-center justify-between gap-2 text-[10.5px] sm:text-[11px] px-0.5">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <button
                  onClick={() => {
                    if (window.innerWidth < 1024) {
                      setOshiGuideOpen(true);
                    } else {
                      setSelection({ kind: 'oshi', side: 'player' });
                    }
                  }}
                  className={`flex items-center gap-1.5 min-w-0 rounded-lg pr-1.5 transition ${
                    canUseAnyOshiSkill
                      ? 'ring-2 ring-amber-400/80 bg-amber-500/10'
                      : 'hover:text-sky-200'
                  }`}
                >
                  {pBoard.oshi?.primary_image_url && (
                    <img
                      src={pBoard.oshi.primary_image_url}
                      className="w-6 h-8 sm:w-7 sm:h-10 rounded object-cover border border-bn-mint/60 shrink-0"
                    />
                  )}
                  <span className="font-bold text-white truncate max-w-[74px] sm:max-w-none">
                    {pBoard.label}
                  </span>
                  {hasOshiStageSkill(pBoard.oshi) && (
                    <span className="px-1 py-0.2 rounded bg-violet-500/25 text-violet-200 border border-violet-400/40 text-[9px] font-bold shrink-0">
                      常駐
                    </span>
                  )}
                  {canUseAnyOshiSkill && (
                    <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0 animate-pulse" />
                  )}
                </button>
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-200 font-mono font-bold shrink-0">
                  <Heart className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-rose-400 text-rose-400" />
                  {pBoard.life.length}
                </span>
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 font-mono font-bold shrink-0">
                  <Zap className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                  {pBoard.holoPower.length}
                </span>
                {pBoard.turnDamageBonus > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-bn-mint/20 text-bn-mint font-mono font-bold shrink-0">
                    +{pBoard.turnDamageBonus}
                  </span>
                )}
                {pBoard.extraTurnGranted && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-500/25 text-amber-200 text-[9.5px] font-bold shrink-0">
                    ⏳額外回合
                  </span>
                )}
                {pBoard.nextOppTurnDamageReduction > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-sky-500/25 text-sky-200 text-[9.5px] font-bold shrink-0">
                    🛡️減傷-{pBoard.nextOppTurnDamageReduction}
                  </span>
                )}
                {pBoard.centerFirstArtShield > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-sky-500/25 text-sky-200 text-[9.5px] font-bold shrink-0">
                    🛡️首擊-{pBoard.centerFirstArtShield}
                  </span>
                )}
                {pBoard.suiseiSplashPending && (
                  <span className="px-1.5 py-0.5 rounded-full bg-blue-500/25 text-blue-200 text-[9.5px] font-bold shrink-0">
                    ☄️貫穿待發
                  </span>
                )}
                {pBoard.kiaraPhoenixArmed && (
                  <span className="px-1.5 py-0.5 rounded-full bg-rose-500/25 text-rose-200 text-[9.5px] font-bold shrink-0">
                    🔥不死鳥
                  </span>
                )}
                {pBoard.limitedLimitThisTurn > 1 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-[9.5px] font-bold shrink-0">
                    LIMITED×{pBoard.limitedLimitThisTurn}
                  </span>
                )}
                {pBoard.freeArtCostThisTurn && (
                  <span className="px-1.5 py-0.5 rounded-full bg-violet-500/25 text-violet-200 text-[9.5px] font-bold shrink-0">
                    ⚡招式免費
                  </span>
                )}
                {(pBoard.melaColorlessMinus1ThisTurn || pBoard.nerissaColorlessMinus1) && (
                  <span className="px-1.5 py-0.5 rounded-full bg-violet-500/25 text-violet-200 text-[9.5px] font-bold shrink-0">
                    ◇-1
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 font-mono text-bn-muted text-[9.5px] sm:text-[10px] shrink-0">
                <span>手{pBoard.hand.length}</span>
                <span>牌{pBoard.deck.length}</span>
                <span>援{pBoard.yellDeck.length}</span>
                <button
                  onClick={() => {
                    setArchiveModalSide('player');
                    setArchiveFilter('all');
                    setArchiveInspectCard(null);
                  }}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/50 text-sky-200 hover:border-sky-300 active:scale-95 transition font-mono font-bold"
                  title="查看我方棄牌區"
                >
                  <Layers className="w-2.5 h-2.5" />
                  棄{pBoard.archive.length}
                </button>
              </div>
            </div>

            {/* Desktop Hand (stays inside card) */}
            <div className="hidden lg:block pt-2 border-t border-slate-700/50">
              <div className="text-[10.5px] text-bn-muted mb-1.5 px-1">
                你的手牌（點擊卡片查看效果與操作，綠框代表目前可打出/綻放）
              </div>
              <div className="flex gap-2 overflow-x-auto pb-2 px-1">
                {pBoard.hand.map((card, idx) => {
                  const usable = canPlayHandCard(idx);
                  const isSel = selection?.kind === 'hand' && selection.index === idx;
                  const cname = displayCardName(card, showTranslation);
                  return (
                    <button
                      key={`${card.card_id}-${idx}`}
                      onClick={() => {
                        clearPendingModes();
                        setSelection({ kind: 'hand', index: idx });
                      }}
                      className={`relative w-[88px] h-[122px] rounded-xl overflow-hidden border-2 shrink-0 transition-all ${
                        isSel
                          ? 'border-sky-300 ring-2 ring-sky-400/60 -translate-y-2'
                          : usable
                            ? 'border-bn-mint/80 hover:-translate-y-1.5'
                            : 'border-slate-600/70 opacity-85 hover:opacity-100'
                      }`}
                    >
                      {card.primary_image_url ? (
                        <img
                          src={card.primary_image_url}
                          alt={cname}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-bn-surface flex items-center justify-center text-[10px] p-1 text-center text-white">
                          {cname}
                        </div>
                      )}
                      <span
                        className={`absolute top-1 left-1 px-1 rounded text-[8.5px] font-bold ${
                          isBuzzHolomen(card)
                            ? 'bg-amber-500/90 text-bn-rail'
                            : 'bg-black/75 text-white'
                        }`}
                      >
                        {isBuzzHolomen(card) ? 'Buzz' : card.bloom_stage || card.support_type || card.card_type}
                      </span>
                      <div className="absolute inset-x-0 bottom-0 bg-black/80 px-1 py-0.5 text-[8.5px] text-white truncate">
                        {cname}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Desktop Inspector + Battle Log */}
        <div className="hidden lg:block lg:col-span-4 space-y-3 lg:sticky lg:top-3">
          <div className="prism-card border prism-border rounded-2xl p-4 space-y-3 max-h-[56vh] overflow-y-auto">
            {displayCardForDesktop ? (
              <>
                {renderCardDetails(displayCardForDesktop)}
                <div className="pt-2 border-t border-slate-700/50">
                  {selection === null && pBoard.oshi
                    ? renderOshiSkillCards(false)
                    : renderActionButtons(false)}
                </div>
              </>
            ) : (
              <div className="py-8 text-center text-xs text-bn-muted">
                點擊場上或手牌的任意卡片以查看詳情
              </div>
            )}
          </div>

          <div className="prism-card border border-slate-700/50 rounded-2xl p-3.5 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <ScrollText className="w-3.5 h-3.5 text-sky-300" />
              即時戰報紀錄
            </div>
            <div className="h-52 overflow-y-auto space-y-1.5 pr-1 text-[11px] leading-relaxed">
              {duel.logs.map((entry) => (
                <div
                  key={entry.id}
                  className={`px-2 py-1 rounded-lg ${
                    entry.highlight === 'win'
                      ? 'bg-amber-500/20 text-amber-200 font-bold border border-amber-400/40'
                      : entry.highlight === 'down'
                        ? 'bg-rose-500/20 text-rose-200 font-semibold'
                        : entry.highlight === 'attack'
                          ? 'bg-sky-500/15 text-sky-100'
                          : entry.highlight === 'skill'
                            ? 'bg-violet-500/15 text-violet-200'
                            : entry.side === 'player'
                              ? 'text-bn-mint'
                              : entry.side === 'ai'
                                ? 'text-violet-300'
                                : 'text-bn-muted'
                  }`}
                >
                  <span className="font-mono text-[9.5px] opacity-60 mr-1.5">T{entry.turn}</span>
                  {entry.text}
                </div>
              ))}
              <div ref={logEndRef} />
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Fixed Thumb Hand Dock OR Target/Cheer Quick Picker */}
      <div
        className={`lg:hidden fixed inset-x-0 bottom-0 z-30 backdrop-blur-xl border-t px-2 pt-2 space-y-1.5 shadow-[0_-8px_24px_rgba(0,0,0,0.5)] ${
          isTargetingMode
            ? 'bg-emerald-950/95 border-bn-mint/70'
            : 'bg-bn-rail/95 border-slate-700/70'
        }`}
        style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
      >
        {isTargetingMode && targetCandidates.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="text-xs font-extrabold text-bn-mint truncate">
                {statusBanner}
              </div>
              {renderPrimaryStageAction(true)}
            </div>
            {renderTargetQuickPicker(true)}
          </div>
        ) : duel.phase === 'performance' && isPlayerTurn && !duel.pendingDeckPick ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="text-[11px] font-extrabold text-amber-200 truncate">
                ⚔️ 藝能技攻擊面板
              </div>
              {renderPrimaryStageAction(true)}
            </div>
            {renderGuidedPerformancePanel(true)}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 px-1 overflow-x-auto">
              <div className="text-[10.5px] text-bn-muted shrink-0">
                手牌 {pBoard.hand.length} · 綠框可出
              </div>
              {!isTargetingMode && renderPrimaryStageAction(true)}
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1 snap-x snap-mandatory">
              {pBoard.hand.map((card, idx) => {
                const usable = canPlayHandCard(idx);
                const isSel = selection?.kind === 'hand' && selection.index === idx;
                const cname = displayCardName(card, showTranslation);
                return (
                  <button
                    key={`${card.card_id}-${idx}`}
                    onClick={() => {
                      clearPendingModes();
                      setSelection({ kind: 'hand', index: idx });
                    }}
                    className={`snap-start relative w-[68px] h-[94px] rounded-xl overflow-hidden border-2 shrink-0 transition-transform active:scale-95 ${
                      isSel
                        ? 'border-sky-300 ring-2 ring-sky-400/60 -translate-y-1'
                        : usable
                          ? 'border-bn-mint shadow-[0_0_10px_rgba(62,207,142,0.35)]'
                          : 'border-slate-600/70 opacity-85'
                    }`}
                  >
                    {card.primary_image_url ? (
                      <img src={card.primary_image_url} alt={cname} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-bn-surface flex items-center justify-center text-[9px] p-1 text-center text-white">
                        {cname}
                      </div>
                    )}
                    <span
                      className={`absolute top-0.5 left-0.5 px-1 rounded text-[8px] font-bold leading-tight ${
                        isBuzzHolomen(card)
                          ? 'bg-amber-500/90 text-bn-rail'
                          : 'bg-black/80 text-white'
                      }`}
                    >
                      {isBuzzHolomen(card)
                        ? 'Buzz'
                        : card.bloom_stage || (card.card_type === 'サポート' ? '支援' : card.card_type)}
                    </span>
                    {usable && (
                      <span className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-bn-mint ring-1 ring-black" />
                    )}
                    <div className="absolute inset-x-0 bottom-0 bg-black/85 px-1 py-0.5 text-[8px] text-white truncate">
                      {cname}
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Mobile Action Bottom Sheet (actions pinned at top for easy thumb tap!) */}
      {showMobileSheet && inspectorCard && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-end"
          onClick={() => setSelection(null)}
        >
          <div
            className="w-full max-h-[82dvh] rounded-t-3xl bg-bn-rail border-t border-sky-400/40 shadow-2xl flex flex-col overflow-hidden"
            style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sheet grab handle & header */}
            <div className="px-4 pt-2.5 pb-2 flex items-center justify-between border-b border-slate-700/60">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-1 rounded-full bg-slate-600 shrink-0" />
                <span className="text-xs font-extrabold text-white truncate">
                  {displayCardName(inspectorCard, showTranslation)}
                </span>
              </div>
              <button
                onClick={() => setSelection(null)}
                className="p-1.5 rounded-full bg-bn-surface text-bn-muted hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-4 space-y-4">
              {/* Primary action buttons pinned FIRST for one-thumb reach */}
              <div>{renderActionButtons(true)}</div>

              {/* Card image + text details */}
              <div className="pt-3 border-t border-slate-700/50 space-y-2">
                {renderCardDetails(inspectorCard)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Battle Log Drawer */}
      {mobileLogOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-end"
          onClick={() => setMobileLogOpen(false)}
        >
          <div
            className="w-full max-h-[75dvh] rounded-t-3xl bg-bn-rail border-t border-sky-400/40 shadow-2xl flex flex-col overflow-hidden"
            style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 flex items-center justify-between border-b border-slate-700/60">
              <div className="flex items-center gap-1.5 text-sm font-extrabold text-white">
                <ScrollText className="w-4 h-4 text-sky-300" />
                完整即時戰報 ({duel.logs.length})
              </div>
              <button
                onClick={() => setMobileLogOpen(false)}
                className="p-1.5 rounded-full bg-bn-surface text-bn-muted hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-1.5 text-xs leading-relaxed">
              {duel.logs.map((entry) => (
                <div
                  key={entry.id}
                  className={`px-2.5 py-1.5 rounded-xl ${
                    entry.highlight === 'win'
                      ? 'bg-amber-500/20 text-amber-200 font-bold border border-amber-400/40'
                      : entry.highlight === 'down'
                        ? 'bg-rose-500/20 text-rose-200 font-semibold'
                        : entry.highlight === 'attack'
                          ? 'bg-sky-500/15 text-sky-100'
                          : entry.highlight === 'skill'
                            ? 'bg-violet-500/15 text-violet-200'
                            : entry.side === 'player'
                              ? 'text-bn-mint'
                              : entry.side === 'ai'
                                ? 'text-violet-300'
                                : 'text-bn-muted'
                  }`}
                >
                  <span className="font-mono text-[10px] opacity-60 mr-1.5">T{entry.turn}</span>
                  {entry.text}
                </div>
              ))}
              <div ref={mobileLogEndRef} />
            </div>
          </div>
        </div>
      )}

      {/* Deck / Top / Archive Pick Modal */}
      {duel.pendingDeckPick && duel.pendingDeckPick.side === 'player' && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className="w-full max-w-2xl max-h-[85dvh] rounded-t-3xl sm:rounded-3xl bg-bn-rail border-t sm:border border-sky-400/50 shadow-2xl flex flex-col overflow-hidden"
            style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
          >
            <div className="px-4 py-3 border-b border-slate-700/60 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-sky-200 truncate">
                  {duel.pendingDeckPick.title}
                </div>
                <div className="text-[10.5px] text-bn-muted">
                  已選 {deckPickSelected.length} / {duel.pendingDeckPick.maxPick} 張
                </div>
              </div>
              {duel.pendingDeckPick.minPick === 0 && (
                <button
                  onClick={() => {
                    setDuel(resolveDeckPick(duel, []));
                    setDeckPickSelected([]);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-bn-surface border border-slate-600 text-xs font-bold text-slate-300 shrink-0"
                >
                  略過
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3 sm:p-4 grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {duel.pendingDeckPick.candidates.map(({ idx, card }) => {
                const picked = deckPickSelected.includes(idx);
                const cname = displayCardName(card, showTranslation);
                const maxP = duel.pendingDeckPick!.maxPick;
                return (
                  <button
                    key={`${card.card_id}-${idx}`}
                    onClick={() => {
                      setDeckPickSelected((prev) => {
                        if (prev.includes(idx)) return prev.filter((x) => x !== idx);
                        if (prev.length >= maxP) {
                          return maxP === 1 ? [idx] : prev;
                        }
                        return [...prev, idx];
                      });
                    }}
                    className={`relative rounded-xl overflow-hidden border-2 text-left transition active:scale-95 ${
                      picked
                        ? 'border-bn-mint ring-2 ring-bn-mint/60 scale-[1.02]'
                        : 'border-slate-700 hover:border-sky-400/60'
                    }`}
                  >
                    <div className="aspect-[5/7] bg-bn-surface relative">
                      {card.primary_image_url ? (
                        <img src={card.primary_image_url} alt={cname} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] p-1 text-center text-white">
                          {cname}
                        </div>
                      )}
                      {picked && (
                        <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded-full bg-bn-mint text-bn-rail text-[10px] font-extrabold shadow">
                          ✓
                        </span>
                      )}
                      <span
                        className={`absolute top-1 left-1 px-1 rounded text-[8.5px] font-bold ${
                          isBuzzHolomen(card)
                            ? 'bg-amber-500/90 text-bn-rail'
                            : 'bg-black/75 text-white'
                        }`}
                      >
                        {isBuzzHolomen(card) ? 'Buzz' : card.bloom_stage || card.support_type || card.card_type}
                      </span>
                    </div>
                    <div className="p-1.5 bg-black/80">
                      <div className="text-[10px] font-bold text-white truncate">{cname}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="px-4 pt-2 border-t border-slate-700/60 flex gap-2">
              <button
                onClick={() => {
                  setDuel(resolveDeckPick(duel, deckPickSelected));
                  setDeckPickSelected([]);
                }}
                disabled={deckPickSelected.length < duel.pendingDeckPick.minPick}
                className={`flex-1 min-h-[46px] rounded-xl font-extrabold text-sm disabled:opacity-40 ${
                  duel.pendingDeckPick.destination === 'archive'
                    ? 'bg-gradient-to-r from-rose-400 to-amber-400 text-bn-rail'
                    : 'bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail'
                }`}
              >
                {duel.pendingDeckPick.destination === 'archive'
                  ? `確認棄置 (${deckPickSelected.length})`
                  : duel.pendingDeckPick.destination === 'bloom_from_archive'
                    ? `確認綻放 (${deckPickSelected.length})`
                    : duel.pendingDeckPick.destination === 'equip'
                      ? `確認裝備 (${deckPickSelected.length})`
                      : `確認選擇 (${deckPickSelected.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive (棄牌區) Viewer Modal (Player & AI) */}
      {archiveModalSide !== null &&
        (() => {
          const cards = duel.players[archiveModalSide].archive;
          const holomenCount = cards.filter((c) => isHolomenCard(c)).length;
          const supportCount = cards.filter((c) => c.card_type === 'サポート').length;
          const yellCount = cards.filter((c) => c.card_type === 'エール').length;
          const reversed = cards
            .map((card, origIdx) => ({ card, order: cards.length - origIdx, origIdx }))
            .reverse();
          const filtered = reversed.filter(({ card }) => {
            if (archiveFilter === 'holomen') return isHolomenCard(card);
            if (archiveFilter === 'support') return card.card_type === 'サポート';
            if (archiveFilter === 'yell') return card.card_type === 'エール';
            return true;
          });
          return (
            <div
              className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
              onClick={() => {
                setArchiveModalSide(null);
                setArchiveInspectCard(null);
              }}
            >
              <div
                className="w-full max-w-2xl max-h-[85dvh] rounded-t-3xl sm:rounded-3xl bg-bn-rail border-t sm:border border-sky-400/50 shadow-2xl flex flex-col overflow-hidden"
                style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header */}
                <div className="px-4 py-3 border-b border-slate-700/60 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-sky-200 shrink-0">
                      <Layers className="w-4 h-4" />
                      棄牌區檢視（Archive）
                    </div>
                    <div className="flex bg-bn-surface p-0.5 rounded-lg border border-slate-700/70 text-[11px]">
                      <button
                        onClick={() => {
                          setArchiveModalSide('player');
                          setArchiveInspectCard(null);
                        }}
                        className={`px-2.5 py-1 rounded-md font-bold transition ${
                          archiveModalSide === 'player'
                            ? 'bg-sky-500/30 text-sky-100'
                            : 'text-bn-muted hover:text-white'
                        }`}
                      >
                        我方 ({pBoard.archive.length})
                      </button>
                      <button
                        onClick={() => {
                          setArchiveModalSide('ai');
                          setArchiveInspectCard(null);
                        }}
                        className={`px-2.5 py-1 rounded-md font-bold transition ${
                          archiveModalSide === 'ai'
                            ? 'bg-violet-500/30 text-violet-100'
                            : 'text-bn-muted hover:text-white'
                        }`}
                      >
                        AI ({aiBoard.archive.length})
                      </button>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setArchiveModalSide(null);
                      setArchiveInspectCard(null);
                    }}
                    className="p-1.5 rounded-full bg-bn-surface text-bn-muted hover:text-white shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Filter Bar */}
                {!archiveInspectCard && (
                  <div className="px-4 py-2 border-b border-slate-700/50 flex items-center gap-1.5 overflow-x-auto text-[11px]">
                    {(
                      [
                        ['all', `全部 (${cards.length})`],
                        ['holomen', `成員 (${holomenCount})`],
                        ['support', `支援 (${supportCount})`],
                        ['yell', `應援 (${yellCount})`],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setArchiveFilter(key)}
                        className={`px-2.5 py-1 rounded-full font-bold whitespace-nowrap border transition ${
                          archiveFilter === key
                            ? 'bg-bn-mint/20 border-bn-mint/60 text-bn-mint'
                            : 'bg-bn-surface/60 border-slate-700 text-bn-muted hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-3 sm:p-4">
                  {archiveInspectCard ? (
                    <div className="space-y-3">
                      <button
                        onClick={() => setArchiveInspectCard(null)}
                        className="px-3 py-1.5 rounded-lg bg-bn-surface border border-slate-600 text-xs font-bold text-sky-200 hover:border-sky-400/60"
                      >
                        ← 返回棄牌區列表
                      </button>
                      {renderCardDetails(archiveInspectCard)}
                    </div>
                  ) : filtered.length === 0 ? (
                    <div className="py-12 text-center text-xs text-bn-muted">
                      {cards.length === 0 ? '目前棄牌區是空的' : '目前此分類沒有卡片'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                      {filtered.map(({ card, order, origIdx }) => {
                        const cname = displayCardName(card, showTranslation);
                        return (
                          <button
                            key={`${card.card_id}-${origIdx}`}
                            onClick={() => setArchiveInspectCard(card)}
                            className="relative rounded-xl overflow-hidden border border-slate-700 hover:border-sky-400/70 text-left transition active:scale-95 bg-bn-surface"
                          >
                            <div className="aspect-[5/7] relative">
                              {card.primary_image_url ? (
                                <img
                                  src={card.primary_image_url}
                                  alt={cname}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-[10px] p-1 text-center text-white">
                                  {cname}
                                </div>
                              )}
                              <span className="absolute top-1 left-1 px-1 rounded bg-black/80 text-[8.5px] font-bold text-white">
                                {card.bloom_stage || card.support_type || card.card_type}
                              </span>
                              <span
                                className={`absolute top-1 right-1 px-1 rounded text-[8.5px] font-mono font-bold ${
                                  order === 1
                                    ? 'bg-sky-500/90 text-white'
                                    : 'bg-black/75 text-slate-200'
                                }`}
                              >
                                {order === 1 ? '#1 最新' : `#${order}`}
                              </span>
                            </div>
                            <div className="p-1.5 bg-black/80">
                              <div className="text-[10px] font-bold text-white truncate">
                                {cname}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

      {/* Guided Oshi Skill Command Modal (Desktop & Mobile) */}
      {oshiGuideOpen && pBoard.oshi && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setOshiGuideOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[85dvh] rounded-t-3xl sm:rounded-3xl bg-bn-rail border-t sm:border border-violet-400/50 shadow-2xl flex flex-col overflow-hidden"
            style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-700/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {pBoard.oshi.primary_image_url && (
                  <img
                    src={pBoard.oshi.primary_image_url}
                    className="w-9 h-12 rounded-lg object-cover border border-violet-400/60 shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-violet-200 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    主推技能指揮面板
                  </div>
                  <div className="text-sm font-extrabold text-white truncate">
                    {displayCardName(pBoard.oshi, showTranslation)}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setOshiGuideOpen(false)}
                className="p-1.5 rounded-full bg-bn-surface text-bn-muted hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {renderOshiSkillCards(true)}
            </div>
          </div>
        </div>
      )}

      {/* Victory / Defeat Modal */}
      {duel.phase === 'gameover' && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="prism-card border prism-border rounded-3xl p-6 sm:p-7 max-w-md w-full text-center space-y-5 shadow-2xl">
            <Trophy
              className={`w-14 h-14 mx-auto ${
                duel.winner === 'player' ? 'text-amber-300' : 'text-slate-400'
              }`}
            />
            <div>
              <h2 className="text-2xl font-extrabold prism-text">
                {duel.winner === 'player' ? '恭喜勝利！' : '惜敗，再接再厲！'}
              </h2>
              <p className="text-sm text-slate-300 mt-1.5">{duel.winReason}</p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center font-mono">
              <div className="p-2.5 rounded-xl bg-bn-rail border border-bn-border">
                <div className="text-[10px] text-bn-muted">回合數</div>
                <div className="text-lg font-extrabold text-white">{duel.turn}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-bn-rail border border-bn-border">
                <div className="text-[10px] text-bn-muted">擊倒數</div>
                <div className="text-lg font-extrabold text-bn-mint">{pBoard.downsScored}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-bn-rail border border-bn-border">
                <div className="text-[10px] text-bn-muted">剩餘生命</div>
                <div className="text-lg font-extrabold text-rose-300">{pBoard.life.length}</div>
              </div>
            </div>
            <div className="flex gap-2.5">
              <button
                onClick={handleRematch}
                className="flex-1 min-h-[46px] py-2.5 rounded-xl bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail font-extrabold text-sm"
              >
                再練一場
              </button>
              <button
                onClick={() => setDuel(null)}
                className="flex-1 min-h-[46px] py-2.5 rounded-xl bg-bn-rail border border-bn-border text-white font-bold text-sm hover:border-sky-400/60"
              >
                切換牌組
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
