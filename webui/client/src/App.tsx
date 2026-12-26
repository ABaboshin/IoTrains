import './App.css';
import DevicesList from "./DevicesList";
import FileManager from './FileManager';
import { useState } from 'react';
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
  const [page, setPage] = useState<'devices' | 'files'>('devices');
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
                onClick={() => setPage('devices')}>Devices</button>
              <button type="button" aria-current={page === 'files' ? 'page' : undefined}
                onClick={() => setPage('files')}>Files</button>
            </nav>
          </div>
        </header>
        <main className="page">
          <div hidden={page !== 'devices'}><DevicesList /></div>
          {page === 'files' && <FileManager />}
        </main>
      </div>
    </ThemeProvider>
  );
}

export default App;
