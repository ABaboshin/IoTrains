import React from 'react';
import { render, screen } from '@testing-library/react';
import App from './App';

test('renders discovered devices', async () => {
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => [{ device: { id: 'train', capabilities: [] }, online: true, lastSeen: 0 }]
  } as Response);
  render(<App />);
  expect(await screen.findByText(/train.*Online/)).toBeInTheDocument();
  fetchMock.mockRestore();
});
