export type FileKind = 'audio' | 'firmware';
export type HostedFile = { name: string; url: string; id?: string };
export type HostedFilesChange = { kind: FileKind; removed?: HostedFile; renamed?: { previous: HostedFile; current: HostedFile } };

export function isHostedFile(value: unknown): value is HostedFile {
  return typeof value === 'object' && value !== null &&
    'name' in value && typeof value.name === 'string' &&
    'url' in value && typeof value.url === 'string' &&
    (!('id' in value) || typeof value.id === 'string');
}

async function responseError(response: Response): Promise<string> {
  const body: unknown = await response.json();
  return typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
    ? body.error : `Request failed (HTTP ${response.status})`;
}

export async function listHostedFiles(kind: FileKind): Promise<HostedFile[]> {
  const response = await fetch(`/api/v1/files/${kind}`);
  if (!response.ok) throw new Error(await responseError(response));
  const result: unknown = await response.json();
  if (!Array.isArray(result) || !result.every(isHostedFile)) throw new Error('Invalid hosted file list');
  return result;
}

export async function uploadHostedFile(kind: FileKind, file: File): Promise<HostedFile> {
  const body = new FormData();
  body.append('file', file);
  const response = await fetch(`/api/v1/files/${kind}`, { method: 'POST', headers: { 'X-IoTrains-Upload': '1' }, body });
  if (!response.ok) throw new Error(await responseError(response));
  const result: unknown = await response.json();
  if (!isHostedFile(result)) throw new Error('Invalid upload response');
  return result;
}

export async function deleteHostedFile(kind: FileKind, file: HostedFile): Promise<void> {
  if (!file.id?.startsWith('server-file:')) throw new Error('File has no valid server reference');
  const filename = file.id.slice('server-file:'.length);
  const response = await fetch(`/api/v1/files/${kind}/${encodeURIComponent(filename)}`, {
    method: 'DELETE', headers: { 'X-IoTrains-File-Action': '1' }
  });
  if (!response.ok) throw new Error(await responseError(response));
}

export async function renameHostedFile(kind: FileKind, file: HostedFile, name: string): Promise<HostedFile> {
  if (!file.id?.startsWith('server-file:')) throw new Error('File has no valid server reference');
  const filename = file.id.slice('server-file:'.length);
  const response = await fetch(`/api/v1/files/${kind}/${encodeURIComponent(filename)}`, {
    method: 'PATCH', headers: { 'X-IoTrains-File-Action': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  });
  if (!response.ok) throw new Error(await responseError(response));
  const result: unknown = await response.json();
  if (!isHostedFile(result) || !result.id?.startsWith('server-file:')) throw new Error('Invalid rename response');
  return result;
}

export function notifyHostedFilesChanged(change: HostedFilesChange): void {
  window.dispatchEvent(new CustomEvent<HostedFilesChange>('hosted-files-changed', { detail: change }));
}
