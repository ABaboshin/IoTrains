import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CapabilityType } from 'common';
import { LightControl } from './LightControl';

afterEach(() => jest.restoreAllMocks());

test('switch commands show device acknowledgement', async () => {
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, json: async () => ({ status: 'executed', commandId: '12345678-1234-1234-1234-123456789abc' })
  } as Response);
  render(<LightControl online lastSeen={1} device={{
    id: 'switch',
    capabilities: [{ id: 'switch', type: CapabilityType.Switch, value: '', operations: [], parameters: {} }]
  }} />);

  fireEvent.click(screen.getByText('On'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe('/api/v1/device/switch');
  expect(JSON.parse(String(options?.body))).toEqual({ discriminator: 'Command', function: 'on' });
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Command executed'));
});

test('reports command submission errors', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 503, json: async () => ({}) } as Response);
  render(<LightControl online lastSeen={1} device={{
    id: 'switch',
    capabilities: [{ id: 'switch', type: CapabilityType.Switch, value: '', operations: [], parameters: {} }]
  }} />);
  fireEvent.click(screen.getByText('Off'));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('HTTP 503'));
});
