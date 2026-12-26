import { Command } from 'common';
import { useState } from 'react';
import { isHostedFile } from './hostedFiles';

export function useCommand(deviceId: string) {
  const [message, setMessage] = useState('');
  async function send(command: Command) {
    setMessage(command.discriminator === 'FileCommand'
      ? command.function === 'save_file' ? 'Saving file to the device…'
        : command.function === 'delete_file' ? 'Deleting file from the device…' : 'Receiving file from the device…'
      : command.discriminator === 'Mp3Command' && command.function === 'play_url'
      ? 'Downloading and sending audio to the device…'
      : command.discriminator === 'OtaCommand' ? 'Sending firmware to the device…'
      : 'Waiting for device acknowledgement…');
    try {
      const response = await fetch(`/api/v1/device/${encodeURIComponent(deviceId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command)
      });
      const body: { error?: string; status?: string; commandId?: string; file?: unknown } = await response.json();
      if (!response.ok) {
        setMessage(body.error || `Command failed (HTTP ${response.status})`);
      } else if (body.status === 'executed' &&
                 typeof body.commandId === 'string' &&
                 /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.commandId)) {
        if (command.discriminator === 'FileCommand' && command.function === 'get_file' && !isHostedFile(body.file)) {
          setMessage('Could not confirm that the file was stored on the server.');
          return;
        }
        setMessage(command.discriminator === 'FileCommand'
          ? command.function === 'save_file' ? 'File saved on the device without playback.'
            : command.function === 'delete_file' ? 'File deleted from the device.' : 'File received and stored on the server.'
          : command.discriminator === 'OtaCommand'
          ? 'Firmware update acknowledged.'
          : command.discriminator === 'Mp3Command' && command.function !== 'stop_play'
          ? 'Playback started.'
          : 'Command executed.');
        return body;
      } else {
        setMessage('Could not confirm command execution.');
      }
    } catch {
      setMessage('Could not confirm command execution.');
    }
  }
  return { send, message };
}
