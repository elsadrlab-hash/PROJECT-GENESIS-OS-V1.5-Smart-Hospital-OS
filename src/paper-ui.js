import { patients } from './lab.js';
import { cohortColumns, cropCell, defaultGuides, gridCells, ledgerColumns, paperDate, parseColumns, rectify, reviewRows, toRecords } from './paper.js';
import { readPage, readPaperGrid } from './ocr.js';

const cornerLabels = ['أعلى يسار', 'أعلى يمين', 'أسفل يمين', 'أسفل يسار'];
const cornerOrder = 'أعلى يسار، أعلى يمين، أسفل يمين، أسفل يسار';
const midpointToDate = (value) => value.match(/\d{4}-\d{2}/)?.[0] ?? '';

export function setupPaper({ el, status, table, kind, setBusy, save }) {
  const display = el('paper-canvas');
  const context = display.getContext('2d');
  let raw;
  let image;
  let corners = [];
  let xGuides;
  let yGuides;
  let rows = [];
  let marking;
  let marks = [];
  let dateTop;
  let busy = false;
  const isLab = () => kind() === 'lab';
  const rowCount = () => Number(el('paper-row-count').value);
  const columnCount = () => isLab() ? el('paper-columns').value.split(/[,،]/).length : cohortColumns.length;
  const referenceDate = () => el('paper-date').value;
  const month = () => el('paper-month').value;
  const setNote = (message, error = false) => status('paper-status', message, error);

  function lock(value) {
    busy = value;
    setBusy(value);
    el('paper-config').inert = value;
    el('paper-review').inert = value;
  }

  function clearReview() {
    rows = [];
    el('paper-editor').replaceChildren();
    el('paper-review').hidden = true;
    el('paper-revision').checked = false;
    status('paper-review-status', '');
  }

  function reset() {
    raw = undefined;
    image = undefined;
    corners = [];
    marking = undefined;
    marks = [];
    dateTop = undefined;
    clearReview();
    el('paper-config').hidden = true;
  }

  function setGuideButtons() {
    el('paper-rows').disabled = !image || !(rowCount() > 1 && rowCount() <= 40);
    el('paper-cols').disabled = !image || !(columnCount() > 1 && columnCount() <= 30);
    el('paper-scan').disabled = !image || Boolean(marking);
  }

  function draw() {
    const base = image && marking !== 'date' ? image : raw;
    if (!base) return;
    display.width = base.width;
    display.height = base.height;
    context.drawImage(base, 0, 0);
    context.strokeStyle = '#178873';
    context.fillStyle = '#178873';
    context.lineWidth = Math.max(1, Math.max(display.width, display.height) / 500);
    if (base === image) {
      context.beginPath();
      for (const x of xGuides ?? []) {
        context.moveTo(x * display.width, 0);
        context.lineTo(x * display.width, display.height);
      }
      for (const y of yGuides ?? []) {
        context.moveTo(0, y * display.height);
        context.lineTo(display.width, y * display.height);
      }
      context.stroke();
    } else {
      for (const point of marking === 'date' ? [dateTop].filter(Boolean) : corners) {
        context.beginPath();
        context.arc(point.x, point.y, Math.max(4, display.width / 145), 0, Math.PI * 2);
        context.fill();
      }
    }
    setGuideButtons();
  }

  function resetGuides() {
    xGuides = columnCount() > 0 && columnCount() <= 30 ? defaultGuides(columnCount()) : [];
    yGuides = rowCount() > 0 && rowCount() <= 40 && Number.isInteger(rowCount()) ? defaultGuides(rowCount()) : [];
    marking = undefined;
    marks = [];
    clearReview();
    draw();
  }

  function startCorners() {
    corners = [];
    image = undefined;
    marking = undefined;
    resetGuides();
    setNote('');
    el('paper-instructions').textContent = `حددي أركان منطقة بيانات الجدول: ${cornerOrder}. خدي الصفوف فقط، من غير العناوين.`;
  }

  function finishCorners() {
    image = rectify(raw, corners);
    resetGuides();
    el('paper-instructions').textContent = 'الخطوط بتوضح حدود الخانات المقترحة. عدّلي حدود الصفوف أو الأعمدة لو محتاجة.';
  }

  async function open(file, example) {
    reset();
    lock(true);
    el('paper-config').hidden = false;
    try {
      const bitmap = await createImageBitmap(file);
      try {
        raw = document.createElement('canvas');
        const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
        raw.width = Math.max(1, Math.round(bitmap.width * scale));
        raw.height = Math.max(1, Math.round(bitmap.height * scale));
        raw.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0, raw.width, raw.height);
      } finally {
        bitmap.close();
      }
      el('paper-row-count').value = '3';
      el('paper-columns').value = ledgerColumns.join(', ');
      el('paper-date').value = '';
      el('paper-date-confirm').checked = false;
      el('paper-month').value = '';
      for (const id of ['paper-date-field','paper-date-confirm-label','paper-columns-field','paper-date-ocr']) el(id).hidden = !isLab();
      el('paper-month-field').hidden = isLab();
      startCorners();
      if (example) {
        el('paper-date').value = example.date ?? '';
        el('paper-month').value = example.month ?? '';
        if (example.columns) el('paper-columns').value = example.columns;
        useFullImage();
      }
    } catch (error) {
      reset();
      status('capture-status', error.message, true);
    } finally {
      lock(false);
    }
  }

  function useFullImage() {
    corners = [{x:0,y:0},{x:raw.width,y:0},{x:raw.width,y:raw.height},{x:0,y:raw.height}];
    try {
      finishCorners();
    } catch (error) {
      startCorners();
      setNote(error.message, true);
    }
  }

  el('paper-reset').addEventListener('click', () => { if (raw && !busy) startCorners(); });
  el('paper-full').addEventListener('click', () => { if (raw && !busy) useFullImage(); });
  el('paper-row-count').addEventListener('change', resetGuides);
  el('paper-columns').addEventListener('change', resetGuides);
  el('paper-month').addEventListener('change', clearReview);
  el('paper-date').addEventListener('input', () => { el('paper-date-confirm').checked = false; });

  function markGuides(axis) {
    marking = axis;
    marks = [0];
    clearReview();
    draw();
    const axisText = axis === 'rows' ? 'صفوف من فوق لتحت' : 'أعمدة من الشمال لليمين';
    const count = axis === 'rows' ? rowCount() : columnCount();
    setNote(`حددي الفواصل بين ${count} ${axisText}. حواف الجدول موجودة تلقائيًا.`);
  }

  el('paper-rows').addEventListener('click', () => markGuides('rows'));
  el('paper-cols').addEventListener('click', () => markGuides('columns'));
  el('paper-date-ocr').addEventListener('click', () => {
    if (!raw || busy) return;
    dateTop = undefined;
    marking = 'date';
    draw();
    setNote('اختاري أعلى يسار منطقة التاريخ، ثم أسفل يمينها في الصورة الأصلية.');
  });

  async function readDate(point) {
    if (!dateTop) {
      dateTop = point;
      draw();
      setNote('اختاري أسفل يمين منطقة التاريخ.');
      return;
    }
    const width = point.x - dateTop.x;
    const height = point.y - dateTop.y;
    if (width < 8 || height < 8) {
      dateTop = undefined;
      draw();
      setNote('اختاري ركنين لمنطقة التاريخ بالترتيب المطلوب.', true);
      return;
    }
    const crop = document.createElement('canvas');
    crop.width = Math.ceil(width);
    crop.height = Math.ceil(height);
    crop.getContext('2d').drawImage(raw, dateTop.x, dateTop.y, width, height, 0, 0, crop.width, crop.height);
    lock(true);
    try {
      const result = await readPage(crop, 'ara');
      const date = paperDate(result.text.trim(), midpointToDate(referenceDate()));
      if (date) el('paper-date').value = date;
      setNote(date ? 'راجعي التاريخ المقروء وأكديه.' : 'أدخلي تاريخ الإجراء من الورقة.');
      el('paper-date-confirm').checked = false;
    } catch {
      setNote('تعذرت قراءة التاريخ. أدخليه من الصورة.', true);
    } finally {
      marking = undefined;
      dateTop = undefined;
      draw();
      lock(false);
    }
  }

  display.addEventListener('click', (event) => {
    if (!raw || busy) return;
    const bounds = display.getBoundingClientRect();
    const fractionX = (event.clientX - bounds.left) / bounds.width;
    const fractionY = (event.clientY - bounds.top) / bounds.height;
    const point = { x: fractionX * display.width, y: fractionY * display.height };
    if (marking === 'date') {
      void readDate(point);
      return;
    }
    if (marking) {
      const edge = marking === 'rows' ? fractionY : fractionX;
      if (edge - marks.at(-1) < 0.006 || edge > 0.994) {
        setNote('اختاري الفاصل التالي داخل الجدول وبالترتيب.', true);
        return;
      }
      marks.push(edge);
      const target = marking === 'rows' ? rowCount() : columnCount();
      if (marking === 'rows') yGuides = [...marks, 1];
      else xGuides = [...marks, 1];
      if (marks.length === target) {
        marking = undefined;
        setNote('اتحفظت الفواصل للقراءة.');
      } else setNote(`باقي ${target - marks.length} فاصل.`);
      draw();
      return;
    }
    if (image) return;
    corners.push(point);
    if (corners.length < 4) {
      draw();
      setNote(`الركن التالي: ${cornerLabels[corners.length]}.`);
      return;
    }
    try {
      finishCorners();
      setNote('اتضبط اتجاه الصورة والقص.');
    } catch (error) {
      startCorners();
      setNote(error.message, true);
    }
  });

  function showCell(cell) {
    if (!image || !cell) return;
    const cropped = cropCell(image, cell.box);
    const preview = el('paper-cell-image');
    preview.width = cropped.width;
    preview.height = cropped.height;
    preview.getContext('2d').drawImage(cropped, 0, 0);
    el('paper-cell-label').textContent = `${cell.column} · صف ${cell.row}`;
  }

  function renderReview(columns) {
    const testColumns = columns.filter((column) => column !== 'الاسم' && column !== 'تجاهل');
    const headings = ['صف الورقة', 'المريض', ...(isLab() ? testColumns : ['الدخول', 'الخروج']), 'المراجعة'];
    const reviewed = rows.map((row) => {
      const approval = new Option('قيد المراجعة', 'pending');
      const review = document.createElement('select');
      review.setAttribute('aria-label', `مراجعة صف ${row.number}`);
      review.add(approval);
      review.add(new Option('اعتماد', 'accepted'));
      review.add(new Option('استبعاد', 'excluded'));
      review.addEventListener('change', () => { row.status = review.value; });
      const changed = () => { row.status = 'pending'; review.value = 'pending'; };

      const patient = document.createElement('select');
      patient.setAttribute('aria-label', `المريض في صف ${row.number}`);
      const nameCell = row.cells.find((cell) => cell.column === 'الاسم');
      patient.title = nameCell.text;
      patient.addEventListener('focus', () => showCell(nameCell));
      patient.add(new Option('اختاري المريض', ''));
      for (const entry of patients) patient.add(new Option(`${entry.name} · ${entry.id}`, entry.id));
      patient.value = row.patientId;
      patient.addEventListener('change', () => { row.patientId = patient.value; changed(); });

      const inputs = (isLab() ? testColumns : ['الدخول','الخروج']).map((column) => {
        const cell = row.cells.find((item) => item.column === column);
        const field = document.createElement('input');
        field.setAttribute('aria-label', `${column} في صف ${row.number}`);
        field.title = cell.text;
        field.addEventListener('focus', () => showCell(cell));
        field.dir = 'ltr';
        if (isLab()) {
          field.type = 'text';
          field.inputMode = 'decimal';
          field.maxLength = 24;
          field.value = cell.value;
          field.addEventListener('input', () => { cell.value = field.value; changed(); });
        } else {
          const key = column === 'الدخول' ? 'start' : 'end';
          field.type = 'date';
          field.value = row[key];
          field.addEventListener('change', () => { row[key] = field.value; changed(); });
        }
        const wrapper = document.createElement('label');
        wrapper.className = 'paper-cell';
        wrapper.append(field);
        if (cell.text) {
          const rawText = document.createElement('small');
          rawText.textContent = cell.text;
          rawText.dir = 'auto';
          wrapper.append(rawText);
        }
        return wrapper;
      });
      return [row.number, patient, ...inputs, review];
    });
    table('paper-editor', headings, reviewed, 'راجعي الخانات بعد القراءة.');
    el('paper-review').hidden = false;
    showCell(rows[0]?.cells.find((cell) => cell.column === 'الاسم'));
  }

  el('paper-scan').addEventListener('click', async () => {
    if (!image || busy || marking) return;
    clearReview();
    lock(true);
    const progress = el('paper-progress');
    progress.hidden = false;
    progress.value = 0;
    try {
      if (!isLab() && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month())) throw new Error('أدخلي شهر وسنة الكشف قبل القراءة.');
      const columns = isLab() ? parseColumns(el('paper-columns').value) : cohortColumns;
      const cells = gridCells(columns, rowCount(), xGuides, yGuides);
      setNote('جارٍ تجهيز القراءة داخل المتصفح…');
      const output = await readPaperGrid(image, cells, (done, count) => {
        progress.value = done / count;
        setNote(`تمت مراجعة ${done} من ${count} خانة آليًا.`);
      });
      rows = reviewRows(output, rowCount(), kind(), month());
      renderReview(columns);
      setNote('انتهت القراءة. راجعي الصفوف قبل الحفظ.');
    } catch (error) {
      setNote(error.message, true);
    } finally {
      progress.hidden = true;
      lock(false);
    }
  });

  el('paper-save').addEventListener('click', async () => {
    if (!rows.length || busy) return;
    lock(true);
    try {
      if (isLab() && !el('paper-date-confirm').checked) throw new Error('أكدي تاريخ الإجراء لهذه الصفحة قبل الحفظ.');
      const pageDate = isLab() ? referenceDate() : undefined;
      const records = toRecords(rows, kind(), pageDate);
      if (!records.length) throw new Error('اختاري صفًا واحدًا على الأقل للاعتماد.');
      await save({
        rows: records, pageDate,
        layout: {
          corners: corners.map(({x,y}) => [x/raw.width, y/raw.height]),
          month: isLab() ? undefined : month(),
        },
      }, el('paper-revision').checked);
      el('paper-revision').checked = false;
      status('paper-review-status', 'اتحفظت الصفحة والإحصائيات اتحدّثت.');
    } catch (error) {
      status('paper-review-status', error.message, true);
    } finally {
      lock(false);
    }
  });

  return { open, reset };
}
