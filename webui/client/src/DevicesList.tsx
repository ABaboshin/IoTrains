import { CapabilityType, DeviceCategory, DeviceInfo } from 'common';
import { useEffect, useState } from 'react';
import { TrainControl } from './TrainControl';
import { Alert, Tab, Tabs, TextField } from '@mui/material';
import { MP3Control } from './MP3Control';
import { TurnoutControl } from './TurnoutControl';
import { LightControl } from './LightControl';
import { OTAControl } from './OTAControl';

export type CategoryFilter = 'all' | 'other' | DeviceCategory;
const categories = [DeviceCategory.Train, DeviceCategory.Station, DeviceCategory.Turnout];
export function isCategoryFilter(value: string | null): value is CategoryFilter {
  return value === 'all' || value === 'other' || categories.some(category => category === value);
}

type Props = {
  category: CategoryFilter;
  search: string;
  deviceId: string;
  onCategoryChange: (value: CategoryFilter) => void;
  onSearchChange: (value: string) => void;
  onShowAll: () => void;
  deviceUrl: (id: string) => URL;
  onOpenDevice: (id: string) => void;
};

export default function DevicesList({ category, search, deviceId, onCategoryChange, onSearchChange, onShowAll, deviceUrl, onOpenDevice }: Props) {
  const [rows, setRows] = useState<DeviceInfo[]>([]);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch('/api/v1/device');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: DeviceInfo[] = await response.json();
        if (active) { setRows(data); setError(''); setLoaded(true); }
      } catch {
        if (active) setError('Could not refresh device availability.');
      }
    }
    refresh();
    const timer = setInterval(refresh, 3000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const online = rows.filter(row => row.online).length;
  const query = search.trim().toLocaleLowerCase();
  const visibleRows = rows.filter(row => {
    const deviceCategory = row.device.category;
    const matchesCategory = category === 'all' ||
      (category === 'other' ? !deviceCategory || !categories.includes(deviceCategory) : deviceCategory === category);
    return deviceId ? row.device.id === deviceId :
      matchesCategory && row.device.id.toLocaleLowerCase().includes(query);
  }).sort((a, b) => Number(b.online) - Number(a.online) ||
    a.device.id.localeCompare(b.device.id, undefined, { sensitivity: 'base', numeric: true }));

  return (<>
    <div className="page-heading">
      <div>
        <div className="eyebrow">Your layout, at a glance</div>
        <h1>Welcome aboard.</h1>
        <p>Everything you need to bring your railway to life.</p>
      </div>
      <div className="overview" aria-label="Device overview">
        <div className="overview-item"><span className="overview-value">{rows.length.toString().padStart(2, '0')}</span><span className="overview-label">Devices</span></div>
        <div className="overview-item"><span className="overview-value">{online.toString().padStart(2, '0')}</span><span className="overview-label">Online</span></div>
        <div className="overview-item"><span className="overview-value">{(rows.length - online).toString().padStart(2, '0')}</span><span className="overview-label">Offline</span></div>
      </div>
    </div>
    <div className="section-heading"><h2>Devices</h2><p>Controls update as devices report in</p></div>
    <div className="device-filters">
      <Tabs value={category} onChange={(_, value: CategoryFilter) => onCategoryChange(value)}
        variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile aria-label="Device category"
        className="category-tabs">
        <Tab value="all" label="All" id="category-all" aria-controls="devices-panel" />
        <Tab value={DeviceCategory.Train} label="Trains" id="category-train" aria-controls="devices-panel" />
        <Tab value={DeviceCategory.Station} label="Stations" id="category-station" aria-controls="devices-panel" />
        <Tab value={DeviceCategory.Turnout} label="Turnouts" id="category-turnout" aria-controls="devices-panel" />
        <Tab value="other" label="Other" id="category-other" aria-controls="devices-panel" />
      </Tabs>
      <TextField className="device-search" label="Search by name" type="search" size="small"
        value={search} onChange={event => onSearchChange(event.target.value)} />
    </div>
    {deviceId && <div className="selected-device">
      <span>Showing device: <strong>{deviceId}</strong></span>
      <button type="button" onClick={onShowAll}>Show all devices</button>
    </div>}
    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
    <div role="tabpanel" id="devices-panel" aria-labelledby={`category-${category}`}>
    {loaded && !error && deviceId && !visibleRows.length && <div className="empty-state"><strong>Device not found</strong>The requested device has not been discovered.</div>}
    {loaded && !deviceId && !rows.length && !error && <div className="empty-state"><strong>No devices yet</strong>Devices will appear here when they connect to your railway.</div>}
    {!deviceId && rows.length > 0 && !visibleRows.length && <div className="empty-state"><strong>No matching devices</strong>Try another category or search.</div>}
    <div className="device-grid">
      {visibleRows.map(row => {
        const has = (type: CapabilityType) => row.device.capabilities.some(cap => cap.type === type);
        const category = row.device.category;
        const types = Array.from(new Set([
          category && (category[0].toUpperCase() + category.slice(1)),
          has(CapabilityType.Train) && 'Train',
          has(CapabilityType.Turnout) && 'Turnout',
          has(CapabilityType.Switch) && 'Switch',
          has(CapabilityType.Player) && 'Sound',
          has(CapabilityType.Light) && 'Lights'
        ].filter(Boolean))).join(' / ') || 'Device';
        return <article className="device-card" key={row.device.id} aria-label={row.device.id}>
          <div className="device-header">
            <div className="device-identity">
              <span className="device-icon" aria-hidden="true">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="5" y="3" width="14" height="15" rx="4" /><path d="M5 10h14M8 21l2-3m6 3-2-3M8 14h.01M16 14h.01" />
                </svg>
              </span>
              <div><div className="device-title">{row.device.id}</div><div className="device-subtitle">{types}</div></div>
            </div>
            <div className="device-header-actions">
              <span className={`device-status${row.online ? '' : ' offline'}`}><span className="status-dot" />{row.online ? 'Online' : 'Offline'}</span>
              <a href={deviceUrl(row.device.id).href} aria-label={`Link to ${row.device.id}`} title="Open or copy link to this device"
                onClick={event => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  onOpenDevice(row.device.id);
                }}>Share link</a>
            </div>
          </div>
          {row.lastSeen > 0 && <div className="device-last-seen">Last seen {new Date(row.lastSeen).toLocaleString()}</div>}
          <fieldset className="device-controls" disabled={!row.online}>
            {has(CapabilityType.Train) && <section className="control-section"><div className="control-heading"><h3>Drive control</h3><span>Speed & direction</span></div><TrainControl {...row} /></section>}
            {has(CapabilityType.Turnout) && <section className="control-section"><div className="control-heading"><h3>Turnout</h3><span>Track position</span></div><TurnoutControl {...row} /></section>}
            {(has(CapabilityType.Light) || has(CapabilityType.Switch)) && <section className="control-section"><div className="control-heading"><h3>Lights & switches</h3><span>On / off</span></div><LightControl {...row} /></section>}
            {has(CapabilityType.Player) && <section className="control-section"><div className="control-heading"><h3>Sound</h3><span>Onboard & hosted audio</span></div><MP3Control {...row} /></section>}
            {has(CapabilityType.Ota) && <section className="control-section"><div className="control-heading"><h3>Firmware update</h3><span>Device software</span></div><OTAControl {...row} /></section>}
          </fieldset>
        </article>;
      })}
    </div>
    </div>
    <div className="page-footer">IOTRAINS &nbsp; / &nbsp; YOUR RAILWAY CONTROL DESK</div>
  </>);
}
