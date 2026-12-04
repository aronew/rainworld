// A 5x7 bitmap face (classic LCD glyph set), drawn pixel-perfect at any integer scale, with optional shadow and tracking.
const HEXS = '0000000000' + '00005F0000' + '0007000700' + '147F147F14' + '242A7F2A12' + '2313086462' + '3649562050' + '0008070300' + '001C224100' + '0041221C00' + '2A1C7F1C2A' + '08083E0808' + '0080703000' + '0808080808' + '0000606000' + '2010080402'
  + '3E5149453E' + '00427F4000' + '7249494946' + '2141494D33' + '1814127F10' + '2745454539' + '3C4A494931' + '4121110907' + '3649494936' + '464949291E' + '0000140000' + '0040340000' + '0008142241' + '1414141414' + '0041221408' + '0201590906'
  + '3E415D594E' + '7C1211127C' + '7F49494936' + '3E41414122' + '7F4141413E' + '7F49494941' + '7F09090901' + '3E41415173' + '7F0808087F' + '00417F4100' + '2040413F01' + '7F08142241' + '7F40404040' + '7F021C027F' + '7F0408107F' + '3E4141413E'
  + '7F09090906' + '3E4151215E' + '7F09192946' + '2649494932' + '03017F0103' + '3F4040403F' + '1F2040201F' + '3F4038403F' + '6314081463' + '0304780403' + '6159494D43' + '007F414141' + '0204081020' + '004141417F' + '0402010204' + '4040404040'
  + '0003070800' + '2054547840' + '7F28444438' + '3844444428' + '384444287F' + '3854545418' + '00087E0902' + '18A4A49C78' + '7F08040478' + '00447D4000' + '2040403D00' + '7F10284400' + '00417F4000' + '7C04780478' + '7C08040478' + '3844444438'
  + 'FC18242418' + '18242418FC' + '7C08040408' + '4854545424' + '04043F4424' + '3C4040207C' + '1C2040201C' + '3C4030403C' + '4428102844' + '4C9090907C' + '4464544C44' + '0008364100' + '0000770000' + '0041360800' + '0201020402';
const G = []; for (let i = 0; i < 95; i++) { const cols = []; for (let c = 0; c < 5; c++) cols.push(parseInt(HEXS.substr(i * 10 + c * 2, 2), 16)); G.push(cols); }
const NARROW = { 'i': 1, 'l': 1, '!': 2, '.': 2, ',': 1, ':': 2, ';': 1, "'": 1, 'I': 1, ' ': 3, '1': 1, 'j': 0, 't': 0, 'f': 1, 'r': 0, '(': 1, ')': 1 };
function glyph(ch) { let i = ch.charCodeAt(0) - 32; if (i < 0 || i >= 95) i = 31; let cols = G[i]; if (ch === ' ') return [0, 0, 0]; let a = 0, b = 4; while (a < 4 && cols[a] === 0) a++; while (b > a && cols[b] === 0) b--; return cols.slice(a, b + 1); }
export function textWidth(str, scale = 1, track = 1) { let w = 0; for (const ch of str) w += (glyph(ch).length + track) * scale; return Math.max(0, w - track * scale); }
// Draw text with its top-left at (x, y). align: 0 left, 0.5 centre, 1 right.
export function drawText(g, str, x, y, { scale = 1, color = '#e9e2cf', shadow = 'rgba(0,0,0,0.75)', track = 1, align = 0 } = {}) {
  x = Math.round(x - textWidth(str, scale, track) * align); y = Math.round(y);
  for (const pass of shadow ? [1, 0] : [0]) { g.fillStyle = pass ? shadow : color; let cx = x + (pass ? scale : 0); const cy = y + (pass ? scale : 0);
    for (const ch of str) { const cols = glyph(ch); for (let c = 0; c < cols.length; c++) for (let r = 0; r < 8; r++) if (cols[c] & (1 << r)) g.fillRect(cx + c * scale, cy + r * scale, scale, scale); cx += (cols.length + track) * scale; } }
}
export function wrapText(str, maxW, scale = 1, track = 1) { const words = str.split(' '), lines = []; let cur = ''; for (const w of words) { const t = cur ? cur + ' ' + w : w; if (textWidth(t, scale, track) > maxW && cur) { lines.push(cur); cur = w; } else cur = t; } if (cur) lines.push(cur); return lines; }
