// What the pose tool shows of this activity (pose-tool.html; js/activities/packages.json "poseProps"): things for the hand and pieces of the scene to pose beside.
import * as CH from './pieces.js';
import { lewisMesh, lewisAtlas, LEWIS_ATLAS } from './lewis.js';
import { initial as chessStart } from './chess-rules.js';
import { STOOL } from './objects.js';

const FILES = 'abcdefgh';

export default async function poseProps({ Mesh, hex, PATTERN, lathe, joined, SEAT }) {
  // a chess pawn (boxwood): 5.6 cm tall, its head a ball 2.2 cm across
  const PAWN = [[0, 0], [0.016, 0], [0.016, 0.004], [0.0135, 0.008], [0.009, 0.014], [0.0065, 0.026], [0.011, 0.029], [0.011, 0.031], [0.006, 0.034],
    ...Array.from({ length: 9 }, (_, i) => { const a = -Math.PI / 2 + ((i + 1) * Math.PI) / 9; return [0.011 * Math.cos(a) + (i === 8 ? 0 : 0), 0.045 + 0.011 * Math.sin(a)]; })];
  const pawnMesh = lathe(new Mesh(), [[0, 0], ...PAWN.slice(1)], hex('#e2c58f'));
  pawnMesh.tri([0, 0, 0], [0.016, 0, 0], [0, 0, 0.016], hex('#e2c58f'));
  /**
   * The castle's chess table (Dave, 20 Dec: "add the chess table to the pose tool"; "a 60 cm table in the kitchen and the pose
   * tool"; the clips for moving a piece, the elbow high so that the sleeve clears the pieces): the chess activity's own small
   * table (js/activities/chess/manifest.json scenery.table: its size and height) with the board in its middle, in the board's
   * frame: white's side toward the figure (+z), a1 at its left. The figure sits on the stool where the activity puts white's
   * (objects.js STOOL), the seat's front edge under the table's. The pieces stand in their starting places.
   */
  const CHESS = await fetch(new URL('manifest.json', import.meta.url)).then((r) => r.json()).then((m) => { const T = m.scenery.table; return { top: T.top, w: T.own[0], d: T.own[1] }; });
  CHESS.board = CHESS.top + CH.TOP;
  const chessTable = () => CH.tableMesh(CHESS.w, CHESS.d, CHESS.top);
  /** The board, and each piece in its starting place (the Lewis figures, with their pictures; else the plain ones): one by one, so
   *  that a hand can take one up (an event that takes hold, Dave 20 Dec). The pieces are the table's loose things, by square. */
  /** A mesh turned half round about its upright axis: the white pieces face black across the board, as the castle sets them
   *  (objects.js turns white's by π; Dave, 20 Dec: "the white pieces appear to be facing the wrong way"). */
  function halfTurned(M) {
    const m = new Mesh(); m.p = M.p.map((v, i) => (i % 3 === 1 ? v : -v)); m.n = M.n.map((v, i) => (i % 3 === 1 ? v : -v)); m.uv = [...M.uv]; m.c = [...M.c]; m.i = [...M.i];
    return m;
  }
  function chessSets() {
    const start = chessStart('modern').board, lewis = !!LEWIS_ATLAS, out = { board: { mesh: joined([[CH.boardMesh(), [0, CHESS.top, 0]]]), pattern: PATTERN.plain } };
    start.forEach((p, sq) => {
      if (!p) return; const c = p[0], q = CH.squareAt(sq), at = [q[0], CHESS.top + q[1], q[2]];
      const M = (lewis ? lewisMesh : CH.pieceMesh)(p[1], c, 'red');
      out[`${FILES[sq % 8]}${(sq >> 3) + 1}`] = { mesh: joined([[c === 'w' ? halfTurned(M) : M, at]]), pattern: PATTERN.plain, image: lewis ? lewisAtlas(c) : null, twoSided: !lewis, loose: { at, grip: [q[0], CHESS.board + 0.03, q[2]], label: `the ${c === 'w' ? 'white' : 'black'} ${({ k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' })[p[1].toLowerCase()]} on ${FILES[sq % 8]}${(sq >> 3) + 1}` } };
    });
    return out;
  }
  return {
    things: {
      pawn: { label: 'a chess pawn', mesh: pawnMesh, hold: 'pinch', at: [0, 0.045, 0], size: 2.2, tip: [0, 0, 0], tipName: 'its foot',
        hint: 'Taken by its head between the tips of the thumb and the first finger, the other fingers curled.',
        setup: { grip: 0, thumb: { mode: 'pinch', size: 2.2 }, curls: { Finger2: 0.9, Finger3: 1, Finger4: 1 } } }
    },
    pieces: {
      chess: { label: "the castle's chess table (alehouse)", mesh: chessTable(), pattern: PATTERN.wood, forward: STOOL + SEAT.front - 0.17, edge: CHESS.d / 2, seat: 'stool', sets: chessSets(), board: { ...CHESS, SQUARE: CH.SQUARE, BORDER: CH.BORDER, squareAt: CH.squareAt },   // (the stool where white's is)
        // (each square's point 3 cm over the board, where the fingers close on a pawn; the rows for taken pieces, beside the board on the right)
        targets: {
          ...Object.fromEntries([...Array(64).keys()].map((n) => { const q = CH.squareAt(n), nm = `${FILES[n % 8]}${(n >> 3) + 1}`; return [nm, { label: `square ${nm}`, at: [q[0], CHESS.board + 0.03, q[2]] }]; })),
          takenW: { label: "the row for pieces white takes (beside the board, white's end)", at: [4 * CH.SQUARE + CH.BORDER + 0.04, CHESS.top + 0.03, 0.04] },
          takenB: { label: "the row for pieces black takes (beside the board, black's end)", at: [4 * CH.SQUARE + CH.BORDER + 0.04, CHESS.top + 0.03, -0.04] }
        } }
    },
    // (the castle's three-legged stool; Dave, 19 Dec)
    seats: { stool: joined([[CH.stoolMesh(SEAT.h), [0, 0, SEAT.front - 0.17]]]) }
  };
}
