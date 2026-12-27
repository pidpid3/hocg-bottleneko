import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  ExternalLink,
  Languages,
  Minus,
  Plus,
  Save,
  X,
} from 'lucide-react';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import type { CardRecord, CardTranslation, CardVariant } from '../types';
import {
  COLOR_META,
  cardQtyInDeck,
  displayCardType,
  displaySupportType,
  formatConverted,
  formatJpy,
  formatShortDate,
  tokenizeHocgText,
} from '../utils/format';

interface CardDetailModalProps {
  card: CardRecord | null;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onCardUpdated?: (updated: CardRecord) => void;
}

const HighlightedText: React.FC<{ text: string }> = ({ text }) => {
  if (!text) return <span className="text-bn-muted/70 text-xs">（無）</span>;
  return (
    <div className="space-y-1.5 leading-relaxed text-[13px] whitespace-pre-wrap">
      {text.split('\n').map((line, i) => (
        <p key={i}>
          {tokenizeHocgText(line).map((tk, j) => {
            if (tk.kind === 'effect') {
              return (
                <span
                  key={j}
                  className="inline-block mr-1 px-1.5 py-0.5 rounded bg-bn-mint/20 text-bn-mint border border-bn-mint/35 font-semibold text-[12px]"
                >
                  {tk.text}
                </span>
              );
            }
            if (tk.kind === 'limit') {
              return (
                <span
                  key={j}
                  className="inline-block mr-1 px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-400/35 text-[11px] font-semibold"
                >
                  {tk.text}
                </span>
              );
            }
            if (tk.kind === 'cost') {
              return (
                <span
                  key={j}
                  className="inline-block mr-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/35 text-[11px] font-bold"
                >
                  {tk.text}
                </span>
              );
            }
            if (tk.kind === 'quote') {
              return (
                <span key={j} className="text-sky-300 font-medium">
                  {tk.text}
                </span>
              );
            }
            if (tk.kind === 'damage') {
              return (
                <span key={j} className="text-rose-300 font-bold font-mono">
                  {tk.text}
                </span>
              );
            }
            return <span key={j}>{tk.text}</span>;
          })}
        </p>
      ))}
    </div>
  );
};

const Sparkline: React.FC<{ points: { date: string; price: number }[] }> = ({ points }) => {
  if (!points || points.length < 2) {
    return <div className="text-[11px] text-bn-muted">尚無多日價格走勢（每日更新後自動累積）</div>;
  }
  const w = 260;
  const h = 58;
  const pad = 6;
  const prices = points.map((p) => p.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = max - min || 1;
  const coords = points.map((p, i) => {
    const x = pad + (i / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p.price - min) / span) * (h - pad * 2);
    return `${x},${y}`;
  });
  return (
    <div>
      <svg width="100%" viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
        <polyline
          fill="none"
          stroke="#3ecf8e"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={coords.join(' ')}
        />
      </svg>
      <div className="flex justify-between text-[10px] text-bn-muted font-mono mt-1">
        <span>{points[0].date}</span>
        <span>
          低 {formatJpy(min)} / 高 {formatJpy(max)}
        </span>
        <span>{points[points.length - 1].date}</span>
      </div>
    </div>
  );
};

export const CardDetailModal: React.FC<CardDetailModalProps> = ({
  card,
  onClose,
  onPrev,
  onNext,
  onCardUpdated,
}) => {
  const { showTranslation, settings, activeDeck, addCardToDeck, removeCardFromDeck, notify } =
    useApp();
  const [localTr, setLocalTr] = useState(showTranslation);
  const [selectedVariant, setSelectedVariant] = useState<CardVariant | null>(null);
  const [priceHistory, setPriceHistory] = useState<Record<string, { date: string; price: number }[]>>({});
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Partial<CardTranslation>>({});

  useEffect(() => {
    setLocalTr(showTranslation);
  }, [showTranslation]);

  useEffect(() => {
    if (!card) return;
    setEditing(false);
    const allV = card.all_variants?.length ? card.all_variants : card.variants;
    const initial =
      allV.find((v) => !v.variant_label && !v.image_url.includes('noimage')) || allV[0] || null;
    setSelectedVariant(initial);
    setDraft({
      name_zh: card.translation?.name_zh || '',
      effect_zh: card.translation?.effect_zh || '',
      arts_zh: card.translation?.arts_zh || '',
      oshi_skill_zh: card.translation?.oshi_skill_zh || '',
      oshi_sp_skill_zh: card.translation?.oshi_sp_skill_zh || '',
      text_zh: card.translation?.text_zh || '',
      extra_zh: card.translation?.extra_zh || '',
      tags_zh: card.translation?.tags_zh || card.tags || [],
    });
    api
      .getCard(card.card_id)
      .then((res) => setPriceHistory(res.price_history || {}))
      .catch(() => setPriceHistory({}));
  }, [card]);

  useEffect(() => {
    if (!card) return;
    const onKey = (e: KeyboardEvent) => {
      if (editing) return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && onPrev) onPrev();
      else if (e.key === 'ArrowRight' && onNext) onNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [card, editing, onClose, onPrev, onNext]);

  const variants = useMemo(() => {
    if (!card) return [];
    return card.all_variants?.length ? card.all_variants : card.variants;
  }, [card]);

  if (!card) return null;

  const qty = cardQtyInDeck(activeDeck?.deck || null, card.card_id);
  const tr = card.translation;
  const colorMeta = COLOR_META[card.color] || COLOR_META['無'];

  const showField = (jp: string, zh?: string) => (localTr && zh ? zh : jp);
  const activeImg = selectedVariant?.image_url || card.primary_image_url;
  const activeHistory = selectedVariant ? priceHistory[selectedVariant.rarity] || [] : [];

  const handleSaveTranslation = async () => {
    setSaving(true);
    try {
      const res = await api.updateTranslation(card.card_id, draft);
      const updated: CardRecord = { ...card, translation: res.translation };
      onCardUpdated?.(updated);
      setEditing(false);
      setLocalTr(true);
      notify('已儲存手動繁中翻譯（同步時不會被覆蓋）');
    } catch (err) {
      notify(`儲存失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 md:p-6"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-5xl max-h-[92vh] rounded-2xl bg-bn-surface border border-bn-border shadow-2xl overflow-hidden flex flex-col md:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left: Card image + Prev/Next */}
        <div className="relative md:w-[40%] bg-bn-rail flex flex-col items-center justify-center p-4 md:p-6 shrink-0">
          {onPrev && (
            <button
              onClick={onPrev}
              className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 hover:bg-bn-mint hover:text-bn-rail text-white transition"
              title="上一張 (←)"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          <img
            src={activeImg}
            alt={card.name_jp}
            className="max-h-[38vh] md:max-h-[72vh] w-auto rounded-xl shadow-2xl border border-bn-border/60"
          />
          {onNext && (
            <button
              onClick={onNext}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 hover:bg-bn-mint hover:text-bn-rail text-white transition"
              title="下一張 (→)"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
          {selectedVariant && (
            <div className="mt-3 text-[11px] text-bn-muted flex items-center gap-2 font-mono">
              <span className="px-2 py-0.5 rounded bg-bn-surface2 text-white font-bold">
                {selectedVariant.rarity}
              </span>
              {selectedVariant.variant_label && <span>{selectedVariant.variant_label}</span>}
              <span className="text-amber-300 font-bold">
                {formatJpy(selectedVariant.price_jpy)}
              </span>
            </div>
          )}
        </div>

        {/* Right: Info & Translation & Variants */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Header action bar */}
          <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-bn-border bg-bn-surface2/50">
            <div className="flex items-center gap-1 bg-bn-rail rounded-lg p-1 border border-bn-border">
              <button
                onClick={() => removeCardFromDeck(card)}
                disabled={qty <= 0}
                className="w-7 h-7 rounded hover:bg-bn-surface2 disabled:opacity-30 flex items-center justify-center"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="w-7 text-center text-xs font-bold text-bn-mint">{qty}</span>
              <button
                onClick={() => addCardToDeck(card)}
                className="w-7 h-7 rounded bg-bn-mint/20 hover:bg-bn-mint/35 text-bn-mint flex items-center justify-center"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              onClick={() => setLocalTr((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                localTr
                  ? 'bg-bn-mint/15 border-bn-mint/40 text-bn-mint'
                  : 'bg-bn-rail border-bn-border text-bn-muted hover:text-white'
              }`}
            >
              <Languages className="w-3.5 h-3.5" />
              {localTr ? '顯示繁中翻譯' : '顯示日文原文'}
            </button>

            <button
              onClick={() => setEditing((e) => !e)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                editing
                  ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                  : 'bg-bn-rail border-bn-border text-bn-muted hover:text-white'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              {editing ? '取消編輯' : '編輯翻譯'}
            </button>

            <button
              onClick={onClose}
              className="ml-auto p-1.5 rounded-lg hover:bg-bn-border text-bn-muted hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable content */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Title & badges */}
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-bn-muted font-mono mb-1">
                <span className="px-2 py-0.5 rounded bg-bn-rail border border-bn-border text-bn-text">
                  {card.card_id}
                </span>
                {tr?.source === 'manual' && (
                  <span className="px-2 py-0.5 rounded bg-bn-mint/20 text-bn-mint border border-bn-mint/40">
                    手動校對
                  </span>
                )}
                {tr?.source === 'llm' && (
                  <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-400/40">
                    AI 翻譯
                  </span>
                )}
                {tr?.source === 'auto' && (
                  <span className="px-2 py-0.5 rounded bg-bn-surface2 text-bn-muted border border-bn-border">
                    自動翻譯
                  </span>
                )}
              </div>

              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                {card.color && <span className={`w-3 h-3 rounded-full ${colorMeta.dot}`} />}
                <span>{showField(card.name_jp, tr?.name_zh)}</span>
              </h2>
              {localTr && tr?.name_zh && tr.name_zh !== card.name_jp && (
                <div className="text-xs text-bn-muted mt-0.5">{card.name_jp}</div>
              )}

              <div className="flex flex-wrap gap-1.5 mt-3 text-xs">
                {card.card_type && (
                  <span className="px-2 py-0.5 rounded-md bg-bn-surface2 border border-bn-border text-white">
                    {displayCardType(card.card_type, localTr)}
                  </span>
                )}
                {card.color && (
                  <span className={`px-2 py-0.5 rounded-md ${colorMeta.bg} ${colorMeta.text}`}>
                    屬性：{colorMeta.label}
                  </span>
                )}
                {card.bloom_stage && (
                  <span className="px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 border border-sky-500/30">
                    Bloom：{card.bloom_stage}
                  </span>
                )}
                {card.support_type && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    {displaySupportType(card.support_type, localTr)}
                  </span>
                )}
                {card.hp !== null && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">
                    HP {card.hp}
                  </span>
                )}
                {card.life !== null && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/30 font-mono">
                    LIFE {card.life}
                  </span>
                )}
                {card.baton_pass && (
                  <span className="px-2 py-0.5 rounded-md bg-bn-rail border border-bn-border text-bn-muted">
                    接力費用：{card.baton_pass}
                  </span>
                )}
                {card.unlimited_copies && (
                  <span className="px-2 py-0.5 rounded-md bg-bn-mint/15 text-bn-mint border border-bn-mint/40">
                    可放入任意張數
                  </span>
                )}
              </div>

              {(card.tags?.length > 0 || tr?.tags_zh?.length) && (
                <div className="flex flex-wrap gap-1.5 mt-2.5">
                  {(localTr && tr?.tags_zh?.length ? tr.tags_zh : card.tags).map((t) => (
                    <span
                      key={t}
                      className="px-2 py-0.5 rounded-full bg-bn-rail border border-bn-border/80 text-[11px] text-sky-300/90"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Inline Translation Editor OR Effect Display */}
            {editing ? (
              <div className="rounded-xl bg-bn-rail border border-sky-500/40 p-4 space-y-3 text-xs">
                <div className="font-bold text-sky-300">手動校對繁體中文翻譯（儲存後永久鎖定）</div>
                <div>
                  <label className="block text-bn-muted mb-1">卡名（原文：{card.name_jp}）</label>
                  <input
                    value={draft.name_zh || ''}
                    onChange={(e) => setDraft({ ...draft, name_zh: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg bg-bn-surface border border-bn-border text-white"
                  />
                </div>
                {card.effect_jp && (
                  <div>
                    <label className="block text-bn-muted mb-1">效果</label>
                    <textarea
                      rows={3}
                      value={draft.effect_zh || ''}
                      onChange={(e) => setDraft({ ...draft, effect_zh: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg bg-bn-surface border border-bn-border text-white"
                    />
                  </div>
                )}
                {card.arts_jp && (
                  <div>
                    <label className="block text-bn-muted mb-1">藝能技 / Arts</label>
                    <textarea
                      rows={3}
                      value={draft.arts_zh || ''}
                      onChange={(e) => setDraft({ ...draft, arts_zh: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg bg-bn-surface border border-bn-border text-white"
                    />
                  </div>
                )}
                {card.oshi_skill_jp && (
                  <div>
                    <label className="block text-bn-muted mb-1">主推技能</label>
                    <textarea
                      rows={3}
                      value={draft.oshi_skill_zh || ''}
                      onChange={(e) => setDraft({ ...draft, oshi_skill_zh: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg bg-bn-surface border border-bn-border text-white"
                    />
                  </div>
                )}
                {card.oshi_sp_skill_jp && (
                  <div>
                    <label className="block text-bn-muted mb-1">SP 主推技能</label>
                    <textarea
                      rows={3}
                      value={draft.oshi_sp_skill_zh || ''}
                      onChange={(e) => setDraft({ ...draft, oshi_sp_skill_zh: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg bg-bn-surface border border-bn-border text-white"
                    />
                  </div>
                )}
                {card.text_jp && (
                  <div>
                    <label className="block text-bn-muted mb-1">文字效果</label>
                    <textarea
                      rows={3}
                      value={draft.text_zh || ''}
                      onChange={(e) => setDraft({ ...draft, text_zh: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg bg-bn-surface border border-bn-border text-white"
                    />
                  </div>
                )}
                {card.extra_jp && (
                  <div>
                    <label className="block text-bn-muted mb-1">額外規則 (Extra)</label>
                    <textarea
                      rows={2}
                      value={draft.extra_zh || ''}
                      onChange={(e) => setDraft({ ...draft, extra_zh: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg bg-bn-surface border border-bn-border text-white"
                    />
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    onClick={() => setEditing(false)}
                    className="px-3 py-1.5 rounded-lg bg-bn-surface2 text-bn-muted hover:text-white"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleSaveTranslation}
                    disabled={saving}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-bn-mint text-bn-rail font-bold hover:bg-bn-mintDark disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? '儲存中…' : '儲存翻譯'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {card.oshi_skill_jp && (
                  <div className="rounded-xl bg-bn-rail border border-bn-border p-3.5">
                    <div className="text-[11px] font-bold text-bn-mint mb-1.5">
                      {localTr ? '主推技能' : '推しスキル'}
                    </div>
                    <HighlightedText text={showField(card.oshi_skill_jp, tr?.oshi_skill_zh)} />
                  </div>
                )}
                {card.oshi_sp_skill_jp && (
                  <div className="rounded-xl bg-bn-rail border border-bn-border p-3.5">
                    <div className="text-[11px] font-bold text-rose-300 mb-1.5">
                      {localTr ? 'SP 主推技能' : '推しスキルSP'}
                    </div>
                    <HighlightedText text={showField(card.oshi_sp_skill_jp, tr?.oshi_sp_skill_zh)} />
                  </div>
                )}
                {card.effect_jp && (
                  <div className="rounded-xl bg-bn-rail border border-bn-border p-3.5">
                    <div className="text-[11px] font-bold text-bn-mint mb-1.5">
                      {localTr ? '效果' : '効果'}
                    </div>
                    <HighlightedText text={showField(card.effect_jp, tr?.effect_zh)} />
                  </div>
                )}
                {card.arts_jp && (
                  <div className="rounded-xl bg-bn-rail border border-bn-border p-3.5">
                    <div className="text-[11px] font-bold text-sky-300 mb-1.5">
                      {localTr ? '藝能技 (Arts)' : 'アーツ'}
                    </div>
                    <HighlightedText text={showField(card.arts_jp, tr?.arts_zh)} />
                  </div>
                )}
                {card.text_jp && (
                  <div className="rounded-xl bg-bn-rail border border-bn-border p-3.5">
                    <div className="text-[11px] font-bold text-amber-300 mb-1.5">
                      {localTr ? '卡片效果' : 'テキスト'}
                    </div>
                    <HighlightedText text={showField(card.text_jp, tr?.text_zh)} />
                  </div>
                )}
                {card.extra_jp && (
                  <div className="rounded-xl bg-bn-rail border border-bn-border p-3.5">
                    <div className="text-[11px] font-bold text-bn-muted mb-1.5">
                      {localTr ? '額外規則 (Extra)' : 'エクストラ'}
                    </div>
                    <HighlightedText text={showField(card.extra_jp, tr?.extra_zh)} />
                  </div>
                )}
                {!card.oshi_skill_jp &&
                  !card.oshi_sp_skill_jp &&
                  !card.effect_jp &&
                  !card.arts_jp &&
                  !card.text_jp &&
                  !card.extra_jp && (
                    <div className="rounded-xl bg-bn-rail border border-bn-border p-3.5 text-xs text-bn-muted">
                      此卡無文字效果（或尚未抓取詳細規格）。
                    </div>
                  )}
              </div>
            )}

            {/* Yuyu-tei Price & Version Variants */}
            <div className="rounded-xl bg-bn-rail border border-bn-border p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-white">遊々亭價格與版本</div>
                  <div className="text-[11px] text-bn-muted">
                    更新於 {formatShortDate(selectedVariant?.updated_at)}
                  </div>
                </div>
                {selectedVariant && (
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-lg font-extrabold text-amber-300 font-mono leading-none">
                        {formatJpy(selectedVariant.price_jpy)}
                      </div>
                      {formatConverted(selectedVariant.price_jpy, settings) && (
                        <div className="text-[11px] text-bn-muted font-mono">
                          ≈ {formatConverted(selectedVariant.price_jpy, settings)}
                        </div>
                      )}
                    </div>
                    <a
                      href={selectedVariant.yuyutei_url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-bn-surface2 hover:bg-bn-border text-[11px] text-sky-300 border border-bn-border"
                    >
                      遊々亭
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>

              {/* Variant switcher grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {variants.map((v) => {
                  const active =
                    selectedVariant?.set_slug === v.set_slug &&
                    selectedVariant?.item_id === v.item_id;
                  return (
                    <button
                      key={`${v.set_slug}/${v.item_id}`}
                      onClick={() => setSelectedVariant(v)}
                      className={`flex items-center gap-2 p-2 rounded-lg border text-left transition ${
                        active
                          ? 'bg-bn-mint/15 border-bn-mint'
                          : 'bg-bn-surface border-bn-border hover:border-bn-muted'
                      }`}
                    >
                      <img
                        src={v.thumb_url}
                        alt={v.rarity}
                        className="w-8 h-11 object-cover rounded shrink-0 bg-black"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-bold text-white truncate">
                          {v.rarity}
                          {v.variant_label ? ` ★` : ''}
                        </div>
                        <div className="text-[11px] font-mono font-bold text-amber-300">
                          {formatJpy(v.price_jpy)}
                        </div>
                        <div
                          className={`text-[9px] truncate ${
                            v.in_stock ? 'text-bn-mint' : 'text-rose-300'
                          }`}
                        >
                          {v.stock_text || (v.in_stock ? '有庫存' : '缺貨')}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Sparkline */}
              <div className="pt-2 border-t border-bn-border/60">
                <div className="text-[11px] text-bn-muted mb-1">價格走勢 ({selectedVariant?.rarity})</div>
                <Sparkline points={activeHistory} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
