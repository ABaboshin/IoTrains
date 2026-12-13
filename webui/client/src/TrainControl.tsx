import { Box, Button } from '@mui/material';
import Slider from '@mui/material/Slider';
import { Function, DeviceInfo, TrainCommand } from 'common';
import { FunctionComponent, useEffect, useState } from 'react';
import { useCommand } from './useCommand';

export const TrainControl: FunctionComponent<DeviceInfo> = (train: DeviceInfo) =>
  {
    const { send, message } = useCommand(train.device.id);
    const stateSpeed = typeof train.state?.speed === 'number' ? train.state.speed : 0;
    const reportedSpeed = train.state?.direction === 'backward' ? -stateSpeed : stateSpeed;
    const [value, setValue] = useState(reportedSpeed);
    useEffect(() => setValue(reportedSpeed), [reportedSpeed]);
    function SendCommand(v: number | number[])
    {
      if (typeof v === "number") {
        const command: TrainCommand = {
          function: v === 0 ? Function.Break : v > 0 ? Function.MoveForward : Function.MoveBackward,
          speed: Math.abs(v),
          discriminator: "TrainCommand"
        };
        send(command);
      }
    }

  return (<Box>
    <Slider value={value} aria-label="Speed" valueLabelDisplay="on" min={-100} max={100}
      onChange={(_, v) => { if (typeof v === 'number') setValue(v); }}
      onChangeCommitted={(_, v) => SendCommand(v)} />
    <Button variant="contained" onClick={() => { setValue(0); SendCommand(0); }}>Stop</Button>
    {message && <Box role="status">{message}</Box>}
  </Box>);
  };
