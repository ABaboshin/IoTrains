import { Box, Button } from '@mui/material';
import { Function, DeviceInfo } from 'common';
import { FunctionComponent, useState } from 'react';
import { useCommand } from './useCommand';
import { HostedFilePicker } from './HostedFilePicker';

export const OTAControl: FunctionComponent<DeviceInfo> = (ota: DeviceInfo) =>
  {
    const [url, setUrl] = useState('');
    const { send, message } = useCommand(ota.device.id);

  return (<Box className="control-stack">
            <HostedFilePicker kind="firmware" value={url} onChange={setUrl}
              useLocalReference={ota.device.capabilities.some(x => x.type === 'ota' && x.parameters.transport === 'mqtt')} />
            <div><Button variant="contained" onClick={() => send({
              function: Function.Update,
              discriminator: "OtaCommand",
              url
            })}>Update</Button></div>
    {message && <Box className="feedback" role="status">{message}</Box>}
  </Box>);
  };
