import { staticApi } from './staticApi';
import type {
  AppSettingsView,
  BanlistData,
  CardRecord,
  CardTranslation,
  Deck,
  DeckEntry,
  DeckSearchParams,
  DeckSearchResponse,
  DriveStatus,
  HealthInfo,
  MetaEvent,
  MetaSummary,
  ResolvedMetaDeck,
  SetSummary,
  SyncTaskStatus,
} from './types';

export const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === 'true';

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let msg = text || `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text);
      if (parsed.detail) msg = String(parsed.detail);
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

const localApi = {
  health: () => req<HealthInfo>('/api/health'),
  listSets: (category?: string, q?: string) => {
    const p = new URLSearchParams();
    if (category && category !== 'all') p.set('category', category);
    if (q) p.set('q', q);
    const qs = p.toString();
    return req<{ sets: SetSummary[] }>(`/api/sets${qs ? `?${qs}` : ''}`);
  },
  getSet: (slug: string) =>
    req<{ set: SetSummary; cards: CardRecord[] }>(`/api/sets/${encodeURIComponent(slug)}`),
  searchCards: (params: Record<string, string | number | boolean | undefined>) => {
    const p = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== false) {
        p.set(k, String(v));
      }
    });
    return req<{ total: number; offset: number; limit: number; cards: CardRecord[] }>(
      `/api/cards/search?${p.toString()}`
    );
  },
  getCard: (cardId: string) =>
    req<{ card: CardRecord; price_history: Record<string, { date: string; price: number }[]> }>(
      `/api/cards/${encodeURIComponent(cardId)}`
    ),
  getCardsByIds: async (cardIds: string[]): Promise<Record<string, CardRecord>> => {
    if (!cardIds.length) return {};
    const res = await req<{ cards: Record<string, CardRecord> }>('/api/cards/batch', {
      method: 'POST',
      body: JSON.stringify({ card_ids: cardIds }),
    });
    return res.cards || {};
  },
  updateTranslation: (cardId: string, body: Partial<CardTranslation>) =>
    req<{ translation: CardTranslation }>(`/api/translations/${encodeURIComponent(cardId)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  listDecks: () => req<{ decks: DeckEntry[] }>('/api/decks'),
  createDeck: (body: Partial<Deck> & { name: string }) =>
    req<DeckEntry>('/api/decks', { method: 'POST', body: JSON.stringify(body) }),
  updateDeck: (id: string, body: Partial<Deck> & { name: string }) =>
    req<DeckEntry>(`/api/decks/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteDeck: (id: string) =>
    req<{ ok: boolean }>(`/api/decks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  discoverSets: () =>
    req<{ total: number; sets: SetSummary[] }>('/api/sync/discover', { method: 'POST' }),
  syncSet: (slug: string, mode: 'full' | 'prices_only', translate = true) =>
    req<{ task_id: string }>(`/api/sync/set/${encodeURIComponent(slug)}`, {
      method: 'POST',
      body: JSON.stringify({ mode, translate }),
    }),
  syncAll: (mode: 'full' | 'prices_only', translate = true, slugs?: string[]) =>
    req<{ task_id: string }>('/api/sync/all', {
      method: 'POST',
      body: JSON.stringify({ mode, translate, slugs }),
    }),
  translateMissing: (force = false) =>
    req<{ task_id: string }>(`/api/sync/translate?force=${force}`, { method: 'POST' }),
  listTasks: () => req<{ tasks: SyncTaskStatus[] }>('/api/tasks'),
  getTask: (id: string) => req<SyncTaskStatus>(`/api/tasks/${encodeURIComponent(id)}`),
  driveStatus: () => req<DriveStatus>('/api/drive/status'),
  drivePush: (force = false) =>
    req<Record<string, unknown>>(`/api/drive/push?force=${force}`, { method: 'POST' }),
  drivePull: () => req<Record<string, unknown>>('/api/drive/pull', { method: 'POST' }),
  getBanlist: () => req<BanlistData>('/api/banlist'),
  getMetaSummary: () => req<MetaSummary>('/api/meta/summary'),
  getMetaEvents: (params?: { oshi?: string; q?: string; min_players?: number; limit?: number }) => {
    const p = new URLSearchParams();
    if (params?.oshi) p.set('oshi', params.oshi);
    if (params?.q) p.set('q', params.q);
    if (params?.min_players) p.set('min_players', String(params.min_players));
    if (params?.limit) p.set('limit', String(params.limit));
    const qs = p.toString();
    return req<{ total: number; events: MetaEvent[] }>(`/api/meta/events${qs ? `?${qs}` : ''}`);
  },
  getMetaDeck: (code: string) =>
    req<ResolvedMetaDeck>(`/api/meta/decks/${encodeURIComponent(code)}`),
  searchDecks: (params: DeckSearchParams = {}) => {
    const p = new URLSearchParams();
    if (params.q) p.set('q', params.q);
    if (params.oshi) p.set('oshi', params.oshi);
    if (params.color) p.set('color', params.color);
    if (params.placement && params.placement !== 'all') p.set('placement', params.placement);
    if (params.max_price && params.max_price > 0) p.set('max_price', String(params.max_price));
    if (params.sort) p.set('sort', params.sort);
    if (params.limit) p.set('limit', String(params.limit));
    if (params.offset) p.set('offset', String(params.offset));
    const qs = p.toString();
    return req<DeckSearchResponse>(`/api/meta/decks/search${qs ? `?${qs}` : ''}`);
  },
  syncMeta: () => req<{ task_id: string }>('/api/sync/meta', { method: 'POST' }),
  getSettings: () => req<AppSettingsView>('/api/settings'),
  updateSettings: (body: {
    translation_provider?: 'free' | 'gemini' | 'openai';
    gemini_api_key?: string;
    openai_api_key?: string;
    currency_enabled?: boolean;
    currency_code?: string;
    currency_rate?: number;
    auto_sync_drive?: boolean;
  }) => req<AppSettingsView>('/api/settings', { method: 'PUT', body: JSON.stringify(body) }),
};

export const api = IS_STATIC_MODE ? staticApi : localApi;
