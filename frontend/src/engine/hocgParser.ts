import type { CardRecord } from '../types';

export interface ParsedArtBonus {
  drawCount: number;
  diceBonus: boolean;
  dicePlus: number;
  diceMinus: number;
  healSelf: number;
  cheerSelf: number;
  specialDamage: number;
}

export interface ParsedArt {
  nameJp: string;
  nameZh: string;
  cost: string[];
  damage: number;
  isPlus: boolean;
  tokkouColor: string | null;
  tokkouBonus: number;
  effectJp: string;
  effectZh: string;
  bonus: ParsedArtBonus;
}

export interface OshiSkillFilter {
  color?: string;
  tag?: string;
  cardType?: string;
  supportType?: string;
  nameSubstr?: string;
  bloomStage?: string;
  sameAsCollab?: boolean;
}

export interface ParsedOshiSkill {
  id: 'normal' | 'sp';
  nameJp: string;
  nameZh: string;
  cost: number;
  oncePerGame: boolean;
  isPassive: boolean;
  isOpeningHoloPower: number;
  effectJp: string;
  effectZh: string;
  autoKind:
    | 'draw'
    | 'look_top_pick'
    | 'search_event'
    | 'search_deck'
    | 'archive_recover'
    | 'archive_cheer'
    | 'summon_from_deck'
    | 'unrest'
    | 'damage_boost'
    | 'cheer'
    | 'heal'
    | 'heal_all'
    | 'set_opp_hp_50'
    | 'special_damage'
    | 'swap_opp_center'
    | 'swap_opp_front'
    | 'move_yell'
    | 'extra_bloom'
    | 'extra_turn'
    | 'raden_pick_paid'
    | 'reactive_guard'
    | 'signature'
    | 'custom';
  autoValue: number;
  autoTopCount: number;
  autoColorBonus?: { color: string; bonus: number };
  autoFilter?: OshiSkillFilter;
  autoTargetAll?: boolean;
  signatureKey?: string;
}

export type SupportEffectKind =
  | 'place_debut_to_back'
  | 'draw'
  | 'mulligan_draw'
  | 'draw_then_top_pick'
  | 'top_pick'
  | 'search_tag_holomen'
  | 'search_holomen'
  | 'swap_opp_center'
  | 'force_opp_collab'
  | 'dice_mikkorone'
  | 'bloom_stage'
  | 'archive_recover'
  | 'special_damage'
  | 'heal'
  | 'damage_boost'
  | 'equip'
  | 'holo_power'
  | 'move_yells_support'
  | 'cheer_and_recover_tag'
  | 'center_shield'
  | 'ririka_cost_minus_1'
  | 'noel_gyudon_recover'
  | 'archive_cheer_support'
  | 'archive_yell_to_deck'
  | 'free_switch_center'
  | 'custom';

export interface ParsedSupportEffect {
  isLimited: boolean;
  isEquipment: boolean;
  equipHpBonus: number;
  equipDmgBonus: number;
  kind: SupportEffectKind;
  value: number;
  secondaryValue: number;
  searchStage: 'Debut' | '1st' | '2nd' | 'any' | null;
  searchTag: string | null;
  unlimitedOnly: boolean;
  minHandOther: number;
  requireLifeLte: number | null;
  requireLifeLessThanOpp: boolean;
  requireEmptyOppCollab: boolean;
  requireDownedLastTurn: boolean;
  requireOwnCollab: boolean;
  requireOshiName: string | null;
  topCount: number;
  pickFilter: '1st' | 'LIMITED' | 'Debut' | 'any' | null;
  oncePerTurnByName: boolean;
  summaryZh: string;
}

export interface ParsedTriggeredEffect {
  trigger: 'bloom' | 'collab';
  kind:
    | 'draw'
    | 'look_top_pick'
    | 'cheer_from_yell'
    | 'cheer_from_archive'
    | 'holo_power'
    | 'special_damage'
    | 'heal'
    | 'damage_boost'
    | 'search_tag_support'
    | 'equip_from_deck'
    | 'draw_then_discard'
    | 'remove_opp_yell'
    | 'mirror_damage'
    | 'none';
  value: number;
  topCount: number;
  summaryZh: string;
  requireGoingSecondT1?: boolean;
  requireOshiName?: string;
  tag?: string;
  equipName?: string;
  secondaryValue?: number;
}

export interface ParsedGiftEffect {
  artDamageReduction: number;
  onArtDamagedDraw: number;
  onDownDraw: number;
  onDownTransferYells: number;
  onDownRecoverArchiveName: string | null;
  onAllyDownCheerId1: boolean;
  onKillSplash50Id1: boolean;
}

export function isHolomenCard(card: CardRecord | null | undefined): boolean {
  return Boolean(card && (card.card_type === 'ホロメン' || card.card_type === 'Buzzホロメン'));
}

export function isBuzzHolomen(card: CardRecord | null | undefined): boolean {
  return Boolean(card && card.card_type === 'Buzzホロメン');
}

const YELL_COLOR_CHARS = new Set(['白', '緑', '赤', '青', '紫', '黄', '無']);

const ART_HEADER_PLAIN_RE =
  /^([白緑赤青紫黄無◇]+)\s+(.+?)\s+(\d+)\s*([+＋±]?)(?:[（(\[]([白緑赤青紫黄])\s*[+＋]\s*(\d+)[）)\]])?$/;

const ART_HEADER_BRACKET_RE =
  /^((?:\[[白緑赤青紫黄無◇]+\])+)\s*(.+?)\s+(\d+)\s*([+＋±]?)(?:[（(\[]([白緑赤青紫黄])\s*[+＋]\s*(\d+)[）)\]])?$/;

const ZH_COLOR_PREFIX_RE = /^(?:(?:白色|綠色|紅色|藍色|紫色|黃色|沒有)[，、,\s]*)+|^(?:[白綠緑紅赤藍青紫黃黄無]{2,})(?=[^白綠緑紅赤藍青紫黃黄無])/;
const ZH_TAIL_DMG_RE = /\s*\d+\s*[+＋±]?\s*(?:[（(\[][白綠緑紅赤藍青紫黃黄][^）)\]]*[）)\]])?\s*$/;

function cleanZhArtName(line: string, fallback: string): string {
  // Remove inline effect if merged on one line (e.g. "指導應援 240（藍+50）【中央位置限定】...")
  let s = line.split(/[【\[](?:中央|連動|聯動|後台|每回合|每場)/)[0].trim();
  // Strip bracketed cost icons like [紫色][◇] or 【紫色】
  s = s.replace(/^(?:[\[【][白綠緑紅赤藍青紫黃黄無◇色]+[\]】]\s*)+/, '').trim();
  // Strip trailing damage & tokkou suffix
  s = s.replace(ZH_TAIL_DMG_RE, '').trim();
  // Strip leading auto-translated color words if name remains meaningful
  const stripped = s.replace(ZH_COLOR_PREFIX_RE, '').trim();
  if (stripped.length >= 2) s = stripped;
  return s || fallback;
}

function splitZhArtsBlocks(rawZh: string, expectedCount: number): { nameZh: string; effectZh: string }[] {
  const lines = rawZh
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length || expectedCount <= 0) return [];

  if (expectedCount === 1) {
    const first = lines[0];
    // Handle case where first line contains inline effect after tokkou/damage
    const inlineIdx = first.search(/[【\[](?:中央|連動|聯動|後台|每回合|每場)/);
    let effectZh = lines.slice(1).join('\n').trim();
    if (inlineIdx > 0) {
      const tail = first.slice(inlineIdx).trim();
      effectZh = effectZh ? `${tail}\n${effectZh}` : tail;
    }
    return [{ nameZh: cleanZhArtName(first, ''), effectZh }];
  }

  // Multi-art: detect header lines (contain damage number pattern like "30", "100+", "240（藍+50）")
  const blocks: { header: string; effLines: string[] }[] = [];
  for (const line of lines) {
    const isHeader =
      blocks.length < expectedCount &&
      /\d+\s*[+＋±]?\s*(?:[（(\[][白綠緑紅赤藍青紫黃黄]|$)/.test(line) &&
      !/^(?:如果|使用此|當|本|自己|這|從|將|擲|選擇|棄|你|※)/.test(line);
    if (isHeader || blocks.length === 0) {
      const inlineIdx = line.search(/[【\[](?:中央|連動|聯動|後台|每回合|每場)/);
      const header = inlineIdx > 0 ? line.slice(0, inlineIdx).trim() : line;
      const effLines = inlineIdx > 0 ? [line.slice(inlineIdx).trim()] : [];
      blocks.push({ header, effLines });
    } else {
      blocks[blocks.length - 1].effLines.push(line);
    }
  }

  return blocks.map((b) => ({
    nameZh: cleanZhArtName(b.header, ''),
    effectZh: b.effLines.join('\n').trim(),
  }));
}

export function resolveCardColor(card: CardRecord | null | undefined): string {
  if (!card) return '';
  if (card.color && YELL_COLOR_CHARS.has(card.color)) return card.color;
  const cid = card.card_id || '';
  const n = card.name_jp || '';
  if (cid.startsWith('hY01') || n.startsWith('白エール')) return '白';
  if (cid.startsWith('hY02') || n.startsWith('緑エール')) return '緑';
  if (cid.startsWith('hY03') || n.startsWith('赤エール')) return '赤';
  if (cid.startsWith('hY04') || n.startsWith('青エール')) return '青';
  if (cid.startsWith('hY05') || n.startsWith('紫エール')) return '紫';
  if (cid.startsWith('hY06') || n.startsWith('黄エール')) return '黄';
  return card.color || '';
}

export function normalizeCostTokens(rawCost: string): string[] {
  const bracketMatches = rawCost.match(/\[([白緑赤青紫黄無◇])\]/g);
  if (bracketMatches && bracketMatches.length > 0) {
    return bracketMatches.map((m) => {
      const ch = m[1];
      return ch === '◇' ? '無' : ch;
    });
  }
  const out: string[] = [];
  for (const ch of rawCost) {
    if (ch === '◇' || ch === '無') out.push('無');
    else if (YELL_COLOR_CHARS.has(ch)) out.push(ch);
  }
  return out;
}

function parseArtBonus(text: string): ParsedArtBonus {
  const bonus: ParsedArtBonus = {
    drawCount: 0,
    diceBonus: false,
    dicePlus: 0,
    diceMinus: 0,
    healSelf: 0,
    cheerSelf: 0,
    specialDamage: 0,
  };
  if (!text) return bonus;

  const dm = text.match(/(\d+)\s*枚引く|抽\s*(\d+)\s*張/);
  if (dm) bonus.drawCount = Math.min(3, parseInt(dm[1] || dm[2], 10) || 0);

  if (/サイコロ|擲.*骰子/.test(text)) {
    const plusM = text.match(/6(?:なら|時).*?\+\s*(\d+)/);
    const minusM = text.match(/1(?:なら|時).*?-\s*(\d+)/);
    if (plusM || minusM) {
      bonus.diceBonus = true;
      bonus.dicePlus = plusM ? parseInt(plusM[1], 10) : 50;
      bonus.diceMinus = minusM ? parseInt(minusM[1], 10) : 0;
    }
  }

  const hm = text.match(/(?:HP|ダメージを?)\s*(\d+)\s*回復|回復.*?(\d+)/);
  if (hm) bonus.healSelf = parseInt(hm[1] || hm[2], 10) || 0;

  if (/エールデッキの上から1枚をこのホロメン|吶喊牌組上方1張.*給自己|エール.*?このホロメンに送/.test(text)) {
    bonus.cheerSelf = 1;
  }

  const sdm = text.match(/特殊ダメージ\s*(\d+)|(\d+)\s*點特殊傷害/);
  if (sdm) bonus.specialDamage = parseInt(sdm[1] || sdm[2], 10) || 0;

  return bonus;
}

export function parseArts(card: CardRecord): ParsedArt[] {
  if (!isHolomenCard(card)) return [];
  const rawJp = (card.arts_jp || '').trim();
  const rawZhLines = (card.translation?.arts_zh || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const arts: ParsedArt[] = [];
  if (rawJp) {
    const lines = rawJp
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    let current: ParsedArt | null = null;
    for (const line of lines) {
      const m = line.match(ART_HEADER_BRACKET_RE) || line.match(ART_HEADER_PLAIN_RE);
      if (m) {
        if (current) arts.push(current);
        const cost = normalizeCostTokens(m[1]);
        const nameJp = m[2].trim();
        const damage = parseInt(m[3], 10) || 0;
        const isPlus = Boolean(m[4]);
        const tokkouColor = m[5] || null;
        const tokkouBonus = m[6] ? parseInt(m[6], 10) || 50 : 0;
        current = {
          nameJp,
          nameZh: nameJp,
          cost: cost.length ? cost : ['無'],
          damage,
          isPlus,
          tokkouColor,
          tokkouBonus,
          effectJp: '',
          effectZh: '',
          bonus: {
            drawCount: 0,
            diceBonus: false,
            dicePlus: 0,
            diceMinus: 0,
            healSelf: 0,
            cheerSelf: 0,
            specialDamage: 0,
          },
        };
      } else if (current) {
        current.effectJp = current.effectJp ? `${current.effectJp}\n${line}` : line;
      }
    }
    if (current) arts.push(current);
  }

  // Pair Zh translation blocks (name + effect per art)
  if (arts.length > 0 && card.translation?.arts_zh) {
    const zhBlocks = splitZhArtsBlocks(card.translation.arts_zh, arts.length);
    if (zhBlocks.length > 0) {
      arts.forEach((a, i) => {
        const blk = zhBlocks[i];
        if (!blk) return;
        if (blk.nameZh) a.nameZh = blk.nameZh;
        if (blk.effectZh) a.effectZh = blk.effectZh;
      });
    }
  }

  // Fill bonuses from both JP and ZH text
  for (const a of arts) {
    a.bonus = parseArtBonus(`${a.effectJp}\n${a.effectZh}`);
  }

  if (arts.length === 0) {
    return [
      {
        nameJp: 'アーツ',
        nameZh: '基礎藝能技',
        cost: ['無'],
        damage: 30,
        isPlus: false,
        tokkouColor: null,
        tokkouBonus: 0,
        effectJp: rawJp,
        effectZh: card.translation?.arts_zh || '',
        bonus: parseArtBonus(`${rawJp}\n${card.translation?.arts_zh || ''}`),
      },
    ];
  }

  return arts;
}

export function parseBatonPassCost(card: CardRecord): number {
  const raw = (card.baton_pass || '').trim();
  if (!raw || raw === '-' || raw === '—' || raw === '0') return 0;
  const symbols = raw.match(/[無◇白緑赤青紫黄]/g);
  if (symbols && symbols.length > 0) return symbols.length;
  const num = raw.match(/\d+/);
  if (num) return Math.min(4, parseInt(num[0], 10));
  return 1;
}

function parseOshiFilterFromText(text: string): OshiSkillFilter | undefined {
  const f: OshiSkillFilter = {};
  const colM = text.match(/([白緑赤青紫黄])(?:ホロメン|エール)/);
  if (colM) f.color = colM[1];
  const tagM = text.match(/#([^\sを持つに、。]+)/);
  if (tagM) f.tag = tagM[1].trim();
  if (/自分のコラボホロメンと同じカード名/.test(text)) f.sameAsCollab = true;
  const nameInBracketsM = text.match(/カード名に「([^」]+)」/);
  if (nameInBracketsM) {
    f.nameSubstr = nameInBracketsM[1];
  } else {
    const memberM = text.match(/〈([^〉]+)〉/);
    if (memberM) f.nameSubstr = memberM[1];
  }
  if (/2nd(?:ホロメン)?/.test(text)) f.bloomStage = '2nd';
  else if (/1st(?:ホロメン)?/.test(text)) f.bloomStage = '1st';
  else if (/Debut(?:ホロメン)?/.test(text)) f.bloomStage = 'Debut';

  if (/マスコット/.test(text)) {
    f.cardType = 'サポート';
    f.supportType = 'マスコット';
  } else if (/ファン/.test(text)) {
    f.cardType = 'サポート';
    f.supportType = 'ファン';
  } else if (/ツール/.test(text)) {
    f.cardType = 'サポート';
    f.supportType = 'ツール';
  } else if (/アイテム/.test(text)) {
    f.cardType = 'サポート';
    f.supportType = 'アイテム';
  } else if (/サポート/.test(text)) {
    f.cardType = 'サポート';
  } else if (/ホロメン/.test(text)) {
    f.cardType = 'ホロメン';
  }

  return Object.keys(f).length > 0 ? f : undefined;
}

const SIGNATURE_OSHI_SKILLS: Record<
  string,
  Pick<
    ParsedOshiSkill,
    'autoKind' | 'autoValue' | 'autoTopCount' | 'autoFilter' | 'autoTargetAll' | 'signatureKey'
  >
> = {
  'hSD21-001:normal': { autoKind: 'signature', signatureKey: 'mela_boost', autoValue: 10, autoTopCount: 0 },
  'hBP10-004:normal': { autoKind: 'raden_pick_paid', autoValue: 1, autoTopCount: 0 },
  'hBP07-003:sp': { autoKind: 'signature', signatureKey: 'mio_sp', autoValue: 50, autoTopCount: 6 },
  'hBP07-005:sp': { autoKind: 'extra_turn', autoValue: 1, autoTopCount: 0 },
  'hBP09-003:normal': { autoKind: 'signature', signatureKey: 'noel_gyudon', autoValue: 2, autoTopCount: 0 },
  'hBP06-003:sp': { autoKind: 'signature', signatureKey: 'iroha_sp', autoValue: 10, autoTopCount: 0 },
  'hBP09-001:normal': { autoKind: 'signature', signatureKey: 'subaru_police', autoValue: 1, autoTopCount: 0 },
  'hBP10-002:normal': { autoKind: 'signature', signatureKey: 'risu_normal', autoValue: 50, autoTopCount: 0 },
  'hBP01-008:sp': {
    autoKind: 'archive_cheer',
    autoValue: 5,
    autoTopCount: 0,
    autoFilter: { tag: 'ID' },
  },
  'hBP03-006:normal': {
    autoKind: 'unrest',
    autoValue: 1,
    autoTopCount: 0,
    autoFilter: { nameSubstr: '戌神ころね' },
  },
  'hSD20-001:normal': { autoKind: 'signature', signatureKey: 'kyoko_normal', autoValue: 10, autoTopCount: 0 },
  'hBP09-005:normal': { autoKind: 'signature', signatureKey: 'towa_normal', autoValue: 1, autoTopCount: 0 },
  'hBP07-007:normal': {
    autoKind: 'archive_cheer',
    autoValue: 1,
    autoTopCount: 0,
    autoTargetAll: true,
    autoFilter: { tag: '5期生', bloomStage: '2nd' },
  },
  'hBP07-007:sp': {
    autoKind: 'summon_from_deck',
    autoValue: 4,
    autoTopCount: 0,
    autoFilter: { cardType: 'ホロメン', bloomStage: 'Debut', nameSubstr: '桃鈴ねね' },
  },
  'hBP02-003:normal': {
    autoKind: 'extra_bloom',
    autoValue: 1,
    autoTopCount: 0,
    autoFilter: { tag: '3期生' },
  },
  'hBP02-003:sp': { autoKind: 'signature', signatureKey: 'marine_sp', autoValue: 50, autoTopCount: 0 },
  'hBP01-007:sp': { autoKind: 'signature', signatureKey: 'suisei_sp', autoValue: 1, autoTopCount: 0 },
  'hBP01-006:sp': { autoKind: 'signature', signatureKey: 'kiara_sp', autoValue: 1, autoTopCount: 0 },
  'hBP08-007:sp': { autoKind: 'signature', signatureKey: 'kanade_sp', autoValue: 3, autoTopCount: 0 },
  'hSD13-002:normal': { autoKind: 'swap_opp_front', autoValue: 1, autoTopCount: 0 },
  'hSD13-002:sp': { autoKind: 'signature', signatureKey: 'gigi_sp', autoValue: 2, autoTopCount: 0 },
  'hBP02-006:normal': { autoKind: 'signature', signatureKey: 'ollie_zombie', autoValue: 1, autoTopCount: 0 },
  'hBP08-002:normal': { autoKind: 'signature', signatureKey: 'cecilia_spin', autoValue: 2, autoTopCount: 0 },
  'hBP08-003:normal': { autoKind: 'signature', signatureKey: 'fuwamoco_normal', autoValue: 1, autoTopCount: 0 },
  'hBP06-008:normal': { autoKind: 'signature', signatureKey: 'matsuri_normal', autoValue: 1, autoTopCount: 0 },
  'hBP06-008:sp': { autoKind: 'signature', signatureKey: 'matsuri_sp', autoValue: 2, autoTopCount: 0 },
  'hBP02-007:normal': { autoKind: 'signature', signatureKey: 'calli_normal', autoValue: 2, autoTopCount: 0 },
  'hBP02-007:sp': { autoKind: 'signature', signatureKey: 'calli_sp', autoValue: 1, autoTopCount: 0 },
  'hBP03-001:sp': { autoKind: 'signature', signatureKey: 'luna_sp', autoValue: 4, autoTopCount: 0 },
  'hBP04-007:normal': { autoKind: 'signature', signatureKey: 'anya_normal', autoValue: 1, autoTopCount: 0 },
  'hBP01-003:normal': { autoKind: 'signature', signatureKey: 'aki_normal', autoValue: 1, autoTopCount: 0 },
  'hBP01-003:sp': { autoKind: 'heal', autoValue: 999, autoTopCount: 0 },
  'hBP03-003:normal': { autoKind: 'signature', signatureKey: 'miko_normal', autoValue: 1, autoTopCount: 0 },
  'hBP03-003:sp': { autoKind: 'signature', signatureKey: 'miko_sp', autoValue: 5, autoTopCount: 0 },
  'hBP04-005:sp': { autoKind: 'signature', signatureKey: 'laplus_sp', autoValue: 1, autoTopCount: 0 },
  'hBP05-006:sp': { autoKind: 'signature', signatureKey: 'nerissa_sp', autoValue: 1, autoTopCount: 0 },
  'hBP08-004:sp': { autoKind: 'signature', signatureKey: 'su_sp', autoValue: 1, autoTopCount: 0 },
  'hSD13-001:sp': { autoKind: 'signature', signatureKey: 'elizabeth_sp', autoValue: 5, autoTopCount: 0 },
  'hBP05-007:normal': { autoKind: 'signature', signatureKey: 'flare_normal', autoValue: 1, autoTopCount: 0 },
};

function detectOshiEffect(
  text: string,
  cardId = '',
  skillId: 'normal' | 'sp' = 'normal'
): Pick<
  ParsedOshiSkill,
  | 'autoKind'
  | 'autoValue'
  | 'autoTopCount'
  | 'isOpeningHoloPower'
  | 'autoColorBonus'
  | 'autoFilter'
  | 'autoTargetAll'
  | 'signatureKey'
> {
  let isOpeningHoloPower = 0;
  const openHp = text.match(
    /ゲーム開始(?:時|前)に.*?(\d+)\s*枚をホロパワー|遊戲開始(?:時|前).*?(\d+)\s*張.*?Holo\s*Power/i
  );
  if (openHp) {
    isOpeningHoloPower = parseInt(openHp[1] || openHp[2], 10) || 0;
  }

  // Exact card-ID signature overrides (prevents loose regex misparses)
  const sigKey = `${cardId}:${skillId}`;
  if (cardId && SIGNATURE_OSHI_SKILLS[sigKey]) {
    return { ...SIGNATURE_OSHI_SKILLS[sigKey], isOpeningHoloPower };
  }

  // Swap opponent center & back (e.g. ときのそら SP)
  if (/相手のセンターホロメンとバックホロメン1人を交代|對手的中心成員與1位後台成員進行替換/.test(text)) {
    const dm = text.match(/アーツ\+\s*(\d+)|藝能傷害\+\s*(\d+)/);
    return {
      autoKind: 'swap_opp_center',
      autoValue: dm ? parseInt(dm[1] || dm[2], 10) : 0,
      autoTopCount: 0,
      isOpeningHoloPower,
    };
  }

  // Swap opponent center & collab
  if (/相手のセンターポジションとコラボポジションのホロメンを入れ替える/.test(text)) {
    return {
      autoKind: 'swap_opp_front',
      autoValue: 1,
      autoTopCount: 0,
      isOpeningHoloPower,
    };
  }

  // Force opponent center HP to 50 (e.g. 天音かなた)
  if (/HP(?:が|を|残|剩).*?50/.test(text) && /センター|中心/.test(text)) {
    return {
      autoKind: 'set_opp_hp_50',
      autoValue: 50,
      autoTopCount: 0,
      isOpeningHoloPower,
    };
  }

  // Reactive damage reduction (クイックガード / 文明の守護者 / メンタル！フィジカル！パッション！ / 助手くん)
  const guardM = text.match(/相手のターンで.*?受けるダメージ\s*-\s*(\d+)/);
  if (guardM) {
    return {
      autoKind: 'reactive_guard',
      autoValue: parseInt(guardM[1], 10) || 20,
      autoTopCount: 0,
      isOpeningHoloPower,
    };
  }

  // Unrest rested unit
  if (/お休みしている.*?アクティブにする/.test(text)) {
    return {
      autoKind: 'unrest',
      autoValue: 1,
      autoTopCount: 0,
      autoFilter: parseOshiFilterFromText(text),
      isOpeningHoloPower,
    };
  }

  // Move yell between own holomen (e.g. ときのそら)
  if (/エール1枚を.*?付け替え|吶喊卡.*?轉移/.test(text)) {
    return {
      autoKind: 'move_yell',
      autoValue: 1,
      autoTopCount: 0,
      isOpeningHoloPower,
    };
  }

  // Heal all holomen (e.g. 大神ミオ SP)
  if (/全員.*?HP\s*(\d+)\s*回復|所有的成員HP回復\s*(\d+)/.test(text)) {
    const hm = text.match(/HP\s*(\d+)\s*回復|HP回復\s*(\d+)/);
    return {
      autoKind: 'heal_all',
      autoValue: hm ? parseInt(hm[1] || hm[2], 10) : 50,
      autoTopCount: 0,
      isOpeningHoloPower,
    };
  }

  // Look top N pick M (e.g. 大神ミオ normal / SP)
  const topM = text.match(/デッキの上から\s*(\d+)\s*枚を見.*?(\d+)\s*枚.*?手札|牌組上方的\s*(\d+)\s*張牌.*?其中的\s*(\d+)\s*張.*?手牌/);
  if (topM) {
    return {
      autoKind: 'look_top_pick',
      autoValue: parseInt(topM[2] || topM[4], 10) || 1,
      autoTopCount: parseInt(topM[1] || topM[3], 10) || 2,
      isOpeningHoloPower,
    };
  }

  // Search event from deck (e.g. AZKi)
  if (/イベント(?:を|1枚).*?手札|展示\s*1\s*張活動並加入手牌/.test(text)) {
    return {
      autoKind: 'search_event',
      autoValue: 1,
      autoTopCount: 0,
      isOpeningHoloPower,
    };
  }

  // Archive yell recovery (covers AZKi SP, Niko, Raden BP04, Botan BP03, Subaru SD19 SP, Anya SP, etc.)
  const archCheerM = text.match(/自分のアーカイブのエール(?:(?:\d+[~〜～])?(\d+)枚)?を/);
  if (archCheerM) {
    const maxCount = archCheerM[1]
      ? Math.min(5, parseInt(archCheerM[1], 10) || 1)
      : text.includes('好きな枚数')
        ? 5
        : 1;
    return {
      autoKind: 'archive_cheer',
      autoValue: maxCount,
      autoTopCount: 0,
      autoTargetAll: /全員に1枚ずつ/.test(text),
      autoFilter: parseOshiFilterFromText(text),
      isOpeningHoloPower,
    };
  }

  // Archive holomen recovery (Kiara BP01, Ayame/Marine/Kiara SD SP, Subaru SD19)
  const archRecM = text.match(/自分のアーカイブの([白緑赤青紫黄])?ホロメン(\d+)枚を手札に戻す/);
  if (archRecM) {
    return {
      autoKind: 'archive_recover',
      autoValue: parseInt(archRecM[2], 10) || 1,
      autoTopCount: 0,
      autoFilter: {
        cardType: 'ホロメン',
        ...(archRecM[1] ? { color: archRecM[1] } : {}),
      },
      isOpeningHoloPower,
    };
  }

  // Search deck to hand (covers ALL 67 Birthday Gift SP skills + tag/support/name searches!)
  const searchDeckM = text.match(/自分のデッキから、(.+?)を公開し、手札に加える/);
  if (searchDeckM) {
    const clause = searchDeckM[1];
    const cntM = clause.match(/(?:\d+[~〜～])?(\d+)\s*枚/);
    const count = cntM ? Math.min(4, parseInt(cntM[1], 10) || 1) : 1;
    return {
      autoKind: 'search_deck',
      autoValue: count,
      autoTopCount: 0,
      autoFilter: parseOshiFilterFromText(clause),
      isOpeningHoloPower,
    };
  }

  // Cheer from yell deck (e.g. ムーナ SP, 風真いろは)
  if (/エールデッキから.*?エール\s*(\d+)(?:[~〜～](\d+))?枚|吶喊牌組.*?(\d+)(?:[~〜～](\d+))?張/.test(text)) {
    const cm = text.match(/エール\s*(?:\d+[~〜～])?(\d+)\s*枚|吶喊卡\s*(?:\d+[~〜～])?(\d+)\s*張/);
    return {
      autoKind: 'cheer',
      autoValue: Math.min(3, cm ? parseInt(cm[1] || cm[2], 10) || 1 : 1),
      autoTopCount: 0,
      isOpeningHoloPower,
    };
  }
  if (/エールデッキの上から1枚|吶喊牌組上方的1張/.test(text)) {
    return { autoKind: 'cheer', autoValue: 1, autoTopCount: 0, isOpeningHoloPower };
  }

  // Special damage (e.g. ムーナ)
  const sdm = text.match(/特殊ダメージ\s*(\d+)|(\d+)\s*點特殊傷害/);
  if (sdm) {
    return {
      autoKind: 'special_damage',
      autoValue: parseInt(sdm[1] || sdm[2], 10) || 20,
      autoTopCount: 0,
      isOpeningHoloPower,
    };
  }

  // Draw
  const drawMatch = text.match(/(\d+)\s*枚引く|抽\s*(\d+)\s*張/);
  if (drawMatch) {
    return {
      autoKind: 'draw',
      autoValue: parseInt(drawMatch[1] || drawMatch[2], 10) || 1,
      autoTopCount: 0,
      isOpeningHoloPower,
    };
  }

  // Damage boost (e.g. 天音かなた SP +50/+50 white, 角巻わため +100)
  const dmgMatch = text.match(/(?:アーツ|ダメージ|藝能傷害).*?[+＋]\s*(\d+)/);
  if (dmgMatch) {
    let colorBonus: { color: string; bonus: number } | undefined;
    const furtherM = text.match(/白.*?さらに.*?[+＋]\s*(\d+)|白色時.*?再[+＋]\s*(\d+)/);
    if (furtherM) colorBonus = { color: '白', bonus: parseInt(furtherM[1] || furtherM[2], 10) || 50 };
    return {
      autoKind: 'damage_boost',
      autoValue: parseInt(dmgMatch[1], 10) || 50,
      autoTopCount: 0,
      isOpeningHoloPower,
      autoColorBonus: colorBonus,
    };
  }

  const healMatch = text.match(/ダメージを?\s*(\d+)\s*回復|回復.*?(\d+)/);
  if (healMatch) {
    return {
      autoKind: 'heal',
      autoValue: parseInt(healMatch[1] || healMatch[2], 10) || 20,
      autoTopCount: 0,
      isOpeningHoloPower,
    };
  }

  return { autoKind: 'custom', autoValue: 0, autoTopCount: 0, isOpeningHoloPower };
}

function parseSingleOshiBlock(
  rawJp: string,
  rawZh: string,
  defaultId: 'normal' | 'sp',
  cardId = ''
): ParsedOshiSkill[] {
  const sourceText = rawJp.trim() || rawZh.trim();
  if (!sourceText) return [];
  const lines = sourceText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const skills: ParsedOshiSkill[] = [];
  let current: ParsedOshiSkill | null = null;

  for (const line of lines) {
    const powerMatch = line.match(
      /^\[?(?:ホロパワー|Holo\s*Power)\s*[:：]\s*-?(\d+)\]?\s*(.*)$/i
    );
    const passiveMatch = !powerMatch && line.match(/^(?:推しステージスキル|主推舞台技能)\s*(.*)$/);
    if (powerMatch) {
      if (current) skills.push(current);
      const cost = parseInt(powerMatch[1], 10) || 0;
      const rest = (powerMatch[2] || '').trim();
      const isSpLine = defaultId === 'sp' || /\[ゲームに1回\]|［ゲームに1回］|\[每場比賽一次\]|\bSP\b/.test(rest);
      const splitIdx = rest.indexOf('[');
      const nameJp = (splitIdx > 0 ? rest.slice(0, splitIdx) : rest) || (isSpLine ? 'SP推しスキル' : '推しスキル');
      const bodyInline = splitIdx > 0 ? rest.slice(splitIdx) : '';
      current = {
        id: isSpLine ? 'sp' : defaultId,
        nameJp: nameJp.trim(),
        nameZh: nameJp.trim(),
        cost,
        oncePerGame: isSpLine,
        isPassive: false,
        isOpeningHoloPower: 0,
        effectJp: bodyInline,
        effectZh: rawZh,
        autoKind: 'custom',
        autoValue: 0,
        autoTopCount: 0,
      };
    } else if (passiveMatch) {
      if (current) skills.push(current);
      current = {
        id: defaultId,
        nameJp: (passiveMatch[1] || '推しステージスキル').trim(),
        nameZh: (passiveMatch[1] || '推し舞台技能').trim(),
        cost: 0,
        oncePerGame: false,
        isPassive: true,
        isOpeningHoloPower: 0,
        effectJp: '',
        effectZh: rawZh,
        autoKind: 'custom',
        autoValue: 0,
        autoTopCount: 0,
      };
    } else if (current) {
      current.effectJp = current.effectJp ? `${current.effectJp}\n${line}` : line;
      if (/\[ゲームに1回\]|［ゲームに1回］|\[每場比賽一次\]|\[每場遊戲1次\]/.test(line)) {
        current.oncePerGame = true;
      }
    } else {
      current = {
        id: defaultId,
        nameJp: defaultId === 'sp' ? 'SP推しスキル' : '推しスキル',
        nameZh: defaultId === 'sp' ? 'SP 主推技能' : '主推技能',
        cost: defaultId === 'sp' ? 3 : 2,
        oncePerGame: defaultId === 'sp',
        isPassive: false,
        isOpeningHoloPower: 0,
        effectJp: line,
        effectZh: rawZh,
        autoKind: 'custom',
        autoValue: 0,
        autoTopCount: 0,
      };
    }
  }
  if (current) skills.push(current);

  const zhLines = rawZh
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const zhHeaderName = (zhLine: string): string =>
    zhLine
      .replace(/^\[?(?:ホロパワー|Holo\s*Power)\s*[:：]\s*-?\d+\]?\s*/i, '')
      .replace(/^(?:SP|推しステージスキル|主推舞台技能)\s*/i, '')
      .split('[')[0]
      .trim();

  // Extract Chinese skill titles/bodies to pair with parsed JP skills
  const zhBlocks: { name: string; body: string }[] = [];
  for (const zl of zhLines) {
    if (
      /^\[?(?:ホロパワー|Holo\s*Power)\s*[:：]/i.test(zl) ||
      /^(?:推しステージスキル|主推舞台技能)/.test(zl)
    ) {
      zhBlocks.push({ name: zhHeaderName(zl), body: '' });
    } else if (zhBlocks.length > 0) {
      zhBlocks[zhBlocks.length - 1].body = zhBlocks[zhBlocks.length - 1].body
        ? `${zhBlocks[zhBlocks.length - 1].body}\n${zl}`
        : zl;
    } else {
      zhBlocks.push({ name: '', body: zl });
    }
  }

  for (let i = 0; i < skills.length; i++) {
    const sk = skills[i];
    const zb = zhBlocks[i] || (skills.length === 1 ? zhBlocks[0] : undefined);
    if (zb) {
      if (zb.name) sk.nameZh = zb.name;
      if (zb.body) sk.effectZh = zb.body;
    }
    const det = detectOshiEffect(`${sk.nameJp}\n${sk.effectJp}\n${sk.effectZh}`, cardId, sk.id);
    sk.autoKind = det.autoKind;
    sk.autoValue = det.autoValue;
    sk.autoTopCount = det.autoTopCount;
    sk.isOpeningHoloPower = det.isOpeningHoloPower;
    sk.autoColorBonus = det.autoColorBonus;
    sk.autoFilter = det.autoFilter;
    sk.autoTargetAll = det.autoTargetAll;
    sk.signatureKey = det.signatureKey;
  }
  return skills;
}

export function parseOshiSkills(oshi: CardRecord | null): ParsedOshiSkill[] {
  if (!oshi) return [];
  const cid = oshi.card_id || '';
  const normal = parseSingleOshiBlock(
    oshi.oshi_skill_jp || '',
    oshi.translation?.oshi_skill_zh || '',
    'normal',
    cid
  );
  const sp = parseSingleOshiBlock(
    oshi.oshi_sp_skill_jp || '',
    oshi.translation?.oshi_sp_skill_zh || '',
    'sp',
    cid
  );
  return [...normal, ...sp];
}

export function parseSupportEffect(card: CardRecord): ParsedSupportEffect {
  const st = card.support_type || '';
  const nameJp = card.name_jp || '';
  const textJp = `${card.text_jp || ''}\n${card.effect_jp || ''}`.trim();
  const textZh = `${card.translation?.text_zh || ''}\n${card.translation?.effect_zh || ''}`.trim();
  const combined = `${textJp}\n${textZh}`;

  const isLimited =
    /LIMITED/i.test(st) ||
    /LIMITED\s*[:：]/i.test(combined) ||
    /每個回合只能使用一張/.test(textZh);
  const isEquipment = /ツール|マスコット|ファン/.test(st);
  const oncePerTurnByName = /ターンに1回しか使えない|每個回合只能使用一次/.test(combined);

  const base: ParsedSupportEffect = {
    isLimited,
    isEquipment,
    equipHpBonus: 0,
    equipDmgBonus: 0,
    kind: 'custom',
    value: 0,
    secondaryValue: 0,
    searchStage: null,
    searchTag: null,
    unlimitedOnly: false,
    minHandOther: 0,
    requireLifeLte: null,
    requireLifeLessThanOpp: false,
    requireEmptyOppCollab: false,
    requireDownedLastTurn: false,
    requireOwnCollab: false,
    requireOshiName: null,
    topCount: 0,
    pickFilter: null,
    oncePerTurnByName,
    summaryZh: '特殊效果（可依卡面說明搭配沙盒輔助執行）',
  };

  // --- Life / Hand / Oshi / Stage preconditions ---
  const lifeLteM = combined.match(/ライフが(\d+)以下|生命值在(\d+)以下/);
  if (lifeLteM) base.requireLifeLte = parseInt(lifeLteM[1] || lifeLteM[2], 10);
  if (/ライフが相手より少|生命值比對手少/.test(combined)) base.requireLifeLessThanOpp = true;
  if (/手札が1枚以上|不包含這張牌，自己的手牌在1張以上/.test(combined)) base.minHandOther = 1;
  if (/前の相手のターンに自分のホロメンがダウンしていなければ使えない/.test(combined)) {
    base.requireDownedLastTurn = true;
  }
  if (/自分のコラボホロメンがいる時にしか使えない/.test(combined)) {
    base.requireOwnCollab = true;
  }
  const oshiReqM =
    combined.match(/自分の推しホロメンが〈([^〉]+)〉でなければ使えない/) ||
    combined.match(/自分の推しホロメンが〈([^〉]+)〉で、/);
  if (oshiReqM) base.requireOshiName = oshiReqM[1];

  // --- Equipment (Tool / Mascot / Fan) ---
  if (isEquipment) {
    const hpMatch = combined.match(/HP\s*[+＋]\s*(\d+)/i);
    const dmgMatch = combined.match(/(?:アーツ|ダメージ|傷害).*?[+＋]\s*(\d+)/);
    const equipHpBonus = hpMatch
      ? parseInt(hpMatch[1], 10)
      : /マスコット|ツール/.test(st)
        ? 20
        : 0;
    const equipDmgBonus = dmgMatch
      ? parseInt(dmgMatch[1], 10)
      : /ファン/.test(st)
        ? 10
        : 0;
    return {
      ...base,
      equipHpBonus,
      equipDmgBonus,
      kind: 'equip',
      value: equipDmgBonus || equipHpBonus,
      summaryZh:
        `裝備加成：${equipHpBonus ? `HP+${equipHpBonus} ` : ''}${equipDmgBonus ? `傷害+${equipDmgBonus}` : ''}`.trim() ||
        '裝備至場上成員',
    };
  }

  // --- Specific High-Frequency Meta Staples ---
  if (card.card_id === 'hBP01-104' || nameJp === 'ふつうのパソコン') {
    return {
      ...base,
      kind: 'place_debut_to_back',
      value: 1,
      searchStage: 'Debut',
      summaryZh: '從牌庫選 1 張 Debut 成員直接放到後台並洗牌',
    };
  }
  if (card.card_id === 'hBP10-094' || nameJp === '儒烏風亭らでんの美術館巡り') {
    return {
      ...base,
      kind: 'holo_power',
      value: 1,
      requireOshiName: '儒烏風亭らでん',
      oncePerTurnByName: true,
      summaryZh: '牌庫頂 1 張置入 Holo Power（每回合同名限 1 次）',
    };
  }
  if (card.card_id === 'hBP09-093' || nameJp === '応援するホロリス') {
    return {
      ...base,
      kind: 'move_yells_support',
      value: 1,
      summaryZh: '轉移場上 1 張應援；若已有 4 位以上成員帶應援，再從棄牌區補 1 應援',
    };
  }
  if (card.card_id === 'hBP06-089' || nameJp === 'ドローイングストリーム') {
    return {
      ...base,
      isLimited: true,
      kind: 'cheer_and_recover_tag',
      searchTag: '絵',
      value: 1,
      summaryZh: '從應援牌組補 1 應援給 #絵 成員，並從棄牌區撿 1 張 #絵 成員',
    };
  }
  if (card.card_id === 'hBP08-094' || nameJp === 'パパは仕事を辞める') {
    return {
      ...base,
      isLimited: true,
      requireOwnCollab: true,
      kind: 'center_shield',
      value: 300,
      summaryZh: '下次對手回合我方中央首次受到的藝能技傷害 -300',
    };
  }
  if (card.card_id === 'hBP04-091' || nameJp === '限界飯') {
    return {
      ...base,
      kind: 'ririka_cost_minus_1',
      oncePerTurnByName: true,
      summaryZh: '本回合一條莉莉華藝能技無色費用 -1（同名每回合限 1 次）',
    };
  }
  if (card.card_id === 'hBP09-103' || nameJp === '変な動き') {
    return {
      ...base,
      isLimited: true,
      requireOshiName: '白銀ノエル',
      kind: 'noel_gyudon_recover',
      summaryZh: '從棄牌區各撿回 1 張〈白銀諾艾爾〉與〈牛丼〉',
    };
  }
  if (card.card_id === 'hEB01-031' || nameJp === '水遊び') {
    return {
      ...base,
      kind: 'archive_cheer_support',
      searchTag: 'サマー',
      value: 1,
      summaryZh: '從棄牌區補 1 張應援給 #サマー 成員',
    };
  }
  if (card.card_id === 'hBP09-099' || nameJp === 'スピード違反') {
    return {
      ...base,
      requireOshiName: '大空スバル',
      kind: 'archive_cheer_support',
      value: 2,
      summaryZh: '從棄牌區補 2 張應援給我方 1 位成員',
    };
  }
  if (card.card_id === 'hBP01-107' || nameJp === 'アンコール') {
    return {
      ...base,
      kind: 'archive_yell_to_deck',
      value: 3,
      summaryZh: '將棄牌區最多 3 張應援洗回應援牌組',
    };
  }
  if (card.card_id === 'hBP01-106' || nameJp === 'あとは任せた！') {
    return {
      ...base,
      kind: 'free_switch_center',
      summaryZh: '免費用將中央成員與後台未休息成員互換',
    };
  }
  if (card.card_id === 'hBP05-074' || nameJp === 'フレンドリーパソコン') {
    return {
      ...base,
      kind: 'place_debut_to_back',
      value: 2,
      searchStage: 'Debut',
      unlimitedOnly: true,
      summaryZh: '從牌庫選 1~2 張無張數限制 Debut 放到後台（選 2 張則放 1 張手牌至牌庫底）',
    };
  }
  if (card.card_id === 'hSD01-016' || card.card_id === 'hSD14-010' || nameJp === '春先のどか' || nameJp === 'holoAN') {
    return {
      ...base,
      isLimited: true,
      kind: 'draw',
      value: 3,
      summaryZh: '抽 3 張牌',
    };
  }
  if (card.card_id === 'hSD01-017' || nameJp === 'マネちゃん') {
    return {
      ...base,
      isLimited: true,
      minHandOther: 1,
      kind: 'mulligan_draw',
      value: 5,
      summaryZh: '（除這張外需手牌≥1）手牌全部洗回牌庫後抽 5 張',
    };
  }
  if (card.card_id === 'hBP07-094' || nameJp === 'ギリわるロボ') {
    return {
      ...base,
      isLimited: true,
      kind: 'mulligan_draw',
      value: 4,
      secondaryValue: 3, // life <= 3 => both players mulligan & draw 4
      summaryZh: '手牌全部洗回抽 4 張（自己生命≤3 時雙方皆洗回抽 4）',
    };
  }
  if (card.card_id === 'hBP05-080' || nameJp === 'SorAZセレブレーション') {
    return {
      ...base,
      isLimited: true,
      kind: 'draw_then_top_pick',
      value: 2,
      topCount: 5,
      pickFilter: '1st',
      secondaryValue: 1,
      summaryZh: '抽 2 張，再看牌庫頂 5 張選 1 張 1st 成員入手',
    };
  }
  if (card.card_id === 'hSD01-018' || nameJp === 'サブパソコン') {
    return {
      ...base,
      kind: 'top_pick',
      value: 1,
      topCount: 5,
      pickFilter: 'LIMITED',
      summaryZh: '看牌庫頂 5 張，選 1 張 LIMITED 支援卡入手',
    };
  }
  if (card.card_id === 'hBP03-090' || nameJp === 'ホロライブ言えるかな？') {
    return {
      ...base,
      kind: 'top_pick',
      value: 4,
      topCount: 4,
      pickFilter: 'Debut',
      summaryZh: '看牌庫頂 4 張，選任意張 Debut 成員入手',
    };
  }
  if (card.card_id === 'hBP01-108' || nameJp === 'じゃあ敵だね') {
    return {
      ...base,
      isLimited: true,
      kind: 'swap_opp_center',
      value: 1,
      summaryZh: '選擇對手 1 位後台成員與對手中央成員互換',
    };
  }
  if (card.card_id === 'hBP03-088' || nameJp === '凸待ち') {
    return {
      ...base,
      isLimited: true,
      requireLifeLessThanOpp: true,
      requireEmptyOppCollab: true,
      kind: 'force_opp_collab',
      value: 1,
      summaryZh: '（生命比對手少＆對手無連動）強制對手 1 位後台移至連動區',
    };
  }
  if (card.card_id === 'hBP02-084' || nameJp === 'みっころね24') {
    return {
      ...base,
      isLimited: true,
      kind: 'dice_mikkorone',
      value: 2,
      summaryZh: '抽 2 張並擲骰：3/5/6 檢索 1 張 Debut 入手，2/4 再抽 1 張',
    };
  }
  if (card.card_id === 'hBP06-090' || nameJp === 'ブルームステージ') {
    return {
      ...base,
      isLimited: true,
      kind: 'bloom_stage',
      value: 2,
      summaryZh: '抽 2 張；生命≤4 時允許本回合從 Debut 綻放為 1st 的 1 位成員再綻放',
    };
  }

  // --- Generic Pattern Matching (JP + ZH combined) ---

  // 1. Place Debut from deck to stage (other PC cards)
  if (
    /デッキから.*?Debut.*?ステージに出す|從自己的牌組展示.*?Debut.*?放到舞台上/.test(combined)
  ) {
    const cntM = combined.match(/(\d+)\s*枚|(\d+)\s*張/);
    return {
      ...base,
      kind: 'place_debut_to_back',
      value: Math.min(2, cntM ? parseInt(cntM[1] || cntM[2], 10) || 1 : 1),
      searchStage: 'Debut',
      unlimitedOnly: /何枚でも入れられる|沒有張數限制/.test(combined),
      summaryZh: '從牌庫選 Debut 成員直接放到後台並洗牌',
    };
  }

  // 2. Swap opponent center & back
  if (/相手のセンターホロメンとバックホロメン.*?交代|將對手的中心成員與.*?後台成員進行替換/.test(combined)) {
    return {
      ...base,
      kind: 'swap_opp_center',
      value: 1,
      summaryZh: '選擇對手 1 位後台成員與對手中央成員互換',
    };
  }

  // 3. Mulligan hand & draw N
  if (/手札.*?すべて.*?デッキに戻|所有手牌放回牌組/.test(combined)) {
    const dm = combined.match(/(\d+)\s*枚引く|抽\s*(\d+)\s*張/);
    const n = dm ? parseInt(dm[1] || dm[2], 10) : 5;
    return {
      ...base,
      kind: 'mulligan_draw',
      value: n,
      summaryZh: `手牌全部洗回牌庫後抽 ${n} 張`,
    };
  }

  // 4. Archive recover (e.g. フロンティアスピリット, しめじダンス)
  if (/アーカイブ(?:の|から).*?手札に加える|存檔區的.*?返回手牌/.test(combined)) {
    return {
      ...base,
      kind: 'archive_recover',
      value: 1,
      summaryZh: '從棄牌區撿回 1 張成員至手牌（符合條件可附加應援）',
    };
  }

  // 5. Look top N pick card
  const topPickM = combined.match(
    /デッキの上から\s*(\d+)\s*枚を見|查看自己牌組上方的\s*(\d+)\s*張/
  );
  if (topPickM) {
    const topCount = parseInt(topPickM[1] || topPickM[2], 10) || 4;
    let pickFilter: ParsedSupportEffect['pickFilter'] = 'any';
    if (/LIMITED/.test(combined)) pickFilter = 'LIMITED';
    else if (/1st/.test(combined) && !/Debut/.test(combined)) pickFilter = '1st';
    else if (/Debut/.test(combined) && !/1st/.test(combined)) pickFilter = 'Debut';
    const drawBefore = combined.match(/(\d+)\s*枚引く|抽\s*(\d+)\s*張/);
    if (drawBefore && /その後|之後/.test(combined)) {
      const dv = parseInt(drawBefore[1] || drawBefore[2], 10) || 2;
      return {
        ...base,
        kind: 'draw_then_top_pick',
        value: dv,
        topCount,
        pickFilter,
        secondaryValue: 1,
        summaryZh: `抽 ${dv} 張，再看牌庫頂 ${topCount} 張選 1 張入手`,
      };
    }
    return {
      ...base,
      kind: 'top_pick',
      value: /任意の数|任意數量/.test(combined) ? topCount : 1,
      topCount,
      pickFilter,
      summaryZh: `看牌庫頂 ${topCount} 張，選擇符合條件的卡片入手`,
    };
  }

  // 6. Search holomen by tag from deck
  const tagM = combined.match(/【(#[^】]+)】|#([A-Za-z0-9\u3040-\u9fffー・]+)/);
  if (
    (/デッキから|從自己的牌組展示/.test(combined)) &&
    (/手札に加える|加入手牌/.test(combined)) &&
    tagM &&
    /ホロメン|成員/.test(combined)
  ) {
    const tag = tagM[1] || `#${tagM[2]}`;
    const cntM = combined.match(/(\d+)\s*枚|(\d+)\s*張/);
    const count = Math.min(2, cntM ? parseInt(cntM[1] || cntM[2], 10) || 2 : 2);
    const dmgBonusM = combined.match(/(?:アーツ|傷害).*?[+＋]\s*(\d+)/);
    return {
      ...base,
      kind: 'search_tag_holomen',
      value: count,
      searchTag: tag,
      secondaryValue: dmgBonusM ? parseInt(dmgBonusM[1], 10) : 0,
      summaryZh: `從牌庫檢索最多 ${count} 張 ${tag} 成員加入手牌`,
    };
  }

  // 7. Generic search holomen from deck
  if (
    (/デッキから|從自己的牌組展示/.test(combined)) &&
    (/手札に加える|加入手牌/.test(combined)) &&
    /ホロメン|Debut|1st|2nd|成員/.test(combined)
  ) {
    let stage: ParsedSupportEffect['searchStage'] = 'any';
    if (/Debut/.test(combined) && !/1st|2nd/.test(combined)) stage = 'Debut';
    else if (/1st/.test(combined) && !/2nd/.test(combined)) stage = '1st';
    else if (/2nd/.test(combined) && !/1st/.test(combined)) stage = '2nd';
    const cntM = combined.match(/(\d+)\s*枚|(\d+)\s*張/);
    const count = Math.min(2, cntM ? parseInt(cntM[1] || cntM[2], 10) || 1 : 1);
    return {
      ...base,
      kind: 'search_holomen',
      value: count,
      searchStage: stage,
      summaryZh: `從牌庫檢索 ${count} 張 ${stage === 'any' ? '成員' : stage} 加入手牌`,
    };
  }

  // 8. Special damage (e.g. 爆発の魔法)
  const spDmgM = combined.match(/特殊ダメージ\s*(\d+)|(\d+)\s*點特殊傷害/);
  if (spDmgM) {
    const val = parseInt(spDmgM[1] || spDmgM[2], 10) || 20;
    return {
      ...base,
      kind: 'special_damage',
      value: val,
      summaryZh: `給予對手中央成員 ${val} 點特殊傷害`,
    };
  }

  // 9. Draw N cards
  const drawMatch = combined.match(/(\d+)\s*枚引く|抽\s*(\d+)\s*張/);
  if (drawMatch) {
    const n = Math.min(5, parseInt(drawMatch[1] || drawMatch[2], 10) || 1);
    return {
      ...base,
      kind: 'draw',
      value: n,
      summaryZh: `抽 ${n} 張牌`,
    };
  }

  // 10. Heal HP
  const healMatch = combined.match(/(?:HP|ダメージを?)\s*(\d+)\s*回復|回復.*?(\d+)/);
  if (healMatch) {
    const n = parseInt(healMatch[1] || healMatch[2], 10) || 30;
    return {
      ...base,
      kind: 'heal',
      value: n,
      summaryZh: `回復指定／中央成員 ${n} 點傷害`,
    };
  }

  // 11. Damage boost
  const dmgMatch = combined.match(/(?:アーツ|ダメージ|藝能傷害).*?[+＋]\s*(\d+)/);
  if (dmgMatch) {
    const n = parseInt(dmgMatch[1], 10) || 20;
    return {
      ...base,
      kind: 'damage_boost',
      value: n,
      summaryZh: `本回合藝能技傷害 +${n}`,
    };
  }

  return base;
}

export function parseTriggeredEffect(
  card: CardRecord,
  trigger: 'bloom' | 'collab'
): ParsedTriggeredEffect {
  const raw = `${card.effect_jp || ''}\n${card.translation?.effect_zh || ''}`.trim();
  const none: ParsedTriggeredEffect = {
    trigger,
    kind: 'none',
    value: 0,
    topCount: 0,
    summaryZh: '',
  };
  if (!raw) return none;

  const markerRe =
    trigger === 'bloom'
      ? /(?:\[ブルームエフェクト\]|【ブルームエフェクト】|【Bloom 效果】|ブルームエフェクト)/i
      : /(?:\[コラボエフェクト\]|【コラボエフェクト】|【聯動效果】|コラボエフェクト)/i;
  const idx = raw.search(markerRe);
  if (idx < 0) return none;

  // Slice roughly until next keyword header or end
  const after = raw.slice(idx);
  const nextStop = after.slice(6).search(/(?:\[ブルームエフェクト\]|\[コラボエフェクト\]|\[ギフト\]|【ブルームエフェクト】|【コラボエフェクト】|【ギフト】|【天賦】|【聯動效果】|【Bloom 效果】)/i);
  const block = nextStop > 0 ? after.slice(0, nextStop + 6) : after;
  const requireGoingSecondT1 = /自分が後攻で最初のターンなら|自分が後攻で最初のターンで/.test(block);
  const requireOshiName = block.match(/自分の推しホロメンが〈([^〉]+)〉/)?.[1];
  const reqMeta = {
    ...(requireGoingSecondT1 ? { requireGoingSecondT1: true } : {}),
    ...(requireOshiName ? { requireOshiName } : {}),
  };

  // Mirror damage (e.g. hBP06-053 Moona Collab)
  if (/選んだホロメンが受けているダメージと同じ数値の特殊ダメージ/.test(block)) {
    return { trigger, kind: 'mirror_damage', value: 0, topCount: 0, summaryZh: '造成等同目標已受傷害的特殊傷害', ...reqMeta };
  }

  // Remove opponent yell (e.g. hBP07-063 AZKi Collab)
  if (/相手のステージのエール1枚をエールデッキの下に戻す/.test(block)) {
    return { trigger, kind: 'remove_opp_yell', value: 1, topCount: 0, summaryZh: '將對手場上 1 張應援送回應援牌組底', ...reqMeta };
  }

  // Draw then discard (e.g. hBP06-041 Baelz Collab)
  const dtdM = block.match(/(\d+)\s*枚引いた後、手札\s*(\d+)\s*枚をアーカイブ/);
  if (dtdM) {
    const dv = parseInt(dtdM[1], 10) || 1;
    const disc = parseInt(dtdM[2], 10) || 1;
    return {
      trigger,
      kind: 'draw_then_discard',
      value: dv,
      secondaryValue: disc,
      topCount: 0,
      summaryZh: `抽 ${dv} 張並棄置 ${disc} 張手牌`,
      ...reqMeta,
    };
  }

  // Search tag support (e.g. hBP10-051 Raden Collab)
  const stsM = block.match(/自分のデッキから、#([^\sを持つ]+)を持つサポート\s*(\d+)\s*枚を公開し、手札に加える/);
  if (stsM) {
    const cnt = parseInt(stsM[2], 10) || 1;
    return {
      trigger,
      kind: 'search_tag_support',
      value: cnt,
      tag: stsM[1],
      topCount: 0,
      summaryZh: `檢索 ${cnt} 張 #${stsM[1]} 支援卡入手`,
      ...reqMeta,
    };
  }

  // Equip from deck (e.g. hBP10-011 Botan Collab)
  const eqM = block.match(/自分のデッキから、〈([^〉]+)〉1枚を.*?付ける/);
  if (eqM) {
    return {
      trigger,
      kind: 'equip_from_deck',
      value: 1,
      equipName: eqM[1],
      topCount: 0,
      summaryZh: `從牌庫檢索並裝備〈${eqM[1]}〉`,
      ...reqMeta,
    };
  }

  // Special damage
  const sdm = block.match(/特殊ダメージ\s*(\d+)|(\d+)\s*點特殊傷害/);
  if (sdm) {
    const v = parseInt(sdm[1] || sdm[2], 10) || 20;
    return { trigger, kind: 'special_damage', value: v, topCount: 0, summaryZh: `特殊傷害 ${v}`, ...reqMeta };
  }

  // Cheer from archive
  if (/アーカイブのエール|存檔區的吶喊/.test(block)) {
    const cm = block.match(/(\d+)\s*枚|(\d+)\s*張/);
    const v = Math.min(2, cm ? parseInt(cm[1] || cm[2], 10) || 1 : 1);
    return { trigger, kind: 'cheer_from_archive', value: v, topCount: 0, summaryZh: `從棄牌區補 ${v} 張應援`, ...reqMeta };
  }

  // Cheer from yell deck (covers hBP01-090 Moona Bloom & hBP06-049 Moona Collab)
  if (/エールデッキの上から|吶喊牌組上方|自分のエールデッキから、.*?エール.*?1枚.*?送る/.test(block)) {
    const cm = block.match(/(\d+)\s*枚|(\d+)\s*張/);
    const v = Math.min(2, cm ? parseInt(cm[1] || cm[2], 10) || 1 : 1);
    return { trigger, kind: 'cheer_from_yell', value: v, topCount: 0, summaryZh: `從應援牌組補 ${v} 張應援`, ...reqMeta };
  }

  // Extra Holo Power
  if (/ホロパワーにする|改為 Holo Power|變成 Holo Power/i.test(block)) {
    const pm = block.match(/(\d+)\s*枚|(\d+)\s*張/);
    const v = Math.min(3, pm ? parseInt(pm[1] || pm[2], 10) || 1 : 1);
    return { trigger, kind: 'holo_power', value: v, topCount: 0, summaryZh: `獲得 ${v} 張 Holo Power`, ...reqMeta };
  }

  // Look top N pick 1
  const topM = block.match(/デッキの上から\s*(\d+)\s*枚を見|牌組上方(?:的)?\s*(\d+)\s*張/);
  if (topM) {
    const n = parseInt(topM[1] || topM[2], 10) || 3;
    return { trigger, kind: 'look_top_pick', value: 1, topCount: n, summaryZh: `看牌頂 ${n} 張選 1 張入手`, ...reqMeta };
  }

  // Draw
  const dm = block.match(/(\d+)\s*枚引く|抽\s*(\d+)\s*張/);
  if (dm) {
    const v = Math.min(3, parseInt(dm[1] || dm[2], 10) || 1);
    return { trigger, kind: 'draw', value: v, topCount: 0, summaryZh: `抽 ${v} 張牌`, ...reqMeta };
  }

  // Heal
  const hm = block.match(/(?:HP|ダメージを?)\s*(\d+)\s*回復|回復.*?(\d+)/);
  if (hm) {
    const v = parseInt(hm[1] || hm[2], 10) || 20;
    return { trigger, kind: 'heal', value: v, topCount: 0, summaryZh: `回復 ${v} HP`, ...reqMeta };
  }

  // Damage boost
  const dgm = block.match(/(?:アーツ|ダメージ|藝能傷害).*?[+＋]\s*(\d+)/);
  if (dgm) {
    const v = parseInt(dgm[1], 10) || 20;
    return { trigger, kind: 'damage_boost', value: v, topCount: 0, summaryZh: `本回合傷害 +${v}`, ...reqMeta };
  }

  return none;
}

export function parseGiftEffect(card: CardRecord | null | undefined): ParsedGiftEffect {
  const empty: ParsedGiftEffect = {
    artDamageReduction: 0,
    onArtDamagedDraw: 0,
    onDownDraw: 0,
    onDownTransferYells: 0,
    onDownRecoverArchiveName: null,
    onAllyDownCheerId1: false,
    onKillSplash50Id1: false,
  };
  if (!card || !card.effect_jp) return empty;
  const raw = card.effect_jp;
  const idx = raw.search(/\[ギフト\]|【ギフト】/);
  if (idx < 0) return empty;
  const after = raw.slice(idx);
  const nextStop = after.slice(5).search(/\[ブルームエフェクト\]|\[コラボエフェクト\]|【ブルームエフェクト】|【コラボエフェクト】/);
  const sec = nextStop > 0 ? after.slice(0, nextStop + 5) : after;

  const drM = sec.match(/このホロメンが受けるアーツダメージ\s*-\s*(\d+)/);
  const damagedDrawM = sec.match(/このホロメンがアーツダメージを受けた時.*?(\d+)\s*枚引く/);
  const downDrawM = sec.match(/このホロメンがダウンした時.*?(\d+)\s*枚引く/);
  const downTransferM = sec.match(/このホロメンがダウンした時.*?エール(?:\d+[~〜～])?(\d+)\s*枚.*?付け替え/);
  const downRecM = sec.match(/このホロメンがダウンした時.*?アーカイブの〈([^〉]+)〉1枚を手札に戻/);

  return {
    artDamageReduction: drM ? parseInt(drM[1], 10) || 0 : 0,
    onArtDamagedDraw: damagedDrawM ? Math.min(3, parseInt(damagedDrawM[1], 10) || 0) : 0,
    onDownDraw: downDrawM ? Math.min(3, parseInt(downDrawM[1], 10) || 0) : 0,
    onDownTransferYells: downTransferM ? Math.min(3, parseInt(downTransferM[1], 10) || 0) : 0,
    onDownRecoverArchiveName: downRecM ? downRecM[1] : null,
    onAllyDownCheerId1: card.card_id === 'hBP09-059' || /月の歌い手/.test(sec),
    onKillSplash50Id1: card.card_id === 'hBP09-062' || /夜を照らす光/.test(sec),
  };
}

export interface YellCostOptions {
  freeCost?: boolean;
  reduceColor?: { color: string; amount: number };
  reduceColorless?: number;
  redAsBlue?: boolean;
}

export function canPayYellCost(
  attachedYells: CardRecord[],
  cost: string[],
  options?: YellCostOptions
): boolean {
  if (options?.freeCost || !cost.length) return true;

  // Apply color cost reduction (e.g. 大空スバル: white -1)
  let effectiveCost = [...cost];
  if (options?.reduceColor && options.reduceColor.amount > 0) {
    let rem = options.reduceColor.amount;
    effectiveCost = effectiveCost.filter((c) => {
      if (rem > 0 && c === options.reduceColor!.color) {
        rem -= 1;
        return false;
      }
      return true;
    });
  }
  if (!effectiveCost.length) return true;

  const pool = attachedYells.map((y) => resolveCardColor(y));
  const used = new Array(pool.length).fill(false);

  let colorlessNeeded = 0;
  for (const c of effectiveCost) {
    if (c === '無' || c === '◇') {
      colorlessNeeded += 1;
      continue;
    }
    let idx = pool.findIndex((p, i) => !used[i] && p === c);
    // FUWAMOCO: red yells also count as blue yells
    if (idx === -1 && options?.redAsBlue && c === '青') {
      idx = pool.findIndex((p, i) => !used[i] && p === '赤');
    }
    if (idx === -1) return false;
    used[idx] = true;
  }

  const remaining = used.filter((u) => !u).length;
  const effectiveColorless = Math.max(0, colorlessNeeded - (options?.reduceColorless || 0));
  return remaining >= effectiveColorless;
}

export function hasOshiStageSkill(oshi: CardRecord | null | undefined): boolean {
  if (!oshi) return false;
  return /推しステージスキル/.test(`${oshi.oshi_skill_jp || ''}\n${oshi.oshi_sp_skill_jp || ''}`);
}

export function summarizeOshiSkillZh(sk: ParsedOshiSkill): string {
  if (sk.isPassive) return '常駐主推技（滿足條件時自動觸發）';
  if (sk.signatureKey) {
    switch (sk.signatureKey) {
      case 'mela_boost':
        return '依棄牌區含ギフト成員數 × +10 傷害，且本回合熱千梅拉無色費用 -1';
      case 'mio_sp':
        return '看牌庫頂 6 張選 3 張入手，並回復我方全體 50 HP';
      case 'noel_gyudon':
        return '從棄牌區補 1 張應援給白銀諾艾爾（棄牌區有≥3張〈牛丼〉改補 2 張）';
      case 'iroha_sp':
        return '依我方場上應援總數 × +10 傷害；場上有 Buzz 成員時再抽 3 張';
      case 'subaru_police':
        return '從牌庫檢索與對手場上相同 Bloom 等級的大空昴直接出場';
      case 'risu_normal':
        return '棄牌區所有綠／藍／黃應援送給中央，且本回合傷害 +50';
      case 'kyoko_normal':
        return '依我方場上應援總數 × 10 對對手前場造成特殊傷害';
      case 'towa_normal':
        return '依本回合已使用藝能技次數抽牌';
      case 'marine_sp':
        return '依中央寶鐘瑪琳堆疊張數 × 50 對對手前場造成特殊傷害';
      case 'suisei_sp':
        return '本回合下次藍色成員攻擊時，對對手後台造成同等貫穿特殊傷害';
      case 'kiara_sp':
        return '預約不死鳥：下次對手回合紅成員擊倒時免扣 1 生命並整疊回收至手牌';
      case 'kanade_sp':
        return '補 3 張應援給中央音乃瀨奏（回合結束時棄置場上 3 張應援）';
      case 'gigi_sp':
        return '從牌庫派出最多 2 張 2nd 琪琪·沐林出場，再從棄牌區補全員各 1 應援';
      case 'ollie_zombie':
        return '從棄牌區選擇成員，直接將我方 #ID2期生 綻放升級';
      case 'cecilia_spin':
        return '補 2 張應援給休息中的塞西莉亞並全部重置為直立';
      case 'fuwamoco_normal':
        return '有紅應援則從棄牌區撿 #Advent 成員；有藍應援則從棄牌區補 1 應援';
      case 'matsuri_normal':
        return '擲骰：≥生命從牌庫檢索任 1 張卡入手；≤生命獲得 1⚡ Holo Power';
      case 'matsuri_sp':
        return '本回合可使用 LIMITED 支援卡上限提升為 2 張';
      case 'calli_normal':
        return '棄置 2 張手牌，從棄牌區撿回最多 2 張 #EN 成員';
      case 'calli_sp':
        return '中央森美聲本回合可再使用 1 次相同名稱的藝能技';
      case 'luna_sp':
        return '從牌庫檢索最多 4 張〈ルーナイト〉裝備至場上成員';
      case 'anya_normal':
        return '從牌庫檢索 1 張〈古代武器〉裝備至場上成員';
      case 'aki_normal':
        return '從牌庫檢索 1 張〈石の斧〉裝備至綠色成員';
      case 'miko_normal':
        return '擲骰：依點數從棄牌區撿回 1 或 2 張〈35P〉';
      case 'miko_sp':
        return '手牌洗回牌庫底，補抽至 5 張';
      case 'laplus_sp':
        return '本回合 #秘密結社holoX 成員藝能技免費發動';
      case 'nerissa_sp':
        return '本場對戰納瑞莎·雷文克羅夫特藝能技無色費用永久 -1';
      case 'su_sp':
        return '對對手 1 位後台造成等同對手中央受傷數值的特殊傷害';
      case 'elizabeth_sp':
        return '從棄牌區復活 1 張 #Justice 成員出場並補最多 5 張棄牌應援';
      case 'flare_normal':
        return '將連動成員與後台 1 位不知火芙蕾雅互換位置';
    }
  }
  switch (sk.autoKind) {
    case 'draw':
      return `抽 ${sk.autoValue || 1} 張牌`;
    case 'look_top_pick':
      return `看牌庫頂 ${sk.autoTopCount || 3} 張，選 ${sk.autoValue || 1} 張入手`;
    case 'search_event':
      return '從牌庫檢索 1 張事件卡入手';
    case 'search_deck': {
      const f = sk.autoFilter;
      const desc = [
        f?.color ? `${f.color}色` : '',
        f?.tag ? `#${f.tag}` : '',
        f?.nameSubstr ? `〈${f.nameSubstr}〉` : '',
        f?.bloomStage || '',
        f?.supportType || (f?.cardType === 'ホロメン' ? '成員' : f?.cardType === 'サポート' ? '支援' : '卡片'),
      ]
        .filter(Boolean)
        .join(' ');
      return `從牌庫檢索最多 ${sk.autoValue || 1} 張 ${desc || '指定卡'} 入手`;
    }
    case 'archive_recover':
      return `從棄牌區撿回最多 ${sk.autoValue || 1} 張${sk.autoFilter?.color ? `${sk.autoFilter.color}色` : ''}成員至手牌`;
    case 'archive_cheer':
      return sk.autoTargetAll
        ? '從棄牌區補應援給符合條件的每位成員各 1 張'
        : `從棄牌區補最多 ${sk.autoValue || 1} 張應援至場上成員`;
    case 'summon_from_deck':
      return `從牌庫派出最多 ${sk.autoValue || 1} 張指定成員直接上場`;
    case 'unrest':
      return '將場上 1 位休息狀態的成員重置為直立（Active）';
    case 'raden_pick_paid':
      return '從這次支付的 Holo Power 中選 1 張加入手牌（需有 #ReGLOSS 連動）';
    case 'extra_bloom':
      return '本回合已綻放過的 #3期生 可再綻放升級 1 次';
    case 'extra_turn':
      return '中央為 2nd 奧羅·克洛尼時，這回合結束後再獲得 1 個額外回合！';
    case 'reactive_guard':
      return `預約防禦：下次對手回合受到的傷害 -${sk.autoValue || 20}`;
    case 'damage_boost':
      return `本回合藝能技傷害 +${sk.autoValue || 50}${
        sk.autoColorBonus ? `（中央為${sk.autoColorBonus.color}色再 +${sk.autoColorBonus.bonus}）` : ''
      }`;
    case 'cheer':
      return `從應援牌組補 ${sk.autoValue || 1} 張應援（自選目標角色）`;
    case 'heal':
      return sk.autoValue >= 500
        ? '將我方中央成員 HP 全部回復'
        : `回復我方 1 位角色 ${sk.autoValue || 20} 點傷害`;
    case 'heal_all':
      return `我方全體成員回復 ${sk.autoValue || 50} 點傷害`;
    case 'set_opp_hp_50':
      return '將對手中央成員剩餘 HP 壓至 50';
    case 'special_damage':
      return `對對手前場（中央／連動）各造成 ${sk.autoValue || 20} 點特殊傷害`;
    case 'swap_opp_center':
      return `選對手 1 位後台與中央互換${sk.autoValue ? `，且本回合傷害 +${sk.autoValue}` : ''}`;
    case 'swap_opp_front':
      return '將對手的中央成員與連動成員互換位置';
    case 'move_yell':
      return '將我方 1 張應援轉移至另一位成員（兩步引導）';
    default:
      return '特殊條件技能（可依卡面說明搭配右上角「沙盒輔助」操作）';
  }
}

const PASSIVE_OSHI_GUIDE_MAP: Record<
  string,
  { timing: string; summary: string; automated: boolean }
> = {
  'hBP10-004': { timing: '開場前', summary: '開局自動將牌庫頂 10 張置入 Holo Power', automated: true },
  'hSD21-001': { timing: '連動時', summary: '中央為熱千梅拉時，連動自動抽 1 張並彈窗棄 1 張手牌', automated: true },
  'hSD20-001': { timing: '連動時', summary: '中央為百燈京子時，連動自動補 1 張應援給連動成員', automated: true },
  'hBP07-006': { timing: '攻擊時', summary: '中央 AZKi 每持有 1⚡ Holo Power，藝能技傷害自動 +20', automated: true },
  'hBP07-001': { timing: '攻擊後', summary: '角卷綿芽發動藝能技後自動 +1⚡ Holo Power', automated: true },
  'hBP09-003': { timing: '使用牛丼', summary: '使用〈牛丼〉自動補應援給白銀諾艾爾；場上有 2nd 再抽 1', automated: true },
  'hBP09-001': { timing: '招式費用', summary: '大空昴的藝能技白色應援費用自動 -1', automated: true },
  'hBP10-002': { timing: '應援階段', summary: '中央為阿芸達·栗絲時，自動再執行 1 次應援充能（每回合 1 次）', automated: true },
  'hBP10-001': { timing: '連擊次數', summary: '獅白牡丹本回合第 3 次招式抽 1、第 4 次招式傷害 +30', automated: true },
  'hBP08-005': { timing: '回合結束', summary: '中央為鷹嶺琉依且有連動時，自動補抽手牌至 4 張', automated: true },
  'hBP09-004': { timing: '裝備道具', summary: '卡埃拉裝備 #アームズ 道具時自動抽 2 張（每回合 1 次）', automated: true },
  'hBP09-005': { timing: '攻擊連擊', summary: '中央常闇永遠可額外再施放 1 次不同名稱的招式（每回合 1 次）', automated: true },
  'hBP09-007': { timing: '攻擊時', summary: '雪花菈米藝能技傷害 +20（棄牌區 #ラミィのお酒 ≥5 張改為 +50）', automated: true },
  'hBP10-005': { timing: '回合結束', summary: '回合結束自動將 1 張生命卡放回應援底（生命≤3且連動莉莉華除外）', automated: true },
  'hBP08-002': { timing: '重置階段', summary: '塞西莉亞在重置階段維持休息狀態', automated: true },
  'hBP08-003': { timing: '招式費用', summary: 'フワワ／モココ 身上的紅應援自動視為藍應援', automated: true },
  'hBP08-006': { timing: '招式費用', summary: '對手全場皆與對手主推不同色時，一伊那爾栖招式免費', automated: true },
  'hEB01-001': { timing: '回合結束', summary: '中央與連動皆為時乃空時 +1⚡ Holo Power（有 2nd 再抽 1）', automated: true },
  'hBP09-002': { timing: '交棒時', summary: '轟一交棒退場時自動 +1⚡ Holo Power（每回合 1 次）', automated: true },
  'hBP07-004': { timing: '特殊常駐', summary: '赤井心從場上回牌組時抽 2（目前需搭配沙盒輔助）', automated: false },
  'hEB01-002': { timing: '表演開始', summary: '表演階段開始額外藍卡綻放（目前需搭配沙盒輔助）', automated: false },
  'hEB01-003': { timing: '公開檢索', summary: '依場上助手君增加公開張數（目前需搭配沙盒輔助）', automated: false },
};

export function getPassiveOshiGuideZh(
  oshi: CardRecord | null | undefined
): { timing: string; summary: string; automated: boolean } | null {
  if (!hasOshiStageSkill(oshi)) return null;
  const known = PASSIVE_OSHI_GUIDE_MAP[oshi!.card_id];
  if (known) return known;
  return { timing: '常駐觸發', summary: '滿足卡面條件時生效', automated: false };
}

export function getBaseMemberName(card: CardRecord): string {
  return (card.name_jp || '')
    .replace(/\s+/g, '')
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim();
}

export function canBloom(baseCard: CardRecord, nextCard: CardRecord): boolean {
  if (!isHolomenCard(nextCard)) return false;
  const bs = baseCard.bloom_stage;
  const ns = nextCard.bloom_stage;
  if (!bs || !ns) return false;
  if (bs === 'Spot') return false;

  const sameName = getBaseMemberName(baseCard) === getBaseMemberName(nextCard);
  if (!sameName) return false;

  if (bs === 'Debut' && ns === '1st') return true;
  if (bs === '1st' && (ns === '2nd' || ns === '1st')) return true;
  if (bs === '2nd' && ns === '2nd') return true;
  return false;
}

export function calculateArtDamage(
  art: ParsedArt,
  attackerColors: string,
  targetColor: string,
  turnDamageBonus: number,
  equipDamageBonus: number
): { total: number; tokkouApplied: boolean } {
  let total = art.damage + turnDamageBonus + equipDamageBonus;
  let tokkouApplied = false;
  if (art.tokkouColor && targetColor && art.tokkouColor === targetColor) {
    total += art.tokkouBonus || 50;
    tokkouApplied = true;
  }
  void attackerColors;
  return { total, tokkouApplied };
}
