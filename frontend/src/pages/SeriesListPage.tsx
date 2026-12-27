import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { api, IS_STATIC_MODE } from '../api';
import { useApp } from '../context/AppContext';
import type { SetCategory, SetSummary } from '../types';
import { CATEGORY_LABEL, formatShortDate } from '../utils/format';

interface SeriesListPageProps {
  onOpenSet: (slug: string) => void;
}

const CATS: ('all' | SetCategory)[] = ['all', 'booster', 'starter', 'extra', 'yell', 'promo'];

export const SeriesListPage: React.FC<SeriesListPageProps> = ({ onOpenSet }) => {
  const { showTranslation, notify, reloadHealth } = useApp();
  const [sets, setSets] = useState<SetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<'all' | SetCategory>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'default' | 'name'>('default');
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listSets();
      setSets(res.sets);
    } catch (e) {
      notify(`讀取系列失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleDiscover = async () => {
    setRefreshing(true);
    try {
      const res = await api.discoverSets();
      setSets(res.sets);
      await reloadHealth();
      notify(`已從遊々亭更新系列目錄（共 ${res.total} 個系列）`);
    } catch (e) {
      notify(`更新目錄失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setRefreshing(false);
    }
  };

  const filtered = useMemo(() => {
    let list = sets;
    if (category !== 'all') list = list.filter((s) => s.category === category);
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter(
        (s) =>
          s.code.toLowerCase().includes(q) ||
          s.slug.toLowerCase().includes(q) ||
          s.title_jp.toLowerCase().includes(q) ||
          (s.title_zh || '').toLowerCase().includes(q)
      );
    }
    if (sort === 'name') {
      list = [...list].sort((a, b) => a.title_jp.localeCompare(b.title_jp, 'ja'));
    }
    return list;
  }, [sets, category, query, sort]);

  return (
    <div className="p-4 md:p-7 space-y-6">
      {/* Top Bar (BottleNeko white search pill style) */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-lg">
          <Search className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="想看哪個 HOCG 系列？（例如 hBP10、獅白、グローリー）"
            className="w-full pl-11 pr-4 py-2.5 rounded-full bg-white text-slate-900 placeholder:text-slate-400 text-sm font-medium shadow focus:outline-none focus:ring-2 focus:ring-bn-mint"
          />
        </div>

        <div className="flex items-center gap-1.5 bg-bn-surface rounded-full p-1 border border-bn-border text-xs">
          <button
            onClick={() => setSort('default')}
            className={`px-3 py-1.5 rounded-full font-medium transition ${
              sort === 'default' ? 'bg-bn-mint text-bn-rail' : 'text-bn-muted hover:text-white'
            }`}
          >
            彈數
          </button>
          <button
            onClick={() => setSort('name')}
            className={`px-3 py-1.5 rounded-full font-medium transition ${
              sort === 'name' ? 'bg-bn-mint text-bn-rail' : 'text-bn-muted hover:text-white'
            }`}
          >
            名稱
          </button>
        </div>

        {!IS_STATIC_MODE && (
          <button
            onClick={handleDiscover}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-bn-surface hover:bg-bn-surface2 border border-bn-border text-xs text-bn-muted hover:text-white transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            偵測新彈
          </button>
        )}
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap gap-2">
        {CATS.map((c) => {
          const count = c === 'all' ? sets.length : sets.filter((s) => s.category === c).length;
          const active = category === c;
          return (
            <button
              key={c}
              onClick={() => setCategory(c)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                active
                  ? 'bg-bn-mint/20 border-bn-mint text-bn-mint'
                  : 'bg-bn-surface border-bn-border text-bn-muted hover:text-white'
              }`}
            >
              {CATEGORY_LABEL[c]} ({count})
            </button>
          );
        })}
      </div>

      {/* Series 5-col grid */}
      {loading ? (
        <div className="py-20 text-center text-bn-muted text-sm">載入系列資料中…</div>
      ) : filtered.length === 0 ? (
        <div className="py-20 text-center text-bn-muted text-sm">
          找不到符合條件的系列。若尚未抓取資料，請先至「同步與雲端」執行同步。
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {filtered.map((s) => {
            const title = showTranslation && s.title_zh ? s.title_zh : s.title_jp;
            return (
              <button
                key={s.slug}
                onClick={() => onOpenSet(s.slug)}
                className="group text-left rounded-2xl bg-bn-surface border border-bn-border/80 hover:border-bn-mint/70 overflow-hidden transition hover:-translate-y-1 flex flex-col"
              >
                <div className="relative aspect-[4/3] bg-gradient-to-br from-bn-rail via-bn-surface2 to-emerald-950/50 overflow-hidden">
                  {s.cover_image ? (
                    <img
                      src={s.cover_image}
                      alt={s.title_jp}
                      loading="lazy"
                      className="w-full h-full object-cover object-top group-hover:scale-105 transition duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-bn-muted/40 font-mono text-xl font-bold">
                      {s.code}
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-bn-surface via-transparent to-transparent" />
                  <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur border border-bn-mint/40 text-bn-mint text-[11px] font-mono font-bold">
                    {s.code}
                  </span>
                  {s.synced && (
                    <span className="absolute top-2.5 right-2.5 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-medium">
                      {s.unique_card_count} 種
                    </span>
                  )}
                </div>

                <div className="p-3 flex-1 flex flex-col justify-between gap-1.5">
                  <div>
                    <div className="text-sm font-bold text-white leading-snug line-clamp-2 group-hover:text-bn-mint transition">
                      {title}
                    </div>
                    {showTranslation && s.title_zh && s.title_zh !== s.title_jp && (
                      <div className="text-[11px] text-bn-muted truncate mt-0.5">{s.title_jp}</div>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-bn-muted pt-1 border-t border-bn-border/50">
                    <span>{s.synced ? `${s.card_count} 版本` : '未同步'}</span>
                    <span className="font-mono">{formatShortDate(s.price_updated_at)}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
