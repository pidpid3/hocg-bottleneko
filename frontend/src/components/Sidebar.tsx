import React from 'react';
import {
  Cloud,
  Languages,
  Layers,
  Library,
  Search,
  Settings,
  Tag,
} from 'lucide-react';
import { IS_STATIC_MODE } from '../api';
import { useApp } from '../context/AppContext';

export type RouteKey = 'series' | 'search' | 'decks' | 'sync';

interface SidebarProps {
  route: RouteKey;
  onNavigate: (r: RouteKey) => void;
}

const NAV_ITEMS: { key: RouteKey; label: string; icon: React.FC<{ className?: string }> }[] = [
  { key: 'series', label: '系列卡表', icon: Library },
  { key: 'search', label: '全卡搜尋', icon: Search },
  { key: 'decks', label: '我的牌組', icon: Layers },
  { key: 'sync', label: IS_STATIC_MODE ? '資料狀態' : '同步與雲端', icon: Cloud },
];

export const Sidebar: React.FC<SidebarProps> = ({ route, onNavigate }) => {
  const {
    showTranslation,
    toggleTranslation,
    showPrice,
    togglePrice,
    setSettingsOpen,
    health,
    activeDeck,
  } = useApp();

  return (
    <>
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex fixed inset-y-0 left-0 z-30 w-56 flex-col bg-bn-rail border-r border-bn-border/70">
        <div
          className="flex items-center gap-2.5 px-5 py-5 cursor-pointer select-none"
          onClick={() => onNavigate('series')}
        >
          <div className="w-8 h-8 rounded-lg bg-bn-mint/20 border border-bn-mint/50 flex items-center justify-center text-bn-mint font-extrabold text-sm">
            HC
          </div>
          <div>
            <div className="font-bold text-sm tracking-wide text-white leading-tight">
              HOCG 貓罐子
            </div>
            <div className="text-[11px] text-bn-muted">
              {IS_STATIC_MODE ? '繁中翻譯・每日遊々亭查價' : '個人翻譯・遊々亭查價'}
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 space-y-1">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = route === key;
            return (
              <button
                key={key}
                onClick={() => onNavigate(key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition ${
                  active
                    ? 'bg-bn-mint/15 text-bn-mint border border-bn-mint/30'
                    : 'text-bn-muted hover:text-white hover:bg-bn-surface/80 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 text-left">{label}</span>
                {key === 'decks' && activeDeck && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-bn-surface2 text-bn-mint">
                    {activeDeck.validation.main_count}/50
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-3 py-4 border-t border-bn-border/70 space-y-2">
          <button
            onClick={toggleTranslation}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition border ${
              showTranslation
                ? 'bg-bn-mint/15 text-bn-mint border-bn-mint/35'
                : 'bg-bn-surface text-bn-muted border-bn-border hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2">
              <Languages className="w-4 h-4" />
              原文翻譯
            </span>
            <span className="text-[11px] font-bold">{showTranslation ? '繁中' : '日文'}</span>
          </button>

          <button
            onClick={togglePrice}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition border ${
              showPrice
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                : 'bg-bn-surface text-bn-muted border-bn-border hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2">
              <Tag className="w-4 h-4" />
              顯示價格
            </span>
            <span className="text-[11px] font-bold">{showPrice ? '開啟 ¥' : '關閉'}</span>
          </button>

          <button
            onClick={() => setSettingsOpen(true)}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-bn-muted hover:text-white hover:bg-bn-surface border border-transparent transition"
          >
            <Settings className="w-4 h-4" />
            偏好設定
          </button>

          {health && (
            <div className="pt-2 px-2 text-[10px] text-bn-muted/80 leading-relaxed">
              <div>系列：{health.sets_synced}/{health.sets_total} 已同步</div>
              <div>卡片：{health.unique_cards} 張（譯 {health.translated_cards}）</div>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-bn-rail/95 backdrop-blur border-t border-bn-border flex items-center justify-around py-1.5">
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
          const active = route === key;
          return (
            <button
              key={key}
              onClick={() => onNavigate(key)}
              className={`flex flex-col items-center gap-0.5 px-2.5 py-1 text-[10px] font-medium ${
                active ? 'text-bn-mint' : 'text-bn-muted'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
        <button
          onClick={toggleTranslation}
          className={`flex flex-col items-center gap-0.5 px-2.5 py-1 text-[10px] font-medium ${
            showTranslation ? 'text-bn-mint' : 'text-bn-muted'
          }`}
        >
          <Languages className="w-4 h-4" />
          <span>{showTranslation ? '繁中' : '日文'}</span>
        </button>
      </nav>
    </>
  );
};
