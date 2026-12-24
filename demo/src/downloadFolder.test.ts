import {it,expect,vi} from 'vitest';
import {prepareSave} from './downloadFolder';
it('取消选择后不能继续保存',async()=>{
 const call=vi.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({cancelled:true});
 await expect(prepareSave('exportFile',{},call)).rejects.toThrow('取消');
 expect(call.mock.calls.map(c=>c[0])).toEqual(['downloadFolder','pickDownloadFolder']);
});
it('保存录播和成品时复用目录',async()=>{
 const call=vi.fn().mockResolvedValue({name:'我的课件'});
 await prepareSave('enqueueDownload',{},call);await prepareSave('sandboxWriteFile',{exportToDownloads:true},call);await prepareSave('sandboxExportFile',{},call);
 expect(call.mock.calls.map(c=>c[0])).toEqual(['downloadFolder','downloadFolder','downloadFolder']);
});
it('预览、工作文件、查看任务不申请目录访问',async()=>{
 const call=vi.fn();await prepareSave('enqueueDownload',{studyVersion:'v1'},call);await prepareSave('sandboxWriteFile',{exportToDownloads:false},call);await prepareSave('listDownloads',{},call);expect(call).not.toHaveBeenCalled();
});
it('用户拒绝时不读取目录也不启动下载',async()=>{
 const call=vi.fn().mockResolvedValue({name:'下载'});const confirm=vi.fn().mockResolvedValue(false);
 await prepareSave('enqueueDownload',{name:'录播.mp4'},call,confirm);
 expect(confirm).not.toHaveBeenCalled();expect(call.mock.calls.map(c=>c[0])).toEqual(['downloadFolder']);
});
