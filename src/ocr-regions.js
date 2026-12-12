import glyphs from './arabic-glyphs.json';

function raster(canvas) {
  const width = canvas.width;
  const height = canvas.height;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  const dark = new Uint8Array(width * height);
  let left = width;
  let right = 0;
  let top = height;
  let bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const i = index * 4;
      if (data[i] + data[i+1] + data[i+2] < 465) {
        dark[index] = 1;
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
      }
    }
  }
  return { width, height, dark, left, top, right, bottom };
}

export function trimInk(canvas) {
  const bounds = raster(canvas);
  const { left, top, right, bottom } = bounds;
  const w = right - left;
  const h = bottom - top;
  if (w < 2 || h < 2) return canvas;
  const scale = Math.min(3, Math.max(1, 62 / h));
  const trimmed = document.createElement('canvas');
  const pad = 13;
  trimmed.width = Math.ceil(w * scale) + 2 * pad;
  trimmed.height = Math.ceil(h * scale) + 2 * pad;
  const ctx = trimmed.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, trimmed.width, trimmed.height);
  ctx.drawImage(canvas, left, top, w, h, pad, pad, w * scale, h * scale);
  return trimmed;
}

function segments({left,right,top,bottom,dark,width}) {
  const boxes = [];
  let current;
  for (let x = left; x < right; x++) {
    let topAtX = bottom;
    let bottomAtX = top;
    for (let y = top; y < bottom; y++) {
      if (!dark[y * width + x]) continue;
      topAtX = Math.min(topAtX, y);
      bottomAtX = Math.max(bottomAtX, y + 1);
    }
    if (bottomAtX <= topAtX) {
      current = undefined;
      continue;
    }
    if (!current) {
      current = {left:x, right:x+1, top:topAtX, bottom:bottomAtX};
      boxes.push(current);
    }
    current.right = x + 1;
    current.top = Math.min(current.top, topAtX);
    current.bottom = Math.max(current.bottom, bottomAtX);
  }
  return boxes;
}

function mask(raster, box) {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  const rows = new Uint16Array(20);
  for (let y = 0; y < 20; y++) {
    const sy = box.top + Math.floor((y + .5) * height / 20);
    for (let x = 0; x < 16; x++) {
      const sx = box.left + Math.floor((x + .5) * width / 16);
      rows[y] |= raster.dark[sy * raster.width + sx] << x;
    }
  }
  return rows;
}

const bitCount = new Uint8Array(65536);
for (let i = 1; i < bitCount.length; i++) bitCount[i] = bitCount[i >> 1] + (i & 1);
const samples = glyphs.map(([value, western, ratio, height, pixels]) => ({
  value, western, ratio, height, pixels, ink: pixels.reduce((sum, row) => sum + bitCount[row], 0),
}));

function classify(source, box, lineHeight, wholeDate = false) {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  const ratio = width / height;
  const pixels = mask(source, box);
  const ink = pixels.reduce((sum, row) => sum + bitCount[row], 0);
  const ranked = new Map();
  for (const sample of samples) {
    if (wholeDate && sample.value === '.') continue;
    const aspectError = Math.abs(Math.log(ratio / sample.ratio));
    if (aspectError > .72) continue;
    const relative = height / lineHeight;
    if (!sample.western && sample.value === '0' && relative > .53 && lineHeight > height * 1.1) continue;
    if (!sample.western && sample.value !== '0' && sample.value !== '.' && relative < .53) continue;
    let matched = 0;
    for (let offset = -1; offset <= 1; offset++) {
      let intersection = 0;
      for (let i = 0; i < pixels.length; i++) intersection += bitCount[pixels[i] & (sample.pixels[i+offset] ?? 0)];
      matched = Math.max(intersection, matched);
    }
    const score = 2 * matched / (ink + sample.ink) - .15 * aspectError;
    if (score > (ranked.get(sample.value)?.score ?? 0)) ranked.set(sample.value,{ value: sample.value, western: sample.western, score });
  }
  const [first, next] = [...ranked.values()].sort((a,b) => b.score-a.score);
  if (!first || first.score < .81 || next && first.score - next.score < .045) return null;
  return first;
}

export function arabicNumeric(canvas, date = false) {
  const source = raster(canvas);
  const boxes = segments(source);
  if (boxes.length < 1 || boxes.length > 14) return '';
  const lineHeight = Math.max(...boxes.map(({top,bottom}) => bottom-top));
  if (boxes.length === 1 && (date || lineHeight < 12)) return '';
  const firstPass = boxes.map((box) => classify(source, box, lineHeight));
  const chars = date && firstPass.some((char) => char?.value === '/')
    ? boxes.map((box, i) => firstPass[i] ?? classify(source, box, lineHeight, true))
    : firstPass;
  if (boxes.length === 1 && !/^[1-9]$/.test(chars[0]?.value ?? '')) return '';
  return chars.every(Boolean) && chars.some(({western}) => !western) ? chars.map(({value}) => value).join('') : '';
}
