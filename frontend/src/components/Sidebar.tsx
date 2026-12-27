import React from 'react';
import {
  Cloud,
  Compass,
  Languages,
  Layers,
  Library,
  Scale,
  Search,
  Settings,
  Swords,
  Tag,
  Trophy,
} from 'lucide-react';
import { IS_STATIC_MODE } from '../api';
import { useApp } from '../context/AppContext';

export type RouteKey =
  | 'series'
  | 'search'
  | 'meta'
  | 'deck-search'
  | 'arena'
  | 'rules'
  | 'decks'
  | 'sync';

interface SidebarProps {
  route: RouteKey;
  onNavigate: (r: RouteKey) => void;
}

const PrismLogo: React.FC = () => (
  <div className="relative w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500/25 via-bn-mint/20 to-violet-500/25 border border-sky-400/40 flex items-center justify-center shadow-prism shrink-0">
    <svg viewBox="0 0 36 36" className="w-6 h-6">
      <defs>
        <linearGradient id="hpPrism" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="50%" stopColor="#3ecf8e" />
          <stop offset="100%" stopColor="#a78bfa" />
        </linearGradient>
      </defs>
      <polygon points="18,3 31,13 25,32 11,32 5,13" fill="url(#hpPrism)" />
      <polygon points="18,3 31,13 18,17" fill="rgba(255,255,255,0.42)" />
      <polygon points="18,3 5,13 18,17" fill="rgba(255,255,255,0.16)" />
    </svg>
  </div>
);

export const Sidebar: React.FC<SidebarProps> = ({ route, onNavigate }) => {
  const {
    showTranslation,
    toggleTranslation,
    showPrice,
    togglePrice,
    setSettingsOpen,
    hideMobileNav,
    health,
    activeDeck,
  } = useApp();

  const navItems: { key: RouteKey; label: string; icon: React.FC<{ className?: string }> }[] = [
    { key: 'series', label: '系列卡表', icon: Library },
    { key: 'search', label: '全卡搜尋', icon: Search },
    { key: 'deck-search', label: '牌組檢索', icon: Compass },
    { key: 'arena', label: 'AI 對練場', icon: Swords },
    { key: 'meta', label: '環境與大賽', icon: Trophy },
    { key: 'rules', label: '規則與限卡', icon: Scale },
    { key: 'decks', label: '我的牌組', icon: Layers },
    { key: 'sync', label: IS_STATIC_MODE ? '資料狀態' : '同步與雲端', icon: Cloud },
  ];

  const mobileItems = navItems;

  return (
    <>
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex fixed inset-y-0 left-0 z-30 w-60 flex-col bg-bn-rail/95 backdrop-blur-xl border-r border-slate-700/40">
        <div
          className="flex items-center gap-3 px-5 py-5 cursor-pointer select-none group"
          onClick={() => onNavigate('series')}
        >
          <PrismLogo />
          <div className="min-w-0">
            <div className="font-extrabold text-[15px] tracking-wide prism-text leading-tight">
              HoloPrism 虹光牌譜
            </div>
            <div className="text-[10.5px] text-bn-muted truncate mt-0.5">
              HOCG 繁中・T表・遊々亭查價
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 space-y-1">
          {navItems.map(({ key, label, icon: Icon }) => {
            const active = route === key;
            return (
              <button
                key={key}
                onClick={() => onNavigate(key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? 'bg-gradient-to-r from-sky-500/20 via-bn-mint/15 to-violet-500/15 text-white border border-sky-400/35 shadow-sm'
                    : 'text-bn-muted hover:text-white hover:bg-bn-surface/80 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-bn-mint' : ''}`} />
                <span className="flex-1 text-left">{label}</span>
                {key === 'arena' && !active && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-gradient-to-r from-sky-500/25 to-violet-500/25 text-sky-300 border border-sky-400/30 font-bold">
                    NEW
                  </span>
                )}
                {key === 'decks' && activeDeck && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-bn-surface2 text-bn-mint font-mono">
                    {activeDeck.validation.main_count}/50
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-3 py-4 border-t border-slate-700/40 space-y-2">
          <button
            onClick={toggleTranslation}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition border ${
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
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition border ${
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
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-bn-muted hover:text-white hover:bg-bn-surface border border-transparent transition"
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
      {!hideMobileNav && (
        <nav className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-bn-rail/95 backdrop-blur-xl border-t border-slate-700/50 flex items-center gap-1 overflow-x-auto px-2 py-1.5">
        {mobileItems.map(({ key, label, icon: Icon }) => {
          const active = route === key;
          const shortLabel = label
            .replace('與大賽', '')
            .replace('與限卡', '')
            .replace('系列卡表', '系列')
            .replace('全卡搜尋', '搜卡')
            .replace('牌組檢索', '檢索')
            .replace('AI 對練場', '對練')
            .replace('我的牌組', '牌組')
            .replace('資料狀態', '狀態')
            .replace('同步與雲端', '同步');
          return (
            <button
              key={key}
              onClick={() => onNavigate(key)}
              className={`flex flex-col items-center gap-0.5 px-2.5 py-1 text-[10px] font-medium shrink-0 ${
                active ? 'text-bn-mint' : 'text-bn-muted'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{shortLabel}</span>
            </button>
          );
        })}
      </nav>
      )}
    </>
  );
};
