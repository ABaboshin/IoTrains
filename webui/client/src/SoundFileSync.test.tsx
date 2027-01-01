import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CapabilityType, DeviceInfo, Function as Operation } from 'common';
import { MP3Control } from './MP3Control';
import FileManager from './FileManager';

const device: DeviceInfo = { online: true, lastSeen: 0, device: { id: 'train', capabilities: [{
  id: 'sound', type: CapabilityType.Player, value: '', operations: [Operation.SaveFile, Operation.GetFile],
  parameters: { soundIds: ['onboard.mp3'] }
}] } };
const commandId = '12345678-1234-1234-1234-123456789abc';
afterEach(() => jest.restoreAllMocks());

test('hides device-to-host sync when the device has no onboard files', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, json: async () => []
  } as Response);
  const noOnboardFiles: DeviceInfo = { online: true, lastSeen: 0, device: {
    id: 'train',
    capabilities: [{
      id: 'sound',
      type: CapabilityType.Player,
      value: '',
      operations: [Operation.SaveFile, Operation.GetFile],
      parameters: { soundIds: [] }
    }]
  } };
  render(<MP3Control {...noOnboardFiles} />);
  fireEvent.click(screen.getByText('Sync sound files between device and host'));
  expect(screen.getByText('Host to device')).toBeInTheDocument();
  expect(screen.queryByText('Device to host')).not.toBeInTheDocument();
});

test('saves an existing hosted sound without sending a playback command', async () => {
  const hosted = { name: 'whistle.mp3', id: 'server-file:whistle', url: '/whistle.mp3' };
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => ({
    ok: true, json: async () => options?.method === 'PUT' ? { status: 'executed', commandId } : [hosted]
  } as Response));
  render(<MP3Control {...device} />);
  const summary = screen.getByText('Sync sound files between device and host');
  expect(summary.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(summary);
  const select = await screen.findByRole('combobox', { name: 'Host sound files' });
  await within(select).findByRole('option', { name: hosted.name });
  fireEvent.change(select, { target: { value: hosted.id } });
  fireEvent.click(screen.getByRole('button', { name: 'Copy to device' }));
  expect(await screen.findByText('File saved on the device without playback.')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/device/train', expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ discriminator: 'FileCommand', function: 'save_file', name: 'whistle.mp3', url: hosted.id })
  }));
  fireEvent.change(screen.getByLabelText('Device file name'), { target: { value: '../bad.mp3' } });
  expect(screen.getByRole('button', { name: 'Copy to device' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Device file name'), { target: { value: 'onboard.mp3' } });
  expect(screen.getByRole('button', { name: 'Copy to device' })).toBeDisabled();
});

test('retrieves a device file into the server library and refreshes file management', async () => {
  let received = false;
  const file = { name: 'onboard.mp3', id: 'server-file:received', url: '/received.mp3' };
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    if (options?.method === 'PUT') {
      received = true;
      return { ok: true, json: async () => ({ status: 'executed', commandId, file }) } as Response;
    }
    return { ok: true, json: async () => url === '/api/v1/files/audio' && received ? [file] : [] } as Response;
  });
  render(<><MP3Control {...device} /><FileManager /></>);
  fireEvent.click(screen.getByText('Sync sound files between device and host'));
  fireEvent.change(screen.getByLabelText('Device sound files'), { target: { value: 'onboard.mp3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Copy to host' }));
  expect(await screen.findByText('File received and stored on the server.')).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Delete onboard.mp3' })).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/device/train', expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ discriminator: 'FileCommand', function: 'get_file', name: 'onboard.mp3' })
  }));
});

test('reports file transfer rejection and re-enables controls', async () => {
  jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => options?.method === 'PUT'
    ? { ok: false, status: 422, json: async () => ({ error: 'Audio file not found' }) } as Response
    : { ok: true, json: async () => [] } as Response);
  render(<MP3Control {...device} />);
  fireEvent.click(screen.getByText('Sync sound files between device and host'));
  fireEvent.change(screen.getByLabelText('Device sound files'), { target: { value: 'onboard.mp3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Copy to host' }));
  expect(await screen.findByText('Audio file not found')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Copy to host' })).not.toBeDisabled());
});

const deleteDevice: DeviceInfo = { ...device, device: { ...device.device,
  capabilities: device.device.capabilities.map(capability => ({ ...capability, operations: [Operation.DeleteFile] }))
} };

test('confirms device deletion without deleting the server copy or sending playback commands', async () => {
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => ({
    ok: true, json: async () => options?.method === 'PUT' ? { status: 'executed', commandId } : []
  } as Response));
  render(<MP3Control {...deleteDevice} />);
  fireEvent.click(screen.getByText('Sync sound files between device and host'));
  expect(screen.queryByRole('button', { name: 'Copy to host' })).not.toBeInTheDocument();
  const remove = screen.getByRole('button', { name: 'Delete from device' });
  expect(remove).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Device sound files'), { target: { value: 'onboard.mp3' } });
  fireEvent.click(remove);
  const dialog = screen.getByRole('dialog', { name: 'Delete device file?' });
  expect(within(dialog).getByText(/Current sound playback will stop/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'PUT')).toHaveLength(0);
  fireEvent.click(remove);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('File deleted from the device.')).toBeInTheDocument();
  expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'PUT')).toEqual([[
    '/api/v1/device/train', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ discriminator: 'FileCommand', function: 'delete_file', name: 'onboard.mp3' })
    })
  ]]);
  expect(screen.getByLabelText('Device sound files')).toHaveValue('');
});

test('reports rejected deletion and preserves the device selection for retry', async () => {
  jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => options?.method === 'PUT'
    ? { ok: false, status: 422, json: async () => ({ error: 'Could not delete audio file' }) } as Response
    : { ok: true, json: async () => [] } as Response);
  render(<MP3Control {...deleteDevice} />);
  fireEvent.click(screen.getByText('Sync sound files between device and host'));
  fireEvent.change(screen.getByLabelText('Device sound files'), { target: { value: 'onboard.mp3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Delete from device' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('Could not delete audio file')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByLabelText('Device sound files')).toHaveValue('onboard.mp3');
  expect(screen.getByRole('button', { name: 'Delete from device' })).not.toBeDisabled();
});

test('disables the portal confirmation when the device goes offline', () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => [] } as Response);
  const { rerender } = render(<MP3Control {...deleteDevice} />);
  fireEvent.click(screen.getByText('Sync sound files between device and host'));
  fireEvent.change(screen.getByLabelText('Device sound files'), { target: { value: 'onboard.mp3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Delete from device' }));
  rerender(<MP3Control {...deleteDevice} online={false} />);
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' })).toBeDisabled();
});
