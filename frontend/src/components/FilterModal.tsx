import React from 'react';
import { RotateCcw, X } from 'lucide-react';
import { EMPTY_FILTERS, type FilterState } from '../types';
import { CARD_TYPE_ZH, COLOR_META, SUPPORT_TYPE_ZH } from '../utils/format';

interface FilterModalProps {
  open: boolean;
  filters: FilterState;
  onChange: (next: FilterState) => void;
  onClose: () => void;
  availableRarities?: string[];
  availableTags?: string[];
}

const CARD_TYPES = ['推しホロメン', 'ホロメン', 'Buzzホロメン', 'サポート', 'エール'];
const COLORS = ['白', '緑', '赤', '青', '紫', '黄', '無'];
const BLOOM_STAGES = ['Debut', '1st', '2nd', 'Spot'];
const SUPPORT_TYPES = ['スタッフ', 'アイテム', 'イベント', 'ツール', 'マスコット', 'ファン'];

export const FilterModal: React.FC<FilterModalProps> = ({
  open,
  filters,
  onChange,
  onClose,
  availableRarities = ['SEC', 'HR', 'OUR', 'UR', 'SR', 'S', 'OSR', 'RR', 'R', 'U', 'C', 'P'],
  availableTags = [],
}) => {
  if (!open) return null;

  const set = <K extends keyof FilterState>(k: K, v: FilterState[K]) =>
    onChange({ ...filters, [k]: v });

  const toggleVal = <K extends keyof FilterState>(k: K, v: string) =>
    onChange({ ...filters, [k]: filters[k] === v ? '' : v });

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl bg-bn-surface border border-bn-border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-bn-surface/95 backdrop-blur px-5 py-3.5 border-b border-bn-border flex items-center justify-between">
          <h3 className="font-bold text-base text-white">篩選與排序</h3>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onChange({ ...EMPTY_FILTERS })}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-bn-surface2 hover:bg-bn-border text-xs text-bn-muted hover:text-white transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重設
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-bn-surface2 text-bn-muted hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 text-sm">
          {/* Keyword */}
          <div>
            <label className="block text-xs font-semibold text-bn-muted mb-2">
              關鍵字（支援空白分隔多詞搜尋卡號 / 卡名 / 日中效果）
            </label>
            <div className="flex gap-2">
              <input
                value={filters.q}
                onChange={(e) => set('q', e.target.value)}
                placeholder="例如：獅白 聯動 抽牌"
                className="flex-1 px-3.5 py-2 rounded-xl bg-bn-rail border border-bn-border text-white placeholder:text-bn-muted/60 focus:outline-none focus:border-bn-mint"
              />
              <div className="flex rounded-xl overflow-hidden border border-bn-border">
                {(['and', 'or'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => set('match', m)}
                    className={`px-3 text-xs font-semibold transition ${
                      filters.match === m
                        ? 'bg-bn-mint text-bn-rail'
                        : 'bg-bn-rail text-bn-muted hover:text-white'
                    }`}
                  >
                    {m === 'and' ? '全部' : '任一'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Sort */}
          <div>
            <div className="text-xs font-semibold text-bn-muted mb-2">排序方式</div>
            <div className="flex flex-wrap gap-2">
              {[
                { v: 'card_id', l: '卡號順序' },
                { v: 'price_desc', l: '價格高 → 低' },
                { v: 'price_asc', l: '價格低 → 高' },
                { v: 'hp_desc', l: 'HP 高 → 低' },
              ].map((opt) => (
                <button
                  key={opt.v}
                  onClick={() => set('sort', opt.v as FilterState['sort'])}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                    filters.sort === opt.v
                      ? 'bg-bn-mint/20 border-bn-mint text-bn-mint'
                      : 'bg-bn-rail border-bn-border text-bn-muted hover:text-white'
                  }`}
                >
                  {opt.l}
                </button>
              ))}
              <label className="inline-flex items-center gap-2 ml-auto text-xs text-bn-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.in_stock_only}
                  onChange={(e) => set('in_stock_only', e.target.checked)}
                  className="accent-bn-mint"
                />
                僅顯示有庫存
              </label>
            </div>
          </div>

          {/* Card type */}
          <div>
            <div className="text-xs font-semibold text-bn-muted mb-2">卡片種類</div>
            <div className="flex flex-wrap gap-2">
              {CARD_TYPES.map((ct) => (
                <button
                  key={ct}
                  onClick={() => toggleVal('card_type', ct)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                    filters.card_type === ct
                      ? 'bg-bn-mint/20 border-bn-mint text-bn-mint'
                      : 'bg-bn-rail border-bn-border text-bn-muted hover:text-white'
                  }`}
                >
                  {CARD_TYPE_ZH[ct]} ({ct})
                </button>
              ))}
            </div>
          </div>

          {/* Color */}
          <div>
            <div className="text-xs font-semibold text-bn-muted mb-2">屬性顏色</div>
            <div className="flex flex-wrap gap-2">
              {COLORS.map((c) => {
                const m = COLOR_META[c];
                const active = filters.color === c;
                return (
                  <button
                    key={c}
                    onClick={() => toggleVal('color', c)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                      active
                        ? 'bg-bn-mint/20 border-bn-mint text-white'
                        : 'bg-bn-rail border-bn-border text-bn-muted hover:text-white'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${m.dot}`} />
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bloom Stage */}
          <div>
            <div className="text-xs font-semibold text-bn-muted mb-2">Bloom 階段</div>
            <div className="flex flex-wrap gap-2">
              {BLOOM_STAGES.map((st) => (
                <button
                  key={st}
                  onClick={() => toggleVal('bloom_stage', st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                    filters.bloom_stage === st
                      ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                      : 'bg-bn-rail border-bn-border text-bn-muted hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Support subtype */}
          <div>
            <div className="text-xs font-semibold text-bn-muted mb-2">支援卡種類</div>
            <div className="flex flex-wrap gap-2">
              {SUPPORT_TYPES.map((st) => (
                <button
                  key={st}
                  onClick={() => toggleVal('support_type', st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                    filters.support_type === st
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                      : 'bg-bn-rail border-bn-border text-bn-muted hover:text-white'
                  }`}
                >
                  {SUPPORT_TYPE_ZH[st]}
                </button>
              ))}
            </div>
          </div>

          {/* Rarity */}
          <div>
            <div className="text-xs font-semibold text-bn-muted mb-2">稀有度</div>
            <div className="flex flex-wrap gap-1.5">
              {availableRarities.map((r) => (
                <button
                  key={r}
                  onClick={() => toggleVal('rarity', r)}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono border transition ${
                    filters.rarity === r
                      ? 'bg-bn-mint/20 border-bn-mint text-bn-mint'
                      : 'bg-bn-rail border-bn-border text-bn-muted hover:text-white'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {/* Tags */}
          <div>
            <div className="text-xs font-semibold text-bn-muted mb-2">特徵標籤 (#)</div>
            <input
              value={filters.tag}
              onChange={(e) => set('tag', e.target.value)}
              placeholder="例如：#FLOW GLOW 或 #5期生 或 #獸耳"
              className="w-full px-3.5 py-2 rounded-xl bg-bn-rail border border-bn-border text-white placeholder:text-bn-muted/60 focus:outline-none focus:border-bn-mint mb-2"
            />
            {availableTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {availableTags.slice(0, 30).map((t) => (
                  <button
                    key={t}
                    onClick={() => toggleVal('tag', t)}
                    className={`px-2 py-0.5 rounded text-[11px] border transition ${
                      filters.tag === t
                        ? 'bg-bn-mint/20 border-bn-mint text-bn-mint'
                        : 'bg-bn-rail border-bn-border text-bn-muted hover:text-white'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 bg-bn-surface/95 backdrop-blur px-5 py-3 border-t border-bn-border flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-bn-mint hover:bg-bn-mintDark text-bn-rail font-bold text-sm transition"
          >
            套用篩選
          </button>
        </div>
      </div>
    </div>
  );
};
