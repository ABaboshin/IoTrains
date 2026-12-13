import { Box, Button } from '@mui/material';
import { Function, DeviceInfo, CapabilityType } from 'common';
import { FunctionComponent } from 'react';
import { useCommand } from './useCommand';

export const LightControl: FunctionComponent<DeviceInfo> = (light: DeviceInfo) => {
  const { send, message } = useCommand(light.device.id);

  return (<Box>
    {light.device.capabilities.some(x => x.type === CapabilityType.Switch) && <Box className="control-row">
      <span className="control-row-label">Switch</span>
      <Button variant="contained" aria-label="Switch on" onClick={() => send({
        function: Function.On, discriminator: "Command"
      })}>On</Button>
      <Button variant="outlined" aria-label="Switch off" onClick={() => send({
        function: Function.Off, discriminator: "Command"
      })}>Off</Button>
    </Box>}
    {
    light.device.capabilities.filter(x => x.type === CapabilityType.Light).map((x, i, ar) => x.value).map(x =>
      <Box key={x} className="control-row">
        <span className="control-row-label">{x}</span>
        <Button variant="contained" aria-label={`${x} on`} onClick={() => send({
          function: Function.On,
          discriminator: "LightCommand",
          name: x
        })}>On</Button>
        <Button variant="outlined" aria-label={`${x} off`} onClick={() => send({
          function: Function.Off,
          discriminator: "LightCommand",
          name: x
        })}>Off</Button>
      </Box>
    )
  }
  {message && <Box className="feedback" role="status">{message}</Box>}
  </Box>);
};
