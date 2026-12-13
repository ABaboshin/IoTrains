import { Box, Button, Input } from '@mui/material';
import { Function, DeviceInfo } from 'common';
import { FunctionComponent, useState } from 'react';
import { useCommand } from './useCommand';

export const OTAControl: FunctionComponent<DeviceInfo> = (ota: DeviceInfo) =>
  {
    const [url, setUrl] = useState('');
    const { send, message } = useCommand(ota.device.id);

  return (<Box>
    {
      <Box>
            <Input placeholder='url' value={url} onChange={(e) => setUrl(e.target.value)} />
            <Button variant="contained" onClick={() => send({
              function: Function.Update,
              discriminator: "OtaCommand",
              url
            })}>Update</Button>
      </Box>
    }
    {message && <Box role="status">{message}</Box>}
  </Box>);
  };
