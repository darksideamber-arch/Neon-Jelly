// NEON JELLY 集中配置：游戏数值与 ASCII 字符表。
// ==================== 1. 可调参数面板 ====================
export const params = {
  smoothness: 0.3,         // 鼠标跟随平滑度（0.3≈120ms 追到 90%）
  keyboardMoveSpeed: 1.2,  // WASD 每秒移动的归一化距离（兼顾躲避精度与后期速度）
  followRangeX: 1.0,       // 水平活动范围：1.0 = 伞帽/身体刚好贴住画面边缘
  followRangeY: 1.0,       // 垂直活动范围：1.0 = 伞帽最高/最低端刚好贴住画面上下边
  jellyEdgePad: 0,         // 水母贴画面边缘的留白比例（0=伞帽正好贴边，不越界）
  topOverflow: 0.02,       // 上浮时伞帽顶端允许超出画面顶部的比例（占画面高度，0.02=2%）；下沉时伞帽裙边严格贴画面底边
  jellyScale: 0.4,         // 水母固定大小（适当放大一点）
  hitboxMul: 1.38 / 1.42,  // 受击判定半径 = 伞帽(1.42)投影半宽 × 此值 = 1.38 半径半碗，略小于伞帽。判定只在球心以上半碗生效，触须区不判
  showHitboxOutline: true, // 在玩家水母上用细白线勾出真实 HITBOX 上半碗轮廓（纯视觉提示，不影响判定）
  bellBreath: 0.10,        // 伞盖呼吸幅度：钟形横向收缩↔纵向拉伸的反相脉动（0=关闭，越大越明显）
  bellBreathSpeed: 2.8,    // 伞盖呼吸节奏（弧度/秒）：越大越快，默认约 2.2 秒一个完整张合
  bobAmount: 0.28,         // 上下浮动幅度
  floatMarginY: 0.14,      // 画面上下安全边距（占画面比例）：水母与所有元素都不能超过此边界
  // --- 小游戏参数 ---
  fishCount: 4,            // 同屏小鱼数量（默认 4 条）
  fishSpeed: 1.5,          // 小鱼速度倍率（默认 1.5，初始速度再提高一点）
  fishSize: 1.6,           // 小鱼大小倍率（调大，看得更清楚）
  flowerCount: 10,         // 单局回血猫总数（默认 10 只）：在 60 秒内按时间轴均匀投放，吃掉不补位
  flowerBonus: 4,          // 碰到回血猫加的点数（AP+4，LV.1 基线）
  fullHpCatPearl: 1,       // 满血吃猫奖励珍珠：AP 已满（≥当前上限）时吃到小猫改发珍珠，0=关闭
  keepUnlockCount: 1,     // GAME OVER 时随机保留几张「已解锁卡」到下一轮（0 = 不保留）
  keepUnlockChance: 1,    // 每张保留卡的概率（1 = 必定保留；调低可让保留变成"看运气"）
  carryPearlRatio: 0.2,   // 跨轮结转比例：GAME OVER 时把剩余珍珠的 20% 转入下一轮
                           // rationale：单轮产出约 160~250 珍珠，20% = 32~50 珍珠，
                           // 刚好够解锁一张中高档卡（30~45 档），让「开局抽卡」成为
                           // 真正有取舍的决策；10% 只能买最便宜的两张，选择空间太窄。
  controlCount: 2,         // 同屏章鱼数量（默认 2 只，初始数量增加一点）
  heartCount: 3,           // 爱心数量（视觉血条分段数）
  maxPoints: 100,          // 满点数：3 颗爱心平分，撞鱼掉点直到归零（生命彩蛋的额外额度不计入此处）
  hitPenalty: 10,          // 撞鱼实际扣除的点数（AP-10）
  reboundThreshold: 30,    // 触底反弹：AP 低于此值时触发（绝对值，不随上限缩放）
  reboundTarget: 50,       // 触底反弹：回血目标 AP（每叠一层 +reboundStackBonus）
  reboundStackBonus: 5,    // 触底反弹：每叠一层回血目标 +5 AP
  bossPenalty: 40,         // 撞到大 boss（鲨鱼）扣除的点数
  bossSize: 1.5,           // 鲨鱼大小倍率（1.5 = 放大到 150%）
  bossFrameMs: 180,        // 鲨鱼逐帧动画每帧时长（越大越慢，原 GIF 为 150ms，这里调慢到 180）
  controlSeconds: 5,       // 碰到章鱼后水母被定身秒数
  invincibleTime: 1.2,     // 被撞后无敌时间（秒）
  // --- 鼠标左键防御 DEFENSE ---
  defenseEnabled: true,
  diamondSecPerCard: 0.5, // 金刚水母：每层完全免伤秒数（1 层 0.5s，最多叠 2 层 → 1.0s）
  diamondMaxSec: 1.0,     // 金刚模式免伤时长上限（秒）：叠满 2 层时取 1.0s
  diamondComboWindow: 260, // 方向键 ← → 备用通道的容错窗口（ms）：两键按下时刻差 ≤ 该值即算同一次手势（主触发为鼠标右键）
  bonusPerCard: 10,       // 生命彩蛋：每层赠送的额外生命额度（点）→ 1 层开局 110 AP，2 层 120 AP
  dodgeChancePerCard: 0.1, // 水母之舞：第 1 层闪避概率 10%，之后每层 +10% → 1 层 10% / 2 层 20% / 3 层 30% / 4 层 40%（被动触发），撞小鱼/章鱼/鲨鱼时判定
  defenseReduction: 0.4,   // 减伤比例：0.4 = 受到的 AP 伤害减少 40%
  defenseStackPerCard: 0.05, // 大大防御魔法：举盾减伤每层 +5%（与基础 −40% 加算，叠 4 层到 −60%）
  defenseDuration: 1.0,    // 举盾持续时间（秒）：到时自动解除护盾，需张开手才能再次举盾
  spawnDelay: 3.0,         // 开局入场延迟（秒）：开场动画时长=此值，动画结束后目标从右侧飘入
  introEnabled: true,      // 开场动画开关：放大居中展示水母 + 周边冒 ASCII 字符泡泡
  introZoom: 3.0,          // 开场水母放大倍率（相对 jellyScale，3.0 = 300%）
  introCenterLift: 1.2,    // 开场居中上抬补偿（×放大后尺寸）：触须很长，按伞盖中心对齐会整体偏下，上抬让视觉重心居中
  rushSeconds: 15,         // 冲刺时长：仅 LV.1 最后 15 秒；难度表从 LV.2 起置 0 关闭冲刺
  rushSpeedMul: 2,         // 冲刺期速度倍率（LV.1 最后 15 秒 ×2 = 速度提高 1 倍）
  gameDuration: 60,        // 单局时长（秒）：撑到时间到即胜利
  catDeadline: 59.5,       // 回血猫走完画面的截止时间（秒）：按整场 60s 均匀排程，末只也能完整离场
                           // 投放时间轴按「最慢那只的横穿耗时」反推最晚入场时间，保证面板显示几只就真能吃到几只
  winMinPoints: 65,        // 胜利最低 AP（绝对值）：满血100时 AP≥65 获胜；生命彩蛋抬高上限后仍按 65 分判定
  rankSPoints: 95,         // S 级门槛（绝对值）：剩余 AP ≥95 分
  rankAPoints: 80,         // A 级门槛（绝对值）：≥80 分；达标线以上但不足 A 为 B
  // --- 通关奖励 REWARD（局末三选一，道具下一局生效） ---
  rewardEnabled: true,        // 通关后是否弹出三选一道具
  rewardChoiceCount: 3,       // 通关奖励候选卡数量
  rewardIdleQuitMs: 300000,   // 选卡面板挂机多久弹出「是否退出游戏」询问（默认 5 分钟）
  rewardRerollCost: 2,        // 三选一换一批消耗珍珠（第 1 局起可用）
  rewardRerollMinWins: 1,     // 通关几局后解锁换一批：1 = 第 1 局结束起出现按钮（让吃猫攒的珍珠有出口）
  // --- 过场演出 CINEMATICS ---
  roundBannerEnabled: true,   // 每局开场是否弹 ROUND N 街机字幕（LV.1 也弹 ROUND 1）
  roundBannerMs: 1400,        // ROUND 字幕停留时长（毫秒）
  finaleEnabled: true,        // 通关 LV.9 是否播放像素庆祝过场
  finaleMs: 3600,             // 通关过场时长（毫秒，约 3.6s）
  // --- 肉鸽式难度 ROGUELIKE（一共 9 局，LV.1 → LV.9）---
  difficultyEnabled: true,    // 每连胜一局，下一局难度提升；GAME OVER 则清零回到 LV.1
  difficultyMax: 9,           // 总局数上限（9 = LV.9 封顶）
  bossCount: 2,               // 同屏鲨鱼目标数量（依次登场，最后一条冲刺期加速）
  bossSpeed: 1,               // 鲨鱼速度倍率
  elementSpeed: 1,            // 全局元素速度倍率（鱼/章鱼/鲨鱼/回血猫统一）
  // --- 局外成长 PROGRESS ---
  progressEnabled: true,      // 是否开启珍珠与解锁
  // 珍珠按评级直接发放（无分数系统，只看评级；可用 CONFIG 调）
  pearlsRankS: 25,            // S 级珍珠（深海女王）
  pearlsRankA: 20,            // A 级珍珠（灵动水母）
  pearlsRankB: 15,            // B 级珍珠（幸存者）
  bobaLockRatio: 0.5,         // 珍珠奶茶：锁定当前珍珠的比例
  bobaReturnMul: 1.5,         // 珍珠奶茶：下下局返还倍数（1.5 = 本金 + 50% 收益）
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
