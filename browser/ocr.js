'use strict';
// Device-only English OCR. Transfer pixels to a same-origin WebAssembly worker.
window.RedactOCR=(()=>{
 let worker;
 async function init(){
  const root=location.origin+'/ocr';
  const w=await Tesseract.createWorker('eng',1,{
   workerPath:root+'/worker.min.js',corePath:root,langPath:root,workerBlobURL:false,
   cacheMethod:'none',errorHandler:()=>{}
  });
  await w.setParameters({tessedit_pageseg_mode:'6',user_defined_dpi:'150'});
  return w;
 }
 async function lines(canvas){
  worker??=init();
  const {data}=await (await worker).recognize(canvas,{},{tsv:true,text:false});
  const groups=new Map();
  for(const row of data.tsv.split('\n')){
   const fields=row.split('\t');
   if(fields[0]!=='5'||!fields[11]?.trim())continue;
   const key=fields.slice(1,5).join('-'),[x,y,w,h,c]=fields.slice(6,11).map(Number);
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push({text:fields[11].trim(),x,y,r:x+w,b:y+h,c});
  }
  return [...groups.values()];
 }
 const overlap=([x,y,w,h],[a,b,c,d])=>Math.max(0,Math.min(x+w,a+c)-Math.max(x,a))*
   Math.max(0,Math.min(y+h,b+d)-Math.max(y,b))/Math.max(1,Math.min(w*h,c*d));
 function find(rows,terms,w,h,hits){
  const patterns=[
   ['Email',/[\w+%'-]+(?:\s*\.\s*[\w+%'-]+)*\s*[@＠©®]\s*[\w-]+(?:\s*\.\s*[\w-]+)*?\s*\.\s*[a-z]{2,}(?!\w|\s*\.\s*[\w-])/gi],
   ['Email',/<\s*[\w.+%'-]{2,}\s*[Q@©®()＠]\s*[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|edu|co|dev|gov|io|ai)\s*>/gi],
   ['Phone',/(?<!\w)(?:\+?\d{1,3}[ .-]?)?(?:\(?\d{2,5}\)?[ .-]?)?\d{3,5}[ .-]?\d{4}(?!\w)/g],
   ...terms.map(term=>['Custom',new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi')])
  ];
  for(const words of rows){
   let line='';
   for(const p of words){
    if(line)line+=' ';
    p.start=line.length;line+=p.text;p.end=line.length;
   }
   for(const [kind,pattern] of patterns)for(const match of line.matchAll(pattern)){
    const found=words.filter(p=>p.start<match.index+match[0].length&&p.end>match.index);
    if(!found.length)continue;
    let key=match[0].toLowerCase(),confidence=Math.round(Math.min(...found.map(p=>p.c)));
    if(kind==='Phone'){
     key=key.replace(/\D/g,'');if(key.length<9||key.length>15)continue;
    }
    if(kind==='Email'){
     if(found.some((p,i)=>i&&p.x-found[i-1].r>Math.max(12,1.3*(p.b-p.y))))continue;
     if(!key.includes('@')||key.includes(' '))confidence=Math.min(60,confidence);
     key=key.replace(/[\s<>]/g,'').replace(/[©®＠]/,'@');
    }
    const x=Math.max(0,Math.floor(Math.min(...found.map(p=>p.x))));
    const y=Math.max(0,Math.floor(Math.min(...found.map(p=>p.y))));
    const r=Math.min(w,Math.ceil(Math.max(...found.map(p=>p.r))));
    const b=Math.min(h,Math.ceil(Math.max(...found.map(p=>p.b))));
    if(x>=r||y>=b)continue;
    const box=[x,y,r-x,b-y],prior=hits.find(hit=>hit.kind===kind&&overlap(hit.box,box)>.52);
    if(!prior)hits.push({kind,key,box,confidence});
    else if(box[2]<prior.box[2]*2.5){
     const [a,d,e,f]=prior.box,X=Math.min(x,a),Y=Math.min(y,d);
     prior.box=[X,Y,Math.max(r,a+e)-X,Math.max(b,d+f)-Y];
    }
   }
  }
 }
 function runs(counts,threshold,gap){
  const found=[];
  for(let i=0;i<counts.length;i++)if(counts[i]>=threshold){
   if(!found.length||i-found.at(-1)[1]>gap)found.push([i,i+1]);
   else found.at(-1)[1]=i+1;
  }
  return found;
 }
 // Locate narrow text baselines independently in adjacent columns.
 function regions(gray,w,h,deep){
  const edges=new Uint8Array(w*h),keep=[];
  for(let i=1;i<gray.length;i++)if(i%w&&Math.abs(gray[i]-gray[i-1])>=22)edges[i-1]=1;
  for(let col=0;col<w;col+=224){
   const rows=new Uint16Array(h);
   for(let y=0;y<h;y++)for(let x=Math.max(0,col-32);x<Math.min(w,col+256);x++)rows[y]+=edges[y*w+x];
   for(const [top,bottom] of runs(rows,6,1)){
    const height=bottom-top;
    if(height<5||height>(deep?32:18))continue;
    const cols=new Uint16Array(w);
    for(let y=top;y<bottom;y++)for(let x=0;x<w;x++)cols[x]+=edges[y*w+x];
    for(const [l,r] of runs(cols,1,clamp(height,8,15))){
     if(l>=col+256||r<=col-32||r-l<48||r-l>Math.min(1100,w*.96))continue;
     if(keep.some(([a,b,c,d])=>Math.abs(l-a)<10&&Math.abs(top-b)<5&&Math.abs(r-c)<10&&Math.abs(bottom-d)<5))continue;
     keep.push([l,top,r,bottom]);if(keep.length>=110)return keep;
    }
   }
  }
  return keep;
 }
 function sheet(w,h){
  const el=document.createElement('canvas');el.width=w;el.height=h;
  const c=el.getContext('2d',{willReadFrequently:true});c.imageSmoothingQuality='high';return c;
 }
 function mapped(words,z,x=0,y=0){
  return words.map(p=>({...p,x:x+p.x/z,y:y+p.y/z,r:x+p.r/z,b:y+p.b/z}));
 }
 async function zoom(gray,w,h,deep,check){
  const tiles=[],rows=[];
  for(const [l,t,r,b] of regions(gray,w,h,deep)){
   const x=Math.max(0,l-4),y=Math.max(0,t-4),a=Math.min(w,r+5)-x,d=Math.min(h,b+4)-y;
   const z=clamp(27/(b-t),1.5,4),tw=Math.round(a*z),th=Math.round(d*z);
   if(tw>2800)continue;
   const values=new Uint8Array(a*d);
   for(let k=0;k<d;k++)values.set(gray.subarray((y+k)*w+x,(y+k)*w+x+a),k*a);
   const sorted=values.slice().sort(),dark=sorted[Math.floor(values.length/2)]<128;
   const low=sorted[Math.floor(values.length*(dark?.08:.03))],high=sorted[Math.floor(values.length*(dark?.97:.92))];
   if(high-low<20)continue;
   const ctx=sheet(a,d),image=ctx.createImageData(a,d);
   for(let i=0;i<values.length;i++){
    const p=255*(dark?high-values[i]:values[i]-low)/(high-low);
    image.data[4*i]=image.data[4*i+1]=image.data[4*i+2]=p;image.data[4*i+3]=255;
   }
   ctx.putImageData(image,0,0);
   tiles.push({tw,th,x,y,z,el:ctx.canvas});
  }
  tiles.sort((a,b)=>b.tw-a.tw);
  for(let i=0;i<tiles.length;i+=24){
   check();
   const batch=tiles.slice(i,i+24),ctx=sheet(batch[0].tw+40,batch.reduce((n,t)=>n+t.th+24,0));
   ctx.fillStyle='white';ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
   let off=12;
   for(const tile of batch){
    tile.off=off;ctx.drawImage(tile.el,20,off,tile.tw,tile.th);off+=tile.th+24;
   }
   for(const line of await lines(ctx.canvas)){
    const words=[];
    for(const p of line){
     const cy=(p.y+p.b)/2,tile=batch.find(t=>cy>=t.off&&cy<=t.off+t.th);
     if(tile)words.push(...mapped([p],tile.z,tile.x-20/tile.z,tile.y-tile.off/tile.z));
    }
    if(words.length)rows.push(words);
   }
  }
  return rows;
 }
 function reader(terms,deep,check){
  let lastGray,lastHits;
  return async canvas=>{
   const w=canvas.width,h=canvas.height,data=canvas.getContext('2d').getImageData(0,0,w,h).data;
   const gray=new Uint8Array(w*h);
   let total=0,changed=!lastGray;
   for(let i=0;i<gray.length;i++){
    const p=i*4,v=(77*data[p]+150*data[p+1]+29*data[p+2])>>8;
    gray[i]=v;total+=v;if(!changed&&v!==lastGray[i])changed=true;
   }
   if(!changed)return lastHits;
   const z=w<1250&&h<950?1.5:1,c=sheet(Math.round(w*z),Math.round(h*z));
   c.filter=total<116*w*h?'grayscale(1) invert(1)':'grayscale(1)';
   c.drawImage(canvas,0,0,c.canvas.width,c.canvas.height);
   const rows=(await lines(c.canvas)).map(row=>mapped(row,z)),hits=[];
   find(rows,terms,w,h,hits);
   if(deep||!hits.some(p=>p.kind==='Email')||rows.some(row=>row.some(p=>p.r-p.x>48&&p.b-p.y<17))){
    find(await zoom(gray,w,h,deep,check),terms,w,h,hits);
   }
   lastGray=gray;lastHits=hits;return hits;
  };
 }
 function append(tracks,hits,n,step,m){
  for(const {kind,key,box,confidence} of hits){
   let t,best=Math.max(80,m.h*.32);
   for(const item of tracks){
    if(item.kind!==kind)continue;
    const prev=item.points.at(-1);
    if(n<=prev[0]||n-prev[0]>step*2)continue;
    if(item.key!==key&&(kind!=='Email'||overlap(prev.slice(1),box)<.72||Math.abs(prev[3]-box[2])>Math.max(14,box[2]*.18)))continue;
    const distance=Math.hypot(prev[1]-box[0],prev[2]-box[1]);
    if(distance<best){t=item;best=distance}
   }
   if(!t){
    t={id:crypto.randomUUID(),kind,key,points:[],confidence:100,gaps:0,style:'solid',color:'#080808',pad:8,enabled:true};
    tracks.push(t);
    if(tracks.length>500)throw Error('Over 500 matches. Trim this clip before scanning.');
   }else if(n-t.points.at(-1)[0]>step)t.gaps++;
   t.confidence=Math.min(t.confidence,confidence,key===t.key?100:60);
   t.points.push([n,...box]);
  }
 }
 function finish(tracks,step,m){
  for(const t of tracks){
   delete t.key;
   for(const start of [true,false]){
    const p=start?t.points[0]:t.points.at(-1),edge=p.slice(),direction=start?-1:1;
    let near=false;
    for(const [i,size] of [[1,m.w],[2,m.h]]){
     const margin=Math.max(48,.09*size);
     if(p[i]<margin){edge[i]=0;edge[i+2]=p[i]+p[i+2];near=true}
     else if(p[i]+p[i+2]>size-margin){edge[i+2]=size-p[i];near=true}
    }
    edge[0]=clamp(p[0]+direction*step*(near?3:1),0,m.frames-1);
    t[start?'start':'end']=edge[0];
    if(!near||edge[0]===p[0])continue;
    const join=[p[0]+direction,...edge.slice(1)];
    if(edge[0]!==join[0])start?t.points.unshift(join):t.points.push(join);
    start?t.points.unshift(edge):t.points.push(edge);
   }
  }
  return tracks;
 }
 function close(){worker?.then(w=>w.terminate()).catch(()=>{});worker=undefined}
 return {reader,append,finish,close};
})();
