'use strict'
function theme(light){
 document.documentElement.classList.toggle('light',light);
 $('theme').innerHTML=icon(light?'moon':'sun');
 localStorage.setItem('redactLight',light?'1':'0')
}
theme(localStorage.getItem('redactLight')==='1');
click('theme',()=>theme(!document.documentElement.classList.contains('light')));
for(const size of [10,34,18,58,100,39,18,31,13,60,90,33,18,39,25,14]){
 const bar=document.createElement('i');bar.style.height=size+'%';document.querySelector('.pulse').append(bar)
}
// Both versions occupy one video frame so dragging the divider never introduces a time offset.
const sample=$('sample'),split=$('split').getContext('2d'),motion=sample.cloneNode(true),crop=$('crop').getContext('2d');
let positions=[],follow=true;
function frameOf(v){return clamp(Math.floor(v.currentTime*24+.001),0,119)}
function compareFrame(){
 const edge=Number($('divide').value)*12.8;
 $('compare').style.setProperty('--divide',$('divide').value+'%');
 if(sample.readyState<2)return;
 if(edge>0)split.drawImage(sample,0,0,edge,720,0,0,edge,720);
 if(edge<1280)split.drawImage(sample,1280+edge,0,1280-edge,720,edge,0,1280-edge,720);
 $('seekDemo').value=frameOf(sample);set('stamp',sample.currentTime.toFixed(2))
}
function motionFrame(){
 if(motion.readyState<2||!positions.length)return;
 const n=frameOf(motion);
 const [x1,y1,x2,y2]=positions[follow?n:0];
 crop.drawImage(motion,273,30,650,335,0,0,650,335);
 crop.fillStyle='#121214';crop.fillRect(x1-273,y1-30,x2-x1,y2-y1);
 crop.strokeStyle='#ff5500';crop.lineWidth=3;crop.strokeRect(x1-273,y1-30,x2-x1,y2-y1);
 $('scrub').value=n;set('frameNo','Frame '+n)
}
function move(v,n){v.pause();v.currentTime=(Number(n)+.1)/24}
function playback(v){v.play().catch(()=>toast('Use a browser with MP4 playback support.'))}
for(const [v,btn,slider,fn] of [[sample,'playDemo','seekDemo',compareFrame],[motion,'run','scrub',motionFrame]]){
 v.muted=true;v.onloadeddata=v.onseeked=fn;
 v.onerror=()=>toast('Could not load the sample recording.');
 let raf;
 function render(){fn();if(v===motion&&v.currentTime>=95/24)v.pause();if(!v.paused)raf=requestAnimationFrame(render)}
 v.onplay=()=>{$(btn).innerHTML=icon('pause');cancelAnimationFrame(raf);render()};
 v.onpause=()=>{$(btn).innerHTML=icon('play');cancelAnimationFrame(raf);fn()};
 click(btn,()=>{if(!v.paused)return v.pause();if(v===motion||v.ended)v.currentTime=0;playback(v)});
 $(slider).oninput=e=>move(v,e.target.value);
 fn()
}
fetch('/demo/Motion.json').then(r=>r.json()).then(a=>{positions=a;move(motion,48);motionFrame()}).catch(()=>toast('Could not load the sample motion data.'));
$('divide').oninput=compareFrame;
click('phones',()=>{move(sample,93);$('divide').value=45;compareFrame()});
click('playCard',()=>{sample.currentTime=0;playback(sample)});
for(const id of ['moving','fixed'])click(id,()=>{
 follow=id==='moving';$('moving').setAttribute('aria-pressed',follow);$('fixed').setAttribute('aria-pressed',!follow);
 if(frameOf(motion)<28&&motion.paused)move(motion,56);
 motionFrame()
});
function choose(selector,callback){
 const buttons=[...document.querySelectorAll(selector)];
 buttons.forEach((b,i)=>b.onclick=()=>{buttons.forEach(k=>k.setAttribute('aria-pressed',k===b));callback(b,i)});
 buttons[0].click()
}
choose('.steps button',b=>set('stepNote',b.dataset.note));
const examples=[
 ['Detect / Email','Nora Ellis','nora@example.com','Email','Open Emails in Detect. Select the first address and step through the scroll to check its coverage.'],
 ['Detect / Custom text','Customer','Maya Park','Custom','Choose Custom text, enter Maya Park and scan. Check the new mask on the third row.'],
 ['Manual / Draw mask','Plan','Team','Manual','Pause on the customer list. Draw a box over a plan label, then use Track region and inspect the movement.']
];
choose('.examples button',(_,i)=>{
 const [method,label,value,tag,info]=examples[i];set('method',method);set('instruction',info);
 const span=document.createElement('span');span.textContent=value;span.dataset.tag=tag;
 $('snippet').replaceChildren(label,document.createElement('br'),document.createElement('br'),span)
});
