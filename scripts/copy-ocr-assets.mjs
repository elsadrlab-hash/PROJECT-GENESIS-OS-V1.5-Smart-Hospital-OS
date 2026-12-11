import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const target = resolve('public', 'ocr');
await mkdir(target, { recursive: true });
const assets = [
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm', 'tesseract-core-lstm.wasm'],
  ['@tesseract.js-data/ara/4.0.0_best_int/ara.traineddata.gz', 'ara.traineddata.gz'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
];
await Promise.all(assets.map(([source, name]) => copyFile(resolve('node_modules', source), resolve(target, name))));
