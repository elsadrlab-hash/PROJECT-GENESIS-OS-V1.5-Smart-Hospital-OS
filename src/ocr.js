import { cropCell, hasInk, paperDate, paperValue } from './paper.js';
import { arabicNumeric, trimInk } from './ocr-regions.js';
import { proposedPatient } from './lab.js';
import { createWorker, OEM, PSM } from 'tesseract.js';

const asset = (name) => new URL(`./ocr/${name}`, document.baseURI).href;

function makeWorker(language, progress = () => {}) {
  const languages = language === 'eng' || language === 'ara' ? [language] : ['ara', 'eng'];
  return createWorker(languages, OEM.LSTM_ONLY, {
    workerPath: asset('worker.min.js'),
    corePath: asset('tesseract-core-lstm.wasm.js'),
    langPath: asset(''),
    workerBlobURL: false,
    logger: progress,
    errorHandler: () => {},
  });
}

export async function readPage(image, language, progress) {
  const worker = await makeWorker(language, progress);
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' });
    const prepared = trimInk(image);
    let { data } = await worker.recognize(prepared);
    if (!data.text.trim()) {
      await worker.setParameters({ tessedit_pageseg_mode: language === 'eng' ? PSM.SINGLE_LINE : PSM.RAW_LINE });
      ({ data } = await worker.recognize(prepared));
    }
    return { text: data.text, confidence: data.confidence };
  } finally {
    await worker.terminate();
  }
}

function columnKind(column) {
  if (column === 'الاسم') return 'name';
  return column === 'الدخول' || column === 'الخروج' ? 'date' : 'number';
}

function scopedWorker(language) {
  return makeWorker(language).then(async (worker) => {
    try {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
      return worker;
    } catch (error) {
      await worker.terminate();
      throw error;
    }
  });
}

export async function readPaperGrid(image, cells, progress, month = '') {
  const workers = new Map();
  const read = async (crop, language, mode = PSM.SINGLE_LINE) => {
    if (!workers.has(language)) workers.set(language, scopedWorker(language));
    const worker = await workers.get(language);
    await worker.setParameters({ tessedit_pageseg_mode: mode });
    const { data } = await worker.recognize(crop);
    return { text: data.text.trim(), confidence: data.confidence };
  };

  try {
    const result = [];
    for (const cell of cells) {
      const crop = cropCell(image, cell.box);
      const ink = hasInk(crop);
      let text = '';
      let candidate;
      if (ink) {
        const kind = columnKind(cell.column);
        if (kind === 'name') {
          const focused = trimInk(crop);
          let arabic = await read(focused, 'ara');
          if (!proposedPatient(arabic.text) && arabic.confidence < 80) {
            const alternate = await read(focused, 'ara', PSM.RAW_LINE);
            if (alternate.confidence > arabic.confidence) arabic = alternate;
          }
          text = arabic.text;
          if (!proposedPatient(text) && arabic.confidence < 80) {
            const mixed = await read(crop, 'mixed');
            if (proposedPatient(mixed.text) || mixed.confidence > arabic.confidence) text = mixed.text;
          }
        } else {
          const arabic = arabicNumeric(crop, kind === 'date');
          const recognized = kind === 'date' ? paperDate(arabic, month) : paperValue(arabic);
          if (recognized) {
            text = arabic;
            candidate = text;
          } else {
            const western = await read(crop, 'eng');
            text = western.text;
            candidate = western.confidence >= 84 ? text : '';
          }
        }
      }
      result.push({ ...cell, text, candidate, ink });
      progress(result.length, cells.length);
    }
    return result;
  } finally {
    const opened = await Promise.allSettled(workers.values());
    await Promise.all(opened.filter(({status}) => status === 'fulfilled').map(({value}) => value.terminate()));
  }
}

export async function readPaperDate(image, month) {
  const numeric = arabicNumeric(image, true);
  if (paperDate(numeric, month)) return numeric;
  const result = await readPage(image, 'eng');
  return result.confidence >= 84 ? result.text.trim() : '';
}

export async function imageFingerprint(file) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
