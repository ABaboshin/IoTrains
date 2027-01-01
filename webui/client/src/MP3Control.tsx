import { Box, Button } from '@mui/material';
import { Function, DeviceInfo, CapabilityType } from 'common';
import { FunctionComponent, useEffect, useState } from 'react';
import { useCommand } from './useCommand';
import { HostedFilePicker } from './HostedFilePicker';
import { SoundFileSync } from './SoundFileSync';
import { HostedFilesChange, listHostedFiles } from './hostedFiles';

export const MP3Control: FunctionComponent<DeviceInfo> = (mp3: DeviceInfo) =>
  {
    const [url, setUrl] = useState('');
    const [hostedSoundCount, setHostedSoundCount] = useState(0);
    const { send, message } = useCommand(mp3.device.id);
    const canPlayUrl = mp3.device.capabilities.some(x =>
      x.type === CapabilityType.Player && x.operations.includes(Function.PlayURL));

    useEffect(() => {
      if (!canPlayUrl) {
        setHostedSoundCount(0);
        return;
      }

      let active = true;
      async function load() {
        try {
          const files = await listHostedFiles('audio');
          if (active) setHostedSoundCount(files.length);
        } catch {
          if (active) setHostedSoundCount(0);
        }
      }
      function onFilesChanged(event: Event) {
        const change = (event as CustomEvent<HostedFilesChange>).detail;
        if (change.kind === 'audio') load();
      }
      window.addEventListener('hosted-files-changed', onFilesChanged);
      load();
      return () => {
        active = false;
        window.removeEventListener('hosted-files-changed', onFilesChanged);
      };
    }, [canPlayUrl]);

    const onboardSoundNames = Array.from(new Set(mp3.device.capabilities
      .filter(x => x.type === CapabilityType.Player && x.operations.includes(Function.PlayID))
      .flatMap(x => x.parameters.soundIds || [])));

  return (<Box className="control-stack">
    {onboardSoundNames.length > 0 &&
      <section className="sound-block" aria-label="Onboard sound files">
        <h4>Onboard</h4>
        <Box className="control-row">
          {onboardSoundNames.map(x =>
              <Button key={x} variant="outlined" onClick={() => send({
                function: Function.PlayID,
                discriminator: "Mp3Command",
                url: x
              })}>Play {x}</Button>
          )}
        </Box>
      </section>
    }

    {hostedSoundCount > 0 && canPlayUrl && onboardSoundNames.length === 0 &&
      <Box className="sound-block">
        <Box className="control-stack">
          <HostedFilePicker kind="audio" value={url} onChange={setUrl} />
          <div><Button variant="contained" disabled={!url} onClick={() => send({
            function: Function.PlayURL,
            discriminator: "Mp3Command",
            url
          })}>Send and play</Button></div>
        </Box>
      </Box>
    }

    {hostedSoundCount > 0 && canPlayUrl && onboardSoundNames.length > 0 &&
      <details className="foldable-section sound-block">
        <summary>Hosted</summary>
        <Box className="control-stack">
          <HostedFilePicker kind="audio" value={url} onChange={setUrl} />
          <div><Button variant="contained" disabled={!url} onClick={() => send({
            function: Function.PlayURL,
            discriminator: "Mp3Command",
            url
          })}>Send and play</Button></div>
        </Box>
      </details>
    }

    {mp3.device.capabilities.some(x => x.type === CapabilityType.Player && x.operations.includes(Function.StopPlay)) &&
      <Box>
        <Button variant="outlined" onClick={() => send({
          function: Function.StopPlay,
          url: "",
          discriminator: "Mp3Command"
        })}>Stop sound</Button>
      </Box>
    }

    {message && <Box className="feedback" role="status">{message}</Box>}
    <SoundFileSync {...mp3} />
  </Box>);
  };
