import type { CardRecord } from '../types';
import {
  type OshiSkillFilter,
  type ParsedArt,
  type ParsedOshiSkill,
  type YellCostOptions,
  calculateArtDamage,
  canBloom,
  canPayYellCost,
  getBaseMemberName,
  isBuzzHolomen,
  isHolomenCard,
  parseArts,
  parseBatonPassCost,
  parseGiftEffect,
  parseOshiSkills,
  parseSupportEffect,
  parseTriggeredEffect,
  resolveCardColor,
} from './hocgParser';

export type Side = 'player' | 'ai';
export type DuelPhase = 'setup' | 'cheer' | 'main' | 'performance' | 'gameover';
export type AiDifficulty = 'normal' | 'smart';

export const MAX_STAGE_MEMBERS = 6;

export interface StageHolomen {
  instanceId: string;
  card: CardRecord;
  stack: CardRecord[];
  attachedYells: CardRecord[];
  attachedTools: CardRecord[];
  damage: number;
  /** True official お休み (resting / horizontal) — cannot Collab or Baton Pass */
  rested: boolean;
  /** Whether this unit has already performed an Art this turn (does NOT cause お休み) */
  attackedThisTurn: boolean;
  placedThisTurn: boolean;
  bloomedThisTurn: boolean;
  bloomedFromDebutTo1stThisTurn: boolean;
  usedArtNamesThisTurn: string[];
  giftUsedThisTurn: boolean;
  unrestedByOshiSkillThisTurn: boolean;
}

export interface PlayerBoard {
  label: string;
  oshi: CardRecord | null;
  hand: CardRecord[];
  deck: CardRecord[];
  yellDeck: CardRecord[];
  life: CardRecord[];
  holoPower: CardRecord[];
  archive: CardRecord[];
  center: StageHolomen | null;
  collab: StageHolomen | null;
  back: StageHolomen[];
  turnsTaken: number;
  limitedUsedThisTurn: boolean;
  limitedUsedCountThisTurn: number;
  limitedLimitThisTurn: number;
  usedOncePerTurnNames: string[];
  usedSupportNamesThisTurn: string[];
  usedOshiSkillNamesThisTurn: string[];
  collabUsedThisTurn: boolean;
  batonUsedThisTurn: boolean;
  oshiSkillUsedThisTurn: boolean;
  oshiSpUsedThisGame: boolean;
  stageSkillUsedThisTurn: boolean;
  artsUsedThisTurn: number;
  mulliganUsed: boolean;
  turnDamageBonus: number;
  extraBloomUnitIds: string[];
  extraTurnGranted: boolean;
  melaColorlessMinus1ThisTurn: boolean;
  freeArtCostThisTurn: boolean;
  nerissaColorlessMinus1: boolean;
  centerExtraSameArtThisTurn: boolean;
  endTurnArchiveYells: number;
  nextOppTurnDamageReduction: number;
  suiseiSplashPending: boolean;
  kiaraPhoenixArmed: boolean;
  ririkaColorlessMinus1ThisTurn: boolean;
  centerFirstArtShield: number;
  allyDownGiftUsedThisTurn: boolean;
  downedLastOppTurn: boolean;
  downedCountLastOppTurn: number;
  downsScored: number;
}

export interface PendingDeckPick {
  side: Side;
  title: string;
  source: 'deck' | 'top' | 'archive' | 'hand' | 'paid_holo';
  topCount?: number;
  candidates: { idx: number; card: CardRecord }[];
  minPick: number;
  maxPick: number;
  destination: 'hand' | 'back' | 'archive' | 'bloom_from_archive' | 'equip';
  postAction?: 'shuffle_deck' | 'rest_to_bottom' | 'if_2_return_1_hand' | 'search_then_damage_bonus';
  bonusDamage?: number;
  paidPool?: CardRecord[];
}

export interface PendingOppBackTarget {
  side: Side;
  kind: 'swap_center' | 'force_collab' | 'su_special_damage';
  title: string;
  afterDamageBonus?: number;
  damageAmount?: number;
}

export interface PendingOwnUnitTarget {
  side: Side;
  kind:
    | 'oshi_cheer'
    | 'oshi_heal'
    | 'move_yell_from'
    | 'move_yell_to'
    | 'archive_cheer'
    | 'unrest'
    | 'free_switch_center';
  title: string;
  remainingCount: number;
  amount?: number;
  sourceInstanceId?: string;
  filterTag?: string;
  filterColor?: string;
  filterNameSubstr?: string;
  allowFinishEarly?: boolean;
  attachedSoFar?: number;
}

export interface BattleLogEntry {
  id: number;
  turn: number;
  side: Side | 'system';
  text: string;
  highlight?: 'attack' | 'down' | 'skill' | 'win';
}

export interface DuelState {
  turn: number;
  firstPlayer: Side;
  activeSide: Side;
  phase: DuelPhase;
  difficulty: AiDifficulty;
  winner: Side | null;
  winReason: string;
  pendingCheerCard: CardRecord | null;
  pendingLifeAttachSide: Side | null;
  pendingLifeCard: CardRecord | null;
  pendingLifeQueue: CardRecord[];
  pendingCenterPromoteSide: Side | null;
  pendingTurnContinueSide: Side | null;
  pendingDeckPick: PendingDeckPick | null;
  pendingOppBackTarget: PendingOppBackTarget | null;
  pendingOwnUnitTarget: PendingOwnUnitTarget | null;
  players: Record<Side, PlayerBoard>;
  logs: BattleLogEntry[];
  nextLogId: number;
  nextInstId: number;
}

export interface DeckBuildInput {
  label: string;
  oshi: CardRecord | null;
  mainDeck: CardRecord[];
  yellDeck: CardRecord[];
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function otherSide(side: Side): Side {
  return side === 'player' ? 'ai' : 'player';
}

function cardLabel(card: CardRecord | null | undefined): string {
  if (!card) return '未知卡片';
  return card.translation?.name_zh || card.name_jp || card.card_id;
}

export function isFirstPlayerTurn1(state: DuelState): boolean {
  return state.turn === 1 && state.activeSide === state.firstPlayer;
}

export function getEffectiveMaxHp(holomen: StageHolomen): number {
  const base = holomen.card.hp || 90;
  let bonus = 0;
  for (const tool of holomen.attachedTools) {
    const eff = parseSupportEffect(tool);
    bonus += eff.equipHpBonus;
  }
  return base + bonus;
}

export function getEquipDamageBonus(holomen: StageHolomen): number {
  let bonus = 0;
  for (const tool of holomen.attachedTools) {
    const eff = parseSupportEffect(tool);
    bonus += eff.equipDmgBonus;
  }
  return bonus;
}

export function findHolomen(
  board: PlayerBoard,
  instanceId: string
): { slot: 'center' | 'collab' | 'back'; index: number; unit: StageHolomen } | null {
  if (board.center?.instanceId === instanceId) {
    return { slot: 'center', index: 0, unit: board.center };
  }
  if (board.collab?.instanceId === instanceId) {
    return { slot: 'collab', index: 0, unit: board.collab };
  }
  const idx = board.back.findIndex((u) => u.instanceId === instanceId);
  if (idx >= 0) return { slot: 'back', index: idx, unit: board.back[idx] };
  return null;
}

export function allStageUnits(board: PlayerBoard): StageHolomen[] {
  const list: StageHolomen[] = [];
  if (board.center) list.push(board.center);
  if (board.collab) list.push(board.collab);
  list.push(...board.back);
  return list;
}

export function canAddToBack(board: PlayerBoard): boolean {
  return board.back.length < 5 && allStageUnits(board).length < MAX_STAGE_MEMBERS;
}

export function getEligiblePromoteUnits(board: PlayerBoard): StageHolomen[] {
  const activeBack = board.back.filter((u) => !u.rested);
  return activeBack.length > 0 ? activeBack : board.back;
}

function cloneState(s: DuelState): DuelState {
  const cloneUnit = (u: StageHolomen): StageHolomen => ({
    ...u,
    stack: [...u.stack],
    attachedYells: [...u.attachedYells],
    attachedTools: [...u.attachedTools],
    usedArtNamesThisTurn: [...u.usedArtNamesThisTurn],
  });
  const cloneBoard = (b: PlayerBoard): PlayerBoard => ({
    ...b,
    hand: [...b.hand],
    deck: [...b.deck],
    yellDeck: [...b.yellDeck],
    life: [...b.life],
    holoPower: [...b.holoPower],
    archive: [...b.archive],
    usedOncePerTurnNames: [...b.usedOncePerTurnNames],
    usedSupportNamesThisTurn: [...b.usedSupportNamesThisTurn],
    usedOshiSkillNamesThisTurn: [...b.usedOshiSkillNamesThisTurn],
    extraBloomUnitIds: [...b.extraBloomUnitIds],
    center: b.center ? cloneUnit(b.center) : null,
    collab: b.collab ? cloneUnit(b.collab) : null,
    back: b.back.map(cloneUnit),
  });
  return {
    ...s,
    pendingLifeQueue: [...s.pendingLifeQueue],
    pendingDeckPick: s.pendingDeckPick
      ? { ...s.pendingDeckPick, candidates: [...s.pendingDeckPick.candidates] }
      : null,
    pendingOppBackTarget: s.pendingOppBackTarget ? { ...s.pendingOppBackTarget } : null,
    pendingOwnUnitTarget: s.pendingOwnUnitTarget ? { ...s.pendingOwnUnitTarget } : null,
    players: {
      player: cloneBoard(s.players.player),
      ai: cloneBoard(s.players.ai),
    },
    logs: [...s.logs],
  };
}

function pushLog(
  s: DuelState,
  side: BattleLogEntry['side'],
  text: string,
  highlight?: BattleLogEntry['highlight']
): void {
  s.logs.push({ id: s.nextLogId++, turn: s.turn, side, text, highlight });
  if (s.logs.length > 250) s.logs = s.logs.slice(-250);
}

function makeUnit(s: DuelState, card: CardRecord, placedThisTurn = true): StageHolomen {
  return {
    instanceId: `u_${s.nextInstId++}`,
    card,
    stack: [],
    attachedYells: [],
    attachedTools: [],
    damage: 0,
    rested: false,
    attackedThisTurn: false,
    placedThisTurn,
    bloomedThisTurn: false,
    bloomedFromDebutTo1stThisTurn: false,
    usedArtNamesThisTurn: [],
    giftUsedThisTurn: false,
    unrestedByOshiSkillThisTurn: false,
  };
}

function drawOpeningHandEnsuringDebut(deckInput: CardRecord[]): {
  hand: CardRecord[];
  deck: CardRecord[];
} {
  let tries = 0;
  while (tries < 6) {
    const shuffled = shuffle(deckInput);
    const hand = shuffled.slice(0, 7);
    const deck = shuffled.slice(7);
    const hasDebut = hand.some((c) => c.bloom_stage === 'Debut');
    if (hasDebut || !deckInput.some((c) => c.bloom_stage === 'Debut')) {
      return { hand, deck };
    }
    tries += 1;
  }
  const fallback = shuffle(deckInput);
  return { hand: fallback.slice(0, 7), deck: fallback.slice(7) };
}

function setupBoard(input: DeckBuildInput): PlayerBoard {
  const { hand, deck } = drawOpeningHandEnsuringDebut(input.mainDeck);
  const yellShuffled = shuffle(input.yellDeck);
  const lifeCount = Math.max(1, input.oshi?.life || 5);
  const life = yellShuffled.slice(0, lifeCount);
  const yellDeck = yellShuffled.slice(lifeCount);

  return {
    label: input.label,
    oshi: input.oshi,
    hand,
    deck,
    yellDeck,
    life,
    holoPower: [],
    archive: [],
    center: null,
    collab: null,
    back: [],
    turnsTaken: 0,
    limitedUsedThisTurn: false,
    limitedUsedCountThisTurn: 0,
    limitedLimitThisTurn: 1,
    usedOncePerTurnNames: [],
    usedSupportNamesThisTurn: [],
    usedOshiSkillNamesThisTurn: [],
    collabUsedThisTurn: false,
    batonUsedThisTurn: false,
    oshiSkillUsedThisTurn: false,
    oshiSpUsedThisGame: false,
    stageSkillUsedThisTurn: false,
    artsUsedThisTurn: 0,
    mulliganUsed: false,
    turnDamageBonus: 0,
    extraBloomUnitIds: [],
    extraTurnGranted: false,
    melaColorlessMinus1ThisTurn: false,
    freeArtCostThisTurn: false,
    nerissaColorlessMinus1: false,
    centerExtraSameArtThisTurn: false,
    endTurnArchiveYells: 0,
    nextOppTurnDamageReduction: 0,
    suiseiSplashPending: false,
    kiaraPhoenixArmed: false,
    ririkaColorlessMinus1ThisTurn: false,
    centerFirstArtShield: 0,
    allyDownGiftUsedThisTurn: false,
    downedLastOppTurn: false,
    downedCountLastOppTurn: 0,
    downsScored: 0,
  };
}

function isMemberNamed(card: CardRecord | null | undefined, targetJp: string): boolean {
  if (!card) return false;
  return getBaseMemberName(card) === targetJp.replace(/\s+/g, '');
}

function getOshiId(board: PlayerBoard): string {
  return board.oshi?.card_id || '';
}

function getYellCostOptionsForUnit(
  state: DuelState,
  side: Side,
  unit: StageHolomen
): YellCostOptions {
  const b = state.players[side];
  const opp = state.players[otherSide(side)];
  const oid = getOshiId(b);
  const opts: YellCostOptions = {};

  // hBP09-001 大空スバル: all 大空スバル arts cost White -1
  if (oid === 'hBP09-001' && isMemberNamed(unit.card, '大空スバル')) {
    opts.reduceColor = { color: '白', amount: 1 };
  }
  // hBP08-003 FUWAMOCO: red yells on フワワ/モココ count as blue yells
  if (
    oid === 'hBP08-003' &&
    (isMemberNamed(unit.card, 'フワワ・アビスガード') ||
      isMemberNamed(unit.card, 'モココ・アビスガード'))
  ) {
    opts.redAsBlue = true;
  }
  // hBP08-006 一伊那尓栖: if all opponent stage holomen differ from opponent Oshi color, arts cost 0!
  if (oid === 'hBP08-006' && isMemberNamed(unit.card, '一伊那尓栖') && opp.oshi) {
    const oppOshiCol = resolveCardColor(opp.oshi);
    const oppUnits = allStageUnits(opp);
    if (
      oppOshiCol &&
      oppUnits.length > 0 &&
      oppUnits.every((u) => resolveCardColor(u.card) !== oppOshiCol)
    ) {
      opts.freeCost = true;
    }
  }
  // hSD21-001 熱千めら active skill: Colorless -1 for 熱千めら this turn
  if (b.melaColorlessMinus1ThisTurn && isMemberNamed(unit.card, '熱千めら')) {
    opts.reduceColorless = (opts.reduceColorless || 0) + 1;
  }
  // hBP05-006 ネリッサ SP: permanent Colorless -1 for ネリッサ
  if (b.nerissaColorlessMinus1 && isMemberNamed(unit.card, 'ネリッサ・レイヴンクロフト')) {
    opts.reduceColorless = (opts.reduceColorless || 0) + 1;
  }
  // hBP04-005 ラプラス SP: free art cost for #秘密結社holoX this turn
  if (b.freeArtCostThisTurn && unit.card.tags.some((t) => t.includes('秘密結社holoX'))) {
    opts.freeCost = true;
  }
  // hBP04-091 限界飯: Colorless -1 for 一条莉々華 this turn
  if (b.ririkaColorlessMinus1ThisTurn && isMemberNamed(unit.card, '一条莉々華')) {
    opts.reduceColorless = (opts.reduceColorless || 0) + 1;
  }
  return opts;
}

export function canUnitUseArt(
  state: DuelState,
  side: Side,
  unit: StageHolomen,
  art: ParsedArt
): {
  ok: boolean;
  reason?: string;
  isExtraTowaArt?: boolean;
  isExtraCalliArt?: boolean;
  isExtraRepeatArt?: boolean;
} {
  const b = state.players[side];
  const oid = getOshiId(b);

  if (unit.attackedThisTurn) {
    // hBP10-013 獅白ぼたん 1st art: after using it, can use a different art name once
    if (
      unit.usedArtNamesThisTurn.length === 1 &&
      !unit.usedArtNamesThisTurn.includes(art.nameJp)
    ) {
      const prevArt = parseArts(unit.card).find((a) => a.nameJp === unit.usedArtNamesThisTurn[0]);
      if (prevArt && /異なるアーツ名のアーツをもう1回使える/.test(prevArt.effectJp || '')) {
        const opts = getYellCostOptionsForUnit(state, side, unit);
        if (!canPayYellCost(unit.attachedYells, art.cost, opts)) {
          return { ok: false, reason: '應援不足' };
        }
        return { ok: true, isExtraRepeatArt: true };
      }
    }
    // hBP02-007 森美聲 SP: center 森カリオペ can reuse same Art once this turn
    const canCalliRepeat =
      b.centerExtraSameArtThisTurn &&
      b.center?.instanceId === unit.instanceId &&
      isMemberNamed(unit.card, '森カリオペ') &&
      unit.usedArtNamesThisTurn.length === 1 &&
      unit.usedArtNamesThisTurn[0] === art.nameJp;
    if (canCalliRepeat) {
      const opts = getYellCostOptionsForUnit(state, side, unit);
      if (!canPayYellCost(unit.attachedYells, art.cost, opts)) {
        return { ok: false, reason: '應援不足' };
      }
      return { ok: true, isExtraCalliArt: true };
    }
    // hBP09-005 常闇トワ: [once per turn] Center トワ can use another art with a different name
    const canTowaRepeat =
      oid === 'hBP09-005' &&
      b.center?.instanceId === unit.instanceId &&
      isMemberNamed(unit.card, '常闇トワ') &&
      !b.stageSkillUsedThisTurn &&
      !unit.usedArtNamesThisTurn.includes(art.nameJp);
    if (!canTowaRepeat) {
      return { ok: false, reason: '本回合已攻擊' };
    }
    const opts = getYellCostOptionsForUnit(state, side, unit);
    if (!canPayYellCost(unit.attachedYells, art.cost, opts)) {
      return { ok: false, reason: '應援不足' };
    }
    return { ok: true, isExtraTowaArt: true };
  }

  const opts = getYellCostOptionsForUnit(state, side, unit);
  if (!canPayYellCost(unit.attachedYells, art.cost, opts)) {
    return { ok: false, reason: '應援不足' };
  }
  return { ok: true };
}

export function computeArtConditionalBonus(
  state: DuelState,
  atkSide: Side,
  attacker: StageHolomen,
  art: ParsedArt
): number {
  const txt = (art.effectJp || '').trim();
  if (!txt || !/アーツ\s*[+＋]\s*\d+/.test(txt)) return 0;

  // Do not grant free bonuses that require paying optional archive costs
  if (/アーカイブできる[:：]/.test(txt) || /アーカイブした.+?1枚につき/.test(txt)) {
    return 0;
  }

  const atkBoard = state.players[atkSide];
  const oppBoard = state.players[otherSide(atkSide)];

  // Position restrictions
  if (/\[センターポジション限定\]/.test(txt) && atkBoard.center?.instanceId !== attacker.instanceId) {
    return 0;
  }
  if (/\[コラボポジション限定\]/.test(txt) && atkBoard.collab?.instanceId !== attacker.instanceId) {
    return 0;
  }

  let bonus = 0;
  const ownTotalYells = allStageUnits(atkBoard).reduce((acc, u) => acc + u.attachedYells.length, 0);
  const oppTotalYells = allStageUnits(oppBoard).reduce((acc, u) => acc + u.attachedYells.length, 0);
  const artOrder = atkBoard.artsUsedThisTurn + 1;

  // 1. Archive Gift Holomen >= N (hSD21-007 熱千めら 「ご利益」担当 100+ -> +50!)
  const archGiftM = txt.match(/自分のアーカイブにギフトを持つホロメンが(\d+)枚以上あるなら、?このアーツ[+＋](\d+)/);
  if (archGiftM) {
    const need = parseInt(archGiftM[1], 10);
    const val = parseInt(archGiftM[2], 10);
    const giftCount = atkBoard.archive.filter(
      (c) => isHolomenCard(c) && /\[ギフト\]|ギフト/.test(c.effect_jp || '')
    ).length;
    if (giftCount >= need) bonus += val;
  }

  // 2. Archive has any Holomen (hBP02-054 森美聲)
  const archAnyM = txt.match(/自分のアーカイブにホロメンがある時、?このアーツ[+＋](\d+)/);
  if (archAnyM && atkBoard.archive.some((c) => isHolomenCard(c))) {
    bonus += parseInt(archAnyM[1], 10);
  }

  // 3. Hand count scaling / thresholds (hBP07-045 哈珂斯, hBP08-065 鷹嶺琉依)
  const handScaleM = txt.match(/自分の手札1枚につき、?このアーツ[+＋](\d+)/);
  if (handScaleM) bonus += atkBoard.hand.length * parseInt(handScaleM[1], 10);
  const handLteM = txt.match(/自分の手札が(\d+)枚以下なら、?このアーツ[+＋](\d+)/);
  if (handLteM && atkBoard.hand.length <= parseInt(handLteM[1], 10)) {
    bonus += parseInt(handLteM[2], 10);
  }
  const handGteM = txt.match(/自分の手札が(\d+)枚以上なら、?このアーツ[+＋](\d+)/);
  if (handGteM && atkBoard.hand.length >= parseInt(handGteM[1], 10)) {
    bonus += parseInt(handGteM[2], 10);
  }

  // 4. Holo Power >= N (hBP09-022 角卷綿芽)
  const hpwrM = txt.match(/自分のホロパワーが(\d+)枚以上あるなら、?このアーツ[+＋](\d+)/);
  if (hpwrM && atkBoard.holoPower.length >= parseInt(hpwrM[1], 10)) {
    bonus += parseInt(hpwrM[2], 10);
  }

  // 5. Own stage yells >= N / less than opp / attached yells on self >= N
  const ownYellGteM = txt.match(/自分のステージにエールが(\d+)枚以上あるなら、?このアーツ[+＋](\d+)/);
  if (ownYellGteM && ownTotalYells >= parseInt(ownYellGteM[1], 10)) {
    bonus += parseInt(ownYellGteM[2], 10);
  }
  const ownYellLessM = txt.match(/自分のステージのエールの枚数が相手より少ないなら、?このアーツ[+＋](\d+)/);
  if (ownYellLessM && ownTotalYells < oppTotalYells) {
    bonus += parseInt(ownYellLessM[1], 10);
  }
  const selfYellM = txt.match(/このホロメンにエールが(\d+)枚以上付いているなら、?このアーツ[+＋](\d+)/);
  if (selfYellM && attacker.attachedYells.length >= parseInt(selfYellM[1], 10)) {
    bonus += parseInt(selfYellM[2], 10);
  }

  // 6. Opponent stage yells >= N (tiered かわりに supported, e.g. hBP10-078 / hBP10-075 鈴鳴綴)
  const oppYellTierM = txt.match(/相手のステージのエールが(\d+)枚以上あるなら、かわりに、このアーツ[+＋](\d+)/);
  const oppYellBaseM = txt.match(/相手のステージにエールが(\d+)枚以上あるなら、?このアーツ[+＋](\d+)/);
  if (oppYellTierM && oppTotalYells >= parseInt(oppYellTierM[1], 10)) {
    bonus += parseInt(oppYellTierM[2], 10);
  } else if (oppYellBaseM && oppTotalYells >= parseInt(oppYellBaseM[1], 10)) {
    bonus += parseInt(oppYellBaseM[2], 10);
  }

  // 7. Nth art used this turn (hBP10-013 / hBP10-009 獅白牡丹)
  const nthTierM = txt.match(/(\d+)回目のアーツなら、かわりに、このアーツ[+＋](\d+)/);
  const nthBaseM = txt.match(/(\d+)回目のアーツなら、?このアーツ[+＋](\d+)/);
  if (nthTierM && artOrder === parseInt(nthTierM[1], 10)) {
    bonus += parseInt(nthTierM[2], 10);
  } else if (nthBaseM && artOrder === parseInt(nthBaseM[1], 10)) {
    bonus += parseInt(nthBaseM[2], 10);
  }

  // 8. Remaining HP >= N (with optional Oshi check, e.g. hBP09-031 白銀諾艾爾 +200)
  const remHpM = txt.match(/このホロメンの残りHPが(\d+)以上なら、?このアーツ[+＋](\d+)/);
  if (remHpM) {
    const oshiReq = txt.match(/自分の推しホロメンが〈([^〉]+)〉/);
    const oshiOk = !oshiReq || Boolean(atkBoard.oshi && isMemberNamed(atkBoard.oshi, oshiReq[1]));
    const remHp = getEffectiveMaxHp(attacker) - attacker.damage;
    if (oshiOk && remHp >= parseInt(remHpM[1], 10)) {
      bonus += parseInt(remHpM[2], 10);
    }
  }

  // 9. Oshi name (+ optional collab, e.g. hBP06-027 風真伊呂波, hBP07-056 奧羅·克洛尼)
  const oshiCollabM = txt.match(
    /自分の推しホロメンが〈([^〉]+)〉で、自分のコラボホロメンがいるなら、?このアーツ[+＋](\d+)/
  );
  const oshiOnlyM = txt.match(/自分の推しホロメンが〈([^〉]+)〉なら、?このアーツ[+＋](\d+)/);
  if (oshiCollabM) {
    if (atkBoard.oshi && isMemberNamed(atkBoard.oshi, oshiCollabM[1]) && atkBoard.collab) {
      bonus += parseInt(oshiCollabM[2], 10);
    }
  } else if (oshiOnlyM) {
    if (atkBoard.oshi && isMemberNamed(atkBoard.oshi, oshiOnlyM[1])) {
      bonus += parseInt(oshiOnlyM[2], 10);
    }
  }

  // 10. Downed last opponent turn count / bool (hBP09-014 / hBP09-012 大空昴)
  const downScaleM = txt.match(/前の相手のターンに、?ダウンしていた自分のホロメン1人につき、?このアーツ[+＋](\d+)/);
  const downBoolM = txt.match(/前の相手のターンに自分のホロメンがダウンしていたなら、?このアーツ[+＋](\d+)/);
  if (downScaleM) {
    bonus += atkBoard.downedCountLastOppTurn * parseInt(downScaleM[1], 10);
  } else if (downBoolM && atkBoard.downedLastOppTurn) {
    bonus += parseInt(downBoolM[1], 10);
  }

  // 11. Stacked Holomen count (hBP02-033 寶鐘瑪琳)
  const stackM = txt.match(/このホロメンに重なっているホロメン1枚につき、?このアーツ[+＋](\d+)/);
  if (stackM) bonus += attacker.stack.length * parseInt(stackM[1], 10);

  // 12. Stage member name scaling / presence (hBP09-050 / hBP09-047 哈珂斯)
  const memScaleM = txt.match(/自分のステージの〈([^〉]+)〉1人につき、?このアーツ[+＋](\d+)/);
  if (memScaleM) {
    const cnt = allStageUnits(atkBoard).filter((u) => isMemberNamed(u.card, memScaleM[1])).length;
    bonus += cnt * parseInt(memScaleM[2], 10);
  }
  const memHasM = txt.match(/自分のステージに〈([^〉]+)〉がいるなら、?このアーツ[+＋](\d+)/);
  if (memHasM && allStageUnits(atkBoard).some((u) => isMemberNamed(u.card, memHasM[1]))) {
    bonus += parseInt(memHasM[2], 10);
  }

  // 13. Used specific Support / Oshi skill / unrested this turn
  const usedSupM = txt.match(/このターンに自分が〈([^〉]+)〉を使っていたなら、?このアーツ[+＋](\d+)/);
  if (usedSupM && atkBoard.usedSupportNamesThisTurn.some((n) => n.includes(usedSupM[1]))) {
    bonus += parseInt(usedSupM[2], 10);
  }
  const usedOshiM = txt.match(/このターンに自分の推しスキル「([^」]+)」を使っていたなら、?このアーツ[+＋](\d+)/);
  if (usedOshiM && atkBoard.usedOshiSkillNamesThisTurn.some((n) => n.includes(usedOshiM[1]))) {
    bonus += parseInt(usedOshiM[2], 10);
  }
  const unrestOshiM = txt.match(/このターンにこのホロメンが自分の推しスキル「[^」]+」でアクティブになっていたなら、?このアーツ[+＋](\d+)/);
  if (unrestOshiM && attacker.unrestedByOshiSkillThisTurn) {
    bonus += parseInt(unrestOshiM[1], 10);
  }

  // 14. Attached support/tool with #Tag (hEB01-018 #こよラボ, hBP09-044 #カエラ'sアームズ)
  const attachTagM = txt.match(/このホロメンに#([^\sを持つ]+)を持つ(?:サポートカード|ツール|マスコット|ファン)が付いているなら、?このアーツ[+＋](\d+)/);
  if (attachTagM && attacker.attachedTools.some((t) => t.tags.some((tg) => tg.includes(attachTagM[1])))) {
    bonus += parseInt(attachTagM[2], 10);
  }

  // 15. Bloomed this turn (hBP10-066 鷹嶺琉依)
  const bloomM = txt.match(/このターンにこのホロメンがBloomしていたなら、?このアーツ[+＋](\d+)/);
  if (bloomM && attacker.bloomedThisTurn) {
    bonus += parseInt(bloomM[1], 10);
  }

  // 16. Plain position-only bonus (hBP07-009 角卷綿芽)
  const posOnlyM = txt.match(/^\[(?:センター|コラボ)ポジション限定\]\s*このアーツ[+＋](\d+)/);
  if (posOnlyM) {
    bonus += parseInt(posOnlyM[1], 10);
  }

  return bonus;
}

export function computeUnitArtDamage(
  state: DuelState,
  atkSide: Side,
  attacker: StageHolomen,
  art: ParsedArt,
  target: StageHolomen | null
): {
  total: number;
  tokkouApplied: boolean;
  stageSkillBonus: number;
  artCondBonus: number;
  giftReduction: number;
} {
  const atkBoard = state.players[atkSide];
  const oid = getOshiId(atkBoard);
  let stageSkillBonus = 0;

  // hBP07-006 AZKi: +20 per Holo Power for center AZKi
  if (
    oid === 'hBP07-006' &&
    atkBoard.center?.instanceId === attacker.instanceId &&
    isMemberNamed(attacker.card, 'AZKi')
  ) {
    stageSkillBonus += atkBoard.holoPower.length * 20;
  }

  // hBP09-007 雪花ラミィ: +20 for all 雪花ラミィ (+50 if archive has >=5 #ラミィのお酒 supports)
  if (oid === 'hBP09-007' && isMemberNamed(attacker.card, '雪花ラミィ')) {
    const sakeCount = atkBoard.archive.filter(
      (c) =>
        c.card_type === 'サポート' &&
        (c.tags.some((t) => t.includes('ラミィのお酒')) || c.text_jp.includes('ラミィのお酒'))
    ).length;
    stageSkillBonus += sakeCount >= 5 ? 50 : 20;
  }

  // hBP10-001 獅白ぼたん: 4th art this turn gets +30
  if (
    oid === 'hBP10-001' &&
    isMemberNamed(attacker.card, '獅白ぼたん') &&
    atkBoard.artsUsedThisTurn === 3
  ) {
    stageSkillBonus += 30;
  }

  const artCondBonus = computeArtConditionalBonus(state, atkSide, attacker, art);

  const base = calculateArtDamage(
    art,
    resolveCardColor(attacker.card),
    target ? resolveCardColor(target.card) : '',
    atkBoard.turnDamageBonus + stageSkillBonus + artCondBonus,
    getEquipDamageBonus(attacker)
  );
  const giftReduction = target ? parseGiftEffect(target.card).artDamageReduction : 0;
  const total = Math.max(0, base.total - giftReduction);
  return { total, tokkouApplied: base.tokkouApplied, stageSkillBonus, artCondBonus, giftReduction };
}

function applyOpeningOshiPassives(s: DuelState, side: Side): void {
  const b = s.players[side];
  const skills = parseOshiSkills(b.oshi);
  for (const sk of skills) {
    if (sk.isOpeningHoloPower > 0) {
      const n = Math.min(sk.isOpeningHoloPower, b.deck.length);
      for (let i = 0; i < n; i++) b.holoPower.push(b.deck.shift()!);
      pushLog(
        s,
        side,
        `開場主推常駐技【${sk.nameZh || sk.nameJp}】：將牌庫頂 ${n} 張置入 Holo Power！`,
        'skill'
      );
    }
  }
}

export function createInitialDuelState(
  playerDeck: DeckBuildInput,
  aiDeck: DeckBuildInput,
  firstPlayer: Side,
  difficulty: AiDifficulty
): DuelState {
  const s: DuelState = {
    turn: 1,
    firstPlayer,
    activeSide: firstPlayer,
    phase: 'setup',
    difficulty,
    winner: null,
    winReason: '',
    pendingCheerCard: null,
    pendingLifeAttachSide: null,
    pendingLifeCard: null,
    pendingLifeQueue: [],
    pendingCenterPromoteSide: null,
    pendingTurnContinueSide: null,
    pendingDeckPick: null,
    pendingOppBackTarget: null,
    pendingOwnUnitTarget: null,
    players: {
      player: setupBoard(playerDeck),
      ai: setupBoard(aiDeck),
    },
    logs: [],
    nextLogId: 1,
    nextInstId: 1,
  };

  // Auto-setup AI starting board (1 Debut on center, up to 4 Debuts on back)
  const aiBoard = s.players.ai;
  const debutIndices: number[] = [];
  aiBoard.hand.forEach((c, i) => {
    if (c.bloom_stage === 'Debut') debutIndices.push(i);
  });
  if (debutIndices.length > 0) {
    debutIndices.sort((a, b) => (aiBoard.hand[b].hp || 0) - (aiBoard.hand[a].hp || 0));
    const centerIdx = debutIndices[0];
    const centerCard = aiBoard.hand.splice(centerIdx, 1)[0];
    aiBoard.center = makeUnit(s, centerCard, false);
    const backPut: CardRecord[] = [];
    for (let i = aiBoard.hand.length - 1; i >= 0 && backPut.length < 4; i--) {
      if (aiBoard.hand[i].bloom_stage === 'Debut') {
        backPut.push(aiBoard.hand.splice(i, 1)[0]);
      }
    }
    backPut.forEach((c) => aiBoard.back.push(makeUnit(s, c, false)));
  }

  pushLog(
    s,
    'system',
    `對戰開始！由${firstPlayer === 'player' ? '你（玩家）' : 'AI 對手'}先攻。請從手牌選擇 1 張 Debut 放上中央舞台！`
  );
  return s;
}

export function performPlayerMulligan(state: DuelState): DuelState {
  if (state.phase !== 'setup' || state.players.player.mulliganUsed) return state;
  const s = cloneState(state);
  const p = s.players.player;
  const returning: CardRecord[] = [...p.hand, ...p.deck];
  if (p.center) returning.push(p.center.card);
  p.back.forEach((u) => returning.push(u.card));
  p.center = null;
  p.back = [];
  const next = drawOpeningHandEnsuringDebut(returning);
  p.hand = next.hand;
  p.deck = next.deck;
  p.mulliganUsed = true;
  pushLog(s, 'player', '玩家執行了一次起手重抽 (Mulligan)。');
  return s;
}

export function placeSetupDebut(
  state: DuelState,
  handIndex: number,
  target: 'center' | 'back'
): DuelState {
  if (state.phase !== 'setup') return state;
  const s = cloneState(state);
  const p = s.players.player;
  const card = p.hand[handIndex];
  if (!card) return state;
  if (target === 'center' && card.bloom_stage !== 'Debut') return state;
  if (target === 'back' && card.bloom_stage !== 'Debut' && card.bloom_stage !== 'Spot') return state;
  if (target === 'back' && !canAddToBack(p)) return state;

  p.hand.splice(handIndex, 1);
  if (target === 'center') {
    if (p.center) p.hand.push(p.center.card);
    p.center = makeUnit(s, card, false);
    pushLog(s, 'player', `開場配置：將「${cardLabel(card)}」放到中央舞台。`);
  } else {
    p.back.push(makeUnit(s, card, false));
    pushLog(s, 'player', `開場配置：將「${cardLabel(card)}」放到後台。`);
  }
  return s;
}

function resolveDrawAndCheerStep(s: DuelState, side: Side): void {
  const b = s.players[side];
  // Draw Step (both Turn 1 first player and all subsequent turns draw 1)
  if (b.deck.length === 0) {
    s.phase = 'gameover';
    s.winner = otherSide(side);
    s.winReason = `${b.label} 牌庫抽空敗北`;
    pushLog(s, 'system', `🏆 ${s.winReason}！`, 'win');
    return;
  }
  const drawn = b.deck.shift()!;
  b.hand.push(drawn);
  pushLog(
    s,
    'system',
    `── 第 ${s.turn} 回合：${side === 'player' ? '你的回合' : 'AI 回合'}（抽 1 張牌）──`
  );

  // Cheer Step (reveal top of cheer deck and attach to any stage Holomen)
  if (b.yellDeck.length > 0 && allStageUnits(b).length > 0) {
    s.pendingCheerCard = b.yellDeck.shift()!;
    s.phase = 'cheer';
  } else {
    s.pendingCheerCard = null;
    s.phase = 'main';
  }
}

function beginTurn(s: DuelState, side: Side): void {
  const b = s.players[side];
  s.activeSide = side;
  b.turnsTaken += 1;
  b.limitedUsedThisTurn = false;
  b.limitedUsedCountThisTurn = 0;
  b.limitedLimitThisTurn = 1;
  b.usedOncePerTurnNames = [];
  b.usedSupportNamesThisTurn = [];
  b.usedOshiSkillNamesThisTurn = [];
  b.collabUsedThisTurn = false;
  b.batonUsedThisTurn = false;
  b.oshiSkillUsedThisTurn = false;
  b.stageSkillUsedThisTurn = false;
  b.artsUsedThisTurn = 0;
  b.turnDamageBonus = 0;
  b.extraBloomUnitIds = [];
  b.melaColorlessMinus1ThisTurn = false;
  b.freeArtCostThisTurn = false;
  b.centerExtraSameArtThisTurn = false;
  b.endTurnArchiveYells = 0;
  b.nextOppTurnDamageReduction = 0;
  b.suiseiSplashPending = false;
  b.ririkaColorlessMinus1ThisTurn = false;
  b.centerFirstArtShield = 0;
  b.allyDownGiftUsedThisTurn = false;
  s.players[otherSide(side)].allyDownGiftUsedThisTurn = false;

  // Reset Step (skipped on each player's very first turn per official rules!)
  if (b.turnsTaken >= 2) {
    const keepCeciliaRested = getOshiId(b) === 'hBP08-002';
    allStageUnits(b).forEach((u) => {
      // hBP08-002 セシリア・イマーグリーン: セシリア stays rested during Reset Step
      if (!(keepCeciliaRested && isMemberNamed(u.card, 'セシリア・イマーグリーン'))) {
        u.rested = false;
      }
      u.attackedThisTurn = false;
      u.placedThisTurn = false;
      u.bloomedThisTurn = false;
      u.bloomedFromDebutTo1stThisTurn = false;
      u.usedArtNamesThisTurn = [];
      u.giftUsedThisTurn = false;
      u.unrestedByOshiSkillThisTurn = false;
    });

    // Official rule: Collab unit returns to Back Position and becomes お休み (rested)
    if (b.collab) {
      const collabBack = b.collab;
      b.collab = null;
      collabBack.rested = true;
      b.back.push(collabBack);
      pushLog(
        s,
        side,
        `重置階段：「${cardLabel(collabBack.card)}」從連動區退回後台並轉為休息（お休み）。`
      );
    }

    // Official rule: If Center is empty, promote from Back (prefer non-rested!)
    if (!b.center) {
      const eligible = getEligiblePromoteUnits(b);
      if (eligible.length === 0) {
        s.phase = 'gameover';
        s.winner = otherSide(side);
        s.winReason = `${b.label} 場上已無成員可遞補中央！`;
        pushLog(s, 'system', `🏆 ${s.winReason} ${s.players[otherSide(side)].label} 獲勝！`, 'win');
        return;
      }
      if (eligible.length === 1) {
        const promotedId = eligible[0].instanceId;
        const idx = b.back.findIndex((u) => u.instanceId === promotedId);
        const promoted = b.back.splice(idx, 1)[0];
        b.center = promoted;
        pushLog(s, side, `重置階段：「${cardLabel(promoted.card)}」遞補上中央舞台。`);
      } else if (side === 'player') {
        s.pendingCenterPromoteSide = 'player';
        s.pendingTurnContinueSide = 'player';
        pushLog(s, 'system', '重置階段：中央舞台空出，請選擇 1 位未休息的後台成員遞補中央！');
        return;
      } else {
        eligible.sort((a, c) => getEffectiveMaxHp(c) - getEffectiveMaxHp(a));
        const promotedId = eligible[0].instanceId;
        const idx = b.back.findIndex((u) => u.instanceId === promotedId);
        const promoted = b.back.splice(idx, 1)[0];
        b.center = promoted;
        pushLog(s, 'ai', `重置階段：AI 派出「${cardLabel(promoted.card)}」遞補中央舞台。`);
      }
    }
  } else {
    // Player's own Turn 1: Reset step is skipped (cards already ready)
    allStageUnits(b).forEach((u) => {
      u.rested = false;
      u.attackedThisTurn = false;
      u.placedThisTurn = false;
      u.bloomedThisTurn = false;
      u.bloomedFromDebutTo1stThisTurn = false;
    });
  }

  resolveDrawAndCheerStep(s, side);
}

export function confirmSetupAndStart(state: DuelState): DuelState {
  if (state.phase !== 'setup') return state;
  if (!state.players.player.center) return state;
  const s = cloneState(state);
  pushLog(s, 'system', '雙方開場準備完成！正式開始對戰。');
  applyOpeningOshiPassives(s, 'player');
  applyOpeningOshiPassives(s, 'ai');
  beginTurn(s, s.firstPlayer);
  return s;
}

export function autoSetupPlayerAndStart(state: DuelState): DuelState {
  if (state.phase !== 'setup') return state;
  const s = cloneState(state);
  const p = s.players.player;

  if (!p.center) {
    const debutIndices: number[] = [];
    p.hand.forEach((c, i) => {
      if (c.bloom_stage === 'Debut') debutIndices.push(i);
    });
    if (debutIndices.length > 0) {
      debutIndices.sort((a, b) => (p.hand[b].hp || 0) - (p.hand[a].hp || 0));
      const cIdx = debutIndices[0];
      const cCard = p.hand.splice(cIdx, 1)[0];
      p.center = makeUnit(s, cCard, false);
      pushLog(s, 'player', `一鍵配置：將「${cardLabel(cCard)}」放到中央舞台。`);
    } else {
      return state;
    }
  }

  for (let i = p.hand.length - 1; i >= 0 && canAddToBack(p) && p.back.length < 4; i--) {
    if (p.hand[i].bloom_stage === 'Debut') {
      const bCard = p.hand.splice(i, 1)[0];
      p.back.push(makeUnit(s, bCard, false));
      pushLog(s, 'player', `一鍵配置：將「${cardLabel(bCard)}」放到後台。`);
    }
  }

  return confirmSetupAndStart(s);
}

export function attachCheer(state: DuelState, targetInstanceId: string): DuelState {
  if (state.phase !== 'cheer' || !state.pendingCheerCard) return state;
  const s = cloneState(state);
  const b = s.players[s.activeSide];
  const found = findHolomen(b, targetInstanceId);
  if (!found) return state;
  const yell = s.pendingCheerCard!;
  found.unit.attachedYells.push(yell);
  s.pendingCheerCard = null;
  pushLog(
    s,
    s.activeSide,
    `應援階段：將「${cardLabel(yell)}」附加給「${cardLabel(found.unit.card)}」。`
  );

  // hBP10-002 アユンダ・リス: [once per turn] if center is アユンダ・リス, start a 2nd Cheer Step!
  if (
    getOshiId(b) === 'hBP10-002' &&
    !b.stageSkillUsedThisTurn &&
    b.center &&
    isMemberNamed(b.center.card, 'アユンダ・リス') &&
    b.yellDeck.length > 0
  ) {
    b.stageSkillUsedThisTurn = true;
    s.pendingCheerCard = b.yellDeck.shift()!;
    s.phase = 'cheer';
    pushLog(
      s,
      s.activeSide,
      `主推常駐技【酷阿雲達】：中央為阿芸達·栗絲，再開始 1 次應援階段！`,
      'skill'
    );
    return s;
  }

  s.phase = 'main';
  return s;
}

export function playDebutOrSpotToBack(state: DuelState, handIndex: number): DuelState {
  if (state.phase !== 'main') return state;
  const s = cloneState(state);
  const b = s.players[s.activeSide];
  if (!canAddToBack(b)) return state;
  const card = b.hand[handIndex];
  if (!card || (card.bloom_stage !== 'Debut' && card.bloom_stage !== 'Spot')) return state;
  b.hand.splice(handIndex, 1);
  b.back.push(makeUnit(s, card, true));
  pushLog(s, s.activeSide, `出場：將「${cardLabel(card)}」放到後台。`);
  return s;
}

function resolveOnDownGiftsAndLife(
  s: DuelState,
  atkSide: Side,
  defSide: Side,
  downedUnit: StageHolomen
): void {
  const atkBoard = s.players[atkSide];
  const defBoard = s.players[defSide];
  const dGift = parseGiftEffect(downedUnit.card);

  // hSD21-006 ご利益パワー: transfer 1-2 yells to another surviving own unit before archiving
  if (dGift.onDownTransferYells > 0 && downedUnit.attachedYells.length > 0) {
    const others = allStageUnits(defBoard).sort(
      (a, c) => a.attachedYells.length - c.attachedYells.length
    );
    if (others.length > 0) {
      const dest = others[0];
      let moved = 0;
      while (moved < dGift.onDownTransferYells && downedUnit.attachedYells.length > 0) {
        dest.attachedYells.push(downedUnit.attachedYells.pop()!);
        moved += 1;
      }
      if (moved > 0) {
        pushLog(
          s,
          defSide,
          `🎁 Gift【ご利益パワー】：將 ${moved} 張應援轉移給「${cardLabel(dest.card)}」！`,
          'skill'
        );
      }
    }
  }

  // hSD21-007 火消しのサラマンダー: draw on down
  if (dGift.onDownDraw > 0 && defBoard.deck.length > 0) {
    const dn = Math.min(dGift.onDownDraw, defBoard.deck.length);
    for (let i = 0; i < dn; i++) defBoard.hand.push(defBoard.deck.shift()!);
    pushLog(s, defSide, `🎁 Gift【火消しのサラマンダー】：陣亡抽 ${dn} 張牌！`, 'skill');
  }

  // hBP10-071 タダでは転ばない: recover matching card from archive on down
  if (dGift.onDownRecoverArchiveName) {
    const targetName = dGift.onDownRecoverArchiveName.replace(/\s+/g, '');
    const recIdx = defBoard.archive.findIndex((c) =>
      getBaseMemberName(c).includes(targetName)
    );
    if (recIdx >= 0) {
      const rec = defBoard.archive.splice(recIdx, 1)[0];
      defBoard.hand.push(rec);
      pushLog(
        s,
        defSide,
        `🎁 Gift【タダでは転ばない】：從棄牌區撿回「${cardLabel(rec)}」！`,
        'skill'
      );
    }
  }

  // hBP09-059 月の歌い手: when ムーナ is downed on opponent's turn, cheer 1 #ID1期生 back unit
  if (
    defSide !== s.activeSide &&
    isMemberNamed(downedUnit.card, 'ムーナ・ホシノヴァ') &&
    !defBoard.allyDownGiftUsedThisTurn &&
    defBoard.yellDeck.length > 0 &&
    allStageUnits(defBoard).some((u) => parseGiftEffect(u.card).onAllyDownCheerId1)
  ) {
    const id1Back = defBoard.back.find((u) => u.card.tags.some((t) => t.includes('ID1期生')));
    if (id1Back) {
      const y = defBoard.yellDeck.shift()!;
      id1Back.attachedYells.push(y);
      defBoard.allyDownGiftUsedThisTurn = true;
      pushLog(
        s,
        defSide,
        `🎁 Gift【月の歌い手】：補 1 張應援「${cardLabel(y)}」給後台「${cardLabel(id1Back.card)}」！`,
        'skill'
      );
    }
  }

  // Archive downed card + stack + remaining yells + tools
  defBoard.archive.push(
    downedUnit.card,
    ...downedUnit.stack,
    ...downedUnit.attachedYells,
    ...downedUnit.attachedTools
  );

  // Official rule: Buzzホロメン loses 2 life on Down!
  const lifeToLose = isBuzzHolomen(downedUnit.card) ? 2 : 1;
  if (lifeToLose === 2) {
    pushLog(s, defSide, `⚡ Buzz 成員被擊倒：需扣除 2 點生命！`, 'down');
  }

  if (defBoard.life.length <= lifeToLose) {
    defBoard.life = [];
    s.phase = 'gameover';
    s.winner = atkSide;
    s.winReason = `${defBoard.label} 生命值歸零！`;
    pushLog(s, 'system', `🏆 ${s.winReason} ${atkBoard.label} 獲勝！`, 'win');
    return;
  }

  const flipped = defBoard.life.splice(0, lifeToLose);
  if (allStageUnits(defBoard).length === 0) {
    s.phase = 'gameover';
    s.winner = atkSide;
    s.winReason = `${defBoard.label} 場上已無成員！`;
    pushLog(s, 'system', `🏆 ${s.winReason} ${atkBoard.label} 獲勝！`, 'win');
    return;
  }

  if (defSide === 'player') {
    if (s.pendingLifeCard) {
      s.pendingLifeQueue.push(...flipped);
    } else {
      s.pendingLifeAttachSide = 'player';
      s.pendingLifeCard = flipped[0];
      if (flipped.length > 1) s.pendingLifeQueue.push(...flipped.slice(1));
    }
  } else {
    for (const lc of flipped) {
      const pick = defBoard.center || defBoard.collab || defBoard.back[0];
      if (pick) {
        pick.attachedYells.push(lc);
        pushLog(
          s,
          'ai',
          `AI 將生命應援「${cardLabel(lc)}」附加給「${cardLabel(pick.card)}」。`
        );
      }
    }
  }
}

function applyBackSpecialDamage(
  s: DuelState,
  atkSide: Side,
  defSide: Side,
  backInstanceId: string,
  amount: number,
  sourceLabel: string
): void {
  const atkBoard = s.players[atkSide];
  const defBoard = s.players[defSide];
  const idx = defBoard.back.findIndex((u) => u.instanceId === backInstanceId);
  if (idx < 0 || amount <= 0) return;
  const target = defBoard.back[idx];
  let actual = amount;
  if (defSide !== s.activeSide && defBoard.nextOppTurnDamageReduction > 0) {
    actual = Math.max(0, actual - defBoard.nextOppTurnDamageReduction);
    pushLog(s, defSide, `🛡️ 主推防禦技生效：傷害減免 -${defBoard.nextOppTurnDamageReduction}！`, 'skill');
  }
  if (actual <= 0) return;
  target.damage += actual;
  pushLog(s, atkSide, `${sourceLabel}對後台「${cardLabel(target.card)}」造成 ${actual} 點傷害！`, 'attack');
  if (target.damage < getEffectiveMaxHp(target)) return;

  atkBoard.downsScored += 1;
  defBoard.downedLastOppTurn = true;
  defBoard.downedCountLastOppTurn += 1;
  pushLog(s, defSide, `後台「${cardLabel(target.card)}」被擊倒 (Down)！`, 'down');
  defBoard.back.splice(idx, 1);

  if (defSide !== s.activeSide && defBoard.kiaraPhoenixArmed && resolveCardColor(target.card) === '赤') {
    defBoard.kiaraPhoenixArmed = false;
    defBoard.hand.push(target.card, ...target.stack);
    defBoard.archive.push(...target.attachedYells, ...target.attachedTools);
    pushLog(s, defSide, `🔥 主推 SP【Rise from the ashes】發動：免扣 1 點生命並將陣亡成員整疊回收至手牌！`, 'skill');
    if (allStageUnits(defBoard).length === 0) {
      s.phase = 'gameover';
      s.winner = atkSide;
      s.winReason = `${defBoard.label} 場上已無成員！`;
      pushLog(s, 'system', `🏆 ${s.winReason} ${atkBoard.label} 獲勝！`, 'win');
    }
    return;
  }

  resolveOnDownGiftsAndLife(s, atkSide, defSide, target);
}

function checkAndApplyDamageDown(
  s: DuelState,
  atkSide: Side,
  defSide: Side,
  slot: 'center' | 'collab',
  amount: number,
  sourceLabel: string,
  isArtDamage = false,
  giftAlreadyReduced = false
): void {
  const atkBoard = s.players[atkSide];
  const defBoard = s.players[defSide];
  const target = defBoard[slot];
  if (!target || amount <= 0) return;

  const tGift = parseGiftEffect(target.card);
  let actual = amount;
  if (isArtDamage && !giftAlreadyReduced && tGift.artDamageReduction > 0) {
    actual = Math.max(0, actual - tGift.artDamageReduction);
    pushLog(s, defSide, `🎁 Gift 減傷 -${tGift.artDamageReduction}！`, 'skill');
  }
  if (isArtDamage && slot === 'center' && defSide !== s.activeSide && defBoard.centerFirstArtShield > 0) {
    const sh = defBoard.centerFirstArtShield;
    defBoard.centerFirstArtShield = 0;
    actual = Math.max(0, actual - sh);
    pushLog(s, defSide, `🛡️【爸爸辭去了工作】生效：首次藝能技傷害 -${sh}！`, 'skill');
  }
  if (defSide !== s.activeSide && defBoard.nextOppTurnDamageReduction > 0) {
    actual = Math.max(0, actual - defBoard.nextOppTurnDamageReduction);
    pushLog(
      s,
      defSide,
      `🛡️ 主推防禦技生效：傷害減免 -${defBoard.nextOppTurnDamageReduction}！`,
      'skill'
    );
  }
  if (actual <= 0) {
    pushLog(s, defSide, `${sourceLabel}傷害被完全擋下！`, 'skill');
    return;
  }

  target.damage += actual;
  pushLog(
    s,
    atkSide,
    `${sourceLabel}對「${cardLabel(target.card)}」造成 ${actual} 點傷害！`,
    'attack'
  );

  // hBP10-069 「アソビ」心: draw on taking Art damage (once/turn)
  if (
    isArtDamage &&
    actual > 0 &&
    tGift.onArtDamagedDraw > 0 &&
    !target.giftUsedThisTurn &&
    defBoard.deck.length > 0
  ) {
    target.giftUsedThisTurn = true;
    const dn = Math.min(tGift.onArtDamagedDraw, defBoard.deck.length);
    for (let i = 0; i < dn; i++) defBoard.hand.push(defBoard.deck.shift()!);
    pushLog(s, defSide, `🎁 Gift 觸發：受到藝能技傷害抽 ${dn} 張牌！`, 'skill');
  }

  const maxHp = getEffectiveMaxHp(target);
  if (target.damage < maxHp) return;

  // Down resolution!
  atkBoard.downsScored += 1;
  defBoard.downedLastOppTurn = true;
  defBoard.downedCountLastOppTurn += 1;
  pushLog(s, defSide, `「${cardLabel(target.card)}」被擊倒 (Down)！`, 'down');

  const phoenixSaved =
    defSide !== s.activeSide &&
    defBoard.kiaraPhoenixArmed &&
    resolveCardColor(target.card) === '赤';
  if (phoenixSaved) {
    defBoard.kiaraPhoenixArmed = false;
    defBoard.hand.push(target.card, ...target.stack);
    defBoard.archive.push(...target.attachedYells, ...target.attachedTools);
    if (slot === 'center') defBoard.center = null;
    else defBoard.collab = null;
    pushLog(
      s,
      defSide,
      `🔥 主推 SP【Rise from the ashes】發動：免扣 1 點生命並將陣亡成員整疊回收至手牌！`,
      'skill'
    );
    if (allStageUnits(defBoard).length === 0) {
      s.phase = 'gameover';
      s.winner = atkSide;
      s.winReason = `${defBoard.label} 場上已無成員！`;
      pushLog(s, 'system', `🏆 ${s.winReason} ${atkBoard.label} 獲勝！`, 'win');
    }
    return;
  }

  if (slot === 'center') defBoard.center = null;
  else defBoard.collab = null;

  resolveOnDownGiftsAndLife(s, atkSide, defSide, target);
}

function executeTriggeredEffect(
  s: DuelState,
  side: Side,
  unit: StageHolomen,
  trigger: 'bloom' | 'collab'
): void {
  const b = s.players[side];
  const oppSide = otherSide(side);
  const eff = parseTriggeredEffect(unit.card, trigger);
  if (eff.kind === 'none') return;
  if (eff.requireGoingSecondT1 && !(s.turn === 1 && side !== s.firstPlayer)) return;
  if (eff.requireOshiName && !(b.oshi && isMemberNamed(b.oshi, eff.requireOshiName))) return;

  const label = trigger === 'bloom' ? '綻放效果' : '連動效果';
  if (eff.kind === 'mirror_damage') {
    const opp = s.players[oppSide];
    const slot = opp.center && opp.center.damage > 0 ? 'center' : opp.collab && opp.collab.damage > 0 ? 'collab' : null;
    if (slot) {
      const dmg = opp[slot]!.damage;
      checkAndApplyDamageDown(s, side, oppSide, slot, dmg, `【${label}】「${cardLabel(unit.card)}」`);
    }
  } else if (eff.kind === 'remove_opp_yell') {
    const opp = s.players[oppSide];
    const holder = allStageUnits(opp).find((u) => u.attachedYells.length > 0);
    if (holder) {
      const removed = holder.attachedYells.pop()!;
      opp.yellDeck.push(removed);
      pushLog(s, side, `【${label}】「${cardLabel(unit.card)}」：將對手 1 張應援送回應援牌組底！`, 'skill');
    }
  } else if (eff.kind === 'draw_then_discard') {
    const dn = Math.min(eff.value, b.deck.length);
    for (let i = 0; i < dn; i++) b.hand.push(b.deck.shift()!);
    const discN = Math.min(eff.secondaryValue || 1, b.hand.length);
    pushLog(s, side, `【${label}】「${cardLabel(unit.card)}」：抽 ${dn} 張，需棄置 ${discN} 張手牌！`, 'skill');
    if (discN > 0) {
      if (side === 'ai') {
        for (let i = 0; i < discN && b.hand.length > 0; i++) b.archive.push(b.hand.pop()!);
      } else {
        s.pendingDeckPick = {
          side,
          title: `【${label}】${cardLabel(unit.card)}：選擇 ${discN} 張手牌棄置`,
          source: 'hand',
          candidates: b.hand.map((card, idx) => ({ idx, card })),
          minPick: discN,
          maxPick: discN,
          destination: 'archive',
        };
      }
    }
  } else if (eff.kind === 'search_tag_support' && eff.tag) {
    const candidates = b.deck
      .map((card, idx) => ({ idx, card }))
      .filter(({ card }) => card.card_type === 'サポート' && card.tags.some((t) => t.includes(eff.tag!)));
    if (candidates.length > 0) {
      const pick: PendingDeckPick = {
        side,
        title: `【${label}】${cardLabel(unit.card)}：從牌庫選 ${eff.value} 張 #${eff.tag} 支援入手`,
        source: 'deck',
        candidates,
        minPick: 0,
        maxPick: eff.value,
        destination: 'hand',
        postAction: 'shuffle_deck',
      };
      if (side === 'ai') autoPickFromDeck(s, side, pick);
      else s.pendingDeckPick = pick;
    }
  } else if (eff.kind === 'equip_from_deck' && eff.equipName) {
    const eqIdx = b.deck.findIndex((c) => (c.name_jp || '').includes(eff.equipName!));
    if (eqIdx >= 0) {
      const eq = b.deck.splice(eqIdx, 1)[0];
      b.deck = shuffle(b.deck);
      unit.attachedTools.push(eq);
      pushLog(s, side, `【${label}】「${cardLabel(unit.card)}」：從牌庫檢索並裝備「${cardLabel(eq)}」！`, 'skill');
    }
  } else if (eff.kind === 'draw') {
    const n = Math.min(eff.value, b.deck.length);
    for (let i = 0; i < n; i++) b.hand.push(b.deck.shift()!);
    pushLog(s, side, `【${label}】「${cardLabel(unit.card)}」：抽了 ${n} 張牌！`, 'skill');
  } else if (eff.kind === 'look_top_pick') {
    const topN = Math.min(eff.topCount || 3, b.deck.length);
    if (topN > 0) {
      const candidates = b.deck.slice(0, topN).map((card, idx) => ({ idx, card }));
      if (side === 'ai') {
        candidates.sort((a, c) =>
          (isHolomenCard(c.card) ? 2 : 1) - (isHolomenCard(a.card) ? 2 : 1)
        );
        const picked = b.deck.splice(candidates[0].idx, 1)[0];
        b.hand.push(picked);
        // Move rest to bottom
        const rem = b.deck.splice(0, topN - 1);
        b.deck.push(...rem);
        pushLog(s, side, `【${label}】「${cardLabel(unit.card)}」：看牌頂 ${topN} 張選了「${cardLabel(picked)}」！`, 'skill');
      } else {
        s.pendingDeckPick = {
          side,
          title: `【${label}】${cardLabel(unit.card)}：從牌頂 ${topN} 張選 1 張入手`,
          source: 'top',
          topCount: topN,
          candidates,
          minPick: 0,
          maxPick: 1,
          destination: 'hand',
          postAction: 'rest_to_bottom',
        };
      }
    }
  } else if (eff.kind === 'cheer_from_yell') {
    let added = 0;
    for (let i = 0; i < eff.value && b.yellDeck.length > 0; i++) {
      unit.attachedYells.push(b.yellDeck.shift()!);
      added += 1;
    }
    if (added > 0) {
      pushLog(
        s,
        side,
        `【${label}】「${cardLabel(unit.card)}」：從應援牌組補上 ${added} 張應援！`,
        'skill'
      );
    }
  } else if (eff.kind === 'cheer_from_archive') {
    let added = 0;
    for (let i = 0; i < eff.value; i++) {
      const yi = b.archive.findIndex((c) => c.card_type === 'エール');
      if (yi >= 0) {
        const y = b.archive.splice(yi, 1)[0];
        unit.attachedYells.push(y);
        added += 1;
      }
    }
    if (added > 0) {
      pushLog(
        s,
        side,
        `【${label}】「${cardLabel(unit.card)}」：從棄牌區回收 ${added} 張應援！`,
        'skill'
      );
    }
  } else if (eff.kind === 'holo_power') {
    const n = Math.min(eff.value, b.deck.length);
    for (let i = 0; i < n; i++) b.holoPower.push(b.deck.shift()!);
    if (n > 0) {
      pushLog(
        s,
        side,
        `【${label}】「${cardLabel(unit.card)}」：額外獲得 ${n} 張 Holo Power！`,
        'skill'
      );
    }
  } else if (eff.kind === 'special_damage') {
    const slot = s.players[oppSide].center ? 'center' : s.players[oppSide].collab ? 'collab' : null;
    if (slot) {
      checkAndApplyDamageDown(s, side, oppSide, slot, eff.value, `【${label}】`);
    }
  } else if (eff.kind === 'heal') {
    const before = unit.damage;
    unit.damage = Math.max(0, unit.damage - eff.value);
    pushLog(
      s,
      side,
      `【${label}】「${cardLabel(unit.card)}」：回復 ${before - unit.damage} 點傷害！`,
      'skill'
    );
  } else if (eff.kind === 'damage_boost') {
    b.turnDamageBonus += eff.value;
    pushLog(
      s,
      side,
      `【${label}】「${cardLabel(unit.card)}」：本回合傷害 +${eff.value}！`,
      'skill'
    );
  }
}

export function canUnitBloomWith(
  state: DuelState,
  side: Side,
  unit: StageHolomen,
  nextCard: CardRecord
): boolean {
  const b = state.players[side];
  // Official rule: NEITHER player may Bloom on their own Turn 1!
  if (b.turnsTaken <= 1) return false;
  if (unit.placedThisTurn) return false;
  const allowExtra = b.extraBloomUnitIds.includes(unit.instanceId);
  if (unit.bloomedThisTurn && !allowExtra) return false;
  return canBloom(unit.card, nextCard);
}

export function bloomUnit(
  state: DuelState,
  handIndex: number,
  targetInstanceId: string
): DuelState {
  if (state.phase !== 'main') return state;
  const s = cloneState(state);
  const b = s.players[s.activeSide];
  const nextCard = b.hand[handIndex];
  const found = findHolomen(b, targetInstanceId);
  if (!nextCard || !found) return state;
  if (!canUnitBloomWith(s, s.activeSide, found.unit, nextCard)) return state;

  const oldStage = found.unit.card.bloom_stage;
  const oldName = cardLabel(found.unit.card);
  b.hand.splice(handIndex, 1);
  found.unit.stack.push(found.unit.card);
  found.unit.card = nextCard;
  found.unit.bloomedThisTurn = true;
  if (oldStage === 'Debut' && nextCard.bloom_stage === '1st') {
    found.unit.bloomedFromDebutTo1stThisTurn = true;
  }
  b.extraBloomUnitIds = b.extraBloomUnitIds.filter((id) => id !== found.unit.instanceId);

  pushLog(
    s,
    s.activeSide,
    `綻放 (Bloom)：「${oldName}」升級為「${cardLabel(nextCard)}」（${nextCard.bloom_stage}）！`,
    'skill'
  );
  executeTriggeredEffect(s, s.activeSide, found.unit, 'bloom');
  return s;
}

export function collabUnit(state: DuelState, backInstanceId: string): DuelState {
  if (state.phase !== 'main') return state;
  const s = cloneState(state);
  const b = s.players[s.activeSide];
  if (b.collab || b.collabUsedThisTurn) return state;
  const idx = b.back.findIndex((u) => u.instanceId === backInstanceId);
  if (idx < 0) return state;
  const unit = b.back[idx];
  // Official rule: resting (お休み) Holomen cannot Collab!
  if (unit.rested) return state;

  b.back.splice(idx, 1);
  b.collab = unit;
  b.collabUsedThisTurn = true;
  if (b.deck.length > 0) {
    const hpCard = b.deck.shift()!;
    b.holoPower.push(hpCard);
  }
  pushLog(
    s,
    s.activeSide,
    `連動 (Collab)：「${cardLabel(unit.card)}」移至連動區，獲得 1 張 Holo Power！`
  );

  const oid = getOshiId(b);
  // hSD21-001 熱千めら: when collabing & center is 熱千めら -> draw 1, archive 1 from hand
  if (oid === 'hSD21-001' && b.center && isMemberNamed(b.center.card, '熱千めら')) {
    if (b.deck.length > 0) {
      b.hand.push(b.deck.shift()!);
      pushLog(s, s.activeSide, `主推常駐技【蠑螈的報恩】：抽 1 張牌，需棄置 1 張手牌！`, 'skill');
      if (b.hand.length > 0) {
        if (s.activeSide === 'ai') {
          const disc = b.hand.pop()!;
          b.archive.push(disc);
          pushLog(s, 'ai', `AI 棄置了手牌「${cardLabel(disc)}」。`);
        } else {
          s.pendingDeckPick = {
            side: 'player',
            title: '主推常駐技【蠑螈的報恩】：選擇 1 張手牌棄置到棄牌區',
            source: 'hand',
            candidates: b.hand.map((card, idx) => ({ idx, card })),
            minPick: 1,
            maxPick: 1,
            destination: 'archive',
          };
        }
      }
    }
  }
  // hSD20-001 百灯キョーコ: when collabing & center is 百灯キョーコ -> send top yell to collab
  if (
    oid === 'hSD20-001' &&
    b.center &&
    isMemberNamed(b.center.card, '百灯キョーコ') &&
    b.yellDeck.length > 0
  ) {
    const y = b.yellDeck.shift()!;
    unit.attachedYells.push(y);
    pushLog(
      s,
      s.activeSide,
      `主推常駐技【擴散的熱情】：將應援「${cardLabel(y)}」補給連動成員！`,
      'skill'
    );
  }

  executeTriggeredEffect(s, s.activeSide, unit, 'collab');
  return s;
}

export function batonPass(state: DuelState, backInstanceId: string): DuelState {
  if (state.phase !== 'main') return state;
  const s = cloneState(state);
  const b = s.players[s.activeSide];
  if (!b.center || b.batonUsedThisTurn || b.center.rested) return state;
  const cost = parseBatonPassCost(b.center.card);
  if (b.center.attachedYells.length < cost) return state;
  const backIdx = b.back.findIndex((u) => u.instanceId === backInstanceId);
  if (backIdx < 0) return state;

  const oldCenter = b.center;
  const paid = oldCenter.attachedYells.splice(0, cost);
  b.archive.push(...paid);
  const newCenter = b.back.splice(backIdx, 1)[0];
  b.center = newCenter;
  b.back.push(oldCenter);
  b.batonUsedThisTurn = true;
  pushLog(
    s,
    s.activeSide,
    `交棒 (Baton Pass)：「${cardLabel(oldCenter.card)}」支付 ${cost} 張應援退回後台，「${cardLabel(newCenter.card)}」上陣中央！`
  );

  // hBP09-002 轟はじめ: [once per turn] when 轟はじめ baton passes, deck top 1 -> Holo Power
  if (
    getOshiId(b) === 'hBP09-002' &&
    !b.stageSkillUsedThisTurn &&
    isMemberNamed(oldCenter.card, '轟はじめ') &&
    b.deck.length > 0
  ) {
    b.stageSkillUsedThisTurn = true;
    b.holoPower.push(b.deck.shift()!);
    pushLog(s, s.activeSide, `主推常駐技【宇宙第一的番長】：獲得 1 張 Holo Power！`, 'skill');
  }
  return s;
}

export function canPlaySupport(
  state: DuelState,
  side: Side,
  card: CardRecord
): { ok: boolean; reason?: string } {
  if (state.phase !== 'main' || state.activeSide !== side) return { ok: false };
  if (card.card_type !== 'サポート') return { ok: false };
  const b = state.players[side];
  const opp = state.players[otherSide(side)];
  const eff = parseSupportEffect(card);

  // Official rule: First player Turn 1 CANNOT use LIMITED cards!
  if (eff.isLimited && isFirstPlayerTurn1(state)) {
    return { ok: false, reason: '先攻第 1 回合不可使用 LIMITED' };
  }
  if (eff.isLimited && b.limitedUsedCountThisTurn >= b.limitedLimitThisTurn) {
    return { ok: false, reason: '本回合已使用 LIMITED' };
  }
  if (eff.oncePerTurnByName && b.usedOncePerTurnNames.includes(card.name_jp)) {
    return { ok: false, reason: '同名卡每回合限 1 次' };
  }
  if (eff.minHandOther > 0 && b.hand.length - 1 < eff.minHandOther) {
    return { ok: false, reason: `除這張外需至少 ${eff.minHandOther} 張手牌` };
  }
  if (eff.requireLifeLte !== null && b.life.length > eff.requireLifeLte) {
    return { ok: false, reason: `需生命值 ≤ ${eff.requireLifeLte}` };
  }
  if (eff.requireLifeLessThanOpp && b.life.length >= opp.life.length) {
    return { ok: false, reason: '需生命值比對手少' };
  }
  if (eff.requireEmptyOppCollab && opp.collab) {
    return { ok: false, reason: '對手已有連動成員' };
  }
  if (eff.requireDownedLastTurn && !b.downedLastOppTurn) {
    return { ok: false, reason: '需前個對手回合有成員被擊倒' };
  }
  if (eff.requireOwnCollab && !b.collab) {
    return { ok: false, reason: '需我方場上有連動成員' };
  }
  if (eff.requireOshiName && !(b.oshi && isMemberNamed(b.oshi, eff.requireOshiName))) {
    return { ok: false, reason: `需主推為〈${eff.requireOshiName}〉` };
  }
  if (eff.kind === 'place_debut_to_back' && !canAddToBack(b)) {
    return { ok: false, reason: '場上已滿 6 人上限' };
  }
  if (eff.kind === 'swap_opp_center' && (!opp.center || opp.back.length === 0)) {
    return { ok: false, reason: '對手後台無可替換成員' };
  }
  if (eff.kind === 'force_opp_collab' && opp.back.length === 0) {
    return { ok: false, reason: '對手後台無可連動成員' };
  }
  return { ok: true };
}

function autoPickFromDeck(s: DuelState, side: Side, pick: PendingDeckPick): void {
  const b = s.players[side];
  const scored = [...pick.candidates].sort((a, c) => {
    const score = (cr: CardRecord) =>
      (cr.bloom_stage === '2nd' ? 6 : cr.bloom_stage === '1st' ? 5 : cr.bloom_stage === 'Debut' ? 4 : 2) +
      (cr.hp || 0) / 100;
    return score(c.card) - score(a.card);
  });
  const count = Math.min(pick.maxPick, scored.length);
  const chosenIdxs = scored.slice(0, count).map((x) => x.idx);
  applyDeckPickIndices(s, pick, chosenIdxs);
}

function matchesOshiFilter(
  card: CardRecord,
  filter: OshiSkillFilter | undefined,
  board: PlayerBoard
): boolean {
  if (!filter) return true;
  if (filter.cardType === 'ホロメン' && !isHolomenCard(card)) return false;
  if (filter.cardType && filter.cardType !== 'ホロメン' && card.card_type !== filter.cardType) return false;
  if (filter.color && resolveCardColor(card) !== filter.color) return false;
  if (filter.bloomStage && card.bloom_stage !== filter.bloomStage) return false;
  if (filter.supportType && !(card.support_type || '').includes(filter.supportType)) return false;
  if (filter.tag && !(card.tags || []).some((t) => t.includes(filter.tag!))) return false;
  if (filter.sameAsCollab) {
    if (!board.collab) return false;
    if (getBaseMemberName(card) !== getBaseMemberName(board.collab.card)) return false;
  }
  if (filter.nameSubstr) {
    const cleanTarget = filter.nameSubstr.replace(/\s+/g, '');
    const matchName =
      getBaseMemberName(card).includes(cleanTarget) ||
      (card.name_jp || '').replace(/\s+/g, '').includes(cleanTarget);
    if (!matchName) return false;
  }
  return true;
}

function applyDeckPickIndices(
  s: DuelState,
  pick: PendingDeckPick,
  chosenIndices: number[]
): void {
  const b = s.players[pick.side];
  const uniqueSortedDesc = Array.from(new Set(chosenIndices)).sort((a, c) => c - a);

  const pickedCards: CardRecord[] = [];
  if (pick.source === 'paid_holo') {
    const pool = pick.paidPool || [];
    const chosen = new Set<number>();
    for (const idx of uniqueSortedDesc) {
      if (idx >= 0 && idx < pool.length && pickedCards.length < pick.maxPick) {
        pickedCards.push(pool[idx]);
        chosen.add(idx);
      }
    }
    pool.forEach((c, i) => {
      if (!chosen.has(i)) b.archive.push(c);
    });
  } else if (pick.source === 'hand') {
    for (const idx of uniqueSortedDesc) {
      if (idx >= 0 && idx < b.hand.length && pickedCards.length < pick.maxPick) {
        pickedCards.push(b.hand.splice(idx, 1)[0]);
      }
    }
  } else if (pick.source === 'archive') {
    for (const idx of uniqueSortedDesc) {
      if (idx >= 0 && idx < b.archive.length) {
        pickedCards.push(b.archive.splice(idx, 1)[0]);
      }
    }
  } else {
    const pickedSet = new Set(chosenIndices);
    if (pick.source === 'top' && pick.topCount) {
      const topSlice = b.deck.splice(0, Math.min(pick.topCount, b.deck.length));
      const rest: CardRecord[] = [];
      topSlice.forEach((c, i) => {
        if (pickedSet.has(i) && pickedCards.length < pick.maxPick) pickedCards.push(c);
        else rest.push(c);
      });
      if (pick.postAction === 'rest_to_bottom') {
        b.deck.push(...rest);
      } else {
        b.deck = shuffle([...b.deck, ...rest]);
      }
    } else {
      for (const idx of uniqueSortedDesc) {
        if (idx >= 0 && idx < b.deck.length && pickedCards.length < pick.maxPick) {
          pickedCards.push(b.deck.splice(idx, 1)[0]);
        }
      }
      b.deck = shuffle(b.deck);
    }
  }

  const placedNames: string[] = [];
  for (const c of pickedCards) {
    if (pick.destination === 'archive') {
      b.archive.push(c);
      placedNames.push(cardLabel(c));
    } else if (pick.destination === 'bloom_from_archive') {
      const targetUnit = allStageUnits(b).find(
        (u) => u.card.tags.some((t) => t.includes('ID2期生')) && canBloom(u.card, c)
      ) || allStageUnits(b).find((u) => canBloom(u.card, c));
      if (targetUnit) {
        targetUnit.stack.push(targetUnit.card);
        targetUnit.card = c;
        targetUnit.bloomedThisTurn = true;
        placedNames.push(cardLabel(c));
        pushLog(s, pick.side, `🧟 主推技能【ゾンビ戦術】：從棄牌區將「${cardLabel(c)}」直接綻放升級！`, 'skill');
      } else {
        b.archive.push(c);
      }
    } else if (pick.destination === 'equip') {
      const eqTarget = b.center || allStageUnits(b)[0];
      if (eqTarget) {
        eqTarget.attachedTools.push(c);
        placedNames.push(cardLabel(c));
      } else {
        b.hand.push(c);
        placedNames.push(cardLabel(c));
      }
    } else if (pick.destination === 'back' && canAddToBack(b)) {
      b.back.push(makeUnit(s, c, true));
      placedNames.push(cardLabel(c));
    } else if (pick.destination === 'hand') {
      b.hand.push(c);
      placedNames.push(cardLabel(c));
    }
  }

  if (pick.postAction === 'if_2_return_1_hand' && pickedCards.length >= 2 && b.hand.length > 0) {
    const ret = b.hand.pop()!;
    b.deck.push(ret);
    pushLog(s, pick.side, `（放置 2 張 Debut，將「${cardLabel(ret)}」放回牌庫底）`);
  }

  if (pick.postAction === 'search_then_damage_bonus' && pick.bonusDamage) {
    b.turnDamageBonus += pick.bonusDamage;
  }

  pushLog(
    s,
    pick.side,
    placedNames.length
      ? `${pick.title.split('：')[0]}：選擇了「${placedNames.join('、')}」${
          pick.destination === 'archive'
            ? '棄置到棄牌區'
            : pick.destination === 'back'
              ? '放到後台'
              : '加入手牌'
        }！`
      : `${pick.title.split('：')[0]}：未選擇卡片。`,
    'skill'
  );
}

export function resolveDeckPick(state: DuelState, selectedIndices: number[]): DuelState {
  if (!state.pendingDeckPick) return state;
  const s = cloneState(state);
  const pick = s.pendingDeckPick!;
  s.pendingDeckPick = null;
  applyDeckPickIndices(s, pick, selectedIndices);
  return s;
}

export function resolveOppBackTarget(state: DuelState, oppBackInstanceId: string): DuelState {
  if (!state.pendingOppBackTarget) return state;
  const s = cloneState(state);
  const pending = s.pendingOppBackTarget!;
  const oppSide = otherSide(pending.side);
  const opp = s.players[oppSide];
  const idx = opp.back.findIndex((u) => u.instanceId === oppBackInstanceId);
  if (idx < 0) return state;

  s.pendingOppBackTarget = null;
  if (pending.kind === 'su_special_damage') {
    applyBackSpecialDamage(
      s,
      pending.side,
      oppSide,
      oppBackInstanceId,
      pending.damageAmount || 0,
      '主推 SP【いけいけどんどん！】'
    );
    return s;
  }
  if (pending.kind === 'swap_center' && opp.center) {
    const oldCenter = opp.center;
    const pulled = opp.back.splice(idx, 1)[0];
    opp.center = pulled;
    opp.back.push(oldCenter);
    pushLog(
      s,
      pending.side,
      `強制換位：將對手後台「${cardLabel(pulled.card)}」拉到中央，「${cardLabel(oldCenter.card)}」退回後台！`,
      'skill'
    );
  } else if (pending.kind === 'force_collab' && !opp.collab) {
    const pulled = opp.back.splice(idx, 1)[0];
    opp.collab = pulled;
    pushLog(
      s,
      pending.side,
      `凸待ち：將對手後台「${cardLabel(pulled.card)}」強制移至連動區！`,
      'skill'
    );
  }

  if (pending.afterDamageBonus) {
    s.players[pending.side].turnDamageBonus += pending.afterDamageBonus;
    pushLog(s, pending.side, `附加效果：本回合藝能技傷害 +${pending.afterDamageBonus}！`, 'skill');
  }
  return s;
}

export function playSupportCard(
  state: DuelState,
  handIndex: number,
  targetInstanceId?: string
): DuelState {
  if (state.phase !== 'main') return state;
  const side = state.activeSide;
  const card = state.players[side].hand[handIndex];
  if (!card) return state;

  const check = canPlaySupport(state, side, card);
  if (!check.ok) return state;

  const s = cloneState(state);
  const b = s.players[side];
  const oppSide = otherSide(side);
  const opp = s.players[oppSide];
  const eff = parseSupportEffect(card);

  if (eff.isEquipment) {
    const fallbackTarget = targetInstanceId || b.center?.instanceId || allStageUnits(b)[0]?.instanceId;
    if (!fallbackTarget) return state;
    const found = findHolomen(b, fallbackTarget);
    if (!found) return state;
    b.hand.splice(handIndex, 1);
    found.unit.attachedTools.push(card);
    if (eff.isLimited) {
      b.limitedUsedCountThisTurn += 1;
      b.limitedUsedThisTurn = b.limitedUsedCountThisTurn >= b.limitedLimitThisTurn;
    }
    if (eff.oncePerTurnByName) b.usedOncePerTurnNames.push(card.name_jp);
  b.usedSupportNamesThisTurn.push(card.name_jp);
    pushLog(
      s,
      side,
      `裝備支援「${cardLabel(card)}」→「${cardLabel(found.unit.card)}」（${eff.summaryZh}）`,
      'skill'
    );
    // hBP09-004 カエラ・コヴァルスキア: [once per turn] attach #カエラ'sアームズ tool to カエラ -> draw 2
    if (
      getOshiId(b) === 'hBP09-004' &&
      !b.stageSkillUsedThisTurn &&
      isMemberNamed(found.unit.card, 'カエラ・コヴァルスキア') &&
      card.tags.some((t) => t.includes('アームズ'))
    ) {
      b.stageSkillUsedThisTurn = true;
      const dn = Math.min(2, b.deck.length);
      for (let i = 0; i < dn; i++) b.hand.push(b.deck.shift()!);
      pushLog(s, side, `主推常駐技【TO THE FORGE NOW】：抽了 ${dn} 張牌！`, 'skill');
    }
    return s;
  }

  b.hand.splice(handIndex, 1);
  b.archive.push(card);
  if (eff.isLimited) {
    b.limitedUsedCountThisTurn += 1;
    b.limitedUsedThisTurn = b.limitedUsedCountThisTurn >= b.limitedLimitThisTurn;
  }
  if (eff.oncePerTurnByName) b.usedOncePerTurnNames.push(card.name_jp);
  b.usedSupportNamesThisTurn.push(card.name_jp);

  // hBP09-003 白銀ノエル: [once per turn] play 〈牛丼〉 -> send top yell to 白銀ノエル; if 2nd on stage, draw 1
  if (
    getOshiId(b) === 'hBP09-003' &&
    !b.stageSkillUsedThisTurn &&
    card.name_jp.includes('牛丼')
  ) {
    b.stageSkillUsedThisTurn = true;
    const noelUnit = allStageUnits(b).find((u) => isMemberNamed(u.card, '白銀ノエル'));
    if (noelUnit && b.yellDeck.length > 0) {
      const y = b.yellDeck.shift()!;
      noelUnit.attachedYells.push(y);
      pushLog(s, side, `主推常駐技【鐵胃大魔神】：補給應援「${cardLabel(y)}」給白銀諾艾爾！`, 'skill');
    }
    if (allStageUnits(b).some((u) => u.card.bloom_stage === '2nd') && b.deck.length > 0) {
      b.hand.push(b.deck.shift()!);
      pushLog(s, side, `主推常駐技【鐵胃大魔神】：場上有 2nd 成員，額外抽 1 張！`, 'skill');
    }
  }

  // --- Dispatch concrete support effect ---
  if (eff.kind === 'draw') {
    const n = Math.min(eff.value, b.deck.length);
    for (let i = 0; i < n; i++) b.hand.push(b.deck.shift()!);
    pushLog(s, side, `發動支援「${cardLabel(card)}」：抽了 ${n} 張牌！`, 'skill');
  } else if (eff.kind === 'mulligan_draw') {
    const ret = [...b.hand];
    b.hand = [];
    b.deck = shuffle([...b.deck, ...ret]);
    const n = Math.min(eff.value, b.deck.length);
    for (let i = 0; i < n; i++) b.hand.push(b.deck.shift()!);
    if (eff.secondaryValue > 0 && b.life.length <= eff.secondaryValue) {
      const oppRet = [...opp.hand];
      opp.hand = [];
      opp.deck = shuffle([...opp.deck, ...oppRet]);
      const on = Math.min(eff.value, opp.deck.length);
      for (let i = 0; i < on; i++) opp.hand.push(opp.deck.shift()!);
      pushLog(
        s,
        side,
        `發動支援「${cardLabel(card)}」：雙方手牌洗回牌庫各自抽 ${n} / ${on} 張！`,
        'skill'
      );
    } else {
      pushLog(
        s,
        side,
        `發動支援「${cardLabel(card)}」：手牌洗回牌庫後抽了 ${n} 張！`,
        'skill'
      );
    }
  } else if (eff.kind === 'place_debut_to_back') {
    const candidates = b.deck
      .map((c, idx) => ({ idx, card: c }))
      .filter(({ card: c }) => {
        if (!isHolomenCard(c) || c.bloom_stage !== 'Debut') return false;
        if (eff.unlimitedOnly && !c.unlimited_copies) return false;
        return true;
      });
    const slotsLeft = Math.min(eff.value, MAX_STAGE_MEMBERS - allStageUnits(b).length, 5 - b.back.length);
    if (candidates.length === 0 || slotsLeft <= 0) {
      b.deck = shuffle(b.deck);
      pushLog(s, side, `發動支援「${cardLabel(card)}」：牌庫無符合條件的 Debut 或場上已滿。`);
      return s;
    }
    const pick: PendingDeckPick = {
      side,
      title: `${cardLabel(card)}：從牌庫選最多 ${slotsLeft} 張 Debut 放到後台`,
      source: 'deck',
      candidates,
      minPick: 0,
      maxPick: slotsLeft,
      destination: 'back',
      postAction: eff.unlimitedOnly ? 'if_2_return_1_hand' : 'shuffle_deck',
    };
    if (side === 'ai') autoPickFromDeck(s, side, pick);
    else s.pendingDeckPick = pick;
  } else if (eff.kind === 'draw_then_top_pick' || eff.kind === 'top_pick') {
    if (eff.kind === 'draw_then_top_pick') {
      const dn = Math.min(eff.value, b.deck.length);
      for (let i = 0; i < dn; i++) b.hand.push(b.deck.shift()!);
      pushLog(s, side, `發動支援「${cardLabel(card)}」：先抽了 ${dn} 張牌！`, 'skill');
    }
    const topN = Math.min(eff.topCount || 5, b.deck.length);
    if (topN > 0) {
      const candidates = b.deck
        .slice(0, topN)
        .map((c, idx) => ({ idx, card: c }))
        .filter(({ card: c }) => {
          if (eff.pickFilter === '1st') return isHolomenCard(c) && c.bloom_stage === '1st';
          if (eff.pickFilter === 'Debut') return isHolomenCard(c) && c.bloom_stage === 'Debut';
          if (eff.pickFilter === 'LIMITED') {
            return c.card_type === 'サポート' && /LIMITED/i.test(c.support_type || '');
          }
          return true;
        });
      if (candidates.length === 0) {
        const rest = b.deck.splice(0, topN);
        b.deck.push(...rest);
        pushLog(s, side, `發動支援「${cardLabel(card)}」：牌頂 ${topN} 張沒有符合條件的卡片，已放回牌庫底。`);
        return s;
      }
      const maxP = eff.kind === 'draw_then_top_pick' ? eff.secondaryValue || 1 : eff.value || 1;
      const pick: PendingDeckPick = {
        side,
        title: `${cardLabel(card)}：牌頂 ${topN} 張選最多 ${maxP} 張 ${eff.pickFilter || ''} 入手`,
        source: 'top',
        topCount: topN,
        candidates,
        minPick: 0,
        maxPick: maxP,
        destination: 'hand',
        postAction: 'rest_to_bottom',
      };
      if (side === 'ai') autoPickFromDeck(s, side, pick);
      else s.pendingDeckPick = pick;
    }
  } else if (eff.kind === 'search_tag_holomen' || eff.kind === 'search_holomen') {
    const candidates = b.deck
      .map((c, idx) => ({ idx, card: c }))
      .filter(({ card: c }) => {
        if (!isHolomenCard(c)) return false;
        if (eff.searchTag && !c.tags.some((t) => t.includes(eff.searchTag!.replace('#', '')))) {
          return false;
        }
        if (eff.searchStage && eff.searchStage !== 'any' && c.bloom_stage !== eff.searchStage) {
          return false;
        }
        return true;
      });
    // Fallback if strict tag matched none
    const finalCandidates =
      candidates.length > 0
        ? candidates
        : b.deck.map((c, idx) => ({ idx, card: c })).filter(({ card: c }) => isHolomenCard(c));

    if (finalCandidates.length === 0) {
      b.deck = shuffle(b.deck);
      pushLog(s, side, `發動支援「${cardLabel(card)}」：牌庫中無符合條件的成員。`);
      return s;
    }
    const pick: PendingDeckPick = {
      side,
      title: `${cardLabel(card)}：從牌庫選最多 ${eff.value} 張成員入手`,
      source: 'deck',
      candidates: finalCandidates,
      minPick: 0,
      maxPick: eff.value,
      destination: 'hand',
      postAction: eff.secondaryValue > 0 ? 'search_then_damage_bonus' : 'shuffle_deck',
      bonusDamage: eff.secondaryValue > 0 && b.life.length < opp.life.length ? eff.secondaryValue : 0,
    };
    if (side === 'ai') autoPickFromDeck(s, side, pick);
    else s.pendingDeckPick = pick;
  } else if (eff.kind === 'swap_opp_center') {
    const pending: PendingOppBackTarget = {
      side,
      kind: 'swap_center',
      title: `${cardLabel(card)}：選擇對手 1 位後台與對手中央互換`,
    };
    if (side === 'ai') {
      const sorted = [...opp.back].sort(
        (a, c) => getEffectiveMaxHp(a) - a.damage - (getEffectiveMaxHp(c) - c.damage)
      );
      if (sorted[0]) {
        s.pendingOppBackTarget = pending;
        return resolveOppBackTarget(s, sorted[0].instanceId);
      }
    } else {
      s.pendingOppBackTarget = pending;
    }
  } else if (eff.kind === 'force_opp_collab') {
    const pending: PendingOppBackTarget = {
      side,
      kind: 'force_collab',
      title: `${cardLabel(card)}：選擇對手 1 位後台強制移至連動區`,
    };
    if (side === 'ai') {
      if (opp.back[0]) {
        s.pendingOppBackTarget = pending;
        return resolveOppBackTarget(s, opp.back[0].instanceId);
      }
    } else {
      s.pendingOppBackTarget = pending;
    }
  } else if (eff.kind === 'dice_mikkorone') {
    const dn = Math.min(2, b.deck.length);
    for (let i = 0; i < dn; i++) b.hand.push(b.deck.shift()!);
    const roll = Math.floor(Math.random() * 6) + 1;
    pushLog(s, side, `發動支援「みっころね24」：抽 ${dn} 張並擲出 🎲 ${roll} 點！`, 'skill');
    if (roll === 3 || roll === 5 || roll === 6) {
      const candidates = b.deck
        .map((c, idx) => ({ idx, card: c }))
        .filter(({ card: c }) => isHolomenCard(c) && c.bloom_stage === 'Debut');
      if (candidates.length > 0) {
        const pick: PendingDeckPick = {
          side,
          title: `みっころね24 (🎲${roll})：選 1 張 Debut 加入手牌`,
          source: 'deck',
          candidates,
          minPick: 0,
          maxPick: 1,
          destination: 'hand',
          postAction: 'shuffle_deck',
        };
        if (side === 'ai') autoPickFromDeck(s, side, pick);
        else s.pendingDeckPick = pick;
      }
    } else if (roll === 2 || roll === 4) {
      if (b.deck.length > 0) {
        b.hand.push(b.deck.shift()!);
        pushLog(s, side, `🎲 ${roll} 點獎勵：額外再抽 1 張牌！`, 'skill');
      }
    } else {
      pushLog(s, side, `🎲 1 點：沒有額外獎勵。`);
    }
  } else if (eff.kind === 'bloom_stage') {
    const dn = Math.min(2, b.deck.length);
    for (let i = 0; i < dn; i++) b.hand.push(b.deck.shift()!);
    if (b.life.length <= 4) {
      allStageUnits(b).forEach((u) => {
        if (u.bloomedFromDebutTo1stThisTurn && !b.extraBloomUnitIds.includes(u.instanceId)) {
          b.extraBloomUnitIds.push(u.instanceId);
        }
      });
      pushLog(
        s,
        side,
        `發動支援「${cardLabel(card)}」：抽 ${dn} 張！生命≤4，本回合從 Debut 綻放為 1st 的成員可再綻放！`,
        'skill'
      );
    } else {
      pushLog(s, side, `發動支援「${cardLabel(card)}」：抽 ${dn} 張！`, 'skill');
    }
  } else if (eff.kind === 'archive_recover') {
    const candidates = b.archive
      .map((c, idx) => ({ idx, card: c }))
      .filter(({ card: c }) => isHolomenCard(c));
    if (candidates.length === 0) {
      pushLog(s, side, `發動支援「${cardLabel(card)}」：棄牌區目前沒有可撿回的成員。`);
    } else {
      const pick: PendingDeckPick = {
        side,
        title: `${cardLabel(card)}：從棄牌區選 1 張成員回到手牌`,
        source: 'archive',
        candidates,
        minPick: 0,
        maxPick: 1,
        destination: 'hand',
      };
      if (side === 'ai') autoPickFromDeck(s, side, pick);
      else s.pendingDeckPick = pick;
    }
  } else if (eff.kind === 'special_damage') {
    const slot = opp.center ? 'center' : opp.collab ? 'collab' : null;
    if (slot) checkAndApplyDamageDown(s, side, oppSide, slot, eff.value, `支援「${cardLabel(card)}」`);
  } else if (eff.kind === 'heal') {
    const target = (targetInstanceId && findHolomen(b, targetInstanceId)?.unit) || b.center;
    if (target) {
      const before = target.damage;
      target.damage = Math.max(0, target.damage - eff.value);
      pushLog(
        s,
        side,
        `發動支援「${cardLabel(card)}」：回復「${cardLabel(target.card)}」${before - target.damage} 點傷害！`,
        'skill'
      );
    }
  } else if (eff.kind === 'holo_power') {
    const n = Math.min(eff.value || 1, b.deck.length);
    for (let i = 0; i < n; i++) b.holoPower.push(b.deck.shift()!);
    pushLog(s, side, `發動支援「${cardLabel(card)}」：將牌庫頂 ${n} 張置入 Holo Power！`, 'skill');
  } else if (eff.kind === 'center_shield') {
    b.centerFirstArtShield = Math.max(b.centerFirstArtShield, eff.value || 300);
    pushLog(s, side, `🛡️ 發動支援「${cardLabel(card)}」：下次對手回合我方中央首次受到的藝能技傷害 -${eff.value || 300}！`, 'skill');
  } else if (eff.kind === 'ririka_cost_minus_1') {
    b.ririkaColorlessMinus1ThisTurn = true;
    pushLog(s, side, `發動支援「${cardLabel(card)}」：本回合一條莉莉華藝能技無色費用 -1！`, 'skill');
  } else if (eff.kind === 'noel_gyudon_recover') {
    const nIdx = b.archive.findIndex((c) => isMemberNamed(c, '白銀ノエル') && isHolomenCard(c));
    const names: string[] = [];
    if (nIdx >= 0) {
      const nc = b.archive.splice(nIdx, 1)[0];
      b.hand.push(nc);
      names.push(cardLabel(nc));
    }
    const gIdx = b.archive.findIndex((c) => (c.name_jp || '').includes('牛丼'));
    if (gIdx >= 0) {
      const gc = b.archive.splice(gIdx, 1)[0];
      b.hand.push(gc);
      names.push(cardLabel(gc));
    }
    pushLog(
      s,
      side,
      names.length
        ? `發動支援「${cardLabel(card)}」：從棄牌區撿回「${names.join('、')}」！`
        : `發動支援「${cardLabel(card)}」：棄牌區沒有可撿回的〈白銀諾艾爾〉或〈牛丼〉。`,
      'skill'
    );
  } else if (eff.kind === 'cheer_and_recover_tag') {
    const tag = eff.searchTag || '';
    const matchingUnits = allStageUnits(b).filter((u) => !tag || u.card.tags.some((t) => t.includes(tag)));
    if (b.yellDeck.length > 0 && matchingUnits.length > 0) {
      const y = b.yellDeck.shift()!;
      matchingUnits[0].attachedYells.push(y);
      pushLog(s, side, `發動支援「${cardLabel(card)}」：補應援「${cardLabel(y)}」給「${cardLabel(matchingUnits[0].card)}」！`, 'skill');
    }
    const candidates = b.archive
      .map((c, idx) => ({ idx, card: c }))
      .filter(({ card: c }) => isHolomenCard(c) && (!tag || c.tags.some((t) => t.includes(tag))));
    if (candidates.length > 0) {
      const pick: PendingDeckPick = {
        side,
        title: `${cardLabel(card)}：從棄牌區撿回 1 張 #${tag} 成員`,
        source: 'archive',
        candidates,
        minPick: 0,
        maxPick: 1,
        destination: 'hand',
      };
      if (side === 'ai') autoPickFromDeck(s, side, pick);
      else s.pendingDeckPick = pick;
    }
  } else if (eff.kind === 'archive_cheer_support') {
    const tag = eff.searchTag || '';
    const matchingUnits = allStageUnits(b).filter((u) => !tag || u.card.tags.some((t) => t.includes(tag)));
    const targets = matchingUnits.length > 0 ? matchingUnits : allStageUnits(b);
    const avail = b.archive.filter((c) => c.card_type === 'エール').length;
    const count = Math.min(eff.value || 1, avail);
    if (count > 0 && targets.length > 0) {
      if (side === 'player' && targets.length > 1) {
        s.pendingOwnUnitTarget = {
          side: 'player',
          kind: 'archive_cheer',
          title: `支援「${cardLabel(card)}」：選擇要從棄牌區充能的角色（剩餘 ${count} 張）`,
          remainingCount: count,
          filterTag: tag || undefined,
          allowFinishEarly: count > 1,
          attachedSoFar: 0,
        };
      } else {
        let sent = 0;
        for (let i = 0; i < count; i++) {
          const yIdx = b.archive.findIndex((c) => c.card_type === 'エール');
          if (yIdx < 0) break;
          targets[0].attachedYells.push(b.archive.splice(yIdx, 1)[0]);
          sent += 1;
        }
        pushLog(s, side, `發動支援「${cardLabel(card)}」：從棄牌區補了 ${sent} 張應援！`, 'skill');
      }
    }
  } else if (eff.kind === 'archive_yell_to_deck') {
    let returned = 0;
    for (let i = 0; i < (eff.value || 3); i++) {
      const yIdx = b.archive.findIndex((c) => c.card_type === 'エール');
      if (yIdx < 0) break;
      b.yellDeck.push(b.archive.splice(yIdx, 1)[0]);
      returned += 1;
    }
    b.yellDeck = shuffle(b.yellDeck);
    pushLog(s, side, `發動支援「${cardLabel(card)}」：將 ${returned} 張棄牌應援洗回應援牌組！`, 'skill');
  } else if (eff.kind === 'move_yells_support') {
    const unitsWithYell = allStageUnits(b).filter((u) => u.attachedYells.length > 0);
    if (unitsWithYell.length >= 4) {
      const yIdx = b.archive.findIndex((c) => c.card_type === 'エール');
      if (yIdx >= 0) {
        const tgt = b.center || unitsWithYell[0];
        tgt.attachedYells.push(b.archive.splice(yIdx, 1)[0]);
        pushLog(s, side, `支援「${cardLabel(card)}」追加效果：已有 4+ 成員帶應援，從棄牌區補 1 應援！`, 'skill');
      }
    }
    if (side === 'player' && allStageUnits(b).length >= 2 && unitsWithYell.length > 0) {
      s.pendingOwnUnitTarget = {
        side: 'player',
        kind: 'move_yell_from',
        title: `支援「${cardLabel(card)}」（步驟 1/2）：選擇要移出 1 張應援的角色`,
        remainingCount: 1,
      };
    } else if (side === 'ai' && b.center) {
      const donor = b.back.find((u) => u.attachedYells.length > 0);
      if (donor) {
        b.center.attachedYells.push(donor.attachedYells.pop()!);
        pushLog(s, side, `AI 發動「${cardLabel(card)}」轉移 1 張應援至中央。`, 'skill');
      }
    }
  } else if (eff.kind === 'free_switch_center') {
    const activeBack = b.back.filter((u) => !u.rested);
    if (b.center && activeBack.length > 0) {
      if (side === 'player' && activeBack.length > 1) {
        s.pendingOwnUnitTarget = {
          side: 'player',
          kind: 'free_switch_center',
          title: `支援「${cardLabel(card)}」：選擇 1 位未休息後台與中央互換`,
          remainingCount: 1,
        };
      } else {
        const swId = activeBack[0].instanceId;
        const idx = b.back.findIndex((u) => u.instanceId === swId);
        const oldCenter = b.center;
        b.center = b.back.splice(idx, 1)[0];
        b.back.push(oldCenter);
        pushLog(s, side, `發動支援「${cardLabel(card)}」：免費用互換中央與「${cardLabel(b.center.card)}」！`, 'skill');
      }
    }
  } else if (eff.kind === 'damage_boost') {
    b.turnDamageBonus += eff.value;
    pushLog(
      s,
      side,
      `發動支援「${cardLabel(card)}」：本回合全場藝能技傷害 +${eff.value}！`,
      'skill'
    );
  } else {
    pushLog(
      s,
      side,
      `打出支援「${cardLabel(card)}」（複雜特殊效果已送入棄牌區，若需手動操作可使用「沙盒輔助」）。`
    );
  }
  return s;
}

export function canActivateOshiSkill(
  state: DuelState,
  side: Side,
  sk: ParsedOshiSkill
): { ok: boolean; reason?: string; missingPower: number } {
  if (sk.isPassive) {
    return { ok: false, reason: '常駐技能會自動觸發，無需手動點按', missingPower: 0 };
  }
  if (state.phase === 'gameover') {
    return { ok: false, reason: '對戰已結束', missingPower: 0 };
  }
  if (state.activeSide !== side) {
    return { ok: false, reason: '需等待你的回合才能發動', missingPower: 0 };
  }
  if (state.phase !== 'main' && state.phase !== 'performance') {
    return { ok: false, reason: '僅限「主要」或「藝能技」階段發動', missingPower: 0 };
  }
  if (
    state.pendingDeckPick ||
    state.pendingOppBackTarget ||
    state.pendingOwnUnitTarget ||
    state.pendingLifeAttachSide ||
    state.pendingCenterPromoteSide
  ) {
    return { ok: false, reason: '請先完成目前的目標選擇', missingPower: 0 };
  }
  const b = state.players[side];
  const opp = state.players[otherSide(side)];
  if (sk.oncePerGame && b.oshiSpUsedThisGame) {
    return { ok: false, reason: '本場對戰已發動過 SP 主推技', missingPower: 0 };
  }
  if (!sk.oncePerGame && b.oshiSkillUsedThisTurn) {
    return { ok: false, reason: '本回合已發動過主推技', missingPower: 0 };
  }
  if (b.holoPower.length < sk.cost) {
    const missing = sk.cost - b.holoPower.length;
    return { ok: false, reason: `Holo Power 不足（還差 ${missing}⚡）`, missingPower: missing };
  }
  if (sk.autoKind === 'swap_opp_center' && (!opp.center || opp.back.length === 0)) {
    return { ok: false, reason: '對手場上沒有可互換的後台成員', missingPower: 0 };
  }
  if (sk.autoKind === 'swap_opp_front' && (!opp.center || !opp.collab)) {
    return { ok: false, reason: '需對手中央與連動區皆有成員', missingPower: 0 };
  }
  if (sk.autoKind === 'set_opp_hp_50' && !opp.center) {
    return { ok: false, reason: '對手中央目前沒有成員', missingPower: 0 };
  }
  if (sk.autoKind === 'cheer' && (b.yellDeck.length === 0 || allStageUnits(b).length === 0)) {
    return { ok: false, reason: '應援牌組已空或場上無成員', missingPower: 0 };
  }
  if (
    sk.autoKind === 'move_yell' &&
    (allStageUnits(b).length < 2 || !allStageUnits(b).some((u) => u.attachedYells.length > 0))
  ) {
    return { ok: false, reason: '需至少 2 位場上成員且有可轉移的應援', missingPower: 0 };
  }
  if (
    sk.autoKind === 'raden_pick_paid' &&
    !(b.collab && b.collab.card.tags.some((t) => t.includes('ReGLOSS')))
  ) {
    return { ok: false, reason: '需場上連動區有 #ReGLOSS 成員', missingPower: 0 };
  }
  if (
    sk.autoKind === 'extra_turn' &&
    !(b.center && b.center.card.bloom_stage === '2nd' && isMemberNamed(b.center.card, 'オーロ・クロニー'))
  ) {
    return { ok: false, reason: '需中央為 2nd 奧羅·克洛尼', missingPower: 0 };
  }
  if (
    sk.autoKind === 'extra_bloom' &&
    !allStageUnits(b).some(
      (u) => u.bloomedThisTurn && (!sk.autoFilter?.tag || u.card.tags.some((t) => t.includes(sk.autoFilter!.tag!)))
    )
  ) {
    return { ok: false, reason: '需本回合已綻放過的 #3期生 成員', missingPower: 0 };
  }
  if (sk.autoKind === 'archive_cheer' && !b.archive.some((c) => c.card_type === 'エール')) {
    return { ok: false, reason: '棄牌區目前沒有應援卡', missingPower: 0 };
  }
  if (
    sk.autoKind === 'archive_recover' &&
    !b.archive.some((c) => matchesOshiFilter(c, sk.autoFilter, b))
  ) {
    return { ok: false, reason: '棄牌區沒有符合條件的卡片', missingPower: 0 };
  }
  if (sk.autoKind === 'unrest') {
    const hasRested = allStageUnits(b).some((u) => {
      if (!u.rested) return false;
      if (sk.autoFilter?.nameSubstr) {
        return getBaseMemberName(u.card).includes(sk.autoFilter.nameSubstr.replace(/\s+/g, ''));
      }
      return true;
    });
    if (!hasRested) return { ok: false, reason: '場上沒有處於休息狀態的目標成員', missingPower: 0 };
  }
  if (sk.autoKind === 'summon_from_deck' && !canAddToBack(b)) {
    return { ok: false, reason: '舞台已滿 6/6 人上限', missingPower: 0 };
  }
  if (sk.signatureKey === 'calli_normal' && b.hand.length < 2) {
    return { ok: false, reason: '手牌需至少 2 張才能棄置', missingPower: 0 };
  }
  if (
    sk.signatureKey === 'kanade_sp' &&
    !(b.center && isMemberNamed(b.center.card, '音乃瀬奏') && b.yellDeck.length > 0)
  ) {
    return { ok: false, reason: '需中央為音乃瀨奏且應援牌組有牌', missingPower: 0 };
  }
  if (
    sk.signatureKey === 'cecilia_spin' &&
    !(
      allStageUnits(b).some((u) => u.rested && isMemberNamed(u.card, 'セシリア・イマーグリーン')) &&
      b.yellDeck.length > 0
    )
  ) {
    return { ok: false, reason: '需場上有休息中的塞西莉亞且應援牌組有牌', missingPower: 0 };
  }
  if (sk.signatureKey === 'ollie_zombie') {
    const canZ = allStageUnits(b).some(
      (u) =>
        u.card.tags.some((t) => t.includes('ID2期生')) &&
        b.archive.some((c) => canBloom(u.card, c))
    );
    if (!canZ) {
      return { ok: false, reason: '棄牌區沒有可讓 #ID2期生 綻放的成員', missingPower: 0 };
    }
  }
  if (sk.signatureKey === 'subaru_police' && (!canAddToBack(b) || allStageUnits(opp).length === 0)) {
    return { ok: false, reason: '舞台已滿或對手無場上成員', missingPower: 0 };
  }
  if (sk.signatureKey === 'su_sp' && (!opp.center || opp.center.damage <= 0 || opp.back.length === 0)) {
    return { ok: false, reason: '需對手中央有受傷且對手有後台成員', missingPower: 0 };
  }
  return { ok: true, missingPower: 0 };
}

export function finishOwnUnitTarget(state: DuelState): DuelState {
  if (!state.pendingOwnUnitTarget?.allowFinishEarly) return state;
  const s = cloneState(state);
  const side = s.pendingOwnUnitTarget!.side;
  const n = s.pendingOwnUnitTarget!.attachedSoFar || 0;
  s.pendingOwnUnitTarget = null;
  pushLog(s, side, `完成充能（共附加 ${n} 張應援）。`, 'skill');
  return s;
}

export function resolveOwnUnitTarget(state: DuelState, instanceId: string): DuelState {
  if (!state.pendingOwnUnitTarget) return state;
  const s = cloneState(state);
  const pending = s.pendingOwnUnitTarget!;
  const b = s.players[pending.side];
  const found = findHolomen(b, instanceId);
  if (!found) return state;
  const unit = found.unit;

  if (pending.kind === 'oshi_cheer') {
    if (b.yellDeck.length === 0) {
      s.pendingOwnUnitTarget = null;
      return s;
    }
    const y = b.yellDeck.shift()!;
    unit.attachedYells.push(y);
    pushLog(
      s,
      pending.side,
      `主推技能充能：將應援「${cardLabel(y)}」附加給「${cardLabel(unit.card)}」！`,
      'skill'
    );
    const nextRem = pending.remainingCount - 1;
    const nextAttached = (pending.attachedSoFar || 0) + 1;
    if (nextRem <= 0 || b.yellDeck.length === 0) {
      s.pendingOwnUnitTarget = null;
    } else {
      const baseTitle = pending.title.split('：')[0];
      s.pendingOwnUnitTarget = {
        ...pending,
        remainingCount: nextRem,
        attachedSoFar: nextAttached,
        title: `${baseTitle}：選擇要充能的角色（剩餘 ${nextRem} 張）`,
      };
    }
    return s;
  }

  if (pending.kind === 'oshi_heal') {
    const amt = pending.amount || 20;
    const before = unit.damage;
    unit.damage = Math.max(0, unit.damage - amt);
    pushLog(
      s,
      pending.side,
      `主推技能回復：「${cardLabel(unit.card)}」回復了 ${before - unit.damage} 點傷害！`,
      'skill'
    );
    s.pendingOwnUnitTarget = null;
    return s;
  }

  if (pending.kind === 'move_yell_from') {
    if (unit.attachedYells.length === 0) return state;
    s.pendingOwnUnitTarget = {
      side: pending.side,
      kind: 'move_yell_to',
      title: `步驟 2/2：選擇要接收「${cardLabel(unit.card)}」應援的目標角色`,
      remainingCount: 1,
      sourceInstanceId: unit.instanceId,
    };
    return s;
  }

  if (pending.kind === 'move_yell_to') {
    if (!pending.sourceInstanceId || unit.instanceId === pending.sourceInstanceId) return state;
    const srcFound = findHolomen(b, pending.sourceInstanceId);
    if (!srcFound || srcFound.unit.attachedYells.length === 0) {
      s.pendingOwnUnitTarget = null;
      return s;
    }
    const y = srcFound.unit.attachedYells.pop()!;
    unit.attachedYells.push(y);
    pushLog(
      s,
      pending.side,
      `主推技能轉移應援：將「${cardLabel(y)}」從「${cardLabel(srcFound.unit.card)}」移給「${cardLabel(unit.card)}」！`,
      'skill'
    );
    s.pendingOwnUnitTarget = null;
    return s;
  }

  if (pending.kind === 'archive_cheer') {
    const yIdx = b.archive.findIndex((c) => c.card_type === 'エール');
    if (yIdx < 0) {
      s.pendingOwnUnitTarget = null;
      return s;
    }
    const y = b.archive.splice(yIdx, 1)[0];
    unit.attachedYells.push(y);
    pushLog(
      s,
      pending.side,
      `棄牌區充能：將「${cardLabel(y)}」附加給「${cardLabel(unit.card)}」！`,
      'skill'
    );
    const nextRem = pending.remainingCount - 1;
    const nextAttached = (pending.attachedSoFar || 0) + 1;
    const moreYells = b.archive.some((c) => c.card_type === 'エール');
    if (nextRem <= 0 || !moreYells) {
      s.pendingOwnUnitTarget = null;
    } else {
      const baseTitle = pending.title.split('：')[0];
      s.pendingOwnUnitTarget = {
        ...pending,
        remainingCount: nextRem,
        attachedSoFar: nextAttached,
        title: `${baseTitle}：選擇要充能的角色（剩餘 ${nextRem} 張）`,
      };
    }
    return s;
  }

  if (pending.kind === 'unrest') {
    unit.rested = false;
    unit.unrestedByOshiSkillThisTurn = true;
    pushLog(s, pending.side, `主推技能：將「${cardLabel(unit.card)}」重置為直立（Active）！`, 'skill');
    s.pendingOwnUnitTarget = null;
    return s;
  }

  if (pending.kind === 'free_switch_center') {
    const idx = b.back.findIndex((u) => u.instanceId === unit.instanceId);
    if (idx < 0 || !b.center || unit.rested) return state;
    const oldCenter = b.center;
    b.center = b.back.splice(idx, 1)[0];
    b.back.push(oldCenter);
    pushLog(s, pending.side, `免費用換位：將「${cardLabel(b.center.card)}」換上中央！`, 'skill');
    s.pendingOwnUnitTarget = null;
    return s;
  }

  return s;
}

export function activateOshiSkill(state: DuelState, skillId: 'normal' | 'sp'): DuelState {
  if (state.phase !== 'main' && state.phase !== 'performance') return state;
  const side = state.activeSide;
  const skPreview = parseOshiSkills(state.players[side].oshi).find(
    (x) => x.id === skillId && !x.isPassive
  );
  if (!skPreview) return state;
  if (!canActivateOshiSkill(state, side, skPreview).ok) return state;

  const s = cloneState(state);
  const oppSide = otherSide(side);
  const b = s.players[side];
  const opp = s.players[oppSide];
  const skills = parseOshiSkills(b.oshi);
  const sk = skills.find((x) => x.id === skillId && !x.isPassive)!;

  const paid = b.holoPower.splice(0, sk.cost);
  if (sk.autoKind !== 'raden_pick_paid') {
    b.archive.push(...paid);
  }
  if (sk.oncePerGame) b.oshiSpUsedThisGame = true;
  else b.oshiSkillUsedThisTurn = true;
  b.usedOshiSkillNamesThisTurn.push(sk.nameJp);

  const skName = sk.nameZh || sk.nameJp;
  if (sk.autoKind === 'raden_pick_paid') {
    if (paid.length === 0) {
      pushLog(s, side, `主推技能【${skName}】：沒有可挑選的 Holo Power。`);
    } else if (side === 'ai') {
      const chosen = paid.shift()!;
      b.hand.push(chosen);
      b.archive.push(...paid);
      pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：從支付的 Holo Power 選回「${cardLabel(chosen)}」！`, 'skill');
    } else {
      s.pendingDeckPick = {
        side,
        title: `主推技能【${skName}】：從支付的 ${paid.length} 張 Holo Power 選 1 張入手`,
        source: 'paid_holo',
        paidPool: paid,
        candidates: paid.map((card, idx) => ({ idx, card })),
        minPick: 1,
        maxPick: 1,
        destination: 'hand',
      };
      pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：請從支付的 Holo Power 中選 1 張加入手牌！`, 'skill');
    }
  } else if (sk.autoKind === 'extra_turn') {
    b.extraTurnGranted = true;
    pushLog(s, side, `⏳ 主推 SP【${skName}】（-${sk.cost}⚡）：本回合結束後將額外再開始 1 個你的回合！`, 'skill');
  } else if (sk.autoKind === 'reactive_guard') {
    b.nextOppTurnDamageReduction += sk.autoValue || 20;
    pushLog(
      s,
      side,
      `🛡️ 主推防禦技【${skName}】（-${sk.cost}⚡）：下次對手回合受到的傷害 -${sk.autoValue || 20}！`,
      'skill'
    );
  } else if (sk.autoKind === 'swap_opp_front' && opp.center && opp.collab) {
    const oldCenter = opp.center;
    opp.center = opp.collab;
    opp.collab = oldCenter;
    pushLog(
      s,
      side,
      `主推技能【${skName}】（-${sk.cost}⚡）：將對手的中央與連動成員互換位置！`,
      'skill'
    );
  } else if (sk.autoKind === 'extra_bloom') {
    let cnt = 0;
    allStageUnits(b).forEach((u) => {
      if (
        u.bloomedThisTurn &&
        (!sk.autoFilter?.tag || u.card.tags.some((t) => t.includes(sk.autoFilter!.tag!))) &&
        !b.extraBloomUnitIds.includes(u.instanceId)
      ) {
        b.extraBloomUnitIds.push(u.instanceId);
        cnt += 1;
      }
    });
    pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：${cnt} 位成員本回合可再綻放升級 1 次！`, 'skill');
  } else if (sk.autoKind === 'unrest') {
    const rested = allStageUnits(b).filter((u) => {
      if (!u.rested) return false;
      if (sk.autoFilter?.nameSubstr) {
        return getBaseMemberName(u.card).includes(sk.autoFilter.nameSubstr.replace(/\s+/g, ''));
      }
      return true;
    });
    if (side === 'player' && rested.length > 1) {
      s.pendingOwnUnitTarget = {
        side: 'player',
        kind: 'unrest',
        title: `主推技能【${skName}】：選擇要重置為直立的休息成員`,
        remainingCount: 1,
        filterNameSubstr: sk.autoFilter?.nameSubstr,
      };
    } else if (rested[0]) {
      rested[0].rested = false;
      rested[0].unrestedByOshiSkillThisTurn = true;
      pushLog(
        s,
        side,
        `主推技能【${skName}】（-${sk.cost}⚡）：將「${cardLabel(rested[0].card)}」重置為直立（Active）！`,
        'skill'
      );
    }
  } else if (sk.autoKind === 'search_deck') {
    const candidates = b.deck
      .map((card, idx) => ({ idx, card }))
      .filter(({ card }) => matchesOshiFilter(card, sk.autoFilter, b));
    if (candidates.length === 0) {
      pushLog(s, side, `主推技能【${skName}】：牌庫中沒有符合條件的卡片。`);
    } else {
      const pick: PendingDeckPick = {
        side,
        title: `主推技能【${skName}】：從牌庫選最多 ${sk.autoValue || 1} 張加入手牌`,
        source: 'deck',
        candidates,
        minPick: 0,
        maxPick: sk.autoValue || 1,
        destination: 'hand',
        postAction: 'shuffle_deck',
      };
      if (side === 'ai') autoPickFromDeck(s, side, pick);
      else s.pendingDeckPick = pick;
    }
  } else if (sk.autoKind === 'summon_from_deck') {
    const candidates = b.deck
      .map((card, idx) => ({ idx, card }))
      .filter(({ card }) => matchesOshiFilter(card, sk.autoFilter, b));
    const slots = Math.max(0, Math.min(5 - b.back.length, MAX_STAGE_MEMBERS - allStageUnits(b).length));
    if (candidates.length === 0 || slots <= 0) {
      pushLog(s, side, `主推技能【${skName}】：牌庫中無符合成員或場上已滿。`);
    } else {
      const pick: PendingDeckPick = {
        side,
        title: `主推技能【${skName}】：從牌庫選最多 ${Math.min(sk.autoValue || 1, slots)} 張直接上場`,
        source: 'deck',
        candidates,
        minPick: 0,
        maxPick: Math.min(sk.autoValue || 1, slots),
        destination: 'back',
        postAction: 'shuffle_deck',
      };
      if (side === 'ai') autoPickFromDeck(s, side, pick);
      else s.pendingDeckPick = pick;
    }
  } else if (sk.autoKind === 'archive_recover') {
    const candidates = b.archive
      .map((card, idx) => ({ idx, card }))
      .filter(({ card }) => matchesOshiFilter(card, sk.autoFilter, b));
    if (candidates.length === 0) {
      pushLog(s, side, `主推技能【${skName}】：棄牌區沒有符合條件的卡片。`);
    } else {
      const pick: PendingDeckPick = {
        side,
        title: `主推技能【${skName}】：從棄牌區撿回最多 ${sk.autoValue || 1} 張入手`,
        source: 'archive',
        candidates,
        minPick: 0,
        maxPick: sk.autoValue || 1,
        destination: 'hand',
      };
      if (side === 'ai') autoPickFromDeck(s, side, pick);
      else s.pendingDeckPick = pick;
    }
  } else if (sk.autoKind === 'archive_cheer') {
    const units = allStageUnits(b);
    const matchingUnits = units.filter((u) => {
      if (sk.autoFilter?.tag && !u.card.tags.some((t) => t.includes(sk.autoFilter!.tag!))) return false;
      if (sk.autoFilter?.color && resolveCardColor(u.card) !== sk.autoFilter.color) return false;
      if (sk.autoFilter?.bloomStage && u.card.bloom_stage !== sk.autoFilter.bloomStage) return false;
      if (sk.autoFilter?.nameSubstr) {
        return getBaseMemberName(u.card).includes(sk.autoFilter.nameSubstr.replace(/\s+/g, ''));
      }
      return true;
    });
    const finalTargets = matchingUnits.length > 0 ? matchingUnits : units;
    const availYells = b.archive.filter((c) => c.card_type === 'エール').length;
    if (availYells === 0 || finalTargets.length === 0) {
      pushLog(s, side, `主推技能【${skName}】：棄牌區無應援卡或無目標成員。`);
    } else if (sk.autoTargetAll) {
      let sent = 0;
      for (const u of finalTargets) {
        const yIdx = b.archive.findIndex((c) => c.card_type === 'エール');
        if (yIdx < 0) break;
        u.attachedYells.push(b.archive.splice(yIdx, 1)[0]);
        sent += 1;
      }
      pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：從棄牌區補了 ${sent} 張應援給符合成員各 1 張！`, 'skill');
    } else {
      const count = Math.min(sk.autoValue || 1, availYells);
      if (side === 'player' && finalTargets.length > 1) {
        s.pendingOwnUnitTarget = {
          side: 'player',
          kind: 'archive_cheer',
          title: `主推技能【${skName}】：選擇要從棄牌區充能的角色（剩餘 ${count} 張）`,
          remainingCount: count,
          filterTag: sk.autoFilter?.tag,
          filterColor: sk.autoFilter?.color,
          filterNameSubstr: sk.autoFilter?.nameSubstr,
          allowFinishEarly: count > 1,
          attachedSoFar: 0,
        };
        pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：請選擇要接收 ${count} 張棄牌應援的角色！`, 'skill');
      } else {
        let sent = 0;
        const tgt = finalTargets[0];
        for (let i = 0; i < count; i++) {
          const yIdx = b.archive.findIndex((c) => c.card_type === 'エール');
          if (yIdx < 0) break;
          tgt.attachedYells.push(b.archive.splice(yIdx, 1)[0]);
          sent += 1;
        }
        pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：從棄牌區補了 ${sent} 張應援給「${cardLabel(tgt.card)}」！`, 'skill');
      }
    }
  } else if (sk.autoKind === 'signature' && sk.signatureKey) {
    const key = sk.signatureKey;
    if (key === 'mela_boost') {
      const giftCount = b.archive.filter(
        (c) => isHolomenCard(c) && /\[ギフト\]|ギフト/.test(c.effect_jp || '')
      ).length;
      const bonus = giftCount * 10;
      b.turnDamageBonus += bonus;
      b.melaColorlessMinus1ThisTurn = true;
      pushLog(
        s,
        side,
        `主推技能【${skName}】（-${sk.cost}⚡）：棄牌區 ${giftCount} 張ギフト成員，本回合傷害 +${bonus}，熱千梅拉無色費用 -1！`,
        'skill'
      );
    } else if (key === 'mio_sp') {
      allStageUnits(b).forEach((u) => {
        u.damage = Math.max(0, u.damage - 50);
      });
      const topN = Math.min(6, b.deck.length);
      if (topN > 0) {
        const pick: PendingDeckPick = {
          side,
          title: `主推 SP【${skName}】：牌頂 ${topN} 張選最多 3 張入手（已全體回 50 HP）`,
          source: 'top',
          topCount: topN,
          candidates: b.deck.slice(0, topN).map((card, idx) => ({ idx, card })),
          minPick: 0,
          maxPick: Math.min(3, topN),
          destination: 'hand',
          postAction: 'rest_to_bottom',
        };
        if (side === 'ai') autoPickFromDeck(s, side, pick);
        else s.pendingDeckPick = pick;
      }
      pushLog(s, side, `主推 SP【${skName}】（-${sk.cost}⚡）：全體回復 50 HP 並檢視牌頂 ${topN} 張！`, 'skill');
    } else if (key === 'noel_gyudon') {
      const gyudonCount = b.archive.filter((c) => (c.name_jp || '').includes('牛丼')).length;
      const maxY = gyudonCount >= 3 ? 2 : 1;
      const noels = allStageUnits(b).filter((u) => isMemberNamed(u.card, '白銀ノエル'));
      const tgt = noels[0] || b.center || allStageUnits(b)[0];
      let sent = 0;
      if (tgt) {
        for (let i = 0; i < maxY; i++) {
          const yIdx = b.archive.findIndex((c) => c.card_type === 'エール');
          if (yIdx < 0) break;
          tgt.attachedYells.push(b.archive.splice(yIdx, 1)[0]);
          sent += 1;
        }
      }
      pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：棄牌區牛丼 ${gyudonCount} 張，補了 ${sent} 張應援！`, 'skill');
    } else if (key === 'iroha_sp') {
      const totalYells = allStageUnits(b).reduce((acc, u) => acc + u.attachedYells.length, 0);
      const bonus = totalYells * 10;
      b.turnDamageBonus += bonus;
      let drawn = 0;
      if (allStageUnits(b).some((u) => isBuzzHolomen(u.card))) {
        drawn = Math.min(3, b.deck.length);
        for (let i = 0; i < drawn; i++) b.hand.push(b.deck.shift()!);
      }
      pushLog(
        s,
        side,
        `主推 SP【${skName}】（-${sk.cost}⚡）：場上共 ${totalYells} 張應援，傷害 +${bonus}${drawn ? `，並抽了 ${drawn} 張牌` : ''}！`,
        'skill'
      );
    } else if (key === 'subaru_police') {
      const oppStages = new Set(allStageUnits(opp).map((u) => u.card.bloom_stage).filter(Boolean));
      const candidates = b.deck
        .map((card, idx) => ({ idx, card }))
        .filter(({ card }) => isMemberNamed(card, '大空スバル') && oppStages.has(card.bloom_stage));
      if (candidates.length === 0) {
        pushLog(s, side, `主推技能【${skName}】：牌庫中沒有對應 Bloom 等級的大空昴。`);
      } else {
        const pick: PendingDeckPick = {
          side,
          title: `主推技能【${skName}】：選 1 張對應對手等級的大空昴直接上場`,
          source: 'deck',
          candidates,
          minPick: 0,
          maxPick: 1,
          destination: 'back',
          postAction: 'shuffle_deck',
        };
        if (side === 'ai') autoPickFromDeck(s, side, pick);
        else s.pendingDeckPick = pick;
      }
    } else if (key === 'risu_normal') {
      let sent = 0;
      if (b.center) {
        for (let i = b.archive.length - 1; i >= 0; i--) {
          const c = b.archive[i];
          if (c.card_type === 'エール' && ['緑', '青', '黄'].includes(resolveCardColor(c))) {
            b.center.attachedYells.push(b.archive.splice(i, 1)[0]);
            sent += 1;
          }
        }
      }
      b.turnDamageBonus += 50;
      pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：將棄牌區 ${sent} 張綠/藍/黃應援送至中央，本回合傷害 +50！`, 'skill');
    } else if (key === 'kyoko_normal') {
      const dmg = allStageUnits(b).reduce((acc, u) => acc + u.attachedYells.length, 0) * 10;
      if (opp.center && opp.center.card.bloom_stage !== 'Debut') {
        checkAndApplyDamageDown(s, side, oppSide, 'center', dmg, `主推技能【${skName}】`);
      }
      if (opp.collab && opp.collab.card.bloom_stage !== 'Debut') {
        checkAndApplyDamageDown(s, side, oppSide, 'collab', dmg, `主推技能【${skName}】`);
      }
      if (dmg === 0) pushLog(s, side, `主推技能【${skName}】：場上目前無應援。`);
    } else if (key === 'towa_normal') {
      const n = Math.min(Math.max(1, b.artsUsedThisTurn), b.deck.length);
      for (let i = 0; i < n; i++) b.hand.push(b.deck.shift()!);
      pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：本回合已攻 ${b.artsUsedThisTurn} 次，抽了 ${n} 張牌！`, 'skill');
    } else if (key === 'marine_sp') {
      const stackN = b.center ? b.center.stack.length + 1 : 0;
      const dmg = stackN * 50;
      const slot = opp.center ? 'center' : opp.collab ? 'collab' : null;
      if (slot && dmg > 0) {
        checkAndApplyDamageDown(s, side, oppSide, slot, dmg, `主推 SP【${skName}】`);
      }
    } else if (key === 'suisei_sp') {
      b.suiseiSplashPending = true;
      pushLog(s, side, `☄️ 主推 SP【${skName}】（-${sk.cost}⚡）：本回合下次藍成員攻擊將對後台造成貫穿特殊傷害！`, 'skill');
    } else if (key === 'kiara_sp') {
      b.kiaraPhoenixArmed = true;
      pushLog(s, side, `🔥 主推 SP【${skName}】（-${sk.cost}⚡）：預約成功！下次對手回合紅成員擊倒時免扣 1 生命並回收至手牌！`, 'skill');
    } else if (key === 'kanade_sp') {
      let sent = 0;
      if (b.center) {
        for (let i = 0; i < 3 && b.yellDeck.length > 0; i++) {
          b.center.attachedYells.push(b.yellDeck.shift()!);
          sent += 1;
        }
      }
      b.endTurnArchiveYells += 3;
      pushLog(s, side, `主推 SP【${skName}】（-${sk.cost}⚡）：補了 ${sent} 張應援給中央音乃瀨奏（回合結束將棄置 3 張應援）！`, 'skill');
    } else if (key === 'gigi_sp') {
      const slots = Math.max(0, Math.min(2, 5 - b.back.length, MAX_STAGE_MEMBERS - allStageUnits(b).length));
      for (let i = 0; i < slots; i++) {
        const gIdx = b.deck.findIndex(
          (c) => c.bloom_stage === '2nd' && isMemberNamed(c, 'ジジ・ムリン')
        );
        if (gIdx < 0) break;
        b.back.push(makeUnit(s, b.deck.splice(gIdx, 1)[0], true));
      }
      b.deck = shuffle(b.deck);
      let sent = 0;
      for (const u of allStageUnits(b)) {
        const yIdx = b.archive.findIndex((c) => c.card_type === 'エール');
        if (yIdx < 0) break;
        u.attachedYells.push(b.archive.splice(yIdx, 1)[0]);
        sent += 1;
      }
      pushLog(s, side, `主推 SP【${skName}】（-${sk.cost}⚡）：召喚 2nd 琪琪·沐林並從棄牌區補了 ${sent} 張應援！`, 'skill');
    } else if (key === 'ollie_zombie') {
      const id2Units = allStageUnits(b).filter((u) => u.card.tags.some((t) => t.includes('ID2期生')));
      const candidates = b.archive
        .map((card, idx) => ({ idx, card }))
        .filter(({ card }) => id2Units.some((u) => canBloom(u.card, card)));
      if (candidates.length > 0) {
        const pick: PendingDeckPick = {
          side,
          title: `主推技能【${skName}】：選擇 1 張棄牌區成員直接綻放升級`,
          source: 'archive',
          candidates,
          minPick: 1,
          maxPick: 1,
          destination: 'bloom_from_archive',
        };
        if (side === 'ai') autoPickFromDeck(s, side, pick);
        else s.pendingDeckPick = pick;
      }
    } else if (key === 'cecilia_spin') {
      const restedC = allStageUnits(b).filter(
        (u) => u.rested && isMemberNamed(u.card, 'セシリア・イマーグリーン')
      );
      if (restedC.length > 0) {
        let sent = 0;
        for (let i = 0; i < 2 && b.yellDeck.length > 0; i++) {
          const tgt = restedC[i % restedC.length];
          tgt.attachedYells.push(b.yellDeck.shift()!);
          tgt.rested = false;
          sent += 1;
        }
        pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：補了 ${sent} 張應援並重置塞西莉亞為直立！`, 'skill');
      }
    } else if (key === 'fuwamoco_normal') {
      const stageYells = allStageUnits(b).flatMap((u) => u.attachedYells);
      const hasRed = stageYells.some((y) => resolveCardColor(y) === '赤');
      const hasBlue = stageYells.some((y) => resolveCardColor(y) === '青');
      if (hasBlue) {
        const yIdx = b.archive.findIndex((c) => c.card_type === 'エール');
        const tgt = allStageUnits(b).find((u) => u.card.tags.some((t) => t.includes('Advent'))) || b.center;
        if (yIdx >= 0 && tgt) {
          tgt.attachedYells.push(b.archive.splice(yIdx, 1)[0]);
          pushLog(s, side, `主推技能【${skName}】：場上有藍應援，從棄牌區補 1 張應援給「${cardLabel(tgt.card)}」！`, 'skill');
        }
      }
      if (hasRed) {
        const hIdx = b.archive.findIndex(
          (c) => isHolomenCard(c) && c.tags.some((t) => t.includes('Advent'))
        );
        if (hIdx >= 0) {
          const c = b.archive.splice(hIdx, 1)[0];
          b.hand.push(c);
          pushLog(s, side, `主推技能【${skName}】：場上有紅應援，撿回「${cardLabel(c)}」！`, 'skill');
        }
      }
    } else if (key === 'matsuri_normal') {
      const roll = Math.floor(Math.random() * 6) + 1;
      if (roll <= b.life.length && b.deck.length > 0) {
        b.holoPower.push(b.deck.shift()!);
        pushLog(s, side, `🎲 主推技能【${skName}】（骰 ${roll} ≤ 生命 ${b.life.length}）：獲得 1⚡ Holo Power！`, 'skill');
      }
      if (roll >= b.life.length && b.deck.length > 0) {
        const pick: PendingDeckPick = {
          side,
          title: `主推技能【${skName}】（骰 ${roll} ≥ 生命）：從牌庫選 1 張牌入手`,
          source: 'deck',
          candidates: b.deck.map((card, idx) => ({ idx, card })),
          minPick: 0,
          maxPick: 1,
          destination: 'hand',
          postAction: 'shuffle_deck',
        };
        if (side === 'ai') autoPickFromDeck(s, side, pick);
        else s.pendingDeckPick = pick;
      }
    } else if (key === 'matsuri_sp') {
      b.limitedLimitThisTurn = 2;
      b.limitedUsedThisTurn = b.limitedUsedCountThisTurn >= b.limitedLimitThisTurn;
      pushLog(s, side, `主推 SP【${skName}】（-${sk.cost}⚡）：本回合可使用 LIMITED 支援卡上限提升為 2 張！`, 'skill');
    } else if (key === 'calli_normal') {
      for (let i = 0; i < 2 && b.hand.length > 0; i++) {
        b.archive.push(b.hand.pop()!);
      }
      const candidates = b.archive
        .map((card, idx) => ({ idx, card }))
        .filter(({ card }) => isHolomenCard(card) && card.tags.some((t) => t.includes('EN')));
      if (candidates.length > 0) {
        const pick: PendingDeckPick = {
          side,
          title: `主推技能【${skName}】：已棄 2 手牌，從棄牌區撿回最多 2 張 #EN 成員`,
          source: 'archive',
          candidates,
          minPick: 0,
          maxPick: Math.min(2, candidates.length),
          destination: 'hand',
        };
        if (side === 'ai') autoPickFromDeck(s, side, pick);
        else s.pendingDeckPick = pick;
      }
    } else if (key === 'calli_sp') {
      b.centerExtraSameArtThisTurn = true;
      pushLog(s, side, `主推 SP【${skName}】（-${sk.cost}⚡）：本回合中央森美聲可再發動 1 次相同名稱的藝能技！`, 'skill');
    } else if (key === 'luna_sp' || key === 'anya_normal' || key === 'aki_normal') {
      const targetName = key === 'luna_sp' ? 'ルーナイト' : key === 'anya_normal' ? '古代武器' : '石の斧';
      const maxC = key === 'luna_sp' ? 4 : 1;
      const candidates = b.deck
        .map((card, idx) => ({ idx, card }))
        .filter(({ card }) => (card.name_jp || '').includes(targetName));
      if (candidates.length === 0) {
        pushLog(s, side, `主推技能【${skName}】：牌庫中找不到〈${targetName}〉。`);
      } else {
        const pick: PendingDeckPick = {
          side,
          title: `主推技能【${skName}】：選擇最多 ${maxC} 張〈${targetName}〉裝備至場上`,
          source: 'deck',
          candidates,
          minPick: 0,
          maxPick: Math.min(maxC, candidates.length),
          destination: 'equip',
          postAction: 'shuffle_deck',
        };
        if (side === 'ai') autoPickFromDeck(s, side, pick);
        else s.pendingDeckPick = pick;
      }
    } else if (key === 'miko_normal') {
      const roll = Math.floor(Math.random() * 6) + 1;
      const cnt = roll === 3 || roll === 5 ? 2 : 1;
      let got = 0;
      for (let i = 0; i < cnt; i++) {
        const idx = b.archive.findIndex((c) => (c.name_jp || '').includes('35P'));
        if (idx < 0) break;
        b.hand.push(b.archive.splice(idx, 1)[0]);
        got += 1;
      }
      pushLog(s, side, `🎲 主推技能【${skName}】（骰 ${roll}）：從棄牌區撿回 ${got} 張〈35P〉！`, 'skill');
    } else if (key === 'miko_sp') {
      b.deck.push(...b.hand.splice(0, b.hand.length));
      let drawn = 0;
      while (b.hand.length < 5 && b.deck.length > 0) {
        b.hand.push(b.deck.shift()!);
        drawn += 1;
      }
      pushLog(s, side, `主推 SP【${skName}】（-${sk.cost}⚡）：手牌放回牌庫底，抽了 ${drawn} 張補至 5 張！`, 'skill');
    } else if (key === 'laplus_sp') {
      b.freeArtCostThisTurn = true;
      pushLog(s, side, `⚡ 主推 SP【${skName}】（-${sk.cost}⚡）：本回合 #秘密結社holoX 成員藝能技免費發動！`, 'skill');
    } else if (key === 'nerissa_sp') {
      b.nerissaColorlessMinus1 = true;
      pushLog(s, side, `主推 SP【${skName}】（-${sk.cost}⚡）：本場對戰納瑞莎·雷文克羅夫特藝能技無色費用永久 -1！`, 'skill');
    } else if (key === 'su_sp' && opp.center && opp.back.length > 0) {
      const dmg = opp.center.damage;
      const pending: PendingOppBackTarget = {
        side,
        kind: 'su_special_damage',
        title: `主推 SP【${skName}】：選擇對手 1 位後台造成 ${dmg} 點特殊傷害`,
        damageAmount: dmg,
      };
      if (side === 'ai') {
        s.pendingOppBackTarget = pending;
        return resolveOppBackTarget(s, opp.back[0].instanceId);
      }
      s.pendingOppBackTarget = pending;
    } else if (key === 'elizabeth_sp') {
      const hIdx = b.archive.findIndex(
        (c) => isHolomenCard(c) && c.tags.some((t) => t.includes('Justice'))
      );
      if (hIdx >= 0 && canAddToBack(b)) {
        const revived = makeUnit(s, b.archive.splice(hIdx, 1)[0], true);
        let sent = 0;
        for (let i = 0; i < 5; i++) {
          const yIdx = b.archive.findIndex((c) => c.card_type === 'エール');
          if (yIdx < 0) break;
          revived.attachedYells.push(b.archive.splice(yIdx, 1)[0]);
          sent += 1;
        }
        b.back.push(revived);
        pushLog(s, side, `主推 SP【${skName}】（-${sk.cost}⚡）：復活「${cardLabel(revived.card)}」並補了 ${sent} 張應援！`, 'skill');
      }
    } else if (key === 'flare_normal' && b.collab) {
      const fIdx = b.back.findIndex((u) => isMemberNamed(u.card, '不知火フレア'));
      if (fIdx >= 0) {
        const oldCollab = b.collab;
        b.collab = b.back.splice(fIdx, 1)[0];
        b.back.push(oldCollab);
        pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：將連動與後台不知火芙蕾雅互換位置！`, 'skill');
      }
    }
  } else if (sk.autoKind === 'draw' && b.deck.length > 0) {
    const n = Math.min(sk.autoValue || 1, b.deck.length);
    for (let i = 0; i < n; i++) b.hand.push(b.deck.shift()!);
    pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：抽了 ${n} 張牌！`, 'skill');
  } else if (sk.autoKind === 'look_top_pick') {
    const topN = Math.min(sk.autoTopCount || 3, b.deck.length);
    if (topN > 0) {
      const pick: PendingDeckPick = {
        side,
        title: `主推技能【${skName}】：牌頂 ${topN} 張選 ${sk.autoValue || 1} 張入手`,
        source: 'top',
        topCount: topN,
        candidates: b.deck.slice(0, topN).map((card, idx) => ({ idx, card })),
        minPick: 0,
        maxPick: sk.autoValue || 1,
        destination: 'hand',
        postAction: 'rest_to_bottom',
      };
      if (side === 'ai') autoPickFromDeck(s, side, pick);
      else s.pendingDeckPick = pick;
    }
  } else if (sk.autoKind === 'search_event') {
    const candidates = b.deck
      .map((card, idx) => ({ idx, card }))
      .filter(({ card }) => card.card_type === 'サポート' && /イベント/.test(card.support_type || ''));
    if (candidates.length > 0) {
      const pick: PendingDeckPick = {
        side,
        title: `主推技能【${skName}】：從牌庫選 1 張事件卡入手`,
        source: 'deck',
        candidates,
        minPick: 0,
        maxPick: 1,
        destination: 'hand',
        postAction: 'shuffle_deck',
      };
      if (side === 'ai') autoPickFromDeck(s, side, pick);
      else s.pendingDeckPick = pick;
    } else {
      pushLog(s, side, `主推技能【${skName}】：牌庫中無事件卡。`);
    }
  } else if (sk.autoKind === 'damage_boost') {
    let add = sk.autoValue || 50;
    if (sk.autoColorBonus && b.center && resolveCardColor(b.center.card) === sk.autoColorBonus.color) {
      add += sk.autoColorBonus.bonus;
    }
    b.turnDamageBonus += add;
    pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：本回合藝能技傷害 +${add}！`, 'skill');
  } else if (sk.autoKind === 'heal_all') {
    allStageUnits(b).forEach((u) => {
      u.damage = Math.max(0, u.damage - (sk.autoValue || 50));
    });
    pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：全體成員回復 ${sk.autoValue || 50} HP！`, 'skill');
  } else if (sk.autoKind === 'heal') {
    const amt = sk.autoValue || 20;
    const damaged = allStageUnits(b).filter((u) => u.damage > 0);
    if (side === 'player' && damaged.length > 1) {
      s.pendingOwnUnitTarget = {
        side: 'player',
        kind: 'oshi_heal',
        title: `主推技能【${skName}】：選擇要回復 ${amt} HP 的成員`,
        remainingCount: 1,
        amount: amt,
      };
      pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：請選擇要回復傷害的成員！`, 'skill');
    } else {
      const target = damaged[0] || b.center;
      if (target) {
        const before = target.damage;
        target.damage = Math.max(0, target.damage - amt);
        pushLog(
          s,
          side,
          `主推技能【${skName}】（-${sk.cost}⚡）：回復「${cardLabel(target.card)}」${before - target.damage} 點傷害！`,
          'skill'
        );
      } else {
        pushLog(s, side, `發動主推技能【${skName}】（-${sk.cost}⚡ Holo Power）！`, 'skill');
      }
    }
  } else if (sk.autoKind === 'cheer' && b.yellDeck.length > 0) {
    const units = allStageUnits(b);
    const count = Math.min(sk.autoValue || 1, b.yellDeck.length);
    if (side === 'player' && units.length > 1 && count > 0) {
      s.pendingOwnUnitTarget = {
        side: 'player',
        kind: 'oshi_cheer',
        title: `主推技能【${skName}】：選擇要充能的角色（剩餘 ${count} 張）`,
        remainingCount: count,
        allowFinishEarly: count > 1,
        attachedSoFar: 0,
      };
      pushLog(
        s,
        side,
        `主推技能【${skName}】（-${sk.cost}⚡）：請選擇要補充 ${count} 張應援的角色！`,
        'skill'
      );
    } else {
      let added = 0;
      for (let i = 0; i < count && b.yellDeck.length > 0 && units.length > 0; i++) {
        const target = b.center || units[0];
        target.attachedYells.push(b.yellDeck.shift()!);
        added += 1;
      }
      pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：補充 ${added} 張應援！`, 'skill');
    }
  } else if (sk.autoKind === 'move_yell') {
    if (side === 'player') {
      s.pendingOwnUnitTarget = {
        side: 'player',
        kind: 'move_yell_from',
        title: `主推技能【${skName}】（步驟 1/2）：先選要移出 1 張應援的角色`,
        remainingCount: 1,
      };
      pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：請先選擇要移出應援的角色！`, 'skill');
    } else {
      const donor =
        b.back.find((u) => u.attachedYells.length > 0) ||
        (b.collab && b.collab.attachedYells.length > 0 ? b.collab : null) ||
        allStageUnits(b).find((u) => u.attachedYells.length > 0);
      const receiver =
        donor && b.center && b.center.instanceId !== donor.instanceId
          ? b.center
          : allStageUnits(b).find((u) => donor && u.instanceId !== donor.instanceId);
      if (donor && receiver) {
        const y = donor.attachedYells.pop()!;
        receiver.attachedYells.push(y);
        pushLog(
          s,
          side,
          `主推技能【${skName}】（-${sk.cost}⚡）：將「${cardLabel(y)}」從「${cardLabel(donor.card)}」移給「${cardLabel(receiver.card)}」！`,
          'skill'
        );
      }
    }
  } else if (sk.autoKind === 'set_opp_hp_50' && opp.center) {
    const maxHp = getEffectiveMaxHp(opp.center);
    opp.center.damage = Math.max(opp.center.damage, Math.max(0, maxHp - 50));
    pushLog(s, side, `主推技能【${skName}】（-${sk.cost}⚡）：對手中央剩餘 HP 壓至 50！`, 'skill');
  } else if (sk.autoKind === 'special_damage') {
    if (opp.center) checkAndApplyDamageDown(s, side, oppSide, 'center', sk.autoValue || 20, `主推技能【${skName}】`);
    if (opp.collab) checkAndApplyDamageDown(s, side, oppSide, 'collab', sk.autoValue || 20, `主推技能【${skName}】`);
  } else if (sk.autoKind === 'swap_opp_center' && opp.center && opp.back.length > 0) {
    const pending: PendingOppBackTarget = {
      side,
      kind: 'swap_center',
      title: `主推技能【${skName}】：選擇對手 1 位後台互換至中央`,
      afterDamageBonus: sk.autoValue || 0,
    };
    if (side === 'ai') {
      s.pendingOppBackTarget = pending;
      return resolveOppBackTarget(s, opp.back[0].instanceId);
    }
    s.pendingOppBackTarget = pending;
  } else {
    pushLog(s, side, `發動主推技能【${skName}】（-${sk.cost}⚡ Holo Power）！`, 'skill');
  }
  return s;
}

export function enterPerformancePhase(state: DuelState): DuelState {
  if (state.phase !== 'main') return state;
  if (isFirstPlayerTurn1(state)) {
    return endTurn(state);
  }
  const s = cloneState(state);
  s.phase = 'performance';
  pushLog(s, 'system', '進入藝能技階段 (Performance Step)！');
  return s;
}

export function performAttack(
  state: DuelState,
  attackerSlot: 'center' | 'collab',
  artIndex: number,
  targetSlot: 'center' | 'collab'
): DuelState {
  if (state.phase !== 'performance') return state;
  if (
    state.pendingLifeAttachSide ||
    state.pendingCenterPromoteSide ||
    state.pendingDeckPick ||
    state.pendingOppBackTarget ||
    state.pendingOwnUnitTarget
  ) {
    return state;
  }
  if (isFirstPlayerTurn1(state)) return state;

  const s = cloneState(state);
  const atkSide = s.activeSide;
  const defSide = otherSide(atkSide);
  const atkBoard = s.players[atkSide];
  const defBoard = s.players[defSide];

  const attacker = atkBoard[attackerSlot];
  if (!attacker) return state;
  const arts = parseArts(attacker.card);
  const art = arts[artIndex];
  if (!art) return state;
  const useCheck = canUnitUseArt(s, atkSide, attacker, art);
  if (!useCheck.ok) return state;

  const actualTargetSlot: 'center' | 'collab' = defBoard[targetSlot]
    ? targetSlot
    : defBoard.center
      ? 'center'
      : 'collab';
  const target = defBoard[actualTargetSlot];
  if (!target) return state;

  let { total, tokkouApplied, stageSkillBonus, artCondBonus } = computeUnitArtDamage(
    s,
    atkSide,
    attacker,
    art,
    target
  );

  // Dice damage bonus on Art
  let diceNote = '';
  if (art.bonus.diceBonus) {
    const roll = Math.floor(Math.random() * 6) + 1;
    if (roll === 6 && art.bonus.dicePlus) {
      total += art.bonus.dicePlus;
      diceNote = `（🎲${roll} +${art.bonus.dicePlus}！）`;
    } else if (roll === 1 && art.bonus.diceMinus) {
      total = Math.max(0, total - art.bonus.diceMinus);
      diceNote = `（🎲${roll} -${art.bonus.diceMinus}）`;
    } else {
      diceNote = `（🎲${roll}）`;
    }
  }

  // Official rule: attacking sets attackedThisTurn = true (does NOT set お休み rested!)
  if (useCheck.isExtraCalliArt) {
    atkBoard.centerExtraSameArtThisTurn = false;
    pushLog(s, atkSide, `主推 SP【死神ラップ】：相同藝能技再發動一次！`, 'skill');
  }
  if (useCheck.isExtraTowaArt) {
    atkBoard.stageSkillUsedThisTurn = true;
    pushLog(s, atkSide, `主推常駐技【魔彈的射手】：再發動不同名稱的藝能技！`, 'skill');
  }
  attacker.attackedThisTurn = true;
  attacker.usedArtNamesThisTurn.push(art.nameJp);
  atkBoard.artsUsedThisTurn += 1;

  const stageNote = stageSkillBonus > 0 ? `（常駐技+${stageSkillBonus}）` : '';
  const condNote = artCondBonus > 0 ? `（招式效果+${artCondBonus}）` : '';
  const downsBefore = atkBoard.downsScored;
  checkAndApplyDamageDown(
    s,
    atkSide,
    defSide,
    actualTargetSlot,
    total,
    `「${cardLabel(attacker.card)}」使出『${art.nameZh || art.nameJp}』${diceNote}${stageNote}${condNote}${tokkouApplied ? '（特攻弱點+50！）' : ''}`,
    true,
    true
  );

  // hBP10-013 獅白ぼたん: 4th art grants +1 Holo Power from top of deck
  if (
    atkBoard.artsUsedThisTurn === 4 &&
    /4回目のアーツなら.*?ホロパワーにする/.test(art.effectJp || '') &&
    atkBoard.deck.length > 0
  ) {
    atkBoard.holoPower.push(atkBoard.deck.shift()!);
    pushLog(s, atkSide, `招式追加效果：第 4 次藝能技獲得 1 張 Holo Power！`, 'skill');
  }

  // hBP09-062 夜を照らす光: on kill with >=5 #ID1期生 on stage -> 50 special dmg to an opp unit
  if (
    s.phase !== 'gameover' &&
    atkBoard.downsScored > downsBefore &&
    parseGiftEffect(attacker.card).onKillSplash50Id1 &&
    allStageUnits(atkBoard).filter((u) => u.card.tags.some((t) => t.includes('ID1期生'))).length >= 5
  ) {
    const spSlot = defBoard.center ? 'center' : defBoard.collab ? 'collab' : null;
    if (spSlot) {
      checkAndApplyDamageDown(s, atkSide, defSide, spSlot, 50, '🎁 Gift【夜を照らす光】');
    } else if (defBoard.back.length > 0) {
      applyBackSpecialDamage(s, atkSide, defSide, defBoard.back[0].instanceId, 50, '🎁 Gift【夜を照らす光】');
    }
  }

  // hBP01-007 星街すいせい SP: シューティングスター splash damage to lowest-HP opp back holomen
  if (
    s.phase !== 'gameover' &&
    atkBoard.suiseiSplashPending &&
    resolveCardColor(attacker.card) === '青' &&
    defBoard.back.length > 0 &&
    total > 0
  ) {
    atkBoard.suiseiSplashPending = false;
    const sortedBack = [...defBoard.back].sort(
      (a, c) => (getEffectiveMaxHp(a) - a.damage) - (getEffectiveMaxHp(c) - c.damage)
    );
    applyBackSpecialDamage(
      s,
      atkSide,
      defSide,
      sortedBack[0].instanceId,
      total,
      '☄️ 主推 SP【シューティングスター】'
    );
  }

  // hBP07-001 角巻わため: whenever 角巻わため uses an Art -> deck top 1 -> Holo Power
  if (
    getOshiId(atkBoard) === 'hBP07-001' &&
    isMemberNamed(attacker.card, '角巻わため') &&
    atkBoard.deck.length > 0
  ) {
    atkBoard.holoPower.push(atkBoard.deck.shift()!);
    pushLog(s, atkSide, `主推常駐技【ドドドライブ】：獲得 1 張 Holo Power！`, 'skill');
  }
  // hBP10-001 獅白ぼたん: 3rd art used this turn -> draw 1
  if (
    getOshiId(atkBoard) === 'hBP10-001' &&
    isMemberNamed(attacker.card, '獅白ぼたん') &&
    atkBoard.artsUsedThisTurn === 3 &&
    atkBoard.deck.length > 0
  ) {
    atkBoard.hand.push(atkBoard.deck.shift()!);
    pushLog(s, atkSide, `主推常駐技【蓄力條】：本回合第 3 次藝能技，抽 1 張牌！`, 'skill');
  }

  // Extra Art bonus effects
  if (art.bonus.drawCount > 0 && atkBoard.deck.length > 0) {
    const dn = Math.min(art.bonus.drawCount, atkBoard.deck.length);
    for (let i = 0; i < dn; i++) atkBoard.hand.push(atkBoard.deck.shift()!);
    pushLog(s, atkSide, `藝能技追加效果：抽了 ${dn} 張牌！`, 'skill');
  }
  if (art.bonus.healSelf > 0) {
    attacker.damage = Math.max(0, attacker.damage - art.bonus.healSelf);
    pushLog(s, atkSide, `藝能技追加效果：回復自身 ${art.bonus.healSelf} 傷害！`, 'skill');
  }
  if (art.bonus.cheerSelf > 0 && atkBoard.yellDeck.length > 0) {
    const y = atkBoard.yellDeck.shift()!;
    attacker.attachedYells.push(y);
    pushLog(s, atkSide, `藝能技追加效果：補上應援「${cardLabel(y)}」！`, 'skill');
  }
  if (art.bonus.specialDamage > 0 && s.phase !== 'gameover') {
    const spSlot = defBoard.center ? 'center' : defBoard.collab ? 'collab' : null;
    if (spSlot) {
      checkAndApplyDamageDown(s, atkSide, defSide, spSlot, art.bonus.specialDamage, '藝能技追加特傷');
    }
  }

  return s;
}

export function attachPendingLifeCard(state: DuelState, targetInstanceId: string): DuelState {
  if (!state.pendingLifeAttachSide || !state.pendingLifeCard) return state;
  const s = cloneState(state);
  const side = s.pendingLifeAttachSide!;
  const b = s.players[side];
  const found = findHolomen(b, targetInstanceId);
  if (!found) return state;
  found.unit.attachedYells.push(s.pendingLifeCard!);
  pushLog(
    s,
    side,
    `將生命應援「${cardLabel(s.pendingLifeCard)}」附加給「${cardLabel(found.unit.card)}」。`
  );
  s.pendingLifeCard = null;
  if (s.pendingLifeQueue.length > 0) {
    s.pendingLifeCard = s.pendingLifeQueue.shift()!;
    s.pendingLifeAttachSide = side;
  } else {
    s.pendingLifeAttachSide = null;
  }
  return s;
}

export function promoteToCenter(state: DuelState, backInstanceId: string): DuelState {
  if (!state.pendingCenterPromoteSide) return state;
  const s = cloneState(state);
  const side = s.pendingCenterPromoteSide!;
  const b = s.players[side];
  const eligible = getEligiblePromoteUnits(b);
  if (!eligible.some((u) => u.instanceId === backInstanceId)) return state;
  const idx = b.back.findIndex((u) => u.instanceId === backInstanceId);
  if (idx < 0) return state;
  const promoted = b.back.splice(idx, 1)[0];
  b.center = promoted;
  s.pendingCenterPromoteSide = null;
  pushLog(s, side, `選擇「${cardLabel(promoted.card)}」遞補上中央舞台。`);

  // If this promotion happened during Reset Step, now proceed with Draw + Cheer!
  if (s.pendingTurnContinueSide === side) {
    s.pendingTurnContinueSide = null;
    resolveDrawAndCheerStep(s, side);
  }
  return s;
}

export function endTurn(state: DuelState): DuelState {
  if (state.phase === 'gameover' || state.phase === 'setup') return state;
  if (
    state.pendingLifeAttachSide ||
    state.pendingCenterPromoteSide ||
    state.pendingDeckPick ||
    state.pendingOppBackTarget ||
    state.pendingOwnUnitTarget
  ) {
    return state;
  }
  const s = cloneState(state);
  const curSide = s.activeSide;
  const curBoard = s.players[curSide];
  const curOid = getOshiId(curBoard);

  // --- End-of-turn Oshi Stage Skills ---
  // hBP08-005 鷹嶺ルイ: if center is 鷹嶺ルイ & has collab -> draw until hand has 4
  if (
    curOid === 'hBP08-005' &&
    curBoard.center &&
    isMemberNamed(curBoard.center.card, '鷹嶺ルイ') &&
    curBoard.collab &&
    curBoard.hand.length < 4
  ) {
    let drawn = 0;
    while (curBoard.hand.length < 4 && curBoard.deck.length > 0) {
      curBoard.hand.push(curBoard.deck.shift()!);
      drawn += 1;
    }
    if (drawn > 0) {
      pushLog(s, curSide, `主推常駐技【已經星期五囉露依姊】：回合結束補抽 ${drawn} 張（手牌達 4 張）！`, 'skill');
    }
  }
  // hEB01-001 ときのそら: if center & collab are ときのそら -> top deck to Holo Power; if 2nd on stage, draw 1
  if (
    curOid === 'hEB01-001' &&
    curBoard.center &&
    curBoard.collab &&
    isMemberNamed(curBoard.center.card, 'ときのそら') &&
    isMemberNamed(curBoard.collab.card, 'ときのそら')
  ) {
    if (curBoard.deck.length > 0) {
      curBoard.holoPower.push(curBoard.deck.shift()!);
      pushLog(s, curSide, `主推常駐技【海邊的維納斯】：獲得 1 張 Holo Power！`, 'skill');
    }
    if (allStageUnits(curBoard).some((u) => u.card.bloom_stage === '2nd') && curBoard.deck.length > 0) {
      curBoard.hand.push(curBoard.deck.shift()!);
      pushLog(s, curSide, `主推常駐技【海邊的維納斯】：場上有 2nd 成員，抽 1 張！`, 'skill');
    }
  }
  // hBP10-005 一条莉々華: return top life to bottom of yell deck (unless life<=3 & collab is 一条莉々華)
  if (curOid === 'hBP10-005' && curBoard.life.length > 0) {
    const exempt =
      curBoard.life.length <= 3 &&
      curBoard.collab &&
      isMemberNamed(curBoard.collab.card, '一条莉々華');
    if (!exempt) {
      const retLife = curBoard.life.shift()!;
      curBoard.yellDeck.push(retLife);
      pushLog(s, curSide, `主推常駐技【社長的一手】：將 1 張生命卡放回應援牌組底（剩餘生命 ${curBoard.life.length}）。`, 'skill');
      if (curBoard.life.length === 0) {
        s.phase = 'gameover';
        s.winner = otherSide(curSide);
        s.winReason = `${curBoard.label} 生命值歸零！`;
        pushLog(s, 'system', `🏆 ${s.winReason}`, 'win');
        return s;
      }
    }
  }

  // hBP08-007 音乃瀬奏 SP: archive 3 yells from stage at EOT
  if (curBoard.endTurnArchiveYells > 0) {
    let archived = 0;
    const order = [...(curBoard.center ? [curBoard.center] : []), ...(curBoard.collab ? [curBoard.collab] : []), ...curBoard.back];
    for (const u of order) {
      while (archived < curBoard.endTurnArchiveYells && u.attachedYells.length > 0) {
        curBoard.archive.push(u.attachedYells.pop()!);
        archived += 1;
      }
    }
    if (archived > 0) {
      pushLog(s, curSide, `主推 SP【ぱちぱちありがとう！】回合結束副作用：將場上 ${archived} 張應援送入棄牌區。`, 'skill');
    }
    curBoard.endTurnArchiveYells = 0;
  }

  // Reset downedLastOppTurn flag on the player whose turn just ended
  curBoard.downedLastOppTurn = false;
  curBoard.downedCountLastOppTurn = 0;

  // hBP07-005 オーロ・クロニー SP: Extra Turn!
  if (curBoard.extraTurnGranted) {
    curBoard.extraTurnGranted = false;
    s.turn += 1;
    pushLog(s, curSide, `⏳ 主推 SP【時間的典獄】發動：跳過對手回合，立刻開始你的額外回合！`, 'skill');
    beginTurn(s, curSide);
    return s;
  }

  // NOTE: Official rule! Collab unit does NOT return at End Step.
  // It stays in Collab Position during opponent's turn and returns (as rested/お休み)
  // during THIS player's next Reset Step!

  const next = otherSide(s.activeSide);
  if (next === s.firstPlayer) s.turn += 1;
  beginTurn(s, next);
  return s;
}

// --- Sandbox helpers for complex card combos ---
export function sandboxDraw(state: DuelState, side: Side = 'player'): DuelState {
  const s = cloneState(state);
  const b = s.players[side];
  if (b.deck.length === 0) return state;
  b.hand.push(b.deck.shift()!);
  pushLog(s, side, '【沙盒輔助】額外抽了 1 張牌。');
  return s;
}

export function sandboxAddCheer(state: DuelState, targetInstanceId: string): DuelState {
  const s = cloneState(state);
  const b = s.players.player;
  if (b.yellDeck.length === 0) return state;
  const found = findHolomen(b, targetInstanceId);
  if (!found) return state;
  const y = b.yellDeck.shift()!;
  found.unit.attachedYells.push(y);
  pushLog(s, 'player', `【沙盒輔助】為「${cardLabel(found.unit.card)}」補上 1 張應援。`);
  return s;
}

export function sandboxAddHoloPower(state: DuelState): DuelState {
  const s = cloneState(state);
  const b = s.players.player;
  if (b.deck.length === 0) return state;
  b.holoPower.push(b.deck.shift()!);
  pushLog(s, 'player', '【沙盒輔助】增加 1 張 Holo Power。');
  return s;
}

export function sandboxAdjustDamage(
  state: DuelState,
  side: Side,
  targetInstanceId: string,
  delta: number
): DuelState {
  const s = cloneState(state);
  const found = findHolomen(s.players[side], targetInstanceId);
  if (!found) return state;
  found.unit.damage = Math.max(0, found.unit.damage + delta);
  pushLog(
    s,
    side,
    `【沙盒輔助】調整「${cardLabel(found.unit.card)}」傷害 ${delta > 0 ? `+${delta}` : delta}。`
  );
  return s;
}
