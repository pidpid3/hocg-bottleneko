import type { CardRecord } from '../types';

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
}

export interface ParsedOshiSkill {
  id: 'normal' | 'sp';
  nameJp: string;
  nameZh: string;
  cost: number;
  oncePerGame: boolean;
  isPassive: boolean;
  effectJp: string;
  effectZh: string;
  autoKind: 'draw' | 'damage_boost' | 'cheer' | 'heal' | 'custom';
  autoValue: number;
}

export interface ParsedSupportEffect {
  isLimited: boolean;
  isEquipment: boolean;
  equipHpBonus: number;
  equipDmgBonus: number;
  kind: 'mulligan_draw' | 'draw' | 'search_holomen' | 'heal' | 'damage_boost' | 'equip' | 'custom';
  value: number;
  searchStage: 'Debut' | '1st' | '2nd' | 'any' | null;
  summaryZh: string;
}

const YELL_COLOR_CHARS = new Set(['白', '緑', '赤', '青', '紫', '黄', '無']);

const ART_HEADER_PLAIN_RE =
  /^([白緑赤青紫黄無◇]+)\s+(.+?)\s+(\d+)\s*([+＋]?)(?:[（(]([白緑赤青紫黄])\s*[+＋]\s*(\d+)[）)])?$/;

const ART_HEADER_BRACKET_RE =
  /^((?:\[[白緑赤青紫黄無◇]+\])+)\s*(.+?)\s+(\d+)\s*([+＋]?)(?:[（(]([白緑赤青紫黄])\s*[+＋]\s*(\d+)[）)])?$/;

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

export function parseArts(card: CardRecord): ParsedArt[] {
  if (card.card_type !== 'ホロメン') return [];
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
        };
      } else if (current) {
        current.effectJp = current.effectJp ? `${current.effectJp}\n${line}` : line;
      }
    }
    if (current) arts.push(current);
  }

  // Pair Zh translation lines loosely for readability
  if (arts.length > 0 && rawZhLines.length > 0) {
    if (rawZhLines.length === arts.length) {
      arts.forEach((a, i) => {
        a.nameZh = rawZhLines[i];
      });
    } else {
      const headerZh = rawZhLines.filter((l) => /\d+/.test(l) || /^[白綠緑紅赤藍青紫黃黄無◇\[\]]/.test(l));
      if (headerZh.length >= arts.length) {
        arts.forEach((a, i) => {
          a.nameZh = headerZh[i];
        });
      } else if (arts.length === 1) {
        arts[0].effectZh = rawZhLines.join('\n');
      }
    }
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

function detectOshiAutoEffect(text: string): {
  autoKind: ParsedOshiSkill['autoKind'];
  autoValue: number;
} {
  const drawMatch = text.match(/(\d+)\s*枚引く/);
  if (drawMatch) return { autoKind: 'draw', autoValue: parseInt(drawMatch[1], 10) || 1 };

  const dmgMatch = text.match(/(?:ダメージを?|アーツ.*?)\+\s*(\d+)/);
  if (dmgMatch) return { autoKind: 'damage_boost', autoValue: parseInt(dmgMatch[1], 10) || 20 };

  const healMatch = text.match(/ダメージを?\s*(\d+)\s*回復/);
  if (healMatch) return { autoKind: 'heal', autoValue: parseInt(healMatch[1], 10) || 20 };

  if (/エールデッキ.*?送る|エール.*?付ける|エールステップ/.test(text)) {
    return { autoKind: 'cheer', autoValue: 1 };
  }
  return { autoKind: 'custom', autoValue: 0 };
}

function parseSingleOshiBlock(
  rawJp: string,
  rawZh: string,
  defaultId: 'normal' | 'sp'
): ParsedOshiSkill[] {
  if (!rawJp || !rawJp.trim()) return [];
  const lines = rawJp
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const skills: ParsedOshiSkill[] = [];
  let current: ParsedOshiSkill | null = null;

  for (const line of lines) {
    const powerMatch = line.match(/(?:ホロパワー|Holo\s*Power)\s*[:：]\s*-?(\d+)\s*(.*)/i);
    const passiveMatch = !powerMatch && line.match(/^推しステージスキル\s*(.*)/);
    if (powerMatch) {
      if (current) skills.push(current);
      const cost = parseInt(powerMatch[1], 10) || 0;
      const nameJp = (powerMatch[2] || (defaultId === 'sp' ? 'SP推しスキル' : '推しスキル')).trim();
      current = {
        id: defaultId,
        nameJp,
        nameZh: nameJp,
        cost,
        oncePerGame: defaultId === 'sp',
        isPassive: false,
        effectJp: '',
        effectZh: rawZh,
        autoKind: 'custom',
        autoValue: 0,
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
        effectJp: '',
        effectZh: rawZh,
        autoKind: 'custom',
        autoValue: 0,
      };
    } else if (current) {
      current.effectJp = current.effectJp ? `${current.effectJp}\n${line}` : line;
      if (/\[ゲームに1回\]|［ゲームに1回］/.test(line)) {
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
        effectJp: line,
        effectZh: rawZh,
        autoKind: 'custom',
        autoValue: 0,
      };
    }
  }
  if (current) skills.push(current);

  for (const sk of skills) {
    const det = detectOshiAutoEffect(`${sk.nameJp} ${sk.effectJp}`);
    sk.autoKind = det.autoKind;
    sk.autoValue = det.autoValue;
  }
  return skills;
}

export function parseOshiSkills(oshi: CardRecord | null): ParsedOshiSkill[] {
  if (!oshi) return [];
  const normal = parseSingleOshiBlock(
    oshi.oshi_skill_jp || '',
    oshi.translation?.oshi_skill_zh || '',
    'normal'
  );
  const sp = parseSingleOshiBlock(
    oshi.oshi_sp_skill_jp || '',
    oshi.translation?.oshi_sp_skill_zh || '',
    'sp'
  );
  return [...normal, ...sp];
}

export function parseSupportEffect(card: CardRecord): ParsedSupportEffect {
  const st = card.support_type || '';
  const text = `${card.text_jp || ''}\n${card.effect_jp || ''}`;
  const isLimited = /LIMITED/i.test(st) || /LIMITED/i.test(text);
  const isEquipment = /ツール|マスコット|ファン/.test(st);

  if (isEquipment) {
    const hpMatch = text.match(/HP\s*[+＋]\s*(\d+)/i);
    const dmgMatch = text.match(/(?:アーツ|ダメージ).*?[+＋]\s*(\d+)/);
    const equipHpBonus = hpMatch ? parseInt(hpMatch[1], 10) : /マスコット|ツール/.test(st) ? 20 : 0;
    const equipDmgBonus = dmgMatch ? parseInt(dmgMatch[1], 10) : /ファン/.test(st) ? 10 : 0;
    return {
      isLimited,
      isEquipment: true,
      equipHpBonus,
      equipDmgBonus,
      kind: 'equip',
      value: equipDmgBonus || equipHpBonus,
      searchStage: null,
      summaryZh: `裝備加成：${equipHpBonus ? `HP+${equipHpBonus} ` : ''}${equipDmgBonus ? `傷害+${equipDmgBonus}` : ''}`.trim() || '裝備至場上成員',
    };
  }

  // Mulligan hand & draw N (e.g. マネちゃん)
  if (/手札.*?すべて.*?デッキに戻/.test(text)) {
    const dm = text.match(/(\d+)\s*枚引く/);
    const n = dm ? parseInt(dm[1], 10) : 5;
    return {
      isLimited,
      isEquipment: false,
      equipHpBonus: 0,
      equipDmgBonus: 0,
      kind: 'mulligan_draw',
      value: n,
      searchStage: null,
      summaryZh: `手牌全部洗回牌庫後抽 ${n} 張`,
    };
  }

  // Search holomen from deck (e.g. ふつうのパソコン / スゴいパソコン)
  if (/デッキから/.test(text) && /手札に加える/.test(text) && /ホロメン|Debut|1st|2nd/.test(text)) {
    let stage: ParsedSupportEffect['searchStage'] = 'any';
    if (/Debut/.test(text) && !/1st|2nd/.test(text)) stage = 'Debut';
    else if (/1st/.test(text) && !/2nd/.test(text)) stage = '1st';
    else if (/2nd/.test(text) && !/1st/.test(text)) stage = '2nd';
    const countMatch = text.match(/(\d+)\s*枚/);
    const count = Math.min(2, countMatch ? parseInt(countMatch[1], 10) : 1);
    return {
      isLimited,
      isEquipment: false,
      equipHpBonus: 0,
      equipDmgBonus: 0,
      kind: 'search_holomen',
      value: count,
      searchStage: stage,
      summaryZh: `從牌庫檢索 ${count} 張 ${stage === 'any' ? '成員' : stage} 加入手牌`,
    };
  }

  // Draw N cards (e.g. 春先のどか)
  const drawMatch = text.match(/(\d+)\s*枚引く/);
  if (drawMatch) {
    const n = Math.min(5, parseInt(drawMatch[1], 10) || 1);
    return {
      isLimited,
      isEquipment: false,
      equipHpBonus: 0,
      equipDmgBonus: 0,
      kind: 'draw',
      value: n,
      searchStage: null,
      summaryZh: `抽 ${n} 張牌`,
    };
  }

  // Heal HP
  const healMatch = text.match(/ダメージを?\s*(\d+)\s*回復/);
  if (healMatch) {
    const n = parseInt(healMatch[1], 10) || 30;
    return {
      isLimited,
      isEquipment: false,
      equipHpBonus: 0,
      equipDmgBonus: 0,
      kind: 'heal',
      value: n,
      searchStage: null,
      summaryZh: `回復中央成員 ${n} 點傷害`,
    };
  }

  // Damage boost
  const dmgMatch = text.match(/アーツ.*?ダメージ.*?\+\s*(\d+)/);
  if (dmgMatch) {
    const n = parseInt(dmgMatch[1], 10) || 20;
    return {
      isLimited,
      isEquipment: false,
      equipHpBonus: 0,
      equipDmgBonus: 0,
      kind: 'damage_boost',
      value: n,
      searchStage: null,
      summaryZh: `本回合藝能技傷害 +${n}`,
    };
  }

  return {
    isLimited,
    isEquipment: false,
    equipHpBonus: 0,
    equipDmgBonus: 0,
    kind: 'custom',
    value: 0,
    searchStage: null,
    summaryZh: '特殊效果（可依卡面說明搭配沙盒輔助執行）',
  };
}

export function canPayYellCost(attachedYells: CardRecord[], cost: string[]): boolean {
  if (!cost.length) return true;
  const pool = attachedYells.map((y) => resolveCardColor(y));
  const used = new Array(pool.length).fill(false);

  // First pay colored requirements strictly
  let colorlessNeeded = 0;
  for (const c of cost) {
    if (c === '無' || c === '◇') {
      colorlessNeeded += 1;
      continue;
    }
    const idx = pool.findIndex((p, i) => !used[i] && p === c);
    if (idx === -1) return false;
    used[idx] = true;
  }

  const remaining = used.filter((u) => !u).length;
  return remaining >= colorlessNeeded;
}

export function getBaseMemberName(card: CardRecord): string {
  // Normalize name_jp for bloom matching (trim spaces, remove extra suffixes in parens if any)
  return (card.name_jp || '')
    .replace(/\s+/g, '')
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim();
}

export function canBloom(baseCard: CardRecord, nextCard: CardRecord): boolean {
  if (nextCard.card_type !== 'ホロメン') return false;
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
