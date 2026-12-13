import { Box, Button, Input } from '@mui/material';
import { Function, DeviceInfo, CapabilityType } from 'common';
import { FunctionComponent, useState } from 'react';
import { useCommand } from './useCommand';

export const MP3Control: FunctionComponent<DeviceInfo> = (mp3: DeviceInfo) =>
  {
    const [url, setUrl] = useState('');
    const { send, message } = useCommand(mp3.device.id);

  return (<Box>
    {
      mp3.device.capabilities.some(x => x.type === CapabilityType.Player && x.operations.includes(Function.PlayURL)) &&
      <Box>
            <Input placeholder='url' value={url} onChange={(e) => setUrl(e.target.value)} />
            <Button variant="contained" onClick={() => send({
              function: Function.PlayURL,
              discriminator: "Mp3Command",
              url
            })}>Play url</Button>
      </Box>
    }

    {
      mp3.device.capabilities.filter(x => x.type === CapabilityType.Player && x.operations.includes(Function.PlayID))
      .flatMap(x => x.parameters.soundIds || []).map(x =>
        <Button key={x} variant="contained" onClick={() => send({
          function: Function.PlayID,
          discriminator: "Mp3Command",
          url: x
        })}>Play built-in {x}</Button>
        )
    }

    {mp3.device.capabilities.some(x => x.type === CapabilityType.Player && x.operations.includes(Function.StopPlay)) && <Box>
      <Button variant="contained" onClick={() => send({
        function: Function.StopPlay,
        url: "",
        discriminator: "Mp3Command"
      })}>Stop sound</Button>
    </Box>}
    {message && <Box role="status">{message}</Box>}
  </Box>);
  };
