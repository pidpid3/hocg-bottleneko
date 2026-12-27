import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Filter,
  Grid,
  Layers,
  LayoutGrid,
  List,
  RefreshCw,
  Tag,
} from 'lucide-react';
import { api, IS_STATIC_MODE } from '../api';
import { CardDetailModal } from '../components/CardDetailModal';
import { CardTile } from '../components/CardTile';
import { FilterModal } from '../components/FilterModal';
import { useApp } from '../context/AppContext';
import { EMPTY_FILTERS, type CardRecord, type FilterState, type SetSummary, type ViewMode } from '../types';
import { formatShortDate } from '../utils/format';

interface SeriesDetailPageProps {
  slug: string;
  onBack: () => void;
}

export const SeriesDetailPage: React.FC<SeriesDetailPageProps> = ({ slug, onBack }) => {
  const {
    showTranslation,
    showPrice,
    togglePrice,
    viewMode,
    setViewMode,
    setDeckDrawerOpen,
    activeDeck,
    notify,
  } = useApp();

  const [setInfo, setSetInfo] = useState<SetSummary | null>(null);
  const [cards, setCards] = useState<CardRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<FilterState>({ ...EMPTY_FILTERS });
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedCard, setSelectedCard] = useState<CardRecord | null>(null);
  const [syncing, setSyncing] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getSet(slug);
      setSetInfo(res.set);
      setCards(res.cards);
    } catch (e) {
      notify(`讀取系列失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    setFilters({ ...EMPTY_FILTERS });
  }, [slug]);

  const pollTask = async (taskId: string) => {
    const timer = window.setInterval(async () => {
      try {
        const t = await api.getTask(taskId);
        if (t.status === 'completed') {
          window.clearInterval(timer);
          setSyncing(false);
          notify(t.message || '同步完成');
          load();
        } else if (t.status === 'failed') {
          window.clearInterval(timer);
          setSyncing(false);
          notify(`同步失敗：${t.error || t.message}`);
        }
      } catch {
        window.clearInterval(timer);
        setSyncing(false);
      }
    }, 1500);
  };

  const handleSync = async (mode: 'prices_only' | 'full') => {
    setSyncing(true);
    try {
      const { task_id } = await api.syncSet(slug, mode, true);
      notify(mode === 'prices_only' ? '正在更新遊々亭價格…' : '正在完整同步卡片與翻譯…');
      pollTask(task_id);
    } catch (e) {
      setSyncing(false);
      notify(`啟動同步失敗：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const availableRarities = useMemo(() => {
    const set = new Set<string>();
    cards.forEach((c) => c.rarities.forEach((r) => set.add(r)));
    return Array.from(set);
  }, [cards]);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    cards.forEach((c) => {
      const src = showTranslation && c.translation?.tags_zh?.length ? c.translation.tags_zh : c.tags;
      src.forEach((t) => set.add(t));
    });
    return Array.from(set);
  }, [cards, showTranslation]);

  const filteredCards = useMemo(() => {
    let list = cards.filter((c) => {
      if (filters.card_type && c.card_type !== filters.card_type) return false;
      if (filters.color && c.color !== filters.color) return false;
      if (filters.bloom_stage && c.bloom_stage !== filters.bloom_stage) return false;
      if (filters.support_type && c.support_type !== filters.support_type) return false;
      if (filters.rarity && !c.rarities.includes(filters.rarity)) return false;
      if (filters.in_stock_only && !c.in_stock) return false;
      if (filters.tag) {
        const tl = filters.tag.toLowerCase();
        const allTags = [...c.tags, ...(c.translation?.tags_zh || [])];
        if (!allTags.some((t) => t.toLowerCase().includes(tl))) return false;
      }
      if (filters.q.trim()) {
        const hay = [
          c.card_id,
          c.name_jp,
          c.effect_jp,
          c.arts_jp,
          c.oshi_skill_jp,
          c.oshi_sp_skill_jp,
          c.text_jp,
          c.tags.join(' '),
          c.translation?.name_zh || '',
          c.translation?.effect_zh || '',
          c.translation?.arts_zh || '',
          c.translation?.oshi_skill_zh || '',
          c.translation?.oshi_sp_skill_zh || '',
          c.translation?.text_zh || '',
          (c.translation?.tags_zh || []).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        const terms = filters.q.trim().toLowerCase().split(/\s+/);
        if (filters.match === 'and' && !terms.every((t) => hay.includes(t))) return false;
        if (filters.match === 'or' && !terms.some((t) => hay.includes(t))) return false;
      }
      return true;
    });

    list = [...list];
    if (filters.sort === 'price_asc') {
      list.sort((a, b) => (a.min_price_jpy === 0 ? 1 : b.min_price_jpy === 0 ? -1 : a.min_price_jpy - b.min_price_jpy));
    } else if (filters.sort === 'price_desc') {
      list.sort((a, b) => b.max_price_jpy - a.max_price_jpy);
    } else if (filters.sort === 'hp_desc') {
      list.sort((a, b) => (b.hp || 0) - (a.hp || 0));
    } else {
      list.sort((a, b) => a.card_id.localeCompare(b.card_id));
    }
    return list;
  }, [cards, filters]);

  const activeFilterCount = Object.entries(filters).filter(
    ([k, v]) => k !== 'match' && k !== 'sort' && v !== '' && v !== false
  ).length;

  const selIdx = selectedCard ? filteredCards.findIndex((c) => c.card_id === selectedCard.card_id) : -1;

  const handleCardUpdated = (updated: CardRecord) => {
    setCards((prev) => prev.map((c) => (c.card_id === updated.card_id ? updated : c)));
    setSelectedCard(updated);
  };

  return (
    <div className="min-h-screen">
      {/* BottleNeko Hero Banner */}
      <div className="relative overflow-hidden bg-gradient-to-r from-[#132220] via-[#1a2c2b] to-[#181b20] border-b border-bn-border">
        {setInfo?.cover_image && (
          <img
            src={setInfo.cover_image}
            alt=""
            className="absolute right-0 top-0 h-full w-1/2 object-cover object-top bn-hero-mask opacity-55 pointer-events-none"
          />
        )}
        <div className="relative p-5 md:p-8 space-y-4">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs text-bn-muted hover:text-bn-mint transition"
          >
            <ArrowLeft className="w-4 h-4" />
            返回系列清單
          </button>

          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <span className="px-2.5 py-0.5 rounded-md bg-bn-mint/20 border border-bn-mint/40 text-bn-mint font-mono text-xs font-bold">
                {setInfo?.code || slug.toUpperCase()}
              </span>
              <span className="text-xs text-bn-muted">
                價格更新：{formatShortDate(setInfo?.price_updated_at)}
              </span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-white tracking-tight">
              {showTranslation && setInfo?.title_zh ? setInfo.title_zh : setInfo?.title_jp || slug}
            </h1>
            {showTranslation && setInfo?.title_zh && setInfo.title_zh !== setInfo.title_jp && (
              <div className="text-sm text-bn-muted mt-0.5">{setInfo.title_jp}</div>
            )}
            <div className="text-xs text-bn-muted mt-2 font-mono">
              顯示 {filteredCards.length} / {cards.length} 種卡號（共 {setInfo?.card_count || 0} 個稀有度版本）
            </div>
          </div>

          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              onClick={() => setFilterOpen(true)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
                activeFilterCount > 0
                  ? 'bg-bn-mint text-bn-rail border-bn-mint'
                  : 'bg-bn-surface/90 border-bn-border text-white hover:border-bn-mint'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              篩選{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>

            <button
              onClick={() => setDeckDrawerOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-bn-surface/90 hover:border-bn-mint border border-bn-border text-xs font-semibold text-white transition"
            >
              <Layers className="w-3.5 h-3.5 text-bn-mint" />
              組牌
              {activeDeck && (
                <span className="font-mono text-bn-mint">{activeDeck.validation.main_count}/50</span>
              )}
            </button>

            <button
              onClick={togglePrice}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
                showPrice
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                  : 'bg-bn-surface/90 border-bn-border text-bn-muted hover:text-white'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              {showPrice ? '價格 ¥ 開啟' : '價格 ¥ 關閉'}
            </button>

            {!IS_STATIC_MODE && (
              <button
                onClick={() => handleSync(cards.length ? 'prices_only' : 'full')}
                disabled={syncing}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-bn-surface/90 hover:border-bn-mint border border-bn-border text-xs font-medium text-bn-muted hover:text-white transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {cards.length ? '更新此彈價格' : '同步此彈'}
              </button>
            )}

            {/* View mode switcher */}
            <div className="ml-auto flex items-center bg-bn-rail/80 rounded-xl p-1 border border-bn-border">
              {(
                [
                  { k: 'info', l: '資訊', Icon: LayoutGrid },
                  { k: 'grid', l: '網格', Icon: Grid },
                  { k: 'table', l: '表格', Icon: List },
                ] as { k: ViewMode; l: string; Icon: React.FC<{ className?: string }> }[]
              ).map(({ k, l, Icon }) => (
                <button
                  key={k}
                  onClick={() => setViewMode(k)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                    viewMode === k ? 'bg-bn-mint text-bn-rail' : 'text-bn-muted hover:text-white'
                  }`}
                  title={l}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{l}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 md:p-6">
        {loading ? (
          <div className="py-24 text-center text-bn-muted text-sm">載入卡片資料中…</div>
        ) : filteredCards.length === 0 ? (
          <div className="py-24 text-center text-bn-muted text-sm space-y-3">
            <div>{cards.length === 0 ? '此系列尚未同步資料。' : '沒有符合篩選條件的卡片。'}</div>
            {cards.length === 0 && !IS_STATIC_MODE && (
              <button
                onClick={() => handleSync('full')}
                disabled={syncing}
                className="px-4 py-2 rounded-xl bg-bn-mint text-bn-rail font-bold text-xs"
              >
                立即同步此系列
              </button>
            )}
          </div>
        ) : viewMode === 'table' ? (
          <div className="overflow-x-auto rounded-xl border border-bn-border bg-bn-surface">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-bn-rail text-[11px] text-bn-muted border-b border-bn-border">
                  <th className="py-2.5 pl-3 pr-2">卡圖</th>
                  <th className="py-2.5 px-2">卡名 / 卡號</th>
                  <th className="py-2.5 px-2 hidden sm:table-cell">類型</th>
                  <th className="py-2.5 px-2 text-center hidden md:table-cell">HP / LIFE</th>
                  <th className="py-2.5 px-2 text-center hidden md:table-cell">稀有度</th>
                  {showPrice && <th className="py-2.5 px-2 text-right">最低價</th>}
                  <th className="py-2.5 pl-2 pr-3 text-right">牌組</th>
                </tr>
              </thead>
              <tbody>
                {filteredCards.map((c) => (
                  <CardTile key={c.card_id} card={c} mode="table" onOpen={setSelectedCard} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div
            className={
              viewMode === 'grid'
                ? 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6 gap-3'
                : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4'
            }
          >
            {filteredCards.map((c) => (
              <CardTile key={c.card_id} card={c} mode={viewMode} onOpen={setSelectedCard} />
            ))}
          </div>
        )}
      </div>

      <FilterModal
        open={filterOpen}
        filters={filters}
        onChange={setFilters}
        onClose={() => setFilterOpen(false)}
        availableRarities={availableRarities.length ? availableRarities : undefined}
        availableTags={availableTags}
      />

      <CardDetailModal
        card={selectedCard}
        onClose={() => setSelectedCard(null)}
        onPrev={selIdx > 0 ? () => setSelectedCard(filteredCards[selIdx - 1]) : undefined}
        onNext={
          selIdx >= 0 && selIdx < filteredCards.length - 1
            ? () => setSelectedCard(filteredCards[selIdx + 1])
            : undefined
        }
        onCardUpdated={handleCardUpdated}
      />
    </div>
  );
};
