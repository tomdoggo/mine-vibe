/**
 * 数值模拟：npm run sim -- [局数倍率，默认 1]
 * 1. 单次旋转：返还率（RTP）、中奖率、各符号贡献
 * 2. 整局 100 转：不同下注策略的破产率 / 中位数 / 平均值（全跳过 / 全拿遗物）
 * 3. 单个遗物的价值：只拿这一个遗物、其余全跳过时的结果
 */
import { BIG_WIN_MULT, CONFIG, DOLLS, SYMBOLS, type DollId } from '../src/game/config.ts';
import {
  clampBet, evaluate, gridAt, isOver, maxBetOf, newSession, payToll, rollOffer, skipOffer, spinChain, stripsFor, takeDoll, tollDue,
  type Session,
} from '../src/game/slot.ts';
import { makeRng } from '../src/game/rng.ts';

const K = Number(process.argv[2] ?? 1);
const pct = (x: number) => `${(x * 100).toFixed(2)}%`.padStart(8);
const pad = (s: string | number, n: number) => String(s).padStart(n);

/** 穷举三条带子的全部停法，算出精确的返还率 */
function exact(dolls: DollId[]) {
  const strips = stripsFor({ dolls });
  let n = 0, ret = 0, hit = 0, big = 0;
  const bySym = new Map<string, { n: number; ret: number }>();
  for (let a = 0; a < strips[0].length; a++) {
    for (let b = 0; b < strips[1].length; b++) {
      for (let c = 0; c < strips[2].length; c++) {
        const { wins, mult } = evaluate(gridAt(strips, [a, b, c]));
        n++;
        ret += mult;
        if (mult > 0) hit++;
        if (mult >= BIG_WIN_MULT) big++;
        for (const w of wins) {
          const e = bySym.get(w.symbol) ?? { n: 0, ret: 0 };
          e.n++; e.ret += w.mult;
          bySym.set(w.symbol, e);
        }
      }
    }
  }
  return { n, ret, hit, big, bySym, strips };
}

console.log('\n== 1. 单次旋转（穷举全部停法，精确值，只算基础赔率）');
for (const [title, dolls] of [['基础滚轮带', []], ['带骷髅兵', ['skeleton']]] as [string, DollId[]][]) {
  const { n, ret, hit, big, bySym, strips } = exact(dolls);
  console.log(`-- ${title}（${n} 种停法）`);
  console.log(`返还率 ${pct(ret / n)}   中奖率 ${pct(hit / n)}   大奖率(≥${BIG_WIN_MULT}倍) ${pct(big / n)}`);
  console.log('符号    赔率   各带个数   中奖线数   返还贡献');
  for (const s of SYMBOLS) {
    const e = bySym.get(s.id) ?? { n: 0, ret: 0 };
    const counts = strips.map((strip) => strip.filter((x) => x === s.id).length).join('/');
    console.log(`${s.name}  ${pad(`x${s.mult}`, 5)}   ${pad(counts, 8)}   ${pad(e.n, 8)}   ${pct(e.ret / n)}`);
  }
  console.log(`万能           ${pad(strips.map((strip) => strip.filter((x) => x === 'wild').length).join('/'), 8)}`);
}

console.log('\n== 1b. 带遗物时的单转返还率（押 10，深渊 1 层，各 30 万转）');
{
  const rtp = (dolls: DollId[]) => {
    const n = 300_000 * K;
    const rng = makeRng(99);
    let bet = 0, back = 0;
    const s = newSession();
    s.dolls = dolls;
    for (let i = 0; i < n; i++) {
      s.coins = 1000; s.spinsLeft = 100; s.spinsDone = 0;
      const chain = spinChain(s, 10, rng);
      bet += 10;
      back += chain.reduce((a, r) => a + r.payout + r.refund + r.interest, 0);
    }
    return back / bet;
  };
  const base = rtp([]);
  console.log(`${'（无）'.padEnd(5, '　')} ${pct(base)}`);
  for (const d of DOLLS) {
    const r = rtp([d.id]);
    console.log(`${d.name.padEnd(5, '　')} ${pct(r)}  (${r >= base ? '+' : ''}${((r - base) * 100).toFixed(1)}%)`);
  }
  console.log(`${'全部 10 个'.padEnd(5, '　')} ${pct(rtp(DOLLS.map((d) => d.id)))}`);
}

interface Stats { bust: number; failed: number; up: number; median: number; mean: number; p90: number; max: number; reach: number[] }

/** dolls: 'take' = 每次都拿第一个遗物；'skip' = 每次都跳过拿金币；only = 只在出现这个遗物时拿，其余跳过 */
function play(n: number, pick: (s: Session) => number, opts: { dolls: 'take' | 'skip'; only?: DollId }): Stats {
  const finals: number[] = [];
  let bust = 0, failed = 0, up = 0;
  const reach: number[] = [];
  for (let i = 0; i < n; i++) {
    const rng = makeRng(i * 7919 + 13);
    const s = newSession();
    const offer = () => {
      const o = rollOffer(s, rng);
      if (!o) return;
      const want = opts.only ? o.find((id) => id === opts.only) : opts.dolls === 'take' ? o[0] : undefined;
      if (want) takeDoll(s, want);
      else skipOffer(s);
    };
    if (CONFIG.offerAtStart) offer();
    while (!isOver(s)) {
      spinChain(s, clampBet(s, pick(s)), rng);
      if (tollDue(s) && payToll(s).ok) offer();
    }
    reach[s.level] = (reach[s.level] ?? 0) + 1;
    // 付不起下潜费算失败，成绩记 0
    finals.push(s.failed ? 0 : s.coins);
    if (s.failed) failed++;
    else if (s.coins < CONFIG.minBet) bust++;
    if (!s.failed && s.coins > CONFIG.startCoins) up++;
  }
  finals.sort((a, b) => a - b);
  return {
    bust: bust / n, failed: failed / n, up: up / n, median: finals[n >> 1],
    mean: finals.reduce((a, b) => a + b, 0) / n, p90: finals[Math.floor(n * 0.9)], max: finals[n - 1], reach,
  };
}

const strategies: [string, (s: Session) => number][] = [
  ['每次押 1', () => 1],
  ['每次押 10', () => 10],
  ['押一成身家', (s) => Math.ceil(s.coins * 0.1)],
  ['押两成身家', (s) => Math.ceil(s.coins * 0.2)],
  ['押四成身家', (s) => Math.ceil(s.coins * 0.4)],
  ['每次押到上限', (s) => maxBetOf(s)],
];

for (const dolls of ['skip', 'take'] as const) {
  console.log(`\n== 2${dolls === 'take' ? 'b' : 'a'}. 整局（${CONFIG.startCoins} 金币开局，${CONFIG.maxSpins} 转，${dolls === 'take' ? '每次都拿遗物' : '每次都跳过拿金币'}）`);
  console.log('策略            输光  付不起  通关   中位数     90分位   | 止步于第几层（%）');
  for (const [name, pick] of strategies) {
    const n = 20_000 * K;
    const r = play(n, pick, { dolls });
    const clear = 1 - r.bust - r.failed;
    const stops = Array.from({ length: 10 }, (_, i) => pad(Math.round(((r.reach[i + 1] ?? 0) / n) * 100), 3)).join('');
    console.log(`${name.padEnd(8, '　')} ${pct(r.bust)} ${pct(r.failed)} ${pct(clear)} ${pad(r.median, 8)} ${pad(r.p90, 10)}   |${stops}`);
  }
}

console.log('\n== 3. 单个遗物的价值（押两成身家；只拿这一个遗物，其余全跳过；对比全跳过）');
{
  const pick = strategies[3][1];
  const base = play(20_000 * K, pick, { dolls: 'skip' });
  console.log('遗物        通关率');
  console.log(`${'（全跳过）'.padEnd(5, '　')} ${pct(1 - base.bust - base.failed)}`);
  for (const d of DOLLS) {
    const r = play(20_000 * K, pick, { dolls: 'skip', only: d.id });
    console.log(`${d.name.padEnd(5, '　')} ${pct(1 - r.bust - r.failed)}`);
  }
}
