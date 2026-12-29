// What the pose tool shows of this activity (pose-tool.html; js/activities/packages.json "poseProps"): things for the hand and pieces of the scene to pose beside.
import { parts as CP } from './candles.js';

export default function poseProps({ Mesh, hex }) {
  function standWithCandles() {
    const m = CP.standMesh();
    for (let k = 0; k < CP.N; k++) { const c = CP.candleAt(k); m.cyl(c[0], c[2], CP.R, c[1], c[1] + CP.H0, CP.WAX, 8).cyl(c[0], c[2], 0.0012, c[1] + CP.H0, c[1] + CP.H0 + 0.012, hex('#222222'), 4); }
    return m;
  }
  return {
    things: {
      taper: { label: 'the taper (candles)', mesh: new Mesh().cyl(0, 0, 0.006, 0, CP.TAPER, CP.WAX, 8).cyl(0, 0, 0.0015, CP.TAPER, CP.TAPER + 0.01, hex('#222222'), 4),
        hold: 'fist', axis: 'y', at: [0, CP.GRIP, 0], tip: [0, CP.TAPER + 0.01, 0], tipName: 'its wick',
        hint: 'Its foot in the hollow of the fist, as the candles activity holds it; the thumb on its shaft.',
        setup: { grip: 1, thumb: { mode: 'onFinger' } } }
    },
    pieces: {
      stand: { label: 'the votive candle stand (chapel)', mesh: standWithCandles(), forward: CP.STEP, edge: 0.18, seat: '',
        targets: Object.fromEntries(Array.from({ length: CP.N }, (_, k) => { const c = CP.candleAt(k); return [`wick${k}`, { label: `candle ${k + 1}'s wick (${k < 6 ? 'front' : 'back'} row, ${(k % 6) + 1} from its left end)`, at: [c[0], c[1] + CP.H0 + 0.01, c[2]] }]; })),
        extra: { cup: { label: "the taper's cup", at: [CP.cup[0], CP.cup[1] + 0.05, CP.cup[2]] } } }
    }
  };
}
