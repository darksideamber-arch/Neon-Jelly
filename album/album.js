'use strict';
const $=id=>document.getElementById(id);
const icon=id=>'<svg aria-hidden="true"><use href="#'+id+'"/></svg>';
const narrow=matchMedia('(max-width:880px) and (orientation:portrait)');
let perPage=narrow.matches?1:2,total=Math.ceil(stories.length/perPage);
const pad=n=>String(n).padStart(2,'0');
let owned=[],recent=[],page=0,current=0;
let tabs=[];
function bindTabs(){
 $('tabs').replaceChildren();
 tabs=Array.from({length:Math.ceil(stories.length/2)},(_,i)=>{
  const b=document.createElement('button');
  b.textContent=pad(i+1);b.setAttribute('aria-label','第 '+(i+1)+' 组');
  b.onclick=()=>{
   if(!narrow.matches){turn(i);return}
   const first=i*2;
   if(page===first&&first+1<total){turn(first+1);return}
   const pair=stories.slice(first,first+2);
   const preferred=pair.find(c=>recent.includes(c.id))||pair.find(c=>owned.includes(c.id));
   turn(page===first+1||!preferred?first:Number(preferred.id)-1);
  };$('tabs').append(b);return b
 });
 drawBook()
}
narrow.addEventListener('change',()=>{
 const first=page*perPage;
 const visible=stories.slice(first,first+perPage);
 const keep=visible.find(c=>recent.includes(c.id))||visible.find(c=>owned.includes(c.id));
 perPage=narrow.matches?1:2;total=Math.ceil(stories.length/perPage);page=Math.floor((keep?Number(keep.id)-1:first)/perPage);
 bindTabs();render()
});
// Keep each kaomoji intact when the note wraps on narrow pages.
function writeNote(el,copy){
 el.replaceChildren();
 for(const [i,part] of copy.split(/(Σ?\([^()\n]+\)(?:♪|zzZ)?)/u).entries()){
  if(i%2===0){el.append(part);continue}
  const face=document.createElement('span');
  face.className='mood';face.textContent=part;el.append(face);
 }
}
function render(){
 endTurn();
 const entries=stories.slice(page*perPage,(page+1)*perPage);
 $('pages').classList.toggle('end',entries.length<perPage);
 $('pages').innerHTML=entries.map((card,i)=>{
   if(!owned.includes(card.id))return '<div class="empty" aria-hidden="true"><i></i><i></i><i></i><i></i></div>';
   const n=page*perPage+i;
   return '<div class="photo" style="--pos:'+(n*100/(stories.length-1))+'%" data-index="'+n+'">'+
    '<span class="pin" aria-hidden="true"></span><button class="magnify" aria-label="放大 '+card.title+'"><img draggable="false" src="'+card.file+'" alt="'+card.title+'"><svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M3 1h6v1h2v2h1v5h-1v1l5 4-2 2-5-5H4v-1H2V8H1V4h1V2h1zM4 3v1H3v4h1v1h5V8h1V4H9V3z"/><path fill="currentColor" d="M6 4h1v4H6zM4.5 5.5h4v1h-4z"/></svg></button>'+
    '<span class="label">'+card.title+'</span><span class="caption"></span>'+
    '<span class="serial">'+card.id+'</span><button class="more" aria-label="查看详情 '+card.title+'">查看详情'+icon('arrow')+'</button>'+
    (recent.includes(card.id)?'<em>NEW</em>':'')+'</div>'
 }).join('');
 for(const photo of $('pages').querySelectorAll('.photo')){
  const card=stories[+photo.dataset.index];
  writeNote(photo.querySelector('.caption'),card.caption);
 }
 tabs.forEach((b,i)=>{
  b.setAttribute('aria-current',i===Math.floor(page*perPage/2)?'page':'false');
  const group=stories.slice(i*2,i*2+2),got=group.filter(c=>owned.includes(c.id)).length;
  b.classList.toggle('vacant',got===0);
  b.setAttribute('aria-label','第 '+(i+1)+' 组，已收集 '+got+' / '+group.length);
  b.classList.toggle('fresh',recent.some(id=>Math.floor((Number(id)-1)/2)===i));
 });
 $('count').textContent=pad(owned.length)+' / '+stories.length;
 $('page').textContent=pad(page+1)+' / '+pad(total);
 $('prev').disabled=page===0;$('next').disabled=page===total-1;

}
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let flip=null,drag=null;
function endTurn(cancel=false){
 if(!flip)return;
 const {frame,layer,from}=flip;
 cancelAnimationFrame(frame);layer.remove();flip=null;drag=null;
 if(cancel){page=from;render()}
}
function turn(n,manual=false){
 if(n<0||n>=total||n===page)return;
 endTurn();
 const from=page,forward=n>from,solo=perPage===1;
 if(reducedMotion.matches){page=n;render();return}
 const cover=$('cover'),W=cover.clientWidth,H=cover.clientHeight;
 const paper=$('binding'),unit=W/paper.width,margin=10*unit;
 const hinge=solo?margin:W/2,side=solo||forward?1:-1;
 const span=solo?W-2*margin:W/2-margin;
 const layer=document.createElement('div');
 layer.className='turning';layer.setAttribute('aria-hidden','true');
 const copy=()=>{
   const node=$('pages').cloneNode(true);
   node.removeAttribute('id');node.className='copy';node.inert=true;
   node.style.width=W+'px';node.style.height=H+'px';
   return node
 };
 const old=copy();
 page=n;render();
 const fresh=copy();
 // Keep the previous facing page underneath the moving sheet until it lands.
 if(!solo||!forward){
   if(!solo)old.style.clipPath=forward?'inset(0 50% 0 0)':'inset(0 0 0 50%)';
   layer.append(old);
 }
 const shadow=document.createElement('canvas');
 shadow.width=paper.width;shadow.height=paper.height-17;
 const ctx=shadow.getContext('2d');
 layer.append(shadow);
 const shadePattern=document.createElement('canvas');
 shadePattern.width=paper.width;shadePattern.height=2;
 const brush=shadePattern.getContext('2d');
 const count=solo?10:14,step=span/count;
 const strips=Array.from({length:count},(_,i)=>{
   const strip=document.createElement('div');
   strip.className='bend';
   strip.style.height=(H-17*unit)+'px';
   strip.style.width=(step+1.25)+'px';
   const face=(source,sign)=>{
     const f=source.cloneNode(true);
     f.style.clipPath="none";
     // Keep the original child indices, which determine the photo's position.
     if(!solo)f.children[sign>0?0:1]?.replaceWith(document.createElement('span'));
     f.style.left=-(hinge+sign*step*(i+(sign<0?1:0)))+'px';
     return f
   };
   const front=face(solo&&!forward?fresh:old,side);
   const back=solo?null:face(fresh,-side);
   const ink=document.createElement("i");
   strip.append(front,ink);layer.append(strip);
   return {strip,front,back,ink}
 });
 cover.append(layer);
 flip={from,layer,frame:0,t:0,paint};
 function paint(progress){
   flip.t=progress;
   // The outside edge leads the fold. Integrate angles along a sheet of fixed length.
   const phase=solo?(forward?progress:1-progress)*.71:progress;
   const rebound=progress>.84?Math.sin((progress-.84)*Math.PI/.16)**2:0;
   const angle=phase*Math.PI,lift=Math.sin(angle);
   const rise=solo ? .052 : .016+.083*lift**4;
   let x=0,z=0,prev={x:hinge,y:0,k:1};
   for(let i=0;i<count;i++){
     const u=(i+.5)/count;
     const a=angle+.71*lift*(2*u-1);
     x+=Math.cos(a)/count;z+=Math.sin(a)/count;
     // The free corner lifts first and settles a fraction later than the rest.
     const curl=(lift*Math.abs(Math.cos(angle))+.24*rebound)*u**4;
     const point={x:hinge+side*span*x,y:-span*(z*rise+.036*curl),k:1+z*(rise+.046)+.018*curl};
     const {strip,front,back,ink}=strips[i],reverse=Math.cos(a)<0;
     const face=reverse?back:front;
     strip.hidden=!face;
     if(face){
       if(strip.firstChild!==face)strip.firstChild.replaceWith(face);
       // Map a vertical strip to the two projected edges, never mirroring the print.
       const [l,r]=point.x<prev.x?[point,prev]:[prev,point],q=l.k/r.k;
       strip.style.transform='matrix3d('+[(r.x*q-l.x)/step,(r.y*q-l.y)/step,0,(q-1)/step,0,l.k,0,0,0,0,1,0,l.x,l.y,0,1].join(',')+')';
       const shade=lift*(.09+.26*(1-Math.abs(Math.cos(a)))+.055*Math.cos(u*5+angle));
       ink.style.opacity=shade;
     }
     prev=point
   }
   // A low-resolution penumbra travels over the photo beneath the raised edge.
   brush.clearRect(0,0,shadow.width,2);
   const center=hinge/unit,edge=(prev.x+span*z*.15)/unit;
   const blur=2+span/unit*.26*z;
   const strength=solo?Math.sin(progress*Math.PI):lift;
   if(!strength){ctx.clearRect(0,0,shadow.width,shadow.height);return}
   for(let j=10;j<shadow.width-10;j++){
     const distance=Math.max(0,j-Math.max(center,edge),Math.min(center,edge)-j);
     if(distance>blur)continue;
     const dark=strength*(.105+.24*Math.exp(-Math.abs(j-center)/22)+.13*Math.exp(-Math.abs(j-edge)/12))*(1-distance/blur);
     const level=Math.floor(dark*32);
     for(let row=0;row<2;row++){
       brush.fillStyle='rgba(61,29,49,'+((level+((row+j)%2))/32)+')';
       brush.fillRect(j,row,1,1)
     }
   }
   ctx.clearRect(0,0,shadow.width,shadow.height);
   ctx.fillStyle=ctx.createPattern(shadePattern,'repeat-y');
   ctx.fillRect(0,0,shadow.width,shadow.height)
 }
 paint(0);
 if(!manual)settle(true)
}
function settle(commit){
 const f=flip,start=f.t,to=commit?1:0;
 const duration=(perPage===1?500:680)*Math.sqrt(Math.abs(to-start));
 let begin;
 function tick(now){
   if(f!==flip)return;
   begin??=now;
   const t=duration?Math.min(1,(now-begin)/duration):1;
   // Accelerate through the middle, then briefly lift the tip as the paper lands.
   const eased=start===0?t*t*(3-2*t):1-(1-t)**3;
   f.paint(start+(to-start)*eased);
   if(t===1)endTurn(!commit);
   else f.frame=requestAnimationFrame(tick)
 }
 f.frame=requestAnimationFrame(tick)
}
const cover=$('cover');
cover.onpointerdown=e=>{
 if(!e.isPrimary||e.button!==0||flip||e.target.closest('.more'))return;
 drag={x:e.clientX,y:e.clientY,id:e.pointerId}
};
cover.onpointermove=e=>{
 if(!drag||drag.id!==e.pointerId)return;
 if(!e.buttons){release(e);return}
 const dx=drag.x-e.clientX,dy=drag.y-e.clientY;
 if(!drag.dir){
   if(Math.abs(dx)<9)return;
   const dir=Math.sign(dx);
   if(Math.abs(dx)<1.4*Math.abs(dy)||page+dir<0||page+dir>=total){drag=null;return}
   cover.setPointerCapture(e.pointerId);drag.dir=dir;
   if(!reducedMotion.matches)turn(page+dir,true);
 }
 if(flip)flip.paint(Math.max(0,Math.min(1,dx*drag.dir/(cover.clientWidth*(perPage===1 ? .85 : .68)))))
};
function release(e){
 if(!drag||drag.id!==e.pointerId)return;
 const {dir,x}=drag;drag=null;
 if(!dir)return;
 const commit=e.type==='pointerup'&&(x-e.clientX)*dir>Math.min(70,cover.clientWidth*.13);
 if(flip)settle(commit);
 else if(commit)turn(page+dir)
}
cover.onpointerup=cover.onpointercancel=cover.onlostpointercapture=release;
window.addEventListener('resize',()=>{drag=null;endTurn()});
reducedMotion.addEventListener('change',()=>endTurn());
bindTabs();
function notice(s){$('status').textContent=s;$('status').hidden=!s}
function reward(picks,level){
 recent=level===9?[]:picks;
 page=recent.length?Math.floor((Number(recent[0])-1)/perPage):Math.max(0,Math.floor((Number(owned[0]||1)-1)/perPage));
 if(level===9)notice('第 9 关通关　·　'+(picks.length?'补齐 '+picks.length+' 张照片，':'')+'整本相簿已解锁！');
 else if(!owned.length)notice('第 3、6 关通关可获得新照片，第 9 关通关集齐全部照片。');
 else notice(picks.length?'收到 '+picks.length+' 张新照片　·　'+picks.map(id=>'#'+id).join('　'):'');
 render()
}
$('pages').onclick=e=>{
 const b=e.target.closest('.photo');if(!b)return;
 const n=Number(b.dataset.index);
 if(e.target.closest('.magnify')) zoomPhoto(n);
 else read(n)
};
function zoomPhoto(n){
 const card=stories[n];
 if(!card||!owned.includes(card.id))return;
 current=n;
 const pic=card;
 $('large').src=pic.file;$('large').alt=pic.title;
 const pos=owned.indexOf(card.id);
 $('zoomPrev').hidden=pos===0;$('zoomNext').hidden=pos===owned.length-1;
 if(!$('zoom').open)$('zoom').showModal()
}
function focusPhoto(selector){
 page=Math.floor(current/perPage);render();
 $('pages').querySelector('[data-index="'+current+'"] '+selector)?.focus({preventScroll:true})
}
function showPhoto(){
 const shot=stories[current];
 $('shot').src=shot.file;$('shot').alt=shot.title;
 $('title').textContent=pad(owned.indexOf(shot.id)+1)+' / '+pad(owned.length);
}
function read(n){
 const card=stories[n];if(!card||!owned.includes(card.id))return;
 current=n;showPhoto();
 $('heading').style.setProperty('--pos',(n*100/(stories.length-1))+'%');
 $('heading').textContent=card.title;
 writeNote($('words'),card.caption);
 $('serial').textContent='NO. '+card.id;
 const pos=owned.indexOf(card.id);
 $('older').disabled=pos===0;$('newer').disabled=pos===owned.length-1;
 if(!$('detail').open)$('detail').showModal();
 $('detail').scrollTop=0;
}
$('detail').onclose=()=>focusPhoto('.more');
$('zoom').onclose=()=>{
 if(!$('detail').open)focusPhoto('.magnify');
 else if($('serial').textContent!=='NO. '+stories[current].id)read(current)
};
$('return').onclick=()=>$('detail').close();
$('photo').onclick=()=>zoomPhoto(current);
$('zoomPrev').onclick=()=>move(-1);$('zoomNext').onclick=()=>move(1);
$('dismiss').onclick=$('full').onclick=()=>$('zoom').close();
for(const dialog of [$('zoom'),$('detail')])dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}};
function move(step){
 if($('zoom').open){zoomPhoto(Number(owned[owned.indexOf(stories[current].id)+step])-1);return}
 if($('detail').open)read(Number(owned[owned.indexOf(stories[current].id)+step])-1);
 else turn(page+step)
}
$('prev').onclick=$('older').onclick=()=>move(-1);
$('next').onclick=$('newer').onclick=()=>move(1);
$('leave').onclick=()=>{parent.postMessage({type:'album-close'},'*')};
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!document.querySelector('dialog[open]'))$('leave').click();
 if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(e.key==='ArrowRight'?1:-1)}
});
let finger;
for(const el of [$('detail'),$('zoom')]){
 el.addEventListener('touchstart',e=>{finger=e.touches.length===1?e.touches[0]:null},{passive:true});
 el.addEventListener('touchend',e=>{
  if(!finger||e.touches.length)return;
  const dx=e.changedTouches[0].clientX-finger.clientX,dy=e.changedTouches[0].clientY-finger.clientY;
  if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.5)move(dx<0?1:-1);
  finger=null
 },{passive:true})
}
window.addEventListener('message',e=>{
 if(e.source!==parent||e.data?.type!=='album-open')return;
 owned=e.data.ids;
 reward(e.data.picks,e.data.level);
 if(!e.data.persistent)notice($('status').textContent+'　进度仅当次有效。')
});
if(parent!==window){
 if(window.frameElement?.hasAttribute('srcdoc')){
  for(const card of stories)Object.defineProperty(card,'file',{get(){return parent.jellyAlbum.photo(card.id)}});
 }
 parent.postMessage({type:'album-ready'},'*')
}
// Paint water, shafts of light and reefs on a single square pixel grid.
function ocean(){
 const canvas=$('sea'),scale=Math.max(2,Math.round(innerWidth/420)),w=canvas.width=Math.ceil(innerWidth/scale),h=canvas.height=Math.ceil(innerHeight/scale);
 const c=canvas.getContext('2d');let seed=816;
 const rand=()=>((seed=seed*16807%2147483647)/2147483647);
 function box(x,y,width,height,color){c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),width,height)}
 const grad=c.createLinearGradient(0,0,0,h);
 ['#245378','#193358','#132147','#121b3d','#18173a'].forEach((v,i)=>grad.addColorStop(i/4,v));
 box(0,0,w,h,grad);
 for(let i=0;i<21;i++){
   const start=rand()*w*1.23,width=3+Math.floor(rand()*w*.063);
   for(let y=0;y<h*.62;y++)box(start-y*.44,y,width,1,'rgba(94,216,223,'+(.049*(1-y/(h*.62)))+')')
 }
 for(let i=0;i<w*.85;i++){
   const x=rand()*w,y=rand()**3*h*.114;
   box(x,y,Math.floor(rand()*15)+1,1+Math.floor(rand()*2),['#73dfdb23','#60bbd91f','#7defe326'][i%3])
 }
 for(let i=0;i<w*h/310;i++){
   const x=rand()*w,y=rand()*h;
   box(x,y,1,1,['#72b6cb88','#8275b0','#a4d2df66'][i%3]);
   if(i%19===0){box(x-1,y,3,1,'#6196b4');box(x,y-1,1,3,'#9cc5cb');box(x,y,1,1,'#f5e7c9')}
 }
 function fish(x,y,d){
   const col='#5591ad85';
   box(x-2,y-1,5,2,col);box(x-1,y-2,2,1,col);box(x+3*d,y,1,1,col);box(x+4*d,y-1,1,3,col)
 }
 for(let j=0;j<2;j++)for(let i=0;i<4;i++)fish(j?w-8-i*5:6+i*5,h*(j?.36:.50)+i*5+(i%2)*4,2*j-1);
 function kelp(x,y,len,d,palette){
   for(let j=0;j<len;j++){
     const a=x+Math.sin(j*.19)*2+d*j*.11;
     box(a,y-j,2,1,palette[0]);
     if(j%5===0){
       const dir=j%10?1:-1;
       for(let k=0;k<7;k++){
         const b=a+dir*Math.round(k*.67);
         box(b,y-j-k, k>4?1:3,1,palette[1]);if(k>1&&k<6)box(b,y-j-k,1,1,palette[2])
       }
     }
   }
 }
 for(let i=0;i<3;i++){
   const col=['#22345a','#132343','#0d122c'][i];
   for(let x=0;x<w;x+=2){
     let z=Math.exp(-Math.min(x,w-x)*9/w);
     let y=h-Math.round(h*(.21-i*.065)*z+Math.sin(x*.17+i)*2+rand()*2+5-i*3);
     box(x,y,2,h-y+2,col);
     if(z>.55&&rand()<.14)kelp(x,y+1,Math.round(9+rand()*20),x>w/2?-1:1,i===1?['#1e4359','#226376','#398790']:[col,col,'#2e4363'])
   }
 }
 for(const dir of [1,-1]){
   const start=dir===1?0:w-1;
   for(let j=0;j<6;j++){
     const x=start+dir*(9+j*5),y=h-3-Math.floor(rand()*6);
     const len=Math.floor(11+rand()*14);
     for(let i=0;i<len;i++){
       const a=x+Math.round(Math.sin(i*.25)*1.6)+dir*i*.19;
       box(a,y-i,3,1,'#534878');box(a,y-i,1,1,'#806198');
       if(i%7===3)for(let k=0;k<6;k++){box(a+dir*Math.min(4,k),y-i-k,2,1,'#806198');if(k===5)box(a+dir*4,y-i-k,2,1,'#c18aa6')}
     }
   }
   for(let i=0;i<19;i++){
     const x=start+dir*(rand()*w*.19),y=h-3-rand()*8;
     box(x-3,y,7,12,'#10142f');box(x-2,y-1,5,1,'#283050');
   }
   for(let j=0;j<7;j++){
     const x=start+dir*(rand()*w*.055+3),y=h*(.6+rand()*.28);
     box(x,y,2,1,'#80d2d3');box(x-1,y+1,1,2,'#6298b7');box(x+2,y+1,1,2,'#396388');box(x,y+3,2,1,'#365877')
   }
 }
}
ocean();window.addEventListener('resize',ocean)

// The paper, binding and shelf of page edges share one native pixel grid.
function drawBook(){
 endTurn();
 const sheet=$('binding'),w=sheet.width=narrow.matches?242:480,h=sheet.height=narrow.matches?280:268;
 const c=sheet.getContext('2d');
 function rect(x,y,a,b,color){c.fillStyle=color;c.fillRect(x,y,a,b)}
 function layer(x,y,r,b,s,col){
  rect(x+s,y,r-x-2*s,b-y,col);rect(x,y+s,r-x,b-y-2*s,col);
  if(s>1)rect(x+1,y+1,r-x-2,b-y-2,col)
 }
 layer(0,9,w,h,6,'#15142d');layer(2,10,w-2,h-3,5,'#5f334d');layer(3,9,w-3,h-6,4,'#aa566a');
 layer(5,8,w-5,h-8,3,'#683e4a');layer(6,7,w-6,h-10,3,'#ac7e67');
 for(const [i,col] of ['#684749','#cca081','#94644e','#edc695','#ac7c5e','#f5deb0'].entries()){
  layer(7+i,6-i,w-7-i,h-10-i*2,2,col);
 }
 const m=w/2;
 for(let x=10;x<w-10;x++){
  const d=narrow.matches?99:Math.abs(x-m),edge=Math.min(x,w-x);
  const bend=d<=1?7:d<4?4:d<8?2:d<16?1:0;
  const up=bend+(edge<13?2:0),bottom=h-17+bend;
  rect(x,up,1,bottom-up,'#6b4a4f');
  rect(x,up+1,1,bottom-up-2,'#faedd3');
  rect(x,up+1,1,2,'#fff9df');rect(x,bottom-3,1,2,'#e9cfa6');
  if(d<10||edge<13)rect(x,up+1,1,bottom-up-2,d===0?'#7c4e45':d<=1?'#a9775a':d<4?'#cd9e74':d<7?'#e3c098':'#f3dab2');
  if(d<5)rect(x,bottom,1,h-bottom-5,'#77495a');
 }
 let rng=91;
 const rand=()=>((rng=rng*16807%2147483647)/2147483647);
 for(let n=0;n<(narrow.matches?80:155);n++){
  let x=14+Math.floor(rand()*(w-28)),y=4+Math.floor(rand()*(h-27));
  if(!narrow.matches&&Math.abs(m-x)<12)continue;
  if((x>22&&x<w-22)&&(y>11&&y<h-29))continue;
  const col=rand()>.35?'#f1dfbe':'#ecd4b2';
  rect(x,y,2,1,col);rect(x+1,y-1,2,2,col);rect(x+4,y+1,1,1,col)
 }
 for(const x of [23,w-42,Math.round(w*.32),Math.round(w*.72)]){
  rect(x,1,7,1,'#cfa881');rect(x+2,2,3,1,'#dfbe99');rect(x+3,3,1,1,'#dfbe99');
  rect(w-x,h-19,6,1,'#bf906a');rect(w-x+2,h-20,2,1,'#d6b387')
 }
 for(let j=0;j<11;j++){
  rect(w-12-j,h-29+j,j+1,1,'#ae7c65');
  rect(w-12-j,h-30+j,j+1,1,'#ffe8b5')
 }
 // Sewn cloth cover, brass corner caps and a printed border on each leaf.
 for(let x=10;x<w-10;x+=5)rect(x,h-5,3,1,'#eb9b89');
 for(const side of [0,1]){
   c.save();if(side){c.translate(w,0);c.scale(-1,1)}
   for(let y=19;y<h-18;y+=5)rect(4,y,1,3,'#e9a080');
   for(const [y,dy] of [[10,1],[h-4,-1]]){
     for(let i=0;i<6;i++){
       rect(3,y+i*dy,14-i*2,1,'#74445a');
       rect(3,y+i*dy,12-i*2,1,i===0?'#ffedbc':i<3?'#eaa55d':'#ac6555')
     }
   }
   rect(14,7,1,h-31,'#edcfaa');rect(15,7,1,h-31,'#fff7d9');
   for(const [y,dy] of [[6,1],[h-23,-1]]){
     rect(15,y,narrow.matches?106:m-30,1,'#edcfaa');
     rect(15,y,8,dy,'#cb986e');rect(14,y,1,dy*9,'#cb986e');
     for(let i=0;i<5;i++)rect(15+i,y+(5-i)*dy,1,dy,'#d4a07d');
     rect(19,y+5*dy,3,dy,'#d6917a');rect(20,y+4*dy,1,dy*3,'#d6917a');
     rect(24,y+2*dy,2,dy,'#e7b883');rect(16,y+10*dy,1,dy*2,'#e7b883');
   }
   c.restore()
 }
 if(!narrow.matches){
   for(let y=13;y<h-20;y+=4){
     rect(m-6,y,1,2,'#bc8968');rect(m+5,y,1,2,'#bc8968')
   }
 }
 $('cover').style.setProperty('--paper-art','url('+sheet.toDataURL()+')');
 if(!narrow.matches){
  rect(m+18,h-23,11,22,'#8e4359');rect(m+19,h-23,9,21,'#d76977');rect(m+20,h-22,2,18,'#fc9b92');
  for(let j=0;j<5;j++)rect(m+19+j,h-2-j,9-j*2,j+2,'#17132e')
 }

 const rings=$('rings'),rc=rings.getContext('2d');
 rings.width=w;rings.height=h;
 if(!narrow.matches){
   const ink=(x,y,a,b,col)=>{rc.fillStyle=col;rc.fillRect(x,y,a,b)};
   for(const y of [26,61,109,144,192,227]){
     for(const x of [m-10,m+10]){
       ink(x-3,y-3,6,8,'#d7ae83');ink(x-4,y-2,8,6,'#d7ae83');
       ink(x-3,y-2,6,5,'#784959');ink(x-2,y-3,4,7,'#784959');
       ink(x-2,y-1,4,4,'#44283c')
     }
     for(let i=-11;i<11;i++){
       const d=Math.abs(i+.5),top=y-(d<6?5:d<9?4:d<10?3:2);
       ink(m+i,top+4,1,3,'#8c564988');
       ink(m+i,top,1,5,'#704250');
       ink(m+i,top+1,1,3,d<9?'#d48756':'#9b5b4b');
       ink(m+i,top+1,1,1,d<6?'#fff2bb':'#f1b36f');
       if(i>=-6&&i<=-3)ink(m+i,top+2,1,1,'#ffe792')
     }
   }
 }
}
