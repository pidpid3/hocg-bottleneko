import type { CardRecord } from '../types';
import {
  calculateArtDamage,
  canBloom,
  canPayYellCost,
  parseArts,
  parseBatonPassCost,
  parseOshiSkills,
  parseSupportEffect,
  resolveCardColor,
} from './hocgParser';

export type Side = 'player' | 'ai';
export type DuelPhase = 'setup' | 'cheer' | 'main' | 'performance' | 'gameover';
export type AiDifficulty = 'normal' | 'smart';

export interface StageHolomen {
  instanceId: string;
  card: CardRecord;
  stack: CardRecord[];
  attachedYells: CardRecord[];
  attachedTools: CardRecord[];
  damage: number;
  rested: boolean;
  placedThisTurn: boolean;
  bloomedThisTurn: boolean;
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
  limitedUsedThisTurn: boolean;
  collabUsedThisTurn: boolean;
  batonUsedThisTurn: boolean;
  oshiSkillUsedThisTurn: boolean;
  oshiSpUsedThisGame: boolean;
  mulliganUsed: boolean;
  turnDamageBonus: number;
  downsScored: number;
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
  pendingCenterPromoteSide: Side | null;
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

export function findHolomen(board: PlayerBoard, instanceId: string): {
  slot: 'center' | 'collab' | 'back';
  index: number;
  unit: StageHolomen;
} | null {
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

function cloneState(s: DuelState): DuelState {
  const cloneUnit = (u: StageHolomen): StageHolomen => ({
    ...u,
    stack: [...u.stack],
    attachedYells: [...u.attachedYells],
    attachedTools: [...u.attachedTools],
  });
  const cloneBoard = (b: PlayerBoard): PlayerBoard => ({
    ...b,
    hand: [...b.hand],
    deck: [...b.deck],
    yellDeck: [...b.yellDeck],
    life: [...b.life],
    holoPower: [...b.holoPower],
    archive: [...b.archive],
    center: b.center ? cloneUnit(b.center) : null,
    collab: b.collab ? cloneUnit(b.collab) : null,
    back: b.back.map(cloneUnit),
  });
  return {
    ...s,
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
    placedThisTurn,
    bloomedThisTurn: false,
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
    limitedUsedThisTurn: false,
    collabUsedThisTurn: false,
    batonUsedThisTurn: false,
    oshiSkillUsedThisTurn: false,
    oshiSpUsedThisGame: false,
    mulliganUsed: false,
    turnDamageBonus: 0,
    downsScored: 0,
  };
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
    pendingCenterPromoteSide: null,
    players: {
      player: setupBoard(playerDeck),
      ai: setupBoard(aiDeck),
    },
    logs: [],
    nextLogId: 1,
    nextInstId: 1,
  };

  // Auto-setup AI's starting board (1 Debut on center, up to 2-4 Debuts on back)
  const aiBoard = s.players.ai;
  const debutIndices: number[] = [];
  aiBoard.hand.forEach((c, i) => {
    if (c.bloom_stage === 'Debut') debutIndices.push(i);
  });
  if (debutIndices.length > 0) {
    // Pick highest HP debut for center
    debutIndices.sort((a, b) => (aiBoard.hand[b].hp || 0) - (aiBoard.hand[a].hp || 0));
    const centerIdx = debutIndices[0];
    const centerCard = aiBoard.hand.splice(centerIdx, 1)[0];
    aiBoard.center = makeUnit(s, centerCard, false);
    // Re-collect remaining Debuts for back stage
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
  // Return staged units back to deck as well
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
  if (target === 'back' && p.back.length >= 5) return state;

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

function beginTurn(s: DuelState, side: Side): void {
  const b = s.players[side];
  s.activeSide = side;
  b.limitedUsedThisTurn = false;
  b.collabUsedThisTurn = false;
  b.batonUsedThisTurn = false;
  b.oshiSkillUsedThisTurn = false;
  b.turnDamageBonus = 0;

  allStageUnits(b).forEach((u) => {
    u.rested = false;
    u.placedThisTurn = false;
    u.bloomedThisTurn = false;
  });

  // Draw 1 card (Turn 1+ in HOCG: draw step draws 1)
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
    `── 第 ${s.turn} 回合：${side === 'player' ? '你的回合' : 'AI 回合'}（抽了 1 張牌）──`
  );

  // Flip top yell card for Cheer step
  if (b.yellDeck.length > 0 && allStageUnits(b).length > 0) {
    s.pendingCheerCard = b.yellDeck.shift()!;
    s.phase = 'cheer';
  } else {
    s.pendingCheerCard = null;
    s.phase = 'main';
  }
}

export function confirmSetupAndStart(state: DuelState): DuelState {
  if (state.phase !== 'setup') return state;
  if (!state.players.player.center) return state;
  const s = cloneState(state);
  pushLog(s, 'system', '雙方開場準備完成！正式開始對戰。');
  beginTurn(s, s.firstPlayer);
  return s;
}

export function autoSetupPlayerAndStart(state: DuelState): DuelState {
  if (state.phase !== 'setup') return state;
  let s = cloneState(state);
  const p = s.players.player;

  // Pick highest HP Debut for center if not placed yet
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

  // Fill up to 4 back stage slots with remaining Debuts (leave room for Spot/flexibility)
  for (let i = p.hand.length - 1; i >= 0 && p.back.length < 4; i--) {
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
  s.phase = 'main';
  pushLog(
    s,
    s.activeSide,
    `應援階段：將「${cardLabel(yell)}」附加給「${cardLabel(found.unit.card)}」。`
  );
  return s;
}

export function playDebutOrSpotToBack(state: DuelState, handIndex: number): DuelState {
  if (state.phase !== 'main') return state;
  const s = cloneState(state);
  const b = s.players[s.activeSide];
  if (b.back.length >= 5) return state;
  const card = b.hand[handIndex];
  if (!card || (card.bloom_stage !== 'Debut' && card.bloom_stage !== 'Spot')) return state;
  b.hand.splice(handIndex, 1);
  b.back.push(makeUnit(s, card, true));
  pushLog(s, s.activeSide, `出場：將「${cardLabel(card)}」放到後台。`);
  return s;
}

export function bloomUnit(
  state: DuelState,
  handIndex: number,
  targetInstanceId: string
): DuelState {
  if (state.phase !== 'main') return state;
  if (state.turn === 1 && state.activeSide === state.firstPlayer) return state;
  const s = cloneState(state);
  const b = s.players[s.activeSide];
  const nextCard = b.hand[handIndex];
  const found = findHolomen(b, targetInstanceId);
  if (!nextCard || !found) return state;
  if (found.unit.placedThisTurn || found.unit.bloomedThisTurn) return state;
  if (!canBloom(found.unit.card, nextCard)) return state;

  const oldName = cardLabel(found.unit.card);
  b.hand.splice(handIndex, 1);
  found.unit.stack.push(found.unit.card);
  found.unit.card = nextCard;
  found.unit.bloomedThisTurn = true;
  pushLog(
    s,
    s.activeSide,
    `綻放 (Bloom)：「${oldName}」升級為「${cardLabel(nextCard)}」（${nextCard.bloom_stage}）！`,
    'skill'
  );
  return s;
}

export function collabUnit(state: DuelState, backInstanceId: string): DuelState {
  if (state.phase !== 'main') return state;
  const s = cloneState(state);
  const b = s.players[s.activeSide];
  if (b.collab || b.collabUsedThisTurn) return state;
  const idx = b.back.findIndex((u) => u.instanceId === backInstanceId);
  if (idx < 0) return state;
  const unit = b.back.splice(idx, 1)[0];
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
  return s;
}

export function batonPass(state: DuelState, backInstanceId: string): DuelState {
  if (state.phase !== 'main') return state;
  const s = cloneState(state);
  const b = s.players[s.activeSide];
  if (!b.center || b.batonUsedThisTurn) return state;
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
  return s;
}

export function playSupportCard(
  state: DuelState,
  handIndex: number,
  targetInstanceId?: string
): DuelState {
  if (state.phase !== 'main') return state;
  const s = cloneState(state);
  const b = s.players[s.activeSide];
  const card = b.hand[handIndex];
  if (!card || card.card_type !== 'サポート') return state;

  const eff = parseSupportEffect(card);
  if (eff.isLimited && b.limitedUsedThisTurn) return state;

  if (eff.isEquipment) {
    const fallbackTarget = targetInstanceId || b.center?.instanceId || allStageUnits(b)[0]?.instanceId;
    if (!fallbackTarget) return state;
    const found = findHolomen(b, fallbackTarget);
    if (!found) return state;
    b.hand.splice(handIndex, 1);
    found.unit.attachedTools.push(card);
    if (eff.isLimited) b.limitedUsedThisTurn = true;
    pushLog(
      s,
      s.activeSide,
      `裝備支援「${cardLabel(card)}」→「${cardLabel(found.unit.card)}」（${eff.summaryZh}）`,
      'skill'
    );
    return s;
  }

  b.hand.splice(handIndex, 1);
  b.archive.push(card);
  if (eff.isLimited) b.limitedUsedThisTurn = true;

  if (eff.kind === 'mulligan_draw') {
    const ret = [...b.hand];
    b.hand = [];
    b.deck = shuffle([...b.deck, ...ret]);
    const drawN = Math.min(eff.value, b.deck.length);
    for (let i = 0; i < drawN; i++) b.hand.push(b.deck.shift()!);
    pushLog(s, s.activeSide, `發動支援「${cardLabel(card)}」：手牌洗回牌庫後抽了 ${drawN} 張！`, 'skill');
  } else if (eff.kind === 'draw') {
    const drawN = Math.min(eff.value, b.deck.length);
    for (let i = 0; i < drawN; i++) b.hand.push(b.deck.shift()!);
    pushLog(s, s.activeSide, `發動支援「${cardLabel(card)}」：抽了 ${drawN} 張牌！`, 'skill');
  } else if (eff.kind === 'search_holomen') {
    const foundNames: string[] = [];
    for (let k = 0; k < eff.value; k++) {
      const idx = b.deck.findIndex((c) => {
        if (c.card_type !== 'ホロメン') return false;
        if (!eff.searchStage || eff.searchStage === 'any') return true;
        return c.bloom_stage === eff.searchStage;
      });
      if (idx >= 0) {
        const picked = b.deck.splice(idx, 1)[0];
        b.hand.push(picked);
        foundNames.push(cardLabel(picked));
      }
    }
    b.deck = shuffle(b.deck);
    pushLog(
      s,
      s.activeSide,
      foundNames.length
        ? `發動支援「${cardLabel(card)}」：檢索到「${foundNames.join('、')}」！`
        : `發動支援「${cardLabel(card)}」：牌庫中無符合條件的成員。`,
      'skill'
    );
  } else if (eff.kind === 'heal') {
    const target = (targetInstanceId && findHolomen(b, targetInstanceId)?.unit) || b.center;
    if (target) {
      const before = target.damage;
      target.damage = Math.max(0, target.damage - eff.value);
      pushLog(
        s,
        s.activeSide,
        `發動支援「${cardLabel(card)}」：回復「${cardLabel(target.card)}」${before - target.damage} 點傷害！`,
        'skill'
      );
    }
  } else if (eff.kind === 'damage_boost') {
    b.turnDamageBonus += eff.value;
    pushLog(
      s,
      s.activeSide,
      `發動支援「${cardLabel(card)}」：本回合全場藝能技傷害 +${eff.value}！`,
      'skill'
    );
  } else {
    pushLog(
      s,
      s.activeSide,
      `打出支援「${cardLabel(card)}」（特殊效果已送入棄牌區，若需補抽/加傷可使用「沙盒輔助」）。`
    );
  }
  return s;
}

export function activateOshiSkill(state: DuelState, skillId: 'normal' | 'sp'): DuelState {
  if (state.phase !== 'main' && state.phase !== 'performance') return state;
  const s = cloneState(state);
  const b = s.players[s.activeSide];
  const skills = parseOshiSkills(b.oshi);
  const sk = skills.find((x) => x.id === skillId && !x.isPassive);
  if (!sk) return state;
  if (sk.oncePerGame && b.oshiSpUsedThisGame) return state;
  if (!sk.oncePerGame && b.oshiSkillUsedThisTurn) return state;
  if (b.holoPower.length < sk.cost) return state;

  const paid = b.holoPower.splice(0, sk.cost);
  b.archive.push(...paid);
  if (sk.oncePerGame) b.oshiSpUsedThisGame = true;
  else b.oshiSkillUsedThisTurn = true;

  if (sk.autoKind === 'draw' && b.deck.length > 0) {
    const n = Math.min(sk.autoValue || 1, b.deck.length);
    for (let i = 0; i < n; i++) b.hand.push(b.deck.shift()!);
    pushLog(s, s.activeSide, `主推技能【${sk.nameJp}】（-${sk.cost} HPwr）：抽了 ${n} 張牌！`, 'skill');
  } else if (sk.autoKind === 'damage_boost') {
    const add = sk.autoValue || 20;
    b.turnDamageBonus += add;
    pushLog(s, s.activeSide, `主推技能【${sk.nameJp}】（-${sk.cost} HPwr）：本回合藝能技傷害 +${add}！`, 'skill');
  } else if (sk.autoKind === 'heal' && b.center) {
    b.center.damage = Math.max(0, b.center.damage - (sk.autoValue || 20));
    pushLog(s, s.activeSide, `主推技能【${sk.nameJp}】（-${sk.cost} HPwr）：回復中央傷害！`, 'skill');
  } else if (sk.autoKind === 'cheer' && b.yellDeck.length > 0 && b.center) {
    const y = b.yellDeck.shift()!;
    b.center.attachedYells.push(y);
    pushLog(s, s.activeSide, `主推技能【${sk.nameJp}】（-${sk.cost} HPwr）：補充應援「${cardLabel(y)}」至中央！`, 'skill');
  } else {
    pushLog(s, s.activeSide, `發動主推技能【${sk.nameJp}】（-${sk.cost} Holo Power）！`, 'skill');
  }
  return s;
}

export function enterPerformancePhase(state: DuelState): DuelState {
  if (state.phase !== 'main') return state;
  if (state.turn === 1 && state.activeSide === state.firstPlayer) {
    // First player Turn 1 cannot attack — skip straight to end turn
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
  if (state.pendingLifeAttachSide || state.pendingCenterPromoteSide) return state;
  if (state.turn === 1 && state.activeSide === state.firstPlayer) return state;

  const s = cloneState(state);
  const atkSide = s.activeSide;
  const defSide = otherSide(atkSide);
  const atkBoard = s.players[atkSide];
  const defBoard = s.players[defSide];

  const attacker = atkSide === state.activeSide ? atkBoard[attackerSlot] : null;
  if (!attacker || attacker.rested) return state;
  const arts = parseArts(attacker.card);
  const art = arts[artIndex];
  if (!art || !canPayYellCost(attacker.attachedYells, art.cost)) return state;

  const actualTargetSlot: 'center' | 'collab' = defBoard[targetSlot]
    ? targetSlot
    : defBoard.center
      ? 'center'
      : 'collab';
  const target = defBoard[actualTargetSlot];
  if (!target) return state;

  const { total, tokkouApplied } = calculateArtDamage(
    art,
    resolveCardColor(attacker.card),
    resolveCardColor(target.card),
    atkBoard.turnDamageBonus,
    getEquipDamageBonus(attacker)
  );

  attacker.rested = true;
  target.damage += total;
  pushLog(
    s,
    atkSide,
    `「${cardLabel(attacker.card)}」使出『${art.nameJp}』攻擊「${cardLabel(target.card)}」，造成 ${total} 點傷害${tokkouApplied ? '（特攻弱點 +50！）' : ''}！`,
    'attack'
  );

  const maxHp = getEffectiveMaxHp(target);
  if (target.damage >= maxHp) {
    // Down resolution!
    atkBoard.downsScored += 1;
    pushLog(s, defSide, `「${cardLabel(target.card)}」被擊倒 (Down)！`, 'down');

    defBoard.archive.push(target.card, ...target.stack, ...target.attachedYells, ...target.attachedTools);
    if (actualTargetSlot === 'center') defBoard.center = null;
    else defBoard.collab = null;

    // Flip 1 life card
    if (defBoard.life.length > 0) {
      const lifeCard = defBoard.life.shift()!;
      if (defBoard.life.length === 0) {
        s.phase = 'gameover';
        s.winner = atkSide;
        s.winReason = `${defBoard.label} 生命值歸零！`;
        pushLog(s, 'system', `🏆 ${s.winReason} ${atkBoard.label} 獲勝！`, 'win');
        return s;
      }
      // Check if defender still has any Holomen left
      if (allStageUnits(defBoard).length === 0) {
        s.phase = 'gameover';
        s.winner = atkSide;
        s.winReason = `${defBoard.label} 場上已無成員！`;
        pushLog(s, 'system', `🏆 ${s.winReason} ${atkBoard.label} 獲勝！`, 'win');
        return s;
      }

      if (defSide === 'player') {
        s.pendingLifeAttachSide = 'player';
        s.pendingLifeCard = lifeCard;
      } else {
        // AI auto-attaches life yell to its best unit
        const pick = defBoard.center || defBoard.collab || defBoard.back[0];
        if (pick) {
          pick.attachedYells.push(lifeCard);
          pushLog(s, 'ai', `AI 將生命應援「${cardLabel(lifeCard)}」附加給「${cardLabel(pick.card)}」。`);
        }
      }
    } else {
      s.phase = 'gameover';
      s.winner = atkSide;
      s.winReason = `${defBoard.label} 生命值歸零！`;
      pushLog(s, 'system', `🏆 ${s.winReason} ${atkBoard.label} 獲勝！`, 'win');
      return s;
    }

    // Center promotion if center fell
    if (!defBoard.center) {
      if (defBoard.back.length === 0) {
        if (defBoard.collab) {
          defBoard.center = defBoard.collab;
          defBoard.collab = null;
          pushLog(s, defSide, `「${cardLabel(defBoard.center.card)}」遞補至中央舞台。`);
        } else {
          s.phase = 'gameover';
          s.winner = atkSide;
          s.winReason = `${defBoard.label} 無後台成員可遞補中央！`;
          pushLog(s, 'system', `🏆 ${s.winReason} ${atkBoard.label} 獲勝！`, 'win');
          return s;
        }
      } else if (defSide === 'player' && defBoard.back.length > 1) {
        s.pendingCenterPromoteSide = 'player';
      } else {
        // Auto-promote highest HP back unit
        defBoard.back.sort((a, b) => getEffectiveMaxHp(b) - getEffectiveMaxHp(a));
        const promoted = defBoard.back.shift()!;
        defBoard.center = promoted;
        pushLog(s, defSide, `「${cardLabel(promoted.card)}」從後台遞補至中央舞台。`);
      }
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
  s.pendingLifeAttachSide = null;
  s.pendingLifeCard = null;
  return s;
}

export function promoteToCenter(state: DuelState, backInstanceId: string): DuelState {
  if (!state.pendingCenterPromoteSide) return state;
  const s = cloneState(state);
  const side = s.pendingCenterPromoteSide!;
  const b = s.players[side];
  const idx = b.back.findIndex((u) => u.instanceId === backInstanceId);
  if (idx < 0) return state;
  const promoted = b.back.splice(idx, 1)[0];
  b.center = promoted;
  s.pendingCenterPromoteSide = null;
  pushLog(s, side, `選擇「${cardLabel(promoted.card)}」遞補上中央舞台。`);
  return s;
}

export function endTurn(state: DuelState): DuelState {
  if (state.phase === 'gameover' || state.phase === 'setup') return state;
  if (state.pendingLifeAttachSide || state.pendingCenterPromoteSide) return state;
  const s = cloneState(state);
  const cur = s.players[s.activeSide];
  // Return collab unit to back stage if space exists
  if (cur.collab) {
    if (cur.back.length < 5) {
      cur.back.push(cur.collab);
    } else {
      cur.archive.push(cur.collab.card, ...cur.collab.attachedYells, ...cur.collab.attachedTools);
    }
    cur.collab = null;
  }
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
