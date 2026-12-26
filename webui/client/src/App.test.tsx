import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import App from './App';
import { CapabilityType, DeviceCategory } from 'common';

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
      { device: { id: 'station', category: DeviceCategory.Station, capabilities: [] }, online: true, lastSeen: 0 },
      { device: { id: 'turnout', category: DeviceCategory.Turnout, capabilities: [] }, online: true, lastSeen: 0 }
    ]
  } as Response);
  render(<App />);
  expect(within(await screen.findByRole('article', { name: 'station' })).getByText('Station')).toBeInTheDocument();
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
