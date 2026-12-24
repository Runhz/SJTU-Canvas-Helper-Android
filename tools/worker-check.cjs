const {chromium}=require('playwright-core'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const base=path.resolve(__dirname,'../src-tauri/gen/android/app/src/main/assets/pyodide');
const server=http.createServer((req,res)=>{
 const file=path.basename(req.url);
 if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<title>Worker test</title>');return}
 res.setHeader('Content-Security-Policy',"script-src 'self' 'unsafe-eval'; connect-src 'self'");
 res.setHeader('Content-Type',file.endsWith('wasm')?'application/wasm':file.endsWith('js')?'application/javascript':'application/octet-stream');
 const loc=path.join(req.url.startsWith('/abcdef/')?base:path.resolve(__dirname,'../demo/dist'),file);
 if(!fs.existsSync(loc)){res.writeHead(404);res.end();return}
 fs.createReadStream(loc).pipe(res);
});
server.listen(0,'127.0.0.1',async()=>{
 let b;
 try{
 b=await chromium.launch({channel:'chrome',args:['--no-proxy-server']});
 const page=await b.newPage();
 page.on('console',msg=>console.log(msg.text().slice(0,160)));
 await page.goto('http://127.0.0.1:'+server.address().port);
 const result=await page.evaluate(()=>new Promise((resolve,reject)=>{
 const worker=new Worker('/sandbox-worker.js');
 worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(Error(e.message));
 setTimeout(()=>reject(Error('timeout')),30000);
 worker.postMessage({id:1,type:'run_python',baseUrl:location.origin+'/abcdef/',code:"import math,sys,zipfile,js\nprint(sys.version, math.factorial(6))\ntry:\n js.fetch('https://invalid.invalid')\nexcept Exception:\n print('network denied')\nopen('/workspace/qa.txt','w').write('砚思')"});
 }));
 console.log(JSON.stringify(result).slice(0,720));if(!result.ok||!result.stdout.includes('720')||!result.stdout.includes('network denied')||!result.writtenFiles.length)process.exitCode=1;
 }catch(e){console.error(e);process.exitCode=1}finally{await b?.close();server.close()}
});
