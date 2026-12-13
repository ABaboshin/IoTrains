import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TrainControl } from './TrainControl';

afterEach(() => jest.restoreAllMocks());

test('stop still sends the train brake command', async () => {
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, json: async () => ({ status: 'executed', commandId: '12345678-1234-1234-1234-123456789abc' })
  } as Response);
  render(<TrainControl online lastSeen={0} device={{ id: 'train', capabilities: [] }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Stop train' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/device/train', expect.objectContaining({
    body: JSON.stringify({ function: 'break', speed: 0, discriminator: 'TrainCommand' })
  })));
});
