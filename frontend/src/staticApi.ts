import type {
  AppSettingsView,
  BanlistData,
  CardRecord,
  CardTranslation,
  CardVariant,
  Deck,
  DeckEntry,
  DeckSearchParams,
  DeckSearchResponse,
  DeckValidation,
  DriveStatus,
  HealthInfo,
  MetaDeckRaw,
  MetaEvent,
  MetaSummary,
  ResolvedMetaDeck,
  SearchableDeckItem,
  SearchableDeckTopCard,
  SetSummary,
  SyncTaskStatus,
} from './types';

interface CardSpecRaw {
  card_id: string;
  name_jp: string;
  card_type: string;
  color: string;
  bloom_stage: string;
  hp: number | null;
  life: number | null;
  effect_jp: string;
  arts_jp: string;
  oshi_skill_jp: string;
  oshi_sp_skill_jp: string;
  support_type: string;
  text_jp: string;
  tags: string[];
  baton_pass: string;
  extra_jp: string;
  unlimited_copies: boolean;
}

interface SetDataRaw {
  slug: string;
  code: string;
  title_jp: string;
  title_zh: string;
  category: SetSummary['category'];
  cover_image: string;
  variants: CardVariant[];
  synced_at: string | null;
  price_updated_at: string | null;
}

const LS_DECKS = 'hocg_static_decks';
const LS_MANUAL_TR = 'hocg_static_manual_tr';
const LS_SETTINGS = 'hocg_static_settings';

const BASE = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
const DATA_URL = `${BASE}/data`;

let manifestPromise: Promise<SetSummary[]> | null = null;
let specsPromise: Promise<Record<string, CardSpecRaw>> | null = null;
let trPromise: Promise<Record<string, CardTranslation>> | null = null;
let bundlePromise: Promise<Record<string, SetDataRaw>> | null = null;
let historyPromise: Promise<Record<string, { date: string; price: number }[]>> | null = null;
let banlistPromise: Promise<BanlistData> | null = null;
let metaSummaryPromise: Promise<MetaSummary> | null = null;
let metaEventsPromise: Promise<MetaEvent[]> | null = null;
let metaDecksPromise: Promise<Record<string, MetaDeckRaw>> | null = null;
let variantsByCardCache: Record<string, CardVariant[]> | null = null;
let searchableDecksCache:
  | {
      items: (SearchableDeckItem & { _hay: string })[];
      facets: DeckSearchResponse['facets'];
    }
  | null = null;
const setCache = new Map<string, Promise<SetDataRaw | null>>();

const COLOR_ORDER = ['白', '緑', '赤', '青', '紫', '黄'];

function inferYellColor(cardId: string, nameJp = ''): string {
  if (cardId.startsWith('hY01') || nameJp.startsWith('白')) return '白';
  if (cardId.startsWith('hY02') || nameJp.startsWith('緑')) return '緑';
  if (cardId.startsWith('hY03') || nameJp.startsWith('赤')) return '赤';
  if (cardId.startsWith('hY04') || nameJp.startsWith('青')) return '青';
  if (cardId.startsWith('hY05') || nameJp.startsWith('紫')) return '紫';
  if (cardId.startsWith('hY06') || nameJp.startsWith('黄')) return '黄';
  return '';
}

async function buildSearchableDecksIndex() {
  if (searchableDecksCache) return searchableDecksCache;
  const [decks, events, allV, specs, baseTr] = await Promise.all([
    loadMetaDecks(),
    loadMetaEvents(),
    getAllVariantsByCard(),
    loadCardSpecs(),
    loadTranslations(),
  ]);

  const evByCode: Record<
    string,
    {
      event_date: string;
      event_title: string;
      source: string;
      joined_player_count: number;
      rank: number | null;
      player_name: string;
      oshi_jp: string;
      oshi_zh: string;
    }
  > = {};

  for (const ev of events) {
    const evDate = ev.event_date || '';
    const evTitle = ev.event_title || ev.series_title || '';
    const evSource = ev.source || '';
    const evPlayers = ev.joined_player_count || 0;
    for (const r of ev.rankings || []) {
      const dc = (r.deck_code || '').trim();
      if (!dc) continue;
      const rk = r.rank || 999;
      const prev = evByCode[dc];
      if (
        !prev ||
        evDate > prev.event_date ||
        (evDate === prev.event_date && rk < (prev.rank ?? 999))
      ) {
        evByCode[dc] = {
          event_date: evDate,
          event_title: evTitle,
          source: evSource,
          joined_player_count: evPlayers,
          rank: rk < 999 ? rk : null,
          player_name: r.player_name || '',
          oshi_jp: r.oshi || '',
          oshi_zh: r.oshi_zh || '',
        };
      }
    }
  }

  const minPrice = (cid: string): number => {
    const vlist = allV[cid] || [];
    let best = 0;
    for (const v of vlist) {
      if (v.price_jpy > 0 && (best === 0 || v.price_jpy < best)) best = v.price_jpy;
    }
    return best;
  };
  const primaryImg = (cid: string): string => {
    const vlist = allV[cid] || [];
    const p1 = vlist.find((v) => !v.variant_label && !v.image_url.includes('noimage'));
    if (p1) return p1.image_url;
    const p2 = vlist.find((v) => !v.image_url.includes('noimage'));
    return p2?.image_url || vlist[0]?.image_url || '';
  };

  const items: (SearchableDeckItem & { _hay: string })[] = [];
  const oshiCountMap = new Map<string, { oshi_zh: string; oshi_jp: string; count: number }>();
  const allColors = new Set<string>();

  for (const [code, dk] of Object.entries(decks)) {
    const ev = evByCode[code];
    const oshiCid = dk.oshi_card_id || null;
    const oshiSp = oshiCid ? specs[oshiCid] : undefined;
    const oshiTr = oshiCid ? baseTr[oshiCid] : undefined;
    const oshiJp = oshiSp?.name_jp || ev?.oshi_jp || '';
    const oshiZh = oshiTr?.name_zh || ev?.oshi_zh || oshiJp;
    const oshiImg = oshiCid ? primaryImg(oshiCid) : '';

    if (oshiJp || oshiZh) {
      const k = `${oshiZh}||${oshiJp}`;
      const cur = oshiCountMap.get(k);
      if (cur) cur.count += 1;
      else oshiCountMap.set(k, { oshi_zh: oshiZh || oshiJp, oshi_jp: oshiJp, count: 1 });
    }

    let totalPrice = oshiCid ? minPrice(oshiCid) : 0;
    const colorsSet = new Set<string>();
    const cardIds: string[] = [];
    const searchParts: string[] = [
      code,
      dk.title || '',
      oshiJp,
      oshiZh,
      ev?.event_title || '',
      ev?.player_name || '',
    ];
    if (oshiCid) {
      cardIds.push(oshiCid);
      searchParts.push(oshiCid);
    }

    const topCandidates: SearchableDeckTopCard[] = [];
    let mainCount = 0;
    for (const [cid, qty] of Object.entries(dk.main_cards || {})) {
      if (qty <= 0) continue;
      mainCount += qty;
      totalPrice += minPrice(cid) * qty;
      cardIds.push(cid);
      const sp = specs[cid];
      const tr = baseTr[cid];
      const nJp = sp?.name_jp || cid;
      const nZh = tr?.name_zh || nJp;
      if (sp?.color) colorsSet.add(sp.color);
      searchParts.push(cid, nJp, nZh);
      topCandidates.push({
        card_id: cid,
        qty,
        name_jp: nJp,
        name_zh: nZh,
        image_url: primaryImg(cid),
        card_type: sp?.card_type || '',
      });
    }

    let yellCount = 0;
    for (const [cid, qty] of Object.entries(dk.yell_cards || {})) {
      if (qty <= 0) continue;
      yellCount += qty;
      totalPrice += minPrice(cid) * qty;
      cardIds.push(cid);
      const sp = specs[cid];
      const tr = baseTr[cid];
      const v0 = allV[cid]?.[0];
      const nJp = sp?.name_jp || v0?.name_jp || cid;
      const nZh = tr?.name_zh || nJp;
      const col = sp?.color || inferYellColor(cid, nJp);
      if (col) colorsSet.add(col);
      searchParts.push(cid, nJp, nZh);
    }

    const colorsSorted = Array.from(colorsSet).sort((a, b) => {
      const ia = COLOR_ORDER.indexOf(a);
      const ib = COLOR_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    colorsSorted.forEach((c) => allColors.add(c));

    const holomenTops = topCandidates.filter((x) => x.card_type !== 'サポート');
    const pool = holomenTops.length >= 5 ? holomenTops : topCandidates;
    pool.sort((a, b) => b.qty - a.qty || a.card_id.localeCompare(b.card_id));

    items.push({
      deck_code: code,
      title: dk.title || oshiZh || code,
      oshi_card_id: oshiCid,
      oshi_jp: oshiJp,
      oshi_zh: oshiZh,
      oshi_image: oshiImg,
      colors: colorsSorted,
      event_title: ev?.event_title || '',
      event_date: ev?.event_date || '',
      rank: ev?.rank ?? null,
      player_name: ev?.player_name || '',
      source: ev?.source || '',
      joined_player_count: ev?.joined_player_count || 0,
      total_price_jpy: totalPrice,
      main_count: mainCount,
      yell_count: yellCount,
      card_ids: cardIds,
      top_cards: pool.slice(0, 5),
      deck_url: dk.deck_url || '',
      _hay: searchParts.join(' ').toLowerCase(),
    });
  }

  const facets: DeckSearchResponse['facets'] = {
    oshis: Array.from(oshiCountMap.values()).sort(
      (a, b) => b.count - a.count || a.oshi_zh.localeCompare(b.oshi_zh)
    ),
    colors: Array.from(allColors).sort((a, b) => {
      const ia = COLOR_ORDER.indexOf(a);
      const ib = COLOR_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    }),
  };

  searchableDecksCache = { items, facets };
  return searchableDecksCache;
}

const BUILD_VER = typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : '';

async function fetchJson<T>(url: string): Promise<T> {
  const sep = url.includes('?') ? '&' : '?';
  const busted = BUILD_VER ? `${url}${sep}v=${BUILD_VER}` : url;
  const res = await fetch(busted);
  if (!res.ok) throw new Error(`無法載入靜態資料：${url} (${res.status})`);
  return res.json() as Promise<T>;
}

function loadManifest(): Promise<SetSummary[]> {
  if (!manifestPromise) {
    manifestPromise = fetchJson<{ sets: SetSummary[] }>(`${DATA_URL}/manifest.json`).then(
      (d) => d.sets || []
    );
  }
  return manifestPromise;
}

function loadCardSpecs(): Promise<Record<string, CardSpecRaw>> {
  if (!specsPromise) {
    specsPromise = fetchJson<Record<string, CardSpecRaw>>(`${DATA_URL}/card_specs.json`);
  }
  return specsPromise;
}

function loadTranslations(): Promise<Record<string, CardTranslation>> {
  if (!trPromise) {
    trPromise = fetchJson<Record<string, CardTranslation>>(`${DATA_URL}/translations.json`);
  }
  return trPromise;
}

function loadSetsBundle(): Promise<Record<string, SetDataRaw>> {
  if (!bundlePromise) {
    bundlePromise = fetchJson<Record<string, SetDataRaw>>(`${DATA_URL}/sets_bundle.json`);
  }
  return bundlePromise;
}

function loadPriceHistory(): Promise<Record<string, { date: string; price: number }[]>> {
  if (!historyPromise) {
    historyPromise = fetchJson<Record<string, { date: string; price: number }[]>>(
      `${DATA_URL}/price_history.json`
    ).catch(() => ({}));
  }
  return historyPromise;
}

function loadBanlist(): Promise<BanlistData> {
  if (!banlistPromise) {
    banlistPromise = fetchJson<BanlistData>(`${DATA_URL}/banlist.json`).catch(() => ({
      source_url: '',
      effective_date: '',
      updated_at: null,
      forbidden: [],
      limited: [],
      history: [],
    }));
  }
  return banlistPromise;
}

function loadMetaSummary(): Promise<MetaSummary> {
  if (!metaSummaryPromise) {
    metaSummaryPromise = fetchJson<MetaSummary>(`${DATA_URL}/meta_summary.json`).catch(() => ({
      updated_at: null,
      reference_date: '',
      total_events: 0,
      total_decks: 0,
      windows: {},
    }));
  }
  return metaSummaryPromise;
}

function loadMetaEvents(): Promise<MetaEvent[]> {
  if (!metaEventsPromise) {
    metaEventsPromise = fetchJson<MetaEvent[]>(`${DATA_URL}/meta_events.json`).catch(() => []);
  }
  return metaEventsPromise;
}

function loadMetaDecks(): Promise<Record<string, MetaDeckRaw>> {
  if (!metaDecksPromise) {
    metaDecksPromise = fetchJson<Record<string, MetaDeckRaw>>(`${DATA_URL}/meta_decks.json`).catch(
      () => ({})
    );
  }
  return metaDecksPromise;
}

function loadSet(slug: string): Promise<SetDataRaw | null> {
  if (!setCache.has(slug)) {
    const p = bundlePromise
      ? bundlePromise.then((b) => b[slug] || null)
      : fetchJson<SetDataRaw>(`${DATA_URL}/sets/${encodeURIComponent(slug)}.json`).catch(() => null);
    setCache.set(slug, p);
  }
  return setCache.get(slug)!;
}

async function getAllVariantsByCard(): Promise<Record<string, CardVariant[]>> {
  if (variantsByCardCache) return variantsByCardCache;
  const bundle = await loadSetsBundle();
  const map: Record<string, CardVariant[]> = {};
  Object.values(bundle).forEach((sd) => {
    (sd.variants || []).forEach((v) => {
      if (!map[v.card_id]) map[v.card_id] = [];
      map[v.card_id].push(v);
    });
  });
  Object.values(map).forEach((arr) => {
    arr.sort((a, b) => {
      const az = a.price_jpy === 0 ? 1 : 0;
      const bz = b.price_jpy === 0 ? 1 : 0;
      if (az !== bz) return az - bz;
      if (a.price_jpy !== b.price_jpy) return a.price_jpy - b.price_jpy;
      return a.rarity.localeCompare(b.rarity);
    });
  });
  variantsByCardCache = map;
  return map;
}

function readLocalManualTr(): Record<string, CardTranslation> {
  try {
    const raw = localStorage.getItem(LS_MANUAL_TR);
    return raw ? (JSON.parse(raw) as Record<string, CardTranslation>) : {};
  } catch {
    return {};
  }
}

function readLocalDecks(): Deck[] {
  try {
    const raw = localStorage.getItem(LS_DECKS);
    return raw ? (JSON.parse(raw) as Deck[]) : [];
  } catch {
    return [];
  }
}

function writeLocalDecks(decks: Deck[]): void {
  localStorage.setItem(LS_DECKS, JSON.stringify(decks));
}

function readLocalSettings(): AppSettingsView {
  const defaults: AppSettingsView = {
    translation_provider: 'free',
    gemini_api_key_masked: '',
    openai_api_key_masked: '',
    has_gemini_key: false,
    has_openai_key: false,
    currency_enabled: false,
    currency_code: 'TWD',
    currency_rate: 0.21,
    auto_sync_drive: false,
  };
  try {
    const raw = localStorage.getItem(LS_SETTINGS);
    if (!raw) return defaults;
    const p = JSON.parse(raw) as Partial<AppSettingsView>;
    return {
      ...defaults,
      currency_enabled: Boolean(p.currency_enabled),
      currency_code: p.currency_code || 'TWD',
      currency_rate: Number(p.currency_rate) > 0 ? Number(p.currency_rate) : 0.21,
    };
  } catch {
    return defaults;
  }
}

function assembleCardRecord(
  cardId: string,
  setSlug: string,
  variants: CardVariant[],
  allVariants: CardVariant[],
  spec?: CardSpecRaw,
  tr?: CardTranslation
): CardRecord {
  const sortedV = [...variants].sort((a, b) => {
    const az = a.price_jpy === 0 ? 1 : 0;
    const bz = b.price_jpy === 0 ? 1 : 0;
    if (az !== bz) return az - bz;
    if (a.price_jpy !== b.price_jpy) return a.price_jpy - b.price_jpy;
    return a.rarity.localeCompare(b.rarity);
  });
  let primaryV = sortedV.find((v) => !v.variant_label && !v.image_url.includes('noimage'));
  if (!primaryV) primaryV = sortedV.find((v) => !v.image_url.includes('noimage')) || sortedV[0];

  const pricedAll = allVariants.map((v) => v.price_jpy).filter((p) => p > 0);
  const priced = pricedAll.length > 0 ? pricedAll : sortedV.map((v) => v.price_jpy).filter((p) => p > 0);
  const rarities = Array.from(new Set(sortedV.map((v) => v.rarity).filter(Boolean)));
  const inStock = sortedV.some((v) => v.in_stock);

  return {
    card_id: cardId,
    set_slug: setSlug,
    name_jp: spec?.name_jp || primaryV?.name_jp || cardId,
    card_type: spec?.card_type || '',
    color: spec?.color || '',
    bloom_stage: spec?.bloom_stage || '',
    hp: spec?.hp ?? null,
    life: spec?.life ?? null,
    effect_jp: spec?.effect_jp || '',
    arts_jp: spec?.arts_jp || '',
    oshi_skill_jp: spec?.oshi_skill_jp || '',
    oshi_sp_skill_jp: spec?.oshi_sp_skill_jp || '',
    support_type: spec?.support_type || '',
    text_jp: spec?.text_jp || '',
    tags: spec?.tags || [],
    baton_pass: spec?.baton_pass || '',
    extra_jp: spec?.extra_jp || '',
    unlimited_copies: Boolean(spec?.unlimited_copies),
    translation: tr || null,
    variants: sortedV,
    all_variants: allVariants,
    min_price_jpy: priced.length ? Math.min(...priced) : 0,
    max_price_jpy: priced.length ? Math.max(...priced) : 0,
    rarities,
    primary_image_url: primaryV?.image_url || '',
    primary_thumb_url: primaryV?.thumb_url || '',
    in_stock: inStock,
  };
}

function cardSearchText(rec: CardRecord): string {
  const tr = rec.translation;
  return [
    rec.card_id,
    rec.name_jp,
    rec.card_type,
    rec.color,
    rec.bloom_stage,
    rec.support_type,
    rec.effect_jp,
    rec.arts_jp,
    rec.oshi_skill_jp,
    rec.oshi_sp_skill_jp,
    rec.text_jp,
    rec.extra_jp,
    rec.tags.join(' '),
    tr?.name_zh || '',
    tr?.effect_zh || '',
    tr?.arts_zh || '',
    tr?.oshi_skill_zh || '',
    tr?.oshi_sp_skill_zh || '',
    tr?.text_zh || '',
    tr?.extra_zh || '',
    (tr?.tags_zh || []).join(' '),
  ]
    .join(' ')
    .toLowerCase();
}

function validateDeck(
  deck: Deck,
  variantsByCard: Record<string, CardVariant[]>,
  specs: Record<string, CardSpecRaw>,
  banlist?: BanlistData
): DeckValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const oshiCount = deck.oshi_card_id ? 1 : 0;
  const mainCount = Object.values(deck.main_cards).reduce((s, n) => s + (n > 0 ? n : 0), 0);
  const yellCount = Object.values(deck.yell_cards).reduce((s, n) => s + (n > 0 ? n : 0), 0);

  if (oshiCount !== 1) errors.push(`主推成員需剛好 1 張（目前 ${oshiCount} 張）`);
  if (mainCount !== 50) errors.push(`主牌組需剛好 50 張（目前 ${mainCount} 張）`);
  if (yellCount !== 20) errors.push(`應援牌組需剛好 20 張（目前 ${yellCount} 張）`);

  const pickPrice = (cid: string): number => {
    const vlist = variantsByCard[cid] || [];
    if (!vlist.length) return 0;
    const pref = deck.preferred_variants[cid];
    if (pref) {
      const m = vlist.find((v) => `${v.set_slug}/${v.item_id}` === pref || v.rarity === pref);
      if (m) return m.price_jpy;
    }
    const priced = vlist.map((v) => v.price_jpy).filter((p) => p > 0);
    return priced.length ? Math.min(...priced) : 0;
  };

  let totalPrice = 0;
  const colorDist: Record<string, number> = {};
  const bloomDist: Record<string, number> = {};
  const typeDist: Record<string, number> = {};

  if (deck.oshi_card_id) {
    totalPrice += pickPrice(deck.oshi_card_id);
    const sp = specs[deck.oshi_card_id];
    if (sp && sp.card_type && sp.card_type !== '推しホロメン') {
      errors.push(`主推欄位中的 ${deck.oshi_card_id} 不是推しホロメン（目前為 ${sp.card_type}）`);
    }
  }

  Object.entries(deck.main_cards).forEach(([cid, qty]) => {
    if (qty <= 0) return;
    const sp = specs[cid];
    totalPrice += pickPrice(cid) * qty;
    if (sp) {
      if (sp.card_type === '推しホロメン') errors.push(`${cid} 為推しホロメン，不能放入主牌組`);
      if (sp.card_type === 'エール') errors.push(`${cid} 為エール，請放入應援牌組`);
      if (qty > 4 && !sp.unlimited_copies) {
        errors.push(`${sp.name_jp || cid} (${cid}) 超過 4 張上限（目前 ${qty} 張）`);
      }
      if (sp.color) colorDist[sp.color] = (colorDist[sp.color] || 0) + qty;
      if (sp.bloom_stage) bloomDist[sp.bloom_stage] = (bloomDist[sp.bloom_stage] || 0) + qty;
      if (sp.card_type) typeDist[sp.card_type] = (typeDist[sp.card_type] || 0) + qty;
    } else if (qty > 4) {
      warnings.push(`${cid} 尚未取得規格資料，請確認是否允許超過 4 張（目前 ${qty} 張）`);
    }
  });

  Object.entries(deck.yell_cards).forEach(([cid, qty]) => {
    if (qty <= 0) return;
    totalPrice += pickPrice(cid) * qty;
    const sp = specs[cid];
    if (sp && sp.card_type && sp.card_type !== 'エール') {
      errors.push(`${cid} 不是應援卡（目前為 ${sp.card_type}），不能放入應援牌組`);
    }
    if (sp && sp.color) colorDist[sp.color] = (colorDist[sp.color] || 0) + qty;
  });

  if (banlist) {
    const counts: Record<string, number> = {};
    if (deck.oshi_card_id) counts[deck.oshi_card_id] = (counts[deck.oshi_card_id] || 0) + 1;
    Object.entries(deck.main_cards).forEach(([c, q]) => {
      if (q > 0) counts[c] = (counts[c] || 0) + q;
    });
    Object.entries(deck.yell_cards).forEach(([c, q]) => {
      if (q > 0) counts[c] = (counts[c] || 0) + q;
    });
    banlist.forbidden.forEach((it) => {
      if ((counts[it.card_id] || 0) > 0) {
        errors.push(`${it.name_zh || it.card_id} (${it.card_id}) 為官方禁止卡，不可放入牌組`);
      }
    });
    banlist.limited.forEach((it) => {
      const q = counts[it.card_id] || 0;
      if (q > 1) {
        errors.push(
          `${it.name_zh || it.card_id} (${it.card_id}) 為官方限制卡，最多僅可放入 1 張（目前 ${q} 張）`
        );
      }
    });
  }

  return {
    deck_id: deck.id,
    valid: errors.length === 0,
    oshi_count: oshiCount,
    main_count: mainCount,
    yell_count: yellCount,
    errors,
    warnings,
    total_price_jpy: totalPrice,
    color_distribution: colorDist,
    bloom_distribution: bloomDist,
    type_distribution: typeDist,
  };
}

export function exportVisitorBackup(): string {
  const payload = {
    version: 1,
    exported_at: new Date().toISOString(),
    decks: readLocalDecks(),
    manual_translations: readLocalManualTr(),
    settings: readLocalSettings(),
  };
  return JSON.stringify(payload, null, 2);
}

export function importVisitorBackup(jsonText: string): { decks: number; translations: number } {
  const parsed = JSON.parse(jsonText) as {
    decks?: Deck[];
    manual_translations?: Record<string, CardTranslation>;
    settings?: Partial<AppSettingsView>;
  };
  let deckCount = 0;
  let trCount = 0;
  if (Array.isArray(parsed.decks)) {
    writeLocalDecks(parsed.decks);
    deckCount = parsed.decks.length;
  }
  if (parsed.manual_translations && typeof parsed.manual_translations === 'object') {
    const cur = readLocalManualTr();
    Object.assign(cur, parsed.manual_translations);
    localStorage.setItem(LS_MANUAL_TR, JSON.stringify(cur));
    trCount = Object.keys(parsed.manual_translations).length;
  }
  if (parsed.settings && typeof parsed.settings === 'object') {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(parsed.settings));
  }
  return { decks: deckCount, translations: trCount };
}

export const staticApi = {
  async health(): Promise<HealthInfo> {
    const [sets, specs, tr] = await Promise.all([
      loadManifest(),
      loadCardSpecs(),
      loadTranslations(),
    ]);
    const manuals = readLocalManualTr();
    return {
      ok: true,
      sets_total: sets.length,
      sets_synced: sets.filter((s) => s.synced).length,
      unique_cards: Object.keys(specs).length,
      translated_cards: Object.keys({ ...tr, ...manuals }).length,
      manual_translations: Object.keys(manuals).length,
    };
  },

  async listSets(category?: string, q?: string): Promise<{ sets: SetSummary[] }> {
    let sets = await loadManifest();
    if (category && category !== 'all') sets = sets.filter((s) => s.category === category);
    if (q) {
      const ql = q.trim().toLowerCase();
      sets = sets.filter(
        (s) =>
          s.slug.toLowerCase().includes(ql) ||
          s.code.toLowerCase().includes(ql) ||
          s.title_jp.toLowerCase().includes(ql) ||
          (s.title_zh || '').toLowerCase().includes(ql)
      );
    }
    return { sets };
  },

  async getSet(slug: string): Promise<{ set: SetSummary; cards: CardRecord[] }> {
    const [manifest, sd, allV, specs, baseTr] = await Promise.all([
      loadManifest(),
      loadSet(slug),
      getAllVariantsByCard(),
      loadCardSpecs(),
      loadTranslations(),
    ]);
    const manuals = readLocalManualTr();
    const summary = manifest.find((s) => s.slug === slug);
    if (!sd) {
      if (!summary) throw new Error('找不到此系列');
      return { set: summary, cards: [] };
    }
    const grouped: Record<string, CardVariant[]> = {};
    const order: string[] = [];
    for (const v of sd.variants || []) {
      if (!grouped[v.card_id]) {
        grouped[v.card_id] = [];
        order.push(v.card_id);
      }
      grouped[v.card_id].push(v);
    }
    const cards = order.map((cid) =>
      assembleCardRecord(
        cid,
        slug,
        grouped[cid],
        allV[cid] || grouped[cid],
        specs[cid],
        manuals[cid] || baseTr[cid]
      )
    );
    const setOut: SetSummary = summary || {
      slug: sd.slug,
      code: sd.code,
      title_jp: sd.title_jp,
      title_zh: sd.title_zh,
      category: sd.category,
      cover_image: sd.cover_image,
      card_count: sd.variants.length,
      unique_card_count: cards.length,
      synced_at: sd.synced_at,
      price_updated_at: sd.price_updated_at,
      synced: true,
    };
    return { set: setOut, cards };
  },

  async searchCards(params: Record<string, string | number | boolean | undefined>) {
    const [allV, specs, baseTr] = await Promise.all([
      getAllVariantsByCard(),
      loadCardSpecs(),
      loadTranslations(),
    ]);
    const manuals = readLocalManualTr();

    const q = String(params.q || '');
    const match = params.match === 'or' ? 'or' : 'and';
    const setSlug = params.set_slug ? String(params.set_slug) : '';
    const cardType = params.card_type ? String(params.card_type) : '';
    const color = params.color ? String(params.color) : '';
    const bloomStage = params.bloom_stage ? String(params.bloom_stage) : '';
    const supportType = params.support_type ? String(params.support_type) : '';
    const rarity = params.rarity ? String(params.rarity) : '';
    const tag = params.tag ? String(params.tag).toLowerCase() : '';
    const inStockOnly = Boolean(params.in_stock_only);
    const sort = String(params.sort || 'card_id');
    const limit = Number(params.limit) || 60;
    const offset = Number(params.offset) || 0;
    const tokens = q.split(/\s+/).map((t) => t.trim().toLowerCase()).filter(Boolean);

    const records: CardRecord[] = [];
    for (const [cid, vlist] of Object.entries(allV)) {
      const scopedV = setSlug ? vlist.filter((v) => v.set_slug === setSlug) : vlist;
      if (!scopedV.length) continue;
      const rec = assembleCardRecord(
        cid,
        setSlug || vlist[0]?.set_slug || '',
        scopedV,
        vlist,
        specs[cid],
        manuals[cid] || baseTr[cid]
      );
      if (cardType && rec.card_type !== cardType) continue;
      if (color && rec.color !== color) continue;
      if (bloomStage && rec.bloom_stage !== bloomStage) continue;
      if (supportType && rec.support_type !== supportType) continue;
      if (rarity && !rec.rarities.includes(rarity)) continue;
      if (tag && !rec.tags.some((t) => t.toLowerCase().includes(tag))) continue;
      if (inStockOnly && !rec.in_stock) continue;
      if (tokens.length) {
        const hay = cardSearchText(rec);
        if (match === 'and' && !tokens.every((tk) => hay.includes(tk))) continue;
        if (match === 'or' && !tokens.some((tk) => hay.includes(tk))) continue;
      }
      records.push(rec);
    }

    if (sort === 'price_asc') {
      records.sort((a, b) => {
        const az = a.min_price_jpy === 0 ? 1 : 0;
        const bz = b.min_price_jpy === 0 ? 1 : 0;
        return az !== bz ? az - bz : a.min_price_jpy - b.min_price_jpy || a.card_id.localeCompare(b.card_id);
      });
    } else if (sort === 'price_desc') {
      records.sort((a, b) => b.max_price_jpy - a.max_price_jpy || a.card_id.localeCompare(b.card_id));
    } else if (sort === 'hp_desc') {
      records.sort((a, b) => (b.hp || 0) - (a.hp || 0) || a.card_id.localeCompare(b.card_id));
    } else {
      records.sort((a, b) => a.card_id.localeCompare(b.card_id));
    }

    return {
      total: records.length,
      offset,
      limit,
      cards: records.slice(offset, offset + limit),
    };
  },

  async getCard(cardId: string) {
    const [allV, specs, baseTr, hist] = await Promise.all([
      getAllVariantsByCard(),
      loadCardSpecs(),
      loadTranslations(),
      loadPriceHistory(),
    ]);
    const manuals = readLocalManualTr();
    const variants = allV[cardId] || [];
    const spec = specs[cardId];
    if (!variants.length && !spec) throw new Error('找不到此卡片');
    const card = assembleCardRecord(
      cardId,
      variants[0]?.set_slug || '',
      variants,
      variants,
      spec,
      manuals[cardId] || baseTr[cardId]
    );
    const priceHistory: Record<string, { date: string; price: number }[]> = {};
    const prefix = `${cardId}|`;
    Object.entries(hist).forEach(([k, pts]) => {
      if (k.startsWith(prefix)) priceHistory[k.slice(prefix.length)] = pts;
    });
    return { card, price_history: priceHistory };
  },

  async getCardsByIds(cardIds: string[]): Promise<Record<string, CardRecord>> {
    if (!cardIds.length) return {};
    const [allV, specs, baseTr] = await Promise.all([
      getAllVariantsByCard(),
      loadCardSpecs(),
      loadTranslations(),
    ]);
    const manuals = readLocalManualTr();
    const out: Record<string, CardRecord> = {};
    for (const cid of Array.from(new Set(cardIds))) {
      const vlist = allV[cid] || [];
      const sp = specs[cid];
      if (!vlist.length && !sp) continue;
      out[cid] = assembleCardRecord(
        cid,
        vlist[0]?.set_slug || '',
        vlist,
        vlist,
        sp,
        manuals[cid] || baseTr[cid]
      );
    }
    return out;
  },

  async updateTranslation(cardId: string, body: Partial<CardTranslation>) {
    const tr: CardTranslation = {
      card_id: cardId,
      name_zh: (body.name_zh || '').trim(),
      effect_zh: (body.effect_zh || '').trim(),
      arts_zh: (body.arts_zh || '').trim(),
      oshi_skill_zh: (body.oshi_skill_zh || '').trim(),
      oshi_sp_skill_zh: (body.oshi_sp_skill_zh || '').trim(),
      text_zh: (body.text_zh || '').trim(),
      extra_zh: (body.extra_zh || '').trim(),
      tags_zh: (body.tags_zh || []).map((t) => t.trim()).filter(Boolean),
      source: 'manual',
      updated_at: new Date().toISOString(),
    };
    const manuals = readLocalManualTr();
    manuals[cardId] = tr;
    localStorage.setItem(LS_MANUAL_TR, JSON.stringify(manuals));
    return { translation: tr };
  },

  async listDecks(): Promise<{ decks: DeckEntry[] }> {
    const [allV, specs, banlist] = await Promise.all([
      getAllVariantsByCard(),
      loadCardSpecs(),
      loadBanlist(),
    ]);
    const decks = readLocalDecks();
    return {
      decks: decks.map((deck) => ({ deck, validation: validateDeck(deck, allV, specs, banlist) })),
    };
  },

  async createDeck(body: Partial<Deck> & { name: string }): Promise<DeckEntry> {
    const [allV, specs, banlist] = await Promise.all([
      getAllVariantsByCard(),
      loadCardSpecs(),
      loadBanlist(),
    ]);
    const ts = new Date().toISOString();
    const deck: Deck = {
      id: Math.random().toString(36).slice(2, 10),
      name: body.name.trim() || '未命名牌組',
      oshi_card_id: body.oshi_card_id || null,
      main_cards: body.main_cards || {},
      yell_cards: body.yell_cards || {},
      preferred_variants: body.preferred_variants || {},
      notes: body.notes || '',
      created_at: ts,
      updated_at: ts,
    };
    const decks = readLocalDecks();
    decks.push(deck);
    writeLocalDecks(decks);
    return { deck, validation: validateDeck(deck, allV, specs, banlist) };
  },

  async updateDeck(id: string, body: Partial<Deck> & { name: string }): Promise<DeckEntry> {
    const [allV, specs, banlist] = await Promise.all([
      getAllVariantsByCard(),
      loadCardSpecs(),
      loadBanlist(),
    ]);
    const decks = readLocalDecks();
    const idx = decks.findIndex((d) => d.id === id);
    if (idx < 0) throw new Error('找不到此牌組');
    const updated: Deck = {
      ...decks[idx],
      name: body.name.trim() || decks[idx].name,
      oshi_card_id: body.oshi_card_id ?? null,
      main_cards: Object.fromEntries(
        Object.entries(body.main_cards || {}).filter(([, n]) => n > 0)
      ),
      yell_cards: Object.fromEntries(
        Object.entries(body.yell_cards || {}).filter(([, n]) => n > 0)
      ),
      preferred_variants: body.preferred_variants || {},
      notes: body.notes ?? decks[idx].notes,
      updated_at: new Date().toISOString(),
    };
    decks[idx] = updated;
    writeLocalDecks(decks);
    return { deck: updated, validation: validateDeck(updated, allV, specs, banlist) };
  },

  async deleteDeck(id: string): Promise<{ ok: boolean }> {
    writeLocalDecks(readLocalDecks().filter((d) => d.id !== id));
    return { ok: true };
  },

  async discoverSets(): Promise<{ total: number; sets: SetSummary[] }> {
    const sets = await loadManifest();
    return { total: sets.length, sets };
  },

  async syncSet(): Promise<{ task_id: string }> {
    throw new Error('公開版由系統每日自動更新');
  },

  async syncAll(): Promise<{ task_id: string }> {
    throw new Error('公開版由系統每日自動更新');
  },

  async translateMissing(): Promise<{ task_id: string }> {
    throw new Error('公開版由系統每日自動更新');
  },

  async listTasks(): Promise<{ tasks: SyncTaskStatus[] }> {
    return { tasks: [] };
  },

  async getTask(): Promise<SyncTaskStatus> {
    throw new Error('公開版無背景任務');
  },

  async driveStatus(): Promise<DriveStatus> {
    return {
      cli_available: false,
      cli_version: null,
      folder_name: '',
      folder_id: null,
      folder_url: null,
      last_push_at: null,
      last_pull_at: null,
      synced_files: [],
    };
  },

  async drivePush(): Promise<Record<string, unknown>> {
    throw new Error('公開版請使用下方「匯出個人備份」');
  },

  async drivePull(): Promise<Record<string, unknown>> {
    throw new Error('公開版請使用下方「匯入個人備份」');
  },

  async getBanlist(): Promise<BanlistData> {
    return loadBanlist();
  },

  async getMetaSummary(): Promise<MetaSummary> {
    return loadMetaSummary();
  },

  async getMetaEvents(params?: {
    oshi?: string;
    q?: string;
    min_players?: number;
    limit?: number;
  }): Promise<{ total: number; events: MetaEvent[] }> {
    const [events, decks] = await Promise.all([loadMetaEvents(), loadMetaDecks()]);
    const minP = params?.min_players || 0;
    const oshi = (params?.oshi || '').trim().toLowerCase();
    const q = (params?.q || '').trim().toLowerCase();
    const limit = params?.limit || 120;
    const out: MetaEvent[] = [];
    for (const ev of events) {
      if ((ev.joined_player_count || 0) < minP) continue;
      if (
        oshi &&
        !ev.rankings.some(
          (r) =>
            r.oshi.toLowerCase().includes(oshi) || (r.oshi_zh || '').toLowerCase().includes(oshi)
        )
      ) {
        continue;
      }
      if (q) {
        const hay = [
          ev.series_title,
          ev.event_title,
          ev.place,
          ev.rankings.map((r) => `${r.player_name} ${r.oshi} ${r.oshi_zh}`).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push({
        ...ev,
        rankings: ev.rankings.map((r) => ({ ...r, has_deck: Boolean(r.deck_code && decks[r.deck_code]) })),
      });
      if (out.length >= limit) break;
    }
    return { total: out.length, events: out };
  },

  async getMetaDeck(code: string): Promise<ResolvedMetaDeck> {
    const [decks, allV, specs, baseTr] = await Promise.all([
      loadMetaDecks(),
      getAllVariantsByCard(),
      loadCardSpecs(),
      loadTranslations(),
    ]);
    const manuals = readLocalManualTr();
    const dk = decks[code];
    if (!dk) throw new Error('找不到此大賽卡表');

    const resolve = (cid: string): CardRecord | null => {
      const vlist = allV[cid] || [];
      const sp = specs[cid];
      if (!vlist.length && !sp) return null;
      return assembleCardRecord(
        cid,
        vlist[0]?.set_slug || '',
        vlist,
        vlist,
        sp,
        manuals[cid] || baseTr[cid]
      );
    };

    let totalPrice = 0;
    const oshiCard = dk.oshi_card_id ? resolve(dk.oshi_card_id) : null;
    if (oshiCard) totalPrice += oshiCard.min_price_jpy || 0;

    const mainList = Object.entries(dk.main_cards || {}).map(([cid, qty]) => {
      const card = resolve(cid);
      if (card) totalPrice += (card.min_price_jpy || 0) * qty;
      return { card_id: cid, qty, card };
    });
    const yellList = Object.entries(dk.yell_cards || {}).map(([cid, qty]) => {
      const card = resolve(cid);
      if (card) totalPrice += (card.min_price_jpy || 0) * qty;
      return { card_id: cid, qty, card };
    });

    return {
      deck: dk,
      oshi_card: oshiCard,
      main_cards: mainList,
      yell_cards: yellList,
      total_price_jpy: totalPrice,
    };
  },

  async searchDecks(params: DeckSearchParams = {}): Promise<DeckSearchResponse> {
    const idx = await buildSearchableDecksIndex();
    const tokens = (params.q || '')
      .split(/\s+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const oshiQ = (params.oshi || '').trim().toLowerCase();
    const colorQ = (params.color || '').trim();
    const placement = params.placement || 'all';
    const maxPrice = params.max_price || 0;
    const sort = params.sort || 'newest';
    const limit = params.limit || 60;
    const offset = params.offset || 0;

    const filtered = idx.items.filter((it) => {
      if (oshiQ && !it.oshi_jp.toLowerCase().includes(oshiQ) && !it.oshi_zh.toLowerCase().includes(oshiQ)) {
        return false;
      }
      if (colorQ && !it.colors.includes(colorQ)) return false;
      if (placement === 'winner' && it.rank !== 1) return false;
      if (placement === 'top4' && (it.rank === null || it.rank > 4)) return false;
      if (placement === 'wgp' && it.source !== 'wgp_championship') return false;
      if (maxPrice > 0 && it.total_price_jpy > maxPrice) return false;
      if (tokens.length && !tokens.every((tok) => it._hay.includes(tok))) return false;
      return true;
    });

    if (sort === 'price_asc') {
      filtered.sort((a, b) => {
        const az = a.total_price_jpy === 0 ? 1 : 0;
        const bz = b.total_price_jpy === 0 ? 1 : 0;
        return az !== bz
          ? az - bz
          : a.total_price_jpy - b.total_price_jpy || a.deck_code.localeCompare(b.deck_code);
      });
    } else if (sort === 'price_desc') {
      filtered.sort((a, b) => b.total_price_jpy - a.total_price_jpy || a.deck_code.localeCompare(b.deck_code));
    } else if (sort === 'rank') {
      filtered.sort((a, b) => (a.rank || 999) - (b.rank || 999) || b.event_date.localeCompare(a.event_date));
    } else {
      filtered.sort((a, b) => b.event_date.localeCompare(a.event_date) || (a.rank || 999) - (b.rank || 999));
    }

    const page = filtered.slice(offset, offset + limit).map(({ _hay: _unused, ...rest }) => rest);
    return {
      total: filtered.length,
      decks: page,
      facets: idx.facets,
    };
  },

  async syncMeta(): Promise<{ task_id: string }> {
    throw new Error('公開版由系統每日自動更新');
  },

  async getSettings(): Promise<AppSettingsView> {
    return readLocalSettings();
  },

  async updateSettings(body: {
    currency_enabled?: boolean;
    currency_code?: string;
    currency_rate?: number;
  }): Promise<AppSettingsView> {
    const cur = readLocalSettings();
    const next: AppSettingsView = {
      ...cur,
      currency_enabled: body.currency_enabled ?? cur.currency_enabled,
      currency_code: (body.currency_code || cur.currency_code || 'TWD').toUpperCase(),
      currency_rate:
        body.currency_rate && body.currency_rate > 0 ? body.currency_rate : cur.currency_rate,
    };
    localStorage.setItem(LS_SETTINGS, JSON.stringify(next));
    return next;
  },
};
