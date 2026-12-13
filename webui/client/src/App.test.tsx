import React from 'react';
import { render, screen, within } from '@testing-library/react';
import App from './App';
import { CapabilityType } from 'common';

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
