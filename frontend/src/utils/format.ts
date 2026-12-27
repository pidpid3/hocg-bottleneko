import type { AppSettingsView, CardRecord } from '../types';

export const COLOR_META: Record<string, { label: string; bg: string; text: string; dot: string }> = {
  白: { label: '白', bg: 'bg-slate-100/20', text: 'text-slate-100', dot: 'bg-slate-100' },
  緑: { label: '綠', bg: 'bg-emerald-500/20', text: 'text-emerald-300', dot: 'bg-emerald-400' },
  赤: { label: '紅', bg: 'bg-rose-500/20', text: 'text-rose-300', dot: 'bg-rose-400' },
  青: { label: '藍', bg: 'bg-sky-500/20', text: 'text-sky-300', dot: 'bg-sky-400' },
  紫: { label: '紫', bg: 'bg-purple-500/20', text: 'text-purple-300', dot: 'bg-purple-400' },
  黄: { label: '黃', bg: 'bg-amber-400/20', text: 'text-amber-300', dot: 'bg-amber-400' },
  無: { label: '無', bg: 'bg-zinc-500/25', text: 'text-zinc-300', dot: 'bg-zinc-400' },
};

export const CARD_TYPE_ZH: Record<string, string> = {
  推しホロメン: '主推成員',
  ホロメン: '成員',
  サポート: '支援卡',
  エール: '應援卡',
};

export const SUPPORT_TYPE_ZH: Record<string, string> = {
  スタッフ: '工作人員',
  アイテム: '道具',
  イベント: '事件',
  ツール: '裝備',
  マスコット: '吉祥物',
  ファン: '粉絲',
};

export const CATEGORY_LABEL: Record<string, string> = {
  all: '全部系列',
  booster: '補充包 hBP',
  starter: '起始牌組 hSD',
  extra: '特別包 / 收藏組',
  yell: '應援卡',
  promo: '特典 / Promo',
};

export function formatJpy(price: number): string {
  if (!price || price <= 0) return '—';
  return `¥${price.toLocaleString('ja-JP')}`;
}

export function formatConverted(price: number, settings: AppSettingsView | null): string {
  if (!settings || !settings.currency_enabled || !price || price <= 0) return '';
  const val = Math.round(price * settings.currency_rate);
  const symbol = settings.currency_code === 'TWD' ? 'NT$' : settings.currency_code === 'HKD' ? 'HK$' : `${settings.currency_code} `;
  return `${symbol}${val.toLocaleString('en-US')}`;
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '尚未同步';
  return iso.slice(0, 10).replace(/-/g, '/');
}

export function displayCardName(card: CardRecord, showTranslation: boolean): string {
  if (showTranslation && card.translation?.name_zh) return card.translation.name_zh;
  return card.name_jp || card.card_id;
}

export function displayCardType(cardType: string, showTranslation: boolean): string {
  if (!showTranslation) return cardType;
  return CARD_TYPE_ZH[cardType] || cardType;
}

export function displaySupportType(st: string, showTranslation: boolean): string {
  if (!showTranslation) return st;
  return SUPPORT_TYPE_ZH[st] || st;
}

export interface HighlightToken {
  text: string;
  kind: 'plain' | 'effect' | 'limit' | 'cost' | 'color' | 'damage' | 'quote';
  colorKey?: string;
}

const TOKEN_RE =
  /(【[^】]+】|\[(?:每回合1次|每場遊戲1次|ターンに1回|ゲームに1回)\]|［(?:ターンに1回|ゲームに1回)］|(?:Holo Power|ホロパワー)\s*:\s*-?\d+|「[^」]+」|(?:\+\d+|-\d+))/g;

export function tokenizeHocgText(text: string): HighlightToken[] {
  if (!text) return [];
  const tokens: HighlightToken[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;
  while ((m = TOKEN_RE.exec(text)) !== null) {
    if (m.index > last) {
      tokens.push({ text: text.slice(last, m.index), kind: 'plain' });
    }
    const val = m[0];
    if (val.startsWith('【')) {
      tokens.push({ text: val, kind: 'effect' });
    } else if (val.startsWith('[') || val.startsWith('［')) {
      tokens.push({ text: val, kind: 'limit' });
    } else if (val.startsWith('Holo Power') || val.startsWith('ホロパワー')) {
      tokens.push({ text: val, kind: 'cost' });
    } else if (val.startsWith('「')) {
      tokens.push({ text: val, kind: 'quote' });
    } else {
      tokens.push({ text: val, kind: 'damage' });
    }
    last = m.index + val.length;
  }
  if (last < text.length) {
    tokens.push({ text: text.slice(last), kind: 'plain' });
  }
  return tokens;
}

export function cardQtyInDeck(
  deck: { oshi_card_id: string | null; main_cards: Record<string, number>; yell_cards: Record<string, number> } | null,
  cardId: string
): number {
  if (!deck) return 0;
  if (deck.oshi_card_id === cardId) return 1;
  return (deck.main_cards[cardId] || 0) + (deck.yell_cards[cardId] || 0);
}
