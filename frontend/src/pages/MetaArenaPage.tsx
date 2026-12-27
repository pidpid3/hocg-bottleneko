import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ExternalLink, MapPin, Search, Trophy, Users, X } from 'lucide-react';
import { api } from '../api';
import { CardDetailModal } from '../components/CardDetailModal';
import { TournamentDeckModal } from '../components/TournamentDeckModal';
import { useApp } from '../context/AppContext';
import type { CardRecord, MetaArchetype, MetaEvent, MetaSummary } from '../types';
import { COLOR_META } from '../utils/format';

const SLICE_COLORS = [
  '#38bdf8',
  '#3ecf8e',
  '#a78bfa',
  '#f472b6',
  '#fbbf24',
  '#fb7185',
  '#2dd4bf',
  '#818cf8',
  '#fb923c',
  '#a3e635',
  '#64748b',
];

const TIER_STYLE: Record<string, { label: string; badge: string; border: string }> = {
  T1: {
    label: 'Tier 1・環境霸主',
    badge: 'bg-gradient-to-r from-emerald-500/30 to-sky-500/30 text-bn-mint border-bn-mint/50',
    border: 'border-bn-mint/35',
  },
  T2: {
    label: 'Tier 2・強力上位',
    badge: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
    border: 'border-sky-400/25',
  },
  T3: {
    label: 'Tier 3・環境對策',
    badge: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
    border: 'border-amber-400/25',
  },
  Rogue: {
    label: 'Rogue・潛力構築',
    badge: 'bg-slate-600/30 text-slate-300 border-slate-500/40',
    border: 'border-slate-700/50',
  },
};

function arcPath(cx: number, cy: number, rOuter: number, rInner: number, startRad: number, endRad: number): string {
  const x1 = cx + rOuter * Math.cos(startRad);
  const y1 = cy + rOuter * Math.sin(startRad);
  const x2 = cx + rOuter * Math.cos(endRad);
  const y2 = cy + rOuter * Math.sin(endRad);
  const x3 = cx + rInner * Math.cos(endRad);
  const y3 = cy + rInner * Math.sin(endRad);
  const x4 = cx + rInner * Math.cos(startRad);
  const y4 = cy + rInner * Math.sin(startRad);
  const large = endRad - startRad > Math.PI ? 1 : 0;
  return [
    `M ${x1} ${y1}`,
    `A ${rOuter} ${rOuter} 0 ${large} 1 ${x2} ${y2}`,
    `L ${x3} ${y3}`,
    `A ${rInner} ${rInner} 0 ${large} 0 ${x4} ${y4}`,
    'Z',
  ].join(' ');
}

export const MetaArenaPage: React.FC<{ onLaunchArena?: () => void }> = ({ onLaunchArena }) => {
  const { showTranslation, setArenaPreset, notify } = useApp();
  const [tab, setTab] = useState<'meta' | 'events'>('meta');
  const [windowKey, setWindowKey] = useState<'14d' | '30d' | '90d' | '180d' | 'all'>('all');
  const [scope, setScope] = useState<'all' | 'major' | 'championship'>('all');
  const [summary, setSummary] = useState<MetaSummary | null>(null);
  const [events, setEvents] = useState<MetaEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const [oshiFilter, setOshiFilter] = useState('');
  const [eventQuery, setEventQuery] = useState('');
  const [onlyWithDeck, setOnlyWithDeck] = useState(false);

  const [deckModal, setDeckModal] = useState<{ code: string; title: string } | null>(null);
  const [cardModal, setCardModal] = useState<CardRecord | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([api.getMetaSummary(), api.getMetaEvents({ limit: 500 })])
      .then(([s, e]) => {
        setSummary(s);
        setEvents(e.events);
      })
      .catch((err) => notify(`讀取環境資料失敗：${err instanceof Error ? err.message : String(err)}`))
      .finally(() => setLoading(false));
  }, []);

  const currentWindow = summary?.windows?.[windowKey]?.[scope] || null;
  const archetypes = currentWindow?.archetypes || [];

  const pieSlices = useMemo(() => {
    const total = currentWindow?.total_entries || 0;
    if (!total || !archetypes.length) return [];
    const top10 = archetypes.slice(0, 10);
    const otherCount = archetypes.slice(10).reduce((s, a) => s + a.top_cuts, 0);
    const items = top10.map((a, i) => ({
      label: showTranslation ? a.oshi_zh || a.oshi_jp : a.oshi_jp,
      oshi_jp: a.oshi_jp,
      count: a.top_cuts,
      wins: a.wins,
      pct: a.share_pct,
      color: SLICE_COLORS[i % SLICE_COLORS.length],
    }));
    if (otherCount > 0) {
      items.push({
        label: '其他 (Others)',
        oshi_jp: '',
        count: otherCount,
        wins: archetypes.slice(10).reduce((s, a) => s + a.wins, 0),
        pct: Math.round((otherCount / total) * 1000) / 10,
        color: '#475569',
      });
    }
    let cur = -Math.PI / 2;
    return items.map((it) => {
      const span = (it.count / total) * Math.PI * 2;
      const start = cur;
      const end = cur + Math.max(span, 0.001);
      cur += span;
      return { ...it, start, end };
    });
  }, [archetypes, currentWindow, showTranslation]);

  const activeSlice = hoveredIdx !== null ? pieSlices[hoveredIdx] : pieSlices[0] || null;

  const tiers: { key: 'T1' | 'T2' | 'T3' | 'Rogue'; items: MetaArchetype[] }[] = (
    ['T1', 'T2', 'T3', 'Rogue'] as const
  )
    .map((k) => ({ key: k, items: archetypes.filter((a) => a.tier === k) }))
    .filter((g) => g.items.length > 0);

  const filteredEvents = useMemo(() => {
    const q = eventQuery.trim().toLowerCase();
    const o = oshiFilter.trim().toLowerCase();
    return events.filter((ev) => {
      if (o) {
        const hit = ev.rankings.some(
          (r) => r.oshi.toLowerCase().includes(o) || (r.oshi_zh || '').toLowerCase().includes(o)
        );
        if (!hit) return false;
      }
      if (onlyWithDeck && !ev.rankings.some((r) => r.has_deck)) return false;
      if (q) {
        const hay = [
          ev.series_title,
          ev.event_title,
          ev.place,
          ev.rankings.map((r) => `${r.player_name} ${r.oshi} ${r.oshi_zh}`).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, eventQuery, oshiFilter, onlyWithDeck]);

  const jumpToOshiEvents = (oshiJp: string) => {
    if (!oshiJp) return;
    setOshiFilter(oshiJp);
    setTab('events');
  };

  return (
    <div className="min-h-screen">
      {/* Prism Hero */}
      <div className="border-b border-slate-700/40 bg-gradient-to-r from-sky-950/40 via-bn-bg to-violet-950/35 px-5 md:px-8 py-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/35 text-sky-300 text-[11px] font-semibold mb-2">
              <Trophy className="w-3 h-3" />
              整合 BushiNavi 官方・WGP 國際錦標賽・社群大賽資料庫
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold prism-text tracking-tight">
              環境 T 表・上位餅圖・大賽卡組
            </h1>
            <p className="text-xs text-bn-muted mt-1 font-mono">
              已收錄 {summary?.total_events || 0} 場賽事 • {(summary?.total_entries || 0).toLocaleString()} 人次上位 • {summary?.total_decks || 0} 份 DeckLog 完整卡表 • 資料截至 {summary?.reference_date || '—'}
            </p>
          </div>

          <div className="flex bg-bn-rail/90 rounded-2xl p-1 border border-slate-700/60">
            <button
              onClick={() => setTab('meta')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                tab === 'meta'
                  ? 'bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail shadow-prism'
                  : 'text-bn-muted hover:text-white'
              }`}
            >
              T 表與上位餅圖
            </button>
            <button
              onClick={() => setTab('events')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                tab === 'events'
                  ? 'bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail shadow-prism'
                  : 'text-bn-muted hover:text-white'
              }`}
            >
              大賽上位卡組
            </button>
          </div>
        </div>
      </div>

      <div className="p-4 md:p-7 space-y-6">
        {loading ? (
          <div className="py-24 text-center text-sm text-bn-muted">載入官方大賽統計中…</div>
        ) : !summary || summary.total_events === 0 ? (
          <div className="py-24 text-center text-sm text-bn-muted">
            尚未同步大賽資料，請執行 `sync-meta` 更新。
          </div>
        ) : tab === 'meta' ? (
          <>
            {/* Window / Scope Controls */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap bg-bn-surface rounded-xl p-1 border border-bn-border text-xs">
                {(
                  [
                    { k: '14d', l: '近 14 天' },
                    { k: '30d', l: '近 30 天' },
                    { k: '90d', l: '近 90 天' },
                    { k: '180d', l: '近 180 天' },
                    { k: 'all', l: '全時期' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.k}
                    onClick={() => setWindowKey(opt.k)}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                      windowKey === opt.k
                        ? 'bg-bn-mint/20 text-bn-mint border border-bn-mint/40'
                        : 'text-bn-muted hover:text-white border border-transparent'
                    }`}
                  >
                    {opt.l}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap bg-bn-surface rounded-xl p-1 border border-bn-border text-xs">
                <button
                  onClick={() => setScope('all')}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                    scope === 'all' ? 'bg-sky-500/20 text-sky-300' : 'text-bn-muted hover:text-white'
                  }`}
                >
                  全部賽事
                </button>
                <button
                  onClick={() => setScope('major')}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                    scope === 'major' ? 'bg-violet-500/20 text-violet-300' : 'text-bn-muted hover:text-white'
                  }`}
                >
                  32人+賽事
                </button>
                <button
                  onClick={() => setScope('championship')}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                    scope === 'championship' ? 'bg-amber-500/20 text-amber-300' : 'text-bn-muted hover:text-white'
                  }`}
                >
                  WGP / 64人+
                </button>
              </div>

              <div className="ml-auto text-xs text-bn-muted font-mono">
                統計樣本：{currentWindow?.events_count || 0} 場 • {currentWindow?.total_entries || 0} 人次上位
              </div>
            </div>

            {/* Interactive SVG Donut Pie Chart */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 prism-card border prism-border rounded-2xl p-6 flex flex-col items-center justify-center">
                <div className="text-sm font-bold text-white self-start mb-3">上位佔比餅圖</div>
                {pieSlices.length === 0 ? (
                  <div className="py-16 text-xs text-bn-muted">此區間暫無足夠賽事樣本</div>
                ) : (
                  <div className="relative w-64 h-64 sm:w-72 sm:h-72">
                    <svg viewBox="0 0 240 240" className="w-full h-full">
                      {pieSlices.map((sl, i) => {
                        const isHover = hoveredIdx === i;
                        return (
                          <path
                            key={sl.label}
                            d={arcPath(120, 120, isHover ? 110 : 102, 62, sl.start, sl.end)}
                            fill={sl.color}
                            opacity={hoveredIdx === null || isHover ? 0.95 : 0.42}
                            stroke="#12161d"
                            strokeWidth="2"
                            className="cursor-pointer transition-all duration-200"
                            onMouseEnter={() => setHoveredIdx(i)}
                            onMouseLeave={() => setHoveredIdx(null)}
                            onClick={() => jumpToOshiEvents(sl.oshi_jp)}
                          />
                        );
                      })}
                    </svg>
                    {activeSlice && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-8">
                        <div className="text-xs font-bold text-white truncate max-w-[110px]">
                          {activeSlice.label}
                        </div>
                        <div className="text-3xl font-extrabold font-mono prism-text leading-tight">
                          {activeSlice.pct}%
                        </div>
                        <div className="text-[11px] text-bn-muted font-mono">
                          {activeSlice.count} 上位・{activeSlice.wins} 優勝
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 prism-card border prism-border rounded-2xl p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-bold text-white">上位分布排行（點擊主推可查相關卡組）</div>
                </div>
                <div className="space-y-2 max-h-[310px] overflow-y-auto pr-1">
                  {pieSlices.map((sl, i) => (
                    <button
                      key={sl.label}
                      onMouseEnter={() => setHoveredIdx(i)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={() => jumpToOshiEvents(sl.oshi_jp)}
                      className={`w-full flex items-center gap-3 p-2 rounded-xl transition text-left border ${
                        hoveredIdx === i
                          ? 'bg-bn-surface2 border-sky-400/40'
                          : 'bg-bn-rail/50 border-transparent hover:border-slate-700'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: sl.color }}
                      />
                      <span className="text-xs font-semibold text-white w-28 truncate">{sl.label}</span>
                      <div className="flex-1 h-2 rounded-full bg-bn-surface2 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${Math.min(100, sl.pct * 2.5)}%`, backgroundColor: sl.color }}
                        />
                      </div>
                      <span className="text-xs font-mono font-bold text-white w-12 text-right">
                        {sl.pct}%
                      </span>
                      <span className="text-[11px] font-mono text-bn-muted w-24 text-right hidden sm:inline">
                        {sl.count}上位 / {sl.wins}冠
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Meta Tier List */}
            <div className="space-y-4">
              <h2 className="text-lg font-extrabold text-white">環境 T 表（依上位率自動分級）</h2>
              {tiers.map(({ key, items }) => {
                const st = TIER_STYLE[key];
                return (
                  <div
                    key={key}
                    className={`prism-card border ${st.border} rounded-2xl p-4 md:p-5 space-y-3`}
                  >
                    <div className="flex items-center gap-2">
                      <span className={`px-3 py-1 rounded-full text-xs font-extrabold border ${st.badge}`}>
                        {st.label}
                      </span>
                      <span className="text-xs text-bn-muted font-mono">{items.length} 種構築</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                      {items.map((a) => {
                        const cm = COLOR_META[a.color];
                        const displayName = showTranslation ? a.oshi_zh || a.oshi_jp : a.oshi_jp;
                        return (
                          <div
                            key={a.oshi_jp}
                            className="group flex items-center gap-3 p-2.5 rounded-xl bg-bn-rail/70 border border-bn-border/80 hover:border-sky-400/50 transition"
                          >
                            {a.oshi_image ? (
                              <img
                                src={a.oshi_image}
                                alt={displayName}
                                className="w-12 h-16 rounded-lg object-cover object-top shrink-0 border border-bn-border"
                              />
                            ) : (
                              <div className="w-12 h-16 rounded-lg bg-bn-surface2 shrink-0 flex items-center justify-center text-[10px] text-bn-muted">
                                OSHI
                              </div>
                            )}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="font-bold text-sm text-white truncate flex items-center gap-1.5">
                                {cm && <span className={`w-2 h-2 rounded-full shrink-0 ${cm.dot}`} />}
                                <span className="truncate">{displayName}</span>
                              </div>
                              {showTranslation && a.oshi_zh && a.oshi_zh !== a.oshi_jp && (
                                <div className="text-[10px] text-bn-muted truncate -mt-0.5">{a.oshi_jp}</div>
                              )}
                              <div className="flex items-center gap-2 text-[11px] font-mono">
                                <span className="text-bn-mint font-bold">{a.share_pct}%</span>
                                <span className="text-bn-muted">{a.top_cuts} 上位</span>
                                <span className="text-amber-300">{a.wins} 冠</span>
                              </div>
                              <div className="flex gap-1.5 pt-0.5">
                                <button
                                  onClick={() => jumpToOshiEvents(a.oshi_jp)}
                                  className="px-2 py-0.5 rounded bg-bn-surface2 hover:bg-sky-500/25 text-[10px] text-sky-300 border border-bn-border"
                                >
                                  看賽事
                                </button>
                                {a.sample_deck_codes.length > 0 && (
                                  <button
                                    onClick={() =>
                                      setDeckModal({
                                        code: a.sample_deck_codes[0],
                                        title: `${displayName} 上位代表卡組`,
                                      })
                                    }
                                    className="px-2 py-0.5 rounded bg-bn-mint/15 hover:bg-bn-mint/30 text-[10px] text-bn-mint border border-bn-mint/35"
                                  >
                                    看卡表
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          /* Tab 2: Tournaments & Winning Decklists */
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  value={eventQuery}
                  onChange={(e) => setEventQuery(e.target.value)}
                  placeholder="搜尋比賽名稱、地點、選手或主推…"
                  className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white text-slate-900 placeholder:text-slate-400 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>

              {oshiFilter && (
                <button
                  onClick={() => setOshiFilter('')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-sky-300 text-xs font-semibold"
                >
                  篩選主推：{oshiFilter}
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              <label className="inline-flex items-center gap-2 text-xs text-bn-muted cursor-pointer ml-auto">
                <input
                  type="checkbox"
                  checked={onlyWithDeck}
                  onChange={(e) => setOnlyWithDeck(e.target.checked)}
                  className="accent-bn-mint"
                />
                僅顯示含完整卡表賽事
              </label>
            </div>

            <div className="text-xs text-bn-muted font-mono">共顯示 {filteredEvents.length} 場賽事</div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {filteredEvents.slice(0, 120).map((ev) => (
                <div
                  key={ev.event_id}
                  className="prism-card border prism-border rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono mb-1">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-400/30">
                          <Calendar className="w-3 h-3" /> {ev.event_date}
                        </span>
                        {ev.source === 'wgp_championship' && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40 font-bold">
                            WGP
                          </span>
                        )}
                        {ev.joined_player_count > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-400/30">
                            <Users className="w-3 h-3" /> {ev.joined_player_count}人
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-sm text-white leading-snug">
                        {ev.series_title || ev.event_title}
                      </h3>
                      <div className="text-[11px] text-bn-muted flex items-center gap-1 mt-0.5 truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="truncate">{ev.event_title} • {ev.place}</span>
                      </div>
                    </div>
                    <a
                      href={ev.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1.5 rounded-lg bg-bn-rail border border-bn-border text-bn-muted hover:text-sky-300 shrink-0"
                      title="前往 BushiNavi 官方頁面"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>

                  <div className="space-y-1.5">
                    {ev.rankings.slice(0, 8).map((rk, i) => {
                      const medal =
                        rk.rank === 1 ? '🥇' : rk.rank === 2 ? '🥈' : rk.rank === 3 ? '🥉' : `#${rk.rank}`;
                      return (
                        <div
                          key={`${rk.rank}-${rk.player_name}-${i}`}
                          className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg bg-bn-rail/70 border border-bn-border/60 text-xs"
                        >
                          <span className="w-7 text-center font-mono font-bold shrink-0">{medal}</span>
                          <span className="font-semibold text-white truncate max-w-[130px]">
                            {showTranslation ? rk.oshi_zh || rk.oshi : rk.oshi}
                          </span>
                          <span className="text-bn-muted truncate flex-1">{rk.player_name}</span>
                          {rk.has_deck ? (
                            <button
                              onClick={() =>
                                setDeckModal({
                                  code: rk.deck_code,
                                  title: `${medal} ${rk.oshi_zh || rk.oshi}（${rk.player_name}）`,
                                })
                              }
                              className="px-2.5 py-1 rounded-md bg-bn-mint/20 hover:bg-bn-mint/35 border border-bn-mint/40 text-bn-mint text-[11px] font-bold shrink-0"
                            >
                              檢視卡組
                            </button>
                          ) : rk.decklog_url ? (
                            <a
                              href={rk.decklog_url}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2 py-1 rounded-md bg-bn-surface2 border border-bn-border text-[10px] text-sky-300 hover:border-sky-400 shrink-0"
                            >
                              DeckLog
                            </a>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <TournamentDeckModal
        deckCode={deckModal?.code || null}
        contextTitle={deckModal?.title}
        onClose={() => setDeckModal(null)}
        onOpenCard={(c) => setCardModal(c)}
        onLaunchArena={
          onLaunchArena
            ? (deckCode, title) => {
                setDeckModal(null);
                setArenaPreset({ type: 'meta', deckCode, label: title });
                onLaunchArena();
              }
            : undefined
        }
      />

      <CardDetailModal card={cardModal} onClose={() => setCardModal(null)} />
    </div>
  );
};
