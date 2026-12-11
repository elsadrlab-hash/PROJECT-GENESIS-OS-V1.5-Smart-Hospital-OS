import { cropCell, hasInk } from './paper.js';
import { createWorker, OEM, PSM } from 'tesseract.js';

const asset = (name) => new URL(`./ocr/${name}`, document.baseURI).href;

function makeWorker(language, progress = () => {}) {
  return createWorker(language === 'eng' ? 'eng' : ['ara', 'eng'], OEM.LSTM_ONLY, {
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
    const { data } = await worker.recognize(image);
    return { text: data.text, confidence: data.confidence };
  } finally {
    await worker.terminate();
  }
}

export async function readPaperGrid(image, cells, progress) {
  const worker = await makeWorker('ara');
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
    const result = [];
    for (const cell of cells) {
      const crop = cropCell(image, cell.box);
      const ink = hasInk(crop);
      const text = ink ? (await worker.recognize(crop)).data.text.trim() : '';
      result.push({ ...cell, text, ink });
      progress(result.length, cells.length);
    }
    return result;
  } finally {
    await worker.terminate();
  }
}

export async function imageFingerprint(file) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
