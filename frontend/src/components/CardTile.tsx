import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { CardRecord, ViewMode } from '../types';
import {
  COLOR_META,
  cardQtyInDeck,
  displayCardName,
  displayCardType,
  displaySupportType,
  formatConverted,
  formatJpy,
} from '../utils/format';

interface CardTileProps {
  card: CardRecord;
  mode: ViewMode;
  onOpen: (card: CardRecord) => void;
  showDeckControls?: boolean;
}

export const CardTile: React.FC<CardTileProps> = ({
  card,
  mode,
  onOpen,
  showDeckControls = true,
}) => {
  const { showTranslation, showPrice, settings, activeDeck, addCardToDeck, removeCardFromDeck } =
    useApp();
  const qty = cardQtyInDeck(activeDeck?.deck || null, card.card_id);
  const name = displayCardName(card, showTranslation);
  const colorMeta = COLOR_META[card.color] || {
    label: card.color || '—',
    bg: 'bg-zinc-600/20',
    text: 'text-zinc-300',
    dot: 'bg-zinc-400',
  };
  const converted = formatConverted(card.min_price_jpy, settings);

  if (mode === 'table') {
    return (
      <tr
        onClick={() => onOpen(card)}
        className="border-b border-bn-border/60 hover:bg-bn-surface2/70 cursor-pointer transition text-xs"
      >
        <td className="py-2 pl-3 pr-2 w-12">
          <img
            src={card.primary_thumb_url || card.primary_image_url}
            alt={name}
            loading="lazy"
            className="w-9 h-12 object-cover rounded border border-bn-border bg-bn-rail"
          />
        </td>
        <td className="py-2 px-2">
          <div className="font-semibold text-white flex items-center gap-1.5">
            {card.color && <span className={`w-2 h-2 rounded-full ${colorMeta.dot}`} />}
            <span>{name}</span>
          </div>
          <div className="text-[11px] text-bn-muted flex items-center gap-2 mt-0.5">
            <span className="font-mono">{card.card_id}</span>
            {showTranslation && card.translation?.source === 'manual' && (
              <span className="px-1 rounded bg-bn-mint/20 text-bn-mint text-[9px]">已校對</span>
            )}
          </div>
        </td>
        <td className="py-2 px-2 text-bn-muted hidden sm:table-cell">
          <div>{displayCardType(card.card_type, showTranslation) || '—'}</div>
          {card.bloom_stage && <div className="text-[10px] text-sky-300">{card.bloom_stage}</div>}
          {card.support_type && (
            <div className="text-[10px] text-amber-300">
              {displaySupportType(card.support_type, showTranslation)}
            </div>
          )}
        </td>
        <td className="py-2 px-2 text-center hidden md:table-cell">
          {card.hp !== null ? (
            <span className="font-mono text-white">{card.hp}</span>
          ) : card.life !== null ? (
            <span className="font-mono text-rose-300">♥{card.life}</span>
          ) : (
            <span className="text-bn-muted">—</span>
          )}
        </td>
        <td className="py-2 px-2 text-center hidden md:table-cell">
          <div className="flex flex-wrap justify-center gap-1">
            {card.rarities.slice(0, 3).map((r) => (
              <span
                key={r}
                className="px-1.5 py-0.5 rounded bg-bn-surface2 border border-bn-border text-[10px] text-bn-text"
              >
                {r}
              </span>
            ))}
          </div>
        </td>
        {showPrice && (
          <td className="py-2 px-2 text-right whitespace-nowrap">
            <div className="font-bold text-amber-300 font-mono">
              {formatJpy(card.min_price_jpy)}
            </div>
            {converted && <div className="text-[10px] text-bn-muted">{converted}</div>}
          </td>
        )}
        {showDeckControls && (
          <td
            className="py-2 pl-2 pr-3 text-right whitespace-nowrap"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="inline-flex items-center gap-1">
              {qty > 0 && (
                <>
                  <button
                    onClick={() => removeCardFromDeck(card)}
                    className="w-6 h-6 rounded bg-bn-surface2 hover:bg-rose-500/30 border border-bn-border flex items-center justify-center"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="w-5 text-center font-bold text-bn-mint">{qty}</span>
                </>
              )}
              <button
                onClick={() => addCardToDeck(card)}
                className="w-6 h-6 rounded bg-bn-mint/20 hover:bg-bn-mint/35 border border-bn-mint/40 text-bn-mint flex items-center justify-center"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          </td>
        )}
      </tr>
    );
  }

  if (mode === 'grid') {
    return (
      <div
        onClick={() => onOpen(card)}
        className="group relative rounded-xl overflow-hidden bg-bn-surface border border-bn-border/70 hover:border-bn-mint/70 cursor-pointer transition hover:-translate-y-0.5"
      >
        <div className="aspect-[5/7] bg-bn-rail relative overflow-hidden">
          <img
            src={card.primary_image_url || card.primary_thumb_url}
            alt={name}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-[1.03] transition duration-300"
          />
          {showPrice && card.min_price_jpy > 0 && (
            <div className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur text-[11px] font-bold text-amber-300 font-mono border border-amber-400/30">
              {formatJpy(card.min_price_jpy)}
            </div>
          )}
          {qty > 0 && (
            <div className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-bn-mint text-bn-rail text-[11px] font-extrabold shadow">
              ×{qty}
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-2 pt-6">
            <div className="text-[11px] font-semibold text-white truncate">{name}</div>
            <div className="text-[10px] text-white/70 font-mono truncate">{card.card_id}</div>
          </div>
        </div>
      </div>
    );
  }

  // Default BottleNeko Info Mode (`卡片資訊`)
  return (
    <div
      onClick={() => onOpen(card)}
      className="group flex flex-col rounded-xl bg-bn-surface border border-bn-border/80 hover:border-bn-mint/60 overflow-hidden cursor-pointer transition hover:-translate-y-0.5"
    >
      {showPrice && (
        <div className="flex items-center justify-between px-2.5 py-1.5 bg-bn-rail/70 border-b border-bn-border/60 text-[11px]">
          <span className="font-mono text-bn-muted truncate">{card.rarities.slice(0, 2).join('/')}</span>
          <span className="font-bold font-mono text-amber-300">
            {formatJpy(card.min_price_jpy)}
            {converted ? <span className="text-[10px] text-bn-muted ml-1">({converted})</span> : null}
          </span>
        </div>
      )}

      <div className="relative aspect-[5/7] bg-bn-rail overflow-hidden">
        <img
          src={card.primary_image_url || card.primary_thumb_url}
          alt={name}
          loading="lazy"
          className="w-full h-full object-cover group-hover:scale-[1.03] transition duration-300"
        />
        {qty > 0 && (
          <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-bn-mint text-bn-rail text-[11px] font-extrabold shadow">
            牌組 ×{qty}
          </div>
        )}
        {!card.in_stock && (
          <div className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-rose-300 border border-rose-500/40">
            暫無庫存
          </div>
        )}
      </div>

      <div className="flex-1 flex flex-col p-2.5 gap-1.5">
        <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-bn-muted">
          <span className="truncate">{card.card_id}</span>
          {showTranslation && card.translation?.source === 'manual' && (
            <span className="px-1 rounded bg-bn-mint/15 text-bn-mint shrink-0">校對</span>
          )}
        </div>

        <div className="flex items-start gap-1.5">
          {card.color && (
            <span
              className={`mt-1 w-2.5 h-2.5 rounded-full shrink-0 border border-black/30 ${colorMeta.dot}`}
              title={colorMeta.label}
            />
          )}
          <div className="text-[13px] font-semibold text-white leading-snug line-clamp-2">
            {name}
          </div>
        </div>

        <div className="flex flex-wrap gap-1 mt-auto pt-1 text-[10px]">
          {card.card_type && (
            <span className="px-1.5 py-0.5 rounded bg-bn-surface2 text-bn-text/90 border border-bn-border">
              {displayCardType(card.card_type, showTranslation)}
            </span>
          )}
          {card.bloom_stage && (
            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
              {card.bloom_stage}
            </span>
          )}
          {card.support_type && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
              {displaySupportType(card.support_type, showTranslation)}
            </span>
          )}
          {card.hp !== null && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">
              HP {card.hp}
            </span>
          )}
          {card.life !== null && (
            <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 font-mono">
              LIFE {card.life}
            </span>
          )}
        </div>

        {showDeckControls && (
          <div
            className="flex items-center justify-end gap-1 pt-1 border-t border-bn-border/50"
            onClick={(e) => e.stopPropagation()}
          >
            {qty > 0 && (
              <button
                onClick={() => removeCardFromDeck(card)}
                className="px-2 py-1 rounded-md bg-bn-surface2 hover:bg-rose-500/30 border border-bn-border text-xs transition"
                title="移出牌組"
              >
                <Minus className="w-3 h-3" />
              </button>
            )}
            <button
              onClick={() => addCardToDeck(card)}
              className="flex-1 flex items-center justify-center gap-1 py-1 rounded-md bg-bn-mint/15 hover:bg-bn-mint/30 border border-bn-mint/35 text-bn-mint text-[11px] font-medium transition"
            >
              <Plus className="w-3 h-3" />
              {card.card_type === '推しホロメン' ? '設為主推' : '加入牌組'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
