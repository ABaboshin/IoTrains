import { Command } from 'common';
import { useState } from 'react';

export function useCommand(deviceId: string) {
  const [message, setMessage] = useState('');
  async function send(command: Command) {
    setMessage(command.discriminator === 'Mp3Command' && command.function === 'play_url'
      ? 'Downloading and sending audio to the device…'
      : command.discriminator === 'OtaCommand' ? 'Sending firmware to the device…'
      : 'Waiting for device acknowledgement…');
    try {
      const response = await fetch(`/api/v1/device/${encodeURIComponent(deviceId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command)
      });
      const body: { error?: string; status?: string; commandId?: string } = await response.json();
      if (!response.ok) {
        setMessage(body.error || `Command failed (HTTP ${response.status})`);
      } else if (body.status === 'executed' &&
                 typeof body.commandId === 'string' &&
                 /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.commandId)) {
        setMessage(command.discriminator === 'OtaCommand'
          ? 'Firmware update acknowledged.'
          : command.discriminator === 'Mp3Command' && command.function !== 'stop_play'
          ? 'Playback started.'
          : 'Command executed.');
      } else {
        setMessage('Could not confirm command execution.');
      }
    } catch {
      setMessage('Could not confirm command execution.');
    }
  }
  return { send, message };
}
