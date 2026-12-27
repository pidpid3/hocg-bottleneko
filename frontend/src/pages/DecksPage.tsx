import React, { useState } from 'react';
import { CheckCircle2, Edit3, Plus, Swords, Trash2, AlertTriangle } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import { COLOR_META, formatConverted, formatJpy } from '../utils/format';

export const DecksPage: React.FC<{ onLaunchArena?: () => void }> = ({ onLaunchArena }) => {
  const {
    decks,
    reloadDecks,
    activeDeckId,
    setActiveDeckId,
    setDeckDrawerOpen,
    setArenaPreset,
    createQuickDeck,
    settings,
    notify,
  } = useApp();
  const [newName, setNewName] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim() || `我的 HOCG 牌組 ${decks.length + 1}`;
    await createQuickDeck(name);
    setNewName('');
    notify(`已建立牌組「${name}」`);
  };

  const handleRename = async (id: string, curName: string) => {
    const next = window.prompt('輸入新牌組名稱：', curName);
    if (!next || !next.trim()) return;
    const entry = decks.find((d) => d.deck.id === id);
    if (!entry) return;
    await api.updateDeck(id, { ...entry.deck, name: next.trim() });
    await reloadDecks();
  };

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`確定要刪除牌組「${name}」嗎？`)) return;
    await api.deleteDeck(id);
    await reloadDecks();
    notify('已刪除牌組');
  };

  return (
    <div className="p-4 md:p-7 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-white">我的 HOCG 牌組</h1>
          <p className="text-xs text-bn-muted mt-0.5">
            自動檢核 HOCG 規則（主推 1 ＋ 主牌組 50 ＋ 應援 20）並估算遊々亭最低總價
          </p>
        </div>

        <form onSubmit={handleCreate} className="flex gap-2">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="輸入新牌組名稱…"
            className="px-3.5 py-2 rounded-xl bg-bn-surface border border-bn-border text-sm text-white focus:outline-none focus:border-bn-mint"
          />
          <button
            type="submit"
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-bn-mint text-bn-rail font-bold text-sm hover:bg-bn-mintDark"
          >
            <Plus className="w-4 h-4" />
            新增
          </button>
        </form>
      </div>

      {decks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-bn-border p-12 text-center text-sm text-bn-muted">
          尚未建立任何牌組，先新增一個牌組，再到系列卡表點擊「加入牌組」吧！
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {decks.map(({ deck, validation }) => {
            const active = deck.id === activeDeckId;
            const converted = formatConverted(validation.total_price_jpy, settings);
            return (
              <div
                key={deck.id}
                className={`rounded-2xl bg-bn-surface border p-5 space-y-4 transition ${
                  active ? 'border-bn-mint' : 'border-bn-border hover:border-bn-muted'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-white text-base">{deck.name}</h3>
                      {active && (
                        <span className="px-1.5 py-0.5 rounded bg-bn-mint/20 text-bn-mint text-[10px] font-semibold">
                          編輯中
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs font-mono">
                      <span className={validation.oshi_count === 1 ? 'text-bn-mint' : 'text-amber-300'}>
                        主推 {validation.oshi_count}/1
                      </span>
                      <span className={validation.main_count === 50 ? 'text-bn-mint' : 'text-amber-300'}>
                        主牌 {validation.main_count}/50
                      </span>
                      <span className={validation.yell_count === 20 ? 'text-bn-mint' : 'text-amber-300'}>
                        應援 {validation.yell_count}/20
                      </span>
                    </div>
                  </div>
                  {validation.valid ? (
                    <CheckCircle2 className="w-5 h-5 text-bn-mint shrink-0" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />
                  )}
                </div>

                {/* Color distribution bars */}
                {Object.keys(validation.color_distribution).length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-bn-muted">顏色分佈</div>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(validation.color_distribution).map(([col, cnt]) => {
                        const m = COLOR_META[col];
                        return (
                          <span
                            key={col}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono ${
                              m ? `${m.bg} ${m.text}` : 'bg-bn-rail text-bn-muted'
                            }`}
                          >
                            {m && <span className={`w-2 h-2 rounded-full ${m.dot}`} />}
                            {m?.label || col} {cnt}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                {Object.keys(validation.bloom_distribution).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                    {Object.entries(validation.bloom_distribution).map(([st, cnt]) => (
                      <span
                        key={st}
                        className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30"
                      >
                        {st}: {cnt}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between pt-3 border-t border-bn-border/60">
                  <div>
                    <div className="text-[10px] text-bn-muted">預估總價</div>
                    <div className="font-mono font-extrabold text-amber-300 text-lg leading-tight">
                      {formatJpy(validation.total_price_jpy)}
                      {converted && (
                        <span className="text-xs text-bn-muted font-normal ml-1.5">({converted})</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {onLaunchArena && (
                      <button
                        onClick={() => {
                          setArenaPreset({ type: 'user', deckId: deck.id });
                          onLaunchArena();
                        }}
                        className="p-1.5 rounded-lg bg-gradient-to-r from-sky-400/25 to-bn-mint/25 hover:brightness-125 border border-sky-400/40 text-sky-200"
                        title="拿這副跟 AI 對練"
                      >
                        <Swords className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setActiveDeckId(deck.id);
                        setDeckDrawerOpen(true);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-bn-mint/20 hover:bg-bn-mint/35 text-bn-mint border border-bn-mint/35 text-xs font-semibold"
                    >
                      檢視 / 編輯
                    </button>
                    <button
                      onClick={() => handleRename(deck.id, deck.name)}
                      className="p-1.5 rounded-lg bg-bn-rail hover:bg-bn-surface2 border border-bn-border text-bn-muted hover:text-white"
                      title="重新命名"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(deck.id, deck.name)}
                      className="p-1.5 rounded-lg bg-bn-rail hover:bg-rose-500/20 border border-bn-border text-rose-300"
                      title="刪除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
