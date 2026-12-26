import { Button } from '@mui/material';
import { ChangeEvent, useEffect, useId, useRef, useState } from 'react';
import { FileKind, HostedFile, HostedFilesChange, listHostedFiles, notifyHostedFilesChanged, uploadHostedFile } from './hostedFiles';

type Props = {
  kind: FileKind;
  value: string;
  onChange: (value: string) => void;
  useLocalReference?: boolean;
  onSelect?: (file: HostedFile | undefined) => void;
  label?: string;
};

export function HostedFilePicker({ kind, value, onChange, useLocalReference = kind === 'audio', onSelect, label }: Props) {
  const [files, setFiles] = useState<HostedFile[]>([]);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const inputId = useId();
  const currentValue = useRef(value);
  const currentOnChange = useRef(onChange);
  currentValue.current = value;
  currentOnChange.current = onChange;
  const title = kind === 'audio' ? 'sound' : 'firmware';
  const extension = kind === 'audio' ? '.mp3' : '.bin';
  const maxMiB = kind === 'firmware' && useLocalReference ? 2 : 32;
  const fileValue = (file: HostedFile) => useLocalReference && file.id ? file.id : file.url;

  useEffect(() => {
    let active = true;
    let request = 0;
    async function load() {
      const currentRequest = ++request;
      try {
        const result = await listHostedFiles(kind);
        if (active && currentRequest === request) { setFiles(result); setError(''); }
      } catch (reason) {
        if (active && currentRequest === request) setError(reason instanceof Error ? reason.message : 'Could not load hosted files');
      }
    }
    function onFilesChanged(event: Event) {
      const change = (event as CustomEvent<HostedFilesChange>).detail;
      if (change.kind !== kind) return;
      if (change.removed && (currentValue.current === change.removed.id || currentValue.current === change.removed.url))
        currentOnChange.current('');
      if (change.renamed) {
        const { previous, current } = change.renamed;
        setFiles(existing => existing.map(file => file.id === previous.id ? current : file));
        if (currentValue.current === previous.id || currentValue.current === previous.url)
          currentOnChange.current(useLocalReference && current.id ? current.id : current.url);
      }
      load();
    }
    window.addEventListener('hosted-files-changed', onFilesChanged);
    load();
    return () => { active = false; window.removeEventListener('hosted-files-changed', onFilesChanged); };
  }, [kind, useLocalReference]);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > maxMiB * 1024 * 1024) { setError(`File exceeds the ${maxMiB} MiB limit`); return; }
    setUploading(true);
    setError('');
    try {
      const result = await uploadHostedFile(kind, file);
      setFiles(previous => [...previous, result].sort((a, b) => a.name.localeCompare(b.name)));
      onChange(fileValue(result));
      onSelect?.(result);
      notifyHostedFilesChanged({ kind });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not upload file');
    } finally {
      setUploading(false);
    }
  }

  return <div className="control-stack">
    <div>
      <label className="field-label" htmlFor={`${inputId}-select`}>{label ?? `Hosted ${title} files`}</label>
      <select id={`${inputId}-select`} className="field-select"
        value={files.some(file => fileValue(file) === value) ? value : ''}
        onChange={event => {
          onChange(event.target.value);
          onSelect?.(files.find(file => fileValue(file) === event.target.value));
        }}>
        <option value="">Select a file</option>
        {files.map(file => <option key={fileValue(file)} value={fileValue(file)}>{file.name}</option>)}
      </select>
    </div>
    {kind === 'firmware' && <div className="file-actions">
      <Button component="label" variant="outlined" disabled={uploading}>
        {uploading ? 'Uploading…' : `Upload ${title}`}
        <input hidden type="file" accept={extension} onChange={upload} aria-label={`Upload ${title} file`} />
      </Button>
      <span className="file-help">{extension.toUpperCase()} · up to {maxMiB} MiB</span>
    </div>}
    {error && <div className="feedback error" role="alert">{error}</div>}
    {kind === 'firmware' && <div>
      <label className="field-label" htmlFor={`${inputId}-url`}>Or enter a URL</label>
      <input id={`${inputId}-url`} className="field-input" type="url" placeholder="http://…"
        value={value.startsWith('server-file:') ? '' : value}
        onChange={event => onChange(event.target.value)} />
    </div>}
  </div>;
}
