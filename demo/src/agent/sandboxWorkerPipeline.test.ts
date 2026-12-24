import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe,expect,it} from 'vitest';

type WorkerResult={ok:boolean;stdout:string;stderr:string;returnValue:string|null;writtenFiles:Array<{path:string;bytes:number}>;discardedOutputs?:string[]};

function runJsWorker(code:string,mountedFiles:Array<{path:string;base64:string}> = []):Promise<WorkerResult>{
  const source=readFileSync(join(process.cwd(),'public','sandbox-worker.js'),'utf8');
  return new Promise((resolve,reject)=>{
    const selfObj:Record<string,unknown>={
      fetch:()=>Promise.resolve(new Response('ok')),XMLHttpRequest:function(){},WebSocket:function(){},EventSource:function(){},
      importScripts:()=>{},indexedDB:{},caches:{},navigator:{sendBeacon:()=>true},
      postMessage:(payload:WorkerResult)=>{if(payload.ok||payload.stderr)resolve(payload);else reject(new Error('worker returned no status'))},
    };
    new Function('self',source)(selfObj);
    const onmessage=selfObj.onmessage as (event:{data:unknown})=>void;
    queueMicrotask(()=>onmessage({data:{id:1,type:'run_js',code,mountedFiles}}));
  });
}

describe('sandbox worker output integrity',()=>{
  it('discards /out files when the script throws after writing them',async()=>{
    const result=await runJsWorker("fs.writeText('/out/partial.csv','half'); throw new Error('汇总失败');");
    expect(result.ok).toBe(false);
    expect(result.writtenFiles.some(file=>file.path==='/workspace/out/partial.csv')).toBe(false);
    expect(result.discardedOutputs).toContain('/workspace/out/partial.csv');
    expect(result.stderr).toContain('汇总失败');
  });
  it('still returns completed /out files when the script succeeds',async()=>{
    const result=await runJsWorker("fs.writeText('/out/complete.csv','ok');");
    expect(result.ok).toBe(true);
    expect(result.writtenFiles).toEqual([expect.objectContaining({path:'/workspace/out/complete.csv',bytes:2})]);
  });
  it('rejects invalid UTF-8 instead of silently substituting replacement characters',async()=>{
    const result=await runJsWorker("return fs.readText('/workspace/input.txt');",[
      {path:'/workspace/input.txt',base64:Buffer.from([0xE4,0xB8,0x20]).toString('base64')},
    ]);
    expect(result.ok).toBe(false);
    expect(result.stderr).toContain('UTF-8');
  });
  it('strips a UTF-8 BOM when reading valid text',async()=>{
    const bytes=Buffer.concat([Buffer.from([0xEF,0xBB,0xBF]),Buffer.from('中文','utf8')]);
    const result=await runJsWorker("return fs.readText('/workspace/input.txt');",[
      {path:'/workspace/input.txt',base64:bytes.toString('base64')},
    ]);
    expect(result.ok).toBe(true);
    expect(result.returnValue).toBe('中文');
  });
});
