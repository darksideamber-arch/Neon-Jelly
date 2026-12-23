import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
// 游戏支持鼠标或 WASD 移动；左右键技能在两种模式下保持一致。

import { params, ASCII_RAMPS } from './game-config.js';
import { cardFace } from './card-face.js';
import { drawSeaBorders } from './sea-borders.js';

// 参数设置面板已移除：游戏参数在代码中固定，玩家不可在运行时修改（防作弊）。
// params 仍作为内部数值表使用；原 GUI 控制器不再创建。
const gui = null;

// ==================== 2. Three.js 立体光照场景 ====================
const glWrap = document.getElementById('gl-wrap');
const asciiCanvas = document.getElementById('ascii-canvas');
const asciiCtx = asciiCanvas.getContext('2d', { alpha: false });

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 0.35, 8.8);

let renderW = 160;
let renderH = 90;
let lastCellSize = params.charCellSize;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
glWrap.appendChild(renderer.domElement);

const renderTarget = new THREE.WebGLRenderTarget(renderW, renderH, {
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  format: THREE.RGBAFormat,
  type: THREE.UnsignedByteType,
  depthBuffer: true,
  stencilBuffer: false
});
let pixelBuffer = new Uint8Array(renderW * renderH * 4);

const controls = new OrbitControls(camera, asciiCanvas);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.minDistance = 4.5;
controls.maxDistance = 15.0;

const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
keyLight.position.set(4.5, 6.5, 5.5);
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0xffffff, 1.5);
rimLight.position.set(-5.0, 2.0, -4.5);
scene.add(rimLight);

function createShadedMaterial(baseGradT, isBubble = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLightDir1: { value: keyLight.position.clone().normalize() },
      uLightDir2: { value: rimLight.position.clone().normalize() },
      uBaseGradT: { value: baseGradT },
      uIsBubble: { value: isBubble ? 1.0 : 0.0 },
      uTime: { value: 0 },
      uHitFlash: { value: 0 }   // 受击闪烁：1=正在闪，0=正常
    },
    vertexShader: `
      varying vec3 vNormalWorld;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = viewMatrix * worldPos;
        vViewPos = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uLightDir1;
      uniform vec3 uLightDir2;
      uniform float uBaseGradT;
      uniform float uIsBubble;
      uniform float uTime;
      uniform float uHitFlash;

      varying vec3 vNormalWorld;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewPos);

        float diff1 = max(dot(N, uLightDir1), 0.0);
        float diff2 = max(dot(N, uLightDir2), 0.0) * 0.45;
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.4);

        vec3 H1 = normalize(uLightDir1 + V);
        float spec = pow(max(dot(N, H1), 0.0), 28.0);

        float shade;
        if (uIsBubble > 0.5) {
          // 立体泡泡：球面受光与高光明显，球体内部留出暗部球面立体感
          shade = clamp(0.06 + diff1 * 0.68 + fresnel * 0.72 + spec * 0.85, 0.0, 1.0);
        } else {
          float waveMod = 0.5 + 0.5 * sin(vLocalPos.y * 8.0 - uTime * 2.5 + vLocalPos.x * 5.0);
          shade = clamp(0.13 + diff1 * 0.88 + diff2 + fresnel * 0.45 + spec * 0.35 + (waveMod - 0.5) * 0.14, 0.0, 1.0);
        }

        float heightT = clamp((1.3 - vLocalPos.y) / 4.2, 0.0, 1.0);
        float gradT = clamp(uBaseGradT * 0.5 + heightT * 0.5, 0.0, 1.0);

        // 受击闪烁：撞到掉血目标时，约 14Hz 方波让水母明暗急剧交替（经典受击闪白/隐没）
        if (uHitFlash > 0.5) {
          float flick = step(0.5, fract(uTime * 14.0));
          shade = clamp(shade * mix(0.16, 1.7, flick), 0.0, 1.0);
        }

        // 蓝通道只作水母遮罩，让金刚变色不影响背景气泡。
        gl_FragColor = vec4(shade, gradT, 1.0 - uIsBubble, 1.0);
      }
    `,
    side: THREE.DoubleSide
  });
}

const jellyfishGroup = new THREE.Group();
scene.add(jellyfishGroup);

// --- 1) 圆润半透明伞盖 ---
const bellGeo = new THREE.SphereGeometry(1.42, 52, 32, 0, Math.PI * 2, 0, Math.PI * 0.55);
const bellOrigPos = bellGeo.getAttribute('position').array.slice();
const bellMat = createShadedMaterial(0.08, false);
const bellMesh = new THREE.Mesh(bellGeo, bellMat);
bellMesh.position.y = 0.72;
jellyfishGroup.add(bellMesh);

// --- 2) 多条飘逸分离且加粗的触须 ---
const tentacleCount = 13;
const tentacleSegs = 64;
const tentacleData = [];

for (let t = 0; t < tentacleCount; t++) {
  const ratio = t / tentacleCount;
  const isOuter = t % 2 === 0;
  const baseAngle = ratio * Math.PI * 2 + (isOuter ? 0.0 : 0.24);
  const anchorRadius = isOuter ? 0.92 + (t % 3) * 0.18 : 0.45 + (t % 2) * 0.16;
  const length = isOuter ? 3.2 + (t % 4) * 0.38 : 2.2 + (t % 3) * 0.32;
  // 明显加粗触须宽度（外圈约 0.20，内圈约 0.14），可通过滑块继续调节
  const baseWidth = isOuter ? 0.20 + (t % 2) * 0.04 : 0.14 + (t % 2) * 0.03;

  const geo = new THREE.PlaneGeometry(baseWidth, length, 3, tentacleSegs);
  const mat = createShadedMaterial(0.35 + ratio * 0.55, false);
  const mesh = new THREE.Mesh(geo, mat);
  jellyfishGroup.add(mesh);

  tentacleData.push({
    mesh,
    geo,
    origPos: geo.getAttribute('position').array.slice(),
    baseAngle,
    anchorRadius,
    length,
    phase: t * 1.15,
    isOuter
  });
}

// --- 3) 立体 3D 泡泡群（向四周广域分散，减少聚集在水母周边） ---
const MAX_BUBBLES = 45;
const bubblePool = [];
const bubbleSphereGeo = new THREE.SphereGeometry(1, 20, 16);

for (let i = 0; i < MAX_BUBBLES; i++) {
  const h1 = Math.sin(i * 37.17 + 1.3) * 43758.5453;
  const h2 = Math.sin(i * 93.41 + 2.7) * 24634.6345;
  const h3 = Math.sin(i * 61.29 + 4.1) * 19283.4712;
  const r1 = h1 - Math.floor(h1);
  const r2 = h2 - Math.floor(h2);
  const r3 = h3 - Math.floor(h3);

  // 让泡泡分布在左右两侧、上下远端与前后景深，避免集中在中心水母附近
  const sideSign = i % 2 === 0 ? 1 : -1;
  const xBase = sideSign * (2.6 + r1 * 5.8);
  const yOffset = (r2 - 0.5) * 8.4;
  const zBase = -1.2 - r3 * 4.5;

  const mat = createShadedMaterial(r2, true);
  const mesh = new THREE.Mesh(bubbleSphereGeo, mat);
  const baseScale = (0.16 + r3 * 0.30) * params.bubbleSize;
  mesh.scale.setScalar(baseScale);
  scene.add(mesh);

  bubblePool.push({
    mesh,
    xBase,
    yOffset,
    zBase,
    speed: 0.35 + r1 * 0.5,
    baseScale,
    phase: i * 1.43
  });
}

// ==================== 3. 鼠标 / WASD 操控状态 ====================
let inputMode = null;         // 'mouse' | 'keyboard'；每轮开局由玩家选择
let mouseActive = false;
let mouseDefenseArmed = true; // 松开左键后才重新武装
let mousePoint = null; // 记录画布上的实际指针，开场结束后第一次移动才接管
const moveKeys = { KeyW: false, KeyA: false, KeyS: false, KeyD: false };
let keyHold = 0, lastKeyX = 0, lastKeyY = 0;
let previousPull = 0;
let lastPointer = null;
let pointerOffsetX = 0, pointerOffsetY = 0;

let leftDetected = false;

// 鼠标映射到 [-1..1]，控制水母漂浮跟随移动
let targetFollowX = 0;
let targetFollowY = 0;
// 开场和结束动画的参考位置
let lastFollowX = 0;
let lastFollowY = 0;
let smoothFollowX = 0;
let smoothFollowY = 0;
// 上一帧位置（用于计算移动速度，让水母跟随移动时有自然的轻微前倾/侧倾）
let prevFollowX = 0;
let prevFollowY = 0;
let velX = 0;
let velY = 0;
let lastTrailBubbleMs = 0;   // 移动气泡尾迹的节流时间戳
let lastIntroBubbleMs = 0;   // 开场动画 ASCII 字符泡泡的节流时间戳

const startSubEl = document.getElementById('start-sub');
const defenseRuleEl = document.getElementById('defense-rule');
const ruleMoveEl = document.getElementById('rule-move');
const ruleWinEl = document.getElementById('rule-win');
document.getElementById('rule-life').textContent =
  `首关 ${params.maxPoints} AP，第 ${params.difficultyMax} 关上限 ${params.pointsCap}，过关恢复已损血量的 ${Math.round(params.clearHealRatio * 100)}%`;
document.getElementById('rule-cat').textContent =
  `吃猫 +${params.flowerBonus} AP，满血时每三关一档，依次获得 ${params.fullHpCatPearls.join('、')} 颗珍珠`;
const startHintEl = document.getElementById('start-hint');
const modePromptEl = document.getElementById('mode-prompt');
// 每帧只处理最新一次移动。画布铺满视口，CSS 像素和渲染分辨率可以不同。
function updateMouseFollow(e) {
  // 左右键交叠时浏览器也会发 pointermove，按键本身不应移动水母。
  if (e.pointerType === 'mouse' && e.button !== -1) return;
  if (inputMode !== 'mouse' || !mouseActive || !game.started || game.over || game.paused
      || game.rewardOpen || game.levelIntroOpen || game.quitPromptOpen || introIsActive()) return;
  mousePoint = { x: e.clientX, y: e.clientY };
  leftDetected = true;
}
window.addEventListener('pointermove', updateMouseFollow, { passive: true });

function resetMoveKeys() {
  for (const code of Object.keys(moveKeys)) moveKeys[code] = false;
  keyHold = lastKeyX = lastKeyY = 0;
  mousePoint = lastPointer = null;
  pointerOffsetX = pointerOffsetY = 0;
}

// 屏幕横纵轴共用一个速度，Y 在上下半区的归一化跨度不同。
function followYWorld(full, value) {
  return value * (value >= 0 ? full.spanYHigh : full.spanYLow);
}
function normalizeFollowY(full, value) {
  return THREE.MathUtils.clamp(value / (value >= 0 ? full.spanYHigh : full.spanYLow), -1, 1);
}
function updateKeyboardFollow(dt, nowMs, full, unit, drift) {
  const dx = Number(moveKeys.KeyD) - Number(moveKeys.KeyA);
  const dy = Number(moveKeys.KeyW) - Number(moveKeys.KeyS);
  const mag = Math.hypot(dx, dy);
  if (!mag || dx * lastKeyX + dy * lastKeyY < 0) keyHold = 0;
  lastKeyX = dx;
  lastKeyY = dy;
  // 仅起步加速。松键、反向和贴边时绝不积攒下一帧的位移。
  const ramp = 0.55 + 0.45 * Math.min(1, keyHold / params.keyboardRampSec);
  if (mag) keyHold += dt;
  const step = mag ? params.keyboardMoveSpeed * window.innerHeight * unit * dt *
      ramp * playerMoveScale() * movementBoost(nowMs) / mag : 0;
  smoothFollowX = THREE.MathUtils.clamp(smoothFollowX + dx * step / full.spanX + drift,
    full.capMinX / full.spanX, full.capMaxX / full.spanX);
  smoothFollowY = normalizeFollowY(full, followYWorld(full, smoothFollowY) + dy * step);
  targetFollowX = lastFollowX = smoothFollowX;
  targetFollowY = lastFollowY = smoothFollowY;
}
window.addEventListener('keydown', (e) => {
  if (inputMode !== 'keyboard' || !(e.code in moveKeys)) return;
  moveKeys[e.code] = true;
  if (game.started && !game.over) e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  if (e.code in moveKeys) moveKeys[e.code] = false;
});
// 金刚模式用鼠标右键触发 → 全局屏蔽浏览器右键菜单，避免菜单弹出抢焦点
window.addEventListener('contextmenu', (e) => {
  if (gui && gui.domElement && gui.domElement.contains(e.target)) return;  // CONFIG 面板保留原生右键
  e.preventDefault();
});

// 左右键重叠时浏览器只发 pointermove，按 buttons 位变化分别处理按下与松开。
let skillButtons = 0;
let pendingDiamondAt = 0;
let diamondNoticeUntil = 0;
let diamondWasActive = false;
const DIAMOND_BUFFER_MS = 85;
function diamondComboWindowMs() { return Math.max(60, Math.round(params.diamondComboWindow)); }
function resetMouseButtons() {
  resetDefense();
  resetMoveKeys();
}
function isInteractiveUiTarget(target) {
  return !!(target && target.closest && target.closest('button, a, input, select, textarea, [role="button"], .up-card, .uc-price'));
}
function canUseAbilities() {
  return game.started && !game.over && !game.paused && !introIsActive() &&
    !game.rewardOpen && !game.rewardPending && !game.quitPromptOpen && !game.levelIntroOpen && !game.runSummaryOpen;
}
function handleSkillPointer(e) {
  if (e.pointerType === 'touch' && !e.isPrimary) return;
  const next = e.buttons & 3;
  const changed = skillButtons ^ next;
  if (!changed) return;
  skillButtons = next;
  const now = performance.now();
  // 在按钮上松手也必须收盾并取消预输入。
  if ((changed & 1) && !(next & 1)) {
    mouseDefenseArmed = true;
    setDefending(false, now);
  }
  if (!(next & 2)) pendingDiamondAt = 0;
  if (!canUseAbilities() || isInteractiveUiTarget(e.target)) return;

  // 焦点恢复时普通移动事件可能仍带着按键，必须有对应的按下边沿。
  if ((changed & next & 1) && e.button === 0 && params.defenseEnabled && mouseDefenseArmed) {
    setDefending(true, now);
    mouseDefenseArmed = false;
    if (e.cancelable) e.preventDefault();
  }
  if ((changed & next & 2) && e.button === 2 && !triggerDiamond(now) && now >= game.diamondUntil) {
    const left = game.diamondReadyAt - now;
    if (diamondStacks() && left > 0 && left <= DIAMOND_BUFFER_MS) pendingDiamondAt = game.diamondReadyAt;
    else diamondNoticeUntil = now + (left > 0 ? 310 : 700);
  }
}
for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
  window.addEventListener(type, handleSkillPointer, { passive: false });
}
// 指针被系统取消 / 窗口失焦 / 切后台 → 复位按键状态，避免「卡住按住」导致误触发或漏触发（增强④）
window.addEventListener('pointercancel', resetMouseButtons);
window.addEventListener('blur', resetMouseButtons);
document.addEventListener('visibilitychange', () => { if (document.hidden) resetMouseButtons(); });

// 键盘备用通道：方向键 ← → 同时按住同样触发金刚（主触发是鼠标右键）
// 用途：极少数没有右键输入的环境下仍留一条键盘通道
let keyLeftHeld = false, keyRightHeld = false;
let keyLeftDownAt = 0, keyRightDownAt = 0;
window.addEventListener('keydown', (e) => {
  if (e.repeat || (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') || !canUseAbilities()) return;
  const now = performance.now();
  if (e.code === 'ArrowLeft') { keyLeftHeld = true; keyLeftDownAt = now; }
  else { keyRightHeld = true; keyRightDownAt = now; }
  const both = (keyLeftHeld && keyRightHeld) ||
    (keyLeftDownAt && keyRightDownAt && Math.abs(keyLeftDownAt - keyRightDownAt) <= diamondComboWindowMs());
  if (both && triggerDiamond(now)) e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft') keyLeftHeld = false;
  if (e.code === 'ArrowRight') keyRightHeld = false;
});

// ==================== 5. 黑白两色渐变 / 可选彩色 + ASCII 渲染 ====================
// 水母与尾迹气泡共用的 ASCII 配色逻辑：明暗 shaded + 渐变位置 gradT → 最终 rgb 字符串。
// 黑白模式：越亮越偏荧光粉、暗部灰白；彩色模式：沿渐变色带取色。
function asciiJellyColor(shaded, gradT) {
  const s = Math.max(0, Math.min(1, shaded));
  if (params.blackWhiteMode) {
    const bwVal = Math.max(0.18, Math.min(1.0, s * (1.08 - gradT * 0.42)));
    const v = Math.round(bwVal * 255);
    if (params.pinkAccent > 0) {
      const pinkMix = params.pinkAccent * Math.pow(bwVal, 1.35);
      const PR = 255, PG = 64, PB = 160;   // 荧光粉 #FF40A0
      const r = Math.round(v + (PR - v) * pinkMix);
      const g = Math.round(v + (PG - v) * pinkMix);
      const b = Math.round(v + (PB - v) * pinkMix);
      return `rgb(${r},${g},${b})`;
    }
    return `rgb(${v},${v},${v})`;
  }
  const hue = lerpHueShortest(params.gradColorA, params.gradColorB, gradT);
  const lVal = Math.max(0.25, Math.min(0.88, 0.25 + s * 0.62));
  const [cr, cg, cb] = hslToRgb(hue, 0.88, lVal);
  return `rgb(${cr},${cg},${cb})`;
}

function lerpHueShortest(hueA, hueB, t) {
  let diff = hueB - hueA;
  if (diff > 0.5) diff -= 1.0;
  if (diff < -0.5) diff += 1.0;
  const h = (hueA + diff * t) % 1.0;
  return h < 0 ? h + 1.0 : h;
}

function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = h * 6;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0, g1 = 0, b1 = 0;

  if (hp >= 0 && hp < 1) { r1 = c; g1 = x; b1 = 0; }
  else if (hp >= 1 && hp < 2) { r1 = x; g1 = c; b1 = 0; }
  else if (hp >= 2 && hp < 3) { r1 = 0; g1 = c; b1 = x; }
  else if (hp >= 3 && hp < 4) { r1 = 0; g1 = x; b1 = c; }
  else if (hp >= 4 && hp < 5) { r1 = x; g1 = 0; b1 = c; }
  else { r1 = c; g1 = 0; b1 = x; }

  const m = l - c * 0.5;
  return [
    Math.max(0, Math.min(255, Math.round((r1 + m) * 255))),
    Math.max(0, Math.min(255, Math.round((g1 + m) * 255))),
    Math.max(0, Math.min(255, Math.round((b1 + m) * 255)))
  ];
}

function resizeAsciiViewport() {
  const w = Math.max(320, window.innerWidth);
  const h = Math.max(240, window.innerHeight);
  asciiCanvas.width = w;
  asciiCanvas.height = h;

  const cell = Math.max(7, params.charCellSize);
  renderW = Math.max(64, Math.floor(w / cell));
  renderH = Math.max(48, Math.floor(h / cell));

  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(renderW, renderH, false);

  renderTarget.setSize(renderW, renderH);
  pixelBuffer = new Uint8Array(renderW * renderH * 4);
}

resizeAsciiViewport();

const diamondGold = ['#965523','#c48330','#e6a93e','#f4c75f','#ffdf86','#ffebaa'];
function renderAsciiFrame(cellSize, nowMs) {
  const golden = game.started && !game.over && nowMs < game.diamondUntil;
  const w = asciiCanvas.width;
  const h = asciiCanvas.height;

  const bgGrad = asciiCtx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, '#030a16');
  bgGrad.addColorStop(0.55, '#020610');
  bgGrad.addColorStop(1, '#010308');
  asciiCtx.fillStyle = bgGrad;
  asciiCtx.fillRect(0, 0, w, h);
  if (game.started && !game.over) {
    const margin = swimMargin(h, rangeScale());
    drawSeaBorders(asciiCtx, w, h, margin, game.stats.seconds);
  }

  renderer.readRenderTargetPixels(renderTarget, 0, 0, renderW, renderH, pixelBuffer);

  const ramp = ASCII_RAMPS[params.asciiRamp] || ASCII_RAMPS.shading;
  const maxIdx = ramp.length - 1;

  asciiCtx.font = `${Math.max(8, Math.round(cellSize * 1.02))}px "Jelly Pixel", monospace`;
  asciiCtx.textAlign = 'center';
  asciiCtx.textBaseline = 'middle';

  for (let gy = 0; gy < renderH; gy++) {
    const srcY = renderH - 1 - gy;
    const drawY = (gy + 0.5) * h / renderH;

    for (let gx = 0; gx < renderW; gx++) {
      const idx = (srcY * renderW + gx) * 4;
      const rawShade = pixelBuffer[idx] / 255;
      const gradT = pixelBuffer[idx + 1] / 255;

      if (rawShade > 0.04) {
        const shaded = Math.max(0, Math.min(1, Math.pow(rawShade, 1.0 / params.contrast)));
        const charIdx = Math.min(maxIdx, Math.floor(shaded * (maxIdx + 0.999)));
        const ch = ramp[charIdx];
        if (ch === ' ') continue;

        const drawX = (gx + 0.5) * w / renderW;

        if (golden && pixelBuffer[idx + 2] > 127) {
          asciiCtx.fillStyle = diamondGold[Math.floor(shaded * 5)];
        } else {
          asciiCtx.fillStyle = asciiJellyColor(shaded, gradT);
        }

        asciiCtx.fillText(ch, drawX, drawY);
      }
    }
  }
}

// 图片素材：从参考资料抠出的 5 种海洋生物（白底已抠成透明），内嵌为 data URL
const FISH_IMAGES = ["data:image/webp;base64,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", "data:image/webp;base64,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", "data:image/webp;base64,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", "data:image/webp;base64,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", "data:image/webp;base64,UklGRsQcAABXRUJQVlA4WAoAAAAQAAAA7wAAawAAQUxQSNsLAAAB8EbbtrFJ2rbNtfaOiMor7cyybdu2bdu2bdu2bd4oIwtX2XZkZcRee80fJ+M8jzrib0RMAIpTMOCRsSroPwcczc3QUQgaSpFiPtp346DtJwHlOMpB3sN3p1RpNwWWPHacSPkJuI+pl/tLR5tFdF7w5foditKrGPOTe86vA9pOqlj6m89ngKD8RhzPRDpvnRLaPhF6YH5xGCJKsMa3mUkaP5oa2i4B8zzLuwBFCVbMZ5mVPXylQ0JoBwnYcSJvQFCU4Yjjmaqwl+cpoK2nwMXkq0NFUYpl0OfM1Zg54d5lIaHFAobfzZ7uWRBQigOWZ2ZtJ3mUQKWVImb/lJN4ACLKcZSjmepgtsxX1wNUpVUilviWPXyjM0hJCriTVg9JI28eBiBIK0jAFk6z7lmgKMeCAV8zN8Cc+f3180wOSJS+EsXx9Jy5LyJKcsDyzGw8k/x9u/EAgvaJBFxI8+xvaJCyFOVYT02gG8nux3YYD0SVpknARex1GtdFRFlWPE1rBknPJH+8Zy4AEqQporiYvSTZPTmk+CQUg2LKX92bRLoZ2b3//MMAhCgNScQl7CWZ+S6KXwIKMuJiJvalG8nvX1yxE4AGqa8D+7OXVd4uPAkAVh9QCKovuPUJ6clJfnzzTiMBRKkjYjsmr3D+OhJSaAEYtPkbx8QiEAz6kbmPSLo5ye8eWHcwELVaxAbMzqqZKyIUmALDd/ovT4AWQcBiObMlczKSnx44DggKIGDB7uysnvymIlNgsx/IWxGlCKLuy9QaJN2M/OG4WYCAgGl/YmZN549dIgWlijlfJv27AaJod9EYI65rIZKeyJ7rZwQw5BUa68xcD6GYAnDaRJpNXBmKthYNAZVTv8PcSqQb+ethAwa8wsS6/IspRYsoYPwjpKW8HgLaV0MMAKALbX3V291sw0R+9hEz6898rytK4UjEyt/SPPEQdKBdNSoADJxy3SvfY6W3Ad3IzEZ7eRhi0ShwFmk0vqxR2kJCVADTrHTUPV91k2RK2dmeObNhT737QotFMfg45szsv80mitaXEAFghmOe7malpcxideeSCEWiGPkqk9PNV0ZAq0sIAEatdN4T3SRzsuws3sRt42RSHKqjXmMvSeORiGhxDQBGrnbNdySZzFnMmT8qAJWCEMHL7CVp/iA60NISFBi8xZ0/kczJnIXt/OGc8/ccBWgM0n4ScSUTK7ixxJYKAGY86zOSOTn/Bb+bazAABGm3iDuZSDL7Z8NFWkciMNmGd08izZzF7yklTvruycs2GwiEGLWNAk5nLyuN2yOiVSUAuvPHJC3zX9NZ+dnZY1CpUdsjYiMmrzC+G4O0iERg+MGvkmbOf1N3S0b+ev/1uy2EyhBDEGktiQMmuLHatohozQB07PUVmTP/jbORpE948NC5UV2jtFDEDTRWZn4EQUsGxYjDPyBT5r+1W0ok6W/fcuq6y44dASDGqNISEZsysWriqRJbQRXY/FPSnP/uni2x6t+/vHBmFyq1BRRT/J69inueHaHvJALrPEimzDLoOSXLJHn1IYceskgXpM8kDH6BmVUzP+4S9HkAZnyAtMwy6W6JJP2rcyBA1L6IOIK9rPU0tK+CYvgpvzIby6ellDI/H4jKqNIs0aE/WK6ReD5i34gCW3xNGsuqZ/vy3XffvHxeAIjSlIgzaKxj9z6KwFovkMlZev+5cJFRAII0FrBENq+V06LQPlDBiCvI7Cy3OeecyPzHq4cPBDRqfaJd7zOzprN7NKRpEiEHfMlsLMWeSPK/R0wFQGLUaiF2YSUaa2ef0CVotgLTP00aS7N7TuRft+8yNypjCAIAQz7MuY7EsxCaJBEDT/+LKbNcZyPpL1+99wKoutW1V71EZ23PE2cVbU4A5n2NNJZvt8TK18+/9eLJTyPJzDqNVyOgmRow7qpuJmc5d0uJlf8wp2Ss0/2fmaUpAdj0azKz1OeUjM4GM7/qgjSmihluJZOz/Dsb9jw/QkMKbPYtzdkvdS7QmGLmR8jEfqpxo8Zk1h9pzv6hu1kjzoWacAsnsT+Yk2WSdPO6MjeThro+ZY+XPbfkJDlx4quvkvR6jA+gIdnibzJ5ecspOUm+e/kWy00+Hlhsp7/odbh/NV60AcUcp/9CmpeznEnyz4ePWAZVRYDlknktGg9EbAAKTHnK16SVsGzkV6fusswUABBjEAFCJ7ZnqiP7hE5pBBqBoWc5aSXLjPzfjYYAgMaA2hJxI60WM1dEaASQCMx/k9FKVDaS7+0oQIxBUb+E8BpzLeOq0gRAAjDvkyzLnpzkbdt1QYKgiQHz/WNex4loSGJlZyew1z9ehjyT/GjPeQAENDngeqYamd8MFKlPUWfXJ8zlJlvOTv58xjJdgAZBs1Vnm5S9Go1bItYlGLXeesdfeOGFD7/91h90ltrMym+fng5AUPRlxDlMNZJf0oBu/zNLsLuTmR/vs+hiCwwEYhD0bZDZmGsYnxStKz7R8zvZk5Ll7KUlk2QP3xiBqoq+D7iCVi3zIzSoo6de50X2stx6by/526Lo1BAEragYNzF7Ffc/ZxKtq3L0O0y5jGRzz6knXz3bdFMvvOmUULRuwE60Kkw8CrEuEenA2NtJ8/JR+wpUFbSwxPgErUr2D8eq1FOpwNoTSPPS4GaZ2T7Zef4FVjzvmXd2jkFDVLR0kBl/tVzBxJMQG4EIhuzxDZnMS4GTZM5cDFUFbRmxKXureP52mEojQABG7fYtSfPWsFxkzt9ffuW/5PHoVA1RoG2BiGuZKmg8FrExSABG7fCgkeYtkFnkOf/vTEDncvNDUFXQnqIDX6NVeJ40j2hjgAQAcxz7N2nWR9l4xU20wurlnehQAII2V4z6gUaSxmfRFECiAjPc/TdplpvniTwPdxdXJldShQRF2wcs/iczSRqXR2gKAA3AtNs9RNKTJa/lXiuTX22OHWgsSjOzupy/rAhBQQYs9geNZOK9zQNUAWz34KusbimlZGROllKyXn571Gis3WNeCG7mJOm5Vvb3ZkRAYUYs9jsTSePWiE0DJAqAJQ6+6Qa3xKqTJrHms6OAA5M7C9ASSd668fp3kFYj8RB0oUAjFvqYicz8uEuleQBCQOWu5H0XX3LxRetPMeUqG21w5AUHbXwIsNYLpLPdPadM/njLlksBwErv0rzGkRqLBAGTP8tEGrdH7BMAIYYOHHg+6l8CWPcF0p3t7TmR5OO7jQEQQggYeC1pFcbtUSwI6LqW5jm/PShKH1UKoDHGGGKV+Xn5o6Qb2zsbye73r1sbQIgBAAKw0a80kpnzSSgWqOB8MhuPRmwBhIhKGbrmxrOtvNGpk8ieXvM2ytkSOfHDI6cLgEZBTQmY4SV6ZuJe6CgYSMAWP7PXfDmEFqhz8KKLH/1KYnVPlZZz63jO2d0ySX5+8rSdAEJA/RHhHDJl/3okQsEAEXN+zpS+6lRpoaqD59/8rLOff+1X1m3WHM85p5rOOj989eHDRwKIKmhYgYVeI3v48lB0FA0iRp5H8hqEVlKNiupjFtn3ssuuuPz+CV+w0rwxczaa3n9/wl9/3bNWBwAEETQ34D+nTWQP/2dqiBYMFFjxUfIghBaqFI0xqqD2f2aZedbNnyK9IfK3zz7/7O4bbz55hx2332HJeWeZAcAUUwIQjYLmB2Due0j+sD0QCwaiwPJX/L4+2lNCrFRU3+cHel1O22O+cbEjonENgj6WCGz4MclnpoNosQBBgNFTtUmdoqpRMftPluvKtiwqQ6weVBWAKlpRFUO3/4z87RQgaLEAIaIgO7EprR4605waRNCmARi65wvkcwsBUjCASDGgA7fT6mHirohoXwkAFtjtnYmProSyqjJNr3tdvm1bARIBYPojrj18MiknUDxPq4t7thkgGgXAYEVJDVi1tz7fp+0qNQaU14BnafVw20Iot0GW6s21nD9ODunnQPEmrUbidYjo7wasV4flNST0e6B4hVbFOAGC/m+QpZi8IvFihH4QAk6gVWQu2z+SgBdppPHNKOgXq4z9jZmJRyP2jxCwvlnKvdNA+0mI2Jrk9QjoN0eceu+mA0VKDQBWUDggwhAAAJBIAJ0BKvAAbAA+YSiQRaQiIZbZRmRABgSyhDgAyS7XVuys7w8VS3p8VzM/iuNZuDP6X0TPpl/y3TN+pvvI/9o83DNU/6T+GfuZ8WPvv4qfs760+W74x3R8/1p7kAZTfKPUC9l+cxEh6BUD/mn90/5vdhemf2N9gD9Uv9166f5nx4vt/+99gL+Wf2T/g+pn/1eaf85/x//i/y/wCfyL+mf7/+9/5P3rfYp+0fsZfqv9/6jiWCn3Aa2XiBhYko4+lHxzoVqzd8kF9UQkHUzN2tFZR90rZUuxLIKWv+tOW0yJSL7KpPHT7EO/2mo+HH/K1p/X4OzfP6FFwnqJ2bu44FspetW+1omVdRLrpJI1DQwKPaCGPS6q9B9P2cLP/4ukl/UOaMmvrPkzn35GZ5bHdQ9hKBqQs+XlLVZs8OMDrtSDCUF47IGUJ0ql+i/IhDZlDUJrWVedaSt0lmmgTzRfv1AThA6/d6DmImzxpdMb/d7P67UGAp/enbAScaYVV/+tdXRLhgHepypN0voW/IPfH2aP5hL0Dt1AyNt3wJa3XZIQ84+BMbW7KmE/0W0vyvkb330Iwcr1SALMkVh0sj6tZsv2fEQC4g5paGGg5Og7wqb2msW3h0qnbqGXUxz8jzVwCd3GyfKzqnw0H0BdI49UbguT+NlhEY4FdU9CHt449iFcwR0uzz6I3HigmjbXqS/9Jy6KaGCd/8ge6LbTlu1N+nd45TQbPjr3rLsWg2spcMtGY1NC1bHMsIPuNP7j49FD/z5XXvQySFsPpiWMEAAA/t/oDQLgo7Cscd+A8B/z8knbQvXFyFUgZzWQVP+1P4sIrTPn3aLRCPVKOGfeq75fuoXhMamzv+JKZv+IXXD5HJDkwTx5AItmHVcNdKQoG60nswfeC/PhXIF/QA33nx6ZSJMC1omGOHCz9cmLJh2VFP4mjmfyhnNT+rNmnK4JHlcAMhekH2NyI81YrRcpGvGiRITNWUZQrKL0TKykJqyrItuiUSG5hBNayf/XxV5jq8ffXmS/XV0/nj4SEqzhyDYuQEQTGAmTBN40stK3rW3UnwZ54T+pAMdqh/9xrc7O5olotNgpxxj7BFWUEgmQ6QPzXyFpZN54VLMXSqlaong8kqnZVohB/14IJxA22b6V1B5cZ/pQVEd76sBgGnNGS0SZPFh2SQy1xCFHfRjqNYcBioy3wNAvO/wxjdQrnK+6XgK4oX2/R+GPQP8WTfrcGHrOONsEABO2otgTRgrtEbSkasdYs2ey1/Di/7PIVr5qBAhLZijH8fTPxpfRoZ4RDs6m3/tcI0mbmiWP76yGM59afelCknfWLxmxflOIjbPTGikCwopauAV0FsxXF2d6InatfCGKvKuXYY9vadmIxeJak7j6jD8pOHgwjGZpNPnQPINOOcyCSxSfW0zovYskYZqOo0VjGl9CTkK+Iedd9at7CvR4RBLOd1sOuEiW1kBEyK3DLaihO9m8IAbyFsGh0verNJIA9wa4l5k/bf4cB15bBjwNnBbv8Pjnh64cMbRuFkJpmS/roWtBo0ESTlfpRzxdTCJ3rgBcBJYdUniBJEcN/2uhhiclUZ5d6ACVse7//MT3zyNawgr4G0byG3DeSrjqC+tnKEmaSAcA4f36ytQv5euDg4GvCFLIaqdZ8VPdahWQkkxxZX2uePXoWlAPtOCinjR0DmRz5sFamecbSGpQaW18D6OL71t5yIKI1cbWTARmxV8qMScy/9hq/FurpZPaqh2WmncsTxR9yAlnfK84I+oak9SelthvKt+Qc7vwubZUtplyQlCLd6ZY6uuLfnsMi2LNGhZ01WQhXwRagvfyWDg0x4UZo1V5ICxEXKcYtFPJsTxYgQADHkwjC5ljHeG2FyRw16qLizpuTXc4KLXbCKdQfgjgzayAm/tV8TmJGGMHpbwgAVfq0X8DnnHhk/GGpQW1Oi0+UB3c1zbYx1snInxfr/RxEa0+3BTwcCTl9g3xt5MAVwNJgxlIeALCtM8cnzBAdtVo50zchjZNm656XfwICRPp51Hw3eRiAjCvwmYn8EWZHwMK+Bwvyf5eRtitPRYRl/3q7nS4uCffJqoYwGG7nJTOohG41sSi5G5wcytNPQs656U415lS8wTHaHZvMr3LP9MygAGYbjFpquKIIrdhu5CsmqXMeN7uDLdD79ivivtm8pUIx5vmeJM6Y8c31AK05pe/TfuuF6TNrdQOiMlQAI7mqHv1LnIdHw+sDP7BvNRzeEvuPizyP4KlF/YgN6zcJpLjlLmDZeSLwHOBV9/UHqJzFxzPSoCwsP8NYGCBJM2q3ac2piwyiDqt6rbdW4xWnIoPBO+DGK1QWAYtVzcRyY9DCozvtAAwY3u16EgNhYgFw77FmuD2Wl+SEZ7uGsI7BW8fMaO2N3cJFHjl4eBsr1IwalNwcODGkATqMONJIeOfPyO2+Q/orFGSzWBy82CZMrfYgVDjNJjVMPTqHKJvu3wO3GL5eX/3qsqfAtqb5oh3ew2qUIlcJlwqBYRkTn2QJoYePdMnwI6SyoqMmEQc1jRSuU9buOlQ6wIVWXgP2PPkR96xL8crJwk+0tpVw8qEXMNtVrcTTcfu26UO2Ez5g2Um9xoNV4qlygJpdMayCd9Ze8yodPV/maO2lmv+39zdz7vgoeQMZHYpJt0AE8eAsQY/5+V51dQQ6J8x72m4K+YtNGEMkMzaU1qSxV/9a5UZRmGWJqeHlXHqtHC9yNjH2D6yI7vmY/BbwYNlxSj2KPB43cblLWNILck3zqNAMf1oERTs4xqQu7wc7IcOmISs8SkV9gf5jtddjP1hFVkJLBmOnrC7/U1r4Yxi9MluMmCVCMTyCaLTD6zCuVFvpFOgKDOW/p96EPnTv06/9yDJFi97w6XAThPYSf2E3l5LQb4OgEBLOMr/ZPhLmPcW9WPJ2NXXyM+lCC4Va8u+5RiP0zxz340P9H8YxZimmtNPmUYC5PDnSbteS+uFC56v8LevAK7ItGiaKZoeA12ONZo3bf5FJdPyq6AUE4X68yTbsaKqR6+Q+Oknv+DYKGHTEsVCv97Wk7k5BjirsldSfsAU1M4pkT6q8DbcmFWOB4PmNkgFcRjayQD3mB4TbPGePPz63EOmOOfgPyAOBSq0CyT1BTxDyl2PExSAoH5teJEEWTLEDlybJXe11+wQPFiEZCUurc/onbYkeK+RlQjenbEzPc3pGRgP1afSNXcNhUbiZSNswPnBijbj4KpVwHpXR41P7arqDaQ9N8RKoCkZi/Xr6EnuL1Kpugo4Tf4NTdPP8elC/UVhlwxs3vdSBEXmlTtBtbR/62NqJJqF4+qu74Xl62PftX1e/IYdvQ2EErgkzrl5Z39P8D65ZzAx7RVsMJBEQ6Mbhapc2UGzCQu4GyVppIZbXnvRpDyJ5t3LPnLwj8llOnFMFD/ftgBU+AzXPyndJnKxd4G/M/X+j53sx6CWz26Ln195igTW+B2xydljDUHBIF23Dp2EecrtvNnkg0VN49Mr8Tkqkw+B8sEMlYJqrsYh6yexwMBRx7gHkkGwIE7yFV1/6+1QzADO2bqWW4AggHusfBxIABkGka0zQLHhLK2mVlc2ZMkdxvg8ITHi+Ikzf6D2RURRx+Ajq0MFLpZ0E0qmeR6A/f/OA8Ra5QtAjVhFAwbO8V089J0HgHBKX26uYT/zCjSOxCVr0k8JpdhJ2FEMDprnX0URZz40T5OadL+OCpNMsPuHGDn4879s/MRh5x66+QBnTCDvykpmbF593qvWSP8iJmjCpY0Ngf52XwU5Gch/txqjsZhygD+Ap37brkq3/8/G5VeMPctR+GmBybicAVn2K9HKoEPlqZPsUqspPh8DbTF8iFlA28iqdbRweRIy4klRwuivbGlpsE3yYUQoTHzMw7sASSQ5RV21rkAyHuO3P/mqodS8iQ5l2UF+KaUsnkvFZBJTVoLQLReG0BfpDPqcHNsxhbDb3pPo2Cy7bNyDSxygsui+N2UHIUctZ4woBGYTKOtgXJ9hUSvvsE3PHoXAiCB1iNF5OdLL45jg2HS0ycknX7af2u43F+DSrNs3qlNwmYpyWIKeBRXDAjEyBO+f7yJCUytzq09vwFa9yF2KF+J85tRQuSXzQo622Xv41IzjNjy+HlIQCP2j1xbn1fXvGddnI/wz2CaZPbwJ0ubF0Ikoffaihj+T3pT1WKl8keWiYZodWZrVvG4C3bc4II66r3KBaaVy/lKQsEEN7SatNj20e1vWrYkPU29Q0vtZDmLn8fPB8bgjHqgU6+D8SCByEyF0/kVbCq4eH7Tfdol5VJFqUasJjUOWIPtTAJENTsPaigAvwlMGfyRv7+J6LVkwtYHvthWJl0Kvaety07hVzC9VZBqZnCoVkhDPyESKM3q/OJn+C0o3QMx+vpVtxKcYqoWy7ZnIACKJy+tHZBoony77pZRBDTJ2oCBomYUdks56+rxpXdUoDly72v6ZvbxROYtFh9yuVzTkaVZgvmCfQzrhnzrveDkYVMJY1wsPPaleMB67bonlZgyrDyTf1c3ofxhRX0dsC9Tz89Y7ap/F9tXNMj5yPj0xyr3Yf6+jwrEdblwTfvqKD7IwKlCs39i/SNwNUzsOUMpPpV74xdry47PbkpWAhs1Vii3vwWg8YEaOjEIh9gnZ4cJCXGosk/xapfvN2tZhGz/HhS6Jjy3/IREZw6mOea4MNrHcVsPDMjVKZze0HX/7bBoCEKaIEXTC6z7JPvAbEWMH04f+h5vS7a1+aBeHnJ1uBXK9Rgl2BBkW8pXsvdr5N01xECQImOZiIB1Ix2Q/sDaeKmhVcyizQTTIkRAn60QCdnXD6/BAYnGpQCYEzX9kUZThwuLl0qnYpoqkBO/g54oms6wdxSrsfE0nBGY1jOSetYWfhcFTqaWBiWXp9Mt4d+gcGhVLKljc7CxTCxPGfG7nU3eUnMZFqh0YUt0vthmODxFpnn1kVk/omQJ3SU4NCO04rddgNovORgG+ZY7/SKN/AG+U3eNggO4fxkKXlAndnDmGQFldWiNwaxng/eT2tFtmdt83ipVugmd61f/H29W3y3gC1AbUAYBGzsrbdL4/gKirZ259lfIAuQMzwhY2n7o+K7ZeGPr6SbsX6n4zcvLynf+NW6ZKQ/6bayP88wRSK4Gwh7BSfaDvzGlyPGrihkAMfuVue+URVg3YjM3CBe9jPoa+DOUtoF/+LcdEEzxopJO+/9+Fgh/mQzB3cB1mKwZrYC8ZdGhxsaTkgvw9/4YVdlRjxWDVr8IRmInUQcmd1NjmqQsEIccJH/tVoufgOuV8/f7Cxfs88SBfCaqvX/TgkkAjN0N0H+cmkaXfgpNfSUzL1HiVxulksgQOvFYKTwHG1a/DE57483YmDtP4b7Dalzl421u9VlP0RUodtp0flA+Do30sw3dJwfgCq6MFESzT/4ouAAOJITArKngt3aYwJWs5LZFiyk+8iJabKP/futzWwRxMxKXYEt0zw7oBvqSkhWqecVKvWD6CbPdDit2L35tAC4ImLau63FGRcVEb9RUcUNzbbeE7zstfxxw69zxukgeY72QABmcsu6x+6W+RcMyXMspbXSM3JiyPweFhUzR7afWMgh6TJ4M1iLWLQyT1ywo1dQnoMDaKKp08OvVwclpy2GsoTjRXX6r24J1za1ftICygHPTQX8OGmpP/7RKMt0Y665bKIXJV5mHGP+qGpkIng2aHKBgv8vsYfwAAAAAAAA=="];

// 大 boss 鲨鱼：原 GIF 10 帧独立解码（每帧完整画面，不累积），帧速由 bossFrameMs 控制
const BOSS_FRAMES = [
  "data:image/webp;base64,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",
  "data:image/webp;base64,UklGRh4MAABXRUJQVlA4WAoAAAAQAAAA8wEAVwEAQUxQSIsAAAABDzD/ERHCcW3bSnMhNvwl/FIoDUr7pfwSMvTcGG73RSP6PwHo8IWPG/RWOJGlC6kVGcDyDQxllwCnMg+dnfC4ZWkOoT0NLE/UVrB8AVOJm4vqgt+x3EFo0Z0Cq6qNbxY7Nr5RF10LpBdX2wu7ofLyl7TQ1gJ2UfNUzaH70kGlDLby9//f/3//fw4EAFZQOCBsCwAAkF0AnQEq9AFYAT5hMJVIJCMiISMS6HiADAlnbuF2ngASKP+N/I7wFOFeK/t/7l/jB861e/xf9Y4t4/3Yz/C+175g/5P/fexD9CewB+n3Si8wv60/rv72f+A/1Xsf/uPqAf2//M+tb/xfYV9AD9dvVn/6X7IfCz+8XpAf//WQvJ390/GH9ZPArXl+JXgDLDCCfJXYi8L/5v6CPmGf83+M9UZG7s3Zuzdm7J4xmHTwI4+p4gTxxsLaoZo25S0Q0PrFTcBWUEaiBmMMYYwxhhaUIiS92I/TvjrRgSGXobz8ztZUoy5WtBDyTN3Zuzdm7N2bs3ZsBly5OQlxQ5+A5nXL1xSNV053R1U0+CxwpYkBICQEgJAR+ZQeonkuQ/aiBxlZQw7CEazJIsIAmd0hP67OnwJs3Zuzdm7N2bskEAp4yGfK8sOhUKzKuQ7uARVjU523R3VW+Jk8/LB+uW6JQSptTam1NqbS5eCRIrJeADYfLVPMNCgJ0xLNzr8yngRvTkBBysSj5K7EMRFV34pXriawy7j97sbmP2vCOYsPtS6hcBDjJ1pT3bo8z+rRooQEC7N2bs1+chl9kaDNBznNEhTdeXFV73Vm+1ysIyvhBTg/u9CF+ml9Y/wBqvxtaIlfl+i4rZQy5lzcQ+hfTofkD+kSAkBICPxTDOK8VRLFT7PLfnZ+BOzR5NRfvpYK+CPozQx1bIJP5xaS0KiiQJASAkBICQEgIxXfBhaTJ7YGGdx0jXywXENQMxhjDGGMMYYwxhjDGd9kmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSYkxJiTEmJMSXIAD+/YwBJwXLLWcIobOAiuOhbEwFYgwLulPLxxkeUFEImRz5lIx7eLptlgp4m0hpNKeXw/GlHK3vQNUGoMeJELXT8q3Z0e+wLltAH5dTUWmCpLJ1llHMJsaHgGO+GTt3z5oohkIyPguwm92lcs7Z+Xld4lfjnB+ISdNP/yDKYRPweAoMTxgXj53FM/jBipGkT5z/F37cctXTMoZdEFs/FFNjd7se1Rau+zENZV0VI1QqyF7eRiKLuh34TKFWRHrIDI624dCYflqRgZstrA01k8R1n5M3Z+9P+FBoLLcr/0W4NYmDE/tZYwV5y0gMK7ptMt2Y8t73kjTzid1P6ipS8IkG/AESb7taBXETec99/v3DNa509rNYWR9BA/d10TEoMA2P/ZHH/95X//vH5//3hubi8lzthzmoPfm9Im2AAGGphZMqib90wMeWmaFM+Rhs4iRTpYL+W5pG5Ky1LJNr3zwul7SmG7JkgUvE0UdCQXaItOmds7xqDqv9vDHoZORxMSA62M5Y4h5aDdGUCdE6dwK6WKSbSFzllKmPzBzAcpcGloG/NLJR3TI0DeV/o+3/+8r//3j8//7w5qsOx1GPTJCFKPWAAFWT01vq9jEg4WwNCf4t2keXS0tdc+Ypc0a+dTv1o5tUv9T9/Ex+kO1FLQFQ8fdxOmDY33ubx2OIHKip3MHnwJ69Ca/cEmRHGQexQLs1Gx85yb3Axn96aMAiC6A1bT7l81q3Cb9eu0gYpIPwYVNdq+6UGSnodvZ3Eb04EDFdu8jcETZgj8sdjk/HtCp3ffsKUeqwRNWvlsOQPmhc+KB4f0SS3bZEGeKDD24oUAwVt2SWcxUxcsMXXECYw8ib7X87mLPgwvJmgffBXbGT3Dm2uVwDDeAAK0Skk7J193VB5M1MuoUV//JKEMWNeJYEH+2cvgIqIlz/NweiD0fPzt0ucJlhjail4S9YH/AYRWKu/lzZtfL37gPB4lD4NyF1n4B9LO4y6YdQKcSfy5v8Ig79fKy9wQA7XAMXa3+b1QzqP09TgTdZf44D6NllUv7TEn0FWoSLhEsdHW2LsXGUEAEWBsUetR8rzaAHp3YAx2nA+OwJ+yhxf/uC07NFxLOKwJ7gttaxYjI5agzaoNSxaCgWqmKN4U+YZY0f/LWgqV6aFmFzMsut97z7nGpCLHej2L3r8Ib58oxfd7JlI3y9ON/6PVvvpMJb5NS06utQGIR66nB7m/+V1Fdn4mRTMwAt+QJf5X/7yl3Wme+9uUWFouWWw1xBfyAPgrkPYseErTDuAIHgb8Cq8m4e/nkE2/JKyHfLHQc5EnGOKK4CWO0wKKjXyYuRZQ194iepaNCl+80OI3ryrj42MnjjSC0azdmF4Y5zCrfohqs9dQ3YHrYHc4SVkWhkF3hYN1ZEtebFecFDFkIOb8RLmqKUjBPLrfLf1dnDtgsmMLaoH7yvdBbOFKOuckBcOTcHAA5E+mqIy/8wBxaQTqwYaerv9zGvY0h3Xn5dVntDG2LFv0O0r8ZPiTiAeYOisZ6ZU+m57ZY7bD5jF0RCpWAPu+/MMtgKu6OfiR4bnAxtBseuBt+rfJe2+GRa+ABre/RVk4voldMVTSCWHkkPWLzrSpSMVHf1E/H4wPxQgv07mZXN3fLAQTeI3nJoE4Db7FYWOPPKi76/LO9D7xKRVVnzjf18v2wsutNhdlRCTfF2tS8a4nVZl+kcCvXAtsVuUOs22cqsOQpYv/UQXaCILuYx0sihhvAG2EJZMzY0NIZWixZKib5xPJQJvJsnuL2OXY9bxDcRFfOZXAnpT8f3ixbNoQECSvR80B/JMRDLMeRb9s52EZ5tDy+X2JoK2eOHQsxiCrxVxnBbvHdB2rTAsWori+D2U0y5p5l+TQN0FA22vCD6wRE4evbeP4b8z+hnnOdxzl4Zu1nsVnN1iEL28zVi5bCnu80CvIy7qC2LwhHBKo4by7amyIz55Mii2BwMDhfNqDgx/l6zyrAnFMzXdDGtctrUeyNVmOaD+MXGOLuALNxPJjC35rx14UBb5unr0+gRmpu1NTHwCJiA1KNmC5LnXmCUih8IPPBOqjm0UO5Od/4rtu0Hcrdk0oKpKU487AtimvH/dXPqjgB1VCEv6WybZ+/XWl4jXQughJ9XdybHmXtwIjXrrUG8i2c89yIeaDNuZk0KuhSJ94QWA0l8fef8cgREg5i9e4EgGnnyFhWQwZVRIwgmt8Q0k5P+A/un0Rvwh+TzxC49HBJAU3FXArCQ8cX+OLRXwpvqQaQ4gK4AegaegAjMBbTJ4adfDcJI9r7LKX6d5q6nI9HX/c/P8rIFZXpi8lqMq5uAcx8nRaG74ck2aTkHMJO6Sh90lfKzhPSLqobwgqhxfON9RdHc/+ImaGiCgvQKTx4RbyA6ULNN/devymHGP7J6qS26BKTVktYoRhDawpuDm5fAKdD/1rO8YtuUCh3Uwo7ThpDWnrp+4IENga0BJ3B0kzmXVYOMSpnxkOl3C1+VReNfwmv0Up5clYYD0XiHQH5vBbye625Dxb/61lPQsFdkCC1As2dzDhyaSECmqQ7a1xl/PLCKi28Ev+aczRRBv4Agfi9BBYCJFJEh7k6ykBOAAAAyOdaagb/yTu/rRg3rpmuTGFvzXj2z/NgzXPJy2tR7I1Wod5v2D72IudaVB/uDKvA84NFwI5efmk5KDAUiKSBSsySr9ep//Yd69IvlQfOgHFo79ipwjhqzTeRMDzI9et5cvkAz4fE10/b8lxzhNrQiIwe8h5urpM867iXcb9z01F84wNvIkdFOt+1Vns4IDWq/1IAMNczrjLfNLlfg4B+A6zAA4akivaaCsZbXeXn6AsjXL+zuQK1qDneDcoMGMRQnaAAAAAAAAAAAAAAAAAAAAAAAAAA=",
  "data:image/webp;base64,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",
  "data:image/webp;base64,UklGRqAIAABXRUJQVlA4WAoAAAAQAAAA8wEAVwEAQUxQSGkAAAABDzD/ERHCcW3bSRV8mBIohc6kNEqhBIbOxfVLPBH9nwCiX8wTdjeCsroagCdZlFgLdgU2M0UKdmO2V1BeM5JXMpv0xAuZDilpvwc4jA2HnYTbgLC0EWcpO6txPmJlFbiN9b/1v/U/ywUAVlA4IBAIAABwTQCdASr0AVgBPmEwlkgkIyIhIdIoUIAMCWdu4XaxGxp/YB4QYV/AfaJ75lufx/kZ78+ifNY5f/5n3Ae+b/OexDzAP7R6f/Qj5gP2G/bP3WP8B6mv7N6hP+A9I//Q+yV6BX8A89b9p/hs/dr0Xv//nIv9E+kaf37pLdS75dirGV/znGAf27z09HuZ91bvQACiafJBwpJDCY26JMbdEmNuhdk2x1kaq3F+2o93HK10SY26JMa0+SXnABSuPGOTZ5ekxn6lr58kHCkkMJjbokxrRrdzgZ9QozpdtMN6CSou1Y614kYPA426JMbdEmNuiTG2cU9IqdZn3bB2ZxQtfPkg4UkhhMbdEmNYUMVbNGCBAZ+DZJIYAbg3tYTG3RJjbokxt0Lw/kv820hH5jHFqvvf67WTN0js7Dd8AcTv+4LhT5IOFJIYTG3RJXTxHlvqfedEW3hK0vjvnS6hR8nYdlqA2DtTgVJ0P5TkSceTTuh7FtR7uOVrokxtlzXLTc3oH/Et8GMBcI5ZrBmCH3osRIsO2BR+8G6na4hRFwNIZNWi2C1zjzlaTFG6JMbdEmNuiOzIRi50v9D3YL/ROTS5BTQwmNuiTG3RJjcSMcLjFHK10SY26JMbdEmNuiTG3RJjbokxt0SY26JMbdEmNuiTG3RJjbokxt0SY26JMbdEmNuiTG3RJjbokxt0SY26JMbdEmNuiTG3RJjbokxt0SY26JMbdEmNuiTG3RJjbokxt0SY26JMbdEmNuiTG3RJjbokxt0SY26JMbdEmNuiTG3RJjbokxt0SY26JMbdEmNuiTG3RJjbokxt0SY26JMbdEmNuiTG3RHQAP7/3DgANmzhOi9fa4VtjQyQTgr3zeqy9UCoTn0nQihP2+GvoYYXsEXDO74f3y/slKbpMX1tRRrXEdt2VdHrNS6ARbgl4LKAJaiweElUdRSI9cTYaCIhcM/n57kLC+0T4YGXZ75H8oSxvgAfuPcKPkqMEiPt61ppORJCKXthm8TZ/z2JZtvBx089dEMUh5ig66nUaXLjf3I8al/IlOJoSenp7dJIgWcUpRXA5lUVINaquBbNmUwN/AHunx4VVeC0BCaYsZMlmiRwO7jT6dhvpeaOMtwmeMpIHiEqB65jM53b078icWGZb/zabhGORSjMiJfWJEESmT+HfrxK55EjRstJNiM3sBdhNCkwqnou8+k02BgrpCCsAO65GwCgUlQ4m/RqSEEKP3eSx1+LkxZ3sOuew8wJVCiG0JlVpKfsHyvLOppqbUFXrXdnqzmszcWL9HzqZackc2/LCMa2aGK/f/JAv/7UHhrs2f+rloT+TReE87MfGsBoRx9dj7wR5ILQ8gY/61CgBidEzZ951KK0jEgZvKByoK79yQybSwOyUerWQBCaOjo4BT1S5qt67ioHXDaux2q3bz8P5kTe+ZT+SxPgX6m0C6ihORPIBfC3smS0oBX69JL/hwe6+VcUmaImGLvKtgPaaCSTcIny6sfqCSdKa3rwOFekUC4mL/7Ga8Z5flui11/+AZ9lcucC4rIqhqTlQruWvrUTxBi//OPy5ZWPqX2Mg0VPRxjs5ajkqquM8ixzsd/Hu3S3VEuyj7nOjv7NWBUd02W1F5XvQZu96WWNihhpZtJ1XpuP+9AAFCfMV94E+Db38ED9nXCWCj+4DuFNXsCO3sgIou54rAVymtD802NPbZCFXKoUFOSln6IP81OlcomBpS5miyCdzsT11PrRRDBJ5LLBkv7rm0HmntrGv4X6E9tIqFIG6JmVUFzmtf6Cfpcf9GyNT7kLPP52MufOFBpO+8c+vuCbGeIMaVM/2sVV6X8DS2+1YIdutScfSWnJEtnn2oeBAyhO2yudf5SIwQ+qB5P6xkr4rsEpIcPtSRhC1qvb+tdcIeRM+toc/ctsn1QVmyrlPsqaf8dYc+jmXp8VGpU6zv/fkPsH2krYp+y5JTMfwiL+AJll+i0Tn+cX8w2BfMeIV7TeqBADZ9Ax/XpRHxWWi61vdAUJHcOGTMVHyki7Sv4xkwdkB5eO2vhvnl1RJSVJ6n4Zpdml7C6hMJhiD8224Ry5+z/8D//1FF//g47jDgSk14NvfwIf5nL/jlnfZibQwz1bg1gbrwZDQ6qK0uADEFeo+8s+DneW/aYMA9dNeTRFKC38G5NMpT78f6vkpLk7N9BoZMC9y8PmAnOdFpr7f40/dUjZdbbGs22unsueDQOWCEGaNFRdxnL/13xTl2FA1zHVApN7KYeaz3t+Hq2C523oY8KBqBy5Yd0L3WWfg17ZDj+qkmw8/e5Dca+bzufpNp0WYPH+Gos4n5JHxxVa915P/5pab83oTPNGxdQ7eDW74+5CqDE2oiDb3TQgCSgnoqUWJEbiSCuYn01C/dJRj9YjH3vTTXZDDUTCfBNWzUMX/b8TOXZN8wUrSuQ5cxvyD9xAduiofCMKb26neZeyrS0rcv0zds2DIFkCsB5fQe4HdP1/ww7gX5goaEuv8+N/1DrFUCJpSF6Un98fea6UNB2OOhhiPBdXbeYnF5v9lknY7hJxbBgiawcZbtiojo/2kJpbUqqlSc6MWY1P+IOkOMLbE0zp/9SUNm9fensuG3KsqAvRoKQrYmEBh24kqHtuQC1RXnb8ou58gTeBOvShNfS96IDlP8AfITyJykRGumJKFIGBBe/9QHrejRWn+mNZFNGzW5sTiH1O7rdz0HjCq2o8OG5PuVuobFLjKAyLnUQAAAAAAAAAAAAAAAAAAAAAAAA=",
  "data:image/webp;base64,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",
  "data:image/webp;base64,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",
  "data:image/webp;base64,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",
  "data:image/webp;base64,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",
  "data:image/webp;base64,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",
  "data:image/webp;base64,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",
];
// 定身章鱼素材（上一轮误删，恢复）
const CONTROL_IMG = "data:image/webp;base64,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";
// 开始框装饰用的蓝色哭泣像素水母（与失败结算水母同风格）
const JELLY_SAD_IMG = "data:image/png;base64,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";
// 开始框四周装饰用的可爱像素水母（与结算水母同风格）
const JELLY_DECO_IMG = "data:image/png;base64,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";
// 回血猫素材：抠白底的小猫（内嵌 data URL）
const HEAL_FLOWER_IMG = "data:image/webp;base64,UklGRhg0AABXRUJQVlA4WAoAAAAQAAAAxwAA6gAAQUxQSP8MAAABsIb/nyI50e//r+qNe9AYluAQcu7u7u6Cy7m7ow/JKXKKw/nhcoa7u1vYBM8Ssl1V/9+LtZ6a7uJtREwAOlCc9xWarLx3I1HG4hxGzt96q6Vbf/IXq34xctUvXrvV0pkYU6V81DkA05fvd+KxD3Hidx534q+WL1++fFfAqdeSEQXgjzj1Bo6dwtjG8f5gIwBwXotExAmw7C2/vJ5kSiHYiAmmEEJKlhLvO//kN68AAK8iLaHV2CLSP6KVAMCy8x8jGWNiryNJxn0/vAtGetd/vlKM30tfiFcAmDzpHRc+ToaYmGOKMZDccOU+yyZNAcRrnwF4/te/+vVRv7Tx7CmAqmTmKgdg9su+ftrggySTMWMLgeT6wdUHvgFApdnoSBmf6u4HncRxDj1x1/6bA/DeaSbivAewcO+TnuDIlIy5W6o58syDlgG+d+qc8x6jyngcVpBkPWYgyXDSc6YBgNMcFADef8RxgSTraMb+NLNg5P+OWAHXE3XOYdRFy5YuXQbIWKJz74jD0Ti2WYokbzzx1yu2BJzz0iMPedbKk0kyRjP2earJtd+Bk4acdwoAOz97xZtOOmGIJE8UyBiKxWzQopHkkyu3AQBR7xrzgqXHk7QQjK0YA3koKp2YeCcAsOPLX3YKxxl5wjSVsRaGBkimEBP55Mq3vmMzjOq914moA+TwIcYY2KJpmIcCDjKWiHgBgNe99eMXDpNkSikEI8maz4MbDb46NYUmRlokycHr/vGRF2JUVzkRACIiCkA/cA0Z2bY1f7UUgK8qJ1WlGLnpR350A0fGGDlOS2sXi46FvRibIi2GQJJ2140H7LPvFhgpGF22WXkXGY3tGzn0nSnTMOaUyfP2Pn0tyRRCNI4/8ttwGFN0+i2WGhtpKQaOOnTYt944F+IG5syZO2+bi54iY2IrB3LNmsO+8e0XL/jON/+wZvBRkiEkNhiHd5NxwOMohp6MtJTquibJdccBrxt6fGhomAyJbW2Joz7NUUM0Nhrt6koxTnGb3GqpV6NbqI087+Wf5chkbHOzUNdkXQczY9OB34UfDxz+wJjHSEskbSQ70Iw9tbR6jsi4VHdZnywbMhoLMfBbcBi/x14MGRVjssGZIhMQnXyrpeKq+S04TNTjS6xLy2zNLJEJqeyyLlphBX4THhMX3MhYVskeniPSgNdPMpRV4DdRoUGRgestlZTx0XmqTaDC91mXVExfg0ejokvviqmgjFtDm4HHxxnLKdqBkx0aFjf1DkvFlLgzGoPDJxhLKdmDi1QaEzftTsZCijwADs07vMeSldJLpRdwWFVHKyGLG54L7QUq/I2hhAK/AI+eOn1WjAVkcd1ycb2B4gTG8qltP3j0SgcesFQ6yVZPFvTc4wusi4e3IQOR6WssFU4Iu4vvHRxezsIxPjEVkgF02mpLRZN42xTJwuHFtKIJ4cPwyFF07j20gjGm2ZAs4PBCpoJJvGKGZqKys1nBBP4MFTLBc5iKZlU24ubdxVQ0mgsc3rsuWsEciGzgcZHFYrFw13vE5+J0P4ZiYeApLhvFjutLxn6TDxyOYSyWmt9GlY3qtquTlYrx/qmQXODxedbl8ui0nOTDDOXyRE4i1bVMhZJ48xTJBxW+ybpQan4LFfJVbP+UWal8PyvBtHUslu9lNufxQjEb2hKSESpZxbpIAn+DClnhZ8VyWHYHF8vK7H5WLIdnt9KeGXjsyVAoh2UmOuUexjI5IjN4fMxSiSR+BD4veJzAUCDkFtDMnDzXUoEE/gRVbnguSyTxmgHNTGX7x5OVBwM/CJ8XHM5gLBE7pg9OKxKmDUvhshKdf52lEgk8RnKbegmLJHFQkbfDXxjL5O78Xl4q9+b3oWcMxzxjePYzhr2fMfy/VO7OTs4slbXZ4dQyiTxWXFYqi+8xK5FhHoCBrBxezMQCtbRuN2hWotMvYSoRPuwhebnplxbKIzMyc3guE4vk4WmZeT3SQpHYuswqWRkiSzTyg+KQsceCQCuRyEvhkLHHrEsYWaCWnnyFZiQVZl7CyBIN6XfwyNYByy9hzTLhiZqPYuoBxsgiNfvoUpVcvLzoPKbEMo38EDwy9diaDCzVkM7QTETx9jUpslQjz5/pkKVTeVdkYsH8D3l46N+YEgvG/ix5YMu/MbBkI9+IDERmfHCIkSWb7Lb5Ir1T3ZFMLNrIi6HovcchMbB0bpQMPF69IVnhhHQUXM/Ez7yCkaXD18P3zOOnrFm4tR0+oOi1l9dsqFm4gXcA0jscytKpedo2laLXgnkPJyubyMFtoei5w0EMLNrIwR3g0XOnr2Vg0Uau3hEeGeCswklcvQM8eq/YbnWykknh3h3gkaGT8xlZrhbJd6BChg5vYGSxWiSf/JF45OhxEkOpWCQfX7kMihxFNhs0K5MUyCdXLQUUWVb4EQOLNJFDK7cGnCJL1QVPmpUJrzx0S8ApMq3wNdYs0TD0/xmAV+QqbuYFFksk8SWCSpGvx08YWKCBd81URcaKzR6NViCR974Qipw99mfN8ozxrvfBIbPdC8Rq8jkYQN4iFzOWRiCvex888vZ4LQMLM/LuVbPhkLnDLxjLwiL/9HqIQ+4y6S5LRZHIBwcwIMjd480xsCQDH/vfa7VC/h6vY0lY4G1bAIK+2LMkInnuIjiHflRcwlgIFhPXvhZQ9KVit3XJisASaWd+FJWgPx1excjutxjIwW9tA3j0q8NJ1n0pkVx3whxAHfroTHYf+fi5X9gUqBR97HBq18UYbzt3AQAR9LWT0zsukRcDEC/oc4e/d1pKvPDUBXCCvhedeaml7jLyXWhJh+czsbONg6+COmkFlYV3mXWVpcd2gkNbOvyNsauC/RgDaA85vbtqvlBdi+C0zqp5mHNok391VeLNG4m2ynkdleyWzaFolcM7atjegQrt8txuGuYRGEDLvKKTAr8ww0vbvHC4gwK/jvZVd7XFrgm8eprX1nH4NkPHBD40H4oWes762C3G+z8BjxYWXMnUJTFdMw8OrSS3dYrVfC0G0MqK4xk7pObu8Ghnj3fE0B2RF8ChtacMWuqKxAtneW0txbEMXWHrt4RDiy1dnzoi2MlSocVFbmLqCJ4O32ZePhRDJ1h65HWibSaYvp7WBZFnwKHVvT/KQjec5wZE2kyxNa0LmDbsCsC1GBz2ZOoEXv3+TRSVtJfKpsNmHUAjh85/E8S1FrwewdAFTIkMhyiktVSWrQ/WBSSj8dL3iUpLweHjDO1igRaaIQN55RzRlhI36R+M7WF1zZGpIaaax0KlneCwbH1oCbNE0n6/w4qT2XzNYwZcS8HhWIb+s1AHkqsPPGhHAPhuik1ZtNmQllLddjBYvxlJrn3wph0AOHUD+A9jU3x0VmvB4zMc7i8LfPiHe+8xc5JD5RWAui3XptSQPTW7vVC5vzH0UyQf3gyjKkb3+C5DM4kPTZf2UtnuoZT6J/KWt74I3nsRwVjuTQ1ZvH+FOLR3hX0Y+ybZaQsBwQQd/sbYSM0jMIA2r3AOY58EngJ4xQRFNn8gpSZSXLOr01Zz2MdCf6R4+xbeYcKis29PsYnIA+DR7h6nMfTF0zwKFRpUPJ/RJhbSD+DR8uq2eCCmPjBes8RLExDszhAnUvN8OLS+x1cZ8gvhwI2gaLbCL8hg44q8fUun7SduzpUWc4v8D6BoWAaw6mYyjhyl5h0LoehAwdwnUsor8dqNvUPzCv/x9RxpZhZ5x2I4dKLDJ1nnFYZfC4deKrDti47+1z/O4cgzlsChG8XhPNY5GVc7kZ4ADqPuvMsuu+wCKLpS/IwLGLNao+gV1HnvFSNV0J2CGedbzIcx/Qbaq9F1JDrVYRFp+SSuQbE6+cBwyOnWcoHH7xkyur9gpJpxNmMukf+FFAsUO4ZomdTcHb5c4PCmFCyXT2vJwOEEhjwCj4CWjFTuPMYsLD29jWjBwOE5T9SWAyN/D1cyqPBNbsjC4lPbipaMVAPHss6Bgb+DKxmI4FgGy8Di+u1VSwaiOIZM1jNG/ga+aCCKtz1CButVshunOSmakZv89WkyBesJIz8OVzjigYU/XUsyWi+S3TbVS9kAAmDaOw57nIwpxhhTI4z8GCaVDiAOwFaHPsZepnTHbnDFA4hzwFaHXXThxZdc/IClJkbujap8AIjD6AuGozWSIveGLyFAnapqhX2ZrAla4N5wRTSmx74xNkKL3BtaUKqzSWuEFvkideUkbvYlTM2Q6akdoMWEAfzKQlNWb1dSHgcyNhR4MjzKWWTBGrNmzB5cLFJO8PgLQzNM3A1aUCovfCxaI5EXTPYoaYefMTRh6b7l0KJSt+AeSw1E+x88ytrjTRaa4E/UFRacXGFhQik+OF+ktARbDjPYBGqeBYfiVnzpITKOJ9a8ahOV8oLD5t8bZIpjJPLqeVCUuAN2OpvjPHX/WXAoc/HAK/+1IZFMvLUCBMWuCnzRAhn4O5ks6HAAVlA4IPImAAAwhQCdASrIAOsAPlUijkSjoiEXii4EOAVEs7d+PmmBxAAxoMWbDA1xjNxB4un6q+8P6ROiO9R30AP2A6zD+x/9v1F/7P//84i/mX4e/qh8h+7z7V+P37Lepvix+N/wH3re/Xg/609TL53+TMY7JB456hH5l/VPNh+57Oa3foEfBv4b/u+jX+L5sfbT2BfzW8tTxAvSvYD/R3/K/yfu4f53/381v1r/8f9j8BH81/tP/J/vnty+1b9lfZL/XJJ1fNUV6EL2o4mH2pbBfTPTkD1//YXN7St4/cJrBkn9jdQ+Jjt6AjR+kIpbPfhoZQEn3utVCXZexiLwViWMZsTtAj0KgL+6GQifXxP0Yc1HSkw74bvsjYJhv/Hw+NVpOBOuPGJthhCPC58WpVtjbFbBHDDM+Glgzl4stApMltqoD3a74I1MWJnC34mYfOkCWnw4jiN0Xql0qeTFNSXCQdyxe2EY4q+u85BPvT72Pr8BP/SYhdZYXnzLwJi3xBKVdYLqLF7HdXUmKfifBokRP+dqyZG4O0iFyp27qKXXo2JCxDZPDu4UFWVwO0Du3CtFoo40TdYeYnBTilsZ6r/7vyXhMUBEH/zvI9BYF83AfXk5/40Sc853UEgu9lXWlUbj6R5TImW+lsrfx16aLAHUzTaCcSp3gllXq6syMMx0eZ8SqCh9CGMI+hhBPzR2QhzhzdpWxFXWJQKORIlFN1OeicvgFpV6Pi4m17hLZRjslNS9uk3AMRTKMp7LAmPr1jsKhPw9Lq8aP6cLPdCrqxqY8TaGM0NJbnKuBBzrWvsM8fjjCCCjiKBZx782liwq4R3FG2CQ+/AYSbg+NHR/ndBqwhwc3jJuUC2J+LdAnt8VhcrF4dK8YKuwt1sV+V83qsJV4k1vgMEzOctuSHdbH3Uchqb5gC/w20u6w5+KAnMAScVWRvfCnJ5r7NwGzlKb//hZZfPsUAqW02MTcrAtjlrk0tDwvvRlR+/2DbklXostkeCL9YhZtX+XdiXOsBBijHVe9qXTWK3/U9/7jsv6Pus37QPH+kv/B9oWrY6tbH1+iu+bGPY5zbTTIxD0SSSj5CgR+UFETrrfGE/9P3uM1JaWNfokP0Nb/xl//rgmEWgbZjGglJp87FaCtnZkmQ9I5L9jpewtdymHZkZeV3Z7r00Kfmana1NOs2VrbgoE5xWI8AmNsZ5OcRpfCVDttoNnHhJzfhAZv3kq/OcsOoOa71xCOQZ6fL/DDOeQtteBRp0YnSiN40TLZx6G0Yd04rWl5fWecW6yNX16f/SSPfaNk+fKNwniCpINwEOuphJxnp6WUUzNT8TbKtQ5IW7qbAZnOoS+cNzWngd7R/L9bqrWtXrYZWniljg7V45avgM77FDwnPQOzsXVMORHac878FuwpiEQkjYwovlGeO52u1cUMaaclcHZbsKYfYAA+sQvFRy1qd20NPmT+drUNDbs+PHHSA+p+F9EHtg/NQpvV4J91b2LvMKiljsKq+IxhnoN+e1yc6NKBpPPX2G2UbjyuEfMxFZPmKZ+VTerrxOgD5Z4PgETaxYXDTyiUgZ3Uq8CjYc/i9g2zDHOTW0fJjeTp0wTdjRLJ+bKuYXRNbNOSu+wII7kSVFbArq42RvcKHxAayz6gPPvB7wgEdHSGWv0DtuiqxiHvCupSEO7HmiYZ1/Ng5egQx06Nq2lw1M/Ym74JAsS/78JlUhCVuh+Qp6V65dnpbgH/geDv/7/w11dQP4Qq4wtfh8ll1JoETD1t8V/gH0pfjEpeEMeyQUzlL9jlxG9MhewYt6XuhUVjsAu5yjsIoI9vg3tK1rfW/gfqYAAGDXrz16fcn/K2g3zR3H/mabeBs/2g9GRDz2m9Vdkccgp574f7rEvNW3ML2qGB/tkEZk3QkVG2dhLyW+lidAkwAfdkaWKve/jeVLmuNP+pEH2tl7JlkP0L49+dDrfEG/Y0xvPyd7NGrcoRSVxhNT9O6RbASK+grkJ6cOkRVch2N8+mDALSp18Wpciu+i8ZxMkVoz7hBadL6vCA7XnGpgeKWyOkcuMQIrnFwiuIsxeRW1WSJfxVN8MoCkxuM+Fq0ViWuczawXyGTGKAqSAJm59aZ6LZi92/Toit8q/UGvflHSU7VpqVzbfQtBvJdkdNQhSeIbMYzTd80LiojJQJNqNvtnCKwK6x2H1puuA4EEXkVd2dH0M0/drmd+4MDEMBuYpj9Y4Fxksk3DfQt+hy7/IHdQnPqGSa9uzBW9vYtu12CUkH/TXvk2OYphrq2JRsmPgQBCW0mFIGQ40v2lTwbAPRVQmKs3tlEz0Czdzwl3IPWIltIl1G0XgcBxiSm540LdSZfsNV3uUxicx9JwsO8FXBHaArpBAPvFj/8NCVa4UXvVyqzjRgmqE7qfPCT/vtBk/WW9h/6Uhxmp/MUgvZmEM2RMaAZrOjbzhRcuw9BVUju9NllRLxMNvKDK71LQRwJlNIUK2Pvu9l7mbXAzT/WoDhoFaiOK5oCJmhZHIbN/JKWSPXSMqYftc1ln/RVq4Ucj5G3vjF6or+m99U1bHDCMR4o8zkhLurQkF7LNiDk027aNfNUf0cPXW/bzw8zwdjUkIB4+9qCZPfqaH4m58zz/BD4aI6Op+e1Vcv+fPgWIFLVRB3gbwsfq7Ot8vy8jMnLpspxOUBZOIEzXSG5guvAG/Q6Rn8NHjGsbpzDX6VP1a6hk9kXDQ38RftmQ/JE6jOkjwrysroJyuENLs/pUSs+yMxiVg2LeCUE3otLZguT2t+dZGuP0IExHgbn2RCaepIAJeZ1SGQr4EZHJF81aABOmegtXwwvYGUYh/xBuxIj+AKuBQlOjHowFktFmquW9c3QxjYK2vIJ0jwPovZs6g4zUMCejqTCrCHF9gJEmtSEqsoC3zGIt8lmGgApEBpr6Cp+oNKYJv1O5ffyL7f1mRSjYVeORC22yeCMQfpkVGOWuynlyaHIzMb1AikvnVK3rEtb/bQYwyJuSu/i6oI2jN0mix9Hwi2OJDutv7lgr7xoqTAn6JyZha+AnXjEPS02kUmcoxsx/q4qqDhcK4yFXqx/uWDr3EV1JoSTyc1DQAMubsihR6QmhJ1Ec6J679ZPru8jmIO69ZtKFH7mABHUl5hOqbg4nLxHcss5/Z0coZkRmBKjKlB6BrhfBYG6svhXDtakQ34A/tOvKYJXdHYFHQnoPHZSfMAfOVEKkK5zV8XxefqdniJttDqbQHTy1qi4USG6/uu11wYpJZymyN0Z3qHBD+zUZ2+XUfPXEcqGMKE4Bp90TSeTlml5VUPI0T5wDALAC+YmqpxgCHdBrlCve7Z4v2EQnWrWYnc3ENmwTpeKqoPSGlGx+9prsSicEnmtOkbO2pKXj4besgeb1Ax7oluobMbXQPbYWRCMYepLU5zTxOc3tCwM8ovIxLKwEtQXZ9d392MzrjbKsqxZdx5GnZYcd9b3NOjsJLfX9rt4vwvdWl2pyknCejylk3Li0KcGgsGDThTZjQfdRNKU5SipF/aIJpac4Gzc6kYwUblsRewEDTY/civ8zT97qsxwwAeox9tF2avMp7pvlftx2YRAL3Iuo3Lt944ZdWFRv/GzehZOqE8Pm8ihKOKMMllMai+kvgQQipF6HNMvHqFowNADY5R+NSaZGK4JUkd47BRbavVD/ABsDBDak+rKGA2ArPVGcGqM242kf0BSUvO3HblT+p6PLjf6Y5OrkjNETIPu1XR3PSmBhRM6RVqShTWEq4UrIIPadMIxULy28X3CTlbvx++Fc5l3ZjNIz6p84e4m9HJ7k65CupsRsvMKqHHxhu+3huMVYlHG2Uab5UrbMxTYFlVIXEYoWe97AYktXC3mf4Kbu7WriJKbQ5MhGeI/VE5uI90qRiycxZzeLaxMf1X+IRbbR6uX4uJL4ByIqU9Hm8NVgUmO/VwSegb3Y+DRvNGwymk4i+oz17QI13sUgKQWoTp0F+yVUA16dwb/TpRDM1+TbB40GzI2kIJiA+gPvnQF2Fs2Teog/IecWZ1Bja5ohiTGGSyU4UcZcG76QoKAfTlyAUzhOap3DV3vbt9IKwl025gzrSwxsfOI60AopSPdfqLDG3t7GgTLQrxyhmyodlhKa5tdwBCIPKkwX86XLu9OzXjDZ/WudnWCYX7qRiAzrcbcIKDF2k0bp6kWfg2ATKQpSklYLA37KxEy4CUDYp8KFYDsosaYNfV7276C8/7TJcRORc2NQRfM4sdMWXepD3kdJucoz7jWA4D3pxVvxZ32bdhIucMattvAamRPkL0OijCXmJGVnPstSIAd1dNozku0oGtdaqlioXPRMOKfmuCnzev6EuPbNq04XwxNmjpDHU+eQJ0sU6eZM6ge2jSUlCD3tjsHX32WmkgPDAEMomGLc17mRpPTX58BE03Ja9HO3DjmzML1MJmEJ0nVJ/poPrlODFgC8p7BtCc0JfFtJggE/cPF+60qcvZVYL81H+/KK1ZO3vlSOmOLLWl//dClfZnJ/HWAxldVmn5WOnbpqAZ9tf/o2RqGjaCI1zPihzniRrzXqt3D/Z+O5mRXjrQMcHRacq27fTTVT0eOFPXcO7wLWpl5pMcEBXVPLpJbfA1rRXE5y5/2U3+zIn7lwUnLa42zwbRY2aACzaUS89GkHf1YU44+r7OaSicmlBlnI8vj5hqNM+tDyJF4qywa74WZ+3e+lXw9fhNzczASl8fbsz1Hsle7NxDgJNKkKW+JBw2nkk22R5GaNWtp73E38Cd+iuULIt2kPqVm5XmgJT7OnFRKUomk2WaYx7owko1FkPUzfeKxNYVDlio+RhGI587uuarz6fLFTqaVxH0QTKad8H8rpG7UKqfDPW0gGT08xlawp1HV0IxUmno0w3HzU2XU7SVVzyHOf/xGGXa1sXI36/e/cG3svL3BZtJvakNeaIRWp587msPspb2XFRTTI5O35jTutPzHyHMDGSuTzwExBtKSd9/WpTq3IpSlaQensYmfhPQmCJXOA/dG8uoBJom09SmSYlPhZfl5zkXe8e4o5QqUB89OPQMsyJ07jc9Dt0nd7zO4A4hfRJLX3lwjDOS0qbZ7eN/9WvFaGXZhZOYBtZ5RZapOIE9CVW6g08vzqYpxw/hgmf3WdwQMM/UTvZ+Jxp9bnU4S/nOhpqy0cy6JPJZe2vNJgiSlUzHSM7Hh9Mk01mbtWv2cKCIMjvBzCTNNLEoLOhxT/vrWUGvkV2finI4o8X6eByKs/nWW7pcS87zRUIyOqbBdyIE8bt2vXzM3T6o8yQF2nFO+5BuuKgarK1pzzO4yuGBRTGtnYpPQRkraSn9Bi99N0jBvFqzJ6vidD74r8JEIBS+3/x0vDCYoMQU27laSiRPAHqtFefxREmdVeLhb+HDu2Xx97DQ+StZBfVRpCq8WrCV+LZ/7MhxRmDkJHppCc6ikoabUHTZNeFmlZXsj6WbzOX7wDPAxHfh4zjCyRjJN/1v4RQOxgLNQg3FBd1lfUJgTh0ilCx6ED0zAT8FJyzOWXRfsP3rO6w1B7zjYuLRSaESbniP5qRGpuIkZfPfhwZqjitZS2dYGDBCQRB7GdLPujrTQWeKYgJYjweQKIPEuMDYfeACSeiEPTWC/RS7Q4dfEPYvXAt3i0mdgQYcqQVkT9kP3uxfktLZLIlERmUE2wkZb02hfCbFzqLCIQqOERF/9jPVwX5AErXD4aQ+TF83vDcpXYZOSqBu/AW2t79xFMO+Y3eVAcAtt4vsJOBmuzGfOukjVykbkxPl8JFdDYmFnhI2pK2TWJ5wGKmAnCpLno7hC0Qs20b6UdN4egVdC3jLsgO3T/0OZl6LCvgYZe+1cpKvE7gXvCOnOtWaP8VWe1f3WZn8Khg7qIkOANMN2gxTbK8c4buQTmPABoINRNOJZUDawu+r9lYz/H9HAAgX2TpGADwBvzB85sQAzMtxF6RLcSntHAv7zKGh8uAzGk9+tsvRxeBir8ihSyNmtkCcV5m9pVU1pHmpIlPRWK+zE3/MxHS84ECf6g9hl2oEDCreqncQNJ2i7KVAQalb/BnJQq9FZxMCZP+IWYY2fFx1hbOMSKH7K+8Vv5xzIQUXvlWwu+ohRw9lK43p88vxy4DYpm9yOIlU812njCvrl1G8Z8oAMo/OanGoQdVsjaPwWJftkSZ+DK3hQQoGCqqhp/WX+ZqzDpOYWrWoCo0gF4On8p/1V+5ef+DyP8yupIR8VWn+aXtfUy+tG5naczUnjamMG/iR/MDPLColkcmi5uh5Eic2gX6G4/m2QbJs3aHvt938brliRjyKUJ8+Jg9W4hUosk3OBkQklFAFwKtEAcD2fzEw7Ab2omURAn0zfPTnOsrNrAjSIbdK7xBsKNgpcXanzk+PV1j/pNJ9jiQCUv5eP7WnE0yicTtzhFp8Tqepe3Q2/CUZK4R4zDUuXKMDzKLk6++GHEHw1XKSG+icu0l5EvgJ5Ct5Dz+GwQultLCnOCVwZmOxTmhe38zlL1ptlBBFNiZoyKBdJqYTkn/5+iv8JgR6GFCU4ZNsu4/v41sFt2Ebk5rA3BOuaPOXqC8ouQikI4BYKJhYwCxQdaUXl5EFNMSaZGgWTttUARUgcjJuwErLr6NjSSsOSG5ypBjfJiWxGEtrd4abeT3Xn5N0L9fGe9Wi7nyYA8LHAqBi+AveIJxT4cS9+ehe2J7IHTbqKb97Hs41ilaOBhnAqyr3G0sD1tA59cMdlMhdDkh52KRhQCOAbgehlp7sti7di/0nMGAfWeEltcV4Lk4bwk1TLUZQwNg3KCyttoZ6CzGLudENere9xcXzaOz+51BMAH3azCHy4Eb730TfhHgbsgqNhcCxt/Qs1eFGcA0OwB84WbAcKGintii0gfcuSHxk4fbc9cIAIiouVGF6MEhTQ0kSBW18Gl6tey7YHKJWLAcAgbJizP9inunkqORC2JHGdP7RDao/ejP+HYh50RKJPdFbEdXaqeP524jFovcildX7gYuhfLfAMSAwxmOYh54l3xDQuPFyYGv/PexcfMuTvs437rcZPSMkUzspfua9jLemQAh+qlCkY9Bw728RGOEBvgmibQ6ghNLooxXjWrhoaauDgyV0iDp6ETSDN7ujMc0xSSryos99CdtGn6ZZBwgXwCjds9d/X4KI+QVc0ryJZ2qKCU4sAxwLgkoXqv/4QtHRI9/shNN+ZimTucO9BbJiHcwe2cLh8N9bC/1Seo2WZenFnl57WXk4K1S8QDtK76LdOnEBQPkJ09ZG6b/ilQsMN/YfwhfJa57hWBsq2mR/MBipvm98NMrENJz4sLnRa3DQoWQJRWBqznTkGjlr4P9pyKBaAttanMcXoCFDrWik+5s6qYWofmQTny29CUDeJfZhyj72lhgPYmDTxq9yFd5HEBg+/Z3f9151uFkhTjU+bpAEb/3kQfpc9lqUs/15hNDzKuXsWJFsfwYzETG1akJMqJ70NPK5h/YCQObORwpSJiGtnSWHsOrpI81XVgckgv/IiFOoGmGdEX2xvXZnbpKnKxTA+bR82rvb22vZDbJwSxG0RCteMy7M5RfsEd/FlL4nTlCL/NJoC4d+84VSbSAQNAiBbNRSrZ0hIMwc7kxQ3sMAfyB4CnXCl/DRVDd6YVTpniTLESBVY3n/mLiRgtOYas6lvJDMCQRmj+43YjiBNaz+ioKe4B+7h55MxtxkXsajYRfGri03EjcDTYiXYNVyIaDA4un/WgylphBKr0l5437P3b4ZBq7rWRLwt+dhNulpIG4qItZEv0EI95Otlcbe0JXr23U697LBEmVRgyqLQGEUuVMjhxSF+A7PKLKOMQDHKjgYWDJR1oo0dIchQSje7kyFJbQtntHrd4I5wu1VreJVVSbLLGjf/jLOud1fmy/gbx0+29Egrw6IwCmvu03Yh4XGCcVC5sWXTrV1B9xzNaGbHeunO33n+W4f9gABni1aN7Bqx7G7jWS9e531kp4qGdKEglnzV0nLQgUl7oab0dKhgbRVsp6iLTbDqCkM0NIC0lOF4YSAKMFzjvNhzfrBOG+IwuDqWHoTOiypQxUdShR9749OzXPGy1f3HLJcAlEs2KzcL1PPGDUL2CUOKo4kdlOukgcYxYxOpDwc/hKoQpkWCao5hHwijADIO972iNEy+mqWCnjyR+okfyfqxi/sEBUNaO6p7Bn+qEY9BqvGmU9ZC/1Yp519JRSO5rcVyjAcSxyGaT3aAPfnqXqZXgOEZDmEzTOP0DH+V8oohp9yq+lufLJnUpeIFeeqrhJGkWB6LoErS2p8JKkD9lpgN3fqnOZAtqCto0MZsnGo1uHBaGg7cLI8li1EeS8Cvn2CXDi+WdXxek8HU8IfO9oU4f464qrHUpxERvOdJ2zaqw6HtKDQHXuFB1eafU33dgG1uDm5vAaNmpNppJejPbco/dCRLFcZzyom5WuQF5+rvTwsWOXzLifX4Y3RUjMRMx4CIeRWB06nPo9FKinxNceSiCptINI/vzFj89Q+837EHWyi+lnGE/9NiNFFSFJXWk3+QDtnSoBtqAU0P2Qen03hZKsi0yKRTTlMR+CmJMP0sggMzwSkkTrmi1bBxYVwDVjVybUWBxqGyzosU3l9lC69CC9yng93ivltUzyAOQimxuMzpzxURo7gkHAFK0suDl+7ajEspTaW2k24qfeJzKvqWD1jYNFfRuGVAwxcq7q/oQzCv4ImXylqUQCuQVsjAQo1AurTt4Py0cKvkKWb576MHD15WcmiboUuhnaz/ie/y1qepMaAbvxY3pB7iRyvqqRewb2EcBFNzafid3sZuU0wXxWJntiEoPOKIQAgUWv5Ndu5pPNGf5D1/0WWBz+MhJmET0A+jpALdhZI2PNPIuPeLv//8aF//xlr//8Yleufmm/OztwtUchtPFdi9LVYNlnKlmN7RrN/n325kZQcuYu9PuyEejiRH6BbCrUhb/ELoRFXXrPiYitSOurImIopABnBsGlQLF59IWUsyAA4CgzBST2CzFYAfQN6u0AACZgOZf+HxYQBoAlF4lda9RV0qTgOpkcJ+RaFtYRGEMQU1Cac5tFlGAi715pjPSt+r6xPiimtpZEzZAynfSNCiSoJiSSotcm5vS5UhIzuiAy9ZNuM3Rf5N+OjEBrFeMu6rBzW6nUh1RLT6spRy4Tn/WiriLtF9GIukmExSqAX9QzuNKRs7ygT/ogrc8J20/J1Is9HODDom6k461l41d4IuVF7xba10+rGziAB1bKqJ3bk3qFVaaA9hYPq9m425YfzkKRURP+le1qSe6SehLXK2YLQLtoUk6ktv8jHOX7/P0TM0N+RzYly5FWEycR/Vm8ZXh0WXVRe+nsAJ9jsx27LrjJHTFUO1QwnDrVnO9r/6pVly1+wJ9nQ2EzFv9WJacQt/8K6SyYoPX6osOiISKQBDHtbyftvrQp1u9cAHwUbEtIt3ZdDYRr4u43OT7oVx3xJ5/AZLc0JT2mz/s64N4v0MvqsENs30nblezccfdIxV2IJP3FzZAeBD6xxOUSOk83dZ0EA2ekWkRljwkTqeHoB+JsIGbPPAml72IpAyOw+7UpK4ic9BynAUBMLA06JEiM/o/+3Hf8TSUUGJJshCezc2dz9Vo+G129lk/so+1qG3SEsTsDtVPtQyA+4a0Oq174jEhhAkrTAUxL0q6kzTj6wb0E2Wqm0qIWM5x1D637gsIMevWdJ1gedG2CO5UVqcZIFhtypja51BpmP7A7OTw7eO7XnGdfOZLazrwh2LU9gOx9XJgelV033vmASkmn59F76b94PkogCRdk6aUIoimxtioJU432Fyhm01CPll5Mif+vc/DdPMq1gjkLljWw5exc9VnXl15V8He3Yvnzx9fdPoBAw42flRUDp748HwG0S34CrKhjLcz8DcFaNN77J0F4GYOuTGIZ5Z2OMda0+b9rD8eb98wJ9iMazdPreEhRmiJFSCKEnoGUr/VP+SvC39qJOf1FSooaeUmODR7F7EGencyYTINpbjgouek3MKlV7WcXjI+AljffPyjwAINEqcKRqP92ysrC1kDdNQ6wOqYlQ2S2s7EvJcIJMHzkEc+gcs88or6nSGQjl2IoXLaX/zLH0Woks1DKoBoicIEpr4/8jy6JXeRl5gvPvOVgt726Qi7z1hEEM9Owv/2b+BjGctN+daOJJo54857OKQkdfiEAmD2m1mfhkUt86HkvOYATgGN+SgoYRUE984OltJS0frXY0fiYXrDcHEPiezC47zt3baMpb4oVI/reCI3tYENdOmG29DenelPAij0jFvpHvS7831m18SAVCy2NAIKLRS+NWaose1mycJcnK+6yQ5k/BWrMUK5pX+V30QSyVzc6aNxxLFsHpK2AhrmgMbvyhYHUm5InZE6O3n5tTGHvx8PubldDgSo11IxMsBuM+xM0Ydp0NGlR0XEANYHpXhHESy54MzHr4RVpI3Z0IdZfQmHe2fb6WaIFmxGLpSjmR5qPweLE9IrhBy/a8lzi6+nYz2jd0LPgFq76mwEyIkhn2OCAkzEPBA4M1TivQSKl9t4ZIdcRjb/XdAz3zG/nDMqnTlOrHxSTLxr94n5DK5z6MMFyJ9eOpN4j2L213NZi4rAV3fleGIlZszJhQ90xpbAB/vsmQqUENhiQlD7JwusT21pQMdQAHINqdmTEnMSX/tipzfT3zT4ZV//5A9//j/D//4+Q9luRO5sZg1n0MJ8emhieiraBH79PjhvJGNAM4+AZ3iZPeIhb5LkkE3P0FIXacFwqniQKJoCXuxOue9KlqLr9R5/6sHgVOidODGUwYamU4AK1t/s8hJqr85qRMcHrBg9dngmUEJ2viqhC7hdHF2S41wfRd2i0vlYnUiPI4ZC4C54L2q2v0yRLqV/iEkvX3m20yr5PrkDWpzktpj96GzQ6Gl/4KSeYSP4hX5YN81Wsi+daOB5NttHmtTi9kgZc2PvfkWajHd92ILEJRSI0TdnI7Y9g6QMByoOTft1dqlLD43R2TL+3Ej3es1x83sTNon3NgX3Bhlobyed8R1akH0xh9lRaRkMVdABR62+utdxXgXlU/WCzeXrEmAJQFzHV0UtDDwPxyXqDB5xi4FD6HqGL7OIxs9O4vH6dZ+VRfVCu+NY+XmiwZ5pcUXfguevYGNCCDrq7saHqxek29f3hN+p0BzwdchUn7pn9UygO3GycrJS7Ckhi5fYv38H9FGb2MsoWF3wpOlvpP+rgMUhX+cbUA878bHG6KvS+jv7mJgsg7MSNAoJvoiY+Xx2Xvn6d/S9u68gG5DdJh65mlXuPmx5BKR6OqsfNz5HJr7hxb1+G0k20NIGwZMpzVf49b/UTJ+Pe8jZ0VDa1CCR1h+c+OmLWjokkyBd2g2S9j0sF6x453SMVe8zeYZTCkzjuL6FNxWdw5JFcvbjrc9ZV9diqhCXYBBeyfNVzGzcjzN8e2FeYNsAF2j8MUCqaouxwFz6ZNwlTT3igWOD23/sWPVSJYhr7KBatglqqQ8AX2hfZld2X64sDZIYAB/i2W1sP6pPg4DPDab1dtX+842NhbLzquj5snvJQZqup1pCz/1fyKj2wo7PV9VYzXoV6DfX3tj1/0kLhb86brGWUreiAT/qBJEyW7AEisrfI1AEgNsJUAQt97I/y2p6pYbGjUOQeIvMjSsI7Pv/Hu7/5apavbmJYzcZbLtuvkF7RJhdhyikrxw9P4FU21KrxbhmCUFt20WjcdArvD9p0ZNr/Fw/cJP/0BmYzWB8+dkDJJ06Wq7PfDvx5IRroB5Q286B1gLcnoY1UEeW3lrLm+vjWYjUT2vem/owE/4yH/yMDk1cOFqlET1/OhmaonRoJMsQJdhjbv7PJnLGJm4OhVMReBfCMM2P5v23j9XtvLox9saqTDI/mzknscNiNZl/jCccWvz72M8kZhamTZt0oxW+Ia1+joSn9ntrOSXuLvWHqo3AKWoKde/+rWQNAB+nIfdHJtQp7+d26u9Mm13SzmEeXutiumXaV5brO3boo5IpjaIL69KVTHEFtUxf8fsayceP1+ZKHYrIHnLXRQHm7B45qeEu6wUeLtoNbM4f1HrJKVfuy5dFTCNsz8yYt7o+7uSTybxT8lJ6ACHbTuHmQF7nxI3YS51bqHtfO1H6HzfUcxmgjw58ZPYEiq6ZYP2veFCBduQJIhTVACjlvQ6t4jsrMLyWSj2ElOjtQ+P0nCffWhN67GFovEGBq/Ow+6ap5/eN3q5B9vrivu0UPz39mMK9b60bfei3Jsi4ebZLa49BHT5clBZYuaulaICGuWa4tYADX4cPH5OpaWDU0MQjUunXybDO/+4R/Yh9is3FdQ4zBjIglnqqMZ9KkJnoi1SretO/6QX4fn4ei3rb5t/sWOm4t7vxfHJ5/svZEe3pHmnovoErYEW500x2sP1lq6BthOeblXqi6h3bfteYn2IHA4gZd5oo4k4+aW5a+4BpAdXowJsN4n9vtNKWHZ9fiztt4INLc2gnMFr8X/lUGZrM8KCkEyQGM2ERLPg9bJYtJ8iyF9/mDDtCuwqki4xURXg2o9e9CmcckDJKwmKR89zELlZiYn0PlkwPI8QT49jvpbSc5NO8cVXzedJCtPwhAMlvnuxQw2Haui0tXhK5o/KsVH7Di8TwCqfURCOzDhRAXu7bS1VDZcRlCet4oLnRJnZNDKqd1F4a2H50UxmHObuP//vc5E0kF8M6zhKsxEXw8T5OIzimh3T2B+fjbdIADBR7BvhiZ01zhuFIfDhnyProdKgAAAAG1ugACF8VIJ0crgq/5/ytAd6J8q1G2OnWgZNrte0eWgnWt62xN1hidE6MQmP32x+rsqG6pI2fP/N5+EYR5/EdI3duHp+cxYE8Aij03kzSntThIrGOxvpPn79LN0S6ebO95VIXvNd/G5VuYbBmxl08iWJN2wMnCb78knYgqshvTRYVIBuk0O57K22x47bTIQky2wLyUpGyVEW23lX4OGXuTt3YwGHDuUW7TGjB+sRT5qBQ6elnim40R0t0fFcurw1or2geGYQlA1SVIj4C/D54btQOn1aH3WZGZ/l7dol7qpWWF/5g/vONQhYMd1Y7s1LtjG6+cnyUYV7g3DMdlgj4pEum2zl8Bz2vJGf1LPgAAEKZgAdF9DQP6KLJJyNsVuhWKTWt7427Jvz8okyCZgD1cpkRi0cedXE+akbXMZuO2FBiWO+De+LWOdFSxdxM5xBAjbqGusv/9VloKh0WWXKYTnlmTxMj8QWPGYN+6fVwiYd57NTBN58iuL3jTVRRjx53zBp0PxO3j3sgzmXcvpNMC1PZIFokHFWuLgVtjsbxFfht2Nk0QuPa16lRQKnjllgAAAAAA";

// ==================== 5.5 小游戏：躲避小鱼 ====================
const ghPearls = document.getElementById('gh-pearls');
const upPearls = document.getElementById('up-pearls');
const ghLife = document.getElementById('gh-life');
const ghHearts = document.getElementById('gh-hearts');
const ghEgg = document.getElementById('gh-egg');
const ghEggAp = document.getElementById('gh-egg-ap');
const ghGift = document.getElementById('gh-gift');
const ghGiftCard = document.getElementById('gh-gift-card');
const ghGold = document.getElementById('gh-gold');
const ghGoldCount = document.getElementById('gh-gold-count');
const ghCat = document.getElementById('gh-cat');
const ghCatAp = document.getElementById('gh-cat-ap');
const ghDiamond = document.getElementById('gh-diamond');
const ghDiamondTime = document.getElementById('gh-diamond-time');
const ghTime = document.getElementById('gh-time');
const roundHudValue = document.getElementById('round-hud-value');
const stageHudValue = document.getElementById('stage-hud-value');
const gameOverEl = document.getElementById('game-over');
const gameStartEl = document.getElementById('game-start');
const goTitleEl = document.getElementById('go-title');
const goSubEl = document.getElementById('go-sub');
const goLifeEl = document.getElementById('go-life');
const goLifeGainEl = document.getElementById('go-life-gain');
const goLifeRangeEl = document.getElementById('go-life-range');
const goHintEl = document.getElementById('go-hint');
const goEarnEl = document.getElementById('go-earn');
const goUnlockEl = document.getElementById('go-unlock');
const goRewardEl = document.getElementById('go-reward');
const goAgainEl = document.getElementById('go-again');
const rewardOverlayEl = document.getElementById('reward-overlay');
const upCardsEl = document.getElementById('up-cards');
const ownedCardsEl = document.getElementById('owned-cards');
const ownedCountEl = document.getElementById('owned-count');
const comboToggleEl = document.getElementById('combo-toggle');
const comboListEl = document.getElementById('combo-list');
const rrBtnEl = document.getElementById('rr-btn');
const boughtEl = document.getElementById('up-bought');
const rrLabelEl = document.getElementById('rr-label');
const rrSubEl = document.getElementById('rr-sub');
const skBtnEl = document.getElementById('sk-btn');
const upNoticeEl = document.getElementById('up-notice');
const upHintEl = document.getElementById('up-hint');
const upNextEl = document.getElementById('up-next');
const quitPromptEl = document.getElementById('quit-prompt');
const runSummaryEl = document.getElementById('run-summary');
const rsRoundEl = document.getElementById('rs-round');
const rsAmountEl = document.getElementById('rs-amount');
const rsCalcEl = document.getElementById('rs-calc');
const rsKeptEl = document.getElementById('rs-kept');
const rsInheritedEl = document.getElementById('rs-inherited');
const rsNextEl = document.getElementById('rs-next');
const rsConfirmEl = document.getElementById('rs-confirm');
const qpStayEl = document.getElementById('qp-stay');
const qpQuitEl = document.getElementById('qp-quit');
const pauseModalEl = document.getElementById('pause-modal');
const pauseResumeEl = document.getElementById('pause-resume');
const pauseQuitEl = document.getElementById('pause-quit');
// 开场复用对局原图，装饰层不参与点击和碰撞。
const fauna = document.querySelector('.gate-fauna');
for (const [name, source] of Object.entries({
  mascot: JELLY_DECO_IMG, tuna: FISH_IMAGES[4], silver: FISH_IMAGES[0],
  fin: BOSS_FRAMES[0], octopus: CONTROL_IMG, mackerel: FISH_IMAGES[1],
  shrimp: FISH_IMAGES[2], cat: HEAL_FLOWER_IMG, blue: JELLY_SAD_IMG, fish: FISH_IMAGES[3]
})) {
  const sprite = new Image();
  sprite.alt = '';
  sprite.className = name;
  sprite.src = source;
  fauna.appendChild(sprite);
}

const startHelp = document.getElementById('start-help');
document.getElementById('start-info').addEventListener('click', (e) => {
  e.stopPropagation();
  startHelp.showModal();
});

function syncStartPanel() {
  if (game.started) return;
  const lv = difficultyLevel();
  const stats = computeLevelStats(lv);
  defenseRuleEl.lastElementChild.textContent = '举盾 ' + params.defenseDuration + ' 秒　减伤 ' + defensePercent() + '%';
  ruleWinEl.firstElementChild.textContent = '首关 ' + params.gameDuration + ' 秒';
  ruleWinEl.lastElementChild.textContent = '最后 ' + params.rushSeconds + ' 秒加速';
  document.getElementById('start-balance').textContent = progress.pearls;
  document.getElementById('start-hp').textContent = stats.hp.start + stats.hp.bonus;
  document.getElementById('start-lv').textContent = difficultyTitle(lv);
  document.getElementById('rule-shield').textContent =
    '按住左键举盾，最长 ' + params.defenseDuration + ' 秒，松开后可再次举盾。获得金刚水母卡后，按右键免伤 0.5～1 秒，结束后冷却 ' + params.diamondCooldown + ' 秒。';
  document.getElementById('start-record').textContent =
    progress.wins + ' 胜 / ' + progress.runs + ' 局　·　道具 ' + Object.values(progress.relics).reduce((sum, num) => sum + num, 0)
    + '　·　解锁 ' + RELIC_POOL.filter(isCardUnlocked).length + '/' + RELIC_POOL.length;
}
startHelp.addEventListener('close', () => {
  document.getElementById('start-title').focus({ preventScroll: true });
});

const startResetEl = document.getElementById('start-reset-btn');
const levelIntroEl = document.getElementById('level-intro');
const liRoundEl = document.getElementById('li-round');
const liTitleEl = document.getElementById('li-title');
const liChangesEl = document.getElementById('li-changes');
const liStatsEl = document.getElementById('li-stats');
// 开始页「清空存档」按钮：一次点击进入待确认态，再点一次才真正清空（防误触）。
// 为什么需要它：CONFIG 面板里的 RESET 藏在默认折叠的 GUI 面板里，玩家几乎找不到；
// 而珍珠/解锁是跨刷新保留的持久资产，手动清空是合理需求。
function bindStartReset() {
  if (!startResetEl) return;
  let armed = false;
  let armTimer = 0;
  const disarm = () => {
    armed = false;
    startResetEl.classList.remove('armed');
    startResetEl.textContent = '清空存档';
  };
  startResetEl.addEventListener('click', (e) => {
    e.stopPropagation();     // 阻止冒泡到「点击画面开始游戏」
    e.preventDefault();
    if (!armed) {
      armed = true;
      startResetEl.classList.add('armed');
      startResetEl.textContent = '再次点击确认清空';
      clearTimeout(armTimer);
      armTimer = setTimeout(disarm, 4000);   // 4 秒内不确认就自动取消
      return;
    }
    clearTimeout(armTimer);
    disarm();
    if (params.progressEnabled) resetProgress();   // 真清空：珍珠/解锁/连胜
    updateGameHud();
    startResetEl.textContent = '已清空 · 从零开始 / CLEARED';
    setTimeout(() => { startResetEl.textContent = '清空存档'; }, 2200);
  });
}
const roundBannerEl = document.getElementById('round-banner');
const roundNumEl = document.getElementById('round-num');
const finaleEl = document.getElementById('finale');
const finaleCanvasEl = document.getElementById('finale-canvas');
const finTopEl = document.getElementById('fin-top');
const finMidEl = document.getElementById('fin-mid');
const finBottomEl = document.getElementById('fin-bottom');
const finConfirmEl = document.getElementById('fin-confirm');

// 预加载 5 种鱼的图片（data URL，无需外部文件）
const fishImages = FISH_IMAGES.map((src) => {
  const img = new Image();
  img.src = src;
  return img;
});
// 预加载回血花图片
const healFlowerImg = new Image();
healFlowerImg.src = HEAL_FLOWER_IMG;
// 预加载大 boss 鲨鱼的逐帧动画 + 定身章鱼（珊瑚背景已移除）
// 原 GIF 在 500×344 画布上绕圈。只循环向左的泳姿，去掉帧内位移，移动交给游戏坐标。
const bossFrames = BOSS_FRAMES.slice(0, 3).map((src) => {
  const img = new Image();
  img.src = src;
  return img;
});
// 三帧从左至右的可见范围不同，统一对齐浪头和水线，保留尾浪的伸缩。
const bossSwim = [0, 1, 2, 1];
const bossCrops = [
  { x: 243, width: 257 },
  { x: 200, width: 263 },
  { x: 131, width: 288 }
];
const bossWidth = 288, bossHeight = 132;
function bossFrameAt(b, nowMs) {
  const index = bossSwim[Math.floor(nowMs / b.frameMs) % bossSwim.length];
  const ready = img => img.complete && img.naturalWidth > 0;
  const i = ready(bossFrames[index]) ? index : bossFrames.findIndex(ready);
  if (i < 0) return null;
  const frame = bossCrops[i];
  if (frame.rows) return frame;
  frame.img = bossFrames[i];
  frame.rows = bodyRows(frame.width, bossHeight, ctx => ctx.drawImage(frame.img, -frame.x, 0));
  return frame;
}

// 共用一块小画布，避免读回整张游戏画面。鲨鱼按动画帧缓存，小鱼仅在靠近时按实际姿态取样。
const maskCanvas = document.createElement('canvas');
const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
const fishMasks = new WeakMap();
function drawFish(ctx, f) {
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(f.pitch);
  ctx.drawImage(f.img, -f.drawW / 2, -f.drawH / 2, f.drawW, f.drawH);
  ctx.restore();
}
function bodyRows(width, height, paint) {
  if (maskCanvas.width < width) maskCanvas.width = width;
  if (maskCanvas.height < height) maskCanvas.height = height;
  const ctx = maskCtx;
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  paint(ctx);
  ctx.restore();
  // 仅取最大的连通主体，剔除透明区、飞溅的水点和离散噪点。
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const region = new Uint32Array(width * height);
  const queue = new Uint32Array(region.length);
  let label = 0, body = 0, largest = 0;
  for (let i = 0; i < region.length; i++) {
    if (region[i] || pixels[i * 4 + 3] < 128) continue;
    region[i] = ++label;
    queue[0] = i;
    let size = 1;
    for (let head = 0; head < size; head++) {
      const x = queue[head] % width, y = Math.floor(queue[head] / width);
      for (let j = Math.max(0, y - 1); j <= Math.min(height - 1, y + 1); j++) {
        for (let k = Math.max(0, x - 1); k <= Math.min(width - 1, x + 1); k++) {
          const n = j * width + k;
          if (region[n] || pixels[n * 4 + 3] < 128) continue;
          region[n] = label;
          queue[size++] = n;
        }
      }
    }
    if (size > largest) { largest = size; body = label; }
  }
  const rows = [];
  for (let y = 0; y < height; y++) {
    const spans = [];
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const solid = body && x < width && region[y * width + x] === body;
      if (solid && start < 0) start = x;
      if (!solid && start >= 0) {
        spans.push([start, x]);
        start = -1;
      }
    }
    rows.push(spans);
  }
  return rows;
}

const controlImg = new Image();
controlImg.src = CONTROL_IMG;

// ===== 通关奖励道具池（局末卡牌商店，下一关生效，失败时结转已继承卡与一张新付费卡） =====
// apply 直接修改 params；开局抓基线快照，重开先恢复基线再重新套用道具与难度，
// 避免跨局叠加失控。max = 同一道具最多叠加次数。
// 12 张道具卡（用户 2026-11-30 定稿 + 2026-12-02 新增珍珠奶茶、水母之舞）：badge=卡面数值徽章，type=类型标签，max=叠加上限
const RELIC_POOL = [
  { id:'reduce', art:'mega-defense', icon:'◈', name:'大大防御魔法', en:'MEGA DEFENSE',   badge:'−5%',  type:'防御', desc:'举盾伤害再 −5%（与基础 −40% 加算，可叠 4 层至 −60%）', unlocked:true,  need:0,   max:4, apply:(t)=>{ t=t||params; t.defenseReduction = Math.min(0.6, +(t.defenseReduction + t.defenseStackPerCard).toFixed(2)); } },
  { id:'slim',   art:'yoga-jelly', icon:'◇', name:'瑜伽水母',     en:'YOGA JELLY',    badge:'−5%',  type:'身形', desc:'体型缩小 5%，更难被撞',       unlocked:false, need:40,  max:4, apply:(t)=>{ t=t||params; t.jellyScale = Math.max(0.22, t.jellyScale * 0.95); } },
  { id:'cat',    art:'cat-hotline', icon:'♥', name:'猫咪热线',     en:'CAT HOTLINE',   badge:'+2',   type:'回血', desc:'单局回血猫总数 +2 只（可叠 3 层，共 +6 只）', unlocked:false, need:40,  max:3, baseStackPrices:[15, 20], apply:(t)=>{ t=t||params; t.flowerCount += 2; } },
  { id:'rebound',art:'rebound', icon:'↟', name:'触底反弹',     en:'REBOUND',      badge:'免死', type:'保命', desc:'每轮首次受致命伤时免死，按层数恢复本关基础血量上限的 ' + params.reboundPercent.join('% / ') + '%，四舍五入', unlocked:false, need:80, max:params.reboundPercent.length, apply:()=>{} },
  { id:'evade',  art:'diamond-jelly', icon:'✦', name:'金刚水母',     en:'DIAMOND JELLY', badge:'0.5s', type:'无敌', desc:'右键免伤，每层 0.5 秒。免伤结束后冷却 5 秒', unlocked:false, need:70,  max:2, apply:()=>{} },
  { id:'dance',  art:'jelly-dance', icon:'≋', name:'水母之舞',     en:'JELLY DANCE',   badge:params.dodgePercent[0] + '%', type:'闪避', desc:'碰到小鱼、章鱼或鲨鱼时可闪避整次碰撞。各层闪避率为 ' + params.dodgePercent.join('% / ') + '%', unlocked:false, need:40, max:params.dodgePercent.length, apply:()=>{} },
  { id:'heal',   art:'catnip', icon:'✿', name:'猫薄荷',       en:'CATNIP',        badge:'+1', type:'回血', desc:'每层使吃猫回血增加 1 AP',       unlocked:false, need:25,  max:4, apply:(t)=>{ t=t||params; t.flowerBonus += 1; } },
  { id:'freeze', art:'heating-up', icon:'➤', name:'加热中',       en:'HEATING UP',    badge:'−15%', type:'控制', desc:'章鱼定身时间 −15%（下限 1s）', unlocked:false, need:20,  max:3, apply:(t)=>{ t=t||params; t.controlSeconds = Math.max(1, +(t.controlSeconds * 0.85).toFixed(2)); } },
  { id:'soft',   art:'soft-tentacle', icon:'◌', name:'柔软触手',     en:'SOFT TENTACLE', badge:'−' + params.fishReductionPerCard, type:'减伤', desc:'每层减少 ' + params.fishReductionPerCard + ' AP 小鱼伤害',    unlocked:false, need:30,  max:3, apply:(t)=>{ t=t||params; t.hitPenalty -= params.fishReductionPerCard; } },
  { id:'armor',  art:'shark-armor', icon:'▤', name:'鲨鱼护甲',     en:'SHARK ARMOR',   badge:'−' + params.sharkReductionPerCard, type:'减伤', desc:'每层减少 ' + params.sharkReductionPerCard + ' AP 鲨鱼伤害',   unlocked:false, need:50,  max:3, apply:(t)=>{ t=t||params; t.bossPenalty -= params.sharkReductionPerCard; } },
  { id:'time',   art:'life-egg', icon:'◷', name:'生命彩蛋',     en:'LIFE EGG',      badge:'+' + params.bonusPerCard + ' AP', type:'生命', desc:'每关开局每层额外获得 ' + params.bonusPerCard + ' AP，最多两层。受伤先扣额外血量',  unlocked:false, need:70,  max:2, apply:()=>{} },
  { id:'boba',   art:'boba-milk-tea', icon:'◉', name:'珍珠奶茶',     en:'BOBA MILK TEA', badge:'+30%', type:'珍珠加成', desc:'接下来两局，每局通关额外获得本局珍珠的 30%', unlocked:false, need:15, max:1, apply:()=>{} }
];
// 首次解锁获得第 1 层。后续按当前层数查专属叠层价格，其余卡按解锁价比例收费。
const STACK_COST_RATIOS = {
  1: [0, 0.5],
  2: [0, 0.5],
  3: [0, 0.2, 0.3],
  4: [0, 0.1, 0.15, 0.25],
  5: [0, 0.05, 0.1, 0.15, 0.2]
};
// 只读取实际持有的层数。保留卡、购买顺序与跨轮重置共用同一判定。
const GOLD_CAT_TARGET = 4;
const COMBOS = {
  goldenCat: { name: '招财金猫', pair: ['cat','heal'], text: '吃满' + GOLD_CAT_TARGET + '只，下只金猫回血或珍珠×2，每关1次' },
  fortune: { name: '珍珠富翁', pair: ['cat','boba'], text: '每店赠 1 次免费刷新，不计入涨价次数' },
  guard: { name: '绝对防御', pair: ['reduce','armor'], text: '举盾挡住鲨鱼，获得 2 颗珍珠' },
  ghost: { name: '幽灵水母', pair: ['slim','dance'], text: '闪避成功后提速 30%，持续 1.5 秒' },
  revive: { name: '不死水母', pair: ['time','rebound'], text: '触底反弹时额外获得 5 点彩蛋血量' },
  icebreak: { name: '破冰金刚', pair: ['evade','freeze'], text: '定身时开启金刚模式，立即解冻' },
  flex: { name: '弹性护盾', pair: ['reduce','soft'], text: '举盾挡小鱼，减伤后再减 1 AP，可免伤' }
};
const hasCombo = key => COMBOS[key].pair.every(id => progress.relics[id] > 0);
const comboKeys = Object.keys(COMBOS);
function newRunStats() {
  return { stage: 1, seconds: 0, cats: 0, fullCats: 0, blocks: 0, dodges: 0, earned: 0, fatal: '' };
}
function recordRunHit(source, damage) {
  if (game.defending) game.stats.blocks++;
  if (game.points <= 0) game.stats.fatal = source + ' −' + damage + ' AP';
}
function playerMoveScale() {
  return eventActive('calm') ? 1 - params.calmSlowPercent / 100 : 1;
}
function movementBoost(nowMs) {
  return nowMs < game.ghostUntil ? params.ghostSpeed : 1;
}
// 第 level+1 次选择（level = 当前已叠层数，跨轮累计）需要支付的珍珠；null = 已叠满不可再选。
function stackCost(c, level) {
  if (level >= c.max) return null;
  if (!level || !c.need) return 0;
  // 先按原规则算整颗费用，再统一调价，首次解锁不走这里。
  const oldPrice = c.baseStackPrices?.[level - 1]
    ?? Math.ceil(c.need * STACK_COST_RATIOS[c.max][level] - 1e-9);
  return Math.round(oldPrice * params.stackPriceMultiplier);
}
function nextPickCost(c) {
  if (isLuckyShop()) return canOfferRelic(c) ? 0 : null;
  if (!isCardUnlocked(c)) return c.need;
  return stackCost(c, relicLevel(c));
}
// 本局会改写的基线参数：道具 + 逐关难度都写在这里，重开时统一恢复
const RUN_PARAM_KEYS = [
  'maxPoints','defenseDuration','defenseReduction','defenseStackPerCard','jellyScale','flowerCount',
  'flowerBonus','smoothness','hitPenalty','bossPenalty','gameDuration',
  'fishCount','fishSpeed','rushSeconds','controlSeconds',
  'controlCount','bossCount','bossSpeed','elementSpeed','followRangeX','followRangeY','bossSize'
];
let runParamSnapshot = null;
// 难度基线：难度表逐关累乘的起点（不含道具、不含逐关累乘）。
// 说明面板与实际生成共用同一基线与同一套累乘函数 → 「说明 = 实际」永远成立。
// DIFFICULTY_BASE 是 GUI 初始值的兜底；difficultyBaseline 在每局 prepareRun 时捕获真实基线
//（GUI 改过初始值时以真实值为准）。
const DIFFICULTY_BASE = {
  fishCount: 4, fishSpeed: 1.5, controlCount: 2, bossCount: 2, bossSpeed: 1,
  flowerCount: 10, hitPenalty: 5, bossPenalty: 20, controlSeconds: 2,
  elementSpeed: params.elementSpeed, bossSize: 2, followRangeX: 1, followRangeY: 1,
  gameDuration: params.gameDuration, rushSeconds: params.rushSeconds,
  defenseReduction: 0.4, defenseStackPerCard: 0.05, jellyScale: 0.4, maxPoints: 30, flowerBonus: 3
};
let difficultyBaseline = null; // 难度基线（GUI 初始值，不含道具、不含逐关累乘）
// 构造「本关实际基线」= 难度基线 + 玩家已持有的道具层数。
// applyDifficulty（写进 params 供实际生成）与 computeLevelStats（说明面板显示）
// 都从这里出发 → 说明 = 实际，构造方式只有这一份。
function buildLevelBase(lv) {
  const base = {};
  const b = difficultyBaseline || DIFFICULTY_BASE;
  for (const k of Object.keys(DIFFICULTY_BASE)) base[k] = b[k];
  // 先累加到本关基础伤害，再逐层减去卡牌提供的固定伤害减免。
  for (let i = 0; i <= lv && i < DIFFICULTY_STEPS.length; i++) {
    base.hitPenalty += DIFFICULTY_STEPS[i].hitAdd;
    base.bossPenalty += DIFFICULTY_STEPS[i].bossHitAdd;
    base.controlSeconds += DIFFICULTY_STEPS[i].controlAdd || 0;
  }
  const baseCats = base.flowerCount;
  for (const card of RELIC_POOL) {
    const n = relicLevel(card);
    for (let i = 0; i < n; i++) card.apply(base);
  }
  // 卡牌带来的猫（猫咪热线 +2 只/层）：难度表的 catMul=0（LV.6「无回血小猫」）
  // 只清掉**关卡自带**的猫，不能连带把玩家花钱/花层数换来的卡牌加成一起抹掉。
  // 这个值随 base 传给 simulateDifficulty，LV.6 用它作为「禁用后仍保留的猫数」。
  base.cardCats = Math.max(0, base.flowerCount - baseCats);
  return base;
}

// 失败后保留历轮继承的卡牌，并从本轮付费首解中再抽一张。
// 刷新、主动退出或完成九关会重新开始，不继承上轮进度。
const SAVE_KEY = 'neonjelly_progress_v1';
const progress = {
  pearls: 0,           // 珍珠余额（本轮可用：局内即时消费）
  carryPool: 0,        // 上一次失败后结转的珍珠数
  wins: 0,
  runs: 0,             // 已结束的关卡数
  runNo: 1,            // 当前轮次
  streak: 0,
  unlocked: {},        // 本轮的解锁资格，包括历轮继承卡和幸运商店赠卡
  relics: {},          // 当前实际拥有的层数
  inherited: {},       // 历次失败时抽中的卡牌 ID。层数始终以 relics 为准。
  paidThisRun: {},     // 仅记录本轮实际花珍珠首次解锁的卡，叠层和赠卡不计
  used: {},            // id -> true：这张卡已经被选过（使用过）至少一次（跟存档走；仅作记录，定价改看层数）
  reboundUsed: false,  // 触底反弹整轮仅一次：是否已触发（跨局保留，轮末清零）
  bobaRoundsLeft: 0,   // 保留奶茶时沿用剩余次数
  relicScope: 'run-v10'
};
// 局内即时写入：珍珠余额 + 结转池 + 已解锁卡 + 累计胜/局数 + 轮次
// 注意：这些数据**不会被下一次刷新读回**（loadProgress 一律重置），只用于本次页面内的局内记录。
function persistProgress() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      scope: progress.relicScope,
      pearls: progress.pearls,
      carryPool: progress.carryPool,
      bobaRoundsLeft: progress.bobaRoundsLeft,
      wins: progress.wins,
      runs: progress.runs,
      runNo: progress.runNo,
      unlocked: progress.unlocked,
      relics: progress.relics,
      used: progress.used,        // 「是否已被选过」跟存档走（仅记录，不参与定价）
      inherited: progress.inherited,
      paidThisRun: progress.paidThisRun   // 本轮花珍珠「解锁」过的卡（随机保留池候选来源；叠层不记）
    }));
  } catch (e) {}
}
function clearRunCards() {
  progress.unlocked = {};
  progress.relics = {};
  progress.inherited = {};
  progress.used = {};
  progress.paidThisRun = {};
  progress.reboundUsed = false;
  progress.bobaRoundsLeft = 0;
}
function loadProgress() {
  // 2026-12-04 定稿：刷新页面 = 完全重置。
  // 无论 localStorage 里有什么，一律不读回：轮次第 1 轮、珍珠 0、卡牌/层数/是否选过全部清空。
  // 这样每次打开页面都是干净的「第 1 轮 · 0 珍珠 · 无卡牌积累」，不会停在上一局的第 2/3 轮。
  progress.streak = 0;
  progress.pearls = 0;
  progress.carryPool = 0;
  progress.wins = 0;
  progress.runs = 0;
  progress.runNo = 1;
  clearRunCards();
  // 清掉旧存档并写回一份干净存档（只在本次会话内用于局内即时记录，不会被下一次刷新读回）
  try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
  // 顺手清掉旧版本遗留的「历史最高 AP」键（BEST 显示已按用户要求整体移除，不再需要这个键）
  try { localStorage.removeItem('neonjelly_best_ap'); } catch (e) {}
  persistProgress();
}
function saveProgress() {
  // 局内即时存档：珍珠余额变动时同步持久层
  persistProgress();
}
function isCardUnlocked(c) { return c.unlocked || !!progress.unlocked[c.id]; }
function relicLevel(c) { return progress.relics[c.id] || 0; }
function canOfferRelic(c) { return relicLevel(c) < c.max; }
// 满层按本轮持有量判断。本店的购买记录跨刷新保留，下一次进店才重新计数。
function availableInShop(c) { return canOfferRelic(c) && !game.rewardSold.has(c.id); }
// 生命彩蛋每关重发，先于基础血量消耗，不参与跨关缺血计算。
function lifeBonus() {
  return Math.max(0, (progress.relics.time || 0) * Math.round(params.bonusPerCard));
}
function effectiveMaxPoints() {
  return params.maxPoints + game.bonusPoints + game.catPoints;
}
function levelHealth(base, lv) {
  return { base, start: base - (lv > 0 ? game.carryDamage : 0), bonus: lifeBonus() };
}
function healthLabel({ start, base, bonus }) {
  return `${start}/${base} AP` + (bonus ? ` · 彩蛋 +${bonus}` : '');
}
function resetGoldCat() {
  game.goldCatCharge = 0;
  game.goldCatSpawned = false;
}
function startLevelHealth() {
  resetGoldCat();
  if (game.difficulty === 0) {
    game.stats = newRunStats();
    game.pinnedId = null;
  }
  game.stats.stage = game.difficulty + 1;
  game.catPoints = 0;
  game.runPearlShield = 0;
  const hp = levelHealth(params.maxPoints, game.difficulty);
  game.bonusPoints = hp.bonus;
  game.points = hp.start + hp.bonus;
  game.runPearlCat = 0;
  game.carryDamage = 0;
}
function applyDamage(dmg) {
  const d = Math.max(0, Math.round(dmg));
  game.points = Math.max(0, game.points - d);
  const spentCat = Math.min(game.catPoints, d);
  game.catPoints -= spentCat;
  game.bonusPoints = Math.max(0, game.bonusPoints - (d - spentCat));
}

// 继承资格与商店解锁分开。免费赠卡也会解锁，不能据此推断它已跨轮保留。
function settleRunUnlocks() {
  const pool = RELIC_POOL.filter(c => c.need > 0 && progress.paidThisRun[c.id]
    && !progress.inherited[c.id] && relicLevel(c) > 0);
  const draw = pool.length && params.keepUnlockCount > 0
    && (params.keepUnlockChance >= 1 || Math.random() < params.keepUnlockChance);
  const card = draw ? pool[Math.floor(Math.random() * pool.length)] : null;
  const snapshot = c => ({ id: c.id, name: c.name, level: relicLevel(c) });
  const inherited = RELIC_POOL.filter(c => progress.inherited[c.id] && relicLevel(c) > 0).map(snapshot);
  const kept = card ? snapshot(card) : null;
  const all = kept ? [...inherited, kept] : inherited;

  // 保留结算时的实际层数，包括已叠满的卡，但不让下一轮的购买改写继承名单。
  progress.relics = Object.fromEntries(all.map(c => [c.id, c.level]));
  progress.inherited = Object.fromEntries(all.map(c => [c.id, true]));
  progress.unlocked = { ...progress.inherited };
  progress.paidThisRun = {};
  progress.used = {};
  if (!progress.inherited.boba) progress.bobaRoundsLeft = 0;
  return { kept, inherited };
}
// ===== 肉鸽 9 局难度表（用户定稿 2026-11-30）=====
// 每一项是「在上一局数值基础上」的变化量，逐局累积应用；
// 伤害增量在 buildLevelBase 中先于减伤卡计算，其余难度变化在 simulateDifficulty 中应用。
// LV.1 基线 → LV.2 小鱼更多更快 → LV.3 章鱼×3（初始 2 只 → 6 只） → LV.4～6 小鱼速度分三步升至 LV.3 的 1.5 倍，LV.4 小鱼提速25%、撞鱼+3、撞鲨+10
// → LV.5 鲨鱼×3+鲨鱼提速 → LV.6 无回血猫+伤害+2 → LV.7 撞鲨+10、活动范围−15%+全场提速0.5倍
// → LV.8 定身更久+鲨鱼提速+回血猫×1.5+范围保持85% → LV.9 终局围攻（鱼+4·章鱼×1.25·撞鲨60·范围85%·鲨鱼260%）
// 2026-12-06 按「温和加难」定稿同步自 NEON_JELLY_九关难度与可调数值表.xlsx（逐关变化量表）。
// 冲刺期只在 LV.1 出现：LV.2 的 rushMul=0 把 rushSeconds 归零，之后各档保持 1（0×1=0）
// 范围语义：rangeMul 为逐关连乘；rangeAbs 为「本关绝对占初始的百分比」，一旦设置即覆盖连乘结果，
//           LV.7～9 均为初始范围的 85%，不逐关累乘。
const DIFFICULTY_STEPS = [
  // desc            fishAdd fishMul octoMul bossMul bossSpd catMul hitAdd bossHitAdd controlAdd rangeMul speedMul rushMul rangeAbs bossSizeMul
  { desc:'标准难度',      fishAdd:0, fishMul:1,   octoMul:1, bossMul:1, bossSpd:1,   catMul:1, hitAdd:0, bossHitAdd:0,   rangeMul:1,   speedMul:1,   rushMul:1 },
  { desc:'小鱼数量/速度×2·无冲刺', fishAdd:4, fishMul:2, octoMul:1, bossMul:1, bossSpd:1, catMul:1, hitAdd:0, bossHitAdd:0, rangeMul:1, speedMul:1, rushMul:0 },
  { desc:'章鱼×3',        fishAdd:0, fishMul:1,   octoMul:3, bossMul:1, bossSpd:1,   catMul:1, hitAdd:0, bossHitAdd:0,   rangeMul:1,   speedMul:1,   rushMul:1 },
  { desc:'章鱼累计×4·撞鱼+3·撞鲨+10', fishAdd:0, fishMul:1.25, octoMul:1.333, bossMul:1, bossSpd:1, catMul:1, controlAdd:1, hitAdd:3, bossHitAdd:10, rangeMul:1, speedMul:1, rushMul:1 },
  { desc:'鲨鱼×3·鲨鱼提速', fishAdd:0, fishMul:1.1, octoMul:1, bossMul:3, bossSpd:1.15, catMul:1, hitAdd:0, bossHitAdd:0, rangeMul:1, speedMul:1, rushMul:1 },
  { desc:'关卡无自带回血猫·撞鱼+2', fishAdd:0, fishMul:12/11,   octoMul:1, bossMul:1, bossSpd:1, catMul:0, hitAdd:2, bossHitAdd:0,   rangeMul:1,   speedMul:1,   rushMul:1 },
  { desc:'范围−15%·回血猫恢复·全场提速·撞鲨+10', fishAdd:0, fishMul:1, octoMul:1, bossMul:1, bossSpd:1, catMul:1, hitAdd:0, bossHitAdd:10, rangeMul:1,   speedMul:1.5, rushMul:1, rangeAbs:0.85 },
  { desc:'定身更久·鲨鱼提速·猫×1.5·范围保持85%', fishAdd:0, fishMul:1, octoMul:1, bossMul:1, bossSpd:1.4, catMul:1.5, controlAdd:1, hitAdd:0, bossHitAdd:0, rangeMul:1, speedMul:1, rushMul:1, rangeAbs:0.85, pointsAdd:5 },
  { desc:'终局围攻·鱼+4·章鱼+25%·撞鲨+20·范围−15%·鲨鱼放大', fishAdd:4, fishMul:1, octoMul:1.25, bossMul:1, bossSpd:1, catMul:1, hitAdd:0, bossHitAdd:20, rangeMul:1, speedMul:1, rushMul:1, rangeAbs:0.85, bossSizeMul:1.3, pointsAdd:5 }
];

// ===== 难度模拟：唯一的累乘实现 =====
// 输入 base（难度基线）+ 关卡等级 lv，输出该关的最终数值。
// applyDifficulty（写进 params 供实际生成）与 computeLevelStats / difficultySummary
// （供关卡说明面板显示）都调用它 → 说明面板与实际生成永远一致。
// base 里的 followRangeX/Y 是「初始范围」基准，rangeAbs 以它为绝对百分比覆盖。
function simulateDifficulty(base, lv) {
  const c = {};
  for (const k of Object.keys(DIFFICULTY_BASE)) c[k] = base[k];
  // lv 从 0 开始，始终从第一关基线计算，重试和预览不会重复累加。
  c.gameDuration = Math.min(params.maxGameDuration, base.gameDuration + lv * params.levelDurationStep);
  const baseX = c.followRangeX, baseY = c.followRangeY, baseBoss = c.bossSize;
  // 卡牌带来的猫（猫咪热线）：LV.6 的 catMul=0 只清掉关卡自带的猫，卡牌加成保留。
  const cardCats = Math.max(0, base.cardCats || 0);
  // LV.6 的 catMul=0 只在该关禁用回血猫，下一关自动恢复禁用前的值（含道具加成），
  // 不能走累积乘法：0 乘任何数都是 0，会让 LV.7～9 永远没有猫。
  let suppressedCatCount = null;
  for (let i = 0; i <= lv; i++) {
    const d = DIFFICULTY_STEPS[i];
    if (!d) break;
    if (i > 0) c.maxPoints = Math.min(params.pointsCap, c.maxPoints + (d.pointsAdd ?? params.pointsPerLevel));
    c.fishCount = Math.max(0, Math.round(c.fishCount + d.fishAdd));
    c.fishSpeed = +(c.fishSpeed * d.fishMul).toFixed(3);
    c.controlCount = Math.max(0, Math.round(c.controlCount * d.octoMul));
    c.bossCount = Math.max(0, Math.round(c.bossCount * d.bossMul));
    c.bossSpeed = +(c.bossSpeed * d.bossSpd).toFixed(3);
    if (d.catMul === 0) {
      if (suppressedCatCount === null) suppressedCatCount = c.flowerCount;
      // 只清掉关卡自带的猫；猫咪热线带来的猫照常投放（玩家选了卡就该有猫）
      c.flowerCount = cardCats;
    } else {
      if (suppressedCatCount !== null) {
        c.flowerCount = suppressedCatCount;
        suppressedCatCount = null;
      }
      c.flowerCount = Math.max(0, Math.round(c.flowerCount * d.catMul));
    }
    // rangeAbs：本关绝对范围（占初始的百分比），覆盖前面所有连乘结果；
    // 未设置则按 rangeMul 逐关连乘。LV.7～9 使用相同的绝对比例。
    if (d.rangeAbs != null) {
      c.followRangeX = +(baseX * d.rangeAbs).toFixed(3);
      c.followRangeY = +(baseY * d.rangeAbs).toFixed(3);
    } else {
      c.followRangeX = +(c.followRangeX * d.rangeMul).toFixed(3);
      c.followRangeY = +(c.followRangeY * d.rangeMul).toFixed(3);
    }
    c.elementSpeed = +(c.elementSpeed * d.speedMul).toFixed(3);
    // 鲨鱼尺寸倍率（LV9 ×1.2：150% → 180%）
    if (d.bossSizeMul != null) c.bossSize = +(baseBoss * d.bossSizeMul).toFixed(3);
    // rushMul=0 表示本局关闭冲刺（LV.2 起）：rushSeconds 归零后冲刺判定恒不成立
    c.rushSeconds = Math.max(0, Math.round(c.rushSeconds * d.rushMul));
  }
  return c;
}
// 把 LV.1~LV.n 的变化逐局应用到当前（已含道具加成）的 params 上
function applyDifficulty(lv) {
  // 基线 = 难度基线 + 玩家已持有的道具层数（buildLevelBase），
  // 与关卡说明面板 computeLevelStats 完全同源 → 说明 = 实际。
  const c = simulateDifficulty(buildLevelBase(lv), lv);
  for (const k of Object.keys(c)) params[k] = c[k];
}
function difficultyLevel() {
  if (!params.difficultyEnabled) return 0;
  // 肉鸽式：难度只取决于当前轮次的连胜数；GAME OVER 清零后回到 LV.1
  return Math.max(0, Math.min(params.difficultyMax - 1, progress.streak));
}
function catPearls(lv) {
  return params.fullHpCatPearls[Math.floor(lv / 3)];
}
// lv 从 0 开始，每轮重新计算。终局没有后续商店。
function levelClearPearls(lv) {
  if (lv >= params.difficultyMax - 1) return 0;
  const bonus = lv + 1 >= 6 ? params.lateClearBonus : 0;
  return params.clearPearls + lv * params.clearPearlsPerLevel + bonus;
}
function difficultyTitle(lv) { return 'LV.' + (lv + 1); }
function difficultySummary(lv) {
  if (!lv) return '标准难度';
  // 与关卡说明面板同一数据源（computeLevelStats）→ 摘要与面板、实际生成三者一致
  const c = computeLevelStats(lv);
  return `小鱼${c.fish}×${c.fishSpd} · 章鱼${c.octo} · 鲨鱼${c.boss}×${c.bossSpd} · 猫${c.cat} · 伤害${c.hit} · 定身${c.freeze}s · 范围${Math.round(c.range * 100)}% · 全场×${c.spd}`;
}

// 关卡难度说明：标题手写，数值条目自动生成（全部来自 computeLevelStats = 玩家实际数值）。
// rationale：手写文案里的数字一旦与难度表脱节就会长期骗玩家（曾出现「范围 −15%」
// 而实际是 90% = −10%）。改为自动生成后，说明面板永远等于真实难度。
const LEVEL_BRIEF_TITLES = [
  '标准难度 · 热身局',
  '小鱼翻倍 · 取消冲刺',
  '章鱼 ×3',
  '章鱼 ×4 · 撞击更痛',
  '鲨鱼 ×3 · 鲨鱼提速',
  '关卡无自带回血猫 · 撞击更痛',
  '空间压缩 · 全场提速',
  '定身更久 · 鲨鱼提速',
  '终局围攻 · 鲨鱼放大'
];
// 相邻两关的差异条目：只列出真正变化的项，玩家一眼看出「这关比上关多了什么」
function buildBriefChanges(lv) {
  const cur = computeLevelStats(lv);
  const out = [];
  const reward = levelClearPearls(lv);
  if (reward) out.push('通关奖励 ' + reward + ' 颗珍珠');
  if (lv === 0) {
    out.push(cur.fish + ' 条小鱼 / ' + cur.octo + ' 只章鱼 / ' + cur.boss + ' 条鲨鱼');
    out.push('吃到小猫回血 +' + cur.fishBonus + ' AP，撞小鱼 −' + cur.hit + ' AP');
    out.push(cur.rush > 0 ? '最后 ' + cur.rush + ' 秒全场加速冲刺' : '本关无冲刺');
    return out;
  }
  const prev = computeLevelStats(lv - 1);
  const pct = (v) => Math.round(v * 100) + '%';
  // 小鱼
  if (catPearls(lv) !== catPearls(lv - 1)) out.push('满血吃猫每只 +' + catPearls(lv) + ' 颗珍珠');
  if (lv === params.difficultyMax - 1) out.push('满血吃猫额外 +1 AP，受伤时优先消耗');
  if (cur.fish !== prev.fish) out.push('小鱼 ' + prev.fish + ' → ' + cur.fish + ' 条');
  if (cur.fishSpd !== prev.fishSpd) out.push('小鱼速度 ×' + +(cur.fishSpd / prev.fishSpd).toFixed(2));
  // 章鱼
  if (cur.octo !== prev.octo) out.push('章鱼 ' + prev.octo + ' → ' + cur.octo + ' 只');
  if (cur.freeze !== prev.freeze) out.push('章鱼定身 ' + prev.freeze + 's → ' + cur.freeze + 's');
  // 鲨鱼
  if (cur.boss !== prev.boss) out.push('鲨鱼 ' + prev.boss + ' → ' + cur.boss + ' 条');
  if (cur.bossSpd !== prev.bossSpd) out.push('鲨鱼速度 ×' + (cur.bossSpd / prev.bossSpd).toFixed(1).replace('.0', ''));
  if (cur.bossHit !== prev.bossHit) out.push('撞鲨鱼 −' + prev.bossHit + ' → −' + cur.bossHit + ' AP');
  if (cur.bossSize !== prev.bossSize) out.push('鲨鱼尺寸 ' + Math.round(prev.bossSize * 100) + '% → ' + Math.round(cur.bossSize * 100) + '%');
  // 回血猫（LV.6 只清掉关卡自带的猫，猫咪热线带来的猫保留）
  if (cur.cat !== prev.cat) {
    if (cur.cat === 0) out.push(catPartyAvailable(lv) ? '本关没有自带回血猫 · 猫咪派对仍有机会出现' : '本关没有自带回血猫');
    else if (DIFFICULTY_STEPS[lv] && DIFFICULTY_STEPS[lv].catMul === 0) out.push('关卡自带回血猫清零 · 猫咪热线保留 ' + cur.cat + ' 只');
    else out.push('回血小猫 ' + prev.cat + ' → ' + cur.cat + ' 只');
  }
  // 伤害
  if (cur.hit !== prev.hit) out.push('撞小鱼 −' + prev.hit + ' → −' + cur.hit + ' AP');
  // 范围
  if (cur.range !== prev.range) {
    const dir = cur.range < prev.range ? '缩小' : '扩大';
    out.push('水母活动范围' + dir + '至 ' + pct(cur.range) + '（黄虚线标出边界）');
  } else if (cur.range < 1) {
    out.push('活动范围保持 ' + pct(cur.range) + '（黄虚线标出边界）');
  }
  // 全场速度
  if (cur.spd !== prev.spd) out.push('全场元素速度 ×' + (cur.spd / prev.spd).toFixed(1).replace('.0', ''));
  // 冲刺
  if (cur.rush !== prev.rush) out.push(cur.rush > 0 ? '本关恢复冲刺（最后 ' + cur.rush + 's）' : '本关取消冲刺加速');
  return out;
}
// 兼容旧调用点：LEVEL_BRIEFS[lv].title / .changes
const LEVEL_BRIEFS = LEVEL_BRIEF_TITLES.map((title, lv) => ({
  title: title,
  get changes() { return buildBriefChanges(lv); }
}));
// 关卡说明数值：与 applyDifficulty 完全同源（含 LV.6 禁用猫、LV.7 恢复），保证说明=实际。
// 基线取 difficultyBaseline（GUI 真实初始值，每局 prepareRun 时捕获），不取硬编码常量。
function computeLevelStats(lv) {
  const c = simulateDifficulty(buildLevelBase(lv), lv);
  return {
    fish: c.fishCount, fishSpd: c.fishSpeed, octo: c.controlCount,
    boss: c.bossCount, bossSpd: c.bossSpeed, bossHit: c.bossPenalty,
    cat: c.flowerCount, hit: c.hitPenalty, freeze: c.controlSeconds,
    duration: c.gameDuration, range: c.followRangeX, spd: c.elementSpeed, rush: c.rushSeconds, bossSize: c.bossSize,
    fishBonus: c.flowerBonus, hp: levelHealth(c.maxPoints, lv)
  };
}
// 只按结算前余额折算。与保留的卡牌一起保存，避免写入结算前的旧卡组。
function carryOverPearls(remain) {
  const carry = Math.ceil(remain * params.carryPearlRatio);
  progress.pearls = carry;
  progress.carryPool = carry;
  return carry;
}

function resetProgress() {
  endSeaEvent();
  game.pendingLuckyId = null;
  resetGoldCat();
  game.pinnedId = null;
  game.stats = newRunStats();
  game.catPoints = 0;
  game.lastEarlyOffers = [];
  progress.pearls = 0;
  progress.carryPool = 0;
  progress.wins = 0;
  progress.runs = 0;
  progress.runNo = 1;
  progress.streak = 0;
  clearRunCards();
  // 轮末标记一并复位：回到第 1 轮后，下一次 GAME OVER 必须能重新结算与 +1
  game.runNoBumped = false;
  saveProgress();
}
// 轮次 +1（唯一入口）：一轮结束 → 下一轮开始时调用一次。
// game.runNoBumped 保证同一轮只 +1 一次 —— GAME OVER 后走「开局抽卡 → 选卡」路径时，
// finishRunStartDraw 与 applyRewardCard 两条分支都会汇入新一轮，必须共用这一个闸门，
// 否则会出现「抽卡兜底路径 +1、正常选卡路径漏加」的不一致（2026-12-05 实测 bug）。
function bumpRunNo() {
  if (game.runNoBumped) return;
  game.runNoBumped = true;
  progress.runNo = Math.max(1, progress.runNo) + 1;
  persistProgress();
}
// 注意：轮末收尾不再有独立的「折算 + 保留卡」路径 —— 退出（quitToStart）已改为整局重启，
//   GAME OVER 的折算与保留卡只在 settleGame 里做一次。endRunClearRunState 已随该规则移除。
loadProgress();

const game = {
  carryDamage: 0,             // 通关后尚未恢复的基础血量缺口，仅在下一关开局使用一次
  points: params.maxPoints,   // 当前点数（含生命彩蛋和终关额外血量），归零则 GAME OVER
  bonusPoints: 0,             // 生命彩蛋赠送的剩余生命额度：受击先扣猫咪额外血量，再扣彩蛋，扣光后生命上限回到 params.maxPoints
  catPoints: 0,               // 终关满血吃猫获得，受击先扣，不挤占基础与彩蛋血量
  stats: newRunStats(),
  runPearlShield: 0,
  pinnedId: null,
  timeLeft: params.gameDuration, // 剩余秒数，归零且还有点数则胜利
  won: false,                 // 是否胜利结算
  winStart: 0,                // 胜利结算时刻，驱动水母舞蹈 loop
  runPearlCat: 0,             // 本局局内满血吃猫珍珠
  lastCelebrate: 0,           // 上次补充庆祝彩纸的时间
  started: false,             // 是否已经开始（开始框显示期间暂停游戏）
  over: false,
  previousBell: null,
  diamondUntil: 0,            // 金刚模式无敌到期时刻（ms）：鼠标右键或方向键←→同按触发
  diamondSec: 0.5,           // 本次金刚模式实际生效时长（秒）：用于免伤计时条
  diamondReadyAt: 0,
  ghostUntil: 0,
  defending: false,           // 鼠标左键举盾是否生效
  guardHitAt: 0,             // 只驱动盾线回弹，不参与碰撞和减伤
  guardHitSegment: 0,
  guardHitPower: 0,
  defenseUntil: 0,            // 护盾自动到期时刻（ms）：到时自动收盾，即使按住左键
  flashUntil: 0,
  jellyFlashUntil: 0,  // 水母本体受击闪烁结束时刻（比白闪更长，闪烁更明显）
  healFlashUntil: 0,   // 吃到猫的高亮提示
  spawnDelayLeft: params.spawnDelay,  // 开局入场延迟剩余秒数（>0 时不生成任何目标）
  targetsSpawned: false,              // 本局目标是否已生成（保证 spawnDelay=0 时也能生成一次）
  introStart: 0,                      // 开场动画开始时刻（performance.now 毫秒），由 beginSpawnDelay 设置
  fish: [],
  healFlowers: [],          // 当前在场的回血猫（已投放且尚未离场/被吃）
  catSpawnPlan: [],         // 本关回血猫的投放计划（按时间排序）
  seaEvent: null,
  pendingLuckyId: null,
  runPearlTide: 0,
  goldCatCharge: 0,
  goldCatSpawned: false,  // 本关金猫出场即用掉机会，漏接不再补发。
  catSpawnIndex: 0,         // 已投放到计划中的第几只
  bosses: [],          // 鲨鱼伤害随关卡和护甲层数变化
  controllers: [],     // 章鱼：碰到后被定身，时长随关卡增长
  bossSpawned: 0,      // 本局已生成的鲨鱼条数
  bossTimer: 0,        // 下一条常规鲨鱼的出场倒计时
  controlTimer: 0,     // 下一只章鱼的出场倒计时
  controlUntil: 0,     // 定身结束时刻（performance.now 毫秒）
  frozenFollowX: 0,    // 定身瞬间锁住的位置
  frozenFollowY: 0,
  healEffects: [],     // 爱心/骷髅/庆祝粒子 + AP 飘字特效
  // --- 通关奖励状态（仅在结算界面出现） ---
  rewardPending: false,   // 胜利结算已显示、等待玩家进入卡牌商店
  rewardOpen: false,      // 通关卡牌商店面板是否打开
  rewardCards: [],        // 本局通关抽出的候选道具（当前批次）
  lastEarlyOffers: [],    // 前三关上次展示的首批卡牌，用于轮换选项
  rewardSold: new Set(),  // 本次进店已购买的卡牌 ID，含首次解锁和免费领取
  paidRefreshes: 0,
  freeRefreshUsed: false,
  rewardMode: 'roundEnd', // 选卡模式：roundEnd=局末常规卡牌商店；runStart=新一轮开局前抽卡
  runStartAfterDraw: null,// 开局抽卡选完后去哪：'direct'=直接开 LV.1；'startPage'=回开始页选操控方式
  runNoBumped: false,    // 防止本轮重复增加轮次
  rewardPick: 0,          // 当前选中的卡索引
  rewardPickSince: 0,     // 当前指向稳定起始时刻（切卡需稳定才确认）
  rewardJustUnlockedId: null, // 正在播放解锁动画、动画结束后自动获得第 1 层的卡
  rewardTakingId: null, // 已确认使用，正在播放卡牌放大收回动画
  rewardIdleSince: 0,     // 选卡面板打开时刻（挂机计时锚点）
  quitPromptOpen: false,  // 挂机退出询问弹窗是否打开
  paused: false,          // 游戏中暂停（空格触发）：冻结倒计时/碰撞/特效，恢复时时间锚点整体后移
  pauseStart: 0,          // 暂停开始时刻（performance.now 毫秒）
  levelIntroOpen: false,  // 关卡难度说明弹窗是否打开（选卡确认后、下一关开始前）
  runSummaryOpen: false,  // 本轮结算弹窗是否打开（GAME OVER 后告知珍珠 + 随机保留卡，确认后进下一轮）
  lastRunSummary: null,   // 最近一次 GAME OVER 的结算快照
  runComplete: false,     // 第 9 局通关：本轮已结束，等待 NEW RUN
  runCleared: false,      // 通关后是否已执行过全清零（一次性标记，防止重复清）
  roundBannerUntil: 0,    // ROUND 字幕结束时刻（performance.now 毫秒）
  finaleActive: false,    // 通关庆祝过场是否正在播放
  finaleStart: 0,         // 通关过场开始时刻（毫秒）
  difficulty: 0           // 本局难度等级（0 = LV.1）
};

// 开场展示期：水母只播放居中动画，不响应鼠标位置或防御
function introIsActive() {
  return params.introEnabled && params.spawnDelay > 0
    && game.started && !game.over && !game.targetsSpawned;
}

// 画面上下安全区：目标中心 y 不得超出 [h*margin+半高, h*(1-margin)-半高]
// floatMarginY 越大，元素离画面上下边缘越远
function safeYRange(h, drawH) {
  const m = params.floatMarginY;
  const half = drawH * 0.5;
  let lo = h * m + half, hi = h * (1 - m) - half;
  if (lo > hi) lo = hi = h * 0.5;   // 极端边距下退化为中线
  return { lo, hi };
}
// 在安全区内随机取一个中心 y，并为上下摆动预留振幅 amp（摆动时不会顶出边界）
function randomSafeBaseY(h, drawH, amp) {
  const r = safeYRange(h, drawH);
  const lo = r.lo + amp, hi = r.hi - amp;
  return hi > lo ? lo + Math.random() * (hi - lo) : (r.lo + r.hi) * 0.5;
}
function clampY(y, h, drawH) {
  const r = safeYRange(h, drawH);
  return Math.max(r.lo, Math.min(r.hi, y));
}

// 补位的小鱼从右侧进入。开局领游的小鱼由 resetFish 放到画面内。
const MIN_FISH_SPEED = 58;
function makeFish(edge = 0) {
  const w = asciiCanvas.width;
  const h = asciiCanvas.height;
  const dir = -1;
  const type = Math.floor(Math.random() * fishImages.length);
  const img = fishImages[type];
  const imgW = img.naturalWidth || 240;
  const imgH = img.naturalHeight || 76;
  // 以宽度定尺寸：目标宽度随 fishSize 放大，高度按图片原始比例
  const drawW = 66 * params.fishSize * (0.9 + Math.random() * 0.25);
  const drawH = drawW * (imgH / imgW);
  const speed = (MIN_FISH_SPEED + Math.random() * 62) * params.fishSpeed;
  const wave = params.fishWaveMin + Math.random() * (params.fishWaveMax - params.fishWaveMin);
  let bobAmp = Math.min(78, h * wave);
  let baseY = randomSafeBaseY(h, drawH, bobAmp);
  if (edge) {
    // 边缘泳道覆盖伞帽可达的最高或最低位置。以伞帽上半圆为准，不追踪玩家。
    const scale = params.jellyScale;
    const range = jellyFullRange(scale);
    const limit = edge < 0 ? range.capMaxY : range.capMinY;
    const { y: rim, r: radius } = projectBell(new THREE.Vector3(0, limit, 0), scale);
    const bounds = safeYRange(h, drawH);
    const low = Math.max(bounds.lo, rim - radius);
    const high = Math.min(bounds.hi, rim - radius * 0.08);
    if (low < high) {
      baseY = (low + high) / 2;
      bobAmp = Math.min(bobAmp, (high - low) / 2);
    }
  }
  // 快鱼也要能看见完整起伏，限制最短周期以免在小窗口里抖动。
  const crossing = w / (speed * params.elementSpeed);
  const period = Math.max(1.55, Math.min(2.5 + Math.random() * 1.1, crossing / 1.35));
  return {
    x: w + drawW,
    y: baseY,
    baseY,     // 围绕随机中心摆动，不逐帧漂移
    dir,
    type,
    img,
    drawW,
    drawH,
    speed,
    phase: Math.random() * Math.PI * 2,
    driftPhase: Math.random() * Math.PI * 2,
    bobAmp,
    bobSpeed: Math.PI * 2 / period,
    pitch: 0
  };
}

// 在原有鱼群中轮换上下两条边缘路线，其余保持随机，不增加数量或伤害。
let fishPass = 0;
function nextFish() {
  const slot = fishPass++ % 6;
  const f = makeFish(slot === 1 ? -1 : slot === 3 ? 1 : 0);
  // 窄屏的高速鱼很快就能横穿半屏。只拉开右侧出发距离，不跳过任何碰撞。
  const lead = 0.85 - (params.gameDuration - game.timeLeft);
  if (fishPass > 1 && lead > 0) {
    const bell = jellyScreenCenter(params.jellyScale);
    const nose = Math.hypot(f.drawW, f.drawH) / 2;
    f.x = Math.max(f.x, bell.x + bell.r + nose + f.speed * params.elementSpeed * lead);
  }
  return f;
}
function resetFish(opening) {
  fishPass = 0;
  game.fish.length = 0;
  const n = Math.max(0, Math.round(params.fishCount));
  for (let i = 0; i < n; i++) {
    const f = nextFish();
    if (i === 0) {
      const h = asciiCanvas.height;
      f.x = opening.x;
      // 首帧就和鲨鱼分开，中间留给章鱼，三者都沿正常轨迹游动。
      f.y = f.baseY = clampY(h * (opening.sharkDown ? 0.32 : 0.68), h, f.drawH + 2 * f.bobAmp);
      f.phase = f.driftPhase = opening.sharkDown ? Math.PI : 0;
    } else {
      f.x += (i - 1) * (f.drawW + 60 + Math.random() * 80);
    }
    game.fish.push(f);
  }
}

// 回血花：从右侧缓慢漂浮入场，比鱼慢、更好辨认
function makeHealFlower() {
  const w = asciiCanvas.width;
  const h = asciiCanvas.height;
  const img = healFlowerImg;
  const imgW = img.naturalWidth || 200;
  const imgH = img.naturalHeight || 189;
  const drawW = 54 * (0.9 + Math.random() * 0.2);
  const drawH = drawW * (imgH / imgW);
  const bobAmp = (12 + Math.random() * 12) * 0.35;   // 实际摆动幅度（更新时乘了 0.35）
  // y 中心收在画面上下安全区内
  const baseY = randomSafeBaseY(h, drawH, bobAmp);
  return {
    x: w + drawW,
    y: baseY,
    baseY,
    img,
    drawW,
    drawH,
    speed: 34 + Math.random() * 22,   // 速度提高，仍比鱼略慢、好辨认
    phase: Math.random() * Math.PI * 2,
    bobAmp: 12 + Math.random() * 12,
    bobSpeed: 0.9 + Math.random() * 0.8
  };
}

// 普通猫和派对猫共用金猫资格。已经在场的猫不会中途变色。
function catSpeedLimit() {
  return MIN_FISH_SPEED * params.fishSpeed * 0.7;
}
function addHealCat(cat) {
  cat.golden = !game.goldCatSpawned && game.goldCatCharge === GOLD_CAT_TARGET && hasCombo('goldenCat');
  if (cat.golden) game.goldCatSpawned = true;
  game.healFlowers.push(cat);
}

// 事件只在激活时加一队，不改动常规投放计划。两列交错，五只同时可见。
function spawnCatParty(w, h) {
  const margin = swimMargin(h, rangeScale());
  const gapY = Math.min(65, (h - margin * 2) / 5);
  const gapX = Math.min(93, w * .13);
  const right = w - Math.max(42, w * .09);
  const speed = Math.min(catSpeedLimit(), (right + 36) / (SEA_EVENT_SECONDS * params.elementSpeed));
  const midY = h / 2 + (Math.random() - .5) * Math.max(0, h - margin * 2 - gapY * 5);
  for (let i = 0; i < 5; i++) {
    const f = makeHealFlower();
    f.x = right - (i % 2 ? 0 : gapX);
    f.baseY = f.y = midY + (i - 2) * gapY;
    f.bobAmp = Math.min(f.bobAmp, gapY * .26);
    f.speed = speed;
    addHealCat(f);
  }
}

// ===== 常规回血猫：每关固定总数，按时间轴均匀投放 =====
// 从正式倒计时开始排程。猫被吃掉或游出画面后不补位。
function resetHealFlowers() {
  game.healFlowers.length = 0;
  game.catSpawnIndex = 0;          // 已投放计数
  game.catSpawnPlan = [];
  const n = Math.max(0, Math.round(params.flowerCount));
  if (!n) return;
  // 猫从 x = 画布宽 + drawW 走到 x < -drawW 才算离场，需横跨 (画布宽 + 2×drawW)。
  // 猫的最高速度固定为当前关卡「最慢普通小鱼」的 70%：无论鱼速倍率或全场提速如何变化，
  // 猫都会明显慢于小鱼。
  const w = asciiCanvas.width;
  const speedScale = Math.max(0.01, params.elementSpeed);
  const cats = [];
  const catSpeedCeiling = catSpeedLimit();
  let longestPassSeconds = 0;
  for (let i = 0; i < n; i++) {
    const f = makeHealFlower();
    const distance = w + 2 * f.drawW;
    f.speed = catSpeedCeiling * (0.9 + Math.random() * 0.1);
    longestPassSeconds = Math.max(longestPassSeconds, distance / (f.speed * speedScale));
    cats.push(f);
  }
  // 正常预留横穿时间。短关或宽屏下优先分散投放，避免所有猫挤在开场。
  const duration = params.gameDuration;
  const firstSpawn = Math.min(1.5, Math.max(0.25, duration * 0.04));
  const latestSpawn = Math.max(duration * 0.75, duration - 0.5 - longestPassSeconds);
  const window = latestSpawn - firstSpawn;
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? firstSpawn : firstSpawn + window * i / (n - 1);
    const f = cats[i];
    game.catSpawnPlan.push({
      t,
      speed: f.speed,
      baseY: f.baseY,
      bobAmp: f.bobAmp,
      bobSpeed: f.bobSpeed,
      phase: f.phase,
      drawW: f.drawW,
      drawH: f.drawH,
      img: f.img
    });
  }
}

// 鲨鱼逐帧动画。除开场首条外，常规鲨鱼和迁徙鲨鱼都从右侧逼近。
// rush=true 为冲刺期末条：速度更快、帧动画更快，压迫感更强
function makeBoss(rush = false, opening = null) {
  const w = asciiCanvas.width;
  const h = asciiCanvas.height;
  const pixelScale = Math.min(w * 0.34, 210) * params.bossSize / 500;
  const drawW = bossWidth * pixelScale;
  const drawH = bossHeight * pixelScale;
  const { lo, hi } = safeYRange(h, drawH);
  const phase = opening ? (opening.sharkDown ? 0 : Math.PI) + Math.PI / 5 : Math.random() * Math.PI * 2;
  const baseY = (lo + hi + (hi - lo) * Math.sin(phase)) / 2;
  // 用屏宽换算速度，避免宽屏下鲨鱼在同一区域徘徊太久。
  const baseSpeed = w / (params.bossCrossSeconds * (0.9 + Math.random() * 0.2));
  return {
    x: opening?.x ?? w + drawW / 2,
    y: baseY,
    drawW,
    drawH,
    contactResolved: false,
    // 首关末段另有全场 ×2，额外加速限制为 ×1.2，给玩家留出反应时间。
    speed: baseSpeed * (rush ? 1.2 : 1) * params.bossSpeed,
    rush,                                        // 是否为末尾加速登场的那条
    frameMs: rush ? Math.max(70, params.bossFrameMs * 0.6) : params.bossFrameMs,  // 帧动画更快
    phase,
    swimPeriod: 3.8 + Math.random() * 0.6
  };
}

// 章鱼：碰到后水母被定身（位置锁住，手暂时无法带动）
function makeController() {
  const w = asciiCanvas.width;
  const h = asciiCanvas.height;
  const img = controlImg;
  const imgW = img.naturalWidth || 220;
  const imgH = img.naturalHeight || 264;
  const drawW = 70 * (0.9 + Math.random() * 0.2);
  const drawH = drawW * (imgH / imgW);
  const bobAmp = (10 + Math.random() * 10) * 0.35;   // 实际摆动幅度（更新时乘了 0.35）
  // y 中心收在画面上下安全区内
  const baseY = randomSafeBaseY(h, drawH, bobAmp);
  return {
    x: w + drawW,
    y: baseY,
    baseY,
    img,
    drawW,
    drawH,
    speed: 46 + Math.random() * 22,   // 速度提高
    phase: Math.random() * Math.PI * 2,
    bobAmp: 10 + Math.random() * 10,
    bobSpeed: 1.0 + Math.random() * 0.7
  };
}

// 吃到猫：在碰撞点爆出一组粒子 + 一条上浮飘字。
// 未满血 → 粉色爱心 + AP+ 飘字；满血（AP 已达上限）→ 爆珍珠 icon + 白色加粗珍珠飘字（由 pearlGain 传入）
function spawnHealEffects(x, y, pearlGain, extraLife = false, restored = 0, golden = false) {
  const nowMs = performance.now();
  if (pearlGain > 0) {
    // 满血吃猫：爆出珍珠 icon（与 HUD 像素珍珠同款），向外迸射后缓缓上浮
    const n = 6;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const sp = 0.07 + Math.random() * 0.07;
      game.healEffects.push({
        kind: 'pearlIcon',
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 0.035,
        born: nowMs,
        life: 1000,
        size: 12 + Math.random() * 4
      });
    }
  } else {
    for (let i = 0; i < 6; i++) {
      game.healEffects.push({
        kind: 'heart',
        x: x + (Math.random() - 0.5) * 46,
        y: y + (Math.random() - 0.5) * 30,
        vx: (Math.random() - 0.5) * 0.05,
        vy: -0.035 - Math.random() * 0.03,
        born: nowMs,
        life: 900,
        phase: Math.random() * Math.PI * 2,
        hue: Math.random() < 0.5 ? '#ff40a0' : '#ff7ac2'
      });
    }
  }
  game.healEffects.push({
    kind: golden || pearlGain > 0 ? 'pearlText' : 'text', golden,
    x, y: y - 22,
    vy: -0.055,
    born: nowMs,
    life: 1100,
    label: pearlGain > 0
      ? '+' + Math.round(pearlGain) + (pearlGain === 1 ? ' PEARL' : ' PEARLS') + (extraLife ? '  +1 AP' : '')
      : 'AP+' + Number(restored.toFixed(1))
  });
}

// 未举盾撞鱼时显示骷髅头和扣血数字。
function spawnDamageEffects(x, y, amount = params.hitPenalty) {
  const nowMs = performance.now();
  game.healEffects.push({
    kind: 'skull',
    x, y: y - 8,
    born: nowMs,
    life: 850
  });
  game.healEffects.push({
    kind: 'damageText',
    x, y: y - 34,
    vy: -0.05,
    born: nowMs,
    life: 1000,
    label: `AP-${Math.round(amount)}`
  });
}

// 未举盾撞鲨鱼时显示红色血滴和 KILLING！飘字。
function spawnBossHitEffects(x, y, amount = params.bossPenalty) {
  const nowMs = performance.now();
  game.healEffects.push({
    kind: 'bloodDrop',
    x: x - 34,
    y: y - 12,
    vy: -0.025,
    born: nowMs,
    life: 1200
  });
  game.healEffects.push({
    kind: 'killingText',
    x: x + 16,
    y: y - 52,
    vy: -0.035,
    born: nowMs,
    life: 1400,
    label: `KILLING！AP-${Math.round(amount)}`
  });
}

// 碰到章鱼：单个大雪花盖住水母 + 蓝色定身提示飘字
function spawnControlEffects(x, y) {
  const nowMs = performance.now();
  // 大雪花：在碰撞点（水母位置）固定大小出现 1 秒后淡出（不放大）
  game.healEffects.push({
    kind: 'bigSnow',
    x, y,
    born: nowMs,
    life: 1000
  });
}

// 胜利庆祝：彩纸碎片 + 星星从屏幕上方撒落
function spawnVictoryEffects() {
  const nowMs = performance.now();
  const w = asciiCanvas.width;
  const h = asciiCanvas.height;
  const colors = ['#ff40a0', '#ffffff', '#ffd166', '#7be0ff', '#b6ff9c'];
  // 彩纸：从屏幕上部随机撒落，带旋转与左右摆动
  for (let i = 0; i < 90; i++) {
    game.healEffects.push({
      kind: 'confetti',
      x: Math.random() * w,
      y: -20 - Math.random() * h * 0.8,
      vx: (Math.random() - 0.5) * 0.05,
      vy: 0.06 + Math.random() * 0.12,
      born: nowMs + Math.random() * 500,   // 分批落下
      life: 3200 + Math.random() * 1800,
      color: colors[i % colors.length],
      size: 4 + Math.random() * 5,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.012,
      phase: Math.random() * Math.PI * 2
    });
  }
  // 星星：在原地点亮后放大淡出
  for (let i = 0; i < 14; i++) {
    game.healEffects.push({
      kind: 'winStar',
      x: w * (0.2 + Math.random() * 0.6),
      y: h * (0.25 + Math.random() * 0.5),
      born: nowMs + Math.random() * 400,
      life: 1400 + Math.random() * 900,
      color: colors[i % colors.length],
      size: 12 + Math.random() * 10
    });
  }
}

// 胜利后持续补一小撮彩纸，让庆祝框弹出时背景一直有粒子
function spawnVictoryBurst() {
  const nowMs = performance.now();
  const w = asciiCanvas.width;
  const colors = ['#ff40a0', '#ffffff', '#ffd166', '#7be0ff', '#b6ff9c'];
  for (let i = 0; i < 18; i++) {
    game.healEffects.push({
      kind: 'confetti',
      x: Math.random() * w,
      y: -10 - Math.random() * 40,
      vx: (Math.random() - 0.5) * 0.05,
      vy: 0.07 + Math.random() * 0.11,
      born: nowMs,
      life: 3000 + Math.random() * 1200,
      color: colors[i % colors.length],
      size: 4 + Math.random() * 5,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.012,
      phase: Math.random() * Math.PI * 2
    });
  }
}

// All event times follow the same elapsed seconds as the level clock.
const SEA_EVENT_SECONDS = 15;
const TIDE_LIFETIME = 5;
const TIDE_PEARL_SIZE = 39;
const SEA_EVENTS = {
  current: { name: '深海暗流', hint: e => e.dir > 0 ? '水流向右 → 向左移动抵消推力' : '水流向左 ← 向右移动抵消推力' },
  migration: { name: '鲨鱼迁徙', hint: '两条额外鲨鱼将先后从右侧游入' },
  lucky: { name: '幸运商店', hint: '吃海星暂停选卡 · 免费一张，下关生效' },
  tide: { name: '珍珠潮汐', hint: '收集上浮的珍珠，每颗 +1' },
  party: { name: '猫咪派对', hint: () => '5 只猫 · 每只 +' + params.flowerBonus + ' AP · 满血 +' + catPearls(game.difficulty) + ' 珍珠' },
  calm: { name: '静谧海域', hint: '水母减速 ' + params.calmSlowPercent + '% · 敌人速度不变' }
};
const eventNotice = document.getElementById('sea-notice');
const eventTitle = document.getElementById('sea-title');
const eventTimer = document.getElementById('sea-time');
const eventHint = document.getElementById('sea-hint');
const drawnSeaEvents = new Set();
let lastSeaEvent = '';
function catPartyAvailable(lv) {
  const level = lv + 1;
  return progress.runNo >= 2 && level >= 4 && level <= 9;
}
function luckyShopAvailable() {
  const level = game.difficulty + 1;
  return level >= 6 && level <= 8 && level < params.difficultyMax &&
    params.rewardEnabled && RELIC_POOL.some(canOfferRelic);
}
function scheduleSeaEvent() {
  // 每轮首关不抽取事件，也不消耗事件池或沿用上一关的预警。
  endSeaEvent();
  game.runPearlTide = 0;
  if (game.difficulty === 0) return;
  // 先按当前轮次和关卡筛选，事件池重置时也只从可用事件中抽取。
  const pool = Object.keys(SEA_EVENTS).filter(key => {
    if (key === 'party') return catPartyAvailable(game.difficulty);
    if (key === 'lucky') return luckyShopAvailable();
    return true;
  });
  let choices = pool.filter(key => !drawnSeaEvents.has(key));
  if (!choices.length) {
    drawnSeaEvents.clear();
    choices = pool.filter(key => key !== lastSeaEvent);
  }
  const key = choices[Math.floor(Math.random() * choices.length)];
  drawnSeaEvents.add(key);
  lastSeaEvent = key;
  // 长关沿用第 15～32 秒开始。短关提前预警，给事件留足 15 秒和结尾缓冲。
  const first = Math.ceil(params.gameDuration / 4);
  const last = Math.min(32, params.gameDuration - SEA_EVENT_SECONDS - 1);
  const start = first + Math.floor(Math.random() * (last - first + 1));
  game.seaEvent = { key, start, dir: Math.random() < .5 ? -1 : 1,
    y: .31 + Math.random() * .38, active:false, age:0, sharks:0, drops:[], star:null };
}
function endSeaEvent() {
  game.seaEvent = null;
  eventNotice.hidden = true;
}
function eventActive(key) {
  return game.seaEvent?.active && game.seaEvent.key === key;
}
function currentPull() {
  if (!eventActive('current')) return 0;
  const e = game.seaEvent;
  return e.dir * .32 * Math.sin(Math.PI * e.age / SEA_EVENT_SECONDS);
}
function updateSeaEvent(center, nowMs) {
  const e = game.seaEvent;
  if (!e) return;
  if (e.key === 'lucky' && !luckyShopAvailable()) { endSeaEvent(); return; }
  const def = SEA_EVENTS[e.key];
  const age = params.gameDuration - game.timeLeft - e.start;
  if (age < -3) return;
  if (age >= SEA_EVENT_SECONDS) { endSeaEvent(); return; }
  if (eventNotice.hidden || (!e.active && age >= 0)) {
    eventNotice.hidden = false;
    eventNotice.classList.toggle('warning', age < 0);
    eventNotice.dataset.event = e.key;
    eventTitle.textContent = def.name;
    eventHint.textContent = typeof def.hint === 'function' ? def.hint(e) : def.hint;
  }
  const timer = age < 0 ? Math.ceil(-age) + ' 秒后' : '剩余 ' + Math.ceil(SEA_EVENT_SECONDS - age) + ' 秒';
  if (eventTimer.textContent !== timer) eventTimer.textContent = timer;
  if (age < 0) return;
  const w = asciiCanvas.width, h = asciiCanvas.height;
  if (!e.active && e.key === 'party') spawnCatParty(w, h);
  if (!e.active && e.key === 'tide') {
    for (let i = 0; i < 6; i++) e.drops.push({ start:i * (SEA_EVENT_SECONDS - TIDE_LIFETIME) / 5, x0:.19 + Math.random() * .62 });
  }
  e.age = age;
  e.active = true;
  if (e.key === 'migration' && e.sharks < 2 && age >= e.sharks * SEA_EVENT_SECONDS / 2) {
    game.bosses.push(makeBoss());
    e.sharks++;
  } else if (e.key === 'lucky') {
    const u = age / SEA_EVENT_SECONDS;
    const x = w * (.5 + e.dir * (u - .5) * .67);
    const y = h * (e.y + Math.sin(age * 1.7) * .07);
    e.star = { x, y };
    if (Math.hypot(center.x - x, center.y - y) < center.r * .55 + 11) {
      endSeaEvent();
      openLuckyShop(nowMs);
    }
  } else if (e.key === 'tide') {
    for (const drop of e.drops) {
      const t = age - drop.start;
      if (drop.taken || t < 0 || t >= TIDE_LIFETIME) continue;
      drop.x = w * drop.x0 + Math.sin(t * 2 + drop.start) * 21;
      drop.y = h * (.92 - .84 * t / TIDE_LIFETIME);
      if (Math.hypot(center.x - drop.x, center.y - drop.y) < center.r + TIDE_PEARL_SIZE / 2) {
        drop.taken = true;
        game.runPearlTide++;
        game.stats.earned++;
        progress.pearls++;
        saveProgress();
        window.jellyCue?.play('pearl');
        spawnHealEffects(drop.x, drop.y, 1);
      }
    }
  }
}

// The star and pearl silhouettes are drawn at integer pixel sizes.
function makeSeaIcon(lines, colors) {
  const canvas = document.createElement('canvas');
  canvas.width = lines[0].length;
  canvas.height = lines.length;
  const ctx = canvas.getContext('2d');
  lines.forEach((line, y) => [...line].forEach((ch, x) => {
    if (colors[ch]) { ctx.fillStyle = colors[ch]; ctx.fillRect(x, y, 1, 1); }
  }));
  return canvas;
}
const starfishIcon = makeSeaIcon([
  '........yy.........',
  '.......ywwy........',
  '.......ywoy........',
  '......ywoooy.......',
  '......ywwooy.......',
  '.....ywoooooy......',
  '.yyyyyooooooyyyyyy.',
  'ywwwwooooooooowwwry',
  'yoooookooooookooory',
  '.yroookooooookoory.',
  '..yrroppooooppory..',
  '....yroookkoory....',
  '.....yoooooory.....',
  '.....yoooowory.....',
  '....yoooorooory....',
  '....yooorryoory....',
  '...ywoory.yroory...',
  '...yoory...yrory...',
  '...yry.......yry...',
  '....y.........y....'
], { y:'#fff291', w:'#fffada', o:'#ffad38', r:'#ff5e41', p:'#f44d79', k:'#380f33' });
const tidePearlIcon = makeSeaIcon([
  '....vvvvv....', '..vvmmmmwvv..', '.vmwwwwwppwv.', '.vwwwwwwwwwv.',
  'vmwwwppwwwwwv', 'vmwwppwwwwwbv', 'vmwwwwwwwwwbv', 'vbwwwwwwwwbbv',
  'vbbwwwwwwbbmv', '.vbbwwwbbmmv.', '.vmbbbbbmmwv.', '..vvmmmmwvv..', '....vvvvv....'
], {v:'#b4b8ff',w:'#fffef6',b:'#9efaff',p:'#ff90c4',m:'#ffd6fc'});
function drawTidePearl(ctx, p, age) {
  const t = (age - p.start) * 4.8 + p.x0 * 16;
  const x = Math.round(p.x), y = Math.round(p.y);
  const half = Math.floor(TIDE_PEARL_SIZE / 2);
  ctx.shadowColor = '#66e4ff';
  ctx.shadowBlur = 14 + 5 * Math.sin(t);
  ctx.drawImage(tidePearlIcon, x - half, y - half, TIDE_PEARL_SIZE, TIDE_PEARL_SIZE);
  ctx.shadowBlur = 0;
  for (let i = 0; i < 3; i++) {
    const angle = t * .36 + i * Math.PI * 2 / 3;
    const a = x + Math.round(Math.cos(angle) * (half + 5));
    const b = y + Math.round(Math.sin(angle) * (half + 5));
    const r = Math.round(4 + 3 * Math.sin(t * 1.8 + i * 2.1));
    ctx.fillStyle = i === 1 ? '#ffeb98' : '#a5faff';
    ctx.fillRect(a-r,b-1,r*2+1,3);
    ctx.fillRect(a-1,b-r-1,3,r*2+3);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(a-1,b-1,3,3);
  }
}
// 以事件时间为动画时钟。暂停时浪头和字符都留在原地。
function drawCurrentWaves(ctx, e, w, h) {
  const t = e.age, dir = e.dir;
  const center = jellyScreenCenter(params.jellyScale);
  const lanes = Math.max(3, Math.min(8, Math.round(h / 145)));
  const cell = w < 900 ? 10 : 12;
  const pitch = cell * 36;
  const fade = Math.min(1, .4 + t * 1.8, (SEA_EVENT_SECONDS - t) * 2);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = cell + 'px "Press Start 2P", monospace';
  for (let row = 0; row < lanes; row++) {
    const travel = t * (98 + row % 3 * 16) + row * 187;
    const y = h * (row + .5) / lanes + 13 * Math.sin(row * 2.1 + t * 1.5);
    for (let col = Math.floor(-travel/pitch); col * pitch + travel < w + 14*cell; col++) {
      const head = col * pitch + travel;
      const x = dir > 0 ? head : w - head;
      const phase = t * 2.7 + row * 1.8 + col * 2.3;
      const len = 8 + Math.abs(col * 5 + row) % 4;
      const near = Math.hypot(center.x - (x - dir * 5 * cell), center.y - y);
      const opacity = fade * Math.max(.13, Math.min(1, (near - center.r) / 90));
      // 从浪头向后排字。流向改变时保留字形，仅切换箭头和排列顺序。
      for (let i = 0; i < len; i++) {
        const px = Math.round(x - dir * i * cell);
        const py = Math.round(y + 14 * Math.cos(col * 4 - row) + .6 * cell * Math.sin(phase + i * .81));
        ctx.fillStyle = i < 2 ? '#87faff' : '#42dbfa';
        ctx.globalAlpha = opacity * (1 - i * .063);
        ctx.fillText(i < 2 ? (dir > 0 ? '>' : '<') : i > len - 3 ? '.' : '~', px, py);
        if (i >= 3 && i < len - 1) {
          ctx.globalAlpha = opacity * (.36 + .12 * Math.sin(phase + i));
          ctx.fillText(i === 4 ? '~' : i === 6 ? '+' : '.', px, py + cell);
        }
      }
    }
  }
  ctx.restore();
}

function drawSeaEvent() {
  const e = game.seaEvent;
  if (!e?.active) return;
  const ctx = asciiCtx, w = asciiCanvas.width, h = asciiCanvas.height;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (e.star) {
    const {x,y} = e.star;
    ctx.translate(Math.round(x), Math.round(y));
    ctx.shadowColor = '#ffbb35';
    ctx.shadowBlur = 7 + 3 * Math.cos(e.age * 5);
    ctx.drawImage(starfishIcon, -16, -17, 32, 34);
    ctx.shadowBlur = 0;
    for (let i = 0; i < 5; i++) {
      const angle = i * Math.PI * .4 + e.age * .8;
      const dx = Math.round(Math.cos(angle)*23), dy = Math.round(Math.sin(angle)*23);
      const r = 2 + Math.round(Math.sin(i + e.age*5));
      ctx.fillStyle = '#fff295';
      ctx.fillRect(dx-r,dy-1,r*2,2);
      ctx.fillRect(dx-1,dy-r,2,r*2);
    }
  } else if (e.key === 'tide') {
    for (const p of e.drops) {
      if (p.taken || p.x == null || e.age - p.start >= TIDE_LIFETIME) continue;
      drawTidePearl(ctx, p, e.age);
    }
  }
  ctx.restore();
}

function beginSpawnDelay() {
  resetMoveKeys();
  previousPull = 0;
  asciiCanvas.classList.toggle('mouse-aim', inputMode === 'mouse');
  game.timeLeft = params.gameDuration;
  game.previousBell = null;
  scheduleSeaEvent();
  game.fish.length = 0;
  game.healFlowers.length = 0;
  game.catSpawnPlan = [];        // 清空上一局的猫投放计划（换关时不能残留）
  game.catSpawnIndex = 0;
  game.bosses.length = 0;
  game.controllers.length = 0;
  game.spawnDelayLeft = params.spawnDelay;
  game.targetsSpawned = false;
  game.introStart = performance.now(); window.jellyCue?.start(params.introEnabled ? params.spawnDelay : 0);         // 开场动画计时锚点（与入场延迟同步开始）
  game.bossSpawned = 0;                        // 本局鲨鱼计数清零
  game.bossTimer = game.controlTimer = 0;
  // 开场收尾时水母回到中线左侧，清掉选卡时的旧坐标。窄屏和黄框关也留在泳区内。
  const bounds = jellyFullRange(params.jellyScale);
  targetFollowX = lastFollowX = Math.max(-2 * params.openingOffsetX / rangeScale(), bounds.capMinX / bounds.spanX + 0.02);
  targetFollowY = lastFollowY = 0;
  leftDetected = true;
  game.controlUntil = 0;
  game.ghostUntil = 0;
  game.diamondUntil = game.diamondReadyAt = 0;
  showRoundBanner();   // 每局开场弹 ROUND N 街机字幕（LV.1 也弹 ROUND 1）
}

// ===== 过场演出：ROUND 字幕 + 通关像素庆祝动画 =====
function showRoundBanner() {
  if (!params.roundBannerEnabled) return;
  const n = game.difficulty + 1;   // difficulty 0 → 第 1 局 → ROUND 1
  roundNumEl.textContent = String(n);
  roundBannerEl.style.setProperty('--round-ms', params.roundBannerMs + 'ms');
  roundBannerEl.classList.remove('show');
  void roundBannerEl.offsetWidth;  // 强制回流以重启动画
  roundBannerEl.classList.add('show');
  game.roundBannerUntil = performance.now() + params.roundBannerMs;
}
function hideRoundBanner() {
  if (!game.roundBannerUntil) return;
  game.roundBannerUntil = 0;
  roundBannerEl.classList.remove('show');
}
// 通关 LV.9：播放像素庆祝过场（潜水员戴夫式海底寻宝定格）
function playFinale() {
  // finaleEnabled 关闭时不播动画，但通关清零依然由 advanceAfterResult → fullClearAfterRun 兜底执行
  if (!params.finaleEnabled || game.finaleActive) return;
  hideRoundBanner();
  game.finaleActive = true;
  finConfirmEl.hidden = true;
  game.finaleStart = performance.now();
  finaleEl.classList.add('show');
  finMidEl.textContent = 'ALL CLEAR!';
  finTopEl.textContent = 'STAGE ' + params.difficultyMax + ' CLEARED!';
  finBottomEl.textContent = "深海女王诞生 · 相簿已集齐 20 / 20";
  const s = game.stats;
  const recap = [
    ['存活', survivalTime(s.seconds)], ['吃猫', s.cats + '（满血 ' + s.fullCats + '）'],
    ['举盾', s.blocks], ['闪避', s.dodges], ['赚取珍珠', s.earned]
  ];
  document.getElementById('fin-stats').replaceChildren(...recap.map(([title, value]) => {
    const item = shopNode('span', '', title);
    item.append(shopNode('b', '', String(value)));
    return item;
  }));
}
function endFinale() {
  if (!game.finaleActive || finConfirmEl.hidden) return;
  game.finaleActive = false;
  finaleEl.classList.remove('show');
  // 通关全部关卡：动画播完并点击确认后清零，回到最初开始界面，玩家点开始从头玩。
  // rationale：九局通关是一个完整轮回的终点，此时累计珍珠、全部卡牌与卡牌效果一并清零，
  // 下一轮从 0 开始 —— 保留跨轮积累会让通关失去「重开新篇」的分量。
  // 与 GAME OVER 的差别：失败按比例结转珍珠，保留已有继承卡并随机新增至多一张本轮付费解锁卡，通关则什么都不留。
  if (game.runComplete) fullClearAfterRun();
    window.jellyAlbum?.finale();
}
// ===== 通关后全清零（唯一入口） =====
// 触发条件：第九关通关、出现通关动画 —— 动画结束并确认后调用一次。
// 一次性标记保证只清一次；GAME OVER 路径永远不会走到这里。
function fullClearAfterRun() {
  if (game.runCleared) return;      // 已经清过就不再重复
  game.runCleared = true;
  startFreshRun();
}
// 全清零并回到开始页（通关动画结束后触发）
// 清零范围：累计珍珠、全部已解锁卡、全部卡牌效果、连胜、累计胜/局数 → 玩家从 0 开始玩全新的游戏
function startFreshRun() {
  if (params.progressEnabled) resetProgress(false);
  restoreRunParams();
  if (gui) gui.controllersRecursive().forEach((c) => c.updateDisplay());
  game.runComplete = false;
  game.runCleared = false;   // 新一轮开始，复位一次性标记（否则下次通关不会清零）
  game.difficulty = 0;
  resetRewardRun();
  game.bonusPoints = 0;
  game.carryDamage = 0;
  game.runPearlCat = 0;
  game.points = params.maxPoints;
  game.timeLeft = params.gameDuration;
  game.won = false;
  game.over = false;
  game.started = false;
  game.levelIntroOpen = false;
  levelIntroEl.classList.remove('show');
  game.runSummaryOpen = false;
  game.lastRunSummary = null;
  runSummaryEl.classList.remove('show');
  gameOverEl.classList.remove('show');
  gameStartEl.classList.remove('hidden');
  // 完整轮次结束后重新选择移动方式
  inputMode = null;
  mouseActive = false;
  mousePoint = null;
  asciiCanvas.classList.remove('mouse-aim');
  mouseDefenseArmed = true;
  resetMoveKeys();
  leftDetected = false;
  targetFollowX = targetFollowY = lastFollowX = lastFollowY = 0;
  modePromptEl.classList.remove('hidden');
  resetDefense();
  updateGameHud();
}
// 低分辨率像素画布 + 近邻放大，模拟 DAVE THE DIVER 的复古点阵海底
const finaleCtx = finaleCanvasEl.getContext('2d');
finaleCtx.imageSmoothingEnabled = false;
const FIN_W = finaleCanvasEl.width, FIN_H = finaleCanvasEl.height;
const finBubbles = Array.from({ length: 30 }, (_, i) => ({
  x: (i * 61) % FIN_W, y: (i * 43) % FIN_H, r: 1 + (i % 3), sp: 7 + (i % 5) * 3, ph: (i % 7)
}));
const finFish = Array.from({ length: 8 }, (_, i) => ({
  x: (i * 97) % FIN_W, y: 70 + (i * 53) % 150, sp: 22 + (i % 4) * 9, sz: 2 + (i % 3), dir: i % 2 ? 1 : -1
}));
// 结算画面同款「粉色跳舞水母」：抽取为通用函数，通关过场复用同一形象
function drawCuteJelly(ctx, cx, cy, cell, t) {
  const C = { edge:'#c94f87', fill:'#f6a8c6', light:'#ffd3e4', shine:'#fff4f9',
    eye:'#b02a5e', spark:'#ffffff', blush:'#f076a4', mouth:'#b02a5e', bubble:'rgba(244,118,164,0.7)' };
  const px = (n) => Math.round(n * cell);
  const block = (gx, gy, color, cw, ch) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(cx) + px(gx), Math.round(cy) + px(gy), px(cw || 1), px(ch || 1));
  };
  ctx.save();
  // 粉色泡泡：方块描边，绕转 + 上浮
  ctx.lineWidth = Math.max(2, cell * 0.5);
  ctx.strokeStyle = C.bubble;
  for (let b = 0; b < 6; b++) {
    const a = b / 6 * Math.PI * 2 + t * 0.35;
    const bx = Math.round(cx) + px(Math.cos(a) * 11);
    const by = Math.round(cy) + px(Math.sin(a) * 7) - ((t * 16 + b * 22) % 90);
    const s = px(1 + (b % 2));
    ctx.strokeRect(bx, by, s, s);
  }
  // 触须：胜利狂挥
  const roots = [-6, -3, 0, 3, 6];
  for (let i = 0; i < roots.length; i++) {
    for (let seg = 0; seg < 9; seg++) {
      const off = Math.round(Math.sin(t * 4.4 + i * 1.4 + seg * 0.55) * (0.5 + seg * 0.25));
      block(roots[i] + off, 1 + seg, seg % 3 === 0 ? C.light : C.fill, 2, 1);
    }
  }
  // 伞盖：像素半圆 + 描边 + 左上高光
  for (let gx = -9; gx <= 9; gx++) {
    for (let gy = -9; gy <= 0; gy++) {
      const nx = gx / 9.2, ny = gy / 8.6, d = nx * nx + ny * ny;
      if (d > 1) continue;
      let color = (gy === 0 || d > 0.76) ? C.edge : C.fill;
      if (gx >= -5 && gx <= -2 && gy >= -8 && gy <= -6) color = C.shine;
      else if (gx === -6 && gy >= -7 && gy <= -5) color = C.light;
      block(gx, gy, color, 1, 1);
    }
  }
  block(-7, -3, C.blush, 2, 1); block(6, -3, C.blush, 2, 1);  // 腮红
  const blink = (t % 3.6) > 3.42;
  for (const ex of [-4, 3]) {
    if (blink) block(ex - 1, -4, C.eye, 2, 1);
    else { block(ex - 1, -5, C.eye, 2, 2); block(ex - 1, -5, C.spark, 1, 1); }
  }
  block(-2, -2, C.mouth, 1, 1); block(2, -2, C.mouth, 1, 1); block(-1, -1, C.mouth, 3, 1); // 微笑
  for (let k = 0; k < 3; k++) {   // 星星闪光
    const a = t * 0.6 + k * 2.1, sx = Math.round(Math.cos(a) * 13), sy = Math.round(Math.sin(a) * 8);
    block(sx, sy, C.spark, 1, 1); block(sx - 1, sy, C.light, 1, 1);
    block(sx + 1, sy, C.light, 1, 1); block(sx, sy - 1, C.light, 1, 1); block(sx, sy + 1, C.light, 1, 1);
  }
  ctx.restore();
}

function drawFinale(nowMs) {
  if (!game.finaleActive) return;
  const t = Math.min(params.finaleMs, nowMs - game.finaleStart) / 1000;
  const ctx = finaleCtx;
  // 海底渐变（深蓝→青蓝），分 3 段硬边模拟像素色带
  ctx.fillStyle = '#06213f'; ctx.fillRect(0, 0, FIN_W, FIN_H);
  ctx.fillStyle = '#0a3660'; ctx.fillRect(0, 60, FIN_W, 110);
  ctx.fillStyle = '#0d4c73'; ctx.fillRect(0, 170, FIN_W, 100);
  // 水面光束
  ctx.fillStyle = 'rgba(120,220,255,0.10)';
  for (let i = 0; i < 4; i++) {
    const bx = 40 + i * 120 + Math.sin(t * 0.8 + i) * 12;
    ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx + 26, 0);
    ctx.lineTo(bx + 74, FIN_H); ctx.lineTo(bx + 20, FIN_H); ctx.fill();
  }
  // 海床与珊瑚
  ctx.fillStyle = '#123a5a'; ctx.fillRect(0, FIN_H - 34, FIN_W, 34);
  ctx.fillStyle = '#1d5a72';
  for (let x = 6; x < FIN_W; x += 26) ctx.fillRect(x, FIN_H - 34 - ((x * 7) % 16), 10, 16 + ((x * 7) % 16));
  // 上浮气泡
  ctx.fillStyle = 'rgba(190,240,255,0.75)';
  for (const b of finBubbles) {
    const by = ((b.y - t * b.sp * 6) % (FIN_H + 20) + FIN_H + 20) % (FIN_H + 20) - 10;
    ctx.fillRect(b.x, by, b.r * 2, b.r * 2);
  }
  // 游过的鱼群
  for (const f of finFish) {
    const fx = ((f.x + t * f.sp * f.dir) % (FIN_W + 40) + FIN_W + 40) % (FIN_W + 40) - 20;
    const fy = f.y + Math.sin(t * 2 + f.x) * 6;
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(fx, fy, f.sz * 4, f.sz * 2);
    ctx.fillRect(fx - f.dir * f.sz * 2, fy - f.sz, f.sz * 2, f.sz * 4); // 尾
    ctx.fillStyle = '#10253a'; ctx.fillRect(fx + (f.dir > 0 ? f.sz * 3 : 0), fy, f.sz, f.sz); // 眼
  }
  // 中央玩家水母：直接复用结算画面的粉色跳舞水母同款形象
  const cx = FIN_W / 2, cy = 112 + Math.sin(t * 1.8) * 6;
  drawCuteJelly(ctx, cx, cy, 3, t);
  // 皇冠（t>1.1 后降下），戴在水母伞盖顶上
  if (t > 1.1) {
    const crownY = cy - 27 + Math.min(0, (1.1 - t) * 40);
    ctx.fillStyle = '#ffd94a';
    ctx.fillRect(cx - 20, crownY + 7, 40, 10);
    ctx.fillRect(cx - 20, crownY, 7, 9);
    ctx.fillRect(cx - 6, crownY - 5, 12, 14);
    ctx.fillRect(cx + 13, crownY, 7, 9);
    ctx.fillStyle = '#ff5fa2'; ctx.fillRect(cx - 3, crownY + 10, 6, 5);
  }
  // 宝箱（t>1.8 打开，蹦出珍珠）
  if (t > 1.8) {
    const bx = cx - 26, by = FIN_H - 58;
    ctx.fillStyle = '#7a4a22'; ctx.fillRect(bx, by, 52, 30);
    ctx.fillStyle = '#a3692f'; ctx.fillRect(bx - 4, by - 12, 60, 14);       // 箱盖
    ctx.fillStyle = '#ffd94a'; ctx.fillRect(bx - 4, by + 2, 60, 4);
    ctx.fillRect(bx + 22, by + 8, 8, 12);
    const pop = (t - 1.8) * 42;
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 7; i++) {
      const px2 = bx + 6 + i * 7, py2 = by - ((pop + i * 9) % 68);
      ctx.fillRect(px2, py2, 5, 5);
      ctx.fillStyle = '#bfefff'; ctx.fillRect(px2 + 1, py2 + 1, 2, 2); ctx.fillStyle = '#ffffff';
    }
  }
  // 收尾彩带（t>2.6）
  if (t > 2.6) {
    const cols = ['#ff40a0', '#ffd94a', '#5b6ee1', '#9ff0ff', '#fff'];
    for (let i = 0; i < 40; i++) {
      const rx = (i * 53 + t * 30) % FIN_W;
      const ry = ((i * 29 + (t - 2.6) * 60) % (FIN_H + 20)) - 10;
      ctx.fillStyle = cols[i % cols.length];
      ctx.fillRect(rx, ry, 4, 6);
    }
  }
  // 文字阶段切换
  finTopEl.style.opacity = t < 0.9 ? '1' : '0.9';
  if (t > 2.3) { finMidEl.style.opacity = '1'; finBottomEl.style.opacity = '1'; }
  else { finMidEl.style.opacity = '0'; finBottomEl.style.opacity = '0'; }
}

// ===== 通关奖励：参数快照 / 道具与难度套用 / 局末卡牌商店 =====
function snapshotRunParams() {
  runParamSnapshot = {};
  for (const k of RUN_PARAM_KEYS) runParamSnapshot[k] = params[k];
  // 此刻 params 刚被 restoreRunParams 恢复成干净基线（尚未叠加道具/难度），
  // 捕获为难度基线。每局重新捕获，保证 GUI 改动也能被正确纳入。
  difficultyBaseline = {};
  for (const k of Object.keys(DIFFICULTY_BASE)) difficultyBaseline[k] = params[k];
}
function restoreRunParams() {
  if (!runParamSnapshot) return;
  for (const k of RUN_PARAM_KEYS) params[k] = runParamSnapshot[k];
  runParamSnapshot = null;
}
// 每局开局：恢复 GUI 基线 → 捕获难度基线 → 按通关数提高难度。
// 道具重放与难度累乘统一在 applyDifficulty 内完成（走 buildLevelBase），
// 与关卡说明面板同一套构造 → 说明 = 实际。
function prepareRun() {
  restoreRunParams();
  snapshotRunParams();
  game.difficulty = difficultyLevel();
  syncRoundHud();   // 开局立刻同步轮次显示，不等下一次 HUD 刷新
  applyDifficulty(game.difficulty);
  if (gui) gui.controllersRecursive().forEach((c) => c.updateDisplay());
}
// 结算页只接受当前按钮的确认，开场和商店使用各自的操作方式。
function updateGoAction(won) {
  goHintEl.textContent = game.runComplete ? '点击下方按钮回到开始页'
    : game.rewardPending ? '点击下方按钮选购卡牌'
    : won ? '点击下方按钮查看下关说明' : '';
  goAgainEl.textContent = game.runComplete ? 'NEW RUN' : game.rewardPending ? 'CARD SHOP' : 'NEXT ROUND';
}
function resetRewardRun() {
  game.rewardPending = false;
  game.rewardOpen = false;
  game.rewardCards = [];
  game.rewardPick = 0;
  game.rewardPickSince = 0;
  game.rewardJustUnlockedId = null;
  game.rewardTakingId = null;
  game.rewardSold.clear();
  game.paidRefreshes = 0;
  game.freeRefreshUsed = false;
  game.rewardIdleSince = 0;
  game.quitPromptOpen = false;
  game.runSummaryOpen = false;
  showCombos(false);
  rewardOverlayEl.classList.remove('show');
  quitPromptEl.classList.remove('show');
  runSummaryEl.classList.remove('show');
  if (goAgainEl) goAgainEl.textContent = 'PLAY AGAIN?';
}
const rewardArtCache = new Map();
function rewardArtUrl(c, level) {
  return 'assets/cards/' + c.art + '/' + level + '.webp' + (c.id === 'time' ? '?v=hp90' : c.id === 'boba' ? '?v=boba30' : c.id === 'heal' ? '?v=heal1' : '');
}
function preloadRewardArt(c, level) {
  const url = rewardArtUrl(c, level);
  let image = rewardArtCache.get(url);
  if (!image) {
    image = new Image();
    image.decoding = 'async';
    image.src = url;
    image.decode?.().catch(() => {});
    rewardArtCache.set(url, image);
  }
  return image;
}
function rewardArt(c, level) {
  const image = preloadRewardArt(c, level).cloneNode(false);
  image.decoding = 'async';
  image.alt = c.name + ' ' + c.en + ' · 当前 ' + level + '/' + c.max + ' 层 · ' + c.desc;
  return cardFace(image, c.id, level);
}
function ensureRewardNextArt(c, card) {
  if (!card || card.querySelector('.uc-next-art')) return;
  const nextLevel = relicLevel(c) + 1;
  if (nextLevel > c.max) return;
  const next = rewardArt(c, nextLevel);
  next.hidden = true;
  next.className = 'uc-next-art';
  card.appendChild(next);
}
function selectRewardCard(i) {
  if (!game.rewardCards[i] || !availableInShop(game.rewardCards[i])) return;
  if (rewardOverlayEl.contains(document.activeElement)) document.activeElement.blur();
  game.rewardPick = i;
  game.rewardPickSince = performance.now();
  game.rewardIdleSince = game.rewardPickSince;
  [...upCardsEl.children].forEach((slot, index) => {
    slot.querySelector('.up-card')?.classList.toggle('selected', index === i);
  });
  const card = upCardsEl.children[i]?.querySelector('.up-card');
  ensureRewardNextArt(game.rewardCards[i], card);
}
// 锁定保留商品本身，不授予层数，也不预扣费用。每轮同时保留一张。
function pinCard(c) {
  if (!game.rewardOpen || game.quitPromptOpen || shopBusy() || !availableInShop(c)) return;
  game.pinnedId = game.pinnedId === c.id ? null : c.id;
  game.rewardIdleSince = performance.now();
  syncPins();
  updateShopControls();
  upNoticeEl.textContent = !game.pinnedId ? '已取消锁定' : '已锁定「' + c.name + '」 · '
    + (game.difficulty >= params.difficultyMax - 2 ? '最后一次进店，仅刷新时保留' : '刷新与下关进店时保留');
}
function syncPins() {
  [...upCardsEl.children].forEach((col, i) => {
    const c = game.rewardCards[i];
    const button = col.querySelector('.uc-pin');
    if (!button) return;
    const pinned = c.id === game.pinnedId;
    col.classList.toggle('reserved', pinned);
    button.setAttribute('aria-pressed', String(pinned));
    button.textContent = pinned ? '已锁定' : '锁定';
    button.title = pinned ? '取消锁定' : '锁定「' + c.name + '」，同时只能锁定一张';
    button.setAttribute('aria-label', (pinned ? '取消锁定' : '锁定') + c.name);
    button.disabled = shopBusy();
  });
}
const shopStatsEl = document.getElementById('shop-stats');
const activeCombosEl = document.getElementById('active-combos');
const cardById = id => RELIC_POOL.find(card => card.id === id);
const cardCombos = id => comboKeys.filter(k => COMBOS[k].pair.includes(id));

function shopNode(tag, cls, label) {
  const el = document.createElement(tag);
  el.className = cls;
  if (label !== undefined) el.textContent = label;
  return el;
}

// Use exactly the same progression and relic calculations as the upcoming level.
function drawShopStats() {
  const lv = difficultyLevel();
  const stats = simulateDifficulty(buildLevelBase(lv), lv);
  const hp = levelHealth(stats.maxPoints, lv);
  const size = stats.jellyScale / (difficultyBaseline || DIFFICULTY_BASE).jellyScale;
  const diamond = diamondDuration();
  const rows = [
    ['开局血量', hp.start + '/' + hp.base, hp.bonus ? ' +' + hp.bonus : ''],
    ['举盾减伤', Math.round(stats.defenseReduction * 100) + '%'],
    ['碰撞闪避', dodgePercent() + '%'],
    ['水母体型', Math.round(size * 100) + '%'],
    ['小鱼伤害', stats.hitPenalty + ' AP'],
    ['鲨鱼伤害', stats.bossPenalty + ' AP'],
    ['每猫回血', '+' + stats.flowerBonus + ' AP'],
    ['回血猫', stats.flowerCount + ' 只'],
    ['章鱼定身', stats.controlSeconds + ' 秒'],
    ['金刚免伤', diamond ? diamond + ' 秒' : '未获得']
  ];
  document.getElementById('shop-level').textContent = '开局预览 · ' + difficultyTitle(lv);
  shopStatsEl.replaceChildren();
  for (const [label, value, extra] of rows) {
    const row = shopNode('div', 'stat-item');
    const dd = shopNode('dd', '', value);
    if (extra) {
      const bonus = shopNode('span', 'stat-egg', extra);
      bonus.title = '生命彩蛋额外血量';
      dd.append(bonus);
    }
    row.append(shopNode('dt', '', label), dd);
    shopStatsEl.append(row);
  }
}

function linkInfo(c, key) {
  const {pair, name, text} = COMBOS[key];
  const partner = cardById(pair.find(id => id !== c.id));
  const active = hasCombo(key);
  const ready = !active && relicLevel(partner) > 0;
  const state = active ? '已激活' : ready ? '购买即激活' : '需搭配';
  const block = shopNode('div', 'card-link' + (active ? ' active' : ready ? ' ready' : ''));
  const caption = shopNode('div', 'link-pair');
  caption.append(shopNode('b', '', name), shopNode('span', '', state));
  block.append(caption, shopNode('div', 'link-effect', '＋' + partner.name + ' · ' + text));
  return block;
}

// Keep the card-specific numbers legible outside the small print in the artwork.
function cardDetails(c) {
  const details = shopNode('div', 'card-details');
  const keys = cardCombos(c.id);
  for (const key of keys) details.append(linkInfo(c, key));
  if (!keys.length) {
    const block = shopNode('div', 'card-link independent');
    block.append(shopNode('b', '', '独立效果'), shopNode('div', 'link-effect', c.desc));
    details.append(block);
  }
  return details;
}

function showOwnedCard(c, chip) {
  if (!game.rewardOpen || shopBusy() || game.quitPromptOpen) return;
  game.rewardIdleSince = performance.now();
  const close = chip.getAttribute('aria-expanded') === 'true';
  if (close) { showCombos(false); return; }
  const lv = relicLevel(c);
  const detail = shopNode('div', 'owned-view');
  const info = shopNode('div', 'owned-info');
  const art = rewardArt(c, lv);
  info.append(shopNode('h4', '', c.name), shopNode('b', '', '已持有 ' + lv + ' / ' + c.max + ' 层'),
    shopNode('p', '', c.desc));
  if (progress.inherited[c.id]) info.append(shopNode('p', 'owned-inherited', '已继承 · 失败后按最新层数保留'));
  if (c.id === 'boba') info.append(shopNode('p', '', '奶茶加成剩余 ' + progress.bobaRoundsLeft + ' 关'));
  if (c.id === 'rebound') {
    const base = computeLevelStats(difficultyLevel()).hp.base;
    const restored = reboundHealth(base, lv);
    info.append(shopNode('p', '', progress.reboundUsed ? '本轮免死已用完'
      : '本轮可免死 1 次 · 下关恢复 ' + restored + ' / ' + base + ' AP' + (hasCombo('revive') ? '，另加 5 点彩蛋血量' : '')));
  }
  if (cardCombos(c.id).length) info.append(cardDetails(c));
  detail.append(art, info);
  comboListEl.replaceChildren(detail);
  setShopView(true, '持有卡牌详情');
  chip.setAttribute('aria-expanded', 'true');
}

function drawCollection() {
  const owned = RELIC_POOL.filter(c => relicLevel(c) > 0);
  const active = comboKeys.filter(hasCombo);
  drawShopStats();
  ownedCountEl.textContent = (owned.length ? '点击查看详情 · ' : '') + owned.length + ' / ' + RELIC_POOL.length;
  ownedCardsEl.replaceChildren();
  if (!owned.length) ownedCardsEl.append(shopNode('p', 'build-empty', '购买卡牌后，这里会显示牌面和层数。'));
  for (const c of owned) {
    const lv = relicLevel(c);
    const linked = cardCombos(c.id).some(hasCombo);
    const chip = shopNode('button', 'owned-card' + (lv === c.max ? ' maxed' : '') + (linked ? ' linked' : ''));
    chip.type = 'button';
    const label = c.name + ' · ' + lv + '/' + c.max + ' 层' + (linked ? ' · 已联动' : '')
      + (progress.inherited[c.id] ? ' · 已继承' : '') + ' · ' + c.desc;
    chip.title = label;
    chip.setAttribute('aria-label', label);
    chip.setAttribute('aria-expanded', 'false');
    chip.setAttribute('aria-controls', 'combo-list');
    const art = rewardArt(c, lv);
    art.alt = '';
    chip.append(art, shopNode('b', '', lv));
    chip.addEventListener('click', () => showOwnedCard(c, chip));
    ownedCardsEl.appendChild(chip);
  }
  document.getElementById('active-count').textContent = active.length + ' / ' + comboKeys.length;
  activeCombosEl.replaceChildren();
  for (const key of active) {
    const {name, text, pair} = COMBOS[key];
    const row = shopNode('div', 'active-link');
    row.title = pair.map(id => cardById(id).name).join(' ＋ ');
    row.append(shopNode('b', '', name), shopNode('span', '', text));
    activeCombosEl.append(row);
  }
  if (!active.length) {
    const partial = comboKeys.find(k => COMBOS[k].pair.some(id => progress.relics[id]));
    const message = partial ? '再获得「' + cardById(COMBOS[partial].pair.find(id => !progress.relics[id])).name
      + '」即可激活「' + COMBOS[partial].name + '」' : '搭配两张指定卡牌，各持有一层即可激活。';
    activeCombosEl.append(shopNode('p','build-empty',message));
  }
  drawComboGuide();
}
function drawComboGuide() {
  comboListEl.replaceChildren();
  for (const key of comboKeys) {
    const {name, pair, text} = COMBOS[key];
    const cards = pair.map(cardById);
    const unlocked = hasCombo(key);
    const row = shopNode('div', 'combo-row' + (unlocked ? ' active' : ''));
    for (const c of cards) {
      const art = rewardArt(c, relicLevel(c));
      art.className = relicLevel(c) ? 'collected' : 'missing';
      art.title = c.name;
      row.append(art);
    }
    const info = shopNode('div', 'combo-content');
    info.append(shopNode('b', '', name), shopNode('span', '', cards.map(c => c.name).join(' ＋ ')),
      shopNode('small', '', text));
    row.append(info, shopNode('strong', '', unlocked ? '已激活' : cards.filter(c => relicLevel(c)).length + ' / 2'));
    comboListEl.append(row);
  }
}
function setShopView(open, title) {
  comboListEl.hidden = !open;
  rewardOverlayEl.classList.toggle('show-combos', open);
  comboToggleEl.setAttribute('aria-expanded', String(open));
  comboToggleEl.textContent = open ? '返回商店' : '组合图鉴';
  document.getElementById('market-title').textContent = title;
  if (!game.rewardOpen) return;
  if (open) rewardOverlayEl.scrollTop = 0;
  game.rewardIdleSince = performance.now();
  ownedCardsEl.querySelectorAll('[aria-expanded="true"]').forEach(chip => chip.setAttribute('aria-expanded','false'));
  upNoticeEl.textContent = open ? '按 Esc 或点击「返回商店」继续选购' : '';
}
function showCombos(open) {
  if (game.rewardOpen && comboListEl.querySelector('.owned-view')) drawComboGuide();
  setShopView(open, open ? '组合图鉴' : '可选卡牌');
}
comboToggleEl.addEventListener('click', () => {
  if (!shopBusy() && !game.quitPromptOpen) showCombos(comboListEl.hidden);
});
function drawRewardCards() {
  syncPearlBalance();
  upCardsEl.innerHTML = '';
  if (upNoticeEl) upNoticeEl.textContent = '';
  game.rewardCards.forEach((c, i) => {
    const lv = relicLevel(c);
    // 动画播完移走商品，保留原槽位，避免数字键和锁定位置跳动。
    if (!availableInShop(c)) {
      const full = lv >= c.max;
      const slot = shopNode('div', 'up-col purchased' + (full ? ' maxed' : ''));
      const receipt = shopNode('div', 'sale-receipt');
      receipt.append(shopNode('strong', '', full ? '已满层 · 已下架' : '本店已购'),
        shopNode('span', '', c.name + ' · ' + lv + '/' + c.max + ' 层'));
      slot.append(receipt);
      upCardsEl.append(slot);
      return;
    }
    const locked = !isCardUnlocked(c);
    const artLevel = Math.max(0, Math.min(c.max, lv));
    const col = document.createElement('div');
    col.className = 'up-col';
    if (isLuckyShop()) col.addEventListener('pointerenter', () => {
      if (!shopBusy() && i !== game.rewardPick) selectRewardCard(i);
    });
    const card = document.createElement('div');
    const justUnlocked = game.rewardJustUnlockedId === c.id;
    card.addEventListener("pointerenter", () => {
      window.jellyCue?.hover();
      ensureRewardNextArt(c, card);
    });
    card.className = 'up-card' + (justUnlocked ? ' just-unlocked' : '') + (i === game.rewardPick ? ' selected' : '');
    const art = rewardArt(c, artLevel);
    art.className = 'uc-card-art';
    card.appendChild(art);
    card.title = c.name + ' · ' + c.desc;
    card.addEventListener('click', (e) => {
      e.stopPropagation();
      if (shopBusy() || game.quitPromptOpen) return;
      if (isLuckyShop()) { payAndTakeCard(c, i); return; }
      window.jellyCue?.play("select");
      selectRewardCard(i);
      upNoticeEl.textContent = cost > progress.pearls ? '珍珠不足，还差 ' + (cost - progress.pearls) + ' 颗' : '已选中「' + c.name + '」 · 点击价格或按回车购买';
    });
    const line = shopNode('div', 'offer-name');
    const tier = lv ? lv + ' → ' + (lv + 1) + ' 层' : '共 ' + c.max + ' 层';
    line.append(shopNode('kbd', '', i + 1), shopNode('b', '', c.name), shopNode('span', '', tier));
    const frame = shopNode('div', 'offer-art');
    frame.append(card);
    if (isLuckyShop()) col.append(frame);
    else col.append(line, frame, cardDetails(c));
    // 只预载当前选中卡牌的下一层；其余卡牌在悬停或选中时再加载。
    if (i === game.rewardPick) ensureRewardNextArt(c, card);
    // 卡牌下方的珍珠价格框：点击 = 支付对应珍珠 → 卡牌效果立即生效。
    const cost = nextPickCost(c);
    const priceBtn = document.createElement('button');
    priceBtn.type = 'button';
    priceBtn.className = 'uc-price';
    if (justUnlocked) {
      priceBtn.disabled = true;
      priceBtn.textContent = '解锁成功';
    } else if (cost === null) {
      priceBtn.disabled = true;
      priceBtn.textContent = '已叠满 / MAXED';
    } else if (cost === 0) {
      priceBtn.innerHTML = isLuckyShop()
        ? '<kbd>' + (i + 1) + '</kbd>领取' + (lv ? '第 ' + (lv + 1) + ' 层' : '卡牌')
        : '<i class="px-pearl"></i>免费领取';
      if (isLuckyShop()) priceBtn.setAttribute('aria-label', '免费领取' + c.name + '第' + (lv + 1) + '层');
    } else if (progress.pearls >= cost) {
      priceBtn.innerHTML = '<i class="px-pearl"></i>' + cost + ' · ' + (locked ? '解锁' : lv ? '叠层' : '购买');
    } else {
      priceBtn.disabled = true;
      priceBtn.innerHTML = '<i class="px-pearl"></i>' + cost + ' · 差 ' + (cost - progress.pearls) + ' 颗';
    }
    priceBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (priceBtn.isConnected) payAndTakeCard(c, i);
    });
    const actions = shopNode('div', 'offer-actions');
    actions.appendChild(priceBtn);
    col.appendChild(actions);
    if (!isLuckyShop()) {
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'uc-pin';
      pin.addEventListener('click', () => pinCard(c));
      actions.appendChild(pin);
    }
    upCardsEl.appendChild(col);
  });
  syncPins();
  if (!isLuckyShop()) drawCollection();
  updateShopControls();
}

function shopBusy() {
  return !!(game.rewardJustUnlockedId || game.rewardTakingId);
}

// 只从本店未买、未满层的牌中刷新。没有新牌时，不扣珍珠或赠送次数。
function refreshQuote() {
  // 赠送的机会不影响付费价格，即使是在本次进店中途凑齐的联动。
  const gifted = !game.freeRefreshUsed && hasCombo('fortune');
  const price = params.rewardRerollCost + game.paidRefreshes * params.rewardRerollStep;
  const cost = gifted ? 0 : price;
  const nextCost = gifted ? price : price + params.rewardRerollStep;
  const pool = RELIC_POOL.filter(c => availableInShop(c) && c.id !== game.pinnedId);
  const slots = params.rewardChoiceCount - (game.pinnedId ? 1 : 0);
  const fresh = pool.filter(c => !game.rewardCards.includes(c));
  const reason = !fresh.length ? '没有其他卡牌可换' :
    cost > progress.pearls ? '刷新还差 ' + (cost - progress.pearls) + ' 颗珍珠' : '';
  return { cost, nextCost, gifted, pool, fresh, slots, reason };
}

function updateShopControls() {
  const {cost, nextCost, reason} = refreshQuote();
  const busy = shopBusy();
  boughtEl.textContent = isLuckyShop() ? '免费任选一张 · 下关生效' : '本次已购 ' + game.rewardSold.size + ' 张';
  rrLabelEl.textContent = cost === 0 ? '免费刷新  [R]' : '刷新 · ' + cost + ' 珍珠  [R]';
  rrBtnEl.disabled = isLuckyShop() || busy || !!reason;
  skBtnEl.disabled = busy;
  rrSubEl.textContent = reason || (cost === 0 ? '赠送一次' : '限锁一张')
    + ' · 下次刷新 ' + nextCost + ' 颗';
  rrSubEl.classList.toggle('short', !!reason);
  if (busy) upCardsEl.querySelectorAll('.uc-price, .uc-pin').forEach(btn => { btn.disabled = true; });
  comboToggleEl.disabled = busy;
}

function rerollReward() {
  if (isLuckyShop() || !game.rewardOpen || game.quitPromptOpen || shopBusy()) return;
  const {cost, nextCost, gifted, pool, fresh, slots, reason} = refreshQuote();
  if (reason) { upNoticeEl.textContent = reason; return; }
  const next = rollRewardCards(fresh, game.rewardMode === 'runStart', cost, slots);
  if (!next.length) return;
  if (next.length < slots) {
    const others = pool.filter(c => !next.includes(c));
    next.push(...rollRewardCards(others, false, cost, slots - next.length));
  }
  includePinned(next);
  rrBtnEl.blur();
  progress.pearls -= cost;
  if (gifted) game.freeRefreshUsed = true;
  else game.paidRefreshes++;
  game.rewardCards = next;
  game.rewardPick = 0;
  game.rewardIdleSince = performance.now();
  saveProgress();
  drawRewardCards();
  upNoticeEl.textContent = gifted ? '已使用赠送刷新 · 下次刷新 ' + nextCost + ' 颗珍珠'
    : '第 ' + game.paidRefreshes + ' 次付费刷新 · 本次花费 ' + cost + ' 颗珍珠';
}

// 付款后锁定操作，直到解锁和叠层动画结束。
function animateRewardTake(c) {
  game.rewardTakingId = c.id;
  updateShopControls();
  const nextLevel = relicLevel(c) + 1;
  const cardEl = upCardsEl.children[game.rewardPick]?.querySelector('.up-card');
  if (cardEl) {
    const column = cardEl.closest('.up-col');
    // 放大到 1.42 倍时，卡面上缘会向上延伸 21%，小窗口也要完整露出珍珠。
    const peakY = Math.max(-24, 8 + cardEl.offsetHeight * 0.21 - cardEl.getBoundingClientRect().top);
    cardEl.style.setProperty('--take-y', peakY + 'px');
    upCardsEl.querySelector('.up-card.selected')?.classList.remove('selected');
    cardEl.classList.remove('just-unlocked');
    cardEl.classList.add('selected', 'taking');
    column.classList.add('taking-col');
    const price = column.querySelector('.uc-price');
    price.disabled = true;
    price.textContent = '第 ' + nextLevel + ' / ' + c.max + ' 层';
    const next = cardEl.querySelector('.uc-next-art');
    const nextImage = next?.querySelector('img') || next;
    // 卡图左上角珍珠的横向比例固定；以原始 360px 设计坐标换算百分比。
    cardEl.style.setProperty('--pearl-x', ((32 + 31 * (nextLevel - 1)) / 360 * 100) + '%');
    setTimeout(() => {
      if (!game.rewardOpen || game.rewardTakingId !== c.id || !cardEl.isConnected) return;
      cardEl.classList.add('pearl-lit');
      const reveal = () => {
        if (!nextImage?.naturalWidth || !cardEl.isConnected || game.rewardTakingId !== c.id) return;
        cardEl.querySelector('.uc-card-art').replaceWith(next);
        next.className = 'uc-card-art';
        next.hidden = false;
        cardEl.classList.add('art-updated');
      };
      if (nextImage?.complete) reveal();
      else nextImage?.addEventListener('load', reveal, { once: true });
    }, 560);
  }
  if (upNoticeEl) upNoticeEl.textContent = (isLuckyShop() ? '✓ 已领取「' : '✓ 已使用「') + c.name + '」· 第 ' + nextLevel + ' 层 · 下关生效';
  setTimeout(() => {
    if (!game.rewardOpen || game.rewardTakingId !== c.id) return;
    game.rewardTakingId = null;
    applyRewardCard(c);
  }, 2150);
}
// 价格框 / 键盘确认的统一入口。
function payAndTakeCard(c, i) {
  if (!game.rewardOpen || game.quitPromptOpen || shopBusy() || !c || game.rewardCards[i] !== c || !availableInShop(c)) return;
  const cost = nextPickCost(c);
  if (cost === null || cost > progress.pearls) {
    upNoticeEl.textContent = cost === null ? '已叠满' : '珍珠不足，还差 ' + (cost - progress.pearls) + ' 颗';
    return;
  }
  const locked = !isCardUnlocked(c);
  window.jellyCue?.play(locked ? 'unlock' : relicLevel(c) > 0 ? 'stack' : 'select');
  selectRewardCard(i);
  if (isLuckyShop()) { animateRewardTake(c); return; }
  if (game.pinnedId === c.id) game.pinnedId = null;
  progress.pearls -= cost;
  progress.used[c.id] = true;
  if (locked) {
    progress.unlocked[c.id] = true;
    if (cost > 0) progress.paidThisRun[c.id] = true;
    game.rewardJustUnlockedId = c.id;
  }
  saveProgress();
  syncPearlBalance();
  if (!locked) { animateRewardTake(c); return; }
  drawRewardCards();
  upNoticeEl.textContent = '✓ 已解锁「' + c.name + '」';
  setTimeout(() => {
    if (!game.rewardOpen || game.rewardJustUnlockedId !== c.id) return;
    game.rewardJustUnlockedId = null;
    animateRewardTake(c);
  }, 950);
}

function applyRewardCard(card) {
  if (isLuckyShop()) { queueLuckyCard(card); return; }
  const oldCombos = comboKeys.filter(hasCombo);
  progress.relics[card.id] = relicLevel(card) + 1;
  if (card.id === 'boba') progress.bobaRoundsLeft = params.bobaBonusRounds;
  saveProgress();
  game.rewardSold.add(card.id);
  game.rewardIdleSince = performance.now();
  game.rewardPick = game.rewardCards.findIndex(c => availableInShop(c) && nextPickCost(c) <= progress.pearls);
  drawRewardCards();
  upNoticeEl.textContent = '✓ ' + card.name + ' · 第 ' + relicLevel(card) + ' 层 · 下关生效';
  const gained = comboKeys.filter(k => hasCombo(k) && !oldCombos.includes(k));
  if (gained.length) {
    upNoticeEl.textContent = '★ 激活 ' + gained.map(k => COMBOS[k].name + ' · ' + COMBOS[k].text).join(' / ');
    comboToggleEl.animate([{background:'#ff40a0',color:'#fff'}, {background:'#143533',color:'#92f5ea'}], {duration:1200});
  }
  spawnRewardEffect(card, performance.now());
  updateGameHud();
}

// 刷新时按扣除刷新费之后的余额判断可购买性。
function includePinned(cards) {
  const pinned = RELIC_POOL.find(c => c.id === game.pinnedId && availableInShop(c));
  if (!pinned) { game.pinnedId = null; return; }
  const index = Math.max(0, game.rewardCards.indexOf(pinned));
  cards.splice(index, 0, pinned);
}
function rollRewardCards(pool, isRunStart, rerollCost = 0, slots = params.rewardChoiceCount) {
  const n = Math.min(slots, pool.length);
  if (!n) return [];
  // 先洗牌，再根据前期关卡的可负担性调整。
  const shuffled = pool.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  let cards = shuffled.slice(0, n);
  const budget = progress.pearls - rerollCost;
  const usable = c => {
    const cost = nextPickCost(c);
    return cost !== null && cost <= budget;
  };
  if (!isRunStart && game.difficulty < 3) {
    // 每轮前三关优先保留未满层的免费防御卡。其余优先给买得起的特殊卡，同档先选上次没出现的。
    const recent = c => game.lastEarlyOffers.includes(c.id);
    const rotate = list => list.sort((a, b) => Number(recent(a)) - Number(recent(b)));
    const free = rotate(shuffled.filter(c => c.need === 0));
    const special = shuffled.filter(c => c.need > 0);
    const affordable = rotate(special.filter(usable));
    const locked = special.filter(c => !usable(c)).sort((a, b) =>
      nextPickCost(a) - nextPickCost(b) || Number(recent(a)) - Number(recent(b)));
    cards = [...free.slice(0, 1), ...affordable, ...free.slice(1), ...locked].slice(0, n);
    if (!rerollCost) game.lastEarlyOffers = cards.map(c => c.id);
  }
  // 有可用卡时，确保至少能选一张。
  if (!cards.some(usable)) {
    const fallback = shuffled.find(usable);
    if (fallback) cards[n - 1] = fallback;
  }
  return cards;
}
// 打开卡牌商店面板。
// mode='roundEnd'：局末常规卡牌商店（前三关轮换可负担的特殊卡）。
// mode='runStart'：新一轮开局前的抽卡 —— 此时卡牌效果已清零、珍珠带结转余额进来，
//   目的是让玩家用结转到的珍珠先解锁/拿一张卡，作为新一轮的第一张牌。
function isLuckyShop() {
  return game.rewardOpen && game.rewardMode === 'lucky';
}
function openLuckyShop(nowMs) {
  if (game.over || game.paused || game.rewardOpen || !luckyShopAvailable()) return;
  openPause(nowMs);
  if (!game.paused) return;
  pauseModalEl.classList.remove('show');
  window.jellyCue?.play('pearl');
  updateGameHud();
  openReward('lucky');
  if (!isLuckyShop()) closePause(nowMs);
}
// Activate the gift after this level's payouts, before drawing the next shop.
function queueLuckyCard(card) {
  game.pendingLuckyId = card.id;
  finishShopping(performance.now());
  const center = jellyScreenCenter(params.jellyScale);
  game.healEffects.push({ kind:'text', x:center.x, y:center.y - 40, vy:-.035,
    born:performance.now(), life:1450, label:card.name + ' · 下关生效' });
}
function grantLuckyCard() {
  const c = cardById(game.pendingLuckyId);
  game.pendingLuckyId = null;
  if (!c || !canOfferRelic(c)) return;
  progress.used[c.id] = true;
  progress.unlocked[c.id] = true;
  progress.relics[c.id] = relicLevel(c) + 1;
  if (c.id === 'boba') progress.bobaRoundsLeft = params.bobaBonusRounds;
  if (game.pinnedId === c.id) game.pinnedId = null;
}
function setShopBrand(lucky) {
  rewardOverlayEl.classList.toggle('lucky-shop', lucky);
  if (lucky) {
    starfishIcon.setAttribute('aria-hidden', 'true');
    rewardOverlayEl.querySelector('.shop-brand').prepend(starfishIcon);
  } else starfishIcon.remove();
  document.getElementById('up-title').textContent = lucky ? 'LUCKY SHOP' : 'CARD SHOP';
  document.querySelector('.shop-brand > span').textContent = lucky ? '幸运商店' : '卡牌商店';
}
function openReward(mode) {
  const lucky = mode === 'lucky';
  const isRunStart = mode === 'runStart';
  if (!params.rewardEnabled || game.rewardOpen) return;
  if (!isRunStart && !lucky && (!game.over || !game.won)) return;   // 常规局末卡牌商店只在胜利结算后
  game.rewardSold.clear();
  const pool = RELIC_POOL.filter(canOfferRelic);
  if (game.pinnedId && !pool.some(c => c.id === game.pinnedId)) game.pinnedId = null;
  if (!pool.length) return;
  game.rewardMode = lucky ? 'lucky' : isRunStart ? 'runStart' : 'roundEnd';
  game.rewardOpen = true;
  if (lucky) {
    game.rewardCards = rollRewardCards(pool, true, 0, 3);
  } else {
    const offers = pool.filter(c => c.id !== game.pinnedId);
    game.rewardCards = rollRewardCards(offers, isRunStart, 0, params.rewardChoiceCount - (game.pinnedId ? 1 : 0));
    includePinned(game.rewardCards);
  }
  setShopBrand(lucky);
  game.paidRefreshes = 0;
  game.freeRefreshUsed = false;
  game.rewardPick = 0;
  game.rewardTakingId = null;
  game.rewardPickSince = 0;
  game.rewardIdleSince = performance.now();   // 挂机计时起点：只选卡不算完成
  game.quitPromptOpen = false;
  const lv = difficultyLevel();
  if (isRunStart) {
    upNextEl.textContent = '新一轮 · ' + difficultyTitle(lv) + ' · 已保留的卡牌开局生效';
  } else {
    upNextEl.textContent = '下一关 ' + difficultyTitle(lv) + ' · ' + computeLevelStats(lv).duration + ' 秒 · ' + LEVEL_BRIEF_TITLES[lv];
  }
  upHintEl.textContent = '点击价格或按 1 / 2 / 3 购买 · 每次进店同名卡限购一次';
  if (game.difficulty >= params.difficultyMax - 2) upHintEl.textContent = '最后一次进店 · 锁定仅在刷新时保留';
  skBtnEl.textContent = (isRunStart ? '开始新一轮' : '进入下一关') + '  [S]';
  if (lucky) {
    upNextEl.textContent = difficultyTitle(game.difficulty) + ' · 已暂停 · 剩余 ' + Math.ceil(game.timeLeft) + ' 秒';
    upHintEl.textContent = '';
    skBtnEl.textContent = '跳过并继续  [S]';
  }
  resetDefense();
  drawRewardCards();
  rewardOverlayEl.classList.add('show');
  rewardOverlayEl.scrollTop = 0;
}
// 键盘确认：与点击价格框走同一条付费路径。
function finishShopping(nowMs) {
  if (!game.rewardOpen || game.quitPromptOpen || shopBusy()) return;
  const lucky = isLuckyShop();
  const isRunStart = game.rewardMode === 'runStart';
  game.rewardOpen = game.rewardPending = false;
  showCombos(false);
  game.rewardMode = 'roundEnd';
  game.rewardCards = [];
  game.rewardSold.clear();
  rewardOverlayEl.classList.remove('show');
  if (lucky) {
    setShopBrand(false);
    resetMoveKeys();
    closePause(nowMs);
    updateGameHud();
    return;
  }
  if (isRunStart) finishRunStartDraw();
  else openLevelIntro(nowMs);
}

function spawnRewardEffect(card, nowMs) {
  const sc = jellyScreenCenter(params.jellyScale);
  game.healEffects.push({
    kind: 'text', x: sc.x, y: sc.y - 46, vy: -0.045,
    born: nowMs, life: 1250, label: card.icon + ' ' + card.name + ' 已获得!'
  });
  for (let i = 0; i < 10; i++) {
    const a = Math.random() * Math.PI * 2;
    game.healEffects.push({
      kind: 'heart', x: sc.x, y: sc.y, vx: Math.cos(a) * 0.14, vy: Math.sin(a) * 0.14 - 0.03,
      born: nowMs, life: 700 + Math.random() * 400, r: 5 + Math.random() * 4,
      ch: ['✦', '♥', '+'][(Math.random() * 3) | 0]
    });
  }
}
// ===== 游戏中暂停（空格）：冻结游戏逻辑，恢复时把绝对时间锚点整体后移 =====
// 只冻结「游戏时间」，不冻结渲染：水母仍在呼吸漂浮，画面不像死机。
// 所有挂在 performance.now() 上的保护/特效时间，暂停期间本会白白流逝，
// 恢复时统一 += 暂停时长，玩家的无敌/定身/举盾剩余时间一秒不少。
const PAUSE_SHIFT_KEYS = [
  'diamondUntil', 'diamondReadyAt', 'ghostUntil', 'defenseUntil', 'flashUntil',
  'jellyFlashUntil', 'healFlashUntil', 'controlUntil', 'introStart',
  'roundBannerUntil', 'lastCelebrate', 'winStart', 'finaleStart'
];
function openPause(nowMs) {
  // 仅游戏进行中可暂停；其它弹窗/过场/结算期间一律不响应
  if (!game.started || game.over || game.paused || game.finaleActive) return;
  if (game.rewardOpen || game.rewardPending || game.quitPromptOpen || game.levelIntroOpen || game.runSummaryOpen) return;
  game.paused = true; window.jellyCue?.pause();
  game.pauseStart = nowMs;
  pauseModalEl.classList.add('show');
  disarmPauseQuit();   // 每次打开暂停窗都回到未确认态，避免上次残留的待确认状态
  resetDefense();      // 收盾：暂停时若盾还挂着，恢复瞬间等于白送无敌
  resetMoveKeys();
}
function closePause(nowMs) {
  if (!game.paused) return;
  game.previousBell = null;
  const delta = Math.max(0, nowMs - game.pauseStart);
  // 后移所有绝对时间锚点（仅 >0 的活跃锚点）
  for (const k of PAUSE_SHIFT_KEYS) if (game[k] > 0) game[k] += delta;
  // 特效粒子的出生时刻同步后移，暂停期间不会集体过期消失
  for (const e of game.healEffects) if (typeof e.born === 'number') e.born += delta;
  lastIntroBubbleMs += delta;
  lastTrailBubbleMs += delta;
  game.paused = false; window.jellyCue?.resume(params.introEnabled ? game.spawnDelayLeft : 0,params.spawnDelay);
  pauseModalEl.classList.remove('show');
  disarmPauseQuit();
}

// ===== 暂停窗「退出并重启」（2026-12-06 用户定稿）=====
// 规则与 quitToStart / 刷新页面完全一致：整局重启 —— 珍珠、已解锁卡、卡牌层数、
// 是否选过、连胜、胜场、局数全部清零，轮次回到第 1 轮；
// 不结转珍珠、不保留卡、不轮次 +1。
// 差异只在入口：这里是从「游戏进行中」退出，所以额外要收暂停窗、清空场上残留目标与特效。
let pauseQuitArmed = false;
let pauseQuitTimer = 0;
const PAUSE_QUIT_LABEL = '退出并重启';
const PAUSE_QUIT_ARMED_LABEL = '确认重启？';
function disarmPauseQuit() {
  pauseQuitArmed = false;
  clearTimeout(pauseQuitTimer);
  pauseQuitTimer = 0;
  if (pauseQuitEl) {
    pauseQuitEl.classList.remove('armed');
    pauseQuitEl.textContent = PAUSE_QUIT_LABEL;
  }
}
function armPauseQuit() {
  pauseQuitArmed = true;
  if (pauseQuitEl) {
    pauseQuitEl.classList.add('armed');
    pauseQuitEl.textContent = PAUSE_QUIT_ARMED_LABEL;
  }
  clearTimeout(pauseQuitTimer);
  pauseQuitTimer = setTimeout(disarmPauseQuit, 4000);   // 4 秒内不确认自动取消
}
function quitFromPause() {
  if (!game.paused) return;
  if (params.progressEnabled) resetProgress();
  restoreRunParams();   // 撤掉道具加成，数值回到 CONFIG 初始设置
  if (gui) gui.controllersRecursive().forEach((c) => c.updateDisplay());
  // 收暂停窗
  game.paused = false; window.jellyCue?.start(0);
  game.pauseStart = 0;
  pauseModalEl.classList.remove('show');
  disarmPauseQuit();
  game.runSummaryOpen = false;
  game.lastRunSummary = null;
  runSummaryEl.classList.remove('show');
  resetRewardRun();
  // 清空场上残留目标 / 特效 / 计时锚点（游戏中途退出，下一局必须从干净状态开始）
  game.fish.length = 0;
  game.healFlowers.length = 0;
  game.catSpawnPlan = [];
  game.catSpawnIndex = 0;
  game.bosses.length = 0;
  game.controllers.length = 0;
  game.healEffects.length = 0;
  game.bossSpawned = 0;
  game.bossTimer = game.controlTimer = 0;
  game.controlUntil = 0;
  game.diamondUntil = 0;
  game.diamondSec = 0.5;
  game.flashUntil = 0;
  game.jellyFlashUntil = 0;
  game.healFlashUntil = 0;
  game.spawnDelayLeft = params.spawnDelay;
  game.targetsSpawned = false;
  hideRoundBanner();
  game.bonusPoints = 0;
  game.carryDamage = 0;
  game.runPearlCat = 0;
  game.points = params.maxPoints;
  game.timeLeft = params.gameDuration;
  game.won = false;
  game.over = false;
  game.started = false;
  game.runCleared = false;
  game.runComplete = false;
  game.levelIntroOpen = false;
  levelIntroEl.classList.remove('show');
  gameOverEl.classList.remove('show');
  gameStartEl.classList.remove('hidden');
  resetDefense();
  resetMoveKeys();
  updateGameHud();
}

// 关卡难度说明：选卡确认后点 NEXT 弹出，玩家点「开始本关」才真正 restartGame。
function openLevelIntro(nowMs) {
  if (game.levelIntroOpen) return;
  game.levelIntroOpen = true;
  syncRoundHud();
  const lv = Math.max(0, Math.min(params.difficultyMax - 1, difficultyLevel()));
  const brief = LEVEL_BRIEFS[lv] || LEVEL_BRIEFS[0];
  const s = computeLevelStats(lv);
  liRoundEl.textContent = difficultyTitle(lv) + '  ·  ' + s.duration + 's';
  const route = document.getElementById('li-route');
  route.replaceChildren(...Array.from({length: params.difficultyMax}, (_, i) =>
    shopNode('span', i < lv ? 'cleared' : i === lv ? 'current' : '', String(i + 1))));
  liTitleEl.textContent = brief.title;
  liChangesEl.innerHTML = brief.changes.map(t => '<div class="li-change">' + t + '</div>').join('');
  const stats = [
    ['开局', healthLabel(s.hp)], ['小鱼', s.fish + ' 条 ×' + s.fishSpd], ['鲨鱼', s.boss + ' 条 ×' + s.bossSpd],
    ['章鱼', s.octo + ' 只 · 定身 ' + s.freeze + 's'],
    ['回血猫', s.cat + ' 只' + (s.cat ? ' · 满血 +' + catPearls(lv) + ' 珍珠' : '')],
    ['碰撞', '小鱼 −' + s.hit + ' / 鲨鱼 −' + s.bossHit + ' AP'],
    ['活动范围', Math.round(s.range * 100) + '%'],
    ['全场速度', '×' + s.spd + ' · ' + (s.rush > 0 ? '最后 ' + s.rush + 's 冲刺' : '无冲刺')]
  ];
  liStatsEl.replaceChildren(...stats.map(([label, value]) => {
    const line = shopNode('div', 'li-stat', label + ' ');
    line.append(shopNode('b', '', value));
    return line;
  }));
  levelIntroEl.classList.add('show');
}
function closeLevelIntro(nowMs) {
  if (!game.levelIntroOpen) return;
  game.levelIntroOpen = false;
  levelIntroEl.classList.remove('show');
  restartGame();
}

// 结算框统一「下一步」：胜利先看结果，再进入卡牌商店；选完确认后先看关卡说明，再重开。
// 硬门禁：选卡面板未确认前、退出询问未处理前，点击或按键都不会开下一局。
function advanceAfterResult(nowMs) {
  if (!game.over || game.finaleActive || game.levelIntroOpen || game.runSummaryOpen ||
      game.quitPromptOpen || game.rewardOpen) return;
  window.jellyAlbum?.stopReward();
    window.jellyCue?.leave();
  if (game.runComplete) { fullClearAfterRun(); return; }
  if (game.rewardPending) {
    openReward();
    return;
  }
  // 选卡已确认：进入下一关前先看关卡难度说明（失败重开 PLAY AGAIN 不弹）
  if (game.won) { openLevelIntro(nowMs); return; }
  // GAME OVER：先弹「本轮结算」——告知结转的珍珠、新增卡牌和已继承卡牌，
  // 玩家点「确认进入下一轮」才真正进入下一轮 LV.1（2026-12-06 用户定稿，替代原开局抽卡）
  if (params.progressEnabled && game.lastRunSummary) { openRunSummary(nowMs); return; }
  bumpRunNo();
  restartGame();
}

// ===== 本轮结算面板（GAME OVER 后）=====
// 只展示结算快照，重复打开面板不会重新抽卡或折算。
// 下方按钮「确认进入下一轮」→ 轮次 +1 并从 LV.1 重新开始（不再有开局抽卡）。
function survivalTime(seconds) {
  const whole = Math.floor(seconds + 1e-6);
  return String(Math.floor(whole / 60)).padStart(2, '0') + ':' + String(whole % 60).padStart(2, '0');
}
function summaryCard(card, added) {
  const item = shopNode('div', 'rs-card');
  const art = rewardArt(cardById(card.id), card.level);
  art.className = 'rs-thumb';
  art.setAttribute('aria-hidden', 'true');
  const info = shopNode('div', 'rs-kept-info');
  const meta = shopNode('div', 'rs-meta');
  meta.append(shopNode('span', '', added ? '本轮新增' : '继续保留'));
  meta.append(shopNode('b', 'rs-tier', '第 ' + card.level + ' 层'));
  info.append(shopNode('strong', 'rs-name', card.name), meta);
  item.append(art, info);
  return item;
}
function openRunSummary(nowMs) {
  if (game.runSummaryOpen || !game.over || game.won) return;
  const s = game.lastRunSummary || { roundPearls: 0, carry: 0, kept: null, inherited: [] };
  const curRun = Math.max(1, Math.round(progress.runNo) || 1);
  const nextRun = curRun + 1;
  if (rsRoundEl) rsRoundEl.textContent = 'RUN ' + curRun + ' → RUN ' + nextRun;
  const t = s.stats || game.stats;
  const results = [
    ['最高关卡', 'LV.' + t.stage], ['存活时间', survivalTime(t.seconds)], ['吃到猫咪', t.cats], ['满血吃猫', t.fullCats],
    ['举盾抵挡', t.blocks], ['卡牌闪避', t.dodges], ['赚取珍珠', t.earned], ['致命伤害', t.fatal || '—']
  ];
  document.getElementById('rs-stats').innerHTML = results.map(([title,value]) =>
    '<div><span>' + title + '</span><b>' + value + '</b></div>').join('');
  const percent = Math.round(params.carryPearlRatio * 100);
  rsAmountEl.textContent = s.carry;
  rsCalcEl.textContent = '剩余 ' + s.roundPearls + ' 颗 × ' + percent + '%（向上取整）';
  const count = s.inherited.length + (s.kept ? 1 : 0);
  rsKeptEl.classList.toggle('empty', !s.kept);
  if (s.kept) {
    rsKeptEl.replaceChildren(summaryCard(s.kept, true));
  } else {
    rsKeptEl.replaceChildren(shopNode('strong', 'rs-name', count ? '本轮未新增卡牌' : '未保留卡牌'),
      shopNode('div', 'rs-meta', count ? '已继承的卡牌全部保留' : '本轮没有可保留的付费解锁卡'));
  }
  rsInheritedEl.replaceChildren(...s.inherited.map(card => summaryCard(card, false)));
  rsNextEl.textContent = count ? '共保留 ' + count + ' 张卡牌，下轮从 LV.1 开始，按当前层数生效。'
    : '下一轮从 LV.1 开始，可在通关后购买新卡。';
  runSummaryEl.scrollTop = 0;
  game.runSummaryOpen = true;
  runSummaryEl.classList.add('show');
  resetDefense();
}
function closeRunSummary(nowMs) {
  if (!game.runSummaryOpen) return;
  game.runSummaryOpen = false;
  runSummaryEl.classList.remove('show');
  bumpRunNo();                 // 轮次 +1（唯一入口，防重复）
  restartGame();               // 新一轮从 LV.1 开始
}

// 挂机超时：弹出「是否退出游戏」询问；继续选卡则重置计时，退出则回开始页并结束本轮
let shopExitTimer;
function disarmShopExit() {
  clearTimeout(shopExitTimer);
  qpQuitEl.classList.remove('armed');
  qpQuitEl.textContent = '退出游戏';
}
function confirmShopExit() {
  if (!game.quitPromptOpen) return;
  if (qpQuitEl.classList.contains('armed')) {
    disarmShopExit();
    quitToStart();
    return;
  }
  qpQuitEl.classList.add('armed');
  qpQuitEl.textContent = '确认退出？';
  shopExitTimer = setTimeout(disarmShopExit, 4000);
}
function openQuitPrompt() {
  if (!game.rewardOpen || game.quitPromptOpen) return;
  disarmShopExit();
  game.quitPromptOpen = true;
  quitPromptEl.classList.add('show');
}
function stayForReward() {
  if (!game.quitPromptOpen) return;
  game.quitPromptOpen = false;
  quitPromptEl.classList.remove('show');
  game.rewardIdleSince = performance.now();   // 重新计 5 分钟
}
function quitToStart() {
  if (!game.quitPromptOpen) return;
  // 退出 = 整个游戏重启（2026-12-06 用户定稿）：
  //   无论在哪个面板退出（某关胜利后的卡牌商店挂机退出 / 开局抽卡面板挂机退出 / 任何其他退出入口），
  //   一律按「重启规则」全清零 —— 回到第 1 轮、珍珠 0、已解锁卡 / 卡牌层数 / 是否选过
  //   全部清空，与「刷新页面」「九关通关」同一套规则。
  //   不结转珍珠、不再随机保留解锁卡、不再轮次 +1。
  if (params.progressEnabled) resetProgress();
  restoreRunParams();   // 撤掉道具加成，数值回到 CONFIG 初始设置
  if (gui) gui.controllersRecursive().forEach((c) => c.updateDisplay());
  game.quitPromptOpen = false;
  quitPromptEl.classList.remove('show');
  game.runSummaryOpen = false;
  game.lastRunSummary = null;
  runSummaryEl.classList.remove('show');
  resetRewardRun();
  game.bonusPoints = 0;
  game.carryDamage = 0;
  game.runPearlCat = 0;
  game.points = params.maxPoints;
  game.timeLeft = params.gameDuration;
  game.won = false;
  game.over = false;
  game.started = false;
  gameOverEl.classList.remove('show');
  gameStartEl.classList.remove('hidden');
  resetDefense();
  updateGameHud();
}
function checkRewardIdle(nowMs) {
  if (!game.rewardOpen || isLuckyShop() || game.quitPromptOpen || game.rewardJustUnlockedId || game.rewardTakingId || params.rewardIdleQuitMs <= 0) return;
  if (nowMs - game.rewardIdleSince >= params.rewardIdleQuitMs) openQuitPrompt();
}

function startGame() {
  if (game.started) return;
  resetMoveKeys();
  game.started = true;
  game.runCleared = false;   // 新一轮开始，复位通关清零标记
  game.runNoBumped = false;  // 新一轮：允许下一次轮末 +1
  prepareRun();                        // 套用已拥有道具 + 本局难度
  startLevelHealth();
  resetRewardRun();                    // 奖励面板只在结算出现，开局先收起
  resetDefense();                      // 开局不继承上一场的举盾状态
  game.winStart = performance.now();   // 开始框像素水母动画起点
  beginSpawnDelay();                   // 开局延迟入场，避免一开局就撞上目标掉分
  gameStartEl.classList.add('hidden');
  updateGameHud();
}

// 新一轮开局前的抽卡入口（历史路径，2026-12-06 起 GAME OVER 已改为「本轮结算」面板，不再调用本函数）。
// next：'direct'=选完直接开 LV.1（GAME OVER 重开路径）；'startPage'=选完回开始页（NEW RUN 路径）。
function beginRunStartDraw(next) {
  game.runStartAfterDraw = next;
  const pool = RELIC_POOL.filter(canOfferRelic);
  // 成长系统关闭 / 卡池已空 / 奖励系统关闭 → 跳过抽卡直接进入，不能卡住流程
  if (!params.progressEnabled || !params.rewardEnabled || !pool.length) {
    finishRunStartDraw();
    return;
  }
  openReward('runStart');
  if (!game.rewardOpen) finishRunStartDraw();   // 兜底：面板没能打开也不能卡住流程
}
function finishRunStartDraw() {
  const after = game.runStartAfterDraw;
  game.runStartAfterDraw = null;
  if (after === 'startPage') showStartPageAfterDraw();
  else {
    // GAME OVER → PLAY AGAIN：上一轮已结束，新轮从 LV.1 开始 → 轮次 +1。
    // 注意：胜利进入下一关走的是 restartGame 的其他路径，不在这里，不会误加。
    bumpRunNo();
    restartGame();
  }
}
// NEW RUN 抽卡后回到开始页，并重新选择移动方式
function showStartPageAfterDraw() {
  gameStartEl.classList.remove('hidden');
  inputMode = null;
  mouseActive = false;
  mousePoint = null;
  asciiCanvas.classList.remove('mouse-aim');
  mouseDefenseArmed = true;
  resetMoveKeys();
  leftDetected = false;
  targetFollowX = targetFollowY = lastFollowX = lastFollowY = 0;
  modePromptEl.classList.remove('hidden');
  resetDefense();
  updateGameHud();
}

// 只在结算时消耗一局。失败没有加成，剩余局数随满级卡带入下一轮。
function takeBobaBonus(won, earned) {
  if (progress.bobaRoundsLeft <= 0) return 0;
  progress.bobaRoundsLeft--;
  return won ? Math.round(earned * params.bobaBonusRatio) : 0;
}
// 血量归零立即失败。只要还有血量，就必须等倒计时结束才结算。
function settleGame() {
  if (game.over || (game.points > 0 && game.timeLeft > 0)) return;
  const won = game.points > 0;
  game.over = true;
  asciiCanvas.classList.remove('mouse-aim');
  endSeaEvent();
  if (!won) game.pendingLuckyId = null;
  resetMoveKeys();
  game.won = won;
    window.jellyAlbum?.settle(won, game.difficulty + 1);
  resetDefense();   // 结算时撤掉护盾
  resetRewardRun(); // 结算先只显示结果，奖励面板等玩家确认后再出现
  goRewardEl.style.display = 'none';   // 清掉上一局选到的道具提示
  game.runComplete = won && game.difficulty >= params.difficultyMax - 1;
  if (!won || game.runComplete) resetGoldCat();
  window.jellyCue?.finish(!won ? 'fail' : game.runComplete ? 'clear' : 'victory');
  goTitleEl.textContent = game.runComplete ? 'ALL CLEAR' : won ? 'LEVEL CLEAR' : 'GAME OVER';
  goSubEl.textContent = won ? `第 ${game.difficulty + 1} 关通过 · 剩余 `
    + healthLabel({ start: game.points - game.bonusPoints - game.catPoints, base: params.maxPoints, bonus: game.bonusPoints }) + (game.catPoints ? ' · 猫咪 +' + game.catPoints : '') : '';

  const missing = effectiveMaxPoints() - game.points;
  game.carryDamage = won && !game.runComplete ? missing - Math.round(missing * params.clearHealRatio) : 0;

  if (params.progressEnabled) {
    progress.runs += 1;
    if (won) {
      progress.wins += 1;
      progress.streak = Math.min(params.difficultyMax - 1, progress.streak + 1);
    } else {
      progress.streak = 0;   // 肉鸽式：本轮结束，下一局从 LV.1 重新开始
    }
    // 吃猫已即时入账，结算只补通关奖励和奶茶。第九关直接进入终章。
    const earn = won && !game.runComplete ? levelClearPearls(game.difficulty) : 0;
    const catPart = game.runPearlCat;
    const bonus = takeBobaBonus(won, earn + catPart);
    progress.pearls += earn + bonus;
    game.stats.earned += earn + bonus;
    if (game.runComplete) {
      // 九关全通关：珍珠、卡牌、卡牌效果、已解锁卡、连胜全部清零 → 从 0 开始玩全新的游戏。
      // 此路径不折算余额（与 GAME OVER 不同）：通关是完整轮回的终点，
      // 结算成绩照常展示，由玩家确认后回到开始页。
      progress.streak = 0;
      clearRunCards();
      progress.carryPool = 0;
      progress.pearls = 0;
      persistProgress();
      goEarnEl.style.display = 'none';
      goUnlockEl.style.display = 'block';
      goUnlockEl.textContent = '本轮完成 · 全部累积清零（珍珠 / 卡牌 / 卡牌效果）· 点击按钮回到开始页，从 LV.1 全新开始' + (bonus ? ' · 珍珠奶茶 +' + bonus : '');
    } else if (won) {
      if (game.pendingLuckyId) grantLuckyCard();
      saveProgress();
      goUnlockEl.style.display = 'none';
      const totalEarn = earn + catPart + game.runPearlShield + game.runPearlTide + bonus;
      const bonusLine = bonus ? ' · 奶茶 +' + bonus + (progress.bobaRoundsLeft ? '（余 ' + progress.bobaRoundsLeft + ' 关）' : '（结束）') : '';
      goEarnEl.style.display = 'block';
      goEarnEl.classList.toggle('base-only', totalEarn === earn);
      goEarnEl.innerHTML = '<div class="go-total"><i class="px-pearl hero" role="img" aria-label="本关珍珠"></i>'
        + '<div class="go-earn-amount">+' + totalEarn + '</div></div>'
        + '<div class="dim">通关 +' + earn + (catPart ? ' · 满血吃猫 +' + catPart : '') + (game.runPearlShield ? ' · 举盾 +' + game.runPearlShield : '') + (game.runPearlTide ? ' · 潮汐 +' + game.runPearlTide : '') + bonusLine + '</div>'
        + '<div class="go-wallet">可用珍珠 ' + progress.pearls + '</div>';
    } else {
      // 失败关吃猫、拾取和举盾奖励已即时入账，余额只折算一次。
      const roundPearls = Math.max(0, Math.floor(progress.pearls));
      const carry = carryOverPearls(roundPearls);
      const { kept, inherited } = settleRunUnlocks();
      game.lastRunSummary = { roundPearls, carry, kept, inherited, stats: { ...game.stats } };
      game.pinnedId = null;
      progress.reboundUsed = false;
      saveProgress();
      restoreRunParams();   // 已选道具的加成立即撤掉，数值回到 CONFIG 初始设置
      if (gui) gui.controllersRecursive().forEach((c) => c.updateDisplay());
      goEarnEl.style.display = 'none';
      goUnlockEl.style.display = 'none';
      goUnlockEl.textContent = '';
      updateGameHud();
    }
  } else {
    goEarnEl.style.display = 'none';
    goUnlockEl.style.display = 'none';
  }
  // 只比较两关的基础生命值，避免将残血或生命彩蛋算进通关奖励。
  goLifeEl.hidden = !won || game.runComplete;
  if (!goLifeEl.hidden) {
    const next = computeLevelStats(difficultyLevel());
    const gain = next.hp.base - params.maxPoints;
    goLifeGainEl.textContent = gain > 0 ? '+' + gain + ' AP' : '已满级';
    goLifeRangeEl.textContent = '下关开局 ' + healthLabel(next.hp);
  }
  // 胜利时先停留在本结算界面；点击商店按钮再进入选卡面板
  game.rewardPending = won && !game.runComplete && params.rewardEnabled && RELIC_POOL.some(canOfferRelic);
  updateGoAction(won);
  updateGameHud();   // 结算后立即同步珍珠
  gameOverEl.classList.add('show');
  gameOverEl.classList.toggle('win', won);
  game.winStart = performance.now();   // 结算水母动画起点（胜负都驱动）
  if (won) {
    game.lastCelebrate = 0;
    spawnVictoryEffects();             // 结算庆祝；卡牌商店由玩家确认后再打开
    // 通关最后一局（LV.9）：播放像素庆祝过场，覆盖在结算页之上
    if (game.difficulty >= params.difficultyMax - 1) playFinale();
  }
}

function restartGame() {
  // 双保险：选卡未确认 / 退出询问未处理 / 仍暂停时，绝不重开下一局
  if (game.quitPromptOpen || game.rewardOpen || game.rewardPending || game.paused || game.runSummaryOpen) return;
  resetMoveKeys();
  game.runNoBumped = false;
  prepareRun();                        // 撤掉上一局加成，重放道具并提高难度
  resetRewardRun();
  goRewardEl.style.display = 'none';
  startLevelHealth();
  game.won = false;
  game.over = false;
  game.diamondUntil = 0;      // 金刚无敌不跨关卡：下一局从 0 秒开始，避免残余免伤帧带进新一关
  game.diamondSec = 0.5;
  resetDefense();
  game.flashUntil = 0;
  game.jellyFlashUntil = 0;
  game.healFlashUntil = 0;
  gameOverEl.classList.remove('show');
  game.healEffects.length = 0;
  beginSpawnDelay();   // 重开同样走延迟入场，清空目标并计时
  updateGameHud();
}

// 轮次和当前关卡分别更新。
// 第 1 轮 = 0 珍珠、0 卡牌积累；GAME OVER 确认换轮 → +1，主动退出回到第 1 轮；九关通关全清零 → 回到第 1 轮。
// 玩家无法点击或修改。
function syncRoundHud() {
  const n = Math.max(1, Math.round(progress.runNo) || 1);
  const txt = '第 ' + n + ' 轮 · RUN ' + n;
  if (roundHudValue && roundHudValue.textContent !== txt) roundHudValue.textContent = txt;
  const stage = (game.levelIntroOpen ? difficultyLevel() : game.difficulty) + 1;
  const stageText = '第 ' + stage + ' 关 · LV.' + stage;
  if (stageHudValue && stageHudValue.textContent !== stageText) stageHudValue.textContent = stageText;
}

function syncPearlBalance() {
  const balance = String(progress.pearls);
  if (ghPearls.textContent !== balance) ghPearls.textContent = balance;
  if (game.rewardOpen && upPearls.textContent !== balance) upPearls.textContent = balance;
}

function updateGameHud() {
  syncRoundHud();
  syncStartPanel();
  syncPearlBalance();
  const hearts = Math.max(1, Math.round(params.heartCount));
  const baseHealth = game.points - game.bonusPoints - game.catPoints;
  const fullHearts = Math.min(hearts, Math.ceil(baseHealth / params.maxPoints * hearts));
  const life = baseHealth + '/' + params.maxPoints;
  if (ghLife.textContent !== life) {
    ghLife.textContent = life;
    ghLife.style.minWidth = (2 * String(params.maxPoints).length + 1) + 'em';
  }
  if (ghHearts.children.length !== hearts) {
    ghHearts.replaceChildren(...Array.from({ length: hearts }, () => document.createElement('i')));
  }
  for (let i = 0; i < hearts; i++) ghHearts.children[i].classList.toggle('full', i < fullHearts);
  ghEgg.hidden = game.bonusPoints <= 0;
  ghEggAp.textContent = game.bonusPoints > 0 ? '+' + game.bonusPoints + ' AP' : '';
  ghCat.hidden = game.catPoints <= 0;
  ghCatAp.textContent = '+' + game.catPoints + ' AP';
  ghGift.hidden = !game.started || game.over || !game.pendingLuckyId;
  if (!ghGift.hidden) {
    const giftName = cardById(game.pendingLuckyId).name;
    if (ghGiftCard.textContent !== giftName) ghGiftCard.textContent = giftName;
  }
  ghGold.hidden = !game.started || game.over || !hasCombo('goldenCat');
  if (!ghGold.hidden) {
    const ready = !game.goldCatSpawned && game.goldCatCharge === GOLD_CAT_TARGET;
    const status = game.goldCatSpawned ? '本关已出' : ready ? '下只金猫' : game.goldCatCharge + '/' + GOLD_CAT_TARGET;
    if (ghGoldCount.textContent !== status) ghGoldCount.textContent = status;
    ghGold.classList.toggle('ready', ready);
  }
  ghDiamond.hidden = !diamondStacks() || !game.started || game.over;
  if (!ghDiamond.hidden) {
    const t = game.paused ? game.pauseStart : performance.now();
    const left = game.diamondReadyAt - t;
    const state = t < game.diamondUntil ? '免伤中' : left > 0 ? '冷却 ' + (Math.ceil(left / 100) / 10).toFixed(1) + 's' : '已就绪';
    if (ghDiamondTime.textContent !== state) ghDiamondTime.textContent = state;
    ghDiamond.classList.toggle('charging', t >= game.diamondUntil && left > 0);
  }
  const secs = Math.max(0, Math.ceil(game.timeLeft));
  if (ghTime.textContent !== secs + 's') ghTime.textContent = secs + 's';
  ghTime.classList.toggle('urgent', secs <= 10);

}

// 计算水母伞盖中心与屏幕碰撞半径（把 3D 世界坐标投影到屏幕像素）
// 伞帽半宽 = BELL_R(1.42)*scale 投影后的屏幕半宽；受击判定半碗半径 = 伞帽半宽 × hitboxMul（默认 0.972≈1.38/1.42）
// 受击判定只在球心以上的「上半碗」生效（dy<=0），触须区（dy>0）不判；回血猫是正向拾取仍用整圈。
// 视觉特效（护盾/碎片）用旧的 0.72 基准，避免碰撞圈变化后护盾跟着改变。
const BELL_R = 1.42;       // 伞帽几何半径（与 bellGeo 的 SphereGeometry(1.42,...) 一致）
function jellyScreenCenter(scale) {
  const c = jellyfishGroup.position.clone();
  c.y += 0.72 * scale;
  return projectBell(c, scale);
}
function projectBell(c, scale) {
  const w = asciiCanvas.width;
  const h = asciiCanvas.height;
  const p1 = c.clone().project(camera);
  const p2 = c.clone().add(new THREE.Vector3(BELL_R * scale, 0, 0)).project(camera);
  const bellHalfW = Math.abs(p2.x - p1.x) * 0.5 * w;
  return {
    x: (p1.x * 0.5 + 0.5) * w,
    y: (-p1.y * 0.5 + 0.5) * h,
    r: bellHalfW * params.hitboxMul,   // 受击判定半碗半径（默认≈伞帽的 1.38/1.42）
    rVisual: bellHalfW * 0.72          // 视觉特效基准半径（沿用旧值）
  };
}
// 章鱼定身沿用圆心判定。小鱼和鲨鱼按图像主体判定，猫的拾取使用整圈。
function isInHitBowl(center, tx, ty, fr) {
  const dy = ty - center.y;
  if (dy > 0) return false;            // 球心以下 = 触须区，不判
  const dx = tx - center.x;
  return Math.hypot(dx, dy) < center.r + fr;
}

// 逐行求不透明像素与伞帽上半圆的交集。鱼身中心在伞帽下方时，鱼鳍也能命中。
function bodyTouchesBell(center, left, top, rows, scale) {
  const cx = (center.x - left) / scale, cy = (center.y - top) / scale;
  const r = center.r / scale;
  for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(cy, rows.length); y++) {
    const dy = Math.max(0, cy - y - 1);
    const half = Math.sqrt(Math.max(0, r * r - dy * dy));
    for (const [start, end] of rows[y]) {
      if (start < cx + half && end > cx - half) return true;
    }
  }
  return false;
}
function fishTouchesBell(center, f) {
  if (!f.img.complete || !f.img.naturalWidth) return false;
  const cos = Math.cos(f.pitch), sin = Math.abs(Math.sin(f.pitch));
  const rx = (f.drawW * cos + f.drawH * sin) / 2, ry = (f.drawH * cos + f.drawW * sin) / 2;
  if (Math.abs(center.x - f.x) >= center.r + rx || f.y - ry >= center.y || f.y + ry <= center.y - center.r) return false;
  let mask = fishMasks.get(f);
  if (!mask || mask.x !== f.x || mask.y !== f.y || mask.pitch !== f.pitch || mask.img !== f.img ||
      mask.drawW !== f.drawW || mask.drawH !== f.drawH) {
    const left = Math.floor(f.x - rx), top = Math.floor(f.y - ry);
    const width = Math.ceil(f.x + rx) - left, height = Math.ceil(f.y + ry) - top;
    const rows = bodyRows(width, height, ctx => {
      ctx.translate(-left, -top);
      drawFish(ctx, f);
    });
    mask = { x:f.x, y:f.y, pitch:f.pitch, img:f.img, drawW:f.drawW, drawH:f.drawH, left, top, rows };
    fishMasks.set(f, mask);
  }
  return bodyTouchesBell(center, mask.left, mask.top, mask.rows, 1);
}
function bossTouchesBell(center, b, frame) {
  if (!frame) return false;
  const scale = b.drawW / bossWidth;
  const left = b.x - b.drawW / 2, top = b.y - b.drawH / 2;
  if (center.x + center.r <= left || center.x - center.r >= left + frame.width * scale ||
      center.y <= top || center.y - center.r >= top + b.drawH) return false;
  return bodyTouchesBell(center, left, top, frame.rows, scale);
}

// 当前帧未命中时，沿水母和目标的相对位移每隔最多 3 像素补查一次。
// 先排除整条路径都远离目标的情况，正常游动无需遍历远处鱼群的像素。
function crossesBell(center, prev, target, oldX, oldY, touches, frame) {
  if (touches(center, target, frame)) return true;
  if (!prev) return false;
  const x = center.x - target.x, y = center.y - target.y;
  const x0 = prev.x - oldX, y0 = prev.y - oldY;
  const dx = x0 - x, dy = y0 - y;
  const steps = Math.ceil(Math.hypot(dx, dy) / 3);
  if (steps < 2) return false;
  const reach = Math.hypot(target.drawW, target.drawH) / 2 + center.r;
  if (Math.min(x, x0) >= reach || Math.max(x, x0) <= -reach ||
      Math.min(y, y0) >= reach || Math.max(y, y0) <= -reach) return false;
  const sample = { r: center.r };
  for (let i = 1; i < steps; i++) {
    sample.x = center.x + dx * i / steps;
    sample.y = center.y + dy * i / steps;
    if (touches(sample, target, frame)) return true;
  }
  return false;
}

// 画面正中在 z=0 水母平面上的世界 y。
// OrbitControls 会把相机朝向原点（rotation.x≈−0.04），相机自身 y 并不等于屏幕中心，
// 因此必须把 NDC 中心射线反投影到 z=0 平面求真实中心，否则范围框/跟随区会整体上移。
function jellyViewCenterY() {
  camera.updateMatrixWorld();
  const ray = new THREE.Vector3(0, 0, 0.5).unproject(camera).sub(camera.position);
  const t = -camera.position.z / ray.z;
  return camera.position.y + ray.y * t;
}
// 伞帽活动区、黄框和海面海床共用屏幕边距。
function swimMargin(h, rs) {
  const { lo, hi } = safeYRange(h, 0);
  return (h - (hi - lo) * rs) / 2;
}

// 屏幕射线与水母 z=0 平面求交。偏移量沿相机上方向，供光标瞄准半圆重心。
function jellyPlanePoint(nx, ny, offset = 0) {
  const ray = new THREE.Vector3(nx, ny, 0.5).unproject(camera).sub(camera.position);
  const origin = camera.position.clone().addScaledVector(camera.up.clone().applyQuaternion(camera.quaternion), -offset);
  return origin.addScaledVector(ray, -origin.z / ray.z);
}
// 静谧海域按指针的增量减速，不让水母追逐一个已经停止的远端目标。
// 事件结束后，只有继续移动鼠标时才逐步消除偏移。
function updateMouseAim(full, nowMs, unit) {
  const { x, y } = mousePoint;
  const scale = playerMoveScale();
  if (scale < 1 && !lastPointer) {
    const c = jellyScreenCenter(params.jellyScale);
    pointerOffsetX = c.x - x;
    pointerOffsetY = c.y - 4 * c.r / (3 * Math.PI) - y;
  } else if (lastPointer && mousePoint !== lastPointer) {
    const dx = x - lastPointer.x, dy = y - lastPointer.y;
    if (scale < 1) {
      const slow = 1 - scale * movementBoost(nowMs);
      pointerOffsetX -= dx * slow;
      pointerOffsetY -= dy * slow;
    } else {
      const offset = Math.hypot(pointerOffsetX, pointerOffsetY);
      if (offset > 0) {
        const keep = Math.max(0, 1 - 0.2 * Math.hypot(dx, dy) / offset);
        pointerOffsetX *= keep;
        pointerOffsetY *= keep;
      }
    }
  }
  lastPointer = mousePoint;
  const nx = 2 * (x + pointerOffsetX) / window.innerWidth - 1;
  const ny = 1 - 2 * (y + pointerOffsetY) / window.innerHeight;
  // 命中半圆的重心位于直径上方 4r / (3π)。
  const p = jellyPlanePoint(nx, ny, BELL_R * params.jellyScale * params.hitboxMul * 4 / (3 * Math.PI));
  const py = p.y - full.centerCapY;
  targetFollowX = lastFollowX = THREE.MathUtils.clamp(p.x, full.capMinX, full.capMaxX) / full.spanX;
  targetFollowY = lastFollowY = normalizeFollowY(full, py);
  if (scale < 1) {
    // 碰到活动区边界后立即丢弃越界量，反向时不走空程。
    pointerOffsetX -= (p.x - targetFollowX * full.spanX) / unit;
    pointerOffsetY += (py - followYWorld(full, targetFollowY)) / unit;
  }
}
function updatePlayerMovement(dt, nowMs, full) {
  const unit = 2 * full.spanX / (window.innerWidth * rangeScale());
  const pull = currentPull(), drift = pull - previousPull;
  previousPull = pull;
  if (inputMode === 'keyboard') {
    updateKeyboardFollow(dt, nowMs, full, unit, drift);
    return;
  }
  if (!mousePoint) {
    smoothFollowX = THREE.MathUtils.clamp(smoothFollowX + drift,
      full.capMinX / full.spanX, full.capMaxX / full.spanX);
    return;
  }
  updateMouseAim(full, nowMs, unit);
  const x = THREE.MathUtils.clamp(targetFollowX + pull,
    full.capMinX / full.spanX, full.capMaxX / full.spanX);
  const dx = x - smoothFollowX;
  const dy = followYWorld(full, targetFollowY) - followYWorld(full, smoothFollowY);
  const gap = Math.hypot(dx * full.spanX, dy) / unit;
  // 微调一步到位，甩动时只保留最多 16px 的缓冲，按实际帧间隔衰减。
  const boost = movementBoost(nowMs);
  const lag = gap <= params.mouseSnapPx ? 0 :
    Math.min(Math.pow(0.38, dt * 60 * boost), params.mouseLagPx / (gap * boost));
  smoothFollowX = x - dx * lag;
  smoothFollowY = normalizeFollowY(full, followYWorld(full, targetFollowY) - dy * lag);
}

function jellyViewEdges(rs) {
  camera.updateMatrixWorld();
  const h = asciiCanvas.height;
  const limitY = 1 - 2 * swimMargin(h, rs) / h;
  return {
    centerY: jellyPlanePoint(0, 0).y,
    topY: jellyPlanePoint(0, limitY).y,
    bottomY: jellyPlanePoint(0, -limitY).y,
    halfW: (jellyPlanePoint(rs, 0).x - jellyPlanePoint(-rs, 0).x) / 2
  };
}

// 开场展示时大水母的安全区（世界坐标）。
// 伞盖中心比 position.y 高 0.72*scale，故对 position.y 扣除该偏移。
function jellySafeY(scale) {
  const dist = camera.position.z;                       // 水母在 z≈0 平面，相机到该平面距离
  const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist;  // 画面半高（世界单位）
  const ndcLimit = 1 - 2 * params.floatMarginY;         // 安全边距对应的 NDC y 上限
  const centerY = jellyViewCenterY();                   // 屏幕正中对应的世界 y（不是 camera.position.y）
  const capOffset = 0.72 * scale;                       // 伞盖中心相对 position.y 的抬高
  return {
    center: centerY - capOffset,                        // smoothFollowY=0 时水母所在的画面正中
    halfSpan: halfH * ndcLimit,                         // 从中心到边缘的位移幅度
    minY: centerY - halfH * ndcLimit - capOffset,       // 可下沉的最低 position.y
    maxY: centerY + halfH * ndcLimit - capOffset        // 可上浮的最高 position.y
  };
}

// LV7～LV9 的黄框在普通活动区基础上收窄到 85%。
function rangeScale() {
  return DIFFICULTY_STEPS[game.difficulty]?.rangeAbs ?? 1;
}

// 水母与敌人共用泳区。上下限按伞帽顶端和裙边计算，触须仍不参与碰撞。
function jellyFullRange(scale) {
  const { centerY, topY: boxTop, bottomY: boxBottom, halfW: boxHalfW } = jellyViewEdges(rangeScale());
  const capOffset = 0.72 * scale;
  const bellR = BELL_R * scale;
  const rimDrop = -bellR * Math.cos(Math.PI * 0.55);
  const capMinY = boxBottom + rimDrop;
  const capMaxY = boxTop - bellR;
  const insetX = Math.min(bellR * 1.19, boxHalfW * 0.9);
  const capMinX = -boxHalfW + insetX;
  const capMaxX = boxHalfW - insetX;

  return {
    centerX: 0,
    centerY: centerY - capOffset,                                   // position.y 居中值（球心落画面中心）
    centerCapY: centerY,                                            // 球心居中值
    boxTop, boxBottom, boxHalfW,                                    // 活动框真实边界（黄虚线框用）
    spanX: boxHalfW, capMinX, capMaxX,
    capMinY, capMaxY,
    spanYLow: centerY - capMinY,
    spanYHigh: capMaxY - centerY,
    // 对应的 position.y 范围（clamp 用）
    minY: capMinY - capOffset,
    maxY: capMaxY - capOffset
  };
}

// 仅在活动区缩小的关卡显示实际移动边界。
function rangeBoxEnabled() {
  if (!game.started || game.over) return false;
  return rangeScale() < 1;
}
function drawRangeBox(nowMs, scale) {
  if (!rangeBoxEnabled()) return;
  const full = jellyFullRange(scale);
  const w = asciiCanvas.width, h = asciiCanvas.height;
  const proj = (x, y) => {
    const p = new THREE.Vector3(x, y, 0).project(camera);
    return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h };
  };
  // 框线和两种操控方式使用相同的活动区。
  const left = full.centerX - full.boxHalfW, right = full.centerX + full.boxHalfW;
  const top = full.boxTop;
  const bottom = full.boxBottom;
  const tl = proj(left, top), tr = proj(right, top);
  const br = proj(right, bottom), bl = proj(left, bottom);
  const pulse = 0.42 + 0.45 * (0.5 + 0.5 * Math.sin(nowMs * 0.005));
  asciiCtx.save();
  asciiCtx.setTransform(1, 0, 0, 1, 0, 0);   // 用绝对像素坐标画，隔离外部变换
  asciiCtx.strokeStyle = 'rgba(255,224,64,' + pulse.toFixed(3) + ')';
  asciiCtx.lineWidth = 2;
  asciiCtx.setLineDash([11, 8]);
  asciiCtx.lineDashOffset = -(nowMs * 0.03) % 19;
  asciiCtx.shadowColor = 'rgba(255,205,0,0.85)';
  asciiCtx.shadowBlur = 9;
  asciiCtx.beginPath();
  asciiCtx.moveTo(tl.x, tl.y); asciiCtx.lineTo(tr.x, tr.y);
  asciiCtx.lineTo(br.x, br.y); asciiCtx.lineTo(bl.x, bl.y);
  asciiCtx.closePath();
  asciiCtx.stroke();
  asciiCtx.setLineDash([]);
  asciiCtx.shadowBlur = 0;
  asciiCtx.font = '700 12px "Press Start 2P", "Jelly Pixel", monospace';
  asciiCtx.fillStyle = 'rgba(255,224,64,' + Math.min(1, pulse + 0.2).toFixed(3) + ')';
  asciiCtx.textAlign = 'left'; asciiCtx.textBaseline = 'top';
  asciiCtx.fillText('MOVE RANGE ' + Math.round(rangeScale() * 100) + '%', tl.x + 7, tl.y + 7);
  asciiCtx.restore();
}

function updateGame(dt, nowMs, scale) {
  if (gameHudEl.hidden === params.showGameHud) gameHudEl.hidden = !params.showGameHud;

  // 开始框显示期间：暂停所有游戏逻辑（不计时/不计分/不生成目标/不碰撞）
  if (!game.started) return;

  if (game.over) {
    // 胜利后继续撒彩纸，保持庆祝氛围（失败则只维持静态结算框）
    if (game.won && nowMs - game.lastCelebrate > 900) {
      game.lastCelebrate = nowMs;
      spawnVictoryBurst();
    }
    updateGameHud();
    return;
  }

  if (game.points <= 0) { settleGame(); return; }

  // 开局入场延迟：期内不生成/更新/碰撞任何目标，画面只有水母（倒计时也不走，见下方）
  let opening = null;
  if (!game.targetsSpawned) {
    const introStep = Math.min(dt, game.spawnDelayLeft);
    game.spawnDelayLeft -= introStep;
    dt -= introStep;
    if (game.spawnDelayLeft > 0) {
      // 开场动画：放大水母居中漂浮时，四周不断散发 ASCII 字符气泡。
      // 直接复用移动尾迹的 kind='bubble'，字符/配色/字号/上浮淡出与移动时完全一致。
      if (params.introEnabled) {
        const bigScale = scale * params.introZoom;   // scale = updateGame 形参（jellyScale）
        const sc = jellyScreenCenter(bigScale);
        const elapsedMs = nowMs - game.introStart;
        const bubbleInterval = 55;   // 约每 55ms 冒一颗，明显更密
        let liveIntro = 0;
        for (const e of game.healEffects) if (e.kind === 'bubble') liveIntro++;
        if (elapsedMs > 80 && nowMs - lastIntroBubbleMs > bubbleInterval && liveIntro < 30) {
          lastIntroBubbleMs = nowMs;
          // 从画面底部、水母正下方一片区域升起，一路升到伞帽位置淡出（像冒泡泡）
          const h = asciiCanvas.height;
          const y0 = h + 14;                                   // 画面底部之外，让气泡从边缘冒出
          const x0 = sc.x + (Math.random() - 0.5) * sc.rVisual * 1.6; // 水母正下方宽度范围
          const yTarget = sc.y - sc.rVisual * 0.3;                    // 终点：伞帽上方约30%（伞盖半径的30%），到这才淡出
          const life = 1500 + Math.random() * 700;              // 上升时长，轻微错落
          const vy = (yTarget - y0) / life;                     // 负值：按距离/时长匀速上升
          game.healEffects.push({
            kind: 'bubble',
            x: x0,
            y: y0,
            vx: (Math.random() - 0.5) * 0.008,                // 极轻微横向漂移
            vy,                                               // 从底部升到伞帽
            wobbleAmp: 3 + Math.random() * 4,                 // 左右摇摆，营造"咕噜咕噜"上升感
            wobblePhase: Math.random() * Math.PI * 2,
            born: nowMs,
            life,
            r: 7 + Math.random() * 3,         // 再调大：基准字号约 29~41px
            ch: ['♥', '♥', '♡', '✦', '♪'][(Math.random() * 5) | 0]
          });
        }
      }
      updateGameHud();
      return;
    }
    // 竖屏再让出一点横向空间，章鱼从伞帽下沿稍下方经过，避免开场立刻定身。
    const portrait = asciiCanvas.width < asciiCanvas.height;
    opening = {
      x: asciiCanvas.width * (0.5 + params.openingOffsetX + (portrait ? 0.04 : 0)),
      octopusY: asciiCanvas.height * (portrait ? 0.52 : 0.5),
      sharkDown: portrait || asciiCanvas.width < 960 || Math.random() < 0.5
    };
    resetFish(opening);
    resetHealFlowers();
    game.targetsSpawned = true;
  }

  // 从目标进场开始计时，开场动画不消耗本关时间。
  window.jellyCue?.tick(game.timeLeft,game.timeLeft-dt);
  game.stats.seconds += Math.min(game.timeLeft, dt);
  game.timeLeft = Math.max(0, game.timeLeft - dt);
  if (game.timeLeft <= 0) {
    settleGame();
    return;
  }

  const w = asciiCanvas.width;
  const h = asciiCanvas.height;
  const center = jellyScreenCenter(scale);
  updateSeaEvent(center, nowMs);
  if (game.paused) return;
  // 每次接触独立结算，包括同一帧的不同目标。受击闪烁只作视觉反馈。
  const diamondActive = nowMs < game.diamondUntil;
  // 切关、缩放或刚退出金刚模式时，不回溯免伤期间的移动路径。
  const last = game.previousBell;
  const prev = dt > 0 && last && last.w === w && last.h === h && last.time >= game.diamondUntil ? last : null;
  game.previousBell = { x: center.x, y: center.y, w, h, time: nowMs };
  // 冲刺期（仅 LV.1）：最后 rushSeconds 秒所有元素提速 rushSpeedMul 倍；LV.2 起 rushSeconds=0 恒不触发
  const speedMul = (game.timeLeft <= params.rushSeconds ? params.rushSpeedMul : 1) * params.elementSpeed;

  // 移动爱心尾迹：移动够快时，偶尔从伞盖下缘飘出 1 颗 ASCII 爱心，缓缓上浮淡出。
  // 刻意保持稀疏——同屏最多 3 颗，避免一长串喧宾夺主。
  if (params.moveTrailBubbles) {
    const moveSpeed = Math.hypot(velX * w, velY * h);   // 本帧屏幕位移（像素）
    const interval = 260 / Math.max(0.2, params.trailBubbleRate);
    let liveBubbles = 0;
    for (const e of game.healEffects) if (e.kind === 'bubble') liveBubbles++;
    if (moveSpeed > 1.6 && nowMs - lastTrailBubbleMs > interval && liveBubbles < 3) {
      lastTrailBubbleMs = nowMs;
      const dirX = velX * w;
      const dirY = velY * h;
      const dLen = Math.hypot(dirX, dirY) || 1;
      const bx = center.x - (dirX / dLen) * center.rVisual * 0.7 + (Math.random() - 0.5) * center.rVisual * 0.7;
      const by = center.y + center.rVisual * 0.45 + (Math.random() - 0.5) * 6;
      game.healEffects.push({
        kind: 'bubble',
        x: bx,
        y: by,
        vx: -(dirX / dLen) * 0.015 + (Math.random() - 0.5) * 0.015,
        vy: -0.025 - Math.random() * 0.015,            // 缓缓上浮
        born: nowMs,
        life: params.trailBubbleLife,
        r: 2 + Math.random() * 2.5,
        ch: ['♥', '♥', '♡', '✦', '♪'][(Math.random() * 5) | 0]   // ASCII 尾迹符号：爱心为主，点缀 ✦ ♪
      });
    }
  }

  for (const f of game.fish) {
    const oldX = f.x, oldY = f.y;
    f.x += f.dir * f.speed * dt * speedMul;
    f.phase += dt * f.bobSpeed;
    f.driftPhase += dt * f.bobSpeed * 0.47;
    const { lo, hi } = safeYRange(h, f.drawH);
    const amp = Math.min(f.bobAmp, (hi - lo) / 2);
    const mid = Math.max(lo + amp, Math.min(hi - amp, f.baseY));
    f.y = mid + amp * (0.82 * Math.sin(f.phase) + 0.18 * Math.sin(f.driftPhase));
    const vy = amp * f.bobSpeed * (0.82 * Math.cos(f.phase) + 0.18 * 0.47 * Math.cos(f.driftPhase));
    f.pitch = -Math.min(0.18, Math.max(-0.18, Math.atan2(vy, f.speed * speedMul) * 0.42));

    const touching = crossesBell(center, prev, f, oldX, oldY, fishTouchesBell);
    window.jellyCue?.contact(f, diamondActive && touching);
    if (!diamondActive && touching) {
      if (tryDodge(nowMs)) { Object.assign(f, nextFish()); continue; }   // 水母之舞：闪避成功，本次碰撞完全无效
      const extraBlock = game.defending && hasCombo('flex') ? 1 : 0;
      const dmg = Math.max(0, defenseAdjustedDamage(params.hitPenalty) - extraBlock);
      if (game.defending) hitGuard(center, f, nowMs, false, dmg);
      else window.jellyCue?.play('fish');
      if (dmg === 0) {
        game.stats.blocks++;
        Object.assign(f, nextFish());
        continue;
      }
      applyDamage(dmg);
      checkRebound(center.x, center.y);
      recordRunHit('小鱼', dmg);
      if (!game.defending) {
        game.flashUntil = nowMs + 220;
        game.jellyFlashUntil = nowMs + 700;
        spawnDamageEffects(center.x, center.y, dmg);
      }
      // 撞到的鱼退回右侧重新来
      Object.assign(f, nextFish());
      if (game.points <= 0) {
        settleGame();   // 点数归零 → GAME OVER
        // GAME OVER 当帧立即收工（与倒计时归零同一条路径）：不再处理本帧剩余的鱼、
        // 鲨鱼、章鱼与回血猫。否则同帧吃到的猫会在 结转珍珠之后
        // 仍按 100% 把珍珠加进余额（绕过失败惩罚），回血也会与已生成的结算文案对不上。
        updateGameHud();
        return;
      }
    } else if (f.x < -f.drawW / 2) {
      // 移出左边界后再重生，不能把跨屏换位当作游动路径。
      Object.assign(f, nextFish());
    }
  }
// 大 boss：按 bossCount 依次登场；LV.1 最后一条留到冲刺期加速登场，LV.2 起无冲刺则按间隔正常登场。
// LV.1 默认 2 条；LV.5 起鲨鱼数量 ×3。
  const rushOn = params.rushSeconds > 0;
  const inRush = rushOn && game.timeLeft <= params.rushSeconds;
  const bossTarget = Math.max(0, Math.round(params.bossCount));
  // 登场计时随全局时间轴推进，不再被「场上还有鲨鱼」冻结；
  // 允许按间隔排队登场、同屏多条，确保规则表中的鲨鱼条数真正生效。
  if (game.bossSpawned < bossTarget) {
    game.bossTimer -= dt;
    const isLast = game.bossSpawned === bossTarget - 1;
    // 有冲刺时最后一条留到冲刺期加速登场；LV.2 起无冲刺则按正常间隔登场并取消额外加速
    const due = !opening && isLast && rushOn ? inRush : game.bossTimer <= 0;
    if (due) {
      game.bosses.push(makeBoss(isLast && inRush, opening));
      game.bossSpawned++;
      // 首条提前后仍将其余鲨鱼铺到本关后段。首关末条由冲刺时间单独触发。
      if (!isLast) game.bossTimer = Math.max(3, params.gameDuration * 0.75 / (bossTarget - 1));
    }
  }
  for (let i = game.bosses.length - 1; i >= 0; i--) {
    const b = game.bosses[i];
    const oldX = b.x, oldY = b.y;
    b.x -= b.speed * dt * speedMul;            // 冲刺期所有鲨鱼再叠加全局提速
    b.phase = (b.phase + dt * 2 * Math.PI / b.swimPeriod) % (2 * Math.PI);
    const { lo, hi } = safeYRange(h, b.drawH);
    b.y = (lo + hi + (hi - lo) * Math.sin(b.phase)) / 2;
    const frame = bossFrameAt(b, nowMs);
    // 刚闪避过同一条鲨鱼时只看这一帧是否已经分离，不能把离开的路径当作仍在接触。
    const touching = crossesBell(center, b.contactResolved ? null : prev, b, oldX, oldY, bossTouchesBell, frame);
    // 先检查游出画面的最后一段，再按当前尾浪的可见右缘离场。
    const exited = b.x - b.drawW / 2 + b.drawW * (frame?.width ?? bossWidth) / bossWidth <= 0;
    if (exited) game.bosses.splice(i, 1);
    if (!touching) b.contactResolved = false;
    window.jellyCue?.contact(b, diamondActive && touching);
    if (touching && !b.contactResolved && !diamondActive) {
      if (tryDodge(nowMs)) {
        b.contactResolved = bossTouchesBell(center, b, frame);
        continue;
      }
      const dmg = defenseAdjustedDamage(params.bossPenalty);
      if (game.defending) hitGuard(center, b, nowMs, true, dmg);
      else window.jellyCue?.play('shark');
      applyDamage(dmg);
      checkRebound(center.x, center.y);
      recordRunHit('鲨鱼', dmg);
      if (game.defending && hasCombo('guard') && params.progressEnabled) {
        game.runPearlShield += 2;
        progress.pearls += 2;
        game.stats.earned += 2;
        saveProgress();
        spawnHealEffects(center.x, center.y - 65, 2);
      }
      if (!exited && dmg > 0) game.bosses.splice(i, 1);
      if (!game.defending) {
        game.flashUntil = nowMs + 260;
        game.jellyFlashUntil = nowMs + 700;
        spawnBossHitEffects(center.x, center.y, dmg);
      }
      if (game.points <= 0) {
        settleGame();
        // 同小鱼分支：GAME OVER 当帧立即收工，剩余鲨鱼/章鱼/回血猫本帧不再结算
        updateGameHud();
        return;
      }
    }
  }

  // 章鱼碰撞后，水母会停在原地。
  const ctrlTarget = Math.max(0, Math.round(params.controlCount));
  game.controlTimer -= dt;
  if (game.controlTimer <= 0 && game.controllers.length < ctrlTarget) {
    const c = makeController();
    if (opening) {
      c.x = opening.x;
      c.y = c.baseY = opening.octopusY;
      c.phase = 0;
    }
    game.controllers.push(c);
    game.controlTimer = 2 + Math.random() * 2;   // 下一只的补充间隔，维持同屏数量
  }
  for (let i = game.controllers.length - 1; i >= 0; i--) {
    const c = game.controllers[i];
    c.x -= c.speed * dt * speedMul;
    c.phase += dt * c.bobSpeed;
    c.y = clampY(c.baseY + Math.sin(c.phase) * c.bobAmp * 0.35, h, c.drawH);
    if (c.x < -c.drawW) {
      game.controllers.splice(i, 1);
      game.controlTimer = 2 + Math.random() * 2;
      continue;
    }
    const fr = c.drawW * 0.32;
    if (isInHitBowl(center, c.x, c.y, fr)) {
      if (nowMs < game.controlUntil) {
        game.controllers.splice(i, 1);
        continue;
      }
      if (tryDodge(nowMs)) {   // 闪避成功：不被定身，章鱼掠过
        game.controllers.splice(i, 1);
        game.controlTimer = 2 + Math.random() * 2;
        continue;
      }
      game.frozenFollowX = smoothFollowX;
      game.frozenFollowY = smoothFollowY;
      if (inputMode === 'keyboard') {
        targetFollowX = game.frozenFollowX;
        targetFollowY = game.frozenFollowY;
      }
      game.controlUntil = nowMs + params.controlSeconds * 1000;
      window.jellyCue?.play("freeze");
      spawnControlEffects(center.x, center.y);
      game.controllers.splice(i, 1);
      game.controlTimer = 2 + Math.random() * 2;
    }
  }

  // 回血猫：本关固定总数、按时间轴均匀投放。
  //   ① 先按计划投放：到点才从右侧入场（入场延迟期间不生成）。
  //   ② 游出左边界 = 离场，从数组移除（不再补位）。
  //   ③ 被吃掉 = 消耗，从数组移除（不再补位）→ 单局珍珠产出有硬上限。
  while (game.catSpawnIndex < game.catSpawnPlan.length) {
    const plan = game.catSpawnPlan[game.catSpawnIndex];
    const elapsed = params.gameDuration - game.timeLeft;
    if (elapsed < plan.t) break;
    game.catSpawnIndex++;
    const f = makeHealFlower();
    f.speed = plan.speed;
    f.baseY = plan.baseY;
    f.y = plan.baseY;
    f.bobAmp = plan.bobAmp;
    f.bobSpeed = plan.bobSpeed;
    f.phase = plan.phase;
    f.drawW = plan.drawW;
    f.drawH = plan.drawH;
    f.img = plan.img;
    f.x = asciiCanvas.width + f.drawW;
    addHealCat(f);
  }
  for (let i = game.healFlowers.length - 1; i >= 0; i--) {
    const fl = game.healFlowers[i];
    fl.x -= fl.speed * dt * speedMul;
    fl.y = clampY(fl.baseY + Math.sin(nowMs * 0.001 * fl.bobSpeed + fl.phase) * fl.bobAmp * 0.35, h, fl.drawH);
    if (fl.x < -fl.drawW) { game.healFlowers.splice(i, 1); continue; }   // 离场：不再补位

    const fr = fl.drawW * 0.36;
    const dx = fl.x - center.x;
    const dy = fl.y - center.y;
    if (Math.hypot(dx, dy) < center.r + fr) {
      // 满血判定必须在回血前：AP 已达当前上限（含生命彩蛋剩余额度）视为满血
      const wasFull = game.points >= effectiveMaxPoints() - 1e-6;
      game.stats.cats++;
      if (wasFull) game.stats.fullCats++;
      if (game.goldCatCharge < GOLD_CAT_TARGET && hasCombo('goldenCat')) game.goldCatCharge++;
      const multiplier = fl.golden ? 2 : 1;
      const extraLife = wasFull && game.difficulty === params.difficultyMax - 1;
      if (extraLife) { game.catPoints++; game.points++; }
      // 回血：AP 同步 +flowerBonus（不超过当前关卡的回血上限）
      const restored = wasFull ? 0 : Math.min(effectiveMaxPoints() - game.points, params.flowerBonus * multiplier);
      game.points += restored;
      game.healFlashUntil = nowMs + 400;
      // 吃之前已满血才给珍珠，补满血的这只只回血。
      let pearlGain = 0;
      if (wasFull && params.progressEnabled) {
        pearlGain = catPearls(game.difficulty) * multiplier;
        progress.pearls += pearlGain;
        game.runPearlCat += pearlGain;   // 局内吃猫珍珠单独记账，结算框要拆分显示
        game.stats.earned += pearlGain;
        saveProgress();
      }
      if(pearlGain || !wasFull) window.jellyCue?.play(pearlGain ? "pearl" : "heal");
      spawnHealEffects(fl.x, fl.y, pearlGain, extraLife, restored, fl.golden);   // 爱心放大 + AP+/珍珠奖励飘字
      game.healFlowers.splice(i, 1);   // 吃到即消耗：不再补位（单局珍珠产出有上限）
    }
  }
  updateGameHud();
}

// 结算水母：框上方画一只像素/ASCII 风格水母（独立于 ASCII 管线，不动游戏里的水母）
// 胜利=粉色开心（星星闪光、上跳狂挥）；失败=蓝色悲伤流泪（下沉、泪滴、雨滴）
function drawResultJellyfish(nowMs) {
  // 开始框期间画粉色开心水母（won=true）；结算期按胜负；游戏中不画
  if (!game.over || game.finaleActive || game.levelIntroOpen || game.runSummaryOpen || game.rewardOpen) return;
  const won = game.won;
  const w = asciiCanvas.width, h = asciiCanvas.height;
  const t = Math.max(0, (nowMs - game.winStart) / 1000);
  // 根据结算框的实际位置给动画留出空间，换行或滚动时也不挡住水母。
  const panelTop = goTitleEl.parentElement.getBoundingClientRect().top;
  if (panelTop < 60) return;
  const cell = Math.max(2, Math.min(7, Math.floor((panelTop - 30) / 21), Math.round(Math.min(w, h) / 118)));
  const px = (n) => Math.round(n * cell);           // 网格坐标 → 像素坐标

  // 胜利活泼上跳左右摆；失败缓慢下沉、轻摆
  const cx = w / 2 + Math.sin(t * (won ? 1.1 : 0.7)) * Math.min(won ? 28 : 14, w * 0.03);
  const cy = panelTop - cell * 11 - 14 + (won
    ? Math.sin(t * 1.9) * 8
    : Math.sin(t * 0.9) * 4 + (1 - Math.exp(-t * 0.4)) * 5);
  const tilt = won ? Math.sin(t * 1.9) * 0.08 : Math.sin(t * 0.8) * 0.05;

  const C = won
    ? { edge: '#c94f87', fill: '#f6a8c6', light: '#ffd3e4', shine: '#fff4f9',
        eye: '#b02a5e', spark: '#ffffff', blush: '#f076a4', mouth: '#b02a5e',
        bubble: 'rgba(244,118,164,0.7)' }
    : { edge: '#2a4d8f', fill: '#5b8def', light: '#a9c5f5', shine: '#eaf1ff',
        eye: '#16336e', spark: '#dceaff', blush: '#8aa7e8', mouth: '#16336e',
        bubble: 'rgba(110,160,240,0.6)' };

  const block = (gx, gy, color, cw, ch) => {
    asciiCtx.fillStyle = color;
    asciiCtx.fillRect(px(gx), px(gy), px(cw || 1), px(ch || 1));
  };

  asciiCtx.save();
  asciiCtx.translate(Math.round(cx), Math.round(cy));
  asciiCtx.rotate(tilt);

  // 像素泡泡：方块描边，绕转 + 上浮
  asciiCtx.lineWidth = Math.max(2, cell * 0.5);
  asciiCtx.strokeStyle = C.bubble;
  for (let b = 0; b < 6; b++) {
    const a = b / 6 * Math.PI * 2 + t * (won ? 0.35 : 0.2);
    const bx = px(Math.cos(a) * 11);
    const by = px(Math.sin(a) * 7) - ((t * (won ? 16 : 8) + b * 22) % 90);
    const s = px(1 + (b % 2));
    asciiCtx.strokeRect(bx, by, s, s);
  }

  // 触须：胜利狂挥；失败无力下垂、缓慢摆动
  const roots = [-6, -3, 0, 3, 6];
  for (let i = 0; i < roots.length; i++) {
    for (let seg = 0; seg < 9; seg++) {
      const gy = 1 + seg;
      const off = won
        ? Math.round(Math.sin(t * 4.4 + i * 1.4 + seg * 0.55) * (0.5 + seg * 0.25))
        : Math.round(Math.sin(t * 1.2 + i * 0.8 + seg * 0.35) * (0.15 + seg * 0.12));
      block(roots[i] + off, gy, seg % 3 === 0 ? C.light : C.fill, 2, 1);
    }
  }

  // 伞盖：像素半圆，描边 + 填充 + 左上白色高光块
  for (let gx = -9; gx <= 9; gx++) {
    for (let gy = -9; gy <= 0; gy++) {
      const nx = gx / 9.2, ny = gy / 8.6;
      const d = nx * nx + ny * ny;
      if (d > 1) continue;
      let color = (gy === 0 || d > 0.76) ? C.edge : C.fill;
      if (gx >= -5 && gx <= -2 && gy >= -8 && gy <= -6) color = C.shine;
      else if (gx === -6 && gy >= -7 && gy <= -5) color = C.light;
      block(gx, gy, color, 1, 1);
    }
  }

  // 腮红
  block(-7, -3, C.blush, 2, 1);
  block(6, -3, C.blush, 2, 1);

  // 眉毛：失败时皱成"八"字（内高外低）表示悲伤
  if (!won) {
    block(-5, -7, C.eye, 2, 1); block(-6, -6, C.eye, 1, 1);
    block(2, -7, C.eye, 2, 1);  block(4, -6, C.eye, 1, 1);
  }

  // 眼睛（胜利眨眼；失败含泪不眨）+ 白色高光点
  const blink = won && (t % 3.6) > 3.42;
  for (const ex of [-4, 3]) {
    if (blink) {
      block(ex - 1, -4, C.eye, 2, 1);
    } else {
      block(ex - 1, -5, C.eye, 2, 2);
      if (won) block(ex - 1, -5, C.spark, 1, 1);
    }
  }

  // 眼泪：失败时从眼睛下方周期性地流下（竖条泪滴 + 末端亮点）
  if (!won) {
    const drip = (t * 1.1) % 3;
    for (const ex of [-4, 3]) {
      const len = 2 + Math.floor(drip);
      for (let d = 0; d < len; d++) block(ex - 1, -3 + d, C.spark, 1, 1);
      block(ex - 1, -3 + len, C.light, 1, 1);
    }
  }

  // 嘴：胜利上扬微笑；失败下撇悲伤嘴
  if (won) {
    block(-2, -2, C.mouth, 1, 1);
    block(2, -2, C.mouth, 1, 1);
    block(-1, -1, C.mouth, 3, 1);
  } else {
    block(-2, -1, C.mouth, 1, 1);
    block(2, -1, C.mouth, 1, 1);
    block(-1, -2, C.mouth, 3, 1);
  }

  // 胜利星星闪光；失败飘落雨滴（忧郁氛围）
  if (won) {
    for (let k = 0; k < 3; k++) {
      const a = t * 0.6 + k * 2.1;
      const sx = Math.round(Math.cos(a) * 13), sy = Math.round(Math.sin(a) * 8);
      block(sx, sy, C.spark, 1, 1);
      block(sx - 1, sy, C.light, 1, 1);
      block(sx + 1, sy, C.light, 1, 1);
      block(sx, sy - 1, C.light, 1, 1);
      block(sx, sy + 1, C.light, 1, 1);
    }
  } else {
    for (let k = 0; k < 4; k++) {
      const dx = Math.round(Math.sin(k * 2.3 + t * 0.5) * 12);
      const dy = ((t * 10 + k * 17) % 40) - 20;
      block(dx, dy, C.light, 1, 1);
    }
  }

  asciiCtx.restore();
}

// Cache only the outline. All cats draw the same unfiltered image over it.
const CAT_RIM_PAD = 6;
let goldenCatRim;
function makeGoldenCatRim(img) {
  const w = 108, h = Math.round(w * img.naturalHeight / img.naturalWidth);
  const rim = document.createElement('canvas');
  rim.width = w;
  rim.height = h;
  const mask = rim.getContext('2d');
  mask.drawImage(img, 0, 0, w, h);
  mask.globalCompositeOperation = 'source-in';
  mask.fillStyle = '#ffda46';
  mask.fillRect(0, 0, w, h);
  const sprite = document.createElement('canvas');
  const pad = CAT_RIM_PAD;
  sprite.width = w + 2 * pad;
  sprite.height = h + 2 * pad;
  const ctx = sprite.getContext('2d');
  function stamp(radius) {
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8;
      ctx.drawImage(rim, pad + Math.round(radius * Math.cos(a)), pad + Math.round(radius * Math.sin(a)));
    }
  }
  stamp(pad);
  // Leave the antialiased fur edge clear too. No colored shadow behind the cat.
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(rim, pad, pad);
  stamp(2);
  return sprite;
}
function drawGoldenCatEffects(cat, nowMs) {
  if (!goldenCatRim) goldenCatRim = makeGoldenCatRim(cat.img);
  const ctx = asciiCtx, sprite = goldenCatRim;
  const w = cat.drawW * sprite.width / (sprite.width - 2 * CAT_RIM_PAD);
  const h = cat.drawH * sprite.height / (sprite.height - 2 * CAT_RIM_PAD);
  const t = nowMs * 0.001 + cat.phase;
  ctx.save();
  ctx.translate(cat.x, cat.y);
  ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
  for (let i = 0; i < 7; i++) {
    const a = i * Math.PI * 2 / 7 + t * 0.42;
    const sparkle = (1 + Math.sin(t * 5 + i * 2.4)) * 0.5;
    const x = Math.round(Math.cos(a) * w * 0.62);
    const y = Math.round(Math.sin(a) * h * 0.59);
    const size = 1 + Math.round(4 * sparkle);
    ctx.globalAlpha = 0.35 + sparkle * 0.65;
    ctx.fillStyle = '#ffd443';
    ctx.fillRect(x - size, y - 1, 2 * size, 2);
    ctx.fillRect(x - 1, y - size, 2, 2 * size);
    ctx.fillStyle = '#fffde0';
    ctx.fillRect(x - 1, y - 1, 2, 2);
  }
  ctx.restore();
}

// 只放大护盾外观，伞帽呼吸和盾线回弹都不改变受击半径。
function guardRadius(c) {
  return c.r * 1.24;
}

// 只在技能生效时显示短计时条。金刚优先，结束后仍在举盾就切回粉色。
function drawAbilityTimers(nowMs) {
  if (introIsActive()) return;
  const invulnerable = nowMs < game.diamondUntil;
  const guarding = game.defending && nowMs < game.defenseUntil;
  const cooling = !invulnerable && nowMs < game.diamondReadyAt;
  const frozen = nowMs < game.controlUntil;
  const thawed = !frozen && game.controlUntil > 0 && nowMs - game.controlUntil < 750;
  const showNotice = nowMs < diamondNoticeUntil;
  const notice = showNotice && !diamondStacks() ? '需金刚水母卡'
    : showNotice && cooling ? '冷却 ' + (Math.ceil((game.diamondReadyAt - nowMs) / 100) / 10).toFixed(1) + 's'
    : !mouseDefenseArmed && !guarding && !invulnerable ? '松开左键' : '';
  if (!invulnerable && !guarding && !frozen && !thawed && !notice) return;

  const c = jellyScreenCenter(params.jellyScale);
  const x = Math.round(c.x);
  const ctx = asciiCtx;
  const top = Math.round(c.y - (guarding && !invulnerable ? guardRadius(c) : c.r));
  const direction = top < (frozen || thawed ? 128 : 106) ? 1 : -1;
  const edge = direction < 0 ? top : Math.round(c.y);
  let cy = edge + direction * 20;
  ctx.save();
  if (invulnerable || guarding) {
    const remaining = invulnerable ? (game.diamondUntil - nowMs) / (game.diamondSec * 1000)
      : (game.defenseUntil - nowMs) / (params.defenseDuration * 1000);
    const width = Math.min(40, 2 * Math.round(c.r * .4));
    const y = edge + direction * (invulnerable ? 10 : 16);
    ctx.fillStyle = '#17263b';
    ctx.fillRect(x - width / 2, y, width, 3);
    ctx.fillStyle = invulnerable ? '#f4c75f' : '#ff87bf';
    ctx.fillRect(x - width / 2, y, Math.ceil(width * Math.min(1, remaining)), 3);
    cy += direction * 10;
  }
  function label(text, color) {
    ctx.font = 'bold 14px "Jelly Pixel", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const width = Math.ceil(ctx.measureText(text).width) + 16;
    const cx = Math.max(width / 2, Math.min(x, asciiCanvas.width - width / 2));
    ctx.fillStyle = '#07112ced';
    ctx.fillRect(cx - width / 2, cy - 12, width, 23);
    ctx.fillStyle = color;
    ctx.fillText(text, cx, cy);
    cy += direction * 26;
  }
  if (notice) label(notice, '#fff4d5');
  if (frozen || thawed) {
    label(frozen ? '❄ ' + (Math.ceil((game.controlUntil - nowMs) / 100) / 10).toFixed(1) + 's' : '解冻',
      frozen ? '#93dfff' : '#88ffdd');
  }
  ctx.restore();
}

const reducedGuardMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// 三段盾线从左至右。只记录结算过的防御碰撞，闪避和金刚免伤不会触发。
function hitGuard(c, enemy, nowMs, shark, damage) {
  const dx = enemy.x - c.x, dy = Math.max(0, c.y - enemy.y);
  game.guardHitAt = nowMs;
  game.guardHitSegment = Math.abs(dx) <= dy / Math.sqrt(3) ? 1 : dx < 0 ? 0 : 2;
  game.guardHitPower = shark ? 1.25 : 1;
  window.jellyCue?.play('shield', shark ? .83 : 1, shark ? 1 : .88);

  // 盾线负责反馈，扣血数避开盾顶和计时条。靠近水面时改向下飘。
  const top = c.y - guardRadius(c);
  const above = top > 140;
  const y = above ? top - 37 : c.y + 37;
  const vy = above ? -.065 : .065;
  for (const e of game.healEffects) {
    if (e.defended && Math.abs(e.x - c.x) < 65 && Math.abs(e.y + e.vy * (nowMs - e.born) - y) < 20) {
      e.y += above ? -20 : 20;
    }
  }
  game.healEffects.push({
    kind: damage ? 'damageText' : 'diamondText', defended: true,
    x: c.x, y, vy, born: nowMs, life: 620,
    label: damage ? 'AP-' + Math.round(damage) : '弹性护盾 · 格挡'
  });
}

// 举盾向外弹，命中先内凹再反弹。使用战斗时钟计算衰减，不移动水母和真实受击区。
function drawGuard(c, nowMs) {
  const hit = game.guardHitAt > 0;
  const start = hit ? game.guardHitAt : game.defenseUntil - params.defenseDuration * 1000;
  const age = Math.max(0, nowMs - start);
  const amplitude = Math.min(9, c.r * .14) * (hit ? -game.guardHitPower : 1);
  const wave = reducedGuardMotion.matches || age >= 540 ? 0
    : amplitude * Math.sin(age * Math.PI / 90) * Math.exp(-age / 200) * 1.22;
  const third = Math.PI / 3;
  const radius = guardRadius(c);
  asciiCtx.setLineDash([]);
  for (let i = 0; i < 3; i++) {
    const offset = hit && i !== game.guardHitSegment ? wave * .38 : wave;
    // 受击时只压缩部分间隙，靠墙时让贴边的一段停在画面内。
    const room = i === 0 ? c.x : i === 2 ? asciiCanvas.width - c.x : Infinity;
    const segmentRadius = Math.min(radius + (offset < 0 ? offset * .5 : offset), Math.max(1, room - 2.5));
    const angle = Math.PI + i * third;
    asciiCtx.strokeStyle = '#ff9bc9';
    asciiCtx.lineWidth = 3 + Math.abs(offset) * .15;
    asciiCtx.beginPath();
    asciiCtx.arc(c.x, c.y, segmentRadius, angle + .07, angle + third - .07);
    asciiCtx.stroke();
  }
}

// 虚线始终标示真实受击半圆，触须不参与碰撞。
function drawHitboxOutline(nowMs) {
  if (introIsActive()) return;
  const golden = nowMs < game.diamondUntil;
  const guarding = !golden && game.defending && nowMs < game.defenseUntil;
  if (!params.showHitboxOutline && !guarding) return;
  const c = jellyScreenCenter(params.jellyScale);
  const r = c.r;
  if (!(r > 2)) return;
  asciiCtx.save();
  asciiCtx.setTransform(1, 0, 0, 1, 0, 0);   // 绝对像素坐标，隔离外部变换
  if (params.showHitboxOutline) {
    asciiCtx.strokeStyle = golden ? '#ffde83dc' : 'rgba(255,64,160,0.92)';
    asciiCtx.lineWidth = 1.2;
    asciiCtx.setLineDash([5, 4]);
    asciiCtx.beginPath();
    asciiCtx.arc(c.x, c.y, r, Math.PI, Math.PI * 2);
    asciiCtx.closePath();
    asciiCtx.stroke();
  }
  if (guarding) drawGuard(c, nowMs);
  asciiCtx.restore();
}

function drawFishLayer(nowMs) {
  // 结算后鱼/猫冻结不再绘制；开始框期间（尚未开始）也不绘制游戏内目标，避免与四周装饰重复
  if (game.started && !game.over) {
  if (eventActive('current')) drawCurrentWaves(asciiCtx, game.seaEvent, asciiCanvas.width, asciiCanvas.height);
  drawRangeBox(nowMs, params.jellyScale);   // 黄色闪动虚线范围提示（仅 LV7～LV9）
  drawHitboxOutline(nowMs);
  asciiCtx.save();
  for (const f of game.fish) {
    if (f.img.complete && f.img.naturalWidth) drawFish(asciiCtx, f);
  }
  for (const b of game.bosses) {
    const frame = bossFrameAt(b, nowMs);
    if (!frame) continue;
    asciiCtx.drawImage(frame.img, frame.x, 0, frame.width, bossHeight,
      b.x - b.drawW / 2, b.y - b.drawH / 2, b.drawW * frame.width / bossWidth, b.drawH);
  }
  // 定身章鱼
  for (const c of game.controllers) {
    const yy = c.y;   // y 已在 updateGame 里围绕专属带摆动
    if (c.img.complete && c.img.naturalWidth) {
      asciiCtx.drawImage(c.img, c.x - c.drawW / 2, yy - c.drawH / 2, c.drawW, c.drawH);
    }
  }
  // 回血猫
  for (const fl of game.healFlowers) {
    const yy = fl.y;   // y 已在 updateGame 里围绕专属带摆动
    if (fl.img.complete && fl.img.naturalWidth) {
      if (fl.golden) drawGoldenCatEffects(fl, nowMs);
      asciiCtx.drawImage(fl.img, fl.x - fl.drawW / 2, yy - fl.drawH / 2, fl.drawW, fl.drawH);
    }
  }
  asciiCtx.restore();
    drawSeaEvent();
  }

  // 爱心 / 骷髅 / 庆祝粒子 / 飘字特效：按存活时间播放、上浮、淡出
  asciiCtx.save();
  asciiCtx.textAlign = 'center';
  asciiCtx.textBaseline = 'middle';
  for (let i = game.healEffects.length - 1; i >= 0; i--) {
    const eff = game.healEffects[i];
    const age = nowMs - eff.born;
    if (age > eff.life) { game.healEffects.splice(i, 1); continue; }
    if (age < 0) continue;                 // 分批落下：尚未到登场时间的粒子先跳过
    const t = age / eff.life;             // 0..1
    // 开场气泡：一路上升保持清晰，接近伞帽（t>0.65）才淡出；其他粒子沿用后段加速淡出
    const alpha = eff.wobbleAmp
      ? (t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35)
      : 1 - Math.pow(t, 2);
    // 开场气泡带 wobbleAmp：左右摇摆着上升，营造"咕噜咕噜"冒泡感（移动尾迹无此字段，不受影响）
    const wobble = eff.wobbleAmp ? Math.sin(age * 0.006 + (eff.wobblePhase || 0)) * eff.wobbleAmp : 0;
    const px = eff.x + (eff.vx || 0) * age + wobble;
    const py = eff.y + (eff.vy || 0) * age;

    asciiCtx.globalAlpha = alpha;
    if (eff.kind === 'heart') {
      // 加血爱心：从小弹到 1.4 倍再回落
      const pop = t < 0.35 ? (t / 0.35) * 1.5 : 1.5 - ((t - 0.35) / 0.65) * 0.6;
      const size = Math.round(20 * pop);
      asciiCtx.font = `${size}px "Jelly Pixel", monospace`;
      asciiCtx.fillStyle = eff.hue;
      asciiCtx.shadowColor = eff.hue;
      asciiCtx.shadowBlur = 12;
      asciiCtx.fillText('♥', px, py);
    } else if (eff.kind === 'skull') {
      // 掉血：单个白色骷髅头从碰撞点快速放大再微微回落，随后淡出
      const pop = t < 0.3 ? 0.5 + (t / 0.3) * 0.9 : 1.4 - ((t - 0.3) / 0.7) * 0.25;
      const s = Math.max(1, Math.round(16 * pop));
      asciiCtx.save();
      asciiCtx.translate(px, py);
      asciiCtx.fillStyle = '#ffffff';
      asciiCtx.shadowColor = 'rgba(255,255,255,0.85)';
      asciiCtx.shadowBlur = 14;
      // 颅骨（上半圆 + 下颌线）
      asciiCtx.beginPath();
      asciiCtx.arc(0, -s * 0.15, s, Math.PI, 0);
      asciiCtx.lineTo(s, s * 0.35);
      asciiCtx.lineTo(-s, s * 0.35);
      asciiCtx.closePath();
      asciiCtx.fill();
      // 下颌
      asciiCtx.beginPath();
      asciiCtx.rect(-s * 0.58, s * 0.35, s * 1.16, s * 0.5);
      asciiCtx.fill();
      // 眼窝 + 鼻孔（挖成背景深色）
      asciiCtx.shadowBlur = 0;
      asciiCtx.fillStyle = '#050810';
      asciiCtx.beginPath();
      asciiCtx.arc(-s * 0.4, -s * 0.15, s * 0.26, 0, Math.PI * 2);
      asciiCtx.fill();
      asciiCtx.beginPath();
      asciiCtx.arc(s * 0.4, -s * 0.15, s * 0.26, 0, Math.PI * 2);
      asciiCtx.fill();
      asciiCtx.beginPath();
      asciiCtx.moveTo(0, s * 0.06);
      asciiCtx.lineTo(-s * 0.13, s * 0.3);
      asciiCtx.lineTo(s * 0.13, s * 0.3);
      asciiCtx.closePath();
      asciiCtx.fill();
      // 牙缝
      asciiCtx.strokeStyle = '#050810';
      asciiCtx.lineWidth = Math.max(1, s * 0.06);
      for (let k = -1; k <= 1; k++) {
        asciiCtx.beginPath();
        asciiCtx.moveTo(k * s * 0.3, s * 0.35);
        asciiCtx.lineTo(k * s * 0.3, s * 0.85);
        asciiCtx.stroke();
      }
      asciiCtx.restore();
    } else if (eff.kind === 'text' || eff.kind === 'damageText') {
      // 加血/掉血飘字：举盾减伤后的掉字用荧光粉，普通掉血灰色
      const isDamage = eff.kind === 'damageText';
      const defended = !!eff.defended;
      const size = defended ? 16 : Math.round(20 + t * 8);
      asciiCtx.font = `${size}px "Jelly Pixel", monospace`;
      asciiCtx.shadowColor = (isDamage && !defended) ? 'rgba(120,120,120,0.8)' : 'rgba(255,64,160,0.9)';
      asciiCtx.shadowBlur = defended ? 4 : 14;
      asciiCtx.lineWidth = 3;
      asciiCtx.strokeStyle = '#000';
      asciiCtx.strokeText(eff.label, px, py);
      if (isDamage && !defended) {
        const gr = Math.round(210 - 90 * t);
        asciiCtx.fillStyle = `rgb(${gr},${gr},${gr})`;
      } else {
        asciiCtx.fillStyle = '#ff40a0';
      }
      asciiCtx.fillText(eff.label, px, py);
    } else if (eff.kind === 'diamondText') {
      // 金刚模式飘字：荧光黄加粗，与粉色飘字明确区分
      const size = Math.round(20 + t * 8);
      asciiCtx.font = `${size}px "Jelly Pixel", monospace`;
      asciiCtx.shadowColor = 'rgba(255,212,94,0.95)';
      asciiCtx.shadowBlur = 16;
      asciiCtx.lineWidth = 3;
      asciiCtx.strokeStyle = '#000';
      asciiCtx.strokeText(eff.label, px, py);
      asciiCtx.fillStyle = '#ffd45e';
      asciiCtx.fillText(eff.label, px, py);
    } else if (eff.kind === 'pearlIcon') {
      // 满血吃猫：爆出的像素珍珠（白珠体 + 荧光粉高光 + 淡蓝反光），放大弹入后上浮
      const pop = t < 0.28 ? 0.4 + (t / 0.28) * 0.85 : 1.25 - ((t - 0.28) / 0.72) * 0.4;
      const s = Math.max(2, (eff.size || 12) * pop);
      asciiCtx.save();
      asciiCtx.translate(px, py);
      asciiCtx.shadowColor = 'rgba(255,64,160,0.85)';
      asciiCtx.shadowBlur = 14;
      // 珠体
      asciiCtx.fillStyle = '#ffffff';
      asciiCtx.beginPath();
      asciiCtx.arc(0, 0, s * 0.5, 0, Math.PI * 2);
      asciiCtx.fill();
      // 淡蓝反光（底部）
      asciiCtx.shadowBlur = 0;
      asciiCtx.fillStyle = '#bfe9ff';
      asciiCtx.beginPath();
      asciiCtx.arc(s * 0.13, s * 0.16, s * 0.26, 0, Math.PI * 2);
      asciiCtx.fill();
      // 荧光粉高光（左上）
      asciiCtx.fillStyle = '#ff40a0';
      asciiCtx.beginPath();
      asciiCtx.arc(-s * 0.15, -s * 0.16, s * 0.15, 0, Math.PI * 2);
      asciiCtx.fill();
      asciiCtx.fillStyle = '#ffffff';
      asciiCtx.beginPath();
      asciiCtx.arc(-s * 0.19, -s * 0.2, s * 0.06, 0, Math.PI * 2);
      asciiCtx.fill();
      asciiCtx.restore();
    } else if (eff.kind === 'pearlText') {
      // 满血吃猫珍珠奖励飘字：白色加粗 + 黑描边 + 放大弹入
      const pop = t < 0.18 ? 0.6 + (t / 0.18) * 0.55 : 1.15 - ((t - 0.18) / 0.82) * 0.2;
      const size = Math.round(18 * pop);
      asciiCtx.save();
      asciiCtx.translate(px, py);
      asciiCtx.font = `700 ${size}px "Press Start 2P", "Jelly Pixel", monospace`;
      asciiCtx.lineWidth = 4;
      asciiCtx.strokeStyle = '#000';
      asciiCtx.shadowColor = eff.golden ? '#ff9c00' : 'rgba(255,255,255,0.85)';
      asciiCtx.shadowBlur = 18;
      asciiCtx.strokeText(eff.label, 0, 0);
      asciiCtx.fillStyle = eff.golden ? '#ffe572' : '#ffffff';
      asciiCtx.fillText(eff.label, 0, 0);
      asciiCtx.restore();
    } else if (eff.kind === 'bigSnow') {
      // 章鱼定身：像素风六瓣雪花盖在水母上，固定大小出现 1 秒后淡出
      // 半径 39（原 78 的 50%）；全部由 4px 方块拼成，无抗锯齿线条
      const R = eff.r || 39;
      const UNIT = 4;                          // 像素方块边长
      const put = (gx, gy, color) => {         // gx/gy 为方块网格坐标
        asciiCtx.fillStyle = color;
        asciiCtx.fillRect(Math.round(gx) * UNIT, Math.round(gy) * UNIT, UNIT, UNIT);
      };
      asciiCtx.save();
      asciiCtx.translate(px, py);
      asciiCtx.rotate(age * 0.0004);           // 极缓慢自转（整体旋转，方块仍保持像素颗粒）
      asciiCtx.shadowColor = 'rgba(120,205,255,0.85)';
      asciiCtx.shadowBlur = 8;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const ux = Math.cos(a), uy = Math.sin(a);
        // 主枝：沿方向逐格铺方块
        const steps = Math.floor(R / UNIT);
        for (let s = 0; s <= steps; s++) {
          const d = s * UNIT;
          put(ux * d / UNIT, uy * d / UNIT, '#eaf6ff');
        }
        // 每条主枝上两对分叉（像素台阶）
        for (const frac of [0.45, 0.72]) {
          const bx = ux * R * frac, by = uy * R * frac;
          const bl = R * (frac === 0.45 ? 0.28 : 0.2);
          for (const sgn of [-1, 1]) {
            const ba = a + sgn * 0.7;
            const bs = Math.floor(bl / UNIT);
            for (let s = 0; s <= bs; s++) {
              const d = s * UNIT;
              put((bx + Math.cos(ba) * d) / UNIT, (by + Math.sin(ba) * d) / UNIT, '#cfeaff');
            }
          }
        }
      }
      // 中心亮核：3x3 方块
      asciiCtx.shadowBlur = 10;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        put(ox, oy, '#ffffff');
      }
      asciiCtx.restore();
    } else if (eff.kind === 'bloodDrop') {
      // 撞 boss：大红色血滴，弹入放大后缓缓上浮淡出
      const pop = t < 0.22 ? 0.4 + (t / 0.22) * 0.9 : 1.3 - ((t - 0.22) / 0.78) * 0.35;
      const s = Math.max(2, 30 * pop);
      asciiCtx.save();
      asciiCtx.translate(px, py);
      const grad = asciiCtx.createLinearGradient(0, -s, 0, s * 1.2);
      grad.addColorStop(0, '#ff6b6b');
      grad.addColorStop(0.5, '#ff1f35');
      grad.addColorStop(1, '#a30012');
      asciiCtx.fillStyle = grad;
      asciiCtx.shadowColor = 'rgba(255,30,50,0.9)';
      asciiCtx.shadowBlur = 22;
      // 水滴形：尖端朝上、下缘圆弧
      asciiCtx.beginPath();
      asciiCtx.moveTo(0, -s * 1.25);
      asciiCtx.bezierCurveTo(s * 0.35, -s * 0.55, s * 1.0, -s * 0.05, s, s * 0.35);
      asciiCtx.arc(0, s * 0.35, s, 0, Math.PI);
      asciiCtx.bezierCurveTo(-s, -s * 0.05, -s * 0.35, -s * 0.55, 0, -s * 1.25);
      asciiCtx.closePath();
      asciiCtx.fill();
      // 高光
      asciiCtx.shadowBlur = 0;
      asciiCtx.fillStyle = 'rgba(255,255,255,0.55)';
      asciiCtx.beginPath();
      asciiCtx.ellipse(-s * 0.32, s * 0.18, s * 0.16, s * 0.3, -0.5, 0, Math.PI * 2);
      asciiCtx.fill();
      asciiCtx.restore();
    } else if (eff.kind === 'killingText') {
      // 撞 boss：旁边大字 KILLING！AP-N，红字黑描边 + 辉光，弹入放大
      const pop = t < 0.18 ? 0.5 + (t / 0.18) * 0.75 : 1.25 - ((t - 0.18) / 0.82) * 0.25;
      const size = 26;
      asciiCtx.save();
      asciiCtx.translate(px, py);
      asciiCtx.scale(pop, pop);
      asciiCtx.font = `${size}px "Jelly Pixel", monospace`;
      asciiCtx.lineWidth = 5;
      asciiCtx.strokeStyle = '#000';
      asciiCtx.shadowColor = 'rgba(255,40,60,0.95)';
      asciiCtx.shadowBlur = 18;
      asciiCtx.strokeText(eff.label, 0, 0);
      asciiCtx.fillStyle = '#ff2b3d';
      asciiCtx.fillText(eff.label, 0, 0);
      asciiCtx.restore();
    } else if (eff.kind === 'confetti') {
      // 庆祝彩纸：带旋转的小矩形，从上方飘落
      const sz = eff.size || 6;
      const rot = (eff.rot || 0) + (eff.vr || 0) * age;
      asciiCtx.save();
      asciiCtx.translate(px, py);
      asciiCtx.rotate(rot);
      asciiCtx.fillStyle = eff.color;
      asciiCtx.shadowColor = eff.color;
      asciiCtx.shadowBlur = 6;
      asciiCtx.fillRect(-sz * 0.5, -sz * 0.32, sz, sz * 0.64);
      asciiCtx.restore();
    } else if (eff.kind === 'winStar') {
      // 庆祝星星：弹入放大后淡出
      const pop = t < 0.3 ? (t / 0.3) * 1.3 : 1.3 - ((t - 0.3) / 0.7) * 0.5;
      const size = Math.max(2, Math.round((eff.size || 14) * pop));
      asciiCtx.font = `${size}px "Jelly Pixel", monospace`;
      asciiCtx.fillStyle = eff.color;
      asciiCtx.shadowColor = eff.color;
      asciiCtx.shadowBlur = 12;
      asciiCtx.fillText('✦', px, py);
    } else if (eff.kind === 'bubble') {
      // 移动尾迹 ASCII 符号（♥ ♡ ✦ ♪）：与水母共用同一套 ASCII 配色算法（asciiJellyColor），缓缓上浮淡出。
      // 取偏亮的明暗与居中渐变位置，令颜色落在水母亮部色调上，随黑白/荧光粉/彩色模式自动变化。
      let sizeFactor = 1 + t * 0.15;   // 移动尾迹：上浮时微微变大（保持原样）
      if (eff.wobbleAmp) {
        // 开场气泡：从底部升起时较小，随上升慢慢长大，到接近伞帽淡出前达到约 0.8 倍
        const grow = 0.4 + (1.8 - 0.4) * Math.pow(t, 0.75);  // 持续长大：0.4→1.8（约4.5倍落差），临近伞帽最大最明显
        const bigScale = params.jellyScale * params.introZoom;
        const followScale = Math.max(0.34, Math.min(1, jellyfishGroup.scale.x / bigScale)); // 水母缩小时同步变小
        sizeFactor = grow * followScale;
      }
      const size = Math.max(5, Math.round(eff.r * 3.4 * 1.2 * sizeFactor));
      asciiCtx.font = `${size}px "Jelly Pixel", monospace`;
      asciiCtx.shadowBlur = 0;
      asciiCtx.fillStyle = asciiJellyColor(0.82, 0.45);
      asciiCtx.fillText(eff.ch || '♥', px, py);
    }
  }
  asciiCtx.restore();

  if (game.started && !game.over) drawAbilityTimers(nowMs);

  // 结算水母：胜利粉色开心 / 失败蓝色流泪，画在框上方（盖在彩纸之上，最醒目）
  drawResultJellyfish(nowMs);

  // 被撞瞬间的白闪
  if (nowMs < game.flashUntil) {
    asciiCtx.save();
    asciiCtx.fillStyle = 'rgba(255,255,255,0.10)';
    asciiCtx.fillRect(0, 0, asciiCanvas.width, asciiCanvas.height);
    asciiCtx.restore();
  }
}

// ===== 开局选择移动方式：鼠标 / WASD；左右键技能始终有效 =====
controls.enableRotate = false;
controls.enableZoom = false;
updateGameHud();

function chooseControl(mode) {
  // pointerdown 会比 click 先触发；防止同一次操作在 click 兼容回退中重复选择。
  if (game.started) return;
  if (mode !== 'mouse' && mode !== 'keyboard') return;
  inputMode = mode;
  mouseActive = mode === 'mouse';
  resetMoveKeys();
  leftDetected = false;
  targetFollowX = targetFollowY = lastFollowX = lastFollowY = 0;
  modePromptEl.classList.add('hidden');
  const keyboard = mode === 'keyboard';
  const cn = keyboard ? '键盘控制' : '鼠标控制';
  startSubEl.textContent = cn + (keyboard ? '　/　WASD' : '　/　MOUSE');
  ruleMoveEl.firstElementChild.textContent = keyboard ? '按住 WASD' : '移动鼠标';
  if (startHintEl) startHintEl.textContent = '点击画面或按空格开始';
  updateGameHud();
  // 选择操控方式后只进入 START GAME 开启页；由玩家再次点击确认后才进入第一关。
}

function bindControlChoice(id, mode) {
  const button = document.getElementById(id);
  if (!button) return;
  button.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    chooseControl(mode);
  });
}
bindControlChoice('mp-mouse', 'mouse');
bindControlChoice('mp-keyboard', 'keyboard');
window.__neonControlReady = chooseControl;
if (window.__neonQueuedControl) {
  const queuedMode = window.__neonQueuedControl;
  window.__neonQueuedControl = null;
  chooseControl(queuedMode);
}

gameStartEl.addEventListener('click', () => { if (inputMode) startGame(); });
bindStartReset();          // 开始页「清空存档」按钮（珍珠/解锁是持久资产，需要显式入口）
goAgainEl.addEventListener('click', () => advanceAfterResult(performance.now()));
document.getElementById('li-start').addEventListener('click', (e) => { e.stopPropagation(); closeLevelIntro(performance.now()); });
finConfirmEl.addEventListener('click', endFinale);
qpStayEl.addEventListener('click', (e) => { e.stopPropagation(); stayForReward(); });
qpQuitEl.addEventListener('click', (e) => { e.stopPropagation(); confirmShopExit(); });
if (rsConfirmEl) rsConfirmEl.addEventListener('click', (e) => { e.stopPropagation(); closeRunSummary(performance.now()); });
rrBtnEl.addEventListener('click', (e) => { e.stopPropagation(); rerollReward(); });
if (skBtnEl) skBtnEl.addEventListener('click', (e) => { e.stopPropagation(); finishShopping(performance.now()); });
window.addEventListener('keydown', (e) => {
  if (startHelp.open) return;
  if (!game.started && e.target.closest?.('.start-tools button')) return;
  if (!inputMode) {
    if (e.code === 'Digit1' || e.code === 'Numpad1') chooseControl('mouse');
    else if (e.code === 'Digit2' || e.code === 'Numpad2') chooseControl('keyboard');
    return;
  }
  // 游戏中暂停：空格/回车/Y 继续，其它按键屏蔽（防止暂停期间误操作）
  if (game.paused && !isLuckyShop()) {
    if (e.target === pauseQuitEl && (e.code === 'Enter' || e.code === 'Space')) {
      if (e.repeat) e.preventDefault();
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyY') {
      e.preventDefault();
      closePause(performance.now());
    }
    return;
  }
  // 仅允许激活已聚焦的按钮。全局按键和长按重复输入都不能跳过结算。
  if (game.finaleActive || game.levelIntroOpen || game.runSummaryOpen || (game.over && !game.rewardOpen && !game.quitPromptOpen)) {
    if (e.repeat && (e.code === 'Space' || e.code === 'Enter')) e.preventDefault();
    return;
  }
  // 挂机退出询问：Esc / 1 = 继续选卡，2 = 退出游戏；此时屏蔽其它所有操作
  if (game.quitPromptOpen) {
    if (e.repeat) { e.preventDefault(); return; }
    if (e.code === 'Escape' || e.code === 'Digit1' || e.code === 'Numpad1') stayForReward();
    else if (!e.repeat && (e.code === 'Digit2' || e.code === 'Numpad2')) confirmShopExit();
    return;
  }
  if (game.rewardOpen) {
    if (!comboListEl.hidden) {
      if (e.code === 'Escape') { e.preventDefault(); showCombos(false); comboToggleEl.focus({preventScroll:true}); }
      return;
    }
    if (isLuckyShop() && e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) finishShopping(performance.now());
      return;
    }
    if (!/^(KeyR|KeyS|Digit[1-3]|Numpad[1-3]|ArrowLeft|ArrowRight|Enter|Space)$/.test(e.code)) return;
    e.preventDefault();
    if (shopBusy() || e.repeat) return;
    if (e.code === 'KeyR') { rerollReward(); return; }
    if (e.code === 'KeyS') { finishShopping(performance.now()); return; }
    if (e.code === 'Enter' || e.code === 'Space') {
      if (rewardOverlayEl.contains(e.target) && e.target.matches('button')) { e.target.click(); return; }
      payAndTakeCard(game.rewardCards[game.rewardPick], game.rewardPick);
      return;
    }
    if (e.code.startsWith('Arrow')) {
      const n = game.rewardCards.length, dir = e.code === 'ArrowLeft' ? -1 : 1;
      for (let i = 1; i <= n; i++) {
        const j = (game.rewardPick + n + dir * i) % n;
        if (availableInShop(game.rewardCards[j])) { selectRewardCard(j); break; }
      }
      return;
    }
    const i = Number(e.code.slice(-1)) - 1;
    payAndTakeCard(game.rewardCards[i], i);
    return;
  }
  if (!game.started && (e.code === 'Space' || e.code === 'Enter')) {
    e.preventDefault();
    if (!e.repeat) startGame();
  }
  else if (game.started && !game.over) {
    // 金刚模式已改用鼠标右键触发（2026-12-04 用户定稿）：空格不再触发金刚，避免与暂停键重合误触
    // 暂停：空格 / P / ESC
    if (e.code === 'Space' || e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); openPause(performance.now()); }
  }
});
pauseResumeEl.addEventListener('click', (e) => { e.stopPropagation(); closePause(performance.now()); });
// 暂停窗「退出并重启」：第一次点击进入待确认态，第二次点击才真正整局重启（防误触）
if (pauseQuitEl) {
  pauseQuitEl.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (!game.paused) return;
    if (!pauseQuitArmed) { armPauseQuit(); return; }
    quitFromPause();
  });
}
game.winStart = performance.now();   // 开始框像素水母动画起点
// 目标由 beginSpawnDelay + updateGame 在开场动画结束时统一生成。
updateGameHud();

// ==================== 6. 主循环 ====================
// 清理所有未完成的按键边沿，避免暂停、切页或换关后误触发。
function resetDefense() {
  skillButtons = 0;
  pendingDiamondAt = 0;
  diamondNoticeUntil = 0;
  diamondWasActive = false;
  keyLeftHeld = keyRightHeld = false;
  keyLeftDownAt = keyRightDownAt = 0;
  mouseDefenseArmed = true;
  game.defending = false;
  game.defenseUntil = 0;
  game.guardHitAt = 0;
}
function setDefending(on, nowMs) {
  if (game.defending === on) return;
  game.defending = on;
  game.guardHitAt = 0;
  game.defenseUntil = on ? nowMs + params.defenseDuration * 1000 : 0;
  if (on) {
    diamondNoticeUntil = 0;
    if (nowMs >= game.diamondUntil) window.jellyCue?.play('shield', 1.16, .46);
  }
}
function updateAbilityInput(nowMs) {
  if (!canUseAbilities()) return;
  if (pendingDiamondAt && nowMs >= pendingDiamondAt) {
    // 只消费冷却前最后 85ms 的一次按下，跨长卡顿也不补放。
    if ((skillButtons & 2) && nowMs - pendingDiamondAt < 120) triggerDiamond(nowMs);
    pendingDiamondAt = 0;
  }
  const active = nowMs < game.diamondUntil;
  if (diamondWasActive && !active) window.jellyCue?.play('hover', .7, .32);
  diamondWasActive = active;
}
function defenseAdjustedDamage(base) {
  if (!game.defending) return base;
  const keep = Math.max(0, 1 - params.defenseReduction);
  // 按总减伤比例结算（基础 −40% + 大大防御魔法每层 −5%）；弹性护盾在百分比结算后另行抵扣
  return Math.max(1, Math.round(base * keep));
}
function defensePercent() { return Math.round(params.defenseReduction * 100); }

// 金刚模式（独立主动技能）：鼠标右键触发，方向键 ← → 同按为备用通道。
// 无敌时长 = 层数 × diamondSecPerCard（默认 0.5s/层），并以 diamondMaxSec 为上限（默认 1.0s）→ 1 层 0.5s、2 层 1.0s。
// 免伤结束后开始冷却。
// 触发为边沿事件；按住不会续期，想再用需松开重按。
function diamondStacks() {
  const c = RELIC_POOL.find(x => x.id === 'evade');
  return c ? relicLevel(c) : 0;
}
function diamondDuration() {
  return Math.min(Math.max(0.05, params.diamondMaxSec),
    Math.max(0.05, params.diamondSecPerCard) * diamondStacks());
}
function triggerDiamond(nowMs) {
  if (!canUseAbilities()) return false;
  const sec = diamondDuration();
  if (sec <= 0 || nowMs < game.diamondReadyAt) return false;
  if (nowMs < game.controlUntil && hasCombo('icebreak')) game.controlUntil = nowMs;
  game.diamondSec = sec;
  game.diamondUntil = nowMs + sec * 1000;
  game.diamondReadyAt = game.diamondUntil + params.diamondCooldown * 1000;
  pendingDiamondAt = 0;
  diamondNoticeUntil = 0;
  diamondWasActive = true;
  window.jellyCue?.play('click', 1.4, .65);
  return true;
}

// 商店预览和实战共用当前层数的闪避率。成功时整次碰撞不扣血、不定身。
function dodgePercent() {
  return params.dodgePercent[relicLevel(cardById('dance')) - 1] ?? 0;
}
function tryDodge(nowMs) {
  const chance = dodgePercent() / 100;
  if (!chance || Math.random() >= chance) return false;
  game.stats.dodges++;
  if (hasCombo('ghost')) game.ghostUntil = nowMs + params.ghostSeconds * 1000;
  const sc = jellyScreenCenter(params.jellyScale);
  game.healEffects.push({
    kind: 'text', x: sc.x, y: sc.y - 46, vy: -0.05,
    born: nowMs, life: 900, label: nowMs < game.ghostUntil ? '幽灵水母 · 加速!' : '≋ 闪避! DODGE'
  });
  return true;
}

// 每轮仅抵挡第一次致命伤。生命彩蛋和终关小猫的额外血量不参与百分比计算。
function reboundHealth(base, level) {
  return Math.max(1, Math.round(base * params.reboundPercent[level - 1] / 100));
}
function checkRebound(x, y) {
  const level = progress.relics.rebound || 0;
  if (!level || progress.reboundUsed || game.points > 0) return;
  progress.reboundUsed = true;
  game.points = reboundHealth(params.maxPoints, level);
  if (hasCombo('revive')) {
    game.bonusPoints += 5;
    game.points += 5;
  }
  saveProgress();
  spawnReboundEffects(x, y, game.points);
  updateGameHud();
}

// 反弹特效：青色爱心 + REBOUND 飘字，与回血猫的粉色爱心区分
function spawnReboundEffects(x, y, amount) {
  const nowMs = performance.now();
  for (let i = 0; i < 12; i++) {
    game.healEffects.push({
      kind: 'heart',
      x: x + (Math.random() - 0.5) * 70,
      y: y + (Math.random() - 0.5) * 40,
      vx: (Math.random() - 0.5) * 0.06,
      vy: -0.04 - Math.random() * 0.04,
      born: nowMs,
      life: 1100,
      phase: Math.random() * Math.PI * 2,
      hue: '#40ffe0'
    });
  }
  game.healEffects.push({
    kind: 'text', x, y: y - 30, vy: -0.06, born: nowMs, life: 1400,
    label: 'REBOUND +' + amount
  });
}

const clock = new THREE.Clock();
let lastElapsed = 0;
// Tab 切换后从当前帧继续，后台时间不计入本关。
document.addEventListener('visibilitychange', () => { lastElapsed = clock.getElapsedTime(); });

function animate() {
  requestAnimationFrame(animate);

  if (params.charCellSize !== lastCellSize) {
    lastCellSize = params.charCellSize;
    resizeAsciiViewport();
  }

  const nowMs = performance.now();
  const elapsed = clock.getElapsedTime();
  if (document.hidden) return;
  // 低帧率时按实际耗时推进，长时间挂起后最多补半秒。
  const dt = Math.min(0.5, Math.max(0, elapsed - lastElapsed));
  lastElapsed = elapsed;
  if (isLuckyShop()) return; // 领取或跳过后再恢复本关的位置、计时和输入。
  updateAbilityInput(nowMs);
  // 鼠标举盾到时自动解除
  if (game.defending && nowMs >= game.defenseUntil) {
    setDefending(false, nowMs);
    mouseDefenseArmed = false;   // 必须松开左键重新武装，不能一直按着连盾
  }
  checkRewardIdle(nowMs);   // 选卡挂机超过阈值 → 询问是否退出
  // 过场演出：ROUND 字幕到时收起 + 通关像素动画逐帧绘制
  if (!game.paused && game.roundBannerUntil && nowMs >= game.roundBannerUntil) hideRoundBanner();
  if (game.finaleActive && finConfirmEl.hidden) {
    drawFinale(nowMs);
    if (nowMs - game.finaleStart >= params.finaleMs) finConfirmEl.hidden = false;
  }

  // 固定小尺寸水母：完整显示；开合不再控制大小
  const jellyScale = params.jellyScale;

  // 鼠标位置控制漂浮跟随；开场动画期间保持居中展示
  const introActiveNow = introIsActive();
  const full = jellyFullRange(jellyScale);
  const playing = game.started && !game.over && !introActiveNow;
  const controlled = nowMs < game.controlUntil;
  const introCentered = introActiveNow && game.spawnDelayLeft > params.spawnDelay * 0.5;
  const pointerActive = leftDetected && !introCentered;
  if (!game.paused) {
    if (controlled) {
      smoothFollowX = game.frozenFollowX;
      smoothFollowY = game.frozenFollowY;
      previousPull = currentPull();
      keyHold = 0;
      mousePoint = lastPointer = null;
      pointerOffsetX = pointerOffsetY = 0;
    } else if (playing) {
      updatePlayerMovement(Math.min(dt, 0.05), nowMs, full);
    } else {
      // 仅开场演出与待机保留原来的漂浮追随。
      const idleX = Math.sin(elapsed * 0.45) * 0.035;
      const idleY = Math.cos(elapsed * 0.65) * 0.03;
      const goalFX = introCentered ? idleX : (pointerActive ? targetFollowX : lastFollowX + idleX);
      const goalFY = introCentered ? idleY : (pointerActive ? targetFollowY : lastFollowY + idleY);
      const gap = Math.hypot(goalFX - smoothFollowX, goalFY - smoothFollowY);
      const catchUp = 1 + Math.min(1.6, gap * 1.8);
      const follow = 1 - Math.pow(1 - params.smoothness, Math.max(0.2, dt * 60 * catchUp));
      smoothFollowX += (goalFX - smoothFollowX) * follow;
      smoothFollowY += (goalFY - smoothFollowY) * follow;
    }
  }

  // 侧倾速度按 60fps 归一，避免高刷屏上倾斜角度被放大
  const frameScale = Math.min(3, (1 / 60) / Math.max(dt, 1 / 240));
  velX = controlled ? 0 : (smoothFollowX - prevFollowX) * frameScale;
  velY = controlled ? 0 : (smoothFollowY - prevFollowY) * frameScale;
  if (playing) {
    // 快速甩动只限制视觉倾角和触须拉伸，不用姿态缓动来拖慢移动。
    velX = THREE.MathUtils.clamp(velX, -.026, .026);
    velY = THREE.MathUtils.clamp(velY, -.026, .026);
  }
  prevFollowX = smoothFollowX;
  prevFollowY = smoothFollowY;

  // 1) 水母姿态：开始框显示期间与结算时隐藏 ASCII 水母，改用 2D 像素水母（见 drawResultJellyfish）
  jellyfishGroup.visible = game.started && !game.over;
  if (game.over && game.won) {
    const danceT = Math.max(0, (nowMs - game.winStart) / 1000);
    jellyfishGroup.scale.setScalar(jellyScale * 1.0);                 // 缩到正常大小，确保完整显示
    jellyfishGroup.position.x = Math.sin(danceT * 1.1) * 0.5;        // 左右轻摆（放慢）
    jellyfishGroup.position.y = 2.35 + Math.sin(danceT * 1.9) * 0.18; // 框上方轻柔跳跃（略降低）
    jellyfishGroup.rotation.y += 0.012;                              // 放慢自转
    jellyfishGroup.rotation.z = Math.sin(danceT * 1.9) * 0.18;       // 左右摇摆（放慢）
    jellyfishGroup.rotation.x = Math.sin(danceT * 1.4) * 0.1;        // 点头律动（放慢）
  } else {
    // —— 正常跟随的目标姿态 ——
    const normalScale = jellyScale;
    // 鼠标停止时只保留呼吸和触须动画，伞帽不在光标周围漂移。
    const bobScale = controlled || playing ? 0 : (pointerActive ? 0.25 : 1);
    const selfBobY = Math.sin(elapsed * 1.4) * params.bobAmount * bobScale;
    const selfBobX = Math.cos(elapsed * 0.9) * 0.06 * bobScale;
    // 鼠标与键盘输入都映射到同一泳区，自身浮动也不能越界。
    const rawX = smoothFollowX * full.spanX + selfBobX;
    const normalX = Math.max(full.capMinX, Math.min(full.capMaxX, rawX));
    const ySpan = smoothFollowY >= 0 ? full.spanYHigh : full.spanYLow;
    const rawPosY = full.centerCapY + smoothFollowY * ySpan - 0.72 * jellyScale + selfBobY;
    const normalY = Math.max(full.minY, Math.min(full.maxY, rawPosY));
    const normalRotZ = controlled ? 0 : -velX * 4.5 + Math.sin(elapsed * 1.1) * 0.04;
    const normalRotX = controlled ? 0 : velY * 3.5 + Math.cos(elapsed * 0.9) * 0.03;

    // —— 开场动画：放大到 introZoom 倍、占据画面正中漂浮展示，冒 ASCII 字符泡泡，再缩回 ——
    // 动画结束时，水母已回到左侧起点，右侧的首批生物开始向左游。
    // introW: 0=正常跟随, 1=完全动画姿态。三段：放大进场 → 居中保持 → 缩回交接。
    let introW = 0;
    if (introActiveNow) {
      // 用入场延迟剩余量反推动度，确保动画与元素进场严格同步（掉帧也不会错位）
      const p = Math.min(1, Math.max(0, 1 - game.spawnDelayLeft / params.spawnDelay)); // 0..1
      const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
      const easeInOutCubic = (x) => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
      if (p < 0.28) introW = easeOutCubic(p / 0.28);         // 0→0.28 放大进场
      else if (p < 0.6) introW = 1;                          // 0.28→0.6 居中展示
      else introW = 1 - easeInOutCubic((p - 0.6) / 0.4);     // 0.6→1 缓慢缩回（占比拉长+首尾更缓）
    }

    if (introW > 0.0001) {
      const bigScale = jellyScale * params.introZoom;
      const bigSafe = jellySafeY(bigScale);
      // 居中漂浮：x 轻微左右、y 在放大后的画面中心附近上下浮动
      // 触须很长（放大后垂到下半屏），按伞盖中心对齐会整体偏下，故上抬 introCenterLift*bigScale 让视觉重心居中
      const introX = Math.sin(elapsed * 0.8) * 0.22;
      const introY = bigSafe.center + params.introCenterLift * bigScale + Math.sin(elapsed * 1.5) * 0.28;
      jellyfishGroup.scale.setScalar(normalScale + (bigScale - normalScale) * introW);
      jellyfishGroup.position.x = normalX + (introX - normalX) * introW;
      jellyfishGroup.position.y = normalY + (introY - normalY) * introW;
      // 展示时带一点缓慢摇摆，收尾时归零交回跟随姿态
      jellyfishGroup.rotation.z = normalRotZ * (1 - introW) + Math.sin(elapsed * 0.9) * 0.05 * introW;
      jellyfishGroup.rotation.x = normalRotX * (1 - introW) + Math.cos(elapsed * 0.7) * 0.04 * introW;
      jellyfishGroup.rotation.y += 0.0025 + 0.006 * introW;   // 展示期自转稍快
    } else {
      jellyfishGroup.scale.setScalar(normalScale);
      jellyfishGroup.position.x = normalX;
      jellyfishGroup.position.y = normalY;
      // 移动时带一点顺应方向的倾斜与姿态，更有水中游动感（定身时保持水平不动）
      jellyfishGroup.rotation.z = normalRotZ;
      jellyfishGroup.rotation.x = normalRotX;
      jellyfishGroup.rotation.y += 0.0025;
    }
  }

  // 2) 伞盖呼吸与流畅边缘波浪
  // 真正的钟形张合：呼气时横向收窄、纵向拉高（喷水下行），吸气时舒张压扁；反相脉动。
  // 用 eased 正弦让收紧慢、舒张快一点，更像活的水母而不是机械伸缩。
  const breathRaw = Math.sin(elapsed * params.bellBreathSpeed);
  const breath = Math.sign(breathRaw) * Math.pow(Math.abs(breathRaw), 0.75);
  const bellXZ = 1 - breath * params.bellBreath;            // 横向收缩
  const bellY  = 1 + breath * params.bellBreath * 0.75;     // 纵向拉伸（反相）
  const bPos = bellGeo.getAttribute('position');
  for (let i = 0; i < bPos.count; i++) {
    const ox = bellOrigPos[i * 3];
    const oy = bellOrigPos[i * 3 + 1];
    const oz = bellOrigPos[i * 3 + 2];
    const ang = Math.atan2(oz, ox);
    const rimFactor = Math.max(0, -oy / 1.42);   // 0=伞顶, 1=伞缘
    const ripple = Math.sin(ang * 5 + elapsed * 2.0) * 0.04 * rimFactor;
    // 伞缘随呼吸微微下卷/上收，强化钟形张合的体积感
    const rimCurl = rimFactor * breath * params.bellBreath * 0.45;

    bPos.setXYZ(
      i,
      (ox + Math.cos(ang) * ripple) * bellXZ,
      oy * bellY - rimCurl,
      (oz + Math.sin(ang) * ripple) * bellXZ
    );
  }
  bPos.needsUpdate = true;
  bellGeo.computeVertexNormals();
  bellMat.uniforms.uTime.value = elapsed;
  // 受击闪烁：伞盖与所有触须同步闪烁（泡泡不参与）
  const playTime = game.paused ? game.pauseStart : nowMs;
  const jellyHitFlash = playTime < game.jellyFlashUntil && playTime >= game.diamondUntil ? 1 : 0;
  bellMat.uniforms.uHitFlash.value = jellyHitFlash;
  for (const td of tentacleData) td.mesh.material.uniforms.uHitFlash.value = jellyHitFlash;

  // 3) 飘逸且加粗的触须：跟随移动时滞后拖尾；胜利跳舞时多频率乱挥舞
  const isDanceWin = game.over && game.won;
  const danceT2 = isDanceWin ? Math.max(0, (nowMs - game.winStart) / 1000) : 0;
  const waveSpeed = isDanceWin ? 2.6 : 1.75;
  const swayStrength = isDanceWin ? 0.85 : 0.32;
  const dragLagX = -velX * 14.0;
  const dragLagY = -velY * 8.0;

  for (let t = 0; t < tentacleData.length; t++) {
    const td = tentacleData[t];
    const pos = td.geo.getAttribute('position');
    const halfLen = td.length * 0.5;
    // 胜利时每根触须绕轴心额外小幅翻转，挥舞方向更分散
    const ang = td.baseAngle + elapsed * 0.08 + (isDanceWin ? Math.sin(danceT2 * 2.4 + t * 1.3) * 0.3 : 0);
    // 触须根部跟随伞盖横向收缩，保持与伞缘衔接
    const rAnchor = td.anchorRadius * bellXZ;

    for (let i = 0; i < pos.count; i++) {
      const ox = td.origPos[i * 3] * params.tentacleThickness;
      const oy = td.origPos[i * 3 + 1];
      const u = Math.max(0, Math.min(1, (halfLen - oy) / td.length));

      const env = Math.pow(u, 0.85) * swayStrength;
      let wave1 = Math.sin(u * 5.2 - elapsed * waveSpeed + td.phase) * env;
      let wave2 = Math.cos(u * 3.8 - elapsed * waveSpeed * 0.85 + td.phase * 1.3) * env * 0.75;
      // 胜利跳舞：多频率叠加 + 每根独立相位，越靠触须末端挥得越狂野（x/z/上下三向）
      if (isDanceWin) {
        const wild = Math.pow(u, 1.3);
        wave1 += (Math.sin(danceT2 * 5.3 + t * 1.7 + u * 9) * 0.55
                + Math.sin(danceT2 * 8.1 + t * 2.3 + u * 4) * 0.28) * wild;
        wave2 += (Math.cos(danceT2 * 4.7 + t * 2.1 + u * 8) * 0.55
                + Math.cos(danceT2 * 7.3 + t * 1.3 + u * 5) * 0.28) * wild;
      }
      const drift = Math.sin(u * Math.PI * 0.7) * 0.25 * (td.isOuter ? 1 : -0.6);

      const cx = Math.cos(ang) * rAnchor + wave1 + drift + dragLagX * u;
      const cz = Math.sin(ang) * rAnchor + wave2;
      let cy = 0.58 - u * td.length + dragLagY * u * 0.4;
      if (isDanceWin) cy += Math.sin(danceT2 * 6.2 + t * 1.9 + u * 7) * 0.14 * Math.pow(u, 1.5);

      const perpX = -Math.sin(ang) * ox;
      const perpZ = Math.cos(ang) * ox;

      pos.setXYZ(i, cx + perpX, cy, cz + perpZ);
    }
    pos.needsUpdate = true;
    td.geo.computeVertexNormals();
    td.mesh.material.uniforms.uTime.value = elapsed;
  }

  // 4) 更新立体 3D 泡泡位置（向四周广域分散，自下而上缓慢升起）
  const activeBubbles = Math.min(MAX_BUBBLES, Math.max(0, Math.round(params.bubbleCount)));
  for (let i = 0; i < MAX_BUBBLES; i++) {
    const bp = bubblePool[i];
    if (i >= activeBubbles) {
      bp.mesh.visible = false;
      continue;
    }
    bp.mesh.visible = true;
    const spanY = 9.0;
    const rawY = ((bp.yOffset + elapsed * bp.speed) % spanY + spanY) % spanY - spanY * 0.5;
    const spreadX = bp.xBase * params.bubbleSpread + Math.sin(elapsed * 0.75 + bp.phase) * 0.35;
    const spreadY = rawY * params.bubbleSpread;

    bp.mesh.position.set(
      spreadX,
      spreadY,
      bp.zBase + Math.cos(elapsed * 0.65 + bp.phase) * 0.25
    );
    bp.mesh.material.uniforms.uTime.value = elapsed;
  }

  controls.update();

  renderer.setRenderTarget(renderTarget);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);

  renderAsciiFrame(params.charCellSize, game.paused ? game.pauseStart : nowMs);

  // 小游戏：更新碰撞/计分，再在字符画面之上绘制小鱼
  // 暂停时冻结游戏逻辑，用暂停时刻绘制粒子（停在原地）；渲染与水母呼吸照常，画面不像死机
  if (game.paused) {
    drawFishLayer(game.pauseStart);
  } else {
    // 碰撞检测每步不超过 50 ms。进商店或结算后立即停表。
    const steps = Math.max(1, Math.ceil(dt / 0.05));
    const step = dt / steps;
    for (let i = 1; i <= steps; i++) {
      updateGame(step, nowMs - (steps - i) * step * 1000, jellyScale);
      if (game.paused || game.over || !game.started) break;
    }
    drawFishLayer(nowMs);
  }
}

window.addEventListener('resize', () => {
  resizeAsciiViewport();
});

// 顶部状态栏可以缩小、关闭和恢复。
const gameHudEl = document.getElementById('game-hud');
const uiDock = document.getElementById('ui-dock');
gameHudEl.querySelector('.ui-min').addEventListener('click', () => {
  gameHudEl.classList.toggle('minimized');
});
gameHudEl.querySelector('.ui-close').addEventListener('click', () => {
  gameHudEl.classList.remove('minimized');
  gameHudEl.classList.add('ui-hidden');
  uiDock.hidden = false;
});
uiDock.querySelector('[data-restore="hud"]').addEventListener('click', () => {
  gameHudEl.classList.remove('ui-hidden');
  uiDock.hidden = true;
});

animate();
