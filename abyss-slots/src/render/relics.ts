import * as THREE from 'three';
import { CONFIG, type DollId } from '../game/config.ts';
import { dollCanvas, DOLL_ART_SIZE } from './dollArt.ts';

const PER_SIDE = CONFIG.dollSlotsPerSide;
/** 一个槽位的贴图：图标四周各留 2 像素（1 像素铜框 + 1 像素底） */
const TEX = DOLL_ART_SIZE + 4;
const FRAME = '#9a6a22';
const BG = '#0b0709';
const EMPTY = '#1a1216';
/** 刚触发时快闪多久（秒）、每秒闪几下；之后转成慢闪，一直闪到下一转开始 */
const FLASH_TIME = 1.1;
const FLASH_HZ = 5;
const HOLD_HZ = 1.4;

interface Slot {
  mesh: THREE.Mesh;
  g: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  relic: DollId | null;
  /** 快闪还剩多久 */
  flash: number;
  /** 这一转触发过：保持慢闪 */
  active: boolean;
  lit: boolean;
}

export interface RelicLayout {
  /** 左右两列的中心离机台中线多远 */
  x: number;
  /** 最上 / 最下一个槽位的中心高度 */
  top: number;
  bottom: number;
  z: number;
  size: number;
}

/** 机台正面两侧的遗物槽：左右各 5 个，遗物是嵌在面板上的像素徽记 */
export class Relics {
  readonly group = new THREE.Group();
  private slots: Slot[] = [];
  private icons = new Map<DollId, HTMLCanvasElement>();
  private time = 0;

  /** layer：画在高清层，像素边缘才锐利 */
  constructor(layer: number, at: RelicLayout) {
    const geo = new THREE.PlaneGeometry(at.size, at.size);
    // 摆放顺序：左右交替，从上往下
    for (let i = 0; i < PER_SIDE * 2; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const k = Math.floor(i / 2);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = TEX;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }));
      mesh.position.set(side * at.x, at.top - (k * (at.top - at.bottom)) / (PER_SIDE - 1), at.z);
      mesh.layers.set(layer);
      this.group.add(mesh);
      const slot: Slot = { mesh, g: canvas.getContext('2d')!, tex, relic: null, flash: 0, active: false, lit: false };
      this.slots.push(slot);
      this.draw(slot);
    }
  }

  private draw(s: Slot) {
    const g = s.g;
    g.fillStyle = s.lit ? '#fff3b0' : FRAME;
    g.fillRect(0, 0, TEX, TEX);
    g.fillStyle = s.lit ? '#ffc531' : s.relic ? BG : EMPTY;
    g.fillRect(1, 1, TEX - 2, TEX - 2);
    if (s.relic) {
      let icon = this.icons.get(s.relic);
      if (!icon) this.icons.set(s.relic, (icon = dollCanvas(s.relic)));
      g.drawImage(icon, 2, 2);
    } else {
      // 空槽：四角各一颗铆钉
      g.fillStyle = '#3a2a1a';
      for (const [x, y] of [[3, 3], [TEX - 4, 3], [3, TEX - 4], [TEX - 4, TEX - 4]]) g.fillRect(x, y, 1, 1);
    }
    s.tex.needsUpdate = true;
  }

  /** 第 index 个槽位的世界坐标 */
  slotPos(index: number) {
    return this.slots[Math.min(index, this.slots.length - 1)].mesh.position;
  }

  /** 按拿到的顺序嵌进槽位 */
  set(relics: readonly DollId[]) {
    this.slots.forEach((s, i) => {
      const id = relics[i] ?? null;
      if (id === s.relic) return;
      s.relic = id;
      // 新嵌上的闪一下，让玩家看到它去了哪
      s.flash = id ? FLASH_TIME * 0.6 : 0;
      s.active = false;
      s.lit = false;
      this.draw(s);
    });
  }

  /** 射线点中了哪个遗物 */
  pick(ray: THREE.Raycaster): DollId | null {
    const hit = ray.intersectObjects(this.slots.filter((s) => s.relic).map((s) => s.mesh))[0];
    return hit ? this.slots.find((s) => s.mesh === hit.object)!.relic : null;
  }

  /** 遗物效果触发：先快闪，然后保持慢闪，直到 clearTriggers */
  trigger(id: DollId) {
    const s = this.slots.find((x) => x.relic === id);
    if (!s) return;
    s.flash = FLASH_TIME;
    s.active = true;
  }

  /** 下一转开始：上一转触发的遗物不再闪 */
  clearTriggers() {
    for (const s of this.slots) s.active = false;
  }

  update(dt: number) {
    this.time += dt;
    for (const s of this.slots) {
      if (s.flash <= 0 && !s.active && !s.lit) continue;
      s.flash = Math.max(0, s.flash - dt);
      const lit = s.flash > 0
        ? Math.floor(s.flash * FLASH_HZ * 2) % 2 === 0
        : s.active && Math.floor(this.time * HOLD_HZ * 2) % 2 === 0;
      s.mesh.scale.setScalar(s.flash > 0 ? 1.1 : 1);
      if (lit !== s.lit) {
        s.lit = lit;
        this.draw(s);
      }
    }
  }
}
