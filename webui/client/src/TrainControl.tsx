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
    <div className="speed-readout"><span className="speed-value">{Math.abs(value)}<small>%</small></span><span className="speed-direction">{value === 0 ? 'Stopped' : value > 0 ? 'Forward' : 'Reverse'}</span></div>
    <div className="slider-wrap"><Slider value={value} aria-label="Speed" valueLabelDisplay="auto" min={-100} max={100}
      track={false} marks={[{ value: 0 }]}
      getAriaValueText={speed => `${Math.abs(speed)} percent ${speed === 0 ? 'stopped' : speed > 0 ? 'forward' : 'reverse'}`}
      onChange={(_, v) => { if (typeof v === 'number') setValue(v); }}
      onChangeCommitted={(_, v) => SendCommand(v)} /></div>
    <div className="slider-labels"><span>Reverse</span><span>Stop</span><span>Forward</span></div>
    <Button color="error" variant="outlined" onClick={() => { setValue(0); SendCommand(0); }}>Stop train</Button>
    {message && <Box className="feedback" role="status">{message}</Box>}
  </Box>);
  };
