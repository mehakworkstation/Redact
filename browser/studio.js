'use strict';
// The hosted build implements the editor's job interface entirely in the tab.
// A job owns one decoder, one set of object URLs and no persistent storage.
window.RedactBrowser=(()=>{
 let B,job,outputURL;
 function check(){
  if(job.cancelled)throw Error('Cancelled');
 }
 function progress(value,message){
  check();job.progress=Math.round(value);job.message=message;
 }
 function context(w,h){
  const el=document.createElement('canvas');el.width=w;el.height=h;
  return el.getContext('2d',{alpha:false,willReadFrequently:true});
 }
 function frames(meta,step){
  const numbers=[];
  for(let i=0;i<meta.frames;i+=step)numbers.push(i);
  if(numbers.at(-1)!==meta.frames-1)numbers.push(meta.frames-1);
  return numbers;
 }
 function input(blob){return new B.Input({source:new B.BlobSource(blob),formats:B.ALL_FORMATS})}
 async function* pictures(numbers,w=job.meta.w,h=job.meta.h){
  const sink=new B.CanvasSink(job.video,{width:w,height:h,fit:'fill',poolSize:2});
  const times=numbers.map(n=>job.first+n/24);
  let i=0;
  for await(const item of sink.canvasesAtTimestamps(times)){
   check();
   if(!item)throw Error('Could not decode this recording. Try a standard H.264 MP4.');
   yield [numbers[i++],item.canvas];
  }
  if(i!==numbers.length)throw Error('Incomplete video. Try another recording.');
 }
 async function sample(path,type){
  const response=await fetch('/demo/'+path);
  if(!response.ok)throw Error('Could not open the example.');
  return response[type]();
 }
 async function open(file,example){
  progress(1,'Reading video on this device');
  if(!window.VideoDecoder||!window.VideoEncoder)throw Error('Use an up-to-date desktop Chrome or Edge browser over HTTPS.');
  B??=await import('/media.js');
  if(example)file=await sample('Customers.mp4','blob');
  job.name=example?'Customers.mp4':file.name;
  job.clip=URL.createObjectURL(file);
  job.input=input(file);
  const v=job.video=await job.input.getPrimaryVideoTrack();
  if(!v||!await v.canDecode())throw Error('Unsupported video. Try an H.264 MP4 or VP9 WebM.');
  if(v.displayWidth*v.displayHeight>9000000||Math.min(v.displayWidth,v.displayHeight)<32)
   throw Error('Choose a video between 32 pixels and 4K in size.');
  job.first=await v.getFirstTimestamp();
  const seconds=(await v.computeDuration())-job.first;
  if(!(seconds>0&&seconds<=120.001))throw Error('Choose a recording up to two minutes long.');
  const scale=Math.min(1,1920/Math.max(v.displayWidth,v.displayHeight),1080/Math.min(v.displayWidth,v.displayHeight));
  const even=x=>Math.max(2,Math.round(x*scale/2)*2);
  const w=even(v.displayWidth),h=even(v.displayHeight),count=Math.max(1,Math.round(seconds*24));
  const options={width:w,height:h,bitrate:6000000};
  const avc=await B.canEncodeVideo('avc',options);
  if(!avc&&!await B.canEncodeVideo('vp9',options))throw Error('No supported video encoder. Use desktop Chrome or Edge.');
  const audio=job.audio=await job.input.getPrimaryAudioTrack();
  // Remux compatible audio on browsers that have no AAC encoder.
  job.passthrough=audio?.codec===(avc?'aac':'opus');
  const keepAudio=job.passthrough||!!audio&&await audio.canDecode()&&await B.canEncodeAudio(avc?'aac':'opus',{
   numberOfChannels:audio.numberOfChannels,sampleRate:audio.sampleRate,bitrate:128000
  });
  const step=Math.ceil(count/16),thumbs=Math.ceil(count/step),strip=context(160*thumbs,90);
  const fit=Math.min(160/w,90/h),a=w*fit,b=h*fit;
  const meta={w,h,frames:count,fps:24,thumbs,audio:!!audio,keepAudio,format:avc?'MP4':'WebM'};
  const indices=Array.from({length:thumbs},(_,i)=>i*step);
  let k=0;
  for await(const [,image] of pictures(indices,Math.max(1,Math.round(a)),Math.max(1,Math.round(b)))){
   progress(3+10*k/thumbs,'Building timeline');
   strip.drawImage(image,160*k+++(160-a)/2,(90-b)/2,a,b);
  }
  job.strip=URL.createObjectURL(await new Promise(resolve=>strip.canvas.toBlob(resolve,'image/jpeg',.85)));
  job.meta=meta;
  if(example){
   job.tracks=await sample('Tracks.json','json');job.example=true;
  }else await scan({tracks:[],terms:[]});
 }
 async function scan({tracks,terms,detail,everyFrame}){
  if(terms.length>50||terms.some(t=>t.length>180))throw Error('Use up to 50 phrases, with 180 characters or fewer per phrase.');
  const meta=job.meta,step=everyFrame?1:detail?3:6,indices=frames(meta,step);
  const reader=RedactOCR.reader(terms,step<=3,check),found=[];
  let i=0;
  for await(const [n,canvas] of pictures(indices)){
   progress(14+84*i/indices.length,'Reading text · '+(++i)+' of '+indices.length);
   const hits=await reader(canvas);
   check();RedactOCR.append(found,hits,n,step,meta);
  }
  job.tracks=[...RedactOCR.finish(found,step,meta),...tracks.filter(t=>t.kind==='Manual')];
  job.terms=terms;
 }
 function audit(canvas,n,tracks,report){
  const boxes=tracks.filter(t=>visible(t,n)&&t.style==='solid').reverse(),seen=[];
  if(!boxes.length)return;
  const ctx=canvas.getContext('2d');
  let flagged=false;
  for(const t of boxes){
   const [x,y,w,h]=area(t,n),rgb=t.color.slice(1).match(/../g).map(k=>parseInt(k,16));
   let tested=false;
   if(w>6&&h>6){
    const data=ctx.getImageData(x,y,w,h).data;
    for(let i=3;i<h-3;i+=Math.max(1,Math.floor(h/9)))for(let j=3;j<w-3;j+=Math.max(1,Math.floor(w/18))){
     if(seen.some(([a,b,c,d])=>x+j>=a-3&&x+j<a+c+3&&y+i>=b-3&&y+i<b+d+3))continue;
     tested=true;
     if(rgb.some((v,k)=>Math.abs(v-data[(i*w+j)*4+k])>45))flagged=true;
    }
   }
   seen.push([x,y,w,h]);
   if(tested)report.solidFrameChecks++;else report.skippedInteriors++;
  }
  if(flagged)report.flaggedFrames.push(n);
 }
 async function verifyFile(blob,{tracks,terms,audio,verify}){
  const meta=job.meta,source=input(blob);
  const report={version:1,format:meta.format,framesDecoded:0,fps:24,solidFrameChecks:0,
   skippedInteriors:0,flaggedFrames:[],blurTracks:tracks.filter(t=>t.enabled&&t.style==='blur').length,
   masks:tracks.filter(t=>t.enabled).length,ocrSampleFrames:0,ocrFindings:[]};
  try{
   report.audioIncluded=!!await source.getPrimaryAudioTrack();
   if(report.audioIncluded!==!!audio)throw Error('The exported audio does not match your selection.');
   const sink=new B.CanvasSink(await source.getPrimaryVideoTrack(),{poolSize:2});
   const read=RedactOCR.reader(terms,verify==='all',check);
   for await(const {canvas,timestamp} of sink.canvases()){
    const n=report.framesDecoded++;
    if(Math.abs(timestamp-n/24)>.01)throw Error('The exported frames are out of sync.');
    progress(53+45*n/meta.frames,'Checking export · '+(n+1)+' of '+meta.frames);
    audit(canvas,n,tracks,report);
    if(verify&&(verify==='all'||n%6===0||n===meta.frames-1)){
     report.ocrSampleFrames++;
     const hits=await read(canvas);
     for(const hit of hits)report.ocrFindings.push({type:hit.kind,frame:n,box:hit.box});
    }
   }
   if(report.framesDecoded!==meta.frames)throw Error('Incomplete export. Try a shorter clip.');
   const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
   report.sha256=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
   return report;
  }finally{source.dispose()}
 }
 async function render(payload){
  const meta=job.meta,mp4=meta.format==='MP4',c=context(meta.w,meta.h);
  const output=new B.Output({format:mp4?new B.Mp4OutputFormat():new B.WebMOutputFormat(),target:new B.BufferTarget()});
  const video=new B.CanvasSource(c.canvas,{codec:mp4?'avc':'vp9',bitrate:6000000,keyFrameInterval:2});
  output.addVideoTrack(video,{frameRate:24});
  const sound=!payload.audio?null:job.passthrough?new B.EncodedAudioPacketSource(job.audio.codec):new B.AudioSampleSource({codec:mp4?'aac':'opus',bitrate:128000});
  if(sound)output.addAudioTrack(sound);
  async function encodeSound(){
   if(!sound)return;
   if(job.passthrough){
    const sink=new B.EncodedPacketSink(job.audio);
    const decoderConfig=await job.audio.getDecoderConfig();
    for await(const packet of sink.packets()){
     check();
     const timestamp=packet.timestamp-job.first;
     if(timestamp<0)continue;
     if(timestamp>=meta.frames/24)break;
     await sound.add(packet.clone({timestamp}),{decoderConfig});
    }
    sound.close();return;
   }
   const sink=new B.AudioSampleSink(job.audio);
   for await(const sample of sink.samples(job.first,job.first+meta.frames/24)){
    try{
     check();sample.setTimestamp(Math.max(0,sample.timestamp-job.first));await sound.add(sample);
    }finally{sample.close()}
   }
   sound.close();
  }
  async function encodeVideo(){
   for await(const [n,canvas] of pictures(frames(meta,1))){
    progress(2+50*n/meta.frames,'Rendering · '+(n+1)+' of '+meta.frames);
    c.drawImage(canvas,0,0);applyMasks(c,canvas,payload.tracks,n);
    await video.add(n/24,1/24);
   }
   video.close();
  }
  await output.start();
  try{
   await Promise.all([encodeVideo(),encodeSound()]);
   check();await output.finalize();
  }catch(e){await output.cancel().catch(()=>{});throw e}
  const blob=new Blob([output.target.buffer],{type:mp4?'video/mp4':'video/webm'});
  const report=await verifyFile(blob,payload);
  check();if(outputURL)URL.revokeObjectURL(outputURL);
  outputURL=URL.createObjectURL(blob);job.report=report;
 }
 // Normalized correlation on a low-resolution luminance grid. Track away
 // from the chosen frame in both directions, stopping at the first weak match.
 async function follow({tracks,id,frame}){
  const t=tracks.find(t=>t.id===id),meta=job.meta;
  const scale=Math.min(1,480/meta.w,300/meta.h);
  const w=Math.round(meta.w*scale),h=Math.round(meta.h*scale);
  const box=area(t,frame,false),[x,y,a,b]=box.map(v=>Math.round(v*scale));
  if(a<5||b<5)throw Error('Draw a larger box for motion tracking.');
  const indices=[frame],images=new Map();
  for(let n=t.start;n<=t.end;n+=3)if(n!==frame)indices.push(n);
  if(!indices.includes(t.end))indices.push(t.end);
  indices.sort((a,b)=>a-b);
  for await(const [n,canvas] of pictures(indices,w,h)){
   progress(3+32*images.size/indices.length,'Measuring motion');
   const data=canvas.getContext('2d').getImageData(0,0,w,h).data,gray=new Uint8Array(w*h);
   for(let i=0;i<gray.length;i++)gray[i]=(data[4*i]+2*data[4*i+1]+data[4*i+2])>>2;
   images.set(n,gray);
  }
  const X=Math.min(x,w-a),Y=Math.min(y,h-b),offsets=[];
  for(let v=0;v<b;v+=Math.max(1,Math.floor(b/14)))
   for(let u=0;u<a;u+=Math.max(1,Math.floor(a/24)))offsets.push(v*w+u);
  let ref=offsets.map(i=>images.get(frame)[Y*w+X+i]);
  const mean=ref.reduce((l,r)=>l+r,0)/ref.length;
  ref=ref.map(p=>p-mean);
  const norm=Math.sqrt(ref.reduce((s,v)=>s+v*v,0));
  if(norm/Math.sqrt(ref.length)<9)throw Error('Choose visible text or a region with distinct edges.');
  const points=[[frame,...box]];
  let gaps=0;
  for(const dir of [1,-1]){
   let cx=X,cy=Y;
   for(const n of indices.filter(n=>(n-frame)*dir>0).sort((l,r)=>dir*(l-r))){
    if(points.length%5===0)await wait(0);
    progress(36+61*points.length/indices.length,'Tracking selected region');
    const gray=images.get(n);
    let best=-Infinity,bx=cx,by=cy;
    for(const [radius,stride] of [[20,2],[2,1]]){
     const x0=bx,y0=by;
     for(let j=Math.max(0,y0-radius);j<=Math.min(h-b,y0+radius);j+=stride){
      for(let i=Math.max(0,x0-radius);i<=Math.min(w-a,x0+radius);i+=stride){
       let sum=0,sum2=0,dot=0;
       for(let k=0;k<offsets.length;k++){
        const p=gray[j*w+i+offsets[k]];
        sum+=p;sum2+=p*p;dot+=p*ref[k];
       }
       const score=dot/(norm*Math.sqrt(Math.max(0,sum2-sum*sum/ref.length))+.0001)-.002*Math.hypot(i-cx,j-cy);
       if(score>best){best=score;bx=i;by=j}
      }
     }
    }
    if(best<.46){gaps++;break}
    cx=bx;cy=by;
    points.push([n,clamp(Math.round(cx/scale),0,meta.w-box[2]),clamp(Math.round(cy/scale),0,meta.h-box[3]),box[2],box[3]]);
   }
  }
  if(points.length<2)throw Error('No reliable motion found. Choose a clearer area or add keyframes.');
  points.sort((l,r)=>l[0]-r[0]);
  Object.assign(t,{points,gaps,start:points[0][0],end:points.at(-1)[0]});
  job.tracks=tracks;
 }
 function dispose(){
  for(const url of [job?.strip,job?.clip,outputURL])if(url)URL.revokeObjectURL(url);
  job?.input?.dispose();RedactOCR.close();outputURL=undefined;job=null;
 }
 function run(task){
  Object.assign(job,{status:'working',message:'Preparing',progress:0,cancelled:false});
  Promise.resolve().then(task).then(()=>{
   check();job.status='ready';
  }).catch(error=>{
   job.status='error';job.message=job.cancelled?'Cancelled':error.message||'Could not process the video.';
  }).finally(()=>RedactOCR.close());
 }
 async function request(path,body){
  if(path==='session')return {key:'browser'};
  if(path==='example'||path==='upload'){
   dispose();job={id:crypto.randomUUID(),tracks:[],terms:[]};
   run(()=>open(body,path==='example'));return {id:job.id};
  }
  const [id,action]=path.split('/');
  if(!job||id!==job.id)throw Error('Recording closed.');
  if(action==='status'){
   const {status,message,progress}=job;
   if(status==='working')return {status,message,progress};
   const {name,meta,tracks,terms,strip,clip,example,report}=job;
   return structuredClone({id,status,message,name,meta,tracks,terms,strip,clip,example,report});
  }
  if(action==='cancel'){job.cancelled=true;return}
  if(action==='delete'){dispose();return}
  if(job.status==='working')throw Error('Wait for the current task to finish.');
  const payload=structuredClone(body);
  if(action==='save'){job.tracks=payload.tracks;job.terms=payload.terms;return}
  const task={scan,track:follow,export:render}[action];
  if(!task)throw Error('Unknown editor action.');
  run(()=>task(payload));
 }
 return {request,get outputURL(){return outputURL}};
})();
