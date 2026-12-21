// Ponte tra il motore C# (WebAssembly) e il browser: immagini, disegno nei canvas, suono e memoria locale.

const canvases = new Map();

function context(id, w, h) {
  let c = canvases.get(id);
  const el = document.getElementById(id);
  if (!el) return null;
  if (!c || c.el !== el || c.w !== w || c.h !== h) {
    el.width = w;
    el.height = h;
    const ctx = el.getContext("2d");
    c = { el, ctx, w, h, img: ctx.createImageData(w, h) };
    canvases.set(id, c);
  }
  return c;
}

// ---------- Immagini ----------

export async function loadImage(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    const off = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = off.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    const data = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    return { w: bmp.width, h: bmp.height, data };
  } catch {
    return null;
  }
}

/** Copia i pixel RGBA dell'immagine nella memoria del motore come interi ARGB (byte B, G, R, A). */
export function copyPixels(img, dest) {
  const src = img.data;
  const out = new Uint8Array(src.length);
  for (let i = 0; i < src.length; i += 4) {
    out[i] = src[i + 2];
    out[i + 1] = src[i + 1];
    out[i + 2] = src[i];
    out[i + 3] = src[i + 3];
  }
  dest.set(out);
}

export async function fetchText(url) {
  const res = await fetch(url);
  return res.ok ? await res.text() : "";
}

// ---------- Disegno ----------

/** Pixel ARGB del motore (byte B, G, R, A) nel canvas indicato. */
export function present(id, pixels, w, h, opaque) {
  const c = context(id, w, h);
  if (!c) return;
  const src = pixels.slice();
  const dst = c.img.data;
  for (let i = 0; i < src.length; i += 4) {
    dst[i] = src[i + 2];
    dst[i + 1] = src[i + 1];
    dst[i + 2] = src[i];
    dst[i + 3] = opaque ? 255 : src[i + 3];
  }
  c.ctx.putImageData(c.img, 0, 0);
}

/** Numeri dei danni sopra la visuale: "x|y|testo|#rrggbb" separati da "\n", grandezza in pixel del canvas. */
export function drawLabels(id, text, size) {
  const c = canvases.get(id);
  if (!c || !text) return;
  const ctx = c.ctx;
  ctx.font = `bold ${size}px Consolas, monospace`;
  ctx.textAlign = "center";
  const sh = Math.max(1, size / 8);
  for (const line of text.split("\n")) {
    const [x, y, t, col] = line.split("|");
    ctx.fillStyle = "#000";
    ctx.fillText(t, +x + sh, +y + sh);
    ctx.fillStyle = col;
    ctx.fillText(t, +x, +y);
  }
}

/** Automappa: un colore ARGB per casella. */
export function drawMap(id, colors, cols, rows, cell) {
  const el = document.getElementById(id);
  if (!el) return;
  el.width = cols * cell;
  el.height = rows * cell;
  const ctx = el.getContext("2d");
  const src = colors.slice();
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      ctx.fillStyle = `rgb(${src[i + 2]},${src[i + 1]},${src[i]})`;
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
}

export function mapMarker(id, x, y, cell, color, dir) {
  const el = document.getElementById(id);
  if (!el) return;
  const ctx = el.getContext("2d");
  const cx = x * cell + cell / 2, cy = y * cell + cell / 2, r = cell * 0.42;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (dir < 0) ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
  else {
    // Triangolo che punta nella direzione dello sguardo (0 nord, 1 est, 2 sud, 3 ovest)
    const a = (dir - 1) * Math.PI / 2;
    ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.lineTo(cx + Math.cos(a + 2.4) * r, cy + Math.sin(a + 2.4) * r);
    ctx.lineTo(cx + Math.cos(a - 2.4) * r, cy + Math.sin(a - 2.4) * r);
  }
  ctx.fill();
}

export function focus(id) {
  document.getElementById(id)?.focus({ preventScroll: true });
}

export function viewportWidth() {
  return window.innerWidth;
}

// ---------- Suono ----------

let audio = null;
const sounds = new Map();

function audioContext() {
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === "suspended") audio.resume();
  return audio;
}

export function initSound(name, samples, rate) {
  const bytes = samples.slice();
  sounds.set(name, { pcm: new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2), rate });
}

export function playSound(name) {
  const s = sounds.get(name);
  if (!s) return;
  try {
    const ctx = audioContext();
    if (!s.buffer) {
      s.buffer = ctx.createBuffer(1, s.pcm.length, s.rate);
      const ch = s.buffer.getChannelData(0);
      for (let i = 0; i < s.pcm.length; i++) ch[i] = s.pcm[i] / 32768;
    }
    const src = ctx.createBufferSource();
    src.buffer = s.buffer;
    src.connect(ctx.destination);
    src.start();
  } catch { /* audio non disponibile: si gioca in silenzio */ }
}

export function unlockAudio() {
  try { audioContext(); } catch { /* niente audio */ }
}

// ---------- Memoria locale ----------

export function storageGet(key) {
  try { return localStorage.getItem(key) ?? ""; } catch { return ""; }
}

export function storageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* memoria piena o bloccata */ }
}

export function storageRemove(key) {
  try { localStorage.removeItem(key); } catch { /* niente */ }
}

// ---------- Impaginazione da telefono ----------

// Stessa condizione delle regole "compatte" di app.css: telefono in verticale o in orizzontale
const compactQuery = matchMedia("(orientation: portrait) and (max-width: 900px), (max-height: 520px)");

export function compact() {
  return compactQuery.matches;
}
