const e=new TextEncoder(), d=new TextDecoder('utf-8',{fatal:true});
const label='edu.sjtu.canvas-suixing.android.study-sync.v1';
const brand=`${label}|https://oc.sjtu.edu.cn`;
export const maxSlot=256*1024;
export const maxTotal=1536*1024;
export const maxDevices=12;
const fromHex=(value:string)=>Uint8Array.from(value.match(/../g)||[],v=>parseInt(v,16));
const toHex=(data:Uint8Array)=>Array.from(data,v=>v.toString(16).padStart(2,'0')).join('');
export const validDevice=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{32}$/.test(v);
export const randomId=(crypto:Crypto)=>toHex(crypto.getRandomValues(new Uint8Array(16)));
export function makeStudySyncCode(crypto:Crypto){return `AS1-${toHex(crypto.getRandomValues(new Uint8Array(32)))}`;}
function base64(data:Uint8Array){let binary='';for(let i=0;i<data.length;i+=8192)binary+=String.fromCharCode(...data.subarray(i,i+8192));return btoa(binary);}
function unbase64(data:string){return Uint8Array.from(atob(data),value=>value.charCodeAt(0));}

export async function openStudySyncCipher(crypto:Crypto,identity:string,rawCode:string){
  if(!crypto?.subtle)throw Error('当前 Android 系统 WebView 不支持安全加密，请更新后重试');
  if(!/^[1-9][0-9]{0,19}$/.test(identity))throw Error('请先联网验证 Canvas 账号');
  const code=rawCode.trim();
  if(!/^AS1-[0-9a-f]{64}$/.test(code))throw Error('请输入应用生成的完整同步码（AS1- 开头）');
  const secret=fromHex(code.slice(4));
  const salt=await crypto.subtle.digest('SHA-256',e.encode(`${brand}|${identity}`));
  const master=await crypto.subtle.importKey('raw',secret,'HKDF',false,['deriveKey']);secret.fill(0);
  const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:e.encode(label)},master,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const aad=(device:string)=>e.encode(`${brand}|${identity}|${device}`);
  return {
    async seal(device:string,plain:unknown){
      const bytes=e.encode(JSON.stringify(plain));
      if(bytes.length>(maxSlot-60)*3/4)throw Error('本设备云同步记录超过安全上限，未发布；本地记录未丢失');
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(device)},key,bytes);
      return `1.${toHex(iv)}.${base64(new Uint8Array(cipher))}`;
    },
    async open(device:string,wrapped:string):Promise<unknown>{
      if(wrapped.length>maxSlot||!/^1\.[0-9a-f]{24}\.[A-Za-z0-9+/]+={0,2}$/.test(wrapped))throw Error('Canvas 云同步数据格式无效');
      const [,nonce,cipher]=wrapped.split('.');
      try{return JSON.parse(d.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:fromHex(nonce),additionalData:aad(device)},key,unbase64(cipher))));}
      catch{throw Error('同步码与云端数据不符，或数据完整性校验失败；未上传');}
    },
  };
}
