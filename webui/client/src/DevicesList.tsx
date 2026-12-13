import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import { CapabilityType, DeviceInfo } from 'common';
import { useEffect, useState } from 'react';
import { TrainControl } from './TrainControl';
import { Alert, Divider } from '@mui/material';
import { MP3Control } from './MP3Control';
import { TurnoutControl } from './TurnoutControl';
import { LightControl } from './LightControl';
import { OTAControl } from './OTAControl';

export default function DevicesList() {
  const [rows, setRows] = useState<DeviceInfo[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch('/api/v1/device');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: DeviceInfo[] = await response.json();
        if (active) { setRows(data); setError(''); }
      } catch {
        if (active) setError('Could not refresh device availability.');
      }
    }
    refresh();
    const timer = setInterval(refresh, 3000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  return (
    <Box sx={{ width: '90%' }}>
      <Paper sx={{ width: '90%', mb: 2 }}>
        {error && <Alert severity="error">{error}</Alert>}
        {rows && rows.map((row, index) => {
          return (
            <Box key={row.device.id}>
              {row.device.id} — {row.online ? 'Online' : 'Offline'}
              {row.lastSeen > 0 && ` (last seen ${new Date(row.lastSeen).toLocaleString()})`}
              <Divider />
              <fieldset disabled={!row.online}>
              {
                row.device.capabilities.map((x, i, ar) => x.type).includes(CapabilityType.Train) && <TrainControl {...row} />
              }
              {
                row.device.capabilities.map((x, i, ar) => x.type).includes(CapabilityType.Player) && <MP3Control {...row} />
              }
              {
                row.device.capabilities.map((x, i, ar) => x.type).includes(CapabilityType.Turnout) && <TurnoutControl {...row} />
              }
              {
                row.device.capabilities.some(x => x.type === CapabilityType.Light || x.type === CapabilityType.Switch) && <LightControl {...row} />
              }
              {
                row.device.capabilities.map((x, i, ar) => x.type).includes(CapabilityType.Ota) && <OTAControl {...row} />
              }
              </fieldset>
            </Box>
          );
        })}
      </Paper>
    </Box>
  );
}
