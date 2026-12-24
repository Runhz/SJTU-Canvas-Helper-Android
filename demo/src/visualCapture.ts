export type ImageRegion = { x: number; y: number; width: number; height: number };

export function captureJpeg(source: HTMLImageElement | HTMLVideoElement, region?: ImageRegion): string {
  const video = 'videoWidth' in source;
  const width = video ? source.videoWidth : source.naturalWidth;
  const height = video ? source.videoHeight : source.naturalHeight;
  if (video && (source.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || source.seeking)) throw new Error('画面尚未加载');
  if (!width || !height) throw new Error('画面尚未加载');
  const part = region ?? { x: 0, y: 0, width: 1, height: 1 };
  const w = Math.max(1, Math.round(part.width * width));
  const h = Math.max(1, Math.round(part.height * height));
  const scale = Math.min(1, 1600 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器无法截取画面');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, Math.round(part.x * width), Math.round(part.y * height), w, h, 0, 0, canvas.width, canvas.height);
  if (video) {
    const sample = document.createElement('canvas');
    sample.width = 48;
    sample.height = 27;
    const pixels = sample.getContext('2d', { willReadFrequently: true });
    if (pixels) {
      pixels.drawImage(canvas, 0, 0, sample.width, sample.height);
      const rgba = pixels.getImageData(0, 0, sample.width, sample.height).data;
      const hasDetail = rgba.some((value, index) => index % 4 !== 3 && Math.abs(value - rgba[index % 4]) > 14);
      if (!hasDetail) throw new Error('当前视频画面为空');
    }
  }
  return canvas.toDataURL('image/jpeg', 0.84);
}

export async function captureImageUrl(url: string): Promise<string> {
  const target = new URL(url, document.baseURI);
  if (target.origin !== location.origin || !/^https?:$/.test(target.protocol)) throw new Error('图片需要使用本站的同源代理');
  const image = new Image();
  image.referrerPolicy = 'no-referrer';
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('画面加载超时')), 15_000);
    image.onload = () => { window.clearTimeout(timer); resolve(); };
    image.onerror = () => { window.clearTimeout(timer); reject(new Error('画面加载失败')); };
    image.src = target.href;
  });
  return captureJpeg(image);
}

export function captureTextJpeg(text: string): string {
  const rows = text.slice(0, 5000).split('\n').flatMap(row => row.match(/.{1,83}/gu) || ['']).slice(0, 40);
  const canvas = document.createElement('canvas');
  canvas.width = 1160;
  canvas.height = Math.max(120, 46 + rows.length * 29);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器无法生成区域截图');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#162534';
  ctx.font = '20px ui-monospace, monospace';
  rows.forEach((row, i) => ctx.fillText(row, 24, 37 + i * 29, canvas.width - 48));
  return canvas.toDataURL('image/jpeg', 0.87);
}
