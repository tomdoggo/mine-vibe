/** 所有可调数值集中在这里，改完跑 `npm run sim` 看返还率 */
export const CONFIG = {
  startCoins: 20,
  maxSpins: 100,
  minBet: 1,
  /** 深渊 1 层时的下注上限 */
  baseMaxBet: 10,
  /** 每转这么多次，必须花钱下潜到下一层（钱不够直接失败）；每深一层下注上限翻倍 */
  abyssEvery: 10,
  /** 从第 n 层下潜到第 n+1 层要付的金币（第 1 个数 = 1 层 → 2 层） */
  abyssCosts: [2, 3, 5, 8, 14, 25, 45, 80, 150],
  /** 左右两边各能摆几个遗物 */
  dollSlotsPerSide: 5,
  /** 开局先白选一次遗物；之后每次下潜成功再选一次 */
  offerAtStart: true,
  /** 每次从几个遗物里挑 */
  offerChoices: 2,
  /** 遗物的价格：跳过选择拿这么多金币，出售拿一半（向下取整） */
  dollPrice: 5,
} as const;

export type SymbolId = 'candle' | 'dagger' | 'eye' | 'skull' | 'coin' | 'seven' | 'wild';

/** 万能符号：在中奖线上可以当作任意符号；一条线上全是万能时按最贵的血七算 */
export const WILD: SymbolId = 'wild';
export const WILD_NAME = '万能星';

export interface SymbolDef {
  id: SymbolId;
  name: string;
  /** 三连时的赔率（× 本次下注） */
  mult: number;
}

/** 能中奖的 6 种符号，从便宜到贵（万能符号不在这里，它自己没有赔率） */
export const SYMBOLS: readonly SymbolDef[] = [
  { id: 'candle', name: '残烛', mult: 1 },
  { id: 'dagger', name: '匕首', mult: 2 },
  { id: 'eye', name: '魔眼', mult: 3 },
  { id: 'skull', name: '骷髅', mult: 5 },
  { id: 'coin', name: '冥币', mult: 8 },
  { id: 'seven', name: '血七', mult: 30 },
];

/** 滚轮带上的一个字符代表一个符号 */
export const STRIP_CODES: Record<string, SymbolId> = {
  c: 'candle', d: 'dagger', e: 'eye', s: 'skull', o: 'coin', '7': 'seven', w: 'wild',
};

/**
 * 三条滚轮带（和实体机一样是固定的，首尾相接）。每转每条带子等概率停在任意一格，
 * 盘面上露出从停位开始的连续 3 格，所以竖线三连只可能来自带子上连着的 3 个相同符号。
 * 每条 24 格：残烛 8、匕首 6、魔眼 4、骷髅 2、冥币 2、血七 1、万能 1（只有中间那条带子上有 3 连残烛）。
 * 万能符号让每种三连都更容易中，所以赔率比没有万能时低。
 * 基础返还率故意压在 100% 以下（`npm run sim` 第 1 节是穷举全部停法算出来的精确值）：
 * 不靠遗物，转得越多亏得越多。
 */
export const BASE_STRIPS: readonly string[] = [
  'cdcecdscdwecdoced7csdeco',
  'dcecccsdcoedc7dcesdwcdeo',
  'cdcescdcocedcwd7ecdsedco',
];

/** 奖金达到下注的这么多倍算“大奖”，触发金币雨和震屏 */
export const BIG_WIN_MULT = 8;

/* ---------------- 遗物 ---------------- */

export type DollId =
  | 'imp' | 'raven' | 'ghost' | 'bat' | 'skeleton'
  | 'rat' | 'hound' | 'cat' | 'owl' | 'mimic';

export interface DollDef {
  id: DollId;
  name: string;
  /** 给玩家看的效果说明（具体数值在下面的 DOLL_TUNING 里） */
  desc: string;
}

/** 遗物效果用到的数值（每个遗物大约值 +10% ~ +25% 返还率，凑齐两三个才开始赚钱） */
export const DOLL_TUNING = {
  impCandleMult: 1.5,
  ghostRefundChance: 0.25,
  batEyeMult: 3,
  ratPercent: 1,
  ratMin: 1,
  houndMult: 2,
  catStreak: 3,
  catMult: 2,
  owlThreshold: 8,
  owlMult: 2,
  mimicBetShare: 0.5,
  mimicMult: 1.3,
} as const;

const T = DOLL_TUNING;

export const DOLLS: readonly DollDef[] = [
  { id: 'imp', name: '烛灵', desc: `残烛三连的赔率 ×${T.impCandleMult}` },
  { id: 'ghost', name: '幽灵', desc: `没中奖时 ${T.ghostRefundChance * 100}% 概率退还下注` },
  { id: 'rat', name: '吞金鼠', desc: `每转结束，获得持有金币的 ${T.ratPercent}%（至少 ${T.ratMin}）` },
  { id: 'raven', name: '渡鸦', desc: '中了匕首三连，立即免费再转一次' },
  { id: 'bat', name: '魔眼蝠', desc: `魔眼三连的赔率 ×${T.batEyeMult}` },
  { id: 'cat', name: '黑猫', desc: `连续 ${T.catStreak} 转没中后，下一次中奖奖金 ×${T.catMult}` },
  { id: 'skeleton', name: '骷髅兵', desc: '每条滚轮带上 1 个残烛变成骷髅，2 个残烛变成冥币' },
  { id: 'hound', name: '双头犬', desc: `同时中 2 条线以上，奖金 ×${T.houndMult}` },
  { id: 'owl', name: '猫头鹰', desc: `奖金达到下注 ${T.owlThreshold} 倍时，再 ×${T.owlMult}` },
  { id: 'mimic', name: '宝箱怪', desc: `下注不低于上限的一半时，奖金 ×${T.mimicMult}` },
];

/**
 * 改造滚轮带的遗物：每一项表示“每条带子上把 1 个 from 换成 to”。
 * 换的是带子上最靠后的那个 from（多项就依次往前找），卖掉遗物带子就变回去。
 */
export const STRIP_MODS: Partial<Record<DollId, readonly { from: SymbolId; to: SymbolId }[]>> = {
  skeleton: [
    { from: 'candle', to: 'skull' },
    { from: 'candle', to: 'coin' },
    { from: 'candle', to: 'coin' },
  ],
};
