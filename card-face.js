import { params } from './game-config.js';

// 保留每层原画和左上角珍珠。规则栏使用原卡 270 × 360 的设计坐标。
function rules(id) {
  switch (id) {
    case 'soft': return ['撞小鱼伤害', '每层 −' + params.fishReductionPerCard + ' AP'];
    case 'armor': return ['撞鲨鱼伤害', '每层 −' + params.sharkReductionPerCard + ' AP'];
    case 'time': return ['每关开局额外加血', '每层 +' + params.bonusPerCard + ' AP，最多两层', '受伤先扣额外血量'];
    case 'rebound': return ['致命免死，按上限恢复', params.reboundPercent, '每轮一次，四舍五入'];
    case 'dance': {
      const rates = params.dodgePercent;
      return ['小鱼、章鱼、鲨鱼闪避率', rates, '首层 ' + rates[0] + '%，每层再加 ' + (rates[1] - rates[0]) + '%'];
    }
  }
}

export function cardFace(image, id, level) {
  const lines = rules(id);
  if (!lines) return image;
  const face = document.createElement('span');
  face.dataset.cardFace = id;
  face.style.cssText = 'position:relative;aspect-ratio:3/4;vertical-align:top';
  image.style.cssText = 'display:block;width:100%;height:100%;border:0;box-shadow:none;image-rendering:pixelated';
  const label = document.createElement('canvas');
  const short = lines.length === 2;
  label.width = 232;
  label.height = short ? 52 : 66;
  label.setAttribute('aria-hidden','true');
  label.style.cssText = 'position:absolute;left:7%;width:86%;background:#2e1052;image-rendering:pixelated;pointer-events:none';
  label.style.top = (short ? 292 : 276) / 360 * 100 + '%';
  label.style.height = label.height / 360 * 100 + '%';
  const ctx = label.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 ' + (short ? 20 : 18) + 'px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.letterSpacing = '1px';
  lines.forEach((line, i) => {
    ctx.fillStyle = '#fff';
    if (Array.isArray(line)) drawRates(ctx, line, level);
    else ctx.fillText(line, 116, short ? 13 + 25*i : 11 + 21.5*i, 230);
  });
  // 把字缘限制为四档透明度，保留小字的笔画间隙。
  const glyphs = ctx.getImageData(0, 0, label.width, label.height);
  for (let i = 3; i < glyphs.data.length; i += 4) glyphs.data[i] = Math.round(glyphs.data[i] / 85) * 85;
  ctx.putImageData(glyphs, 0, 0);
  face.append(image, label);
  return face;
}

function drawRates(ctx, rates, level) {
  // 逐格绘制 5×7 数字和分隔符，连同中文一起随卡面像素缩放。
  const digits = {
    '0':[14,17,17,17,17,17,14], '1':[4,12,4,4,4,4,14],
    '2':[14,17,1,2,4,8,31], '3':[30,1,1,14,1,1,30],
    '4':[2,6,10,18,31,2,2], '5':[31,16,16,30,1,1,30],
    '6':[14,16,16,30,17,17,14], '7':[31,1,2,4,8,8,8],
    '8':[14,17,17,14,17,17,14], '9':[14,17,17,15,1,1,14],
    '%':[17,1,2,4,8,16,17], '/':[1,1,2,4,8,16,16]
  };
  function glyph(ch, x) {
    digits[ch].forEach((mask, row) => {
      for (let j=0; j<5; j++) if (mask & (16 >> j)) ctx.fillRect(x+2*j, 26+2*row, 2.7, 2.35);
    });
    if (ch === '%') {
      ctx.fillRect(x, 26, 4, 4);
      ctx.fillRect(x+6, 36, 4, 4);
    }
  }
  rates.forEach((rate, i) => {
    const x = 15 + 56 * i;
    ctx.fillStyle = '#fff';
    if (i) glyph('/', x - 16);
    if (level === i + 1) ctx.fillStyle = '#ffe075';
    [...(rate + '%')].forEach((ch, j) => glyph(ch, x + (rate < 10 ? 6 : 0) + 12*j));
  });
}
