import { Box, Button } from '@mui/material';
import { Function, DeviceInfo, CapabilityType } from 'common';
import { FunctionComponent } from 'react';
import { useCommand } from './useCommand';

export const LightControl: FunctionComponent<DeviceInfo> = (light: DeviceInfo) => {
  const { send, message } = useCommand(light.device.id);

  return (<Box>
    {light.device.capabilities.some(x => x.type === CapabilityType.Switch) && <Box>
      Switch
      <Button variant="contained" onClick={() => send({
        function: Function.On, discriminator: "Command"
      })}>On</Button>
      <Button variant="contained" onClick={() => send({
        function: Function.Off, discriminator: "Command"
      })}>Off</Button>
    </Box>}
    {
    light.device.capabilities.filter(x => x.type === CapabilityType.Light).map((x, i, ar) => x.value).map(x =>
      <Box key={x}>
        {x}
        <Button variant="contained" onClick={() => send({
          function: Function.On,
          discriminator: "LightCommand",
          name: x
        })}>On</Button>
        <Button variant="contained" onClick={() => send({
          function: Function.Off,
          discriminator: "LightCommand",
          name: x
        })}>Off</Button>
      </Box>
    )
  }
  {message && <Box role="status">{message}</Box>}
  </Box>);
};
