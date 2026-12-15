import { Button } from '@mui/material';
import { ChangeEvent, useEffect, useId, useState } from 'react';

type HostedFile = { name: string; url: string };
type Props = {
  kind: 'audio' | 'firmware';
  value: string;
  onChange: (value: string) => void;
};

function isHostedFile(value: unknown): value is HostedFile {
  return typeof value === 'object' && value !== null &&
    'name' in value && typeof value.name === 'string' &&
    'url' in value && typeof value.url === 'string';
}

async function responseError(response: Response): Promise<string> {
  const body: unknown = await response.json();
  return typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
    ? body.error : `Request failed (HTTP ${response.status})`;
}

export function HostedFilePicker({ kind, value, onChange }: Props) {
  const [files, setFiles] = useState<HostedFile[]>([]);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const inputId = useId();
  const title = kind === 'audio' ? 'sound' : 'firmware';
  const extension = kind === 'audio' ? '.mp3' : '.bin';

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch(`/api/v1/files/${kind}`);
        if (!response.ok) throw new Error(await responseError(response));
        const result: unknown = await response.json();
        if (!Array.isArray(result) || !result.every(isHostedFile)) throw new Error('Invalid hosted file list');
        if (active) { setFiles(result); setError(''); }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Could not load hosted files');
      }
    }
    load();
    return () => { active = false; };
  }, [kind]);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 32 * 1024 * 1024) { setError('File exceeds the 32 MiB limit'); return; }
    setUploading(true);
    setError('');
    try {
      const body = new FormData();
      body.append('file', file);
      const response = await fetch(`/api/v1/files/${kind}`, { method: 'POST', headers: { 'X-IoTrains-Upload': '1' }, body });
      if (!response.ok) throw new Error(await responseError(response));
      const result: unknown = await response.json();
      if (!isHostedFile(result)) throw new Error('Invalid upload response');
      setFiles(previous => [...previous, result].sort((a, b) => a.name.localeCompare(b.name)));
      onChange(result.url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not upload file');
    } finally {
      setUploading(false);
    }
  }

  return <div className="control-stack">
    <div>
      <label className="field-label" htmlFor={`${inputId}-select`}>Hosted {title} files</label>
      <select id={`${inputId}-select`} className="field-select"
        value={files.some(file => file.url === value) ? value : ''}
        onChange={event => onChange(event.target.value)}>
        <option value="">Select a file</option>
        {files.map(file => <option key={file.url} value={file.url}>{file.name}</option>)}
      </select>
    </div>
    <div className="file-actions">
      <Button component="label" variant="outlined" disabled={uploading}>
        {uploading ? 'Uploading…' : `Upload ${title}`}
        <input hidden type="file" accept={extension} onChange={upload} aria-label={`Upload ${title} file`} />
      </Button>
      <span className="file-help">{extension.toUpperCase()} · up to 32 MiB</span>
    </div>
    {error && <div className="feedback error" role="alert">{error}</div>}
    <div>
      <label className="field-label" htmlFor={`${inputId}-url`}>Or enter a URL</label>
      <input id={`${inputId}-url`} className="field-input" type="url" placeholder="http://…" value={value}
        onChange={event => onChange(event.target.value)} />
    </div>
  </div>;
}
