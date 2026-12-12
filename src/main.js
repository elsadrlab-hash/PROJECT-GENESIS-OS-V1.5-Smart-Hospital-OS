import './style.css';
import { demoImage, kinds, makeReport, makeWorkspace, parseRows, patients, savePage, tests } from './lab.js';
import { imageFingerprint, readPage } from './ocr.js';
import { preparePhoto, rotatePhoto } from './photo.js';
import { setupPaper } from './paper-ui.js';
import { setupSync } from './sync.js';

const el = (id) => document.getElementById(id);
const storeKey = 'hospital-genesis-synthetic-workspace-v1';
const $kind = el('kind');
const patientOptions = [['', 'اختاري المريض'], ...patients.map(({ id, name }) => [id, `${name} · ${id}`])];
const patientName = (id) => patients.find((patient) => patient.id === id)?.name ?? id;
let workspace = readLocal();
let source;
let prepared;
let rotation = 0;
let textRegion;
let regionStart;
let selectingRegion = false;
let draftRows = [];
let working = false;
let report;
let conflictingHeading = false;
const paper = setupPaper({ el, status, table, kind: () => $kind.value, setBusy: lock, save: commitReview });

function node(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function status(id, message, isError = false) {
  const field = el(id);
  field.textContent = message;
  field.toggleAttribute('data-error', isError);
}

function readLocal() {
  try {
    const saved = JSON.parse(localStorage.getItem(storeKey));
    if (saved?.version === 1 && Array.isArray(saved.pages)) return saved;
  } catch {
    el('storage-status').textContent = 'تعذّر فتح الحفظ المحلي';
  }
  return makeWorkspace();
}

function setWorkspace(value) {
  localStorage.setItem(storeKey, JSON.stringify(value));
  workspace = value;
  renderLedger();
  renderReport();
}

function table(target, headings, rows, empty) {
  const container = el(target);
  if (!rows.length) {
    container.replaceChildren(node('p', empty));
    return;
  }
  const grid = node('table');
  const header = grid.createTHead().insertRow();
  for (const heading of headings) {
    const cell = node('th', heading);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = grid.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    for (const value of row) {
      const cell = line.insertCell();
      if (value instanceof Node) {
        cell.append(value);
      } else {
        cell.textContent = value;
      }
    }
  }
  container.replaceChildren(grid);
}

function lock(active) {
  working = active;
  for (const id of ['kind', 'reference', 'language', 'image', 'camera', 'rotate-left', 'rotate-right', 'select-text-region', 'reset-text-region', 'demo', 'parse', 'save', 'capture-mode']) el(id).disabled = active;
  el('read').disabled = active || !source || selectingRegion;
}

function updateCaptureMode() {
  const template = el('capture-mode').value === 'paper';
  el('text-language').hidden = template;
  el('select-text-region').hidden = template;
  el('reset-text-region').hidden = true;
  if (prepared) resetTextRegion();
  el('read').textContent = template ? 'ضبط قالب الصورة' : 'قراءة الصورة بـ OCR';
  el('review').hidden = true;
  clearRows();
  paper.reset();
}

function updateFormat() {
  el('format-help').textContent = $kind.value === 'lab'
    ? 'مثال للسطر: P001 2026-11-02 CBC. تقدري تختاري الحقول يدويًا بعد التحويل.'
    : 'مثال للسطر: P001 2026-11-01 2026-11-05. البداية ثم النهاية.';
}

function clearRows() {
  draftRows = [];
  conflictingHeading = false;
  el('row-editor').replaceChildren();
  el('approval-controls').hidden = true;
  el('revision').checked = false;
  status('review-status', '');
}

el('capture-mode').addEventListener('change', updateCaptureMode);

function drawPhotoPreview() {
  const preview = el('preview');
  preview.width = prepared.width;
  preview.height = prepared.height;
  const ctx = preview.getContext('2d');
  ctx.drawImage(prepared, 0, 0);
  if (textRegion) {
    const {x,y,width,height} = textRegion;
    ctx.fillStyle = 'rgba(14,36,45,.4)';
    ctx.beginPath();
    ctx.rect(0, 0, preview.width, preview.height);
    ctx.rect(x, y, width, height);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#22a48a';
    ctx.lineWidth = Math.max(3, preview.width / 220);
    ctx.strokeRect(x, y, width, height);
  }
  preview.hidden = false;
  el('preview-empty').hidden = true;
  el('photo-rotation').hidden = false;
}

function resetTextRegion() {
  selectingRegion = false;
  regionStart = undefined;
  textRegion = undefined;
  el('reset-text-region').hidden = true;
  el('preview').classList.remove('select-region');
  drawPhotoPreview();
  lock(working);
}

function updatePhotoPreview() {
  resetTextRegion();
  paper.reset();
  el('ocr-text').value = '';
  el('review').hidden = true;
  clearRows();
}

el('select-text-region').addEventListener('click', () => {
  if (!prepared || working) return;
  resetTextRegion();
  selectingRegion = true;
  el('preview').classList.add('select-region');
  lock(false);
  status('capture-status', 'المسي ركنين متقابلين حوالين الكلام المطلوب من الورقة.');
});

el('reset-text-region').addEventListener('click', () => {
  resetTextRegion();
  clearRows();
  el('review').hidden = true;
  status('capture-status', 'الصورة كاملة جاهزة للقراءة.');
});

el('preview').addEventListener('click', (event) => {
  if (!selectingRegion || working) return;
  const preview = el('preview');
  const bounds = preview.getBoundingClientRect();
  const point = [(event.clientX - bounds.left) * prepared.width / bounds.width,
    (event.clientY - bounds.top) * prepared.height / bounds.height];
  if (!regionStart) {
    regionStart = point;
    status('capture-status', 'المسي الركن المقابل لتحديد مساحة القراءة.');
    return;
  }
  const width = Math.round(Math.abs(point[0] - regionStart[0]));
  const height = Math.round(Math.abs(point[1] - regionStart[1]));
  if (width < 8 || height < 8) {
    regionStart = undefined;
    status('capture-status', 'اختاري مساحة أكبر حوالين الكلام.', true);
    return;
  }
  textRegion = { x: Math.round(Math.min(point[0], regionStart[0])), y: Math.round(Math.min(point[1], regionStart[1])), width, height };
  selectingRegion = false;
  el('preview').classList.remove('select-region');
  el('reset-text-region').hidden = false;
  el('review').hidden = true;
  clearRows();
  drawPhotoPreview();
  lock(false);
  status('capture-status', 'تم تحديد الكلام المطلوب. اضغطي «قراءة الصورة».');
});

function textImage() {
  if (!textRegion) return prepared;
  const {x,y,width,height} = textRegion;
  const cropped = document.createElement('canvas');
  cropped.width = width;
  cropped.height = height;
  cropped.getContext('2d').drawImage(prepared, x, y, width, height, 0, 0, width, height);
  return cropped;
}

async function setSource(file) {
  const image = await preparePhoto(file);
  source = file;
  prepared = image;
  rotation = 0;
  updatePhotoPreview();
  status('capture-status', 'الصورة جاهزة للقراءة. لو محتاجة، دوّريها من المعاينة.');
}

for (const id of ['image', 'camera']) {
  el(id).addEventListener('change', async () => {
    const file = el(id).files[0];
    if (!file || working) return;
    lock(true);
    status('capture-status', 'جارٍ فتح الصورة على جهازك…');
    try {
      await setSource(file);
      el(id === 'camera' ? 'image' : 'camera').value = '';
    } catch (error) {
      el(id).value = '';
      const active = source ? ' الصورة السابقة لسه مفتوحة.' : '';
      status('capture-status', error.message + active, true);
    } finally {
      lock(false);
    }
  });
}

for (const [id, direction] of [['rotate-left', -1], ['rotate-right', 1]]) {
  el(id).addEventListener('click', () => {
    if (working || !prepared) return;
    prepared = rotatePhoto(prepared, direction);
    rotation = (rotation + direction * 90 + 360) % 360;
    updatePhotoPreview();
    status('capture-status', 'اتعدّل اتجاه الصورة. افتحي القالب واضبطي حدود الجدول.');
  });
}

$kind.addEventListener('change', () => {
  updateFormat();
  clearRows();
  paper.reset();
});

el('demo').addEventListener('click', async () => {
  if (working) return;
  lock(true);
  const kind = $kind.value;
  const template = el('capture-mode').value === 'paper';
  try {
    const response = await fetch(demoImage(template ? `template-${kind}` : kind));
    if (!response.ok) throw new Error('تعذّر فتح الصورة الاصطناعية.');
    await setSource(await response.blob());
    el('image').value = '';
    el('camera').value = '';
    el('reference').value = `DEMO-${template ? 'PAPER-' : ''}${kind.toUpperCase()}-01`;
    if (template) {
      await paper.open(prepared, rotation, kind === 'lab' ? { date: '2026-11-05', columns: 'Urea, Creatinine, pH, الاسم' } : { month: '2026-11' });
    } else {
      el('language').value = 'eng';
    }
  } catch (error) {
    status('capture-status', error.message, true);
  } finally {
    lock(false);
  }
});

el('read').addEventListener('click', async () => {
  if (!source || working) return;
  if (el('capture-mode').value === 'paper') {
    await paper.open(prepared, rotation);
    return;
  }
  lock(true);
  clearRows();
  el('review').hidden = true;
  const progress = el('progress');
  progress.hidden = false;
  progress.removeAttribute('value');
  status('capture-status', 'جارٍ تجهيز محرك القراءة داخل المتصفح…');
  try {
    const result = await readPage(textImage(), el('language').value, (event) => {
      if (event.status === 'recognizing text') {
        progress.value = event.progress;
        status('capture-status', 'جارٍ قراءة الصفحة…');
      }
    });
    el('ocr-text').value = result.text;
    renderReview();
    status('capture-status', result.text.trim()
      ? `اكتملت القراءة. تقدير المحرك ${Math.round(result.confidence)}٪. راجعي النص والحقول.`
      : 'لم يظهر نص قابل للقراءة. تقدري تكتبي النص من الصورة للمراجعة.');
  } catch {
    status('capture-status', 'تعذّرت القراءة. جرّبي صورة أوضح أو اكتبي النص من الصورة.', true);
    el('ocr-text').value = '';
  } finally {
    el('review').hidden = false;
    progress.hidden = true;
    lock(false);
  }
});

function selectField(row, key, description, options) {
  const field = node('select');
  field.setAttribute('aria-label', `${description}، السطر ${row.line}`);
  for (const [value, label] of options) field.add(new Option(label, value));
  field.value = row[key];
  field.addEventListener('change', () => {
    row[key] = field.value;
    if (key !== 'status') resetApproval(field, row);
  });
  return field;
}

function resetApproval(field, row) {
  row.status = 'pending';
  field.closest('tr').querySelector('[data-review-status]').value = 'pending';
}

function dateField(row, key, label) {
  const field = node('input');
  field.type = 'date';
  field.dir = 'ltr';
  field.setAttribute('aria-label', `${label}، السطر ${row.line}`);
  field.value = row[key];
  field.addEventListener('change', () => {
    row[key] = field.value;
    resetApproval(field, row);
  });
  return field;
}

function renderReview() {
  clearRows();
  const text = el('ocr-text').value;
  if (text.length > 50000 || text.split(/\r?\n/).length > 300) {
    status('review-status', 'قسّمي النص إلى صفحات أصغر قبل التحويل.', true);
    return;
  }
  const lab = $kind.value === 'lab';
  const firstLine = text.trim().split(/\r?\n/)[0];
  const saysInitiative = /المبادر[ةه]/.test(firstLine);
  const saysCommittee = /اللجن[ةه]/.test(firstLine);
  if (saysInitiative !== saysCommittee) {
    const readKind = saysInitiative ? 'initiative' : 'committee';
    conflictingHeading = readKind !== $kind.value;
    if (conflictingHeading) status('review-status', 'عنوان الصفحة المقروء مختلف عن نوع المستند المختار. راجعي الصورة والنص.', true);
  }
  draftRows = parseRows(text, $kind.value);
  table('row-editor', ['نص السطر', 'المريض', lab ? 'تاريخ الإجراء' : 'بداية الفترة',
    lab ? 'التحليل' : 'نهاية الفترة', 'حالة المراجعة'], draftRows.map((row) => {
    const line = node('div', row.source);
    line.dir = 'auto';
    line.className = 'source-line';
    const approval = selectField(row, 'status', 'حالة المراجعة', [['pending', 'قيد المراجعة'], ['accepted', 'اعتماد'], ['excluded', 'استبعاد']]);
    approval.dataset.reviewStatus = '';
    return [
      line,
      selectField(row, 'patientId', 'المريض', patientOptions),
      dateField(row, 'start', 'التاريخ'),
      lab ? selectField(row, 'test', 'التحليل', [['', 'اختاري التحليل'], ...tests.map((test) => [test, test])])
        : dateField(row, 'end', 'نهاية الفترة'),
      approval,
    ];
  }), 'اكتبي سطرًا واحدًا على الأقل.');
  el('approval-controls').hidden = !draftRows.length;
}

el('parse').addEventListener('click', renderReview);
el('ocr-text').addEventListener('input', clearRows);
async function commitReview(review, revision) {
  const reference = el('reference').value.trim().toUpperCase();
  const draft = { ...review, kind: $kind.value, reference, fingerprint: await imageFingerprint(source) };
  setWorkspace(savePage(workspace, draft, revision));
  return reference;
}

el('save').addEventListener('click', async () => {
  if (!source || working) return;
  if (conflictingHeading) {
    status('review-status', 'راجعي التعارض بين عنوان الصفحة ونوعها قبل الحفظ.', true);
    return;
  }
  lock(true);
  try {
    const reference = await commitReview({ rows: structuredClone(draftRows) }, el('revision').checked);
    el('revision').checked = false;
    status('review-status', `اتحفظت الصفحة ${reference}. الإحصائيات اتحدّثت.`);
  } catch (error) {
    status('review-status', error.message, true);
  } finally {
    lock(false);
  }
});

function renderLedger() {
  table('ledger', ['رمز الصفحة', 'النوع', 'تاريخ الإجراء', 'السجلات المعتمدة', 'الإصدار'], workspace.pages.map((page) => [
    page.reference, kinds[page.kind], page.pageDate ?? '—', page.rows.filter((row) => row.status === 'accepted').length, page.revision,
  ]), 'الصفحات تظهر هنا بعد مراجعتها وحفظها.');
}

function renderReport() {
  const byMonth = el('period-mode').value === 'month';
  el('month-field').hidden = !byMonth;
  if (byMonth && !el('month').value) {
    el('month').setCustomValidity('اختاري شهر التقرير.');
    report = { summaries: [], totals: new Map(), held: [], outside: 0, pendingPanels: [] };
  } else {
    el('month').setCustomValidity('');
    report = makeReport(workspace, byMonth ? el('month').value : '');
  }
  el('download').disabled = !report.summaries.length;
  const totalByKind = (kind) => report.summaries.filter((period) => period.kind === kind)
    .reduce((total, period) => total + [...period.counts.values()].reduce((sum, count) => sum + count, 0), 0);
  const initiative = totalByKind('initiative');
  const committee = totalByKind('committee');
  el('stats').replaceChildren(...[['المبادرة', initiative], ['اللجنة', committee], ['الإجمالي المجمّع', initiative + committee], ['معلّق للمراجعة', report.held.length]].map(([label, value]) => {
    const stat = node('div');
    stat.className = 'stat';
    stat.append(node('strong', value.toLocaleString('ar-EG')), node('span', label));
    return stat;
  }));
  const visible = report.summaries.map((period) => [
    patientName(period.patientId), kinds[period.kind], period.reference, period.start, period.end,
    [...period.counts].map(([name, count]) => `${name}: ${count}`).join('، ') || '0',
  ]);
  table('report-table', ['المريض', 'الكشف', 'الصفحة', 'من', 'إلى', 'التحاليل'], visible,
    byMonth && !el('month').value ? 'اختاري شهر التقرير.' : 'احفظي كشف مبادرة أو لجنة لعرض الفترات.');
  table('totals-table', ['التحليل', 'المبادرة', 'اللجنة', 'الإجمالي'], [...report.totals].map(([test, total]) => [
    test,
    ...['initiative', 'committee'].map((kind) => report.summaries.filter((period) => period.kind === kind)
      .reduce((sum, period) => sum + (period.counts.get(test) ?? 0), 0)),
    total,
  ]), 'لا توجد تحاليل مسندة إلى كشف خلال هذه الفترة.');
  table('held', ['المريض', 'تاريخ الإجراء', 'التحليل', 'الصفحة', 'الكشوف المتداخلة'],
    report.held.map((event) => [patientName(event.patientId), event.start, event.test, event.reference, event.periods.join('، ')]),
    'لا توجد تحاليل معلقة بسبب تداخل الفترات.');
  if (report.pendingPanels.length) el('held').append(node('p', `مكوّنات ABG خارج الإجمالي لحين اعتماد قاعدة العدّ: ${report.pendingPanels.length.toLocaleString('ar-EG')}`));
  if (report.outside) el('held').append(node('p', `إجراءات خارج الفترات المسجلة: ${report.outside.toLocaleString('ar-EG')}`));
}

el('period-mode').addEventListener('change', renderReport);
el('month').addEventListener('change', renderReport);
el('print').addEventListener('click', () => window.print());
el('download').addEventListener('click', () => {
  const rows = [['المريض', 'رمز المريض', 'الكشف', 'الصفحة', 'بداية الفترة', 'نهاية الفترة', 'شهر التقرير', 'التحليل', 'العدد']];
  const month = el('period-mode').value === 'month' ? el('month').value : '';
  for (const period of report.summaries) {
    const counts = period.counts.size ? [...period.counts] : [['', 0]];
    for (const [test, count] of counts) {
      rows.push([patientName(period.patientId), period.patientId, kinds[period.kind], period.reference, period.start, period.end, month, test, count]);
    }
  }
  const content = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8' }));
  const link = node('a');
  link.href = url;
  link.download = 'lab-cohort-counts.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});

for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => {
    const capture = button.dataset.view === 'capture';
    el('capture').hidden = !capture;
    el('report').hidden = capture;
    el('title').textContent = capture ? 'تصوير الدفاتر والكشوف' : 'إحصائيات المبادرة واللجنة';
    el('subtitle').textContent = capture ? 'صوّري صفحة كاملة، ثم راجعي المريض والتاريخ والتحليل قبل الحفظ.'
      : 'العدّ حسب تاريخ إجراء التحليل. حدود الفترة شاملة في هذا النموذج، والإجراءات في الفترات المتداخلة تحتاج مراجعة.';
    for (const item of document.querySelectorAll('[data-view]')) item.removeAttribute('aria-current');
    button.setAttribute('aria-current', 'page');
    if (!capture) renderReport();
  });
}

updateFormat();
updateCaptureMode();
renderLedger();
renderReport();
setupSync({ el, status, getWorkspace: () => workspace, setWorkspace });
