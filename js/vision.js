// Visión por computador del juego. Funciones puras: reciben {data, width, height}
// (el formato de ImageData) y no dependen del navegador, así se prueban en Node.
//
// Geometría: coordenadas normalizadas (0..1) de los centros de las botellas extremas.
//   { tl, tr, bl, br: {x, y}, h: alto de una botella / alto de la imagen }

export const DEFAULT_GEOMETRY = {
  tl: { x: 0.151, y: 0.331 }, tr: { x: 0.736, y: 0.327 },
  bl: { x: 0.146, y: 0.637 }, br: { x: 0.741, y: 0.632 },
  h: 0.243,
};

const LIGHTNESS_WEIGHT = 0.5; // la luminosidad cambia con las sombras; el tono, mucho menos
const MAX_PAIR_DISTANCE = 0.085; // por encima, las dos muestras no son el mismo color
const MAX_SPREAD = 0.05; // dispersión de color admisible dentro de una botella
// Una botella debe distinguirse de lo que tiene a los lados. Abajo se exige menos: la caja
// clara y en sombra se parece a la botella rosa, y ahí no pasan brazos por detrás.
const MIN_CONTRAST_TOP = 0.027;
const MIN_CONTRAST_BOTTOM = 0.018;
const MIN_SWAP_MARGIN = 0.012; // por debajo, dos colores son indistinguibles

// ---------- Color (OKLab) ----------

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

export function rgbToLab(r, g, b) {
  const R = LINEAR[r], G = LINEAR[g], B = LINEAR[b];
  const l = Math.cbrt(0.4122 * R + 0.5363 * G + 0.0515 * B);
  const m = Math.cbrt(0.2119 * R + 0.6807 * G + 0.1074 * B);
  const s = Math.cbrt(0.0883 * R + 0.2817 * G + 0.63 * B);
  return [
    0.2105 * l + 0.7936 * m - 0.0041 * s,
    1.978 * l - 2.4286 * m + 0.4506 * s,
    0.0259 * l + 0.7828 * m - 0.8087 * s,
  ];
}

export function colorDistance(p, q) {
  return Math.hypot((p[0] - q[0]) * LIGHTNESS_WEIGHT, p[1] - q[1], p[2] - q[2]);
}

const median = (values) => {
  const s = [...values].sort((a, b) => a - b);
  return s[s.length >> 1];
};

// Color mediano y dispersión de un rectángulo centrado en (cx, cy), en píxeles.
function samplePatch(img, cx, cy, halfW, halfH) {
  const x0 = Math.max(0, Math.round(cx - halfW)), x1 = Math.min(img.width - 1, Math.round(cx + halfW));
  const y0 = Math.max(0, Math.round(cy - halfH)), y1 = Math.min(img.height - 1, Math.round(cy + halfH));
  if (x1 < x0 || y1 < y0) return null;
  const labs = [];
  const stepX = Math.max(1, Math.floor((x1 - x0) / 7)), stepY = Math.max(1, Math.floor((y1 - y0) / 9));
  for (let y = y0; y <= y1; y += stepY) {
    for (let x = x0; x <= x1; x += stepX) {
      const i = (y * img.width + x) * 4;
      labs.push(rgbToLab(img.data[i], img.data[i + 1], img.data[i + 2]));
    }
  }
  const lab = [0, 1, 2].map((k) => median(labs.map((p) => p[k])));
  const spread = labs.reduce((sum, p) => sum + colorDistance(p, lab), 0) / labs.length;
  return { lab, spread };
}

// ---------- Emparejamiento ----------

// Asignación de coste mínimo (algoritmo húngaro). Devuelve la columna de cada fila.
export function assign(cost) {
  const n = cost.length;
  const u = Array(n + 1).fill(0), v = Array(n + 1).fill(0);
  const p = Array(n + 1).fill(0), way = Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = Array(n + 1).fill(Infinity), used = Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity, j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const result = Array(n);
  for (let j = 1; j <= n; j++) result[p[j] - 1] = j - 1;
  return result;
}

// Empareja las dos filas. Como contienen los mismos colores, la diferencia entre sus
// promedios es la diferencia de iluminación, y se descuenta antes de comparar.
export function matchRows(top, bottom) {
  const n = top.length;
  const shift = [0, 1, 2].map((k) =>
    (top.reduce((s, c) => s + c[k], 0) - bottom.reduce((s, c) => s + c[k], 0)) / n);
  const cost = top.map((t) => bottom.map((b) =>
    colorDistance(t, [b[0] + shift[0], b[1] + shift[1], b[2] + shift[2]])));
  const mapping = assign(cost);
  const worst = Math.max(...mapping.map((j, i) => cost[i][j]));
  let margin = Infinity;
  for (let i = 0; i < n; i++) {
    for (let k = i + 1; k < n; k++) {
      margin = Math.min(margin,
        cost[i][mapping[k]] + cost[k][mapping[i]] - cost[i][mapping[i]] - cost[k][mapping[k]]);
    }
  }
  return { mapping, count: mapping.filter((j, i) => j === i).length, worst, margin };
}

// ---------- Lectura con geometría conocida ----------

export function slotCenters(geometry, n) {
  const row = (a, b) => Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0 : i / (n - 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  });
  return { top: row(geometry.tl, geometry.tr), bottom: row(geometry.bl, geometry.br) };
}

function readRow(img, centers, h, minContrast) {
  const n = centers.length;
  const step = (Math.abs(centers[n - 1].x - centers[0].x) * img.width) / (n - 1);
  const H = h * img.height;
  return centers.map((c) => {
    const cy = (c.y + 0.07 * h) * img.height; // la zona más ancha del cuerpo
    let best = null;
    // Los jugadores no colocan las botellas exactamente centradas: se busca alrededor.
    for (let k = -6; k <= 6; k++) {
      const cx = c.x * img.width + (k / 6) * 0.3 * step;
      const patch = samplePatch(img, cx, cy, 0.2 * step, 0.14 * H);
      if (!patch) continue;
      const differs = (x, y, halfW, halfH) => {
        const s = samplePatch(img, x, y, halfW, halfH);
        return s ? colorDistance(s.lab, patch.lab) : 0;
      };
      // Debe verse fondo a los lados del cuerpo y, más cerca, a los lados del cuello.
      // Así un brazo detrás de un puesto vacío no pasa por botella.
      const contrast = Math.min(...[-1, 1].flatMap((dir) => [
        differs(cx + dir * 0.5 * step, cy, 0.03 * step, 0.12 * H),
        differs(cx + dir * 0.4 * step, cy - 0.44 * H, 0.04 * step, 0.05 * H),
      ]));
      const score = patch.spread + 0.012 * (Math.abs(k) / 6) + (contrast < minContrast ? 0.05 : 0);
      if (!best || score < best.score) {
        best = { lab: patch.lab, spread: patch.spread, contrast, score, x: cx / img.width, y: cy / img.height };
      }
    }
    if (!best) return { lab: [0, 0, 0], present: false, x: c.x, y: c.y };
    best.present = best.spread < MAX_SPREAD && best.contrast >= minContrast;
    return best;
  });
}

// Lee las dos filas. ok=false significa que no se debe anunciar ningún número.
export function readBottles(img, geometry, n) {
  const centers = slotCenters(geometry, n);
  const top = readRow(img, centers.top, geometry.h, MIN_CONTRAST_TOP);
  const bottom = readRow(img, centers.bottom, geometry.h, MIN_CONTRAST_BOTTOM);
  const visible = [...top, ...bottom].filter((s) => s.present).length;
  const match = matchRows(top.map((s) => s.lab), bottom.map((s) => s.lab));
  let reason = null;
  if (visible < 2 * n) reason = 'missing';
  else if (match.worst > MAX_PAIR_DISTANCE) reason = 'mismatch';
  else if (match.margin < MIN_SWAP_MARGIN) reason = 'ambiguous';
  return { ok: !reason, reason, visible, top, bottom, ...match };
}

// ---------- Localización automática ----------

function toLabPlanes({ width: w, height: h, data }) {
  const n = w * h;
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const lab = rgbToLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    L[i] = lab[0]; A[i] = lab[1]; B[i] = lab[2];
  }
  return { w, h, L, A, B };
}

// Regiones conexas de color uniforme y saturado con proporciones de botella.
function findCandidates({ w, h, L, A, B }, tolerance) {
  const n = w * h;
  const colored = (i) => Math.hypot(A[i], B[i]) > 0.035;
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const found = [];
  for (let s = 0; s < n; s++) {
    if (seen[s] || !colored(s)) continue;
    let sp = 0, area = 0, minX = w, maxX = 0, minY = h, maxY = 0;
    stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const i = stack[--sp], x = i % w, y = (i / w) | 0;
      area++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      const visit = (j) => {
        if (seen[j] || !colored(j)) return;
        if (Math.hypot((L[i] - L[j]) * LIGHTNESS_WEIGHT, A[i] - A[j], B[i] - B[j]) > tolerance) return;
        seen[j] = 1; stack[sp++] = j;
      };
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1, ratio = bh / bw, fill = area / (bw * bh);
    if (bh > 0.08 * h && bh < 0.48 * h && ratio > 1.7 && ratio < 3.6 && fill > 0.55) {
      found.push({ x: (minX + maxX) / 2, y: (minY + maxY) / 2, w: bw, h: bh });
    }
  }
  return found;
}

// Hipótesis de fila: dos candidatos ocupan los puestos p y q; se cuentan los que encajan.
function findRows(cands, n, img) {
  const rows = [];
  for (const a of cands) {
    for (const b of cands) {
      if (b.x <= a.x || Math.abs(a.h - b.h) > 0.25 * Math.max(a.h, b.h)) continue;
      const height = (a.h + b.h) / 2, width = (a.w + b.w) / 2;
      const slope = (b.y - a.y) / (b.x - a.x);
      if (Math.abs(slope) > 0.25) continue;
      for (let gap = 1; gap < n; gap++) {
        const step = (b.x - a.x) / gap;
        if (step < width || step > 2.4 * width) continue;
        for (let p = 0; p + gap < n; p++) {
          const x0 = a.x - p * step;
          if (x0 < 0 || x0 + (n - 1) * step > img.width) continue;
          const slots = Array(n).fill(null);
          let error = 0;
          for (const c of cands) {
            const k = Math.round((c.x - x0) / step);
            if (k < 0 || k >= n || Math.abs(c.h - height) > 0.25 * height) continue;
            const ex = Math.abs(c.x - x0 - k * step) / step;
            const ey = Math.abs(c.y - a.y - slope * (c.x - a.x)) / height;
            if (ex > 0.28 || ey > 0.12) continue;
            if (!slots[k] || ex < slots[k].ex) slots[k] = { ...c, ex };
          }
          const hits = slots.filter(Boolean);
          if (hits.length < Math.ceil(n / 2)) continue;
          for (const c of hits) error += c.ex;
          rows.push({ slots, hits: hits.length, score: hits.length - error, x0, step, y0: a.y + slope * (x0 - a.x), slope, height });
        }
      }
    }
  }
  return rows.sort((r, s) => s.score - r.score).slice(0, 150);
}

// Ajusta por mínimos cuadrados los centros extremos de una fila.
function fitRow(row, n) {
  const pts = row.slots.map((c, k) => c && { k, x: c.x, y: c.y }).filter(Boolean);
  const mk = pts.reduce((s, p) => s + p.k, 0) / pts.length;
  const skk = pts.reduce((s, p) => s + (p.k - mk) ** 2, 0);
  const line = (axis) => {
    const m = pts.reduce((s, p) => s + p[axis], 0) / pts.length;
    const slope = pts.reduce((s, p) => s + (p.k - mk) * (p[axis] - m), 0) / skk;
    return [m - slope * mk, m + slope * (n - 1 - mk)];
  };
  const [x0, x1] = line('x'), [y0, y1] = line('y');
  return [{ x: x0, y: y0 }, { x: x1, y: y1 }];
}

// Busca las dos filas de n botellas. Devuelve la geometría o null.
export function detectGeometry(img, n) {
  let best = null;
  const planes = toLabPlanes(img);
  for (const tolerance of [0.012, 0.016, 0.02, 0.03, 0.045]) {
    const rows = findRows(findCandidates(planes, tolerance), n, img);
    for (const top of rows) {
      for (const bottom of rows) {
        const mid = (n - 1) / 2;
        const dy = (bottom.y0 + bottom.slope * mid * bottom.step) - (top.y0 + top.slope * mid * top.step);
        const H = (top.height + bottom.height) / 2;
        if (dy < 0.95 * H || dy > 2 * H) continue;
        if (Math.abs(top.height - bottom.height) > 0.3 * H) continue;
        if (Math.abs(top.step - bottom.step) > 0.15 * top.step) continue;
        const dx = Math.abs(top.x0 + mid * top.step - bottom.x0 - mid * bottom.step) / top.step;
        if (dx > 0.6) continue;
        if (top.hits + bottom.hits < 1.4 * n) continue;
        const score = top.score + bottom.score - dx;
        if (!best || score > best.score) best = { score, top, bottom, H };
      }
    }
  }
  if (!best) return null;
  const norm = (p) => ({ x: p.x / img.width, y: p.y / img.height });
  const [tl, tr] = fitRow(best.top, n).map(norm);
  const [bl, br] = fitRow(best.bottom, n).map(norm);
  return { tl, tr, bl, br, h: best.H / img.height };
}
