import { cloudflare } from '@cloudflare/vite-plugin';
import './scripts/copy-ocr-assets.mjs';

export default {
  plugins: [cloudflare()],
  server: { host: '127.0.0.1' },
};
