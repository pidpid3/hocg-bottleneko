import React, { useEffect, useState } from 'react';
import { IS_STATIC_MODE } from './api';
import { DeckDrawer } from './components/DeckDrawer';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar, type RouteKey } from './components/Sidebar';
import { AppProvider, useApp } from './context/AppContext';
import { AiArenaPage } from './pages/AiArenaPage';
import { DecksPage } from './pages/DecksPage';
import { DeckSearchPage } from './pages/DeckSearchPage';
import { GlobalSearchPage } from './pages/GlobalSearchPage';
import { MetaArenaPage } from './pages/MetaArenaPage';
import { RulesBanlistPage } from './pages/RulesBanlistPage';
import { SeriesDetailPage } from './pages/SeriesDetailPage';
import { SeriesListPage } from './pages/SeriesListPage';
import { SyncCloudPage } from './pages/SyncCloudPage';

function parsePath(): { route: RouteKey; slug: string | null } {
  const raw = IS_STATIC_MODE
    ? window.location.hash.replace(/^#/, '') || '/series'
    : window.location.pathname;
  if (raw.startsWith('/series/')) {
    return { route: 'series', slug: decodeURIComponent(raw.replace('/series/', '').split('/')[0]) };
  }
  if (raw.startsWith('/search')) return { route: 'search', slug: null };
  if (raw.startsWith('/deck-search')) return { route: 'deck-search', slug: null };
  if (raw.startsWith('/arena')) return { route: 'arena', slug: null };
  if (raw.startsWith('/meta')) return { route: 'meta', slug: null };
  if (raw.startsWith('/rules')) return { route: 'rules', slug: null };
  if (raw.startsWith('/decks')) return { route: 'decks', slug: null };
  if (raw.startsWith('/sync')) return { route: 'sync', slug: null };
  return { route: 'series', slug: null };
}

const Shell: React.FC = () => {
  const { toast, hideMobileNav } = useApp();
  const [{ route, slug }, setNav] = useState(parsePath);

  useEffect(() => {
    const onNav = () => setNav(parsePath());
    if (IS_STATIC_MODE) {
      window.addEventListener('hashchange', onNav);
      return () => window.removeEventListener('hashchange', onNav);
    }
    window.addEventListener('popstate', onNav);
    return () => window.removeEventListener('popstate', onNav);
  }, []);

  const navigate = (path: string) => {
    if (IS_STATIC_MODE) {
      window.location.hash = `#${path}`;
    } else {
      window.history.pushState({}, '', path);
      setNav(parsePath());
    }
    window.scrollTo({ top: 0 });
  };

  const handleRoute = (r: RouteKey) => navigate(`/${r}`);
  const handleOpenSet = (s: string) => navigate(`/series/${encodeURIComponent(s)}`);

  return (
    <div className="min-h-screen text-bn-text">
      <Sidebar route={route} onNavigate={handleRoute} />

      <main className={`md:pl-60 ${hideMobileNav ? 'pb-0' : 'pb-16'} md:pb-8 min-h-screen`}>
        {route === 'series' && slug ? (
          <SeriesDetailPage slug={slug} onBack={() => navigate('/series')} />
        ) : route === 'series' ? (
          <SeriesListPage onOpenSet={handleOpenSet} />
        ) : route === 'search' ? (
          <GlobalSearchPage />
        ) : route === 'deck-search' ? (
          <DeckSearchPage onLaunchArena={() => navigate('/arena')} />
        ) : route === 'arena' ? (
          <AiArenaPage />
        ) : route === 'meta' ? (
          <MetaArenaPage onLaunchArena={() => navigate('/arena')} />
        ) : route === 'rules' ? (
          <RulesBanlistPage />
        ) : route === 'decks' ? (
          <DecksPage onLaunchArena={() => navigate('/arena')} />
        ) : (
          <SyncCloudPage />
        )}
      </main>

      <DeckDrawer />
      <SettingsModal />

      {toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-full bg-bn-rail/95 border border-bn-mint/50 text-xs text-white font-medium shadow-xl backdrop-blur">
          {toast}
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
