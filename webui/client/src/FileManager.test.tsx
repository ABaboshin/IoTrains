import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import App from './App';
import FileManager from './FileManager';
import { HostedFilePicker } from './HostedFilePicker';

afterEach(() => jest.restoreAllMocks());

test.each([
  { label: 'sound', kind: 'audio', extension: 'mp3', maxMiB: 4 },
  { label: 'firmware', kind: 'firmware', extension: 'bin', maxMiB: 2 }
])('enforces the $maxMiB MiB $label upload limit', async ({ label, kind, extension, maxMiB }) => {
  const uploaded = { name: `limit.${extension}`, id: 'server-file:limit', url: 'server-file:limit' };
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (_url, options) => ({
    ok: true, json: async () => options?.method === 'POST' ? uploaded : []
  } as Response));
  render(<FileManager />);
  const input = screen.getByLabelText(`Upload ${label} files`);
  fireEvent.change(input, { target: { files: [new File([new Uint8Array(maxMiB * 1024 * 1024 + 1)], `large.${extension}`)] } });
  expect(screen.getByRole('alert')).toHaveTextContent(`at most ${maxMiB} MiB`);
  expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  fireEvent.change(input, { target: { files: [new File([new Uint8Array(maxMiB * 1024 * 1024)], `limit.${extension}`)] } });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(`/api/v1/files/${kind}`, expect.objectContaining({ method: 'POST' })));
});

test.each(['ogg', 'wav'])('uploads %s and lists the converted MP3 returned by the server', async extension => {
  let uploaded = false;
  const converted = { name: 'bell.mp3', url: 'server-file:bell', id: 'server-file:bell' };
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    if (options?.method === 'POST') {
      expect(((options.body as FormData).get('file') as File).name).toBe(`bell.${extension}`);
      uploaded = true;
      return { ok: true, json: async () => converted } as Response;
    }
    return { ok: true, json: async () => uploaded && String(url).endsWith('/audio') ? [converted] : [] } as Response;
  });
  render(<FileManager />);
  const input = screen.getByLabelText('Upload sound files');
  expect(input).toHaveAttribute('accept', '.mp3,.ogg,.wav');
  fireEvent.change(input, { target: { files: [new File(['audio'], `bell.${extension}`)] } });
  expect(await screen.findByRole('button', { name: 'Delete bell.mp3' })).toBeInTheDocument();
  expect(screen.queryByText(`bell.${extension}`)).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/files/audio', expect.objectContaining({ method: 'POST' }));
});

test('reports conversion failure without adding a source file to the library', async () => {
  jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => options?.method === 'POST'
    ? { ok: false, status: 422, json: async () => ({ error: 'Could not convert audio to MP3' }) } as Response
    : { ok: true, json: async () => [] } as Response);
  render(<FileManager />);
  fireEvent.change(screen.getByLabelText('Upload sound files'), {
    target: { files: [new File(['invalid'], 'broken.wav')] }
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not convert audio to MP3');
  expect(screen.queryByRole('button', { name: 'Delete broken.wav' })).not.toBeInTheDocument();
});

test('manages hosted files independently of device availability', async () => {
  const sound = { name: 'sound.mp3', url: 'server-file:sound', id: 'server-file:sound' };
  const firmware = { name: 'train.bin', url: 'server-file:train', id: 'server-file:train' };
  const files = { audio: [sound], firmware: [firmware] };
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    const path = String(url);
    if (path === '/api/v1/device') return { ok: true, json: async () => [] } as Response;
    const kind = path.includes('/audio') ? 'audio' : 'firmware';
    if (options?.method === 'POST') {
      const file = (options.body as FormData).get('file') as File;
      files[kind].push({ name: file.name, url: `server-file:${file.name}`, id: `server-file:${file.name}` });
      return { ok: true, json: async () => files[kind][files[kind].length - 1] } as Response;
    }
    if (options?.method === 'DELETE') {
      files[kind] = files[kind].filter(file => !path.endsWith(encodeURIComponent(file.id.slice('server-file:'.length))));
      return { ok: true, status: 204 } as Response;
    }
    return { ok: true, json: async () => [...files[kind]] } as Response;
  });

  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Files' }));
  expect(await screen.findByText('sound.mp3')).toBeInTheDocument();
  expect(screen.getByText('train.bin')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Upload sound files'), {
    target: { files: [new File(['audio'], 'new.mp3')] }
  });
  expect(await screen.findByText('new.mp3')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/files/audio', expect.objectContaining({
    method: 'POST', headers: { 'X-IoTrains-Upload': '1' }
  }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete sound.mp3' }));
  let dialog = screen.getByRole('dialog', { name: 'Delete file?' });
  expect(within(dialog).getByText(/Delete sound.mp3 from the server/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
  fireEvent.click(await screen.findByRole('button', { name: 'Delete sound.mp3' }));
  dialog = screen.getByRole('dialog', { name: 'Delete file?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.queryByText('sound.mp3')).not.toBeInTheDocument());
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/files/audio/sound', expect.objectContaining({
    method: 'DELETE', headers: { 'X-IoTrains-File-Action': '1' }
  }));
  expect(screen.getByText('train.bin')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Upload firmware files'), {
    target: { files: [new File(['fw'], 'update.bin')] }
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Delete update.bin' }));
  dialog = screen.getByRole('dialog', { name: 'Delete file?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.queryByText('update.bin')).not.toBeInTheDocument());
  expect(files.firmware).toHaveLength(1);
  fireEvent.click(await screen.findByRole('button', { name: 'Devices' }));
  expect(screen.getByText('No devices yet')).toBeInTheDocument();
});

test('reports deletion errors and keeps the file', async () => {
  const sound = { name: 'sound.mp3', url: 'server-file:sound', id: 'server-file:sound' };
  jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    if (options?.method === 'DELETE')
      return { ok: false, status: 500, json: async () => ({ error: 'Could not delete hosted file' }) } as Response;
    return { ok: true, json: async () => String(url).endsWith('/audio') ? [sound] : [] } as Response;
  });
  render(<FileManager />);
  fireEvent.click(await screen.findByRole('button', { name: 'Delete sound.mp3' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not delete hosted file');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('sound.mp3')).toBeInTheDocument();
});

test('refreshes pickers and clears a deleted selected file', async () => {
  const sound = { name: 'sound.mp3', url: 'server-file:sound', id: 'server-file:sound' };
  let files = [sound];
  jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    if (options?.method === 'DELETE') { files = []; return { ok: true, status: 204 } as Response; }
    if (options?.method === 'POST') {
      const file = { name: 'new.mp3', url: 'server-file:new', id: 'server-file:new' };
      files.push(file);
      return { ok: true, json: async () => file } as Response;
    }
    return { ok: true, json: async () => String(url).endsWith('/audio') ? [...files] : [] } as Response;
  });
  function Harness() {
    const [value, setValue] = useState('');
    return <><HostedFilePicker kind="audio" value={value} onChange={setValue} /><FileManager /></>;
  }
  render(<Harness />);
  const picker = await screen.findByRole('combobox', { name: 'Hosted sound files' });
  await within(picker).findByRole('option', { name: 'sound.mp3' });
  fireEvent.change(picker, { target: { value: sound.id } });
  expect(picker).toHaveValue(sound.id);
  fireEvent.click(await screen.findByRole('button', { name: 'Delete sound.mp3' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(picker).toHaveValue(''));
  expect(within(picker).queryByRole('option', { name: 'sound.mp3' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Upload sound files'), {
    target: { files: [new File(['audio'], 'new.mp3')] }
  });
  expect(await within(picker).findByRole('option', { name: 'new.mp3' })).toBeInTheDocument();
});

test('reports invalid server file references', async () => {
  jest.spyOn(global, 'fetch').mockImplementation(async url => ({
    ok: true,
    json: async () => String(url).endsWith('/audio') ? [{ name: 'sound.mp3', url: '/sound.mp3' }] : [],
  } as Response));
  render(<FileManager />);
  expect(await screen.findByText('Hosted file list contains an invalid server reference')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Delete sound.mp3' })).not.toBeInTheDocument();
});

test('distinguishes and deletes files with the same displayed name by their reference', async () => {
  const first = { name: 'sound.mp3', url: 'server-file:first', id: 'server-file:first' };
  const second = { name: 'sound.mp3', url: 'server-file:second', id: 'server-file:second' };
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    if (options?.method === 'DELETE') return { ok: true, status: 204 } as Response;
    return { ok: true, json: async () => String(url).endsWith('/audio') ? [first, second] : [] } as Response;
  });

  render(<FileManager />);
  const buttons = await screen.findAllByRole('button', { name: 'Delete sound.mp3' });
  expect(buttons[1]).toHaveAccessibleDescription('ID second');
  fireEvent.click(buttons[1]);
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('ID: second');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/files/audio/second', expect.objectContaining({ method: 'DELETE' })));
});

test('links each hosted file to its same-origin download, not its device-facing URL', async () => {
  jest.spyOn(global, 'fetch').mockImplementation(async url => ({
    ok: true,
    json: async () => [String(url).endsWith('/audio')
      ? { name: 'train bell.mp3', id: 'server-file:uuid--train bell.mp3', url: 'http://device-host/bell.mp3' }
      : { name: 'train.bin', id: 'server-file:uuid--train.bin', url: 'server-file:uuid--train.bin' }]
  } as Response));
  render(<FileManager />);
  expect(await screen.findByRole('link', { name: 'Download train bell.mp3' }))
    .toHaveAttribute('href', '/files/audio/uuid--train%20bell.mp3?download=1');
  expect(await screen.findByRole('link', { name: 'Download train.bin' }))
    .toHaveAttribute('href', '/files/firmware/uuid--train.bin?download=1');
});

test.each([
  { kind: 'audio' as const, oldName: 'sound.mp3', newName: 'whistle.mp3', local: true },
  { kind: 'firmware' as const, oldName: 'train.bin', newName: 'update.bin', local: false }
])('renames $kind and updates the selected picker reference', async ({ kind, oldName, newName, local }) => {
  const original = { name: oldName, url: `http://host/${oldName}`, id: `server-file:${oldName}` };
  const renamed = { name: newName, url: `http://host/${newName}`, id: `server-file:${newName}` };
  let files = [original];
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    if (options?.method === 'PATCH') {
      files = [renamed];
      return { ok: true, json: async () => renamed } as Response;
    }
    return { ok: true, json: async () => String(url).endsWith(`/${kind}`) ? [...files] : [] } as Response;
  });
  function Harness() {
    const [value, setValue] = useState('');
    return <><HostedFilePicker kind={kind} value={value} onChange={setValue} useLocalReference={local} /><FileManager /></>;
  }
  render(<Harness />);
  const picker = await screen.findByRole('combobox', { name: `Hosted ${kind === 'audio' ? 'sound' : 'firmware'} files` });
  await within(picker).findByRole('option', { name: oldName });
  fireEvent.change(picker, { target: { value: local ? original.id : original.url } });
  fireEvent.click(screen.getByRole('button', { name: `Rename ${oldName}` }));
  const dialog = screen.getByRole('dialog', { name: 'Rename file' });
  expect(dialog).toHaveTextContent('previously saved links will stop working');
  fireEvent.change(within(dialog).getByRole('textbox', { name: /File name/ }), { target: { value: newName } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
  await waitFor(() => expect(picker).toHaveValue(local ? renamed.id : renamed.url));
  expect(await within(picker).findByRole('option', { name: newName })).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(`/api/v1/files/${kind}/${encodeURIComponent(oldName)}`, expect.objectContaining({
    method: 'PATCH', body: JSON.stringify({ name: newName }),
    headers: { 'X-IoTrains-File-Action': '1', 'Content-Type': 'application/json' }
  }));
});

test('keeps the rename dialog and file on server errors', async () => {
  const sound = { name: 'sound.mp3', url: 'server-file:sound', id: 'server-file:sound' };
  jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    if (options?.method === 'PATCH')
      return { ok: false, status: 400, json: async () => ({ error: 'Invalid name' }) } as Response;
    return { ok: true, json: async () => String(url).endsWith('/audio') ? [sound] : [] } as Response;
  });
  render(<FileManager />);
  fireEvent.click(await screen.findByRole('button', { name: 'Rename sound.mp3' }));
  const dialog = screen.getByRole('dialog', { name: 'Rename file' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: /File name/ }), { target: { value: 'bad.txt' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Invalid name');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('sound.mp3')).toBeInTheDocument();
});
