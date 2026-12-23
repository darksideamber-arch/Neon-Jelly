(() => {
  const album=JellyCollection.open('neon-jelly-story-album-v3');
  const total=JellyCollection.all.length;
  const $=id=>document.getElementById(id);
  const dialog=$('album-reader'),frame=$('album-frame');
  const home=$('album-home'),start=$('album-start'),result=$('album-result');
  const embedded=$('album-shell'),urls=new Map();
  let picks=[],level=0,opener=null;
// A disposable, non-interactive layer. Ownership is settled before any image decodes.
let cancelReveal=()=>{};
function showReward(ids,isFinal){
 cancelReveal();
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 if(!ids.length||reduced.matches)return;
 const shown=ids.length>2?[ids[0],ids[ids.length-1]]:ids.slice();
 const count=shown.length;
 const board=document.createElement('canvas'),c=board.getContext('2d');
 if(!c)return;
 board.id='album-reveal';board.setAttribute('aria-hidden','true');
 const start=performance.now(), urls=[], photos=[];
 let stopped=false,raf,arrival,firstFrame,landed=false;
 const stop=()=>{
  if(stopped)return;
  stopped=true;cancelAnimationFrame(raf);arrival?.cancel();board.remove();
  for(const url of urls)URL.revokeObjectURL(url);
  reduced.removeEventListener('change',stop);window.removeEventListener('pagehide',stop);
  cancelReveal=()=>{};
 };
 cancelReveal=stop;
 reduced.addEventListener('change',stop);window.addEventListener('pagehide',stop);
 const anchor=$(isFinal?'fin-bottom':'album-result');
 const root=$(isFinal?'finale':'game-over');
 async function loadPhoto(id){
  const im=new Image();
  if(embedded){
   const raw=atob($('album-photo-'+id).textContent),buf=new Uint8Array(raw.length);
   for(let i=0;i<raw.length;i++)buf[i]=raw.charCodeAt(i);
   const url=URL.createObjectURL(new Blob([buf],{type:'image/png'}));urls.push(url);im.src=url;
  }else im.src='album/images/'+id+'.png';
  await im.decode();return im;
 }
 let C=360,Y=564;
 const sat=x=>Math.min(1,Math.max(0,x)),u=(t,a,b)=>sat((t-a)/(b-a)),ease=x=>1-(1-x)**3,blend=x=>x*x*(3-2*x),ramp=(t,a,b)=>ease(u(t,a,b)),gate=(t,a,b,d,e)=>ramp(t,a,b)*(1-blend(u(t,d,e))),mix=(a,b,x)=>a+(b-a)*x;
const navy='#100e29',peach='#ffb09f',gold='#ffe49b',white='#fff5db',pink='#ff78ac',ice='#8df6ef',plum='#773764';
function group(x,y,s,angle,alpha,fn){if(alpha<=0||s<=.001)return;c.save();c.translate(x,y);c.rotate(angle);c.scale(s,s);c.globalAlpha*=sat(alpha);fn();c.restore()}
function box(x,y,w,h,color){c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h))}
function cut(x,y,w,h,color,r=4){box(x+r,y,w-2*r,h,color);box(x,y+r,w,h-2*r,color)}
function type(text,x,y,size,color,arc=false,align='center'){c.font=size+'px '+(arc?'"Press Start 2P"':'AlbumDot' );c.textAlign=align;c.textBaseline='middle';c.fillStyle=color;c.fillText(text,Math.round(x),Math.round(y))}
function beam(x,y,r,color){if(r<1)return;group(x,y,r/8,0,1,()=>{box(-1,-9,2,18,color);box(-8,-1,16,2,color);box(-3,-3,6,6,color);box(-1,-1,2,2,'#fff')})}
function heart(x,y,size,col){group(x,y,size/7,0,1,()=>{['0110110','1111111','1111111','0111110','0011100','0001000'].forEach((l,j)=>[...l].forEach((v,i)=>{if(v==='1')box(i-3,j-3,1,1,col)}));box(-2,-2,1,1,white)})}
function glow(x,y,r,col,p){if(p<=0)return;c.save();c.globalAlpha*=sat(p);const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,col);g.addColorStop(1,col+'00');c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);c.restore()}
function sparks(x,y,t,r,n=14,offset=0){
 if(t<=0||t>.78)return;for(let i=0;i<n;i++){
 const f=sat((t-i%3*.04)/.63),a=i*6.283/n+offset,d=r*(.53+.47*ease(f))*(.9+.17*Math.sin(i*12.6)),k=Math.sin(Math.PI*f);
 const xx=x+d*Math.cos(a),yy=y+d*.73*Math.sin(a)+18*f*f;
 const color=[gold,pink,ice,white][i%4];if(i%3===0)beam(xx,yy,11*k,color);else if(k>.05)box(xx,yy,5*k,5*k,color)
 }}
function shine(x,y,w,h,k){if(k<=0||k>=1)return;c.save();c.beginPath();c.rect(x,y,w,h);c.clip();c.translate(x-45+(w+90)*k,y);c.transform(1,0,-.45,1,0,0);box(0,0,23,h,'#ffffff55');box(29,0,6,h,'#ffffff99');c.restore()}
function print(i,w,dev=1,sweep=0){
 const h=w*.665,x=-w/2,y=-h/2,b=w*.037;cut(x-3,y-3,w+6,h+10,navy);cut(x,y+4,w,h,'#b77588');cut(x,y,w,h,white,3);
 let pw=w-2*b,ph=pw*9/16;box(x+b-1,y+b-1,pw+2,ph+2,'#76465c');c.drawImage(photos[i],x+b,y+b,pw,ph);
 if(dev<1)box(x+b,y+b,pw,ph,'rgba(255,240,204,'+(1-dev)+')');
 shine(x+b,y+b,pw,ph,sweep);type(shown[i],x+b+2,y+h-b*1.37,w*.046,'#77455e',true,'left');
 heart(w*.414,y+h-b*1.42,w*.067,'#e56e88');
}
function banner(x,y,label,alpha=1){
 group(x,y,1,0,alpha,()=>{cut(-122,-20,244,45,navy);cut(-119,-17,238,36,gold);cut(-117,-15,234,32,'#45204a');beam(-99,1,8,gold);beam(99,1,8,gold);type(label,0,1,21,white)})
}

 function veil(v){if(v>0){c.save();c.resetTransform();c.fillStyle='rgba(3,6,26,'+v*.76+')';c.fillRect(0,0,board.width,board.height);c.restore()}}
 function develop(t){
 const v=gate(t,.44,.72,2.12,2.57);veil(v);glow(C,316,296,'#8f578d',.55*v);
 const a=gate(t,.47,.74,2.12,2.3);
 banner(C,161+13*(1-a),'收到 '+count+' 张新照片',a);
 for(let i=0;i<count;i++){
  const f=t-.1*i,sign=count===1?0:i*2-1,appear=ramp(f,.53,.92),out=blend(u(f,2.12,2.54)),w=count===1?344:284;
  const x=C+sign*(146*appear*(1-out)+22*Math.sin(out*Math.PI)),y=mix(335+sign*9+38*(1-appear),Y,out);
  group(x,y,(.92+.08*appear)*(1-.94*out),sign*.094*(1-out),appear*(1-u(out,.83,1)),()=>{
   print(i,w,ramp(f,.67,1.19),u(f,1.16,1.69));let s=w*.5;
   for(let k of [-1,1])for(let l of [-1,1]){
    const x=k*(s+10),y=l*(w*.33+11),cl=l===k?gold:pink;
    box(x,y,-k*19,3,cl);box(x,y,3,-l*17,cl)
   }
  });sparks(x,334,f-.79,w*.68,12,.25);
 }
}

 function frame(now){
  if(stopped||dialog.open||!root.classList.contains('show')||!anchor.getClientRects().length){stop();return}
  if(now<firstFrame+420){raf=requestAnimationFrame(frame);return}
  const width=innerWidth,height=innerHeight,dpr=Math.min(devicePixelRatio||1,2);
  const scale=Math.min(width/(count===1?414:660),height/660,1.28);
  const rect=anchor.getBoundingClientRect();
  const centerY=Math.max(215*scale,Math.min(height*.44,rect.top-scale*153));
  if(board.width!==Math.round(width*dpr)||board.height!==Math.round(height*dpr)){
   board.width=Math.round(width*dpr);board.height=Math.round(height*dpr);
   c.imageSmoothingQuality='high';
  }
  c.resetTransform();c.clearRect(0,0,board.width,board.height);
  c.translate((rect.left+rect.width*.5)*dpr,centerY*dpr);
  c.scale(dpr*scale,dpr*scale);c.translate(-C,-335);
  Y=335+(rect.top+rect.height*.5-centerY)/scale;
  const t=(now-firstFrame)/1000;
  if(t>=3.35){stop();return}
  if(isFinal){
   // Keep the central victory sprite and ALL CLEAR animation visible.
   const a=gate(t,.46,.74,2.12,2.46);
   const wide=width>height*1.15;
   const y=(height*.445-centerY)/scale+335;
   const w=Math.min(218,width/scale*(wide ? .234 : .346),height/scale*.254);
   const dx=width/scale*(wide ? .287 : .302);
   const target=Y;
   if(a>0)banner(C,335+(height*.704-centerY)/scale,'相簿集齐  +'+ids.length,a);
   for(let i=0;i<count;i++){
    const f=t-i*.1,k=ramp(f,.53,.92),out=blend(u(f,2.12,2.54)),side=i?1:-1;
    group(C+side*dx*(1-out),mix(y+26*(1-k),target,out),(.87+.13*k)*(1-.94*out),side*.09*(1-out),k*(1-u(out,.8,1)),()=>{
     print(i,w,ramp(f,.67,1.19),u(f,1.16,1.69))
    });
   }
  }else develop(t);
  const land=count===1?2.54:2.64;
  if(t>=land){
   if(!landed){
    landed=true;
    arrival=anchor.animate([{transform:'scale(1)'},{transform:'scale(1.055)',color:'#fff5cf',offset:.28},{transform:'scale(1)'}],{duration:360});
   }
   sparks(C,Y,t-land,84,12,.6);
   if(!isFinal)for(const sign of [-1,1])sparks(C+sign*rect.width/(2*scale),Y,t-land,53,9);
  }
  raf=requestAnimationFrame(frame);
 }
 Promise.all(shown.map(loadPhoto)).then(loaded=>{
  if(stopped)return;
  photos.push(...loaded);document.body.appendChild(board);
  firstFrame=Math.max(start+(isFinal?0:500),performance.now()-380);
  raf=requestAnimationFrame(frame)
 }).catch(stop);
}

  function refresh(){
    const count=album.ids.length;
    $('album-progress').textContent=count+' / '+total;
    home.classList.toggle('complete',count===total);
    result.hidden=!picks.length;
    result.classList.toggle('fresh',!!picks.length);
    result.setAttribute('aria-live','polite');
    if(picks.length){
      result.innerHTML='<b aria-hidden="true">NEW</b>新照片 +'+picks.length+'<span>翻看相簿</span>';
    }else result.replaceChildren();
  }
  function openAlbum(button){
    if(dialog.open)return;
    cancelReveal();
    album.sync();
    $('album-progress').textContent=album.ids.length+' / '+total;
    opener=button;
    dialog.showModal();
    if(embedded)frame.srcdoc=JSON.parse(embedded.textContent);
    else frame.src='album/index.html';
  }
  function closeAlbum(){
    dialog.close();
    frame.removeAttribute('srcdoc');frame.removeAttribute('src');
    for(const url of urls.values())URL.revokeObjectURL(url);
    urls.clear();
    picks=[];level=0;
    result.classList.remove('fresh');
    result.textContent='翻看相簿　·　'+album.ids.length+' / '+total;
    opener?.focus({preventScroll:true});
  }
  window.addEventListener('message',e=>{
    if(!dialog.open||e.source!==frame.contentWindow)return;
    if(e.data?.type==='album-ready'){
      frame.contentWindow.postMessage({type:'album-open',ids:album.ids,picks,level,persistent:album.persistent},'*');
      frame.focus();
    }else if(e.data?.type==='album-close')closeAlbum();
  });
  dialog.addEventListener('cancel',e=>{e.preventDefault();closeAlbum()});
  window.addEventListener('keydown',e=>{
    if(dialog.open||([result,home,start].includes(e.target)&&['Enter','Space'].includes(e.code)))e.stopImmediatePropagation();
  },true);
  for(const b of [home,start,result])b.onclick=e=>{e.stopPropagation();openAlbum(b)};
  window.addEventListener('storage',e=>{
    if(e.key!=='neon-jelly-story-album-v3')return;
    album.sync();
    $('album-progress').textContent=album.ids.length+' / '+total;
    home.classList.toggle('complete',album.ids.length===total);
  });
  window.jellyAlbum={
    photo(id){
      if(!album.ids.includes(id))return '';
      if(!urls.has(id)){
        const raw=atob($('album-photo-'+id).textContent),buf=new Uint8Array(raw.length);
        for(let i=0;i<buf.length;i++)buf[i]=raw.charCodeAt(i);
        urls.set(id,URL.createObjectURL(new Blob([buf],{type:'image/png'})));
      }
      return urls.get(id);
    },
    stopReward(){cancelReveal()},
    settle(won,n){
      cancelReveal();level=won?n:0;picks=album.clear(level);refresh();
      if(picks.length)showReward(picks,level===9);
    },
    finale(){if(level===9&&album.ids.length===total)openAlbum(home)}
  };
  refresh();
})();
