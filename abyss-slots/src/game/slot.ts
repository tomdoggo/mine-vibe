import { BASE_STRIPS, CONFIG, DOLLS, DOLL_TUNING as T, STRIP_CODES, STRIP_MODS, SYMBOLS, WILD, type DollDef, type DollId, type SymbolDef, type SymbolId } from './config.ts';
import type { Rng } from './rng.ts';

/** 盘面按行存：格子下标 = 行 * 3 + 列（行 0 在最上面） */
export type Grid = SymbolId[];

/** 8 条中奖线：3 横、3 竖、2 斜 */
export const LINES: readonly (readonly [number, number, number])[] = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

export const SYMBOL_BY_ID = Object.fromEntries(SYMBOLS.map((s) => [s.id, s])) as Record<SymbolId, SymbolDef>;
export const DOLL_BY_ID = Object.fromEntries(DOLLS.map((d) => [d.id, d])) as Record<DollId, DollDef>;
export const MAX_DOLLS = CONFIG.dollSlotsPerSide * 2;

export interface Session {
  coins: number;
  spinsLeft: number;
  /** 本局见过的最高金币数 */
  peak: number;
  /** 已摆上台的遗物，按购买顺序 */
  dolls: DollId[];
  /** 连续没中奖的次数（黑猫用） */
  loseStreak: number;
  /** 已经花掉的转数（免费旋转不算），决定什么时候该下潜 */
  spinsDone: number;
  /** 深渊层数，从 1 开始，付了下潜费才 +1 */
  level: number;
  /** 付不起下潜费，对局失败 */
  failed: boolean;
  /** 正等着玩家挑的遗物；null = 现在没有选择 */
  offer: DollId[] | null;
  /** 三条滚轮带现在各停在第几格（盘面最上面一行对应的格子） */
  stops: number[];
}

export const newSession = (): Session => ({
  coins: CONFIG.startCoins,
  spinsLeft: CONFIG.maxSpins,
  peak: CONFIG.startCoins,
  dolls: [],
  loseStreak: 0,
  spinsDone: 0,
  level: 1,
  failed: false,
  offer: null,
  stops: [0, 0, 0],
});

const has = (s: Session, id: DollId) => s.dolls.includes(id);

/** 一条滚轮带：首尾相接的一圈符号 */
export type Strip = SymbolId[];

const BASE: readonly Strip[] = BASE_STRIPS.map((str) => [...str].map((ch) => STRIP_CODES[ch]));

/** 当前的三条滚轮带：基础带子按拿到遗物的顺序依次改造 */
export function stripsFor(s: { dolls: readonly DollId[] }): Strip[] {
  const strips = BASE.map((strip) => [...strip]);
  for (const id of s.dolls) {
    for (const m of STRIP_MODS[id] ?? []) {
      for (const strip of strips) {
        const i = strip.lastIndexOf(m.from);
        if (i >= 0) strip[i] = m.to;
      }
    }
  }
  return strips;
}

/** 三条带子各停在 stops 时露出来的盘面 */
export function gridAt(strips: readonly Strip[], stops: readonly number[]): Grid {
  const grid: Grid = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) grid.push(strips[col][(stops[col] + row) % strips[col].length]);
  }
  return grid;
}

export interface LineWin {
  line: number;
  symbol: SymbolId;
  mult: number;
}

/** 一条线上的三个符号算哪种三连（万能符号当作任意符号；全是万能按血七算）；不成三连返回 null */
export function lineSymbol(a: SymbolId, b: SymbolId, c: SymbolId): SymbolId | null {
  let sym: SymbolId | null = null;
  for (const x of [a, b, c]) {
    if (x === WILD) continue;
    if (sym && sym !== x) return null;
    sym = x;
  }
  return sym ?? 'seven';
}

/** 不考虑遗物的基础判奖 */
export function evaluate(grid: Grid): { wins: LineWin[]; mult: number } {
  const wins: LineWin[] = [];
  LINES.forEach(([a, b, c], line) => {
    const symbol = lineSymbol(grid[a], grid[b], grid[c]);
    if (symbol) wins.push({ line, symbol, mult: SYMBOL_BY_ID[symbol].mult });
  });
  return { wins, mult: wins.reduce((a, w) => a + w.mult, 0) };
}

export const isOver = (s: Session) => s.failed || s.spinsLeft <= 0 || s.coins < CONFIG.minBet;

export const abyssLevel = (s: Session) => s.level;

/** 下潜到下一层要付多少金币（表用完了就按最后一档继续翻倍） */
export function tollCost(s: Session): number {
  const costs = CONFIG.abyssCosts;
  const i = s.level - 1;
  return i < costs.length ? costs[i] : costs[costs.length - 1] * 2 ** (i - costs.length + 1);
}

/** 现在是不是该付下潜费了：每转满 abyssEvery 次一回，最后一转之后不用再付 */
export const tollDue = (s: Session) =>
  !s.failed && s.spinsLeft > 0 && s.spinsDone >= s.level * CONFIG.abyssEvery;

/** 付下潜费：够就扣钱、深一层；不够就直接失败 */
export function payToll(s: Session): { ok: boolean; cost: number } {
  const cost = tollCost(s);
  if (s.coins < cost) {
    s.failed = true;
    return { ok: false, cost };
  }
  s.coins -= cost;
  s.level++;
  return { ok: true, cost };
}

/** 下注上限：每深一层翻一倍 */
export const maxBetOf = (s: Session) => CONFIG.baseMaxBet * 2 ** (abyssLevel(s) - 1);

/** 把想下的注收到合法范围内（不能超过手里的金币） */
export const clampBet = (s: Session, bet: number) =>
  Math.max(CONFIG.minBet, Math.min(maxBetOf(s), Math.floor(bet), s.coins));

/** 某个符号现在的实际赔率（算上遗物），点盘面查看和结算用的是同一份 */
export interface SymbolOdds {
  /** 基础赔率 */
  base: number;
  /** 实际赔率（× 下注） */
  mult: number;
  /** 每条线额外加的固定金币 */
  bonus: number;
  /** 三条滚轮带上各有几个 */
  counts: number[];
  /** 哪些遗物改了它 */
  notes: { doll: DollId; text: string }[];
}

export function symbolOdds(s: Session, id: SymbolId): SymbolOdds {
  const base = SYMBOL_BY_ID[id].mult;
  const out: SymbolOdds = { base, mult: base, bonus: 0, counts: [], notes: [] };
  if (id === 'eye' && has(s, 'bat')) {
    out.mult *= T.batEyeMult;
    out.notes.push({ doll: 'bat', text: `赔率 ×${T.batEyeMult}` });
  }
  if (id === 'candle' && has(s, 'imp')) {
    out.mult *= T.impCandleMult;
    out.notes.push({ doll: 'imp', text: `赔率 ×${T.impCandleMult}` });
  }
  if (id === 'dagger' && has(s, 'raven')) out.notes.push({ doll: 'raven', text: '中了免费再转一次' });
  out.counts = stripsFor(s).map((strip) => strip.filter((x) => x === id).length);
  for (const d of s.dolls) {
    const mods = STRIP_MODS[d] ?? [];
    const delta = mods.filter((m) => m.to === id).length - mods.filter((m) => m.from === id).length;
    if (delta) out.notes.push({ doll: d, text: `每条滚轮带上${delta > 0 ? '多' : '少'}了 ${Math.abs(delta)} 个` });
  }
  return out;
}

/* ---------------- 遗物 ---------------- */

/** 出售价：半价，向下取整 */
export const SELL_PRICE = Math.floor(CONFIG.dollPrice / 2);

/** 从还没摆上台的遗物里随机抽几个给玩家挑；没得挑（全拥有 / 位置满了）就返回 null */
export function rollOffer(s: Session, rng: Rng): DollId[] | null {
  s.offer = null;
  if (s.dolls.length >= MAX_DOLLS) return null;
  const pool = DOLLS.map((d) => d.id).filter((id) => !has(s, id));
  const picks: DollId[] = [];
  while (pool.length && picks.length < CONFIG.offerChoices) {
    picks.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  if (picks.length) s.offer = picks;
  return s.offer;
}

/** 从当前选择里带走一个遗物 */
export function takeDoll(s: Session, id: DollId): boolean {
  if (!s.offer?.includes(id) || has(s, id) || s.dolls.length >= MAX_DOLLS) return false;
  s.dolls.push(id);
  s.offer = null;
  return true;
}

/** 跳过这次选择，改拿金币 */
export function skipOffer(s: Session): number {
  if (!s.offer) return 0;
  s.offer = null;
  s.coins += CONFIG.dollPrice;
  s.peak = Math.max(s.peak, s.coins);
  return CONFIG.dollPrice;
}

/** 卖掉一个已摆放的遗物，后面的遗物往前补位 */
export function sellDoll(s: Session, id: DollId): number {
  const i = s.dolls.indexOf(id);
  if (i < 0) return 0;
  s.dolls.splice(i, 1);
  s.coins += SELL_PRICE;
  s.peak = Math.max(s.peak, s.coins);
  return SELL_PRICE;
}

/** 某个遗物在这一转里触发了什么 */
export interface DollEvent {
  doll: DollId;
  text: string;
}

export interface SpinResult {
  bet: number;
  /** 这是一次免费旋转（不扣下注、不扣转数） */
  free: boolean;
  /** 三条滚轮带各停在第几格 */
  stops: number[];
  grid: Grid;
  wins: LineWin[];
  /** 中奖奖金（已算上遗物加成） */
  payout: number;
  /** 幽灵退还的下注 */
  refund: number;
  /** 吞金鼠给的利息 */
  interest: number;
  /** 渡鸦触发：紧接着再免费转一次 */
  freeSpin: boolean;
  events: DollEvent[];
}

/**
 * 结算一次旋转（纯逻辑，立刻出结果；动画由表现层慢慢播）。
 * 奖金计算顺序：各线实际赔率（见 symbolOdds）→ 猫头鹰 → 双头犬 → 黑猫 → 宝箱怪，所有结果向下取整。
 */
export function spin(s: Session, bet: number, rng: Rng, free = false): SpinResult {
  if (!free) {
    if (isOver(s)) throw new Error('对局已结束');
    bet = clampBet(s, bet);
    s.coins -= bet;
    s.spinsLeft--;
    s.spinsDone++;
  }
  const events: DollEvent[] = [];
  const strips = stripsFor(s);
  const stops = strips.map((strip) => Math.floor(rng() * strip.length));
  s.stops = stops;
  const grid = gridAt(strips, stops);
  const { wins } = evaluate(grid);

  let payout = 0;
  for (const w of wins) {
    const odds = symbolOdds(s, w.symbol);
    payout += Math.floor(bet * odds.mult) + odds.bonus;
  }
  const count = (sym: SymbolId) => wins.filter((w) => w.symbol === sym).length;
  if (has(s, 'bat') && count('eye')) events.push({ doll: 'bat', text: `魔眼 ×${T.batEyeMult}` });
  if (has(s, 'imp') && count('candle')) events.push({ doll: 'imp', text: `残烛 ×${T.impCandleMult}` });
  if (payout >= bet * T.owlThreshold && has(s, 'owl')) {
    payout *= T.owlMult;
    events.push({ doll: 'owl', text: `大奖 ×${T.owlMult}` });
  }
  if (wins.length >= 2 && has(s, 'hound')) {
    payout *= T.houndMult;
    events.push({ doll: 'hound', text: `多线 ×${T.houndMult}` });
  }
  if (payout > 0 && s.loseStreak >= T.catStreak && has(s, 'cat')) {
    payout *= T.catMult;
    events.push({ doll: 'cat', text: `转运 ×${T.catMult}` });
  }
  if (payout > 0 && bet >= maxBetOf(s) * T.mimicBetShare && has(s, 'mimic')) {
    payout = Math.floor(payout * T.mimicMult);
    events.push({ doll: 'mimic', text: `重注 ×${T.mimicMult}` });
  }

  let refund = 0;
  if (payout === 0 && !free && has(s, 'ghost') && rng() < T.ghostRefundChance) {
    refund = bet;
    events.push({ doll: 'ghost', text: `退还 ${bet}` });
  }
  s.loseStreak = payout > 0 ? 0 : s.loseStreak + 1;
  s.coins += payout + refund;

  let interest = 0;
  if (has(s, 'rat')) {
    interest = Math.max(T.ratMin, Math.floor((s.coins * T.ratPercent) / 100));
    s.coins += interest;
    events.push({ doll: 'rat', text: `利息 +${interest}` });
  }
  const freeSpin = has(s, 'raven') && count('dagger') > 0;
  if (freeSpin) events.push({ doll: 'raven', text: '再转一次' });

  s.peak = Math.max(s.peak, s.coins);
  return { bet, free, stops, grid, wins, payout, refund, interest, freeSpin, events };
}

/** 一次“玩家按下旋转”的完整结算：包含渡鸦连锁出来的免费旋转 */
export function spinChain(s: Session, bet: number, rng: Rng): SpinResult[] {
  const out = [spin(s, bet, rng)];
  // 连锁上限只是保险，正常概率下到不了
  while (out[out.length - 1].freeSpin && out.length < 50) out.push(spin(s, out[0].bet, rng, true));
  return out;
}
