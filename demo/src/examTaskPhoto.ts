import type {ExamPhoto} from './examTaskModel';

export const EXAM_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';
const MAX_INPUT = 16 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
export const MAX_MODEL_BYTES = 2_250_000; // The native image transport caps base64 at 3,000,000 characters.
const jpegPrefix = 'data:image/jpeg;base64,';

export function examPhotoByteLimit(maxFileBytes?: number | null) {
  return typeof maxFileBytes === 'number' && Number.isFinite(maxFileBytes) && maxFileBytes > 0
    ? Math.min(Math.floor(maxFileBytes), MAX_MODEL_BYTES) : MAX_MODEL_BYTES;
}

export function assertExamPhotoFile(file: File) {
  const mime = file.type.toLowerCase();
  const hasAllowedType = ['image/jpeg', 'image/png', 'image/webp'].includes(mime);
  const hasAllowedName = /\.(jpe?g|png|webp)$/i.test(file.name);
  if (!hasAllowedType && !((!mime || mime === 'application/octet-stream') && hasAllowedName)) {
    throw Error('请选择 JPG、PNG 或 WebP 图片。');
  }
  if (!file.size || file.size > MAX_INPUT) throw Error('请选择 16 MB 以内且非空的图片。');
}

export async function prepareExamPhoto(file: File, maxFileBytes?: number | null): Promise<ExamPhoto> {
  assertExamPhotoFile(file);
  const url = URL.createObjectURL(file);
  try {
    const source = new Image();
    await new Promise<void>((resolve, reject) => {
      source.onload = () => resolve();
      source.onerror = () => reject(Error('无法读取图片，请重新选择或用文字答题。'));
      source.src = url;
    });
    const width = source.naturalWidth, height = source.naturalHeight;
    if (!width || !height || width * height > MAX_PIXELS) throw Error('图片尺寸过大或无效，请裁剪答题区域后再选。');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    if (!ctx) throw Error('系统暂时无法处理图片，请用文字答题。');
    const max = examPhotoByteLimit(maxFileBytes);
    for (const edge of [1800, 1400, 1100, 850]) {
      const scale = Math.min(1, edge / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      for (const quality of [.9, .78, .64]) {
        const image = canvas.toDataURL('image/jpeg', quality);
        if (image.startsWith(jpegPrefix) && image.length > jpegPrefix.length && (image.length - jpegPrefix.length) * .75 <= max) {
          return {name: file.name, image};
        }
      }
    }
    throw Error('图片超过模型可接收的大小，请裁剪答题区域、切换模型或用文字答题。');
  } finally {
    URL.revokeObjectURL(url);
  }
}
