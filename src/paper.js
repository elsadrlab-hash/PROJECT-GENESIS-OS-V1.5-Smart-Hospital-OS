import { normalizeDate, panelComponents, proposedPatient, tests } from './lab.js';

export const ledgerColumns = ['TSH', 'FT3', 'FT4', 'D-dimer', 'CK-MB', 'Troponin', 'Ferritin', 'Glucose',
  'AST', 'ALT', ...panelComponents, 'Ca', 'K', 'Na', 'Urea', 'Creatinine', 'تجاهل', 'تجاهل', 'الاسم'];
export const cohortColumns = ['الخروج', 'الدخول', 'الاسم'];
const aliases = new Map([
  ['got', 'AST'], ['gpt', 'ALT'], ['creat', 'Creatinine'], ['b.g', 'Glucose'], ['ca++', 'Ca'],
  ...[...tests, ...panelComponents, 'الاسم', 'تجاهل'].map((name) => [name.toLowerCase(), name]),
]);

export function parseColumns(value) {
  const columns = value.split(/[,،]/).map((part) => aliases.get(part.trim().toLowerCase()));
  const active = columns.filter((column) => column !== 'تجاهل');
  if (columns.length > 30 || !columns.includes('الاسم') || active.length < 2 || columns.includes(undefined)
      || new Set(active).size !== active.length) {
    throw new Error('راجعي ترتيب الأعمدة من اليسار لليمين. استخدمي «الاسم» مرة واحدة، وعلامة «تجاهل» للأعمدة غير المقروءة.');
  }
  return columns;
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function rectify(source, corners) {
  if (corners.length !== 4) throw new Error('حددي أركان منطقة الصفوف الأربعة.');
  const cross = (a, b, c) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
  if (corners.some((point, i) => cross(point, corners[(i+1)%4], corners[(i+2)%4]) < 16)) {
    throw new Error('حددي الأركان بالترتيب: أعلى يسار، أعلى يمين، أسفل يمين، أسفل يسار.');
  }
  const [a, b, c, d] = corners;
  const width = Math.max(distance(a,b), distance(c,d));
  const height = Math.max(distance(a,d), distance(b,c));
  const scale = Math.min(1, 2100 / Math.max(width, height));
  const output = document.createElement('canvas');
  output.width = Math.max(2, Math.floor(width * scale));
  output.height = Math.max(2, Math.floor(height * scale));

  const dx = a.x - b.x + c.x - d.x;
  const dy = a.y - b.y + c.y - d.y;
  const divisor = (b.x - c.x) * (d.y - c.y) - (d.x - c.x) * (b.y - c.y);
  const g = (dx * (d.y - c.y) - dy * (d.x - c.x)) / divisor;
  const h = ((b.x - c.x) * dy - (b.y - c.y) * dx) / divisor;
  const m00 = b.x - a.x + g * b.x;
  const m01 = d.x - a.x + h * d.x;
  const m10 = b.y - a.y + g * b.y;
  const m11 = d.y - a.y + h * d.y;
  const context = output.getContext('2d');
  const image = context.createImageData(output.width, output.height);
  const pixels = source.getContext('2d').getImageData(0, 0, source.width, source.height).data;
  for (let y = 0; y < output.height; y++) {
    const v = (y + 0.5) / output.height;
    for (let x = 0; x < output.width; x++) {
      const u = (x + 0.5) / output.width;
      const w = 1 + g * u + h * v;
      const sx = Math.max(0, Math.min(source.width - 1, Math.floor((m00*u + m01*v + a.x) / w)));
      const sy = Math.max(0, Math.min(source.height - 1, Math.floor((m10*u + m11*v + a.y) / w)));
      const from = (sy * source.width + sx) * 4;
      const to = (y * output.width + x) * 4;
      image.data[to] = pixels[from];
      image.data[to + 1] = pixels[from + 1];
      image.data[to + 2] = pixels[from + 2];
      image.data[to + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return output;
}

export const defaultGuides = (count) => Array.from({ length: count + 1 }, (_, i) => i / count);
const validGuides = (guides, count) => guides.length === count + 1
  && guides.every((edge, index) => index === 0 || edge - guides[index - 1] >= 0.006);

export function gridCells(columns, rowCount, columnGuides, rowGuides) {
  if (!Number.isInteger(rowCount) || rowCount < 1 || rowCount > 40
      || !validGuides(columnGuides, columns.length) || !validGuides(rowGuides, rowCount)) {
    throw new Error('راجعي عدد الصفوف وحدود الخانات قبل القراءة.');
  }
  return Array.from({ length: rowCount }, (_, row) => columns.map((column, index) => ({
    row: row + 1, column, index,
    box: [columnGuides[index], rowGuides[row], columnGuides[index + 1], rowGuides[row + 1]],
  })).filter((cell) => cell.column !== 'تجاهل')).flat();
}

export function cropCell(image, [left, top, right, bottom]) {
  const x = image.width * left;
  const y = image.height * top;
  const width = image.width * (right - left);
  const height = image.height * (bottom - top);
  const insetX = Math.max(1, width * 0.06);
  const insetY = Math.max(1, height * 0.09);
  const canvas = document.createElement('canvas');
  const scale = Math.min(4, Math.max(1, 55 / height));
  canvas.width = Math.max(8, Math.ceil(width * scale) + 12);
  canvas.height = Math.max(8, Math.ceil(height * scale) + 12);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, x+insetX, y+insetY, Math.max(1,width-2*insetX), Math.max(1,height-2*insetY),
    6, 6, Math.max(1,(width-2*insetX)*scale), Math.max(1,(height-2*insetY)*scale));
  return canvas;
}

export function hasInk(canvas) {
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] + data[i+1] + data[i+2] < 460) dark += 1;
  }
  return dark > Math.max(4, canvas.width * canvas.height * 0.002);
}

function digits(value) {
  return value.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) % 16)).replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
}

export function paperDate(value, month) {
  const normalized = digits(value).replace(/\s*([/.-])\s*/g, '$1');
  const full = normalizeDate(normalized);
  if (full) return full;
  const partial = normalized.match(/^(\d{1,2})\s*[-/.]\s*(\d{1,2})$/);
  if (!partial || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return '';
  const [year, anchor] = month.split('-').map(Number);
  const [, day, monthNumber] = partial.map(Number);
  const candidates = [-1, 0, 1].map((shift) => [year + shift, Math.abs(shift * 12 + monthNumber - anchor)])
    .sort((a,b) => a[1] - b[1]);
  if (candidates[0][1] === candidates[1][1]) return '';
  return normalizeDate(`${candidates[0][0]}-${monthNumber}-${day}`);
}

export function paperValue(text) {
  const normalized = digits(text).replace('٫', '.').replace('−', '-');
  return /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(normalized) ? normalized.replace(',', '.') : '';
}

export function reviewRows(cells, rowCount, kind, month) {
  const byRow = Array.from({ length: rowCount }, (_, index) => ({
    number: index + 1, status: 'pending', cells: [], patientId: '', start: '', end: '',
  }));
  for (const cell of cells) {
    const row = byRow[cell.row - 1];
    const candidate = cell.candidate ?? cell.text;
    row.cells.push({ ...cell, value: paperValue(candidate) || (cell.ink ? '؟' : '') });
    if (cell.column === 'الاسم') row.patientId = proposedPatient(cell.text);
    if (kind !== 'lab' && cell.column === 'الدخول') row.start = paperDate(candidate, month);
    if (kind !== 'lab' && cell.column === 'الخروج') row.end = paperDate(candidate, month);
  }
  return byRow;
}

export function toRecords(review, kind, pageDate) {
  if (review.some((row) => row.status === 'pending')) throw new Error('راجعي كل صف وحددي اعتماده أو استبعاده.');
  if (kind === 'lab' && (!pageDate || normalizeDate(pageDate) !== pageDate)) {
    throw new Error('أدخلي تاريخ الإجراء المؤكد لهذه الصفحة.');
  }
  const approved = review.filter((row) => row.status === 'accepted');
  if (approved.some((row) => !row.patientId)) throw new Error('اختاري المريض لكل صف معتمد.');
  if (kind !== 'lab') {
    return approved.map((row) => ({
      line: row.number, patientId: row.patientId, start: row.start, end: row.end, status: 'accepted',
      source: row.cells.map((cell) => `${cell.column}: ${cell.text}`).join(' | '),
      cells: row.cells.map(({column, box}) => ({column, box})),
    }));
  }
  return approved.flatMap((row) => {
    const tests = row.cells.filter((cell) => cell.column !== 'الاسم');
    if (tests.some((cell) => cell.value && !paperValue(cell.value))) {
      throw new Error(`راجعي قيمة التحليل في الصف ${row.number}.`);
    }
    const selected = tests.filter((cell) => cell.value);
    if (!selected.length) throw new Error(`أدخلي نتيجة أو استبعدي الصف ${row.number}.`);
    return selected.map((cell) => ({
      line: row.number * 100 + cell.index, patientId: row.patientId, start: pageDate, test: cell.column, status: 'accepted',
      value: paperValue(cell.value), source: cell.text, cell: { row: row.number, column: cell.column, box: cell.box },
      panelPending: panelComponents.includes(cell.column),
    }));
  });
}
