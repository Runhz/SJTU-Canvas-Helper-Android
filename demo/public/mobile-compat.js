for(const p of [Array.prototype,String.prototype])if(!p.at)Object.defineProperty(p,'at',{value:function(i){i=Math.trunc(Number(i)||0);return this[i<0?this.length+i:i]},configurable:true,writable:true});
if(!Object.hasOwn)Object.hasOwn=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
if(!String.prototype.replaceAll)Object.defineProperty(String.prototype,'replaceAll',{value:function(q,r){return q instanceof RegExp?this.replace(q,r):this.split(q).join(r)}});

if(!Promise.allSettled)Promise.allSettled=items=>Promise.all(Array.from(items,x=>Promise.resolve(x).then(value=>({status:'fulfilled',value}),reason=>({status:'rejected',reason}))));
if(!Array.prototype.findLast)Object.defineProperty(Array.prototype,'findLast',{value:function(fn){for(let i=this.length-1;i>=0;i--)if(fn(this[i],i,this))return this[i]}});
if(!crypto.randomUUID)crypto.randomUUID=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('').replace(/(.{8})(.{4}).(.{3}).(.{3})(.{12})/,'$1-$2-4$3-8$4-$5');

