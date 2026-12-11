const limit = 40 * 1024 * 1024;
const supportedImages = /\.(?:avif|gif|bmp|heic|heif|jpe?g|png|webp)$/i;
const heifImage = /(?:\.hei[cf]$|^image\/hei[cf](?:-sequence)?$)/i;

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(blob);
    function clean() {
      URL.revokeObjectURL(url);
      image.onload = null;
      image.onerror = null;
    }
    image.onload = () => {
      clean();
      resolve(image);
    };
    image.onerror = () => {
      clean();
      reject(new Error('تعذّر فتح ملف الصورة.'));
    };
    image.src = url;
  });
}

function canvasContext(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('تعذّرت معالجة الصورة. جرّبي صورة أصغر.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  return context;
}

export async function preparePhoto(file) {
  const name = file.name ?? '';
  const acceptable = file.type.startsWith('image/') || supportedImages.test(name);
  if (!acceptable || !file.size || file.size > limit) {
    throw new Error('اختاري صورة بحجم لا يتجاوز 40 ميجابايت.');
  }

  let image;
  try {
    image = await loadImage(file);
  } catch {
    try {
      const { heicTo, isHeic } = await import('heic-to');
      if (!heifImage.test(name) && !heifImage.test(file.type) && !await isHeic(file)) {
        throw new Error('Unsupported image');
      }
      const converted = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.95 });
      image = await loadImage(converted);
    } catch {
      throw new Error('تعذّرت قراءة الصورة على المتصفح ده. جرّبي نسخة JPEG أو PNG من نفس الصورة.');
    }
  }

  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const scale = Math.min(1, 2400 / Math.max(width, height));
  const context = canvasContext(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height);
  return context.canvas;
}

export function rotatePhoto(source, direction) {
  const context = canvasContext(source.height, source.width);
  context.translate(context.canvas.width / 2, context.canvas.height / 2);
  context.rotate(direction * Math.PI / 2);
  context.drawImage(source, -source.width / 2, -source.height / 2);
  return context.canvas;
}
