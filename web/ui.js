'use strict'
const $=id=>document.getElementById(id);
const paths={
media:"M2 4h20v16H2zM6 4v16m12 0V4M2 9h4m0 6H2m16-6h4m0 6h-4",search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",pen:"m3 21 1-5L17 3q2-2 4 2L8 19zM14 6l4 4",off:"M3 3l18 18M9 5q7-2 13 7l-3 4M6 7l-4 5q6 10 14 6",minus:"M4 12h16",arrow:"M6 18 18 6H6m12 0v12",sun:"M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",moon:"M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11",check:"m4 12 5 5L20 6",
folder:'M3 5h7l2 2h9v13H3z',right:'m9 5 7 7-7 7',undo:'M9 5 3 11l6 6M3 11h12q6 0 6 7',redo:'m15 5 6 6-6 6m6-6H9q-6 0-6 7',upload:'M12 16V3m-6 6 6-6 6 6M3 14v6h18v-6',
file:'M5 2h9l5 5v15H5zM14 2v6h5M9 12l6 3-6 3z',lock:'M4 10h16v12H4zM7 10V7a5 5 0 1 1 10 0v3',
play:'M6 4 20 12 6 20Z',pause:'M5 4h4v16H5zM15 4h4v16h-4z',next:'M5 5l11 7-11 7zM18 5h1v14h-1z',prev:'M19 5 8 12l11 7zM5 5h1v14H5z',
less:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0M16 16l6 6M6 10h8',more:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0M16 16l6 6M6 10h8M10 6v8',full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
Email:'M2 5h20v14H2zM2 6l10 7L22 6',Phone:'M4 3h4l2 5-3 3q2 4 6 6l3-3 5 2v4q-1 3-7 1A19 19 0 0 1 3 10Q1 4 4 3Z',
plus:'M12 4v16M4 12h16',text:'M4 8V4h16v4m-8-4v16m-4 0h8',box:'M3 3h6m6 0h6m0 0v6m0 6v6m0 0h-6m-6 0H3m0 0v-6m0-6V3',eye:'M2 12Q12-4 22 12 12 28 2 12M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
trash:'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7m4-7v7',
sound:'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q7 7 0 14',quiet:'M3 9h4l5-5v16l-5-5H3zM16 9l6 6m-6 0 6-6',
tag:'M2 5v7l10 10 10-10L12 2H5Q2 2 2 5M9 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0'
};
function icon(name){
 const fill=['play','pause','next','prev'].includes(name)?'currentColor':'none';
 return '<svg viewBox="0 0 24 24" fill="'+fill+'" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" aria-hidden="true"><path d="'+paths[name]+'"/></svg>'
}
document.querySelectorAll('[data-i]').forEach(el=>el.innerHTML=icon(el.dataset.i));
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const show=(id,on=true)=>$(id).hidden=!on;
const set=(id,s)=>$(id).textContent=s;
const click=(id,fn)=>$(id).onclick=fn;
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
let notice;
function toast(text){set('toast',text);show('toast');clearTimeout(notice);notice=setTimeout(()=>show('toast',false),4100)}
function modal(title,html,actions=[]){
 $('dialogContent').innerHTML='<h2>'+esc(title)+'</h2>'+html;
 const footer=document.createElement('div');footer.className='foot';
 for(const [label,func,cls='outline'] of actions){
  const btn=document.createElement('button');btn.textContent=label;btn.className=cls;
  btn.onclick=()=>{$('modal').close();if(func)func()};footer.append(btn)
 }
 if(actions.length)$('dialogContent').append(footer);
 if(!$('modal').open)$('modal').showModal();
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let token;
async function api(path,body,headers={}){
 if(window.RedactBrowser)return window.RedactBrowser.request(path,body);
 const opts={};
 if(body!==undefined){
  opts.method='POST';opts.headers={'X-Redact':token,...headers};opts.body=body instanceof File?body:JSON.stringify(body)
 }
 const r=await fetch('/api/'+path,opts);
 const data=await r.json();
 if(!r.ok)throw Error(data.error||'Local request failed. Reload the workspace.');
 return data
}
