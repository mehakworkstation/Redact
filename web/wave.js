// Layered filament field. Pointer bends the strands instead of moving a background image.
const canvas=document.querySelector('#wave'),ctx=canvas.getContext('2d',{alpha:true});
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
let w,h,px=.82,py=.71,x=px,y=py,amp=0,hover=0,last=0;
function resize(){
 const r=Math.min(devicePixelRatio,1.65);
 w=canvas.clientWidth;h=canvas.clientHeight;
 canvas.width=w*r;canvas.height=h*r;ctx.setTransform(r,0,0,r,0,0);
 draw(0);
}
function draw(time){
 x+=(px-x)*.078;y+=(py-y)*.078;amp+=(hover-amp)*.07;
 const t=time*.00032;
 ctx.clearRect(0,0,w,h);
 const light=ctx.createRadialGradient(w*(.89+.055*Math.sin(t)),h*.65,0,w*.88,h*.65,w*.39);
 light.addColorStop(0,'#ff4b0d56');light.addColorStop(.52,'#ff410714');light.addColorStop(1,'#ff320000');
 ctx.fillStyle=light;ctx.fillRect(0,0,w,h);
 ctx.globalCompositeOperation='lighter';
 for(let set=0;set<2;set++){
  const gradient=ctx.createLinearGradient(0,0,w,0);
  for(const [i,col] of (set?[[0,'#aaa9a9'],[.28,'#555860'],[.52,'#c96f49'],[.74,'#ff4910'],[.9,'#ff702e'],[1,'#d0c5b5']]:[[0,'#eee6db'],[.25,'#90847f'],[.5,'#645f63'],[.7,'#b9886d'],[.9,'#ff591c'],[1,'#e6c9be']]))gradient.addColorStop(i,col);
  ctx.strokeStyle=gradient;
  for(let j=0;j<62;j++){
   let a=j/62;
   ctx.lineWidth=.68+.55*Math.pow(Math.cos(a*7+t*.45),4);
   ctx.globalAlpha=.16+.64*Math.pow(Math.cos(a*4.1+set*.5),4);
   ctx.beginPath();
   for(let i=0;i<=150;i++){
    const u=i/150;
    let v=set?.755+.21*a+.084*Math.sin(7*u-1.2+2.8*a+t*.5)-(.6-.22*a)*Math.exp(-Math.pow((u-(1.052-.13*a+.031*Math.cos(t)))/.187,2)):
    .83+.18*a+.09*Math.sin(6.4*u-1.85+2.8*a+.4*Math.cos(t))-.21*Math.exp(-Math.pow((u+.02-.06*a)/.19,2))-.12*u;
    v+=.022*Math.sin(u*15+a*4+t);
    const dist=(u-x)**2*22+(v-y)**2*13;
    v+=amp*Math.exp(-dist)*((y-v)*.67-.065*Math.sin(a*3+u*6+t));
    if(i)ctx.lineTo(w*u,v*h);else ctx.moveTo(0,v*h);
   }
   ctx.stroke();
  }
 }
 ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
}
function tick(t){if(!reduce.matches&&scrollY<h&&t-last>=32){draw(t);last=t}requestAnimationFrame(tick)}
document.querySelector('#hero').onpointermove=e=>{px=e.clientX/w;py=(e.clientY+scrollY)/h;hover=1};
document.querySelector('#hero').onpointerleave=()=>hover=0;
window.addEventListener('resize',resize);resize();requestAnimationFrame(tick);
