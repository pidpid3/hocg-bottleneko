import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Minus, Plus, Trash2, X, AlertTriangle } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import type { CardRecord } from '../types';
import { COLOR_META, formatConverted, formatJpy } from '../utils/format';

export const DeckDrawer: React.FC = () => {
  const {
    deckDrawerOpen,
    setDeckDrawerOpen,
    activeDeck,
    decks,
    setActiveDeckId,
    reloadDecks,
    settings,
    showTranslation,
    notify,
    createQuickDeck,
  } = useApp();
  const [cardCache, setCardCache] = useState<Record<string, CardRecord>>({});

  useEffect(() => {
    if (!deckDrawerOpen || !activeDeck) return;
    const ids = new Set<string>();
    if (activeDeck.deck.oshi_card_id) ids.add(activeDeck.deck.oshi_card_id);
    Object.keys(activeDeck.deck.main_cards).forEach((k) => ids.add(k));
    Object.keys(activeDeck.deck.yell_cards).forEach((k) => ids.add(k));
    ids.forEach((cid) => {
      if (!cardCache[cid]) {
        api
          .getCard(cid)
          .then((r) => setCardCache((prev) => ({ ...prev, [cid]: r.card })))
          .catch(() => {});
      }
    });
  }, [deckDrawerOpen, activeDeck]);

  if (!deckDrawerOpen) return null;

  const adjust = async (section: 'main' | 'yell', cid: string, delta: number) => {
    if (!activeDeck) return;
    const d = {
      ...activeDeck.deck,
      main_cards: { ...activeDeck.deck.main_cards },
      yell_cards: { ...activeDeck.deck.yell_cards },
    };
    const map = section === 'main' ? d.main_cards : d.yell_cards;
    const next = (map[cid] || 0) + delta;
    if (next <= 0) delete map[cid];
    else map[cid] = next;
    await api.updateDeck(d.id, d);
    await reloadDecks();
  };

  const clearOshi = async () => {
    if (!activeDeck) return;
    await api.updateDeck(activeDeck.deck.id, { ...activeDeck.deck, oshi_card_id: null });
    await reloadDecks();
  };

  const copyText = () => {
    if (!activeDeck) return;
    const lines: string[] = [`# ${activeDeck.deck.name}`];
    if (activeDeck.deck.oshi_card_id) {
      const c = cardCache[activeDeck.deck.oshi_card_id];
      lines.push(`[主推] 1x ${activeDeck.deck.oshi_card_id} ${c?.translation?.name_zh || c?.name_jp || ''}`);
    }
    lines.push(`[主牌組 ${activeDeck.validation.main_count}/50]`);
    Object.entries(activeDeck.deck.main_cards).forEach(([cid, qty]) => {
      const c = cardCache[cid];
      lines.push(`${qty}x ${cid} ${c?.translation?.name_zh || c?.name_jp || ''}`);
    });
    lines.push(`[應援牌組 ${activeDeck.validation.yell_count}/20]`);
    Object.entries(activeDeck.deck.yell_cards).forEach(([cid, qty]) => {
      const c = cardCache[cid];
      lines.push(`${qty}x ${cid} ${c?.translation?.name_zh || c?.name_jp || ''}`);
    });
    lines.push(`預估總價：${formatJpy(activeDeck.validation.total_price_jpy)}`);
    navigator.clipboard.writeText(lines.join('\n')).then(() => notify('已複製牌組清單'));
  };

  const val = activeDeck?.validation;
  const converted = val ? formatConverted(val.total_price_jpy, settings) : '';

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/40" onClick={() => setDeckDrawerOpen(false)}>
      <aside
        className="w-full max-w-md h-full bg-bn-surface border-l border-bn-border flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-bn-border flex items-center gap-2 bg-bn-rail">
          <select
            value={activeDeck?.deck.id || ''}
            onChange={(e) => setActiveDeckId(e.target.value)}
            className="flex-1 bg-bn-surface2 border border-bn-border rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-bn-mint"
          >
            {decks.length === 0 && <option value="">尚無牌組</option>}
            {decks.map((d) => (
              <option key={d.deck.id} value={d.deck.id}>
                {d.deck.name} ({d.validation.main_count}/50)
              </option>
            ))}
          </select>
          <button
            onClick={() => createQuickDeck(`新牌組 ${decks.length + 1}`)}
            className="px-2.5 py-1.5 rounded-lg bg-bn-mint/20 text-bn-mint border border-bn-mint/35 text-xs font-semibold"
          >
            ＋新牌組
          </button>
          <button
            onClick={() => setDeckDrawerOpen(false)}
            className="p-1.5 rounded-lg hover:bg-bn-surface2 text-bn-muted"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {activeDeck && val ? (
          <>
            <div className="p-4 border-b border-bn-border space-y-2 bg-bn-surface2/40">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-3 font-mono">
                  <span className={val.oshi_count === 1 ? 'text-bn-mint' : 'text-amber-300'}>
                    主推 {val.oshi_count}/1
                  </span>
                  <span className={val.main_count === 50 ? 'text-bn-mint' : 'text-amber-300'}>
                    主牌 {val.main_count}/50
                  </span>
                  <span className={val.yell_count === 20 ? 'text-bn-mint' : 'text-amber-300'}>
                    應援 {val.yell_count}/20
                  </span>
                </div>
                {val.valid ? (
                  <span className="flex items-center gap-1 text-[11px] text-bn-mint font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> 合法
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-[11px] text-amber-300 font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5" /> 構築中
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs text-bn-muted">預估總價（最低版本）</span>
                <div className="text-right font-mono">
                  <span className="text-base font-extrabold text-amber-300">
                    {formatJpy(val.total_price_jpy)}
                  </span>
                  {converted && <span className="text-[11px] text-bn-muted ml-1.5">({converted})</span>}
                </div>
              </div>

              {val.errors.length > 0 && (
                <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 space-y-0.5">
                  {val.errors.slice(0, 3).map((e, i) => (
                    <div key={i}>• {e}</div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {/* Oshi */}
              <div>
                <div className="font-bold text-bn-muted mb-1.5">主推成員 (Oshi)</div>
                {activeDeck.deck.oshi_card_id ? (
                  <div className="flex items-center gap-2 p-2 rounded-lg bg-bn-rail border border-bn-border">
                    {cardCache[activeDeck.deck.oshi_card_id] && (
                      <img
                        src={cardCache[activeDeck.deck.oshi_card_id].primary_thumb_url}
                        className="w-8 h-11 rounded object-cover"
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-white truncate">
                        {showTranslation
                          ? cardCache[activeDeck.deck.oshi_card_id]?.translation?.name_zh ||
                            cardCache[activeDeck.deck.oshi_card_id]?.name_jp ||
                            activeDeck.deck.oshi_card_id
                          : cardCache[activeDeck.deck.oshi_card_id]?.name_jp ||
                            activeDeck.deck.oshi_card_id}
                      </div>
                      <div className="text-[10px] font-mono text-bn-muted">
                        {activeDeck.deck.oshi_card_id}
                      </div>
                    </div>
                    <button onClick={clearOshi} className="p-1 text-rose-300 hover:bg-rose-500/20 rounded">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="text-bn-muted/70 italic">尚未選擇主推成員</div>
                )}
              </div>

              {/* Main */}
              <div>
                <div className="font-bold text-bn-muted mb-1.5">
                  主牌組 ({val.main_count}/50)
                </div>
                <div className="space-y-1.5">
                  {Object.entries(activeDeck.deck.main_cards).map(([cid, qty]) => {
                    const c = cardCache[cid];
                    const cm = c?.color ? COLOR_META[c.color] : null;
                    return (
                      <div
                        key={cid}
                        className="flex items-center gap-2 p-1.5 rounded-lg bg-bn-rail border border-bn-border/80"
                      >
                        {c && (
                          <img src={c.primary_thumb_url} className="w-7 h-10 rounded object-cover shrink-0" />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-white truncate flex items-center gap-1">
                            {cm && <span className={`w-2 h-2 rounded-full ${cm.dot}`} />}
                            <span className="truncate">
                              {showTranslation ? c?.translation?.name_zh || c?.name_jp || cid : c?.name_jp || cid}
                            </span>
                          </div>
                          <div className="text-[10px] text-bn-muted font-mono">
                            {cid} • {formatJpy(c?.min_price_jpy || 0)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => adjust('main', cid, -1)}
                            className="w-6 h-6 rounded bg-bn-surface2 hover:bg-rose-500/30 flex items-center justify-center"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-5 text-center font-bold text-bn-mint">{qty}</span>
                          <button
                            onClick={() => adjust('main', cid, 1)}
                            className="w-6 h-6 rounded bg-bn-surface2 hover:bg-bn-mint/30 flex items-center justify-center"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Yell */}
              <div>
                <div className="font-bold text-bn-muted mb-1.5">
                  應援牌組 ({val.yell_count}/20)
                </div>
                <div className="space-y-1.5">
                  {Object.entries(activeDeck.deck.yell_cards).map(([cid, qty]) => {
                    const c = cardCache[cid];
                    return (
                      <div
                        key={cid}
                        className="flex items-center gap-2 p-1.5 rounded-lg bg-bn-rail border border-bn-border/80"
                      >
                        {c && (
                          <img src={c.primary_thumb_url} className="w-7 h-10 rounded object-cover shrink-0" />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-white truncate">
                            {showTranslation ? c?.translation?.name_zh || c?.name_jp || cid : c?.name_jp || cid}
                          </div>
                          <div className="text-[10px] text-bn-muted font-mono">{cid}</div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => adjust('yell', cid, -1)}
                            className="w-6 h-6 rounded bg-bn-surface2 hover:bg-rose-500/30 flex items-center justify-center"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-5 text-center font-bold text-bn-mint">{qty}</span>
                          <button
                            onClick={() => adjust('yell', cid, 1)}
                            className="w-6 h-6 rounded bg-bn-surface2 hover:bg-bn-mint/30 flex items-center justify-center"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="p-3 border-t border-bn-border flex gap-2">
              <button
                onClick={copyText}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-bn-mint text-bn-rail font-bold text-xs hover:bg-bn-mintDark"
              >
                <Copy className="w-3.5 h-3.5" />
                複製牌組文字清單
              </button>
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-6 text-sm text-bn-muted">
            點擊「＋新牌組」開始組建您的 HOCG 牌組
          </div>
        )}
      </aside>
    </div>
  );
};
