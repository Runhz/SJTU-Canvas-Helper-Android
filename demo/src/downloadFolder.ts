type Folder = {name?:string; cancelled?:boolean};
let choosing:Promise<Folder>|undefined;
export async function prepareSave(method:string,args:Record<string,unknown>,call:(method:string)=>Promise<Folder>,_confirm?:(file:string)=>Promise<boolean>){
  if(!(method==='exportFile'||(method==='enqueueDownload'&&!args.studyVersion)||(method==='sandboxWriteFile'&&args.exportToDownloads===true)||method==='sandboxExportFile'))return;
  if((await call('downloadFolder')).name)return;
  choosing??=call('pickDownloadFolder').finally(()=>{choosing=undefined});
  const selected=await choosing;
  if(!selected.name)throw Error('已取消选择下载文件夹，未保存');
  window.dispatchEvent(new Event('download-folder-changed'));
}
