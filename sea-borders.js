// 两条像素海景按实际活动边界缩放。独立的伪随机序列不影响出牌和敌人。
const H = 48;
let surface, bed, lastFrame = -1;
function strip(w) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = H;
  return canvas.getContext('2d');
}
function paint(top, bottom, phase) {
  const w = top.canvas.width;
  let seed = 1397;
  const random = n => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296 * n) | 0;
  const box = (c, color, x, y, dx=1, dy=1) => {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), dx, dy);
  };
  top.clearRect(0, 0, w, H);
  bottom.clearRect(0, 0, w, H);
  // 从水下看水面。短折线反射随波错开，光束向下淡出。
  const ripple = x => Math.round(1.4*Math.sin(x*.063+phase)+.8*Math.sin(x*.203-phase));
  for (let y=0; y<H; y++) {
    const light = (1 - y/H)**2;
    box(top, 'rgba(7,97,144,'+light*.77+')', 0, y, w, 1);
  }
  for (let x=-18; x<w+40; x+=28+random(64)) {
    const size=3+random(12), depth=22+random(24), swing=random(8);
    for (let y=1; y<depth; y++) {
      const left=x - Math.floor(y*.51+Math.sin(phase+swing)*2.5);
      top.globalAlpha=(1-y/depth)**1.5;
      box(top,'#56ceff26',left,y,size+(y>>3));
      box(top,'#82ffff22',left+size+3,y,2);
    }
    top.globalAlpha=1;
  }
  for(let x=0;x<w;x++) {
    const y=4+ripple(x);
    box(top,'#18638b',x,0,1,y);
    box(top,'#3396ae',x,y-1);
    box(top,'#31b3c2',x,y);
    if (Math.sin(x*.14+phase)>.02) box(top,'#71e2e0',x,y);
    if (Math.cos(x*.055-phase)>.12) box(top,'#1681a2',x,7+ripple(x+15),1,2);
  }
  for(let row=0;row<4;row++) {
    for(let x=-14;x<w;x+=7+random(15+row*9)) {
      const sx=x+Math.round(Math.sin(phase+row+x)*3);
      const y=2+row*3+ripple(x+row*7), len=3+random(14);
      const c=['#5ecddd','#adfafa','#2fa6c0','#14779b'][row];
      box(top,c,sx,y,len);
      box(top,c,sx+len,y-1,2+random(5));
      if(!random(3)) box(top,'#76e7e8',sx-3,y+2,2);
    }
  }
  // 留出开阔的暗色海床，只在少数礁石上画植物。
  const seafloor = x => Math.round(43+1.55*Math.sin(.039*x)+1.35*Math.sin(.085*x));
  for(let x=0; x<w; x+=2) {
    const y=seafloor(x);
    box(bottom,'#0a1d35',x,y-2,2,10);
    box(bottom,'#12304a',x,y,2,8);
    box(bottom,'#1d3d5a',x,y,2);
    box(bottom,'#0b1931',x,y+3,2,6);
  }
  for(let x=0; x<w; x+=5+random(10)) {
    const y=seafloor(x);
    box(bottom,'#30526d',x,y-1,1+random(4));
    box(bottom,'#1b3958',x+2,y+2,2);
  }
  function rock(x,y,r) {
    const h=Math.ceil(r*.51);
    for(let i=0;i<h;i++) {
      const a=r-Math.floor((i/h)**2*r*.59);
      box(bottom,i<h*.4?'#0d203b':'#153252',x-a,y-i,2*a);
      box(bottom,'#214567',x-a,y-i,Math.max(2,a>>1));
    }
    box(bottom,'#36728a',x-(r>>1),y-h,r);
    box(bottom,'#285a74',x-(r>>1)-2,y-h+1,r+4);
    box(bottom,'#407f90',x-(r>>1),y-h,r>>1);
  }
  // 分叉鹿角珊瑚。用位置变化代替整条海床的重复铺排。
  function fan(x,y,pal,flip,size) {
    const paths=[
      [[0,0],[0,-5],[2,-7],[2,-11],[0,-13],[0,-20],[-2,-22],[-2,-25]],
      [[0,-6],[-5,-6],[-8,-9],[-8,-15],[-10,-17],[-10,-21]],
      [[-8,-12],[-5,-15],[-5,-18]],
      [[-8,-10],[-12,-10],[-15,-13],[-15,-17]],
      [[2,-10],[6,-10],[9,-13],[9,-18],[11,-20],[11,-23]],
      [[8,-13],[13,-13],[15,-15],[15,-17]],
      [[0,-16],[4,-19],[4,-22]],
      [[2,-7],[7,-5],[12,-5],[14,-7],[14,-9]]
    ];
    for(let k=0;k<paths.length;k++) {
      const line=paths[k];
      for(let j=1;j<line.length;j++) {
        const [a,b]=line[j-1], [c,d]=line[j];
        const steps=Math.max(Math.abs(c-a),Math.abs(d-b));
        for(let i=0;i<=steps;i++) {
          const px=x+flip*size*(a+(c-a)*i/steps), py=y+size*(b+(d-b)*i/steps);
          const end=j===line.length-1 && i>=steps-1;
          box(bottom,pal[0],px-1,py,k===0?4:3,2);
          box(bottom,end?pal[2]:pal[1],px-1,py,k<2 || end?2:1,2);
        }
      }
    }
  }
  function kelp(x,y,h) {
    for (let j=-1;j<=1;j++) {
      const length=h-Math.abs(j)*(4+random(8));
      for(let i=0;i<length;i++) {
        const t=i/length;
        const px=x+j*(3+5*t)+(1.1+t)*Math.sin(i*.31+phase+j);
        const shade=j===0?'#199482':'#146677';
        const tip=j===0?'#55d3ab':'#259995';
        box(bottom,shade,px,y-i,2,1);
        box(bottom,tip,px,y-i,1);
        if(i%5===2 && i+3<length) {
          const sign=i%10===2?-1:1;
          box(bottom,shade,px+sign*2,y-i-1,3,2);
          box(bottom,tip,px+sign*3,y-i-2,2,2);
          box(bottom,tip,px+sign*4,y-i-3);
        }
      }
    }
  }
  const colors=[['#852957','#e75b88','#ffb5aa'],['#533889','#a370e3','#f3b2ff'],['#953a54','#fb805c','#ffdb94']];
  const groups=Math.max(1,Math.round(w/158));
  const positions = [null, [.2], [.13,.59], [.10,.40,.71]][groups];
  for(let i=0;i<groups;i++) {
    const x=Math.round(w*(positions?.[i] ?? (i+[.32,.34,.15,.08][i%4])/groups));
    const sign=i%2===0?1:-1;
    const y=seafloor(x);
    rock(x,y+1,14);
    rock(x+sign*15,y+1,9);
    if (i%4!==1) fan(x,y-4,colors[[0,2,1,2][i%4]],sign,i%4===0?1:.77);
    kelp(x+sign*(i%4===1?3:17),y-2,i%4===1?31:17+random(10));
    rock(x-5,y+2,8);
    rock(x+sign*14,y+1,5);
    // 一小片低矮叶丛，轮廓和高水草区分开。
    for(let k=-2;k<=2;k++) {
      const length=4+random(6);
      for(let j=0;j<length;j++) {
        const px=x-sign*13+k*(1+j*.41);
        box(bottom,'#105066',px,y-j,2);
        if (j>length*.45) box(bottom,'#229995',px,y-j);
      }
    }
    for(let b=0;b<3;b++) {
      const t=(b/3+i*.23+phase/(Math.PI*2))%1, r=b===1 && groups>3?2:1;
      const bx=x-sign*(15+Math.sin(t*8)*3);
      const by=y-7-t*31;
      bottom.globalAlpha=Math.sin(t*Math.PI)*.83;
      box(bottom,'#3187a1',bx-r,by-r+1,r*2+1,r*2-1);
      box(bottom,'#3187a1',bx-r+1,by-r,r*2-1,r*2+1);
      box(bottom,'#071a2b',bx-r+1,by-r+1,r*2-1,r*2-1);
      box(bottom,'#9be4ef',bx-r,by-r,r);
      bottom.globalAlpha=1;
    }
  }
}
export function drawSeaBorders(ctx,w,h,margin,seconds) {
  const height = Math.round(margin);
  if (!height || !w) return;
  const width = Math.ceil(w * H / height);
  if (surface?.canvas.width !== width) {
    surface=strip(width);
    bed=strip(width);
    lastFrame=-1;
  }
  const frame=Math.floor(seconds*6)%24;
  if (frame!==lastFrame) {
    paint(surface,bed,frame*Math.PI/12);
    lastFrame=frame;
  }
  ctx.save();
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(surface.canvas,0,0,w,height);
  ctx.drawImage(bed.canvas,0,h-height,w,height);
  ctx.restore();
}
