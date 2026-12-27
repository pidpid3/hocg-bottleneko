import React, { useEffect, useState } from 'react';
import { Copy, ExternalLink, Swords, X } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import type { CardRecord, ResolvedMetaDeck } from '../types';
import { displayCardName, formatConverted, formatJpy } from '../utils/format';

interface TournamentDeckModalProps {
  deckCode: string | null;
  contextTitle?: string;
  onClose: () => void;
  onOpenCard: (card: CardRecord) => void;
  onLaunchArena?: (deckCode: string, title?: string) => void;
}

export const TournamentDeckModal: React.FC<TournamentDeckModalProps> = ({
  deckCode,
  contextTitle,
  onClose,
  onOpenCard,
  onLaunchArena,
}) => {
  const { showTranslation, settings, createQuickDeck, reloadDecks, setActiveDeckId, notify } =
    useApp();
  const [data, setData] = useState<ResolvedMetaDeck | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!deckCode) {
      setData(null);
      return;
    }
    setLoading(true);
    setError('');
    api
      .getMetaDeck(deckCode)
      .then((res) => setData(res))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, [deckCode]);

  if (!deckCode) return null;

  const handleCopyToMyDecks = async () => {
    if (!data) return;
    const oshiName = data.oshi_card ? displayCardName(data.oshi_card, showTranslation) : '上位';
    const deckName = contextTitle || data.deck.title || `${oshiName} 大賽卡組 (${deckCode})`;
    const created = await createQuickDeck(deckName);
    await api.updateDeck(created.deck.id, {
      name: deckName,
      oshi_card_id: data.deck.oshi_card_id,
      main_cards: data.deck.main_cards,
      yell_cards: data.deck.yell_cards,
      notes: `匯入自大賽卡組 ${deckCode} (${data.deck.deck_url})`,
    });
    await reloadDecks();
    setActiveDeckId(created.deck.id);
    notify(`已複製「${deckName}」至我的牌組！`);
  };

  const holomenGroups: Record<string, typeof data extends null ? never : NonNullable<typeof data>['main_cards']> = {
    Debut: [],
    '1st': [],
    '2nd': [],
    Spot: [],
    其他成員: [],
  };
  const supports: NonNullable<typeof data>['main_cards'] = [];

  if (data) {
    data.main_cards.forEach((entry) => {
      const c = entry.card;
      if (c?.card_type === 'サポート') supports.push(entry);
      else if (c?.bloom_stage && c.bloom_stage in holomenGroups) {
        holomenGroups[c.bloom_stage].push(entry);
      } else {
        holomenGroups['其他成員'].push(entry);
      }
    });
  }

  const converted = data ? formatConverted(data.total_price_jpy, settings) : '';

  const renderGrid = (items: { card_id: string; qty: number; card: CardRecord | null }[]) => (
    <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2.5">
      {items.map(({ card_id, qty, card }) => {
        const name = card ? displayCardName(card, showTranslation) : card_id;
        return (
          <button
            key={card_id}
            onClick={() => card && onOpenCard(card)}
            className="group relative rounded-xl overflow-hidden bg-bn-rail border border-bn-border hover:border-sky-400/70 transition text-left"
          >
            <div className="aspect-[5/7] bg-black/40 relative">
              {card?.primary_image_url ? (
                <img
                  src={card.primary_image_url}
                  alt={name}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[10px] font-mono text-bn-muted">
                  {card_id}
                </div>
              )}
              <span className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-md bg-gradient-to-r from-sky-500 to-bn-mint text-bn-rail text-xs font-extrabold shadow">
                ×{qty}
              </span>
            </div>
            <div className="p-1.5">
              <div className="text-[10.5px] font-semibold text-white truncate">{name}</div>
              <div className="flex items-center justify-between text-[9.5px] font-mono mt-0.5">
                <span className="text-bn-muted truncate">{card_id}</span>
                {card && card.min_price_jpy > 0 && (
                  <span className="text-amber-300 shrink-0">{formatJpy(card.min_price_jpy)}</span>
                )}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 md:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] rounded-2xl prism-card border prism-border shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-700/50 flex flex-wrap items-center gap-3 bg-bn-rail/80">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-sky-300">
              <span>DeckLog: {deckCode}</span>
              {data?.deck.deck_url && (
                <a
                  href={data.deck.deck_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:underline"
                >
                  官方連結 <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            <h3 className="text-lg font-extrabold text-white truncate mt-0.5">
              {contextTitle || data?.deck.title || `大賽上位卡組 ${deckCode}`}
            </h3>
          </div>

          {data && (
            <div className="flex items-center gap-3">
              <div className="text-right font-mono">
                <div className="text-[10px] text-bn-muted">預估總價（最低版本）</div>
                <div className="text-lg font-extrabold text-amber-300 leading-none">
                  {formatJpy(data.total_price_jpy)}
                  {converted && <span className="text-xs text-bn-muted ml-1.5">({converted})</span>}
                </div>
              </div>
              <button
                onClick={handleCopyToMyDecks}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-bn-surface border border-bn-mint/50 text-bn-mint font-bold text-xs hover:bg-bn-mint/15 transition"
              >
                <Copy className="w-3.5 h-3.5" />
                複製到我的牌組
              </button>
              {onLaunchArena && deckCode && (
                <button
                  onClick={() =>
                    onLaunchArena(deckCode, contextTitle || data.deck.title || deckCode)
                  }
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-sky-400 to-bn-mint text-bn-rail font-extrabold text-xs shadow-prism hover:brightness-110 transition"
                >
                  <Swords className="w-3.5 h-3.5" />
                  跟 AI 對練
                </button>
              )}
            </div>
          )}

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-bn-surface2 text-bn-muted hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {loading ? (
            <div className="py-16 text-center text-sm text-bn-muted">正在載入上位卡組明細…</div>
          ) : error ? (
            <div className="py-16 text-center text-sm text-rose-300">{error}</div>
          ) : data ? (
            <>
              {/* Oshi */}
              {data.oshi_card && (
                <div>
                  <div className="text-xs font-bold text-bn-mint mb-2">主推成員 (Oshi)</div>
                  <div className="flex items-center gap-4 p-3 rounded-xl bg-bn-rail/70 border border-bn-mint/30">
                    <button onClick={() => data.oshi_card && onOpenCard(data.oshi_card)}>
                      <img
                        src={data.oshi_card.primary_image_url}
                        className="w-16 h-22 rounded-lg object-cover border border-bn-border hover:border-bn-mint"
                      />
                    </button>
                    <div>
                      <div className="font-bold text-white text-base">
                        {displayCardName(data.oshi_card, showTranslation)}
                      </div>
                      <div className="text-xs text-bn-muted font-mono mt-0.5">
                        {data.oshi_card.card_id} • {formatJpy(data.oshi_card.min_price_jpy)}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Holomen by bloom stage */}
              {Object.entries(holomenGroups).map(([stage, items]) => {
                if (!items.length) return null;
                const count = items.reduce((s, x) => s + x.qty, 0);
                return (
                  <div key={stage}>
                    <div className="text-xs font-bold text-sky-300 mb-2">
                      成員：{stage} ({count} 張)
                    </div>
                    {renderGrid(items)}
                  </div>
                );
              })}

              {/* Supports */}
              {supports.length > 0 && (
                <div>
                  <div className="text-xs font-bold text-amber-300 mb-2">
                    支援卡 ({supports.reduce((s, x) => s + x.qty, 0)} 張)
                  </div>
                  {renderGrid(supports)}
                </div>
              )}

              {/* Yell */}
              {data.yell_cards.length > 0 && (
                <div>
                  <div className="text-xs font-bold text-violet-300 mb-2">
                    應援牌組 ({data.yell_cards.reduce((s, x) => s + x.qty, 0)} 張)
                  </div>
                  {renderGrid(data.yell_cards)}
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
