import React, { useEffect, useState } from 'react';
import { Filter, Grid, LayoutGrid, List, Search } from 'lucide-react';
import { api } from '../api';
import { CardDetailModal } from '../components/CardDetailModal';
import { CardTile } from '../components/CardTile';
import { FilterModal } from '../components/FilterModal';
import { useApp } from '../context/AppContext';
import { EMPTY_FILTERS, type CardRecord, type FilterState, type ViewMode } from '../types';

export const GlobalSearchPage: React.FC = () => {
  const { viewMode, setViewMode, notify } = useApp();
  const [filters, setFilters] = useState<FilterState>({ ...EMPTY_FILTERS });
  const [filterOpen, setFilterOpen] = useState(false);
  const [cards, setCards] = useState<CardRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selectedCard, setSelectedCard] = useState<CardRecord | null>(null);
  const limit = 60;

  const runSearch = async (nextOffset = 0, f = filters) => {
    setLoading(true);
    try {
      const res = await api.searchCards({
        q: f.q,
        match: f.match,
        card_type: f.card_type,
        color: f.color,
        bloom_stage: f.bloom_stage,
        support_type: f.support_type,
        rarity: f.rarity,
        tag: f.tag,
        in_stock_only: f.in_stock_only,
        sort: f.sort,
        limit,
        offset: nextOffset,
      });
      setCards(res.cards);
      setTotal(res.total);
      setOffset(nextOffset);
    } catch (e) {
      notify(`搜尋失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => runSearch(0, filters), 200);
    return () => window.clearTimeout(t);
  }, [filters]);

  const activeCount = Object.entries(filters).filter(
    ([k, v]) => k !== 'match' && k !== 'sort' && k !== 'q' && v !== '' && v !== false
  ).length;

  const selIdx = selectedCard ? cards.findIndex((c) => c.card_id === selectedCard.card_id) : -1;

  return (
    <div className="p-4 md:p-7 space-y-5">
      <div className="space-y-3">
        <h1 className="text-xl font-extrabold text-white">全卡搜尋</h1>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-xl">
            <Search className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              placeholder="搜尋全部 43 系列：卡名、卡號、效果關鍵字…"
              className="w-full pl-11 pr-4 py-2.5 rounded-full bg-white text-slate-900 placeholder:text-slate-400 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-bn-mint"
            />
          </div>

          <button
            onClick={() => setFilterOpen(true)}
            className={`flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-semibold border transition ${
              activeCount > 0
                ? 'bg-bn-mint text-bn-rail border-bn-mint'
                : 'bg-bn-surface border-bn-border text-white hover:border-bn-mint'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            進階篩選{activeCount > 0 ? ` (${activeCount})` : ''}
          </button>

          <div className="ml-auto flex items-center bg-bn-rail rounded-xl p-1 border border-bn-border">
            {(
              [
                { k: 'info', Icon: LayoutGrid },
                { k: 'grid', Icon: Grid },
                { k: 'table', Icon: List },
              ] as { k: ViewMode; Icon: React.FC<{ className?: string }> }[]
            ).map(({ k, Icon }) => (
              <button
                key={k}
                onClick={() => setViewMode(k)}
                className={`p-1.5 rounded-lg transition ${
                  viewMode === k ? 'bg-bn-mint text-bn-rail' : 'text-bn-muted hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>
        </div>
        <div className="text-xs text-bn-muted font-mono">
          共找到 <span className="text-bn-mint font-bold">{total}</span> 種卡片
        </div>
      </div>

      {loading ? (
        <div className="py-20 text-center text-bn-muted text-sm">搜尋中…</div>
      ) : cards.length === 0 ? (
        <div className="py-20 text-center text-bn-muted text-sm">找不到符合條件的卡片。</div>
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
                <th className="py-2.5 px-2 text-right">最低價</th>
                <th className="py-2.5 pl-2 pr-3 text-right">牌組</th>
              </tr>
            </thead>
            <tbody>
              {cards.map((c) => (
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
          {cards.map((c) => (
            <CardTile key={c.card_id} card={c} mode={viewMode} onOpen={setSelectedCard} />
          ))}
        </div>
      )}

      {total > limit && (
        <div className="flex items-center justify-center gap-3 pt-4">
          <button
            disabled={offset === 0}
            onClick={() => runSearch(Math.max(0, offset - limit))}
            className="px-4 py-1.5 rounded-lg bg-bn-surface border border-bn-border text-xs disabled:opacity-30 hover:border-bn-mint"
          >
            上一頁
          </button>
          <span className="text-xs text-bn-muted font-mono">
            {Math.floor(offset / limit) + 1} / {Math.ceil(total / limit)}
          </span>
          <button
            disabled={offset + limit >= total}
            onClick={() => runSearch(offset + limit)}
            className="px-4 py-1.5 rounded-lg bg-bn-surface border border-bn-border text-xs disabled:opacity-30 hover:border-bn-mint"
          >
            下一頁
          </button>
        </div>
      )}

      <FilterModal
        open={filterOpen}
        filters={filters}
        onChange={setFilters}
        onClose={() => setFilterOpen(false)}
      />

      <CardDetailModal
        card={selectedCard}
        onClose={() => setSelectedCard(null)}
        onPrev={selIdx > 0 ? () => setSelectedCard(cards[selIdx - 1]) : undefined}
        onNext={
          selIdx >= 0 && selIdx < cards.length - 1 ? () => setSelectedCard(cards[selIdx + 1]) : undefined
        }
        onCardUpdated={(u) => {
          setCards((prev) => prev.map((c) => (c.card_id === u.card_id ? u : c)));
          setSelectedCard(u);
        }}
      />
    </div>
  );
};
