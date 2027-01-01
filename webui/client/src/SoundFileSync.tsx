import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, TextField } from '@mui/material';
import { CapabilityType, DeviceInfo, Function as Operation } from 'common';
import { useId, useState } from 'react';
import { HostedFilePicker } from './HostedFilePicker';
import { isHostedFile, notifyHostedFilesChanged } from './hostedFiles';
import { useCommand } from './useCommand';

export function SoundFileSync({ device, online }: DeviceInfo) {
  const players = device.capabilities.filter(capability => capability.type === CapabilityType.Player);
  const canSave = players.some(capability => capability.operations.includes(Operation.SaveFile));
  const canGet = players.some(capability => capability.operations.includes(Operation.GetFile));
  const canDelete = players.some(capability => capability.operations.includes(Operation.DeleteFile));
  const names = Array.from(new Set(players.flatMap(capability => capability.parameters.soundIds ?? [])));
  const [source, setSource] = useState('');
  const [name, setName] = useState('');
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState('');
  const { send, message } = useCommand(device.id);
  const inputId = useId();
  const validName = /^(?!\.)[A-Za-z0-9_.-]{1,26}\.mp3$/.test(name);

  async function transfer(operation: Operation.SaveFile | Operation.GetFile | Operation.DeleteFile) {
    setBusy(true);
    try {
      const result = await send(operation === Operation.SaveFile
        ? { discriminator: 'FileCommand', function: operation, name, url: source }
        : { discriminator: 'FileCommand', function: operation, name: operation === Operation.DeleteFile ? deleting : selected });
      if (operation === Operation.GetFile && isHostedFile(result?.file))
        notifyHostedFilesChanged({ kind: 'audio' });
      if (operation === Operation.DeleteFile) {
        if (result) setSelected('');
        setDeleting('');
      }
    } finally {
      setBusy(false);
    }
  }

  if (!canSave && (!names.length || (!canGet && !canDelete))) return null;
  return <details className="foldable-section sync-section">
    <summary>Sync sound files between device and host</summary>
    <div className="sync-layout">
      {canSave && <fieldset className="sync-direction" disabled={busy || !online}>
        <legend>Host to device</legend>
        <p>Choose a hosted file and copy it onto the device.</p>
        <HostedFilePicker kind="audio" value={source} onChange={setSource} label="Host sound files"
          onSelect={file => {
            const base = file?.name.replace(/\.mp3$/i, '').replace(/[^A-Za-z0-9_.-]/g, '_').replace(/^\.+/, '').slice(0, 26);
            setName(base ? `${base}.mp3` : '');
          }} />
        <TextField label="Device file name" size="small" value={name} onChange={event => setName(event.target.value)}
          inputProps={{ maxLength: 30 }} error={!!name && !validName}
          helperText={validName ? 'Existing device files are not overwritten.' : 'Use an .mp3 name with letters, digits, dots, underscores or hyphens.'} />
        <Button variant="contained" disabled={!source || !validName || names.includes(name)}
          onClick={() => transfer(Operation.SaveFile)}>Copy to device</Button>
      </fieldset>}

      {names.length > 0 && (canGet || canDelete) && <fieldset className="sync-direction" disabled={busy || !online}>
        <legend>Device to host</legend>
        <p>{`Choose one of ${names.length} device file${names.length === 1 ? '' : 's'} to copy or remove.`}</p>
        <div>
          <label className="field-label" htmlFor={inputId}>Device sound files</label>
          <select id={inputId} className="field-select" value={names.includes(selected) ? selected : ''}
            onChange={event => setSelected(event.target.value)}>
            <option value="">Select a file</option>
            {names.map(file => <option key={file} value={file}>{file}</option>)}
          </select>
        </div>
        <div className="sync-actions">
          {canGet && <Button variant="outlined" disabled={!names.includes(selected)}
            onClick={() => transfer(Operation.GetFile)}>Copy to host</Button>}
          {canDelete && <Button variant="outlined" color="error" disabled={!names.includes(selected)}
            onClick={() => setDeleting(selected)}>Delete from device</Button>}
        </div>
      </fieldset>}
    </div>
    {message && <div className="feedback" role="status">{message}</div>}
    <Dialog open={!!deleting} onClose={() => { if (!busy) setDeleting(''); }}
      aria-labelledby={`${inputId}-delete-title`} aria-describedby={`${inputId}-delete-description`}>
      <DialogTitle id={`${inputId}-delete-title`}>Delete device file?</DialogTitle>
      <DialogContent><DialogContentText id={`${inputId}-delete-description`}>
        Delete {deleting} from {device.id}? Current sound playback will stop. The server copy is not deleted.
      </DialogContentText></DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={() => setDeleting('')}>Cancel</Button>
        <Button variant="contained" color="error" disabled={busy || !online || !names.includes(deleting)}
          onClick={() => transfer(Operation.DeleteFile)}>{busy ? 'Deleting…' : 'Delete'}</Button>
      </DialogActions>
    </Dialog>
  </details>;
}
