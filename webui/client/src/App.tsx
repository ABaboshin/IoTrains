import './App.css';
import DevicesList, { CategoryFilter, isCategoryFilter } from "./DevicesList";
import FileManager from './FileManager';
import { useEffect, useState } from 'react';
import { createTheme, ThemeProvider } from '@mui/material/styles';

const theme = createTheme({
  palette: { primary: { main: '#236e59' }, error: { main: '#b75842' } },
  typography: { fontFamily: '"Segoe UI", Arial, sans-serif' },
  components: {
    MuiButton: { styleOverrides: { root: { textTransform: 'none', borderRadius: 9, minHeight: 42, fontWeight: 700, boxShadow: 'none' } } },
    MuiSlider: { styleOverrides: { thumb: { width: 18, height: 18 }, rail: { opacity: .18 } } }
  }
});

function App() {
  const [locationSearch, setLocationSearch] = useState(window.location.search);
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
  return (
    <ThemeProvider theme={theme}>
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
            <nav className="main-navigation" aria-label="Main navigation">
              <button type="button" aria-current={page === 'devices' ? 'page' : undefined}
                onClick={() => updateUrl({ page: null })}>Devices</button>
              <button type="button" aria-current={page === 'files' ? 'page' : undefined}
                onClick={() => updateUrl({ page: 'files' })}>Files</button>
            </nav>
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
