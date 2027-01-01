import './App.css';
import DevicesList, { CategoryFilter, isCategoryFilter } from "./DevicesList";
import FileManager from './FileManager';
import { useEffect, useState } from 'react';
import { createTheme, ThemeProvider } from '@mui/material/styles';

type ThemeMode = 'light' | 'dark';
const createAppTheme = (mode: ThemeMode) => createTheme({
  palette: {
    mode,
    primary: { main: mode === 'dark' ? '#9bd8bd' : '#236e59' },
    error: { main: mode === 'dark' ? '#f49a87' : '#b75842' },
    ...(mode === 'dark' ? { background: { default: '#111b18', paper: '#1c2b26' } } : {})
  },
  typography: { fontFamily: '"Segoe UI", Arial, sans-serif' },
  components: {
    MuiButton: { styleOverrides: { root: { textTransform: 'none', borderRadius: 9, minHeight: 42, fontWeight: 700, boxShadow: 'none' } } },
    MuiSlider: { styleOverrides: { thumb: { width: 18, height: 18 }, rail: { opacity: .18 } } }
  }
});
const themes = { light: createAppTheme('light'), dark: createAppTheme('dark') };

function App() {
  const [locationSearch, setLocationSearch] = useState(window.location.search);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      return window.localStorage.getItem('iotrains-theme') === 'dark' ? 'dark' : 'light';
    } catch (error) {
      console.error('Could not read the theme preference', error);
      return 'light';
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    return () => { delete document.documentElement.dataset.theme; };
  }, [themeMode]);
  useEffect(() => {
    const onPopState = () => setLocationSearch(window.location.search);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const params = new URLSearchParams(locationSearch);
  const page = params.get('page') === 'files' ? 'files' : 'devices';
  const categoryParam = params.get('category');
  const category: CategoryFilter = isCategoryFilter(categoryParam) ? categoryParam : 'all';
  const search = params.get('search') ?? '';
  const deviceId = params.get('device') || '';

  function navigate(url: URL, replace = false) {
    if (url.href === window.location.href) return;
    if (replace) window.history.replaceState(null, '', url.href);
    else window.history.pushState(null, '', url.href);
    setLocationSearch(url.search);
  }
  function updateUrl(changes: Record<string, string | null>, replace = false) {
    const url = new URL(window.location.href);
    Object.entries(changes).forEach(([key, value]) => {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    });
    navigate(url, replace);
  }
  function deviceUrl(id: string) {
    const url = new URL(window.location.href);
    ['page', 'category', 'search'].forEach(key => url.searchParams.delete(key));
    url.searchParams.set('device', id);
    url.hash = '';
    return url;
  }
  function toggleTheme() {
    const next = themeMode === 'light' ? 'dark' : 'light';
    setThemeMode(next);
    try {
      window.localStorage.setItem('iotrains-theme', next);
    } catch (error) {
      console.error('Could not save the theme preference', error);
    }
  }
  return (
    <ThemeProvider theme={themes[themeMode]}>
      <div className="app-shell">
        <header className="topbar">
          <div className="topbar-inner">
            <div className="brand">
              <span className="brand-mark" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="5" y="3" width="14" height="15" rx="4" /><path d="M5 10h14M8 21l2-3m6 3-2-3M8 14h.01M16 14h.01" />
                </svg>
              </span>
              <span className="brand-name">io<span>trains</span></span>
            </div>
            <div className="topbar-actions">
              <nav className="main-navigation" aria-label="Main navigation">
                <button type="button" aria-current={page === 'devices' ? 'page' : undefined}
                  onClick={() => updateUrl({ page: null })}>Devices</button>
                <button type="button" aria-current={page === 'files' ? 'page' : undefined}
                  onClick={() => updateUrl({ page: 'files' })}>Files</button>
              </nav>
              <button type="button" className="theme-toggle" aria-label="Dark theme" aria-pressed={themeMode === 'dark'}
                onClick={toggleTheme}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />
                </svg>
                <span className="theme-toggle-label">Dark mode</span>
              </button>
            </div>
          </div>
        </header>
        <main className="page">
          <div hidden={page !== 'devices'}><DevicesList category={category} search={search} deviceId={deviceId}
            onCategoryChange={value => updateUrl({ category: value === 'all' ? null : value, device: null })}
            onSearchChange={value => updateUrl({ search: value, device: null }, true)}
            onShowAll={() => updateUrl({ device: null, category: null, search: null })}
            deviceUrl={deviceUrl} onOpenDevice={id => navigate(deviceUrl(id))} /></div>
          {page === 'files' && <FileManager />}
        </main>
      </div>
    </ThemeProvider>
  );
}

export default App;
