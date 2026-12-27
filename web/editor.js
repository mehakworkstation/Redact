'use strict'
const video=$('source'), canvas=$('display'), ctx=canvas.getContext('2d',{alpha:false});
const film=$('film'), thumbs=new Image(), stage=$('stage'), screenEl=$('screen');
let project='',m,tracks=[],terms=[],selection=null,frame=0,tab='auto',expanded='',busy=false,drawMode=false;
let past=[],future=[],drag=null,outline=null,original=false,pan=[0,0],saveTimer,saveQueue=Promise.resolve(),dirty=false;
const groupNames={Email:'Emails',Phone:'Phone numbers',Custom:'Custom text',Manual:'Manual'};
const selected=()=>tracks.find(t=>t.id===selection);
const visible=(t,n)=>t.enabled&&t.start<=n&&t.end>=n;
const last=()=>m.frames-1;
const sec=n=>Math.round(n/m.fps*100)/100;
function clock(n){
 const t=Math.round(n/m.fps*100);
 return [Math.floor(t/6000),Math.floor(t/100)%60,t%100].map(v=>('0'+v).slice(-2)).join(':').replace(/:(\d\d)$/,'.$1')
}
function controls(){
 $('undo').disabled=!past.length;$('redo').disabled=!future.length;
 $('review').disabled=!tracks.length;$('export').disabled=!tracks.some(t=>t.enabled);
 $('deleteMask').disabled=!selected();
 show('reviewPane',!!m&&tab!=='media'&&tracks.length>0);
 for(const id of ['auto','manual','shorter','timelineZoom','longer','prev','play','next','original','less','more','zoom','full'])$(id).disabled=!m;
 frameControls()
}
function frameControls(){
 if(!m)return;
 $('prev').disabled=frame===0;$('next').disabled=frame===last();
 const t=selected();
 if(t){
  $('backKey').disabled=t.points[0][0]>=frame;
  $('nextKey').disabled=t.points.at(-1)[0]<=frame
 }
}
function snapshot(){return JSON.stringify({tracks,terms,selection})}
function remember(s=snapshot()){
 past.push(s);if(past.length>45)past.shift();future=[];controls()
}
function save(){
 clearTimeout(saveTimer);
 if(!project||!m||!dirty)return;
 const id=project,payload=structuredClone({tracks,terms});dirty=false;
 saveQueue=saveQueue.then(()=>api(id+'/save',payload)).catch(e=>{dirty=true;toast('Could not save edits. '+e.message)})
}
function changed(redraw=true){
 dirty=true;clearTimeout(saveTimer);saveTimer=setTimeout(save,350);controls();paint();
 if(redraw){inspector();timeline()}else paintFilm()
}
function undoRedo(from,to){
 if(!from.length)return;
 video.pause();to.push(snapshot());const s=JSON.parse(from.pop());tracks=s.tracks;terms=s.terms;selection=s.selection;
 switchTab(selected()?.kind==='Manual'?'manual':'auto');changed()
}
click('undo',()=>undoRedo(past,future));click('redo',()=>undoRedo(future,past));
function area(t,n,pad=true){
 const a=t.points;
 let l=0,h=a.length;
 while(l<h){let mid=(l+h)>>1;if(a[mid][0]<=n)l=mid+1;else h=mid}
 const left=a[Math.max(0,l-1)],right=a[Math.min(l,a.length-1)];
 const u=(n-left[0])/(right[0]-left[0]||1);
 let [x,y,w,hgt]=left.slice(1).map((v,i)=>Math.round(v+u*(right[i+1]-v)));
 const p=pad?t.pad:0;
 const X=Math.max(0,x-p),Y=Math.max(0,y-p);
 return [X,Y,Math.min(m.w,x+w+p)-X,Math.min(m.h,y+hgt+p)-Y]
}
function highlight(box,tag){
 show('selection',!!box);
 if(!box)return;
 const [x,y,w,h]=box;
 Object.assign($('selection').style,{left:x/m.w*100+'%',top:y/m.h*100+'%',width:w/m.w*100+'%',height:h/m.h*100+'%'});
 $('tag').style.top=y/m.h*screenEl.clientHeight<27?'100%':'-26px';set('tag',tag)
}
function applyMasks(ctx,video,tracks,frame){
   for(const kind of ['blur','solid'])for(const t of tracks){
    if(!visible(t,frame)||t.style!==kind)continue;
    const b=area(t,frame);
    if(kind==='solid'){ctx.fillStyle=t.color;ctx.fillRect(...b)}
    else{
     ctx.save();ctx.beginPath();ctx.rect(...b);ctx.clip();ctx.filter='blur(14px)';
     const [x,y,w,h]=b,sx=(video.videoWidth||video.width)/m.w,sy=(video.videoHeight||video.height)/m.h;
     ctx.drawImage(video,(x-32)*sx,(y-32)*sy,(w+64)*sx,(h+64)*sy,x-32,y-32,w+64,h+64);ctx.restore()
    }
   }
}
function paint(){
 if(!m)return;
 if(video.readyState>=2&&!video.seeking){
  ctx.drawImage(video,0,0,m.w,m.h);
  if(!original)applyMasks(ctx,video,tracks,frame);
 }
 const s=selected();
 highlight(!original&&video.paused?(outline||(s&&visible(s,frame)?area(s,frame):null)):null,outline?'Manual':s?.kind||'');
 set('timecode',clock(frame));$('needle').style.left=100*frame/Math.max(1,last())+'%';
 frameControls();
 if(!video.paused||video.seeking){
  const win=$('trackWindow'),pos=frame/Math.max(1,last())*$('lanes').clientWidth;
  if(pos<win.scrollLeft||pos>win.scrollLeft+win.clientWidth-$('labels').clientWidth-10)win.scrollLeft=Math.max(0,pos-50)
 }
}
function layout(){
 if(!m)return;
 const sw=stage.clientWidth,sh=stage.clientHeight;
 const scale=Math.min((sw-18)/m.w,(sh-18)/m.h)*Number($('zoom').value)/100;
 const width=m.w*scale,height=m.h*scale;
 const dx=Math.max(0,(width-sw)/2),dy=Math.max(0,(height-sh)/2);
 pan=[clamp(pan[0],-dx,dx),clamp(pan[1],-dy,dy)];
 Object.assign(screenEl.style,{width:width+'px',height:height+'px',transform:'translate('+pan[0]+'px,'+pan[1]+'px)'});
 paint()
}
new ResizeObserver(()=>{layout();paintFilm()}).observe(stage);
function seek(n,pause=true){
 if(!m||!Number.isFinite(n))return;
 if(pause)video.pause();frame=clamp(Math.round(n),0,last());
 video.currentTime=(frame+.1)/m.fps;paint()
}
function playPause(){
 if(!m)return;
 setDraw(false);
 if(video.paused){if(frame>=last())seek(0);video.play().catch(()=>toast('Could not play this video.'))}
 else video.pause()
}
function videoTick(now,data){
 if(m&&!video.paused&&!video.seeking){frame=clamp(Math.round((data?data.mediaTime:video.currentTime)*m.fps),0,last());paint()}
 if(video.requestVideoFrameCallback)video.requestVideoFrameCallback(videoTick);else requestAnimationFrame(videoTick)
}
videoTick();
video.onplay=()=>{$('play').innerHTML=icon('pause');paint()};
video.onpause=()=>{$('play').innerHTML=icon('play');paint()};
video.onseeked=paint;video.onloadeddata=paint;
video.onended=()=>{frame=last();paint()};
video.onerror=()=>{if(video.getAttribute('src'))toast('Playback failed. Open Redact in a browser with H.264 support.')};
click('play',playPause);click('prev',()=>seek(frame-1));click('next',()=>seek(frame+1));
function compare(on){if(!m||on===original)return;original=on;show('originalFlag',on);paint()}
$('original').onpointerdown=e=>{e.preventDefault();compare(true)};
window.addEventListener('pointerup',()=>compare(false));window.addEventListener('blur',()=>compare(false));
window.addEventListener('pointercancel',()=>compare(false));
click('mute',()=>{video.muted=!video.muted;$('mute').innerHTML=icon(video.muted?'quiet':'sound')});
$('zoom').oninput=layout;
for(const [id,delta] of [['more',20],['less',-20]])click(id,()=>{$('zoom').value=Number($('zoom').value)+delta;layout()});
click('full',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $('viewer').requestFullscreen()}catch{toast('Fullscreen is unavailable in this browser.')}});
function pick(id,go=true){
 selection=id;const s=selected();setDraw(false);
 if(s){expanded=s.kind;tab=s.kind==='Manual'?'manual':'auto';if(go)seek(clamp(s.start===0?0:s.points[Math.min(2,s.points.length-1)][0],s.start,s.end))}
 inspector();paint()
}
function label(t){
 const i=tracks.filter(k=>k.kind===t.kind).indexOf(t)+1;
 return t.kind+' '+String(i).padStart(2,'0')
}
function list(kind,parent){
 for(const t of tracks.filter(t=>t.kind===kind)){
  const wrap=document.createElement('div'),li=document.createElement('button'),eye=document.createElement('button');
  wrap.className='entry'+(t.id===selection?' chosen':'')+(t.enabled?'':' off');
  li.className='listitem';
  const warn=t.gaps||t.confidence<65;
  li.innerHTML='<small>'+clock(t.start).slice(1)+' – '+clock(t.end+1).slice(1)+'</small><span>'+label(t)+(warn?' ⚠':'')+'</span>';
  li.title=label(t)+(warn?' · Review this match':'');
  li.onclick=()=>pick(t.id);
  eye.className='icon';eye.innerHTML=icon(t.enabled?'eye':'off');
  eye.title=(t.enabled?'Disable ':'Enable ')+label(t);eye.setAttribute('aria-label',eye.title);
  eye.onclick=()=>{remember();t.enabled=!t.enabled;changed()};
  wrap.append(li,eye);parent.append(wrap)
 }
}
function inspector(){
 const t=selected();
 for(const id of ['media','auto','manual'])$(id).classList.toggle('on',tab===id);
 show('mediaPane',tab==='media');show('detected',tab==='auto');show('manualPane',tab==='manual');
 const pane=$('categories');pane.replaceChildren();
 for(const kind of ['Email','Phone','Custom']){
  const group=tracks.filter(k=>k.kind===kind);
  if(kind==='Custom'&&!group.length)continue;
  const row=document.createElement('button');row.className='row'+(expanded===kind?' opened':'');
  row.innerHTML=icon('right')+groupNames[kind]+'<span class="spacer"></span>'+group.length;
  row.setAttribute('aria-expanded',expanded===kind);
  row.onclick=()=>{if(!group.length)return toast('No '+groupNames[kind].toLowerCase()+' found. Use Rescan video or draw a mask.');expanded=expanded===kind?'':kind;inspector()};
  pane.append(row);if(expanded===kind)list(kind,pane)
 }
 $('manList').replaceChildren();list('Manual',$('manList'));
 $('custom').innerHTML=icon('plus')+(terms.length?'Edit search phrases':'Custom text');
 show('settings',!!t);show('noPick',!t);show('toggle',!!t);
 set('maskName',t?label(t):'Inspector');
 set('noPickText',!m?'Open a recording to start editing.':tab==='manual'?'Draw a box on the video to create a mask.':'Choose a mask to adjust its style, timing and motion.');
 document.querySelectorAll('.lane button').forEach(b=>b.classList.toggle('active',!!t&&t.enabled&&b.dataset.kind===t.kind&&t.start>=Number(b.dataset.start)&&t.end<=Number(b.dataset.end)));
 controls();
 if(!t)return;
 $('solid').classList.toggle('on',t.style==='solid');$('blur').classList.toggle('on',t.style==='blur');
 show('colors',t.style==='solid');show('blurNote',t.style==='blur');$('color').value=t.color;set('hex',t.color);
 $('pad').value=t.pad;set('px',t.pad+' px');
 $('start').value=sec(t.start);$('end').value=sec(t.end+1);
 $('end').max=$('start').max=sec(m.frames);
 set('keycount',t.points.length+' keyframe'+(t.points.length===1?'':'s')+(t.gaps?' · Check motion gaps':''));
 $('toggle').innerHTML=icon(t.enabled?'eye':'off');
 $('toggle').title=t.enabled?'Disable selected mask':'Enable selected mask';
 $('toggle').setAttribute('aria-label',$('toggle').title);
 $('freeze').disabled=t.points.length===1;$('follow').disabled=!t.enabled;
}
function switchTab(mode){
 tab=mode;setDraw(false);
 if(mode!=='media'){
  if(!selected()||(selected().kind==='Manual')!==(mode==='manual'))selection=tracks.find(t=>(t.kind==='Manual')===(mode==='manual'))?.id;
  expanded=selected()?.kind||''
 }
 $('scroll').scrollTop=0;inspector();paint()
}
for(const id of ['media','auto','manual'])click(id,()=>switchTab(id));
function motionTab(on){
 $('maskTab').classList.toggle('on',!on);$('motionTab').classList.toggle('on',on);
 show('stylePane',!on);show('motionPane',on);show('trackNote',on);$('props').scrollTop=0
}
click('maskTab',()=>motionTab(false));click('motionTab',()=>motionTab(true));
click('backKey',()=>seek(selected().points.filter(k=>k[0]<frame).at(-1)[0]));
click('nextKey',()=>seek(selected().points.find(k=>k[0]>frame)[0]));
function mutate(fn){const t=selected();if(!t)return;remember();fn(t);changed()}
for(const style of ['solid','blur'])click(style,()=>mutate(t=>t.style=style));
for(const key of ['pad','color']){
 let before=null;
 $(key).oninput=()=>{
  if(!selected())return;
  if(!before)before=snapshot();
  selected()[key]=key==='pad'?Number($(key).value):$(key).value;
  set('px',selected().pad+' px');set('hex',selected().color);paint()
 };
 $(key).onchange=()=>{if(before){remember(before);before=null;changed(false)}}
}
click('toggle',()=>mutate(t=>t.enabled=!t.enabled));
click('deleteMask',()=>mutate(t=>{tracks=tracks.filter(x=>x!==t);selection=tracks.find(x=>x.kind===t.kind)?.id||tracks[0]?.id;tab=selected()?.kind==='Manual'?'manual':'auto';expanded=selected()?.kind||''}));
click('review',()=>{
 let n=(tracks.findIndex(t=>t.id===selection)+1)%tracks.length;
 pick(tracks[n].id);toast(tracks[n].kind+' · Mask '+(n+1)+' of '+tracks.length+(tracks[n].enabled?'':' · Disabled'))
});
function timing(key,n){if(!Number.isFinite(n))return inspector();mutate(t=>{t[key]=key==='start'?clamp(n,0,t.end):clamp(n,t.start,last());seek(t[key])})}
$('start').onchange=()=>timing('start',Math.round($('start').valueAsNumber*m.fps));
$('end').onchange=()=>timing('end',Math.round($('end').valueAsNumber*m.fps)-1);
click('setStart',()=>timing('start',frame));click('setEnd',()=>timing('end',frame));
click('freeze',()=>mutate(t=>{t.points=[[frame,...area(t,frame,false)]];t.gaps=0}));
click('follow',()=>{
 if(!selected()||!visible(selected(),frame))return toast('Move to a frame where the selected mask is visible.');
 video.pause();operate('track',{tracks,terms,id:selection,frame})
});
function setDraw(on){
 drawMode=on;show('hint',on);set('hint','Draw a box on the video · Esc to cancel');set('draw',on?'Cancel drawing':'Draw mask');
 screenEl.style.cursor=on?'crosshair':'default'
}
click('draw',()=>{video.pause();setDraw(!drawMode)});
function point(e){
 const r=canvas.getBoundingClientRect();
 return [clamp(Math.round((e.clientX-r.left)/r.width*m.w),0,m.w-1),clamp(Math.round((e.clientY-r.top)/r.height*m.h),0,m.h-1)]
}
function hit(x,y){
 const ordered=[selected(),...tracks.slice().reverse()];
 for(const t of ordered){
  if(!t||!visible(t,frame))continue;
  const [a,b,w,h]=area(t,frame),r=Math.min(14,m.w/canvas.clientWidth*8);
  const edgeX=Math.abs(x-a)<r?'w':Math.abs(x-a-w)<r?'e':'';
  const edgeY=Math.abs(y-b)<r?'n':Math.abs(y-b-h)<r?'s':'';
  if(t===selected()&&edgeX&&edgeY)return [t,edgeY+edgeX];
  if(x>=a&&x<=a+w&&y>=b&&y<=b+h)return [t,'move']
 }
 return []
}
screenEl.onpointerdown=e=>{
 if(e.button!==0||!m)return;
 const [x,y]=point(e),[t,how]=hit(x,y);
 video.pause();screenEl.setPointerCapture(e.pointerId);
 if(drawMode){drag={mode:'draw',x,y};return}
 if(t&&!e.shiftKey){pick(t.id,false);drag={mode:how,x,y,t,b:area(t,frame,false),before:snapshot()};return}
 drag={mode:'pan',x:e.clientX,y:e.clientY,p:[...pan]}
};
screenEl.onpointermove=e=>{
 const [x,y]=point(e);
 if(!drag){let [,mode]=hit(x,y);screenEl.style.cursor=drawMode?'crosshair':mode?(mode==='move'?'move':mode+'-resize'):$('zoom').value>100?'grab':'default';return}
 const d=drag;
 if(d.mode==='pan'){pan=[d.p[0]+e.clientX-d.x,d.p[1]+e.clientY-d.y];layout();return}
 if(d.mode==='draw'){outline=[Math.min(x,d.x),Math.min(y,d.y),Math.abs(x-d.x),Math.abs(y-d.y)];paint();return}
 const [a,b,w,h]=d.b,dx=x-d.x,dy=y-d.y;
 let X=a,Y=b,R=a+w,B=b+h;
 if(d.mode==='move'){X=clamp(a+dx,0,m.w-w);Y=clamp(b+dy,0,m.h-h);R=X+w;B=Y+h}
 else{
  if(d.mode.includes('e'))R=clamp(R+dx,X+3,m.w);else X=clamp(X+dx,0,R-3);
  if(d.mode.includes('s'))B=clamp(B+dy,Y+3,m.h);else Y=clamp(Y+dy,0,B-3)
 }
 d.t.points=d.t.points.filter(k=>k[0]!==frame);d.t.points.push([frame,X,Y,R-X,B-Y]);d.t.points.sort((a,b)=>a[0]-b[0]);paint()
};
screenEl.onpointerup=screenEl.onpointercancel=()=>{
 if(!drag)return;
 const d=drag;drag=null;
 if(d.mode==='draw'){
  const box=outline;outline=null;
  if(!box||Math.min(box[2],box[3])<4){paint();return toast('Draw a larger box.')}
  remember();selection=crypto.randomUUID();tracks.push({id:selection,kind:'Manual',style:'solid',enabled:true,color:'#080808',pad:0,start:frame,end:last(),points:[[frame,...box]]});
  setDraw(false);changed();toast('Mask added from this frame to the end.')
 }else if(d.before&&d.before!==snapshot()){remember(d.before);changed()}
};
function paintFilm(){
 if(!m||!thumbs.complete||!thumbs.naturalWidth||!film.clientWidth)return;
 film.width=Math.min(15000,film.clientWidth);film.height=film.clientHeight-6;
 const c=film.getContext('2d'),count=Math.ceil(film.width/(film.height*1.78)),w=film.width/count;
 for(let i=0;i<count;i++){
  const k=Math.floor(i/count*m.thumbs),n=Math.min(last(),k*Math.ceil(m.frames/16));
  c.drawImage(thumbs,160*k,0,160,90,i*w,0,w-1,film.height);
  const fit=Math.min(160/m.w,90/m.h),sx=fit*(w-1)/160,sy=fit*film.height/90;
  for(const t of tracks)if(visible(t,n)){
   const [x,y,a,b]=area(t,n);c.fillStyle=t.style==='solid'?t.color:'#16161a';
   c.fillRect(i*w+(w-1-sx*m.w)/2+x*sx,(film.height-sy*m.h)/2+y*sy,a*sx,b*sy)
  }
 }
 const cover=$('poster').getContext('2d');
 cover.drawImage(film,0,0,w-1,film.height,0,0,320,180)
}
thumbs.onload=paintFilm;
function timeline(){
 const r=$('ruler'),names=$('laneNames'),rows=$('rows');
 r.replaceChildren();names.replaceChildren();rows.replaceChildren();
 const duration=m.frames/m.fps;
 const spacing=[.1,.25,.5,1,2,5,10,15,30,60].find(x=>duration/x<=Math.max(3,r.clientWidth/80));
 for(let s=0;s<duration;s+=spacing){
  const label=document.createElement('span');label.textContent=clock(s*m.fps).slice(1).replace(/\.00$/,'');label.style.left=100*s/duration+'%';r.append(label)
 }
 for(const kind of ['Email','Phone','Custom','Manual']){
  const all=tracks.filter(t=>t.kind===kind);if(!all.length)continue;
  const group=all.filter(t=>t.enabled).sort((a,b)=>a.start-b.start);

  const lane=document.createElement('div');lane.className='lane';
  const title=document.createElement('button');title.className='name';title.innerHTML=icon(group.length?'eye':'off')+(kind==='Phone'?'Phones':kind==='Custom'?'Custom':groupNames[kind]);
  title.title=(group.length?'Disable all ':'Enable all ')+groupNames[kind];
  title.onclick=()=>{remember();all.forEach(t=>t.enabled=!group.length);changed()};names.append(title);
  const spans=[];
  for(const t of group){
   const tail=spans.at(-1);
   if(tail&&tail.end>=t.start-1)tail.end=Math.max(tail.end,t.end);
   else spans.push({...t})
  }
  for(const t of spans){
   const segment=document.createElement('button');
   segment.style.setProperty('--fill',({Email:'#f8a27b',Phone:'#9ca5b6',Manual:'#8ecfca',Custom:'#bdabef'})[kind]);
   Object.assign(segment.dataset,{kind,start:t.start,end:t.end});
   const current=selected();segment.classList.toggle('active',!!current&&current.enabled&&current.kind===kind&&current.start>=t.start&&current.end<=t.end);
   segment.title=kind+' · '+clock(t.start)+' – '+clock(t.end+1);segment.setAttribute('aria-label',segment.title);
   segment.style.left=100*t.start/m.frames+'%';segment.style.width=100*(t.end-t.start+1)/m.frames+'%';
   segment.onclick=e=>{const item=e.detail===0?t:group.find(x=>visible(x,frame))||t;pick(item.id,e.detail===0)};
   lane.append(segment)
  }
  rows.append(lane)
 }
 paintFilm()
}
function scaleTimeline(value){
 const win=$('trackWindow'),slider=$('timelineZoom');
 slider.value=value;
 $('tracks').style.width='calc('+slider.value*100+'% - '+(Number(slider.value)-1)*($('labels').clientWidth+16)+'px)';
 if(m){
  timeline();win.scrollLeft=frame/Math.max(1,last())*$('lanes').clientWidth-(win.clientWidth-$('labels').clientWidth)/2
 }
}
$('timelineZoom').oninput=e=>scaleTimeline(e.target.value);
click('shorter',()=>scaleTimeline(Number($('timelineZoom').value)-.5));
click('longer',()=>scaleTimeline(Number($('timelineZoom').value)+.5));
function scrub(e){
 if(!m)return;
 const r=$('lanes').getBoundingClientRect();seek((e.clientX-r.left)/r.width*last())
}
$('lanes').onpointerdown=e=>{e.target.setPointerCapture(e.pointerId);scrub(e)};
$('lanes').onpointermove=e=>{if(e.target.hasPointerCapture(e.pointerId))scrub(e)};
window.addEventListener('resize',()=>{if(m)timeline()});
function editor(data){
 project=data.id;m=data.meta;tracks=data.tracks;terms=data.terms;frame=0;selection=tracks[0]?.id;pan=[0,0];$('zoom').value=100;
 if(!window.RedactBrowser)sessionStorage.setItem('redactProject',project);
 history.replaceState(null,'','/editor');
 set('filename',data.name);set('duration',clock(m.frames));
 for(const id of ['screen','fileInfo','playerStatus','needle'])show(id);
 set('clipName',data.name);set('specs',m.w+' × '+m.h+' · '+m.fps+' fps · '+clock(m.frames));
 set('workspaceLabel','Close recording');set('fileNote',window.RedactBrowser?'Download your export before closing or refreshing this tab.':'Download your export before closing this recording.');
 show('empty',false);show('mute',m.audio);
 video.muted=false;$('mute').innerHTML=icon('sound');
 canvas.width=m.w;canvas.height=m.h;
 video.src=data.clip||'/api/'+project+'/clip.mp4';thumbs.src=data.strip||'/api/'+project+'/strip.jpg';
 motionTab(false);past=[];future=[];expanded='';switchTab(selected()?.kind==='Manual'?'manual':'auto');scaleTimeline(1);layout();
 if(data.example)toast('Opened the saved sample scan. Use Rescan video to run detection again.');
 else if(!tracks.length)toast('No matches. Try Rescan video or draw a manual mask. Review before sharing.')
}
function showImport(){
 clearTimeout(saveTimer);dirty=false;if(!window.RedactBrowser)sessionStorage.removeItem('redactProject');
 video.pause();original=false;show('originalFlag',false);m=null;tracks=[];project='';video.removeAttribute('src');video.load();ctx.clearRect(0,0,canvas.width,canvas.height);
 for(const id of ['screen','fileInfo','playerStatus','needle','mute','selection'])show(id,false);
 for(const id of ['ruler','laneNames','rows'])$(id).replaceChildren();
 film.width=1;thumbs.removeAttribute('src');
 selection=null;terms=[];past=[];future=[];frame=0;
 set('filename','New recording');set('workspaceLabel','Import video');set('fileNote',window.RedactBrowser?'MP4 or WebM · Up to 2 minutes and 200 MB. Use desktop Chrome or Edge.':'MP4, MOV, WebM, MKV or AVI · Up to 2 minutes and 200 MB.');
 set('timecode','00:00.00');set('duration','00:00.00');switchTab('media');scaleTimeline(1);
 show('empty');history.replaceState(null,'','/editor')
}
async function clearProject(){
 clearTimeout(saveTimer);await saveQueue;
 if(project)await api(project+'/delete',{}).catch(()=>toast('Could not confirm cleanup. Stop the local server to clear temporary files.'));
 showImport()
}
async function processState(id){
 while(true){
  const d=await api(id+'/status');
  if(d.status!=='working')return d;
  $('progress').value=d.progress;
  set('step',d.message+' · '+d.progress+'%');await wait(325)
 }
}
async function operate(op,payload={}){
 if(busy)return;
 busy=true;video.pause();setDraw(false);
 const importing=['example','upload','resume'].includes(op);
 const title=importing?'Opening recording':op==='export'?'Exporting video':op==='track'?'Following motion':'Scanning recording';
 modal(title,'<p id="step">Preparing local workspace…</p><progress id="progress" max="100"></progress><div class="foot"><button class="outline" id="cancelJob">Cancel</button></div>');
 $('cancelJob').disabled=true;
 try{
  save();await saveQueue;
  if(op==='upload'||op==='example'){
   project=(await api(op,payload,op==='upload'?{'X-Name':encodeURIComponent(payload.name)}:{})).id;
   if(!window.RedactBrowser)sessionStorage.setItem('redactProject',project);
   history.replaceState(null,'','/editor')
  }else if(op!=='resume')await api(project+'/'+op,payload);
  $('cancelJob').disabled=false;
  click('cancelJob',async()=>{$('cancelJob').disabled=true;set('cancelJob','Cancelling…');await api(project+'/cancel',{}).catch(()=>{})});
  const d=await processState(project);
  $('modal').close();
  if(d.status==='error'){
   if(importing&&d.meta&&d.message!=='Cancelled'){editor(d);toast(d.message+' Manual masks are available.');return}
   throw Error(d.message)
  }
  if(importing){editor(d);if(op==='resume'&&d.report)result(d.report);}
  else if(op==='export')result(d.report);
  else{
   remember();tracks=d.tracks;terms=d.terms;
   if(op==='scan'){
    selection=(tracks.find(t=>t.kind==='Custom')||tracks[0])?.id;
    switchTab(selected()?.kind==='Manual'?'manual':'auto');
    const count=tracks.filter(t=>t.kind!=='Manual').length;
    toast('Found '+count+' text track'+(count===1?'':'s')+'. Review before sharing.')
   }else toast(selected()?.gaps?'Tracking stopped at a weak match. Check the mask range.':'Tracking finished. Preview the motion.');
   changed()
  }
 }catch(e){
  if(importing){
   if(op==='resume')showImport();else await clearProject();
  }
  modal(e.message==='Cancelled'?'Cancelled':'Could not finish','<p>'+esc(e.message)+'</p>',[['Close']])
 }finally{busy=false}
}
$('modal').oncancel=e=>{if(busy)e.preventDefault()};
function scanDialog(custom){
 video.pause();
 const field=custom?'<p>Add a name, reference or phrase per line. Matching ignores capitalization.</p><textarea id="terms" rows="4" placeholder="Nora Ellis" aria-label="Custom phrases"></textarea>':'<p>Look for email addresses and phone numbers again, including small text in message headers. Existing search phrases will also be checked.</p>';
 modal(custom?'Find custom text':'Rescan video',field+
 '<label for="density">Scan frequency</label><select id="density"><option value="fast">Standard · 4 frames per second</option><option value="detail">Detailed · 8 frames per second</option><option value="all">Every frame · 24 per second</option></select>'+
 '<p>Every frame is slow. Use it for brief details in short clips. A new scan replaces automatic masks and keeps manual masks. You can undo it.</p>',
 [['Cancel'],['Scan video',()=>{
  const density=$('density').value;
  const phrases=custom?$('terms').value.split(/\n/).map(x=>x.trim()).filter(Boolean):terms;
  operate('scan',{tracks,terms:phrases,detail:density==='detail',everyFrame:density==='all'})
 },'primary']]);
 $('density').value=custom?'fast':'detail';
 if(custom){$('terms').value=terms.join('\n');$('terms').focus()}
}
click('custom',()=>scanDialog(true));
click('rescan',()=>scanDialog(false));
click('export',()=>{
 video.pause();
 const blur=tracks.some(t=>t.enabled&&t.style==='blur');
 const gaps=tracks.filter(t=>t.enabled&&(t.gaps||t.confidence<65)).length;
 const format=m.format||'MP4';
 modal('Export video','<p>'+format+' &nbsp;·&nbsp; '+m.w+' × '+m.h+' &nbsp;·&nbsp; 24 fps &nbsp;·&nbsp; '+tracks.filter(t=>t.enabled).length+' masks</p>'+
 (blur?'<p>Blur can leave information readable. Use solid masks for sensitive data.</p>':'')+
 (gaps?'<p>'+gaps+' tracks have weak matches or gaps. Check their timing.</p>':'')+
 (m.audio&&m.keepAudio!==false?'<label><input type="checkbox" id="audio">Keep original audio (not redacted)</label>':m.audio?'<p>This browser can only export this clip without audio.</p>':'')+
 '<label for="verify">Scan exported text again</label><select id="verify"><option value="sample">Sample 4 frames per second</option><option value="all">Every frame · slowest</option><option value="off">Skip text scan</option></select><p>Each frame is decoded and checked inside solid masks. Text recognition can miss details. Review the final video yourself.</p>',
 [['Cancel'],['Render '+format,()=>operate('export',{tracks,terms,audio:!!$('audio')?.checked,verify:$('verify').value==='sample'?true:$('verify').value==='all'?'all':false}),'primary']])
});
function result(r){
 const findings=r.ocrFindings,flag=r.flaggedFrames;
 const first=Math.min(flag[0]??Infinity,findings[0]?.frame??Infinity);
 const markers=[...new Set([...flag,...findings.map(hit=>hit.frame)])].sort((a,b)=>a-b);
 const jumps=markers.length?'<div class="checks">'+markers.slice(0,14).map(n=>'<button data-frame="'+n+'" class="outline">'+clock(n)+'</button>').join('')+'</div><p>Choose a time to inspect it in the editor. The full list is in the report.</p>':'';
 const url=window.RedactBrowser?.outputURL||'/api/'+project+'/export.mp4?v='+r.sha256;
 modal(isFinite(first)?'Check this export':'Export ready',
 '<video controls playsinline src="'+url+'"></video><p>'+r.framesDecoded+' frames decoded · '+r.solidFrameChecks+' solid-mask checks · '+flag.length+' frames flagged.</p>'+
 (r.skippedInteriors?'<p>'+r.skippedInteriors+' tiny or overlapping mask interiors skipped.</p>':'')+
 (r.ocrSampleFrames?'<p>'+findings.length+' possible text matches in '+r.ocrSampleFrames+' sampled frames.</p>':'')+
 jumps+'<p>'+(r.audioIncluded?'Unredacted audio included. ':'Audio removed. ')+'Review before sharing.</p>'+
 '<div class="foot"><a id="reportLink" download="Redact-checks.json">Report</a><a class="btn primary" href="'+url+'" download="Redacted.'+(r.format||'MP4').toLowerCase()+'">Download '+(r.format||'MP4')+'</a></div>',
 [['Back to editor',()=>{if(isFinite(first))seek(first)}]]);
 $('dialogContent').querySelectorAll('[data-frame]').forEach(b=>b.onclick=()=>{$('modal').close();seek(Number(b.dataset.frame))});
 $('reportLink').href='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(r,null,2));
 $('modal').addEventListener('close',()=>{$('dialogContent').querySelector('video')?.pause()},{once:true})
}
function upload(file){
 if(!file)return;
 if(file.size>200*1024*1024||file.size===0)return toast('Choose a non-empty video up to 200 MB.');
 operate('upload',file)
}
click('choose',()=>$('file').click());$('file').onchange=()=>{upload($('file').files[0]);$('file').value=''};
click('example',()=>operate('example'));
click('workspace',()=>{
 if(!m)return $('file').click();
 video.pause();
 modal('Close this recording?','<p>This removes the local editing copy, current edits and working export. Download your video first. Your original file stays untouched.</p>',[['Keep editing'],['Close & delete',clearProject,'primary']])
});
window.ondragover=e=>{e.preventDefault();if(!m&&!busy)document.querySelector('.importCard').classList.add('drag')};
window.ondragleave=()=>document.querySelector('.importCard').classList.remove('drag');
window.ondrop=e=>{e.preventDefault();window.ondragleave();if(!m&&!busy)upload(e.dataTransfer.files[0]);else toast('Use Media → Close recording first.')};
window.onkeydown=e=>{
 if(!m||$('modal').open||/INPUT|TEXTAREA/.test(e.target.tagName))return;
 if(e.target.tagName==='BUTTON'&&e.key===' '&&e.target.matches(':focus-visible'))return;
 const key=e.key.toLowerCase();
 if(e.ctrlKey||e.metaKey){
  if(key==='z'||key==='y'){e.preventDefault();$(e.shiftKey||key==='y'?'redo':'undo').click()}return
 }
 if(key===' '){e.preventDefault();playPause()}
 if(key==='arrowleft'||key==='arrowright'){e.preventDefault();seek(frame+(key==='arrowleft'?-1:1)*(e.shiftKey?24:1))}
 if(key==='v')compare(true);
 if(key==='escape'){setDraw(false);selection=null;inspector();paint()}
 if(key==='delete'&&selected())$('deleteMask').click()
};
window.onkeyup=e=>{if(e.key.toLowerCase()==='v')compare(false)};
if(window.RedactBrowser)window.addEventListener('beforeunload',e=>{
 if(m||busy){e.preventDefault();e.returnValue=''}
});
window.addEventListener('pagehide',()=>{video.pause();if(dirty&&!busy)save()});
controls();
(async function init(){
 try{
  token=(await api('session')).key;
  const id=!window.RedactBrowser&&sessionStorage.getItem('redactProject');
  if(location.search.includes('example')){if(id){project=id;await operate('resume');if(!m){await operate('example');return}modal('Open example?', '<p>Keep this recording open or close and delete its working files to try the example.</p>', [['Keep editing'],['Close & try example',async()=>{await clearProject();await operate('example')},'primary']])}else await operate('example')}
  else if(id){project=id;await operate('resume')}
  else showImport()
 }catch(e){showImport();toast('Start the local Redact server first.')}
})();
