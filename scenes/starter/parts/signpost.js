// A part of a world (js/world-parts.js, notes/world-guide.md): a wooden sign on two posts, its words painted on. Settings, from scene.json:
// at [x, z], face [x, z] (where it is read from), title, lines [...] (under it, smaller).
import { Mesh, primitive, place, hex, PATTERN } from '../../../js/activities/props.js';

const W = 1.5, H = 0.8, LOW = 0.95, WOOD = hex('#6b4f38'), DARK = hex('#4a3626');

/** The words, as a picture: dark paint on pale boards. */
function painted(title, lines) {
  const c = document.createElement('canvas'), w = c.width = 1024, h = c.height = Math.round((1024 * H) / W), g = c.getContext('2d'), font = (px, bold) => `${bold ? 'bold ' : ''}${px}px Georgia, "Times New Roman", serif`;
  for (let k = 0; k < 4; k++) { g.fillStyle = ['#d9c39a', '#d2bb90', '#dcc7a0', '#d0b88c'][k]; g.fillRect(0, (k * h) / 4, w, h / 4); g.fillStyle = 'rgba(60,40,20,0.35)'; g.fillRect(0, (k * h) / 4, w, 3); }
  g.strokeStyle = '#5a4030'; g.lineWidth = 10; g.strokeRect(22, 22, w - 44, h - 44);
  const fit = (text, px, bold) => { do g.font = font(px, bold); while (g.measureText(text).width > w - 130 && (px -= 4) > 20); };      // (a long line in smaller letters)
  g.fillStyle = '#2e2018'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fit(title, 104, true); g.fillText(title, w / 2, h * 0.3);
  lines.forEach((l, k) => { fit(l, 58, false); g.fillText(l, w / 2, h * (0.57 + (0.32 * (k + 0.5 - 0.5 * Math.min(1, lines.length - 1))) / Math.max(1, lines.length))); });
  return c;
}

export default function signpost({ at = [0, 0], face = [at[0], at[1] + 1], title = '', lines = [] }, page) {
  const nav = page.model()?.nav, y = nav?.support(at[0], at[1], 1.5) ?? 0, yaw = Math.atan2(face[0] - at[0], face[1] - at[1]), matrix = place([at[0], y, at[1]], yaw);
  const end = (s) => [at[0] + s * (W / 2) * Math.cos(yaw), at[1] - s * (W / 2) * Math.sin(yaw)];
  nav?.walls?.push({ a: end(-1), b: end(1), r: 0.06, y0: y, y1: y + LOW + H });     // (nobody walks through it)
  return {
    props() {
      const wood = new Mesh(), words = new Mesh(), z = 0.045;
      for (const s of [-1, 1]) wood.box([s * W * 0.4 - 0.045, 0, -0.045], [s * W * 0.4 + 0.045, LOW + H + 0.1, 0.0], DARK);
      wood.box([-W / 2, LOW, 0], [W / 2, LOW + H, z - 0.004], WOOD);
      words.quad([-W / 2, LOW, z], [W / 2, LOW, z], [W / 2, LOW + H, z], [-W / 2, LOW + H, z], [1, 1, 1], [[0, 1], [1, 1], [1, 0], [0, 0]]);
      return [primitive('signpost', wood, { matrix, pattern: PATTERN.wood }), primitive('signpost:words', words, { matrix, pattern: PATTERN.plain, image: painted(title, lines) })];
    }
  };
}
