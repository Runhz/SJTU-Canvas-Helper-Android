import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import DocumentReader from './DocumentReader';
import { cloudApi, type DocPreviewMeta } from './cloud/cloudApi';
import { captureImageUrl } from './visualCapture';

vi.mock('./runtime', async original => ({ ...await original<typeof import('./runtime')>(), NATIVE: false }));
vi.mock('./visualCapture', async original => ({ ...await original<typeof import('./visualCapture')>(), captureImageUrl: vi.fn() }));

const drawImage = vi.fn();
const jpeg = 'data:image/jpeg;base64,YWJj';
const file = { id: 'doc-42', docId: 'doc-42', name: '中文课件.pdf', kind: 'PDF', size: '2 MB', updated: '今天' };
const fixture = (mode: DocPreviewMeta['mode'], name = file.name): DocPreviewMeta => ({ mode, name, size: 120 });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(cloudApi, 'getDocPreview').mockResolvedValue({ ...fixture('visual_pages'), total_pages: 5 });
  vi.spyOn(cloudApi, 'getDocStructured').mockResolvedValue({});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage, fillRect: vi.fn() } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(jpeg);
  vi.stubGlobal('PointerEvent', MouseEvent);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function show(name = file.name) {
  const ask = vi.fn();
  const onPage = vi.fn();
  render(<DocumentReader scope="fixture" courseId="course-3" file={{ ...file, name }} onClose={vi.fn()} onAi={ask} onPage={onPage}/>);
  return { ask, onPage };
}

describe('same-origin document reader', () => {
  it('uses the original page canvas by default and captures the actual selected image rectangle', async () => {
    const { ask, onPage } = show();
    const page = await screen.findByAltText('中文课件.pdf 第 1 页原版画面') as HTMLImageElement;
    expect(screen.getByLabelText('原版高清画布')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /逐页精读/ })).toBeNull();
    expect(page.getAttribute('src')).toBe('./api/v1/docs/doc-42/pages/1/image?thumb=0');
    Object.defineProperties(page, { naturalWidth: { value: 2200 }, naturalHeight: { value: 1100 } });
    vi.spyOn(page, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 10, width: 440, height: 220 } as DOMRect);
    fireEvent.load(page);
    fireEvent.click(screen.getByRole('button', { name: '就当前页问砚思（识图）' }));
    await waitFor(() => expect(ask).toHaveBeenCalledWith({
      mode: 'file', args: expect.objectContaining({ screenshot: jpeg, page: 1, docId: 'doc-42', fileName: file.name }),
    }));
    expect(drawImage).toHaveBeenLastCalledWith(page, 0, 0, 2200, 1100, 0, 0, 1600, 800);

    fireEvent.click(screen.getByRole('button', { name: '框选截图问砚思' }));
    fireEvent.pointerDown(page, { clientX: 120, clientY: 65 });
    fireEvent.pointerMove(page, { clientX: 230, clientY: 120 });
    fireEvent.pointerUp(page, { clientX: 230, clientY: 120 });
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    expect(drawImage).toHaveBeenLastCalledWith(page, 550, 275, 550, 275, 0, 0, 550, 275);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(await screen.findByAltText('中文课件.pdf 第 2 页原版画面')).toBeTruthy();
    expect(onPage).toHaveBeenCalledWith(2);
  });

  it('sends up to four consecutive same-origin page images in original page order', async () => {
    const { ask } = show();
    vi.mocked(captureImageUrl).mockImplementation(async url => url.includes('/pages/2/') ? jpeg : 'data:image/jpeg;base64,ZGVm');
    await screen.findByLabelText('页面缩略图');
    fireEvent.click(screen.getByRole('checkbox', { name: '联问第 3 页' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '联问第 2 页' }));
    fireEvent.click(screen.getByRole('button', { name: '联问 2 页' }));
    await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.objectContaining({
      args: expect.objectContaining({ screenshot: jpeg, images: [jpeg, 'data:image/jpeg;base64,ZGVm'], visualPages: [2, 3] }),
    })));
    expect(captureImageUrl).toHaveBeenNthCalledWith(1, './api/v1/docs/doc-42/pages/2/image?thumb=0');
  });

  it('previews a workbook, searches cells and loads another sheet', async () => {
    vi.mocked(cloudApi.getDocPreview).mockResolvedValue({ ...fixture('spreadsheet', '实验.xlsx'), sheets: ['实测', '对照'] });
    vi.mocked(cloudApi.getDocStructured).mockResolvedValue({ rows: [{ number: 1, cells: ['幅度', '42'] }], has_more: true });
    show('实验.xlsx');
    expect(await screen.findByRole('cell', { name: '42' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('搜索单元格'), { target: { value: '幅度' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    await waitFor(() => expect(cloudApi.getDocStructured).toHaveBeenLastCalledWith('doc-42', undefined,
      expect.objectContaining({ q: '幅度' }), expect.any(AbortSignal)));
    fireEvent.change(screen.getByLabelText('工作表'), { target: { value: 1 } });
    await waitFor(() => expect(cloudApi.getDocStructured).toHaveBeenLastCalledWith('doc-42', undefined,
      expect.objectContaining({ sheet: 1, offset: 0 }), expect.any(AbortSignal)));
  });

  it.each([
    ['code', 'main.py', { text: 'print("课堂")', language: 'python' }, 'print("课堂")'],
    ['markdown', '实验.md', { text: '# 实验讲义\n<script>BAD_MARKDOWN</script>' }, '实验讲义'],
    ['notebook', '课堂.ipynb', { cells: [{ type: 'markdown', source: '推导过程', outputs: [] },
      { type: 'code', source: 'x = 1', outputs: [{ text: '输出 1', image: jpeg }] }] }, '推导过程'],
  ] as const)('renders %s as an inert preview', async (mode, name, body, text) => {
    vi.mocked(cloudApi.getDocPreview).mockResolvedValue(fixture(mode, name));
    vi.mocked(cloudApi.getDocStructured).mockResolvedValue(structuredClone(body) as never);
    show(name);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByText('BAD_MARKDOWN')).toBeNull();
    if (mode === 'notebook') expect(screen.getByAltText('单元格 2 输出')).toBeTruthy();
  });

  it('opens a ZIP member in the same viewer and tags image questions with the entry path', async () => {
    vi.mocked(cloudApi.getDocPreview).mockImplementation(async (_, path) => path ?
      fixture('image', '结果.png') : { ...fixture('zip', '实验.zip'), entries: [
        { path: '实验', directory: true, size: 0 },
        { path: '实验/结果.png', directory: false, size: 200, mode: 'image' },
      ] });
    const { ask } = show('实验.zip');
    fireEvent.click(await screen.findByRole('button', { name: '实验/结果.png' }));
    const picture = await screen.findByAltText('结果.png');
    expect(picture.getAttribute('src')).toContain('zip-entry?path=');
    Object.defineProperties(picture, { naturalWidth: { value: 120 }, naturalHeight: { value: 180 } });
    fireEvent.load(picture);
    fireEvent.click(screen.getByRole('button', { name: '看图问砚思' }));
    await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.objectContaining({
      args: expect.objectContaining({ zipPath: '实验/结果.png', screenshot: jpeg }),
    })));
  });
});
