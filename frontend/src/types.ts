export type SetCategory = 'booster' | 'starter' | 'extra' | 'yell' | 'promo';
export type ViewMode = 'info' | 'grid' | 'table';

export interface SetSummary {
  slug: string;
  code: string;
  title_jp: string;
  title_zh: string;
  category: SetCategory;
  cover_image: string;
  card_count: number;
  unique_card_count: number;
  synced_at: string | null;
  price_updated_at: string | null;
  synced: boolean;
}

export interface CardVariant {
  item_id: string;
  set_slug: string;
  card_id: string;
  name_jp: string;
  rarity: string;
  variant_label: string;
  price_jpy: number;
  stock_text: string;
  in_stock: boolean;
  thumb_url: string;
  image_url: string;
  yuyutei_url: string;
  updated_at: string | null;
}

export interface CardTranslation {
  card_id: string;
  name_zh: string;
  effect_zh: string;
  arts_zh: string;
  oshi_skill_zh: string;
  oshi_sp_skill_zh: string;
  text_zh: string;
  extra_zh: string;
  tags_zh: string[];
  source: 'auto' | 'manual' | 'llm';
  updated_at: string | null;
}

export interface CardRecord {
  card_id: string;
  set_slug: string;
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
  translation: CardTranslation | null;
  variants: CardVariant[];
  all_variants: CardVariant[];
  min_price_jpy: number;
  max_price_jpy: number;
  rarities: string[];
  primary_image_url: string;
  primary_thumb_url: string;
  in_stock: boolean;
}

export interface Deck {
  id: string;
  name: string;
  oshi_card_id: string | null;
  main_cards: Record<string, number>;
  yell_cards: Record<string, number>;
  preferred_variants: Record<string, string>;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface DeckValidation {
  deck_id: string;
  valid: boolean;
  oshi_count: number;
  main_count: number;
  yell_count: number;
  errors: string[];
  warnings: string[];
  total_price_jpy: number;
  color_distribution: Record<string, number>;
  bloom_distribution: Record<string, number>;
  type_distribution: Record<string, number>;
}

export interface DeckEntry {
  deck: Deck;
  validation: DeckValidation;
}

export interface SyncTaskStatus {
  task_id: string;
  kind: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  phase: string;
  current: number;
  total: number;
  message: string;
  logs: string[];
  started_at: string;
  finished_at: string | null;
  error: string | null;
  result: Record<string, unknown>;
}

export interface DriveStatus {
  cli_available: boolean;
  cli_version: string | null;
  folder_name: string;
  folder_id: string | null;
  folder_url: string | null;
  last_push_at: string | null;
  last_pull_at: string | null;
  synced_files: string[];
}

export interface AppSettingsView {
  translation_provider: 'free' | 'gemini' | 'openai';
  gemini_api_key_masked: string;
  openai_api_key_masked: string;
  has_gemini_key: boolean;
  has_openai_key: boolean;
  currency_enabled: boolean;
  currency_code: string;
  currency_rate: number;
  auto_sync_drive: boolean;
}

export interface HealthInfo {
  ok: boolean;
  sets_total: number;
  sets_synced: number;
  unique_cards: number;
  translated_cards: number;
  manual_translations: number;
}

export interface FilterState {
  q: string;
  match: 'and' | 'or';
  card_type: string;
  color: string;
  bloom_stage: string;
  support_type: string;
  rarity: string;
  tag: string;
  in_stock_only: boolean;
  sort: 'card_id' | 'price_asc' | 'price_desc' | 'hp_desc';
}

export const EMPTY_FILTERS: FilterState = {
  q: '',
  match: 'and',
  card_type: '',
  color: '',
  bloom_stage: '',
  support_type: '',
  rarity: '',
  tag: '',
  in_stock_only: false,
  sort: 'card_id',
};

export interface BanlistEntry {
  card_id: string;
  name_jp: string;
  name_zh: string;
  max_copies: number;
  card_type: string;
  reason_zh: string;
}

export interface BanlistHistoryItem {
  date: string;
  title: string;
  added_limited: { card_id: string; name_zh: string; note: string }[];
  removed: { card_id: string; name_zh: string; note: string }[];
}

export interface BanlistData {
  source_url: string;
  effective_date: string;
  updated_at: string | null;
  forbidden: BanlistEntry[];
  limited: BanlistEntry[];
  history: BanlistHistoryItem[];
}

export interface MetaArchetype {
  oshi_jp: string;
  oshi_zh: string;
  top_cuts: number;
  wins: number;
  top4: number;
  share_pct: number;
  win_share_pct: number;
  weighted_score: number;
  tier: 'T1' | 'T2' | 'T3' | 'Rogue';
  oshi_card_id: string;
  oshi_image: string;
  color: string;
  sample_deck_codes: string[];
}

export interface MetaWindowData {
  events_count: number;
  total_entries: number;
  archetypes: MetaArchetype[];
}

export interface MetaSummary {
  updated_at: string | null;
  reference_date: string;
  total_events: number;
  total_entries?: number;
  total_decks: number;
  sources?: Record<string, number>;
  windows: Record<
    string,
    { all: MetaWindowData; major: MetaWindowData; championship?: MetaWindowData }
  >;
}

export interface MetaRanking {
  rank: number;
  player_name: string;
  oshi: string;
  oshi_zh: string;
  deck_code: string;
  decklog_url: string;
  has_deck?: boolean;
}

export interface MetaEvent {
  event_id: number | string;
  source?: string;
  series_title: string;
  event_title: string;
  event_date: string;
  place: string;
  game_format: string;
  joined_player_count: number;
  max_join_count: number;
  source_url: string;
  rankings: MetaRanking[];
}

export interface MetaDeckRaw {
  deck_code: string;
  title: string;
  deck_url: string;
  oshi_card_id: string | null;
  main_cards: Record<string, number>;
  yell_cards: Record<string, number>;
}

export interface ResolvedMetaDeck {
  deck: MetaDeckRaw;
  oshi_card: CardRecord | null;
  main_cards: { card_id: string; qty: number; card: CardRecord | null }[];
  yell_cards: { card_id: string; qty: number; card: CardRecord | null }[];
  total_price_jpy: number;
}

export interface SearchableDeckTopCard {
  card_id: string;
  qty: number;
  name_jp: string;
  name_zh: string;
  image_url: string;
  card_type: string;
}

export interface SearchableDeckItem {
  deck_code: string;
  title: string;
  oshi_card_id: string | null;
  oshi_jp: string;
  oshi_zh: string;
  oshi_image: string;
  colors: string[];
  event_title: string;
  event_date: string;
  rank: number | null;
  player_name: string;
  source: string;
  joined_player_count: number;
  total_price_jpy: number;
  main_count: number;
  yell_count: number;
  card_ids: string[];
  top_cards: SearchableDeckTopCard[];
  deck_url: string;
}

export interface DeckSearchParams {
  q?: string;
  oshi?: string;
  color?: string;
  placement?: 'all' | 'winner' | 'top4' | 'wgp';
  max_price?: number;
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'rank';
  limit?: number;
  offset?: number;
}

export interface DeckSearchResponse {
  total: number;
  decks: SearchableDeckItem[];
  facets: {
    oshis: { oshi_zh: string; oshi_jp: string; count: number }[];
    colors: string[];
  };
}

export type ArenaDeckPreset =
  | { type: 'meta'; deckCode: string; label?: string }
  | { type: 'user'; deckId: string };
