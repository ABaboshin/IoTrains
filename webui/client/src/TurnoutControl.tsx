import { Box, Button } from '@mui/material';
import { Function, DeviceInfo } from 'common';
import { FunctionComponent } from 'react';
import { useCommand } from './useCommand';

export const TurnoutControl: FunctionComponent<DeviceInfo> = (mp3: DeviceInfo) =>
  {
    const { send, message } = useCommand(mp3.device.id);

  return (<Box>
    <Button variant="contained" onClick={() => send({
      function: Function.TurnoutPos1,
      discriminator: "Command"
    })}>Turn left</Button>
    <Button variant="contained" onClick={() => send({
      function: Function.TurnoutPos2,
      discriminator: "Command"
    })}>Turn right</Button>
    {message && <Box role="status">{message}</Box>}
  </Box>);
  };
