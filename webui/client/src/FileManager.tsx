import { Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, TextField } from '@mui/material';
import { ChangeEvent, FormEvent, useEffect, useId, useState } from 'react';
import { deleteHostedFile, FileKind, HostedFile, HostedFilesChange, hostedFileDownloadUrl, listHostedFiles, notifyHostedFilesChanged, renameHostedFile, uploadHostedFile, uploadLimitMiB } from './hostedFiles';

function FileSection({ kind }: { kind: FileKind }) {
  const [files, setFiles] = useState<HostedFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<HostedFile | null>(null);
  const [renaming, setRenaming] = useState<HostedFile | null>(null);
  const [newName, setNewName] = useState('');
  const inputId = useId();
  const title = kind === 'audio' ? 'Sound files' : 'Firmware files';
  const extension = kind === 'audio' ? '.mp3' : '.bin';

  useEffect(() => {
    let active = true;
    let request = 0;
    async function load() {
      const currentRequest = ++request;
      setLoading(true);
      try {
        const result = await listHostedFiles(kind);
        if (result.some(file => !file.id?.startsWith('server-file:') || file.id.length === 'server-file:'.length))
          throw new Error('Hosted file list contains an invalid server reference');
        if (active && currentRequest === request) { setFiles(result); setListError(''); }
      } catch (reason) {
        if (active && currentRequest === request)
          setListError(reason instanceof Error ? reason.message : 'Could not load hosted files');
      } finally {
        if (active && currentRequest === request) setLoading(false);
      }
    }
    function onFilesChanged(event: Event) {
      if ((event as CustomEvent<HostedFilesChange>).detail.kind === kind) load();
    }
    window.addEventListener('hosted-files-changed', onFilesChanged);
    load();
    return () => { active = false; window.removeEventListener('hosted-files-changed', onFilesChanged); };
  }, [kind]);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setActionError('');
    if (!file.size || file.size > uploadLimitMiB[kind] * 1024 * 1024) {
      setActionError(`Choose a non-empty file of at most ${uploadLimitMiB[kind]} MiB.`);
      return;
    }
    setBusy(true);
    try {
      await uploadHostedFile(kind, file);
      notifyHostedFilesChanged({ kind });
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Could not upload file');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!selected) return;
    setBusy(true);
    setActionError('');
    try {
      await deleteHostedFile(kind, selected);
      notifyHostedFilesChanged({ kind, removed: selected });
      setSelected(null);
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Could not delete file');
    } finally {
      setBusy(false);
    }
  }

  async function rename(event: FormEvent) {
    event.preventDefault();
    if (!renaming) return;
    setBusy(true);
    setActionError('');
    try {
      const current = await renameHostedFile(kind, renaming, newName);
      notifyHostedFilesChanged({ kind, renamed: { previous: renaming, current } });
      setRenaming(null);
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Could not rename file');
    } finally {
      setBusy(false);
    }
  }

  const seenNames = new Set<string>();
  const duplicateNames = new Set<string>();
  files.forEach(file => {
    if (seenNames.has(file.name)) duplicateNames.add(file.name);
    seenNames.add(file.name);
  });

  return <section className="file-section" aria-labelledby={`${inputId}-title`}>
    <div className="file-section-header">
      <div>
        <h2 id={`${inputId}-title`}>{title}</h2>
        <p>{kind === 'audio' ? `MP3, OGG or WAV files, up to ${uploadLimitMiB.audio} MiB. All uploads are converted to mono MP3.` : `.BIN files, up to ${uploadLimitMiB.firmware} MiB`}</p>
      </div>
      <Button component="label" variant="outlined" disabled={busy}>
        {busy && !selected && !renaming ? 'Uploading…' : 'Upload'}
        <input hidden type="file" accept={kind === 'audio' ? '.mp3,.ogg,.wav' : extension}
          onChange={upload} aria-label={`Upload ${title.toLowerCase()}`} />
      </Button>
    </div>
    {listError && <Alert severity="error">{listError}</Alert>}
    {!selected && !renaming && actionError && <Alert severity="error">{actionError}</Alert>}
    {loading && <p className="file-list-status" role="status">Loading files…</p>}
    {!loading && !listError && !files.length && <p className="file-list-status">No files uploaded yet.</p>}
    {files.length > 0 && <ul className="hosted-file-list">
      {files.map((file, index) => <li key={file.id ?? file.url}>
        <div className="hosted-file-name">
          <span>{file.name}</span>
          {duplicateNames.has(file.name) &&
            <small id={`${inputId}-file-${index}`}>ID {file.id?.slice('server-file:'.length)}</small>}
        </div>
        <div className="hosted-file-actions">
          <Button href={hostedFileDownloadUrl(kind, file)} aria-label={`Download ${file.name}`}
            aria-describedby={duplicateNames.has(file.name) ? `${inputId}-file-${index}` : undefined}>Download</Button>
          <Button disabled={busy} aria-label={`Rename ${file.name}`}
            aria-describedby={duplicateNames.has(file.name) ? `${inputId}-file-${index}` : undefined}
            onClick={() => { setActionError(''); setNewName(file.name); setRenaming(file); }}>Rename</Button>
          <Button color="error" disabled={busy} aria-label={`Delete ${file.name}`}
            aria-describedby={duplicateNames.has(file.name) ? `${inputId}-file-${index}` : undefined}
            onClick={() => { setActionError(''); setSelected(file); }}>Delete</Button>
        </div>
      </li>)}
    </ul>}
    <Dialog open={selected !== null} onClose={() => { if (!busy) setSelected(null); }}
      aria-labelledby={`${inputId}-delete-title`} aria-describedby={`${inputId}-delete-description`}>
      <DialogTitle id={`${inputId}-delete-title`}>Delete file?</DialogTitle>
      <DialogContent>
        <DialogContentText id={`${inputId}-delete-description`}>
          Delete {selected?.name} from the server? This cannot be undone and does not remove copies stored on devices.
          {selected && duplicateNames.has(selected.name) && <> ID: {selected.id?.slice('server-file:'.length)}</>}
        </DialogContentText>
        {selected && actionError && <Alert severity="error" sx={{ mt: 2 }}>{actionError}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={() => setSelected(null)}>Cancel</Button>
        <Button color="error" variant="contained" disabled={busy} onClick={remove}>
          {busy ? 'Deleting…' : 'Delete'}
        </Button>
      </DialogActions>
    </Dialog>
    <Dialog open={renaming !== null} onClose={() => { if (!busy) setRenaming(null); }}
      aria-labelledby={`${inputId}-rename-title`} aria-describedby={`${inputId}-rename-description`}>
      <form onSubmit={rename}>
        <DialogTitle id={`${inputId}-rename-title`}>Rename file</DialogTitle>
        <DialogContent>
          <DialogContentText id={`${inputId}-rename-description`}>
            Renaming changes the server file reference and URL; previously saved links will stop working.
            {renaming && duplicateNames.has(renaming.name) && <> ID: {renaming.id?.slice('server-file:'.length)}</>}
          </DialogContentText>
          <TextField autoFocus fullWidth margin="normal" label="File name" value={newName}
            onChange={event => setNewName(event.target.value)} disabled={busy} required
            inputProps={{ maxLength: 100 }} helperText={`Keep the ${extension} extension; use letters, numbers, spaces, dots, underscores or hyphens.`} />
          {renaming && actionError && <Alert severity="error" sx={{ mt: 2 }}>{actionError}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setRenaming(null)}>Cancel</Button>
          <Button variant="contained" type="submit" disabled={busy}>{busy ? 'Renaming…' : 'Rename'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  </section>;
}

export default function FileManager() {
  return <>
    <div className="page-heading">
      <div>
        <div className="eyebrow">Your shared library</div>
        <h1>Files.</h1>
        <p>Manage sounds and firmware stored on the server.</p>
      </div>
    </div>
    <div className="file-sections">
      <FileSection kind="audio" />
      <FileSection kind="firmware" />
    </div>
    <div className="page-footer">IOTRAINS &nbsp; / &nbsp; YOUR RAILWAY CONTROL DESK</div>
  </>;
}
