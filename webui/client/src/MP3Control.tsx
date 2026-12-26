import { Box, Button } from '@mui/material';
import { Function, DeviceInfo, CapabilityType } from 'common';
import { FunctionComponent, useState } from 'react';
import { useCommand } from './useCommand';
import { HostedFilePicker } from './HostedFilePicker';
import { SoundFileSync } from './SoundFileSync';

export const MP3Control: FunctionComponent<DeviceInfo> = (mp3: DeviceInfo) =>
  {
    const [url, setUrl] = useState('');
    const { send, message } = useCommand(mp3.device.id);

  return (<Box className="control-stack">
    {
      mp3.device.capabilities.some(x => x.type === CapabilityType.Player && x.operations.includes(Function.PlayURL)) &&
      <Box className="control-stack">
            <HostedFilePicker kind="audio" value={url} onChange={setUrl} />
            <div><Button variant="contained" onClick={() => send({
              function: Function.PlayURL,
              discriminator: "Mp3Command",
              url
            })}>Send and play</Button></div>
      </Box>
    }

    {
      <Box className="control-row">{mp3.device.capabilities.filter(x => x.type === CapabilityType.Player && x.operations.includes(Function.PlayID))
      .flatMap(x => x.parameters.soundIds || []).map(x =>
        <Button key={x} variant="outlined" onClick={() => send({
          function: Function.PlayID,
          discriminator: "Mp3Command",
          url: x
        })}>Play {x}</Button>
        )}</Box>
    }

    {mp3.device.capabilities.some(x => x.type === CapabilityType.Player && x.operations.includes(Function.StopPlay)) && <Box>
      <Button variant="outlined" onClick={() => send({
        function: Function.StopPlay,
        url: "",
        discriminator: "Mp3Command"
      })}>Stop sound</Button>
    </Box>}
    {message && <Box className="feedback" role="status">{message}</Box>}
    <SoundFileSync {...mp3} />
  </Box>);
  };
