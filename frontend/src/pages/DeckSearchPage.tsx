import React, { useCallback, useEffect, useState } from 'react';
import {
  Compass,
  Copy,
  Eye,
  RotateCcw,
  Search,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import { api } from '../api';
import { CardDetailModal } from '../components/CardDetailModal';
import { TournamentDeckModal } from '../components/TournamentDeckModal';
import { useApp } from '../context/AppContext';
import type {
  CardRecord,
  DeckSearchParams,
  DeckSearchResponse,
  SearchableDeckItem,
} from '../types';
import { COLOR_META, formatConverted, formatJpy } from '../utils/format';

const QUICK_KEYWORDS = [
  '春先和香',
  'マネちゃん',
  '大空昴',
  '星街彗星',
  '兔田佩克拉',
  '櫻巫女',
  '電腦',
  '儒烏風亭螺鈿',
];

const PLACEMENT_OPTIONS: { key: NonNullable<DeckSearchParams['placement']>; label: string }[] = [
  { key: 'all', label: '全部成績' },
  { key: 'winner', label: '冠軍 1st' },
  { key: 'top4', label: '前四 Top 4' },
  { key: 'wgp', label: 'WGP 大賽' },
];

const BUDGET_OPTIONS = [
  { value: 0, label: '預算不限' },
  { value: 5000, label: '≤ ¥5,000' },
  { value: 15000, label: '≤ ¥15,000' },
  { value: 30000, label: '≤ ¥30,000' },
];

const SORT_OPTIONS: { key: NonNullable<DeckSearchParams['sort']>; label: string }[] = [
  { key: 'newest', label: '最新賽事' },
  { key: 'rank', label: '名次優先' },
  { key: 'price_asc', label: '價格由低到高' },
  { key: 'price_desc', label: '價格由高到低' },
];

interface DeckSearchPageProps {
  onLaunchArena: () => void;
}

export const DeckSearchPage: React.FC<DeckSearchPageProps> = ({ onLaunchArena }) => {
  const {
    showTranslation,
    settings,
    createQuickDeck,
    reloadDecks,
    setActiveDeckId,
    setArenaPreset,
    notify,
  } = useApp();

  const [queryInput, setQueryInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [selectedOshi, setSelectedOshi] = useState('');
  const [selectedColor, setSelectedColor] = useState('');
  const [placement, setPlacement] = useState<NonNullable<DeckSearchParams['placement']>>('all');
  const [maxPrice, setMaxPrice] = useState(0);
  const [sort, setSort] = useState<NonNullable<DeckSearchParams['sort']>>('newest');
  const [limit, setLimit] = useState(40);

  const [res, setRes] = useState<DeckSearchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copyingCode, setCopyingCode] = useState<string | null>(null);

  const [modalDeck, setModalDeck] = useState<{ code: string; title: string } | null>(null);
  const [detailCard, setDetailCard] = useState<CardRecord | null>(null);

  const fetchResults = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.searchDecks({
        q: appliedQuery,
        oshi: selectedOshi,
        color: selectedColor,
        placement,
        max_price: maxPrice,
        sort,
        limit,
        offset: 0,
      });
      setRes(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [appliedQuery, selectedOshi, selectedColor, placement, maxPrice, sort, limit]);

  useEffect(() => {
    fetchResults();
  }, [fetchResults]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLimit(40);
    setAppliedQuery(queryInput.trim());
  };

  const handleQuickKeyword = (kw: string) => {
    const next = appliedQuery === kw ? '' : kw;
    setQueryInput(next);
    setAppliedQuery(next);
    setLimit(40);
  };

  const handleReset = () => {
    setQueryInput('');
    setAppliedQuery('');
    setSelectedOshi('');
    setSelectedColor('');
    setPlacement('all');
    setMaxPrice(0);
    setSort('newest');
    setLimit(40);
  };

  const handleCopyDeck = async (item: SearchableDeckItem) => {
    setCopyingCode(item.deck_code);
    try {
      const resolved = await api.getMetaDeck(item.deck_code);
      const deckName = `${item.oshi_zh || item.title} (${item.deck_code})`;
      const created = await createQuickDeck(deckName);
      await api.updateDeck(created.deck.id, {
        name: deckName,
        oshi_card_id: resolved.deck.oshi_card_id,
        main_cards: resolved.deck.main_cards,
        yell_cards: resolved.deck.yell_cards,
        notes: `匯入自牌組檢索 ${item.event_title || item.deck_code} (${item.deck_url})`,
      });
      await reloadDecks();
      setActiveDeckId(created.deck.id);
      notify(`已複製「${deckName}」至我的牌組！`);
    } catch (e) {
      notify(`複製失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCopyingCode(null);
    }
  };

  const handlePlayAgainstAi = (item: SearchableDeckItem) => {
    setArenaPreset({
      type: 'meta',
      deckCode: item.deck_code,
      label: `${item.oshi_zh || item.title} (${item.deck_code})`,
    });
    onLaunchArena();
  };

  const handleOpenTopCard = async (cardId: string) => {
    try {
      const { card } = await api.getCard(cardId);
      setDetailCard(card);
    } catch {
      notify(`無法載入卡片 ${cardId}`);
    }
  };

  const hasFilters = Boolean(
    appliedQuery || selectedOshi || selectedColor || placement !== 'all' || maxPrice > 0
  );

  const topOshis = res?.facets.oshis.slice(0, 10) || [];

  return (
    <div className="p-4 md:p-7 space-y-6">
      {/* Header + Search Bar */}
      <div className="prism-card border prism-border rounded-3xl p-5 md:p-7 space-y-5 relative overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Compass className="w-5 h-5 text-sky-300" />
              <h1 className="text-xl md:text-2xl font-extrabold prism-text">上位牌組檢索</h1>
              {res && (
                <span className="px-2.5 py-0.5 rounded-full bg-bn-mint/15 text-bn-mint border border-bn-mint/30 text-xs font-mono font-bold">
                  {res.total} 副符合
                </span>
              )}
            </div>
            <p className="text-xs text-bn-muted">
              依包含卡片（支援空格多關鍵字 AND）、主推成員、顏色、名次與遊々亭預算快速搜尋大賽上位構築，並可直接帶入 AI 對練場實測
            </p>
          </div>

          {hasFilters && (
            <button
              onClick={handleReset}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-bn-surface border border-bn-border text-xs text-bn-muted hover:text-white transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重設篩選
            </button>
          )}
        </div>

        {/* Main search input */}
        <form onSubmit={handleSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="搜尋包含的卡片（如 春先和香、hBP01-104、大空昴 マネちゃん）…"
              className="w-full pl-11 pr-10 py-3 rounded-full bg-white text-slate-900 placeholder:text-slate-400 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-sky-400 shadow-lg"
            />
            {queryInput && (
              <button
                type="button"
                onClick={() => {
                  setQueryInput('');
                  setAppliedQuery('');
                }}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="px-5 py-3 rounded-full bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail font-extrabold text-sm shadow-prism hover:brightness-110 transition shrink-0"
          >
            檢索
          </button>
        </form>

        {/* Quick card keyword chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-bn-muted mr-1">熱門關鍵字：</span>
          {QUICK_KEYWORDS.map((kw) => {
            const active = appliedQuery === kw;
            return (
              <button
                key={kw}
                onClick={() => handleQuickKeyword(kw)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition ${
                  active
                    ? 'bg-sky-400/25 text-sky-200 border-sky-400/60'
                    : 'bg-bn-rail/70 text-bn-muted border-bn-border hover:text-white hover:border-slate-500'
                }`}
              >
                {kw}
              </button>
            );
          })}
        </div>

        {/* Multi-facet filters */}
        <div className="space-y-3 pt-2 border-t border-slate-700/40">
          {/* Oshi quick filter */}
          {topOshis.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-bn-muted mr-1">主推：</span>
              <button
                onClick={() => {
                  setSelectedOshi('');
                  setLimit(40);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                  !selectedOshi
                    ? 'bg-bn-mint/20 text-bn-mint border-bn-mint/50'
                    : 'bg-bn-rail/60 text-bn-muted border-bn-border hover:text-white'
                }`}
              >
                全部主推
              </button>
              {topOshis.map((o) => {
                const label = showTranslation ? o.oshi_zh : o.oshi_jp || o.oshi_zh;
                const active = selectedOshi === (o.oshi_jp || o.oshi_zh);
                return (
                  <button
                    key={`${o.oshi_zh}-${o.oshi_jp}`}
                    onClick={() => {
                      const val = o.oshi_jp || o.oshi_zh;
                      setSelectedOshi(active ? '' : val);
                      setLimit(40);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                      active
                        ? 'bg-bn-mint/25 text-bn-mint border-bn-mint/60'
                        : 'bg-bn-rail/60 text-slate-300 border-bn-border hover:border-slate-500'
                    }`}
                  >
                    {label} <span className="font-mono text-[10px] opacity-70">{o.count}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Colors + Placement + Budget + Sort */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Colors */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-bn-muted">顏色：</span>
              {(['白', '緑', '赤', '青', '紫', '黄'] as const).map((col) => {
                const m = COLOR_META[col];
                const active = selectedColor === col;
                return (
                  <button
                    key={col}
                    onClick={() => {
                      setSelectedColor(active ? '' : col);
                      setLimit(40);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                      active
                        ? `${m.bg} ${m.text} border-white/50 ring-1 ring-white/30`
                        : 'bg-bn-rail/60 text-bn-muted border-bn-border hover:text-white'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${m.dot}`} />
                    {m.label}
                  </button>
                );
              })}
            </div>

            {/* Placement */}
            <div className="flex items-center gap-1 bg-bn-rail/70 p-1 rounded-xl border border-bn-border">
              {PLACEMENT_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  onClick={() => {
                    setPlacement(opt.key);
                    setLimit(40);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                    placement === opt.key
                      ? 'bg-violet-500/30 text-violet-200 border border-violet-400/40'
                      : 'text-bn-muted hover:text-white border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Budget */}
            <select
              value={maxPrice}
              onChange={(e) => {
                setMaxPrice(Number(e.target.value));
                setLimit(40);
              }}
              className="px-3 py-1.5 rounded-xl bg-bn-rail border border-bn-border text-xs text-white focus:outline-none focus:border-sky-400"
            >
              {BUDGET_OPTIONS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>

            {/* Sort */}
            <select
              value={sort}
              onChange={(e) =>
                setSort(e.target.value as NonNullable<DeckSearchParams['sort']>)
              }
              className="px-3 py-1.5 rounded-xl bg-bn-rail border border-bn-border text-xs text-white focus:outline-none focus:border-sky-400"
            >
              {SORT_OPTIONS.map((s) => (
                <option key={s.key} value={s.key}>
                  排序：{s.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="py-16 text-center text-sm text-bn-muted">正在檢索上位牌組…</div>
      ) : error ? (
        <div className="py-16 text-center text-sm text-rose-300">{error}</div>
      ) : !res || res.decks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-bn-border p-12 text-center space-y-3">
          <div className="text-sm text-bn-muted">找不到符合條件的牌組，試試減少關鍵字或放寬預算限制。</div>
          {hasFilters && (
            <button
              onClick={handleReset}
              className="px-4 py-2 rounded-xl bg-bn-surface border border-bn-border text-xs text-white hover:border-bn-mint"
            >
              清除所有篩選
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {res.decks.map((item) => {
              const converted = formatConverted(item.total_price_jpy, settings);
              const oshiName = showTranslation
                ? item.oshi_zh || item.oshi_jp || item.title
                : item.oshi_jp || item.oshi_zh || item.title;
              const isWinner = item.rank === 1;
              const isWgp = item.source === 'wgp_championship';
              return (
                <div
                  key={item.deck_code}
                  className="prism-card border border-slate-700/50 hover:border-sky-400/50 rounded-2xl p-4 flex flex-col gap-3.5 transition group"
                >
                  {/* Top row: Oshi avatar + title + price */}
                  <div className="flex items-start gap-3">
                    <button
                      onClick={() => item.oshi_card_id && handleOpenTopCard(item.oshi_card_id)}
                      className="w-14 h-[76px] rounded-xl overflow-hidden bg-bn-rail border border-bn-border shrink-0 hover:border-bn-mint transition"
                      title="點擊查看主推詳情"
                    >
                      {item.oshi_image ? (
                        <img
                          src={item.oshi_image}
                          alt={oshiName}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-bn-muted">
                          Oshi
                        </div>
                      )}
                    </button>

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isWgp && (
                          <span className="px-1.5 py-0.5 rounded bg-gradient-to-r from-amber-500/30 to-rose-500/30 text-amber-200 border border-amber-400/40 text-[10px] font-bold">
                            WGP
                          </span>
                        )}
                        {item.rank && (
                          <span
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                              isWinner
                                ? 'bg-amber-400/20 text-amber-200 border-amber-400/50'
                                : 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                            }`}
                          >
                            {isWinner && <Trophy className="w-2.5 h-2.5" />}
                            {isWinner ? '冠軍 1st' : `第 ${item.rank} 名`}
                          </span>
                        )}
                        <span className="text-[10.5px] font-mono text-bn-muted">
                          {item.deck_code}
                        </span>
                        {item.event_date && (
                          <span className="text-[10.5px] font-mono text-slate-400">
                            {item.event_date}
                          </span>
                        )}
                      </div>

                      <h3 className="font-extrabold text-white text-base truncate mt-1">
                        {oshiName}
                        {item.title && item.title !== oshiName && (
                          <span className="text-xs font-normal text-bn-muted ml-2">
                            {item.title}
                          </span>
                        )}
                      </h3>

                      <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-bn-muted">
                        <div className="flex items-center gap-1">
                          {item.colors.map((c) => {
                            const m = COLOR_META[c];
                            return (
                              <span
                                key={c}
                                title={m?.label || c}
                                className={`w-2.5 h-2.5 rounded-full border border-white/20 ${m?.dot || 'bg-slate-400'}`}
                              />
                            );
                          })}
                        </div>
                        {item.event_title && (
                          <span className="truncate max-w-[200px]" title={item.event_title}>
                            {item.event_title}
                          </span>
                        )}
                        {item.player_name && (
                          <span className="text-slate-400 truncate max-w-[100px]">
                            @{item.player_name}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right font-mono shrink-0">
                      <div className="text-[10px] text-bn-muted">遊々亭估價</div>
                      <div className="text-base font-extrabold text-amber-300 leading-tight">
                        {formatJpy(item.total_price_jpy)}
                      </div>
                      {converted && (
                        <div className="text-[10px] text-bn-muted">{converted}</div>
                      )}
                    </div>
                  </div>

                  {/* Top 5 cards preview */}
                  <div className="grid grid-cols-5 gap-2">
                    {item.top_cards.map((tc) => {
                      const cname = showTranslation ? tc.name_zh || tc.name_jp : tc.name_jp;
                      return (
                        <button
                          key={tc.card_id}
                          onClick={() => handleOpenTopCard(tc.card_id)}
                          title={`${cname} (${tc.card_id}) ×${tc.qty}`}
                          className="relative aspect-[5/7] rounded-lg overflow-hidden bg-bn-rail border border-bn-border/80 hover:border-sky-400 transition group/card"
                        >
                          {tc.image_url ? (
                            <img
                              src={tc.image_url}
                              alt={cname}
                              loading="lazy"
                              className="w-full h-full object-cover group-hover/card:scale-105 transition"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[9px] font-mono text-bn-muted p-1 text-center">
                              {tc.card_id}
                            </div>
                          )}
                          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-bn-mint font-mono text-[10px] font-extrabold border border-bn-mint/30">
                            ×{tc.qty}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-700/40">
                    <button
                      onClick={() =>
                        setModalDeck({
                          code: item.deck_code,
                          title: `${oshiName} — ${item.event_title || item.deck_code}`,
                        })
                      }
                      className="flex-1 min-w-[100px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-bn-rail border border-bn-border text-xs font-semibold text-white hover:border-sky-400/60 transition"
                    >
                      <Eye className="w-3.5 h-3.5 text-sky-300" />
                      檢視卡表
                    </button>
                    <button
                      onClick={() => handleCopyDeck(item)}
                      disabled={copyingCode === item.deck_code}
                      className="flex-1 min-w-[100px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-bn-rail border border-bn-border text-xs font-semibold text-white hover:border-bn-mint/60 transition disabled:opacity-50"
                    >
                      <Copy className="w-3.5 h-3.5 text-bn-mint" />
                      {copyingCode === item.deck_code ? '複製中…' : '複製牌組'}
                    </button>
                    <button
                      onClick={() => handlePlayAgainstAi(item)}
                      className="flex-1 min-w-[115px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail text-xs font-extrabold shadow-prism hover:brightness-110 transition"
                    >
                      <Swords className="w-3.5 h-3.5" />
                      跟 AI 對練
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {res.decks.length < res.total && (
            <div className="flex justify-center pt-2">
              <button
                onClick={() => setLimit((prev) => prev + 40)}
                className="px-6 py-2.5 rounded-full bg-bn-surface border border-sky-400/40 text-sm font-bold text-sky-200 hover:bg-sky-500/20 transition"
              >
                載入更多（已顯示 {res.decks.length} / {res.total}）
              </button>
            </div>
          )}
        </>
      )}

      <TournamentDeckModal
        deckCode={modalDeck?.code || null}
        contextTitle={modalDeck?.title}
        onClose={() => setModalDeck(null)}
        onOpenCard={(card) => setDetailCard(card)}
        onLaunchArena={(deckCode, title) => {
          setModalDeck(null);
          setArenaPreset({ type: 'meta', deckCode, label: title });
          onLaunchArena();
        }}
      />

      <CardDetailModal card={detailCard} onClose={() => setDetailCard(null)} />
    </div>
  );
};
