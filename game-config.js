// NEON JELLY 集中配置：游戏数值与 ASCII 字符表。
// ==================== 1. 可调参数面板 ====================
export const params = {
  smoothness: 0.3,         // 仅开场、待机演出
  mouseSnapPx: 4,          // 微调直接到位
  mouseLagPx: 16,          // 快速移动时最大缓冲距离，单位为 CSS 像素
  keyboardMoveSpeed: 0.9,  // WASD 横纵、斜向的速度，按每秒屏高计算
  keyboardRampSec: 0.06,   // 55% 起步，到达匀速的时间
  calmSlowPercent: 50,     // 静谧海域的水母减速百分比，鼠标与 WASD 共用
  followRangeX: 1.0,       // 水平活动范围：1.0 = 伞帽/身体刚好贴住画面边缘
  followRangeY: 1.0,       // 垂直活动范围：1.0 = 伞帽最高/最低端刚好贴住画面上下边
  jellyEdgePad: 0,         // 水母贴画面边缘的留白比例（0=伞帽正好贴边，不越界）
  jellyScale: 0.4,         // 水母固定大小（适当放大一点）
  hitboxMul: 1.38 / 1.42,  // 受击判定半径 = 伞帽(1.42)投影半宽 × 此值 = 1.38 半径半碗，略小于伞帽。判定只在球心以上半碗生效，触须区不判
  showHitboxOutline: true, // 在玩家水母上用粉色虚线勾出真实 HITBOX 上半碗轮廓（纯视觉提示，不影响判定）
  bellBreath: 0.10,        // 伞盖呼吸幅度：钟形横向收缩↔纵向拉伸的反相脉动（0=关闭，越大越明显）
  bellBreathSpeed: 2.8,    // 伞盖呼吸节奏（弧度/秒）：越大越快，默认约 2.2 秒一个完整张合
  bobAmount: 0.28,         // 上下浮动幅度
  floatMarginY: 0.14,      // 画面上下安全边距（占画面比例）：水母与所有元素都不能超过此边界
  // --- 小游戏参数 ---
  fishCount: 4,            // 同屏小鱼数量（默认 4 条）
  fishSpeed: 1.5,          // 小鱼速度倍率（默认 1.5，初始速度再提高一点）
  fishWaveMin: 0.045,      // 小鱼单侧振幅占屏高的比例
  fishWaveMax: 0.085,
  fishSize: 1.6,           // 小鱼大小倍率（调大，看得更清楚）
  flowerCount: 10,         // 单局回血猫总数（默认 10 只）：按本关时长均匀投放，吃掉不补位
  flowerBonus: 3,          // 每只回血猫基础回复 3 AP
  fullHpCatPearls: [2, 4, 6], // 满血吃猫奖励，每三关一档
  stackPriceMultiplier: 1.10, // 在原整数叠层费上调价，最后四舍五入
  keepUnlockCount: 1,     // 每次失败随机新增保留一张本轮付费首解卡，0 只保留已继承卡
  keepUnlockChance: 1,    // 有符合条件的卡时必定抽取
  carryPearlRatio: 0.25,  // 失败时按剩余珍珠的 25% 向上取整
  controlCount: 2,         // 同屏章鱼数量（默认 2 只，初始数量增加一点）
  heartCount: 3,           // 爱心数量（视觉血条分段数）
  maxPoints: 30,           // 第一关基础血量
  pointsPerLevel: 10,      // 默认基础生命增量，第 8、9 关由关卡表指定
  pointsCap: 100,          // 基础血量上限，生命彩蛋另算
  hitPenalty: 5,           // 首关小鱼基础伤害（AP）
  reboundPercent: [15, 20, 25, 30], // 触底反弹，致命受击后按本关基础上限恢复的百分比
  bossPenalty: 20,         // 首关鲨鱼基础伤害（AP）
  bossSize: 2,             // 鲨鱼基础尺寸，绘制和碰撞共用
  bossFrameMs: 180,        // 鲨鱼逐帧动画每帧时长（越大越慢，原 GIF 为 150ms，这里调慢到 180）
  controlSeconds: 2,       // 首关定身时长，第 4、8 关分别调整为 3、4 秒
  diamondCooldown: 5,      // 免伤结束后才开始冷却
  ghostSpeed: 1.3,         // 幽灵水母的移速倍率
  ghostSeconds: 1.5,
  // --- 鼠标左键防御 DEFENSE ---
  defenseEnabled: true,
  diamondSecPerCard: 0.5, // 金刚水母：每层完全免伤秒数（1 层 0.5s，最多叠 2 层 → 1.0s）
  diamondMaxSec: 1.0,     // 金刚模式免伤时长上限（秒）：叠满 2 层时取 1.0s
  diamondComboWindow: 260, // 方向键 ← → 备用通道的容错窗口（ms）：两键按下时刻差 ≤ 该值即算同一次手势（主触发为鼠标右键）
  bonusPerCard: 8,        // 生命彩蛋：每层赠送的额外生命额度（点），每关重新发放
  fishReductionPerCard: 1,  // 柔软触手每层减免的小鱼伤害
  sharkReductionPerCard: 6, // 鲨鱼护甲每层减免的鲨鱼伤害
  dodgePercent: [8, 12, 16, 20], // 水母之舞首层 8%，之后每层增加 4 个百分点
  defenseReduction: 0.4,   // 减伤比例：0.4 = 受到的 AP 伤害减少 40%
  defenseStackPerCard: 0.05, // 大大防御魔法：举盾减伤每层 +5%（与基础 −40% 加算，叠 4 层到 −60%）
  defenseDuration: 1.0,    // 举盾持续时间（秒）：到时自动解除护盾，需松开左键才能再次举盾
  spawnDelay: 3.0,         // 开场动画时长（秒），不计入本关倒计时
  openingOffsetX: 0.20,    // 水母在中线左侧，首批生物在中线右侧，各偏移屏宽的 20%
  introEnabled: true,      // 开场动画开关：放大居中展示水母 + 周边冒 ASCII 字符泡泡
  introZoom: 3.0,          // 开场水母放大倍率（相对 jellyScale，3.0 = 300%）
  introCenterLift: 1.2,    // 开场居中上抬补偿（×放大后尺寸）：触须很长，按伞盖中心对齐会整体偏下，上抬让视觉重心居中
  rushSeconds: 10,         // 仅首关最后 10 秒冲刺，LV.2 起关闭
  rushSpeedMul: 2,         // 冲刺期间场上生物的水平游速倍率
  gameDuration: 30,        // 首关时长，开场动画不计时（秒）
  levelDurationStep: 6,    // 每过一关增加的秒数
  maxGameDuration: 60,     // LV.6 起保持这个时长（秒）
  clearHealRatio: 0.8,      // 通关时恢复缺失基础血量的比例，回复值四舍五入
  // --- 通关奖励 REWARD（局末商店，道具下一关生效） ---
  rewardEnabled: true,        // 通关后是否弹出卡牌商店
  rewardChoiceCount: 3,       // 通关奖励候选卡数量
  rewardIdleQuitMs: 300000,   // 选卡面板挂机多久弹出「是否退出游戏」询问（默认 5 分钟）
  rewardRerollCost: 2,        // 每次打开商店时的首次刷新价格
  rewardRerollStep: 2,        // 每次成功刷新后增加的价格
  // --- 过场演出 CINEMATICS ---
  roundBannerEnabled: true,   // 每局开场是否弹 ROUND N 街机字幕（LV.1 也弹 ROUND 1）
  roundBannerMs: 1400,        // ROUND 字幕停留时长（毫秒）
  finaleEnabled: true,        // 通关 LV.9 是否播放像素庆祝过场
  finaleMs: 3600,             // 通关过场时长（毫秒，约 3.6s）
  // --- 肉鸽式难度 ROGUELIKE（一共 9 局，LV.1 → LV.9）---
  difficultyEnabled: true,    // 每连胜一局，下一局难度提升；GAME OVER 则清零回到 LV.1
  difficultyMax: 9,           // 总局数上限（9 = LV.9 封顶）
  bossCount: 2,               // 同屏鲨鱼目标数量（依次登场，最后一条冲刺期加速）
  bossCrossSeconds: 10,       // 常规鲨鱼横穿一屏所需秒数，个体差异 ±10%，另叠关卡倍率
  bossSpeed: 1,               // 鲨鱼速度倍率
  elementSpeed: 1.15,            // 全局元素速度倍率（鱼/章鱼/鲨鱼/回血猫统一）
  // --- 局外成长 PROGRESS ---
  progressEnabled: true,      // 是否开启珍珠与解锁
  clearPearls: 20,            // 首关通关奖励，满血吃猫的珍珠另计
  clearPearlsPerLevel: 2,     // 每升一关多给 2 颗，最终关直接庆祝通关
  lateClearBonus: 4,          // LV.6 无自带猫，从这一关起每次通关额外加 4 颗，持续到 LV.8
  bobaBonusRatio: 0.30,      // 珍珠奶茶：通关时按当局所得额外赠送
  bobaBonusRounds: 2,        // 选卡后生效的局数
  showGameHud: true,       // 显示珍珠/生命/时间 HUD
  tentacleThickness: 1.0,  // 触须粗细倍率（1.0 为已加粗基准，可继续调大/调小）
  bubbleSpread: 1.25,      // 泡泡分散范围倍率
  bubbleSize: 0.8,         // 泡泡大小倍率（缩到 80%）
  moveTrailBubbles: true,  // 移动符号尾迹：水母移动时身后飘出缓缓上浮的 ASCII 符号（♥ ♡ ✦ ♪）
  trailBubbleRate: 1.0,    // 爱心尾迹密度倍率（同屏最多 3 颗，越大吐得略快）
  trailBubbleLife: 800,    // 爱心存活时长（毫秒）
  charCellSize: 9,         // ASCII 字符格子大小（像素）
  asciiRamp: 'stars',      // 星星+爱心混合字符阶梯（默认）
  contrast: 1.3,           // 立体明暗对比度
  blackWhiteMode: true,    // 默认黑白两色渐变
  pinkAccent: 0.65,        // 黑白渐变里的荧光粉强度（0=纯黑白，1=强荧光粉）
  gradColorA: 0.54,        // 彩色模式：锚点 A 色相
  gradColorB: 0.85,        // 彩色模式：锚点 B 色相
  bubbleCount: 22,         // 立体 3D ASCII 泡泡数量
};

export const ASCII_RAMPS = {
  shading: ' .:-=+*#%@',
  dotMatrix: ' .·:+oO#@',
  stars: ' ·✧♡✦♥★✹'   // 星星与爱心混排：由暗到亮依次 · ✧ ♡ ✦ ♥ ★ ✹
};
