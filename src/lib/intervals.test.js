import { describe, it, expect } from 'vitest';
import { readStreams, kmSplits, toRun } from './intervals.js';
import { detectIntervals } from './match.js';
import { decode } from './geo.js';

const N = 300; // 3 km, 1 ponto a cada 10 m, 3 s cada
const lat = Array.from({ length: N }, (_, i) => -15.74 + i * 9e-5);
const lng = Array.from({ length: N }, () => -47.89);
const streams = [
  { type: 'latlng', data: lat, data2: lng },
  { type: 'distance', data: Array.from({ length: N }, (_, i) => i * 10) },
  { type: 'time', data: Array.from({ length: N }, (_, i) => i * 3) },
  { type: 'heartrate', data: Array.from({ length: N }, () => 150) },
  { type: 'altitude', data: Array.from({ length: N }, () => 1030) },
];

describe('Intervals.icu', () => {
  it('lê latlng nos dois formatos', () => {
    expect(readStreams(streams).latlng[5]).toEqual([lat[5], lng[5]]);
    expect(readStreams([{ type: 'latlng', data: [[-15.7, -47.8], [-15.71, -47.81]] }]).latlng.length).toBe(2);
  });
  it('parciais por km', () => {
    const s = kmSplits(readStreams(streams));
    expect(s.length).toBe(3);
    expect(s[0]).toMatchObject({ d: 1000, t: 300, hr: 150 });
  });
  it('converte atividade em corrida do histórico', () => {
    const a = { id: 'i123', name: 'Tiros', type: 'Run', start_date: '2026-12-20T09:00:00Z', start_date_local: '2026-12-20T06:00:00', distance: 2990, moving_time: 897, total_elevation_gain: 4, average_heartrate: 150 };
    const ivs = [{ distance: 1000, moving_time: 270, type: 'WORK' }, { distance: 300, moving_time: 120, type: 'RECOVERY' }, { distance: 1000, moving_time: 272, type: 'WORK' }];
    const r = toRun(a, readStreams(streams), ivs);
    expect(r.id).toBe('icu-i123');
    expect(decode(r.line).length).toBeGreaterThan(1);
    expect(detectIntervals(r.laps)).toMatchObject({ reps: 2, repDist: 1000 });
  });
  it('corrida contínua (um WORK só) não vira tiro', () => {
    expect(detectIntervals([{ d: 5000, t: 1600, work: true }, { d: 500, t: 200, work: false }])).toBe(null);
  });
});
