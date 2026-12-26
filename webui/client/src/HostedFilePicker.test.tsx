import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CapabilityType, Function as Operation } from 'common';
import { MP3Control } from './MP3Control';
import { OTAControl } from './OTAControl';

afterEach(() => jest.restoreAllMocks());

test('selects and plays a hosted sound while preserving manual URL input', async () => {
  const sound = { name: 'whistle.mp3', url: 'http://railway.test/files/audio/whistle.mp3', id: 'server-file:123--whistle.mp3' };
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    if (url === '/api/v1/files/audio') return { ok: true, json: async () => [sound] } as Response;
    return { ok: true, json: async () => ({ status: 'executed', commandId: '12345678-1234-1234-1234-123456789abc' }) } as Response;
  });
  render(<MP3Control online lastSeen={0} device={{ id: 'train', capabilities: [{
    id: 'sound', type: CapabilityType.Player, value: '', operations: [Operation.PlayURL], parameters: {}
  }] }} />);
  const select = await screen.findByRole('combobox', { name: 'Hosted sound files' });
  await within(select).findByRole('option', { name: sound.name });
  fireEvent.change(select, { target: { value: sound.id } });
  fireEvent.click(screen.getByText('Send and play'));
  expect(screen.getByRole('status')).toHaveTextContent('Downloading and sending audio');
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/device/train', expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ function: 'play_url', discriminator: 'Mp3Command', url: sound.id })
  })));
  expect(await screen.findByText('Playback started.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Or enter a URL'), { target: { value: 'http://other.test/sound.mp3' } });
  fireEvent.click(screen.getByText('Send and play'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/device/train', expect.objectContaining({
    body: JSON.stringify({ function: 'play_url', discriminator: 'Mp3Command', url: 'http://other.test/sound.mp3' })
  })));
});

test('plays an advertised train file by name', async () => {
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, json: async () => ({ status: 'executed', commandId: '12345678-1234-1234-1234-123456789abc' })
  } as Response);
  render(<MP3Control online lastSeen={0} device={{ id: 'train', capabilities: [{
    id: 'sound', type: CapabilityType.Player, value: '', operations: [Operation.PlayID],
    parameters: { soundIds: ['station.mp3'] }
  }] }} />);
  fireEvent.click(screen.getByText('Play station.mp3'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/device/train', expect.objectContaining({
    body: JSON.stringify({ function: 'play_id', discriminator: 'Mp3Command', url: 'station.mp3' })
  })));
});

test('uploads and selects firmware for an update', async () => {
  const firmware = { name: 'train.bin', url: 'http://railway.test/files/firmware/train.bin' };
  let uploaded = false;
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    if (url === '/api/v1/files/firmware' && options?.method === 'POST') {
      uploaded = true;
      return { ok: true, json: async () => firmware } as Response;
    }
    if (url === '/api/v1/files/firmware') return { ok: true, json: async () => uploaded ? [firmware] : [] } as Response;
    return { ok: true, json: async () => ({ status: 'executed', commandId: '12345678-1234-1234-1234-123456789abc' }) } as Response;
  });

  render(<OTAControl online lastSeen={0} device={{ id: 'train', capabilities: [] }} />);
  await screen.findByRole('combobox', { name: 'Hosted firmware files' });
  fireEvent.change(screen.getByLabelText('Upload firmware file'), {
    target: { files: [new File(['binary'], 'train.bin', { type: 'application/octet-stream' })] }
  });
  await waitFor(() => expect(screen.getByLabelText('Or enter a URL')).toHaveValue(firmware.url));
  fireEvent.click(screen.getByText('Update'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/device/train', expect.objectContaining({
    body: JSON.stringify({ function: 'update', discriminator: 'OtaCommand', url: firmware.url })
  })));
});

test('sends an uploaded firmware reference to an MQTT OTA device', async () => {
  const firmware = { name: 'train.bin', url: 'http://railway.test/train.bin', id: 'server-file:123--train.bin' };
  let uploaded = false;
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    if (url === '/api/v1/files/firmware' && options?.method === 'POST') {
      uploaded = true;
      return { ok: true, json: async () => firmware } as Response;
    }
    if (url === '/api/v1/files/firmware') return { ok: true, json: async () => uploaded ? [firmware] : [] } as Response;
    return { ok: true, json: async () => ({ status: 'executed', commandId: '12345678-1234-1234-1234-123456789abc' }) } as Response;
  });
  render(<OTAControl online lastSeen={0} device={{ id: 'train', capabilities: [{
    id: 'ota', type: CapabilityType.Ota, value: '', operations: [Operation.Update],
    parameters: { transport: 'mqtt', maximumSize: 2097152 }
  }] }} />);
  await screen.findByRole('combobox', { name: 'Hosted firmware files' });
  fireEvent.change(screen.getByLabelText('Upload firmware file'), {
    target: { files: [new File(['binary'], 'train.bin')] }
  });
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Hosted firmware files' })).toHaveValue(firmware.id));
  fireEvent.click(screen.getByText('Update'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/device/train', expect.objectContaining({
    body: JSON.stringify({ function: 'update', discriminator: 'OtaCommand', url: firmware.id })
  })));
  expect(await screen.findByText('Firmware update acknowledged.')).toBeInTheDocument();
});

test('manual URLs remain available when hosting is not configured', async () => {
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async url => {
    if (url === '/api/v1/files/audio') return { ok: false, status: 503, json: async () => ({ error: 'Configure PUBLIC_FILE_BASE_URL' }) } as Response;
    return { ok: true, json: async () => ({ status: 'executed', commandId: '12345678-1234-1234-1234-123456789abc' }) } as Response;
  });
  render(<MP3Control online lastSeen={0} device={{ id: 'train', capabilities: [{
    id: 'sound', type: CapabilityType.Player, value: '', operations: [Operation.PlayURL], parameters: {}
  }] }} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Configure PUBLIC_FILE_BASE_URL');
  fireEvent.change(screen.getByLabelText('Or enter a URL'), { target: { value: 'http://other.test/sound.mp3' } });
  fireEvent.click(screen.getByText('Send and play'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/device/train', expect.objectContaining({
    body: JSON.stringify({ function: 'play_url', discriminator: 'Mp3Command', url: 'http://other.test/sound.mp3' })
  })));
});
