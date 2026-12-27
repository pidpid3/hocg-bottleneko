import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../api';
import type {
  AppSettingsView,
  ArenaDeckPreset,
  CardRecord,
  DeckEntry,
  HealthInfo,
  ViewMode,
} from '../types';

interface AppContextValue {
  showTranslation: boolean;
  toggleTranslation: () => void;
  showPrice: boolean;
  togglePrice: () => void;
  viewMode: ViewMode;
  setViewMode: (m: ViewMode) => void;
  settings: AppSettingsView | null;
  reloadSettings: () => Promise<void>;
  health: HealthInfo | null;
  reloadHealth: () => Promise<void>;
  decks: DeckEntry[];
  reloadDecks: () => Promise<void>;
  activeDeckId: string | null;
  setActiveDeckId: (id: string | null) => void;
  activeDeck: DeckEntry | null;
  deckDrawerOpen: boolean;
  setDeckDrawerOpen: (v: boolean) => void;
  settingsOpen: boolean;
  setSettingsOpen: (v: boolean) => void;
  hideMobileNav: boolean;
  setHideMobileNav: (v: boolean) => void;
  arenaPreset: ArenaDeckPreset | null;
  setArenaPreset: (p: ArenaDeckPreset | null) => void;
  addCardToDeck: (card: CardRecord) => Promise<void>;
  removeCardFromDeck: (card: CardRecord) => Promise<void>;
  createQuickDeck: (name: string) => Promise<DeckEntry>;
  toast: string | null;
  notify: (msg: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [showTranslation, setShowTranslation] = useState<boolean>(() => {
    const v = localStorage.getItem('hocg_show_tr');
    return v === null ? true : v === '1';
  });
  const [showPrice, setShowPrice] = useState<boolean>(() => {
    const v = localStorage.getItem('hocg_show_price');
    return v === null ? true : v === '1';
  });
  const [viewMode, setViewModeState] = useState<ViewMode>(() => {
    const v = localStorage.getItem('hocg_view_mode') as ViewMode | null;
    return v === 'grid' || v === 'table' || v === 'info' ? v : 'info';
  });
  const [settings, setSettings] = useState<AppSettingsView | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [decks, setDecks] = useState<DeckEntry[]>([]);
  const [activeDeckId, setActiveDeckId] = useState<string | null>(() =>
    localStorage.getItem('hocg_active_deck')
  );
  const [deckDrawerOpen, setDeckDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hideMobileNav, setHideMobileNav] = useState(false);
  const [arenaPreset, setArenaPreset] = useState<ArenaDeckPreset | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  const toggleTranslation = useCallback(() => {
    setShowTranslation((prev) => {
      const next = !prev;
      localStorage.setItem('hocg_show_tr', next ? '1' : '0');
      return next;
    });
  }, []);

  const togglePrice = useCallback(() => {
    setShowPrice((prev) => {
      const next = !prev;
      localStorage.setItem('hocg_show_price', next ? '1' : '0');
      return next;
    });
  }, []);

  const setViewMode = useCallback((m: ViewMode) => {
    setViewModeState(m);
    localStorage.setItem('hocg_view_mode', m);
  }, []);

  const reloadSettings = useCallback(async () => {
    try {
      setSettings(await api.getSettings());
    } catch {
      // ignore initial failure
    }
  }, []);

  const reloadHealth = useCallback(async () => {
    try {
      setHealth(await api.health());
    } catch {
      // ignore
    }
  }, []);

  const reloadDecks = useCallback(async () => {
    try {
      const res = await api.listDecks();
      setDecks(res.decks);
      setActiveDeckId((cur) => {
        if (cur && res.decks.some((e) => e.deck.id === cur)) return cur;
        return res.decks[0]?.deck.id ?? null;
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    reloadSettings();
    reloadHealth();
    reloadDecks();
  }, [reloadSettings, reloadHealth, reloadDecks]);

  useEffect(() => {
    if (activeDeckId) localStorage.setItem('hocg_active_deck', activeDeckId);
    else localStorage.removeItem('hocg_active_deck');
  }, [activeDeckId]);

  const activeDeck = decks.find((d) => d.deck.id === activeDeckId) || null;

  const createQuickDeck = useCallback(
    async (name: string) => {
      const entry = await api.createDeck({ name });
      await reloadDecks();
      setActiveDeckId(entry.deck.id);
      return entry;
    },
    [reloadDecks]
  );

  const ensureActiveDeck = useCallback(async (): Promise<DeckEntry> => {
    if (activeDeck) return activeDeck;
    const entry = await createQuickDeck('我的 HOCG 牌組');
    notify('已自動建立「我的 HOCG 牌組」');
    return entry;
  }, [activeDeck, createQuickDeck, notify]);

  const addCardToDeck = useCallback(
    async (card: CardRecord) => {
      const entry = await ensureActiveDeck();
      const d = {
        ...entry.deck,
        main_cards: { ...entry.deck.main_cards },
        yell_cards: { ...entry.deck.yell_cards },
      };
      if (card.card_type === '推しホロメン') {
        d.oshi_card_id = card.card_id;
        notify(`已設為主推：${card.translation?.name_zh || card.name_jp}`);
      } else if (card.card_type === 'エール') {
        d.yell_cards[card.card_id] = (d.yell_cards[card.card_id] || 0) + 1;
      } else {
        const cur = d.main_cards[card.card_id] || 0;
        if (cur >= 4 && !card.unlimited_copies) {
          notify('提醒：此卡一般規則上限為 4 張');
        }
        d.main_cards[card.card_id] = cur + 1;
      }
      const updated = await api.updateDeck(d.id, d);
      setDecks((prev) => prev.map((e) => (e.deck.id === d.id ? updated : e)));
    },
    [ensureActiveDeck, notify]
  );

  const removeCardFromDeck = useCallback(
    async (card: CardRecord) => {
      if (!activeDeck) return;
      const d = {
        ...activeDeck.deck,
        main_cards: { ...activeDeck.deck.main_cards },
        yell_cards: { ...activeDeck.deck.yell_cards },
      };
      if (card.card_type === '推しホロメン') {
        if (d.oshi_card_id === card.card_id) d.oshi_card_id = null;
      } else if (card.card_type === 'エール') {
        const next = (d.yell_cards[card.card_id] || 0) - 1;
        if (next <= 0) delete d.yell_cards[card.card_id];
        else d.yell_cards[card.card_id] = next;
      } else {
        const next = (d.main_cards[card.card_id] || 0) - 1;
        if (next <= 0) delete d.main_cards[card.card_id];
        else d.main_cards[card.card_id] = next;
      }
      const updated = await api.updateDeck(d.id, d);
      setDecks((prev) => prev.map((e) => (e.deck.id === d.id ? updated : e)));
    },
    [activeDeck]
  );

  return (
    <AppContext.Provider
      value={{
        showTranslation,
        toggleTranslation,
        showPrice,
        togglePrice,
        viewMode,
        setViewMode,
        settings,
        reloadSettings,
        health,
        reloadHealth,
        decks,
        reloadDecks,
        activeDeckId,
        setActiveDeckId,
        activeDeck,
        deckDrawerOpen,
        setDeckDrawerOpen,
        settingsOpen,
        setSettingsOpen,
        hideMobileNav,
        setHideMobileNav,
        arenaPreset,
        setArenaPreset,
        addCardToDeck,
        removeCardFromDeck,
        createQuickDeck,
        toast,
        notify,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
