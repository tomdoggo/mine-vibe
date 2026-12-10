import * as THREE from 'three';
import type { SymbolId } from '../game/config.ts';
import { symbolCanvas } from './symbols.ts';

/**
 * 机台上的“显示屏”：赔率表、下注 / 奖金条、余额牌。
 * 都是小画布贴图 + 自带的点阵字体，一个贴图像素在屏幕上就是一个方块，和像素场景的颗粒度接近。
 */

/** 5×7 点阵字：只收录用得到的字符 */
const FONT: Record<string, string[]> = {
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  x: ['.....', '.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  N: ['#...#', '##..#', '#.#.#', '#.#.#', '#..##', '#...#', '#...#'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
};

function drawText(g: CanvasRenderingContext2D, text: string, x: number, y: number, scale: number, color: string) {
  g.fillStyle = color;
  for (const ch of text) {
    const glyph = FONT[ch];
    if (glyph) {
      glyph.forEach((row, ry) => {
        for (let rx = 0; rx < row.length; rx++) {
          if (row[rx] === '#') g.fillRect(x + rx * scale, y + ry * scale, scale, scale);
        }
      });
    }
    // 小数点占的位置窄一点，数字不至于被撑散
    x += (ch === '.' ? 4 : 6) * scale;
  }
}

/** 显示屏放不下太长的数字：一百万以上缩写成 M / B（向下取整） */
export function compact(n: number): string {
  if (n < 1e6) return String(n);
  const [div, unit] = n < 1e9 ? [1e6, 'M'] : [1e9, 'B'];
  const v = n / div;
  return `${v < 10 ? Math.floor(v * 100) / 100 : v < 100 ? Math.floor(v * 10) / 10 : Math.floor(v)}${unit}`;
}

const BG = '#0b0709';
const FRAME = '#9a6a22';
const GOLD = '#ffc531';
const BONE = '#e9dfc4';
const BLOOD = '#ff3a3a';
const BOOST = '#5bffb2';

function panel(w: number, h: number, worldW: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(worldW, (worldW * h) / w),
    new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }),
  );
  const clear = () => {
    g.fillStyle = FRAME;
    g.fillRect(0, 0, w, h);
    g.fillStyle = BG;
    g.fillRect(2, 2, w - 4, h - 4);
  };
  return { g, tex, mesh, clear, w, h };
}

export interface PayRow {
  id: SymbolId;
  mult: number;
  /** 被遗物改过（用另一种颜色标出来） */
  boosted: boolean;
}

/** 赔率表、下注 / 奖金条和滚轮窗口的外框一样宽，上下拼成一整块 */
export const DISPLAY_WIDTH = 3.42;
/** 余额牌的宽度 */
export const PURSE_WIDTH = 1.7;

export class Displays {
  /** 赔率表：紧贴滚轮窗口上沿 */
  private pay = panel(264, 76, DISPLAY_WIDTH);
  /** 滚轮窗口正下方：本次下注和上一转的奖金，停下后一直留着 */
  private result = panel(232, 26, DISPLAY_WIDTH);
  /** 币盘前沿的余额牌 */
  private purse = panel(124, 28, PURSE_WIDTH);
  private lastResult = '';
  private lastPurse = -1;
  private icons = new Map<SymbolId, HTMLCanvasElement>();
  private lastPay = '';

  constructor(layer: number) {
    for (const p of [this.pay, this.result, this.purse]) p.mesh.layers.set(layer);
  }

  get payMesh() {
    return this.pay.mesh;
  }

  get resultMesh() {
    return this.result.mesh;
  }

  get purseMesh() {
    return this.purse.mesh;
  }

  get payHeight() {
    return (DISPLAY_WIDTH * this.pay.h) / this.pay.w;
  }

  get resultHeight() {
    return (DISPLAY_WIDTH * this.result.h) / this.result.w;
  }

  /** 赔率表：3 列 2 行，从贵到便宜 */
  setPaytable(rows: PayRow[]) {
    const key = JSON.stringify(rows);
    if (key === this.lastPay) return;
    this.lastPay = key;
    const { g, clear, tex } = this.pay;
    clear();
    rows.forEach((r, i) => {
      const cx = 2 + (i % 3) * 87, cy = 3 + Math.floor(i / 3) * 36;
      let icon = this.icons.get(r.id);
      if (!icon) this.icons.set(r.id, (icon = symbolCanvas(r.id, false)));
      g.drawImage(icon, cx + 1, cy + 1);
      drawText(g, `x${r.mult}`, cx + 36, cy + 10, 2, r.boosted ? BOOST : GOLD);
    });
    tex.needsUpdate = true;
  }

  /** 上一转的下注额和奖金（图标：投币 / 王冠） */
  setResult(bet: number, win: number) {
    const key = `${bet}|${win}`;
    if (key === this.lastResult) return;
    this.lastResult = key;
    const { g, clear, tex } = this.result;
    clear();
    // 下注：一枚金币落进投币口
    coinIcon(g, 15, 9);
    g.fillStyle = '#a89f86';
    g.fillRect(5, 19, 21, 3);
    g.fillStyle = BG;
    g.fillRect(9, 20, 13, 1);
    drawText(g, compact(bet), 34, 6, 2, bet > 0 ? BONE : '#5a5148');
    // 奖金：王冠
    const lit = win > 0;
    pixels(g, CROWN, 118, 5, lit ? GOLD : '#5a5148', lit ? BLOOD : '#3a3230');
    drawText(g, compact(win), 148, 6, 2, lit ? GOLD : '#5a5148');
    tex.needsUpdate = true;
  }

  /** 金币余额 */
  setPurse(coins: number) {
    if (coins === this.lastPurse) return;
    this.lastPurse = coins;
    const { g, clear, tex, w } = this.purse;
    clear();
    const text = compact(coins);
    // 图标 + 数字整体居中
    const x = Math.floor((w - (20 + text.length * 12)) / 2);
    coinIcon(g, x + 8, 14);
    drawText(g, text, x + 20, 7, 2, GOLD);
    tex.needsUpdate = true;
  }
}

/** 王冠图标：# 是主体，o 是宝石 */
const CROWN = [
  '.#....#....#.',
  '.#....#....#.',
  '###..###..###',
  '###..###..###',
  '#############',
  '#############',
  '##o###o###o##',
  '#############',
];

function pixels(g: CanvasRenderingContext2D, art: string[], x: number, y: number, main: string, gem: string) {
  art.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      if (row[rx] === '.') continue;
      g.fillStyle = row[rx] === 'o' ? gem : main;
      g.fillRect(x + rx * 2, y + ry * 2, 2, 2);
    }
  });
}

function coinIcon(g: CanvasRenderingContext2D, cx: number, cy: number) {
  disc(g, cx, cy, 7, '#8a5a08');
  disc(g, cx, cy, 6, GOLD);
  g.fillStyle = '#fff3b0';
  g.fillRect(cx - 3, cy - 4, 2, 2);
}

/** 不抗锯齿的实心圆 */
function disc(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  g.fillStyle = color;
  for (let y = -r; y <= r; y++) {
    const half = Math.floor(Math.sqrt(r * r - y * y + r * 0.6));
    g.fillRect(cx - half, cy + y, half * 2 + 1, 1);
  }
}
