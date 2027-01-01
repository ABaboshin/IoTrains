import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { CapabilityType, DeviceCategory } from 'common';

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  window.localStorage.removeItem('iotrains-theme');
});
afterEach(() => {
  window.localStorage.removeItem('iotrains-theme');
  jest.restoreAllMocks();
});

test('switches themes and restores the preference on reload', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, json: async () => []
  } as Response);
  const { unmount } = render(<App />);
  await screen.findByText('No devices yet');
  const toggle = screen.getByRole('button', { name: 'Dark theme' });
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  expect(window.localStorage.getItem('iotrains-theme')).toBe('dark');
  fireEvent.click(screen.getByRole('button', { name: 'Files' }));
  await screen.findAllByText('No files uploaded yet.');
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  unmount();

  render(<App />);
  await screen.findAllByText('No files uploaded yet.');
  expect(screen.getByRole('button', { name: 'Dark theme' })).toHaveAttribute('aria-pressed', 'true');
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  fireEvent.click(screen.getByRole('button', { name: 'Dark theme' }));
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(window.localStorage.getItem('iotrains-theme')).toBe('light');
});

test('renders discovered devices', async () => {
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => [{ device: { id: 'train', capabilities: [] }, online: true, lastSeen: 0 }]
  } as Response);
  render(<App />);
  const device = await screen.findByRole('article', { name: 'train' });
  expect(within(device).getByText('Online')).toBeInTheDocument();
  fetchMock.mockRestore();
});

test('disables controls for offline devices', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => [{ device: { id: 'offline-train', capabilities: [{
      id: 'motor', type: CapabilityType.Train, value: '', operations: [], parameters: {}
    }] }, online: false, lastSeen: 0 }]
  } as Response);
  render(<App />);
  const device = await screen.findByRole('article', { name: 'offline-train' });
  expect(within(device).getByRole('button', { name: 'Stop train' })).toBeDisabled();
  jest.restoreAllMocks();
});

test('displays device categories independently of capabilities', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => [
      { device: { id: 'station', category: DeviceCategory.Station, capabilities: [
        { id: 'motor', type: CapabilityType.Train, value: '', operations: [], parameters: {} },
        { id: 'player', type: CapabilityType.Player, value: '', operations: [], parameters: {} },
        { id: 'light', type: CapabilityType.Light, value: '', operations: [], parameters: {} }
      ] }, online: true, lastSeen: 0 },
      { device: { id: 'turnout', category: DeviceCategory.Turnout, capabilities: [] }, online: true, lastSeen: 0 }
    ]
  } as Response);
  render(<App />);
  const station = await screen.findByRole('article', { name: 'station' });
  const stationSubtitle = station.querySelector('.device-subtitle');
  expect(stationSubtitle).toHaveTextContent('Station');
  expect(stationSubtitle).not.toHaveTextContent('Train');
  expect(stationSubtitle).not.toHaveTextContent('Sound');
  expect(stationSubtitle).not.toHaveTextContent('Lights');
  expect(within(await screen.findByRole('article', { name: 'turnout' })).getByText('Turnout')).toBeInTheDocument();
  jest.restoreAllMocks();
});

test('filters category tabs and orders devices by availability and name', async () => {
  const device = (id: string, category: DeviceCategory | null | undefined, online: boolean) =>
    ({ device: { id, category, capabilities: [] }, online, lastSeen: 0 });
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => [
      device('zulu', DeviceCategory.Train, true),
      device('charlie', DeviceCategory.Train, false),
      device('alpha', DeviceCategory.Train, true),
      device('bravo', DeviceCategory.Train, false),
      device('station-1', DeviceCategory.Station, true),
      device('turnout-1', DeviceCategory.Turnout, true),
      device('legacy', undefined, true),
      device('uncategorized', null, false)
    ]
  } as Response);
  render(<App />);
  await screen.findByRole('article', { name: 'alpha' });
  fireEvent.click(screen.getByRole('tab', { name: 'Trains' }));
  const panel = screen.getByRole('tabpanel', { name: 'Trains' });
  expect(within(panel).getAllByRole('article').map(item => item.getAttribute('aria-label')))
    .toEqual(['alpha', 'zulu', 'bravo', 'charlie']);
  expect(screen.queryByRole('article', { name: 'station-1' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'Stations' }));
  expect(screen.getByRole('article', { name: 'station-1' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Turnouts' }));
  expect(screen.getByRole('article', { name: 'turnout-1' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Other' }));
  expect(screen.getByRole('article', { name: 'legacy' })).toBeInTheDocument();
  expect(screen.getByRole('article', { name: 'uncategorized' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'All' }));
  expect(screen.getAllByRole('article')).toHaveLength(8);
  jest.restoreAllMocks();
});

test('searches names case-insensitively within the selected category', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => [
      { device: { id: 'Alpha Express', category: DeviceCategory.Train, capabilities: [] }, online: true, lastSeen: 0 },
      { device: { id: 'Alpha Station', category: DeviceCategory.Station, capabilities: [] }, online: true, lastSeen: 0 },
      { device: { id: 'Beta', category: DeviceCategory.Train, capabilities: [] }, online: false, lastSeen: 0 }
    ]
  } as Response);
  render(<App />);
  await screen.findByRole('article', { name: 'Alpha Express' });
  fireEvent.click(screen.getByRole('tab', { name: 'Trains' }));
  const search = screen.getByRole('searchbox', { name: 'Search by name' });
  fireEvent.change(search, { target: { value: '  aLPHa  ' } });
  expect(screen.getByRole('article', { name: 'Alpha Express' })).toBeInTheDocument();
  expect(screen.queryByRole('article', { name: 'Beta' })).not.toBeInTheDocument();
  expect(screen.queryByRole('article', { name: 'Alpha Station' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'Stations' }));
  expect(screen.getByRole('article', { name: 'Alpha Station' })).toBeInTheDocument();
  fireEvent.change(search, { target: { value: 'missing' } });
  expect(screen.getByText('No matching devices')).toBeInTheDocument();
  fireEvent.change(search, { target: { value: '' } });
  expect(screen.getByRole('article', { name: 'Alpha Station' })).toBeInTheDocument();
  jest.restoreAllMocks();
});

test('reorders devices when availability changes on refresh', async () => {
  jest.useFakeTimers();
  let devices = [
    { device: { id: 'alpha', category: DeviceCategory.Train, capabilities: [] }, online: true, lastSeen: 0 },
    { device: { id: 'beta', category: DeviceCategory.Train, capabilities: [] }, online: false, lastSeen: 0 }
  ];
  jest.spyOn(global, 'fetch').mockImplementation(async () => ({
    ok: true, json: async () => devices
  } as Response));
  const { unmount } = render(<App />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('tab', { name: 'Trains' }));
  expect(screen.getAllByRole('article').map(item => item.getAttribute('aria-label'))).toEqual(['alpha', 'beta']);
  devices = devices.map(item => ({ ...item, online: !item.online }));
  await act(async () => { jest.advanceTimersByTime(3000); });
  expect(screen.getAllByRole('article').map(item => item.getAttribute('aria-label'))).toEqual(['beta', 'alpha']);
  unmount();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('restores URL filters, updates the URL, and follows browser history', async () => {
  window.history.replaceState(null, '', '/?category=train&search=Alpha&extra=keep');
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, json: async () => [
      { device: { id: 'Alpha Train', category: DeviceCategory.Train, capabilities: [] }, online: true, lastSeen: 0 },
      { device: { id: 'Alpha Station', category: DeviceCategory.Station, capabilities: [] }, online: true, lastSeen: 0 }
    ]
  } as Response);
  const { unmount } = render(<App />);
  expect(await screen.findByRole('article', { name: 'Alpha Train' })).toBeInTheDocument();
  expect(screen.queryByRole('article', { name: 'Alpha Station' })).not.toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Trains' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('searchbox', { name: 'Search by name' })).toHaveValue('Alpha');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search by name' }), { target: { value: 'Alpha & 1' } });
  expect(new URLSearchParams(window.location.search).get('search')).toBe('Alpha & 1');
  fireEvent.click(screen.getByRole('tab', { name: 'Stations' }));
  expect(new URLSearchParams(window.location.search).get('category')).toBe('station');
  fireEvent.click(screen.getByRole('button', { name: 'Files' }));
  expect(new URLSearchParams(window.location.search).get('page')).toBe('files');
  expect(new URLSearchParams(window.location.search).get('extra')).toBe('keep');
  await act(async () => { window.history.back(); });
  await waitFor(() => expect(screen.getByRole('tab', { name: 'Stations' })).toHaveAttribute('aria-selected', 'true'));
  expect(new URLSearchParams(window.location.search).get('page')).toBeNull();
  await act(async () => { window.history.forward(); });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Files.' })).toBeInTheDocument());
  unmount();
  render(<App />);
  await act(async () => {});
  expect(screen.getByRole('heading', { name: 'Files.' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Devices' }));
  expect(screen.getByRole('tab', { name: 'Stations' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('searchbox', { name: 'Search by name' })).toHaveValue('Alpha & 1');
});

test('device links open an exact device independently of current filters', async () => {
  window.history.replaceState(null, '', '/?category=train&search=City&other=keep');
  const id = 'City & 1';
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, json: async () => [
      { device: { id, category: DeviceCategory.Train, capabilities: [] }, online: true, lastSeen: 0 },
      { device: { id: 'City & 10', category: DeviceCategory.Train, capabilities: [] }, online: true, lastSeen: 0 }
    ]
  } as Response);
  const { unmount } = render(<App />);
  const card = await screen.findByRole('article', { name: id });
  const link = within(card).getByRole('link', { name: `Link to ${id}` });
  const url = new URL(link.getAttribute('href')!);
  expect(url.searchParams.get('device')).toBe(id);
  expect(url.searchParams.get('category')).toBeNull();
  expect(url.searchParams.get('search')).toBeNull();
  expect(url.searchParams.get('other')).toBe('keep');
  fireEvent.click(link);
  expect(new URLSearchParams(window.location.search).get('device')).toBe(id);
  expect(screen.getByRole('article', { name: id })).toBeInTheDocument();
  expect(screen.queryByRole('article', { name: 'City & 10' })).not.toBeInTheDocument();
  unmount();
  render(<App />);
  expect(await screen.findByRole('article', { name: id })).toBeInTheDocument();
  expect(screen.queryByRole('article', { name: 'City & 10' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show all devices' }));
  expect(new URLSearchParams(window.location.search).get('device')).toBeNull();
  expect(screen.getByRole('article', { name: 'City & 10' })).toBeInTheDocument();
});

test('loads shared device URLs, reports missing devices, and clears selection when filtering', async () => {
  window.history.replaceState(null, '', '/?device=missing&category=unknown');
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, json: async () => [
      { device: { id: 'train', category: DeviceCategory.Train, capabilities: [] }, online: false, lastSeen: 0 }
    ]
  } as Response);
  render(<App />);
  expect(await screen.findByText('Device not found')).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('tab', { name: 'Trains' }));
  expect(new URLSearchParams(window.location.search).get('device')).toBeNull();
  expect(screen.getByRole('article', { name: 'train' })).toBeInTheDocument();
});

test('firmware updates are foldable and initially collapsed', async () => {
  jest.spyOn(global, 'fetch').mockImplementation(async url => ({
    ok: true, json: async () => url === '/api/v1/device' ? [{
      device: { id: 'train', capabilities: [{ id: 'ota', type: CapabilityType.Ota, value: '', operations: [], parameters: {} }] },
      online: true, lastSeen: 0
    }] : []
  } as Response));
  render(<App />);
  const card = await screen.findByRole('article', { name: 'train' });
  const summary = within(card).getByText('Firmware update');
  expect(summary.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(summary);
  expect(summary.closest('details')).toHaveAttribute('open');
  expect(await within(card).findByRole('combobox', { name: 'Hosted firmware files' })).toBeInTheDocument();
});
