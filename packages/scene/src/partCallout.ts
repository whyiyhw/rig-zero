/**
 * Part callouts: a short name tag that pops up over a part the moment its effect fires.
 *
 * The text always comes from the i18n dictionary (`MESSAGES[locale].parts[id].name`), nothing is
 * spelled out here. Textures are cached per (part, locale); a locale change frees the old ones.
 * A tiny fixed pool of sprites keeps the screen readable: every part has a cooldown and only a
 * few tags may be on screen at once, so a continuous effect (the saw) never floods the view.
 */
import * as THREE from 'three';
import type { PartId, Side, SlotId } from '@core/clashTypes';
import { MESSAGES, type Locale } from '@core/i18n';

export const CALLOUT_LIFE = 0.8;
export const CALLOUT_COOLDOWN = 1.1;
export const CALLOUT_MAX_ACTIVE = 4;
/** Minimum gap between two tags anywhere (keeps a burst of events from stacking up). */
export const CALLOUT_MIN_GAP = 0;

/** Pure per-key cooldown. Capacity and priority are decided by `PartCallouts`. */
export class CalloutLimiter {
  private readonly lastAt = new Map<string, number>();

  constructor(private readonly cooldown = CALLOUT_COOLDOWN) {}

  ready(key: string, now: number): boolean {
    const last = this.lastAt.get(key);
    return last === undefined || now - last >= this.cooldown;
  }

  commit(key: string, now: number): void {
    this.lastAt.set(key, now);
  }

  reset(): void {
    this.lastAt.clear();
  }
}

interface Slot {
  readonly sprite: THREE.Sprite;
  readonly mat: THREE.SpriteMaterial;
  age: number;
  active: boolean;
  side: Side;
  slot: SlotId | null;
  tex: string;
  priority: number;
  key: string;
}

export type CalloutResolver = (side: Side, slot: SlotId | null, out: THREE.Vector3) => void;

const TEX_W = 280;
const TEX_H = 72;
const WORLD_W = 1.18;
const WORLD_H = WORLD_W * (TEX_H / TEX_W);
const TAG_TAN_HALF = Math.tan((32 * Math.PI) / 360);
/** Tag size per metre of camera distance: world height = 3.8% of the visible height at the rail. */
const TAG_PER_Z = (0.038 * 2 * TAG_TAN_HALF) / WORLD_H;

function drawTag(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = TEX_W;
  c.height = TEX_H;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(20,21,24,0.92)';
    ctx.beginPath();
    ctx.roundRect(3, 3, TEX_W - 6, TEX_H - 6, TEX_H * 0.26);
    ctx.fill();
    ctx.fillStyle = '#ff5a1f';
    ctx.beginPath();
    ctx.roundRect(8, 12, 8, TEX_H - 24, 4);
    ctx.fill();
    ctx.strokeStyle = '#ff5a1f';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(3, 3, TEX_W - 6, TEX_H - 6, TEX_H * 0.26);
    ctx.stroke();
    ctx.font = `bold ${Math.round(TEX_H * 0.48)}px ui-sans-serif, system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd000';
    const w = ctx.measureText(text).width;
    const avail = TEX_W * 0.78;
    ctx.save();
    ctx.translate(TEX_W / 2 + 6, TEX_H / 2 + 1);
    if (w > avail) ctx.scale(avail / w, 1);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}

export class PartCallouts {
  private readonly limiter = new CalloutLimiter();
  private readonly slots: Slot[] = [];
  private readonly cache = new Map<string, THREE.CanvasTexture>();
  private readonly group = new THREE.Group();
  private readonly tmp = new THREE.Vector3();
  private readonly placedPos: THREE.Vector2[] = [];
  private locale: Locale;
  private stale = false;
  private avoidX = 0;
  private avoidY = 0;
  private avoidUntil = 0;
  private avoidActive = false;
  private clock = 0;

  constructor(
    scene: THREE.Scene,
    locale: Locale,
    private readonly resolve: CalloutResolver,
  ) {
    this.locale = locale;
    this.group.name = 'part_callouts';
    scene.add(this.group);
    for (let i = 0; i < CALLOUT_MAX_ACTIVE; i++) {
      const mat = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 40;
      sprite.raycast = () => {};
      this.group.add(sprite);
      this.slots.push({ sprite, mat, age: 0, active: false, side: 'player', slot: null, tex: '', priority: 0, key: '' });
    }
  }

  /** Number of cached textures (tests / leak checks). */
  get cachedTextures(): number {
    return this.cache.size;
  }

  get activeCount(): number {
    let n = 0;
    for (const s of this.slots) if (s.active) n++;
    return n;
  }

  setLocale(locale: Locale): void {
    if (locale === this.locale) return;
    this.locale = locale;
    this.stale = true;
    // tags already in the air keep the old text until they fade; their textures are freed afterwards
    for (const s of this.slots) {
      if (s.active) this.hide(s);
    }
    this.freeStale();
  }

  /**
   * Pops a tag over `part` on `side` (its `slot` when known). `now` is wall seconds. When all tags
   * are taken, a higher `priority` replaces the lowest one; an equal or lower one is dropped.
   */
  show(part: PartId, side: Side, slot: SlotId | null, now: number, priority = 1): boolean {
    const id = `${side}:${part}`;
    // the same part inside its cooldown: a more important report of it upgrades the tag already up
    const same = this.slots.find((s) => s.active && s.key === id);
    if (same && priority > same.priority) same.priority = priority;
    if (!this.limiter.ready(id, now)) return false;
    let free = this.slots.find((s) => !s.active);
    if (!free) {
      let low: Slot | null = null;
      for (const s of this.slots) if (!low || s.priority < low.priority || (s.priority === low.priority && s.age > low.age)) low = s;
      if (!low || low.priority >= priority) return false;
      this.hide(low);
      free = low;
    }
    this.limiter.commit(id, now);
    const key = `${this.locale}:${part}`;
    let tex = this.cache.get(key);
    if (!tex) {
      tex = drawTag(MESSAGES[this.locale].parts[part].name);
      this.cache.set(key, tex);
    }
    free.mat.map = tex;
    free.mat.needsUpdate = true;
    free.mat.opacity = 0;
    free.tex = key;
    free.key = id;
    free.priority = priority;
    free.side = side;
    free.slot = slot;
    free.age = 0;
    free.active = true;
    free.sprite.visible = true;
    return true;
  }

  /** The impact point of the latest hit: tags keep clear of the joule badge that pops up there. */
  setAvoid(x: number, y: number): void {
    this.avoidX = x;
    this.avoidY = y;
    this.avoidUntil = this.clock + 1;
    this.avoidActive = true;
  }

  /**
   * `camZ` keeps the tag readable without dwarfing the machine; `aspect` clamps width to <= 27% of
   * the viewport on narrow portrait phones.
   */
  update(dt: number, camZ: number, aspect = 16 / 9): void {
    const zoom = Math.min(3, Math.max(0.3, camZ * TAG_PER_Z));
    this.clock += dt;
    if (this.avoidActive && this.clock > this.avoidUntil) this.avoidActive = false;
    const maxW = 0.27 * 2 * camZ * TAG_TAN_HALF * Math.max(0.25, aspect);
    let tagW = WORLD_W * zoom;
    let tagH = WORLD_H * zoom;
    if (tagW > maxW) {
      const k = maxW / tagW;
      tagW *= k;
      tagH *= k;
    }
    let placed = 0;
    for (const s of this.slots) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= CALLOUT_LIFE) {
        this.hide(s);
        continue;
      }
      const u = s.age / CALLOUT_LIFE;
      this.resolve(s.side, s.slot, this.tmp);
      const rise = 0.34 + 0.38 * (1 - (1 - u) * (1 - u));
      const x = this.tmp.x;
      let y = this.tmp.y + rise * zoom;
      // stay above the joule badge at the impact point
      if (this.avoidActive && Math.abs(x - this.avoidX) < tagW / 2 + 0.03 * camZ) y = Math.max(y, this.avoidY + 0.05 * camZ + tagH / 2);
      // never sit on top of a tag already placed this frame
      for (let i = 0; i < placed; i++) {
        const o = this.placedPos[i];
        if (Math.abs(x - o.x) < tagW * 0.95 && Math.abs(y - o.y) < tagH * 1.1) y = o.y + tagH * 1.15;
      }
      const o = this.placedPos[placed++] ?? (this.placedPos[placed - 1] = new THREE.Vector2());
      o.set(x, y);
      s.sprite.position.set(x, y, 0.9);
      const pop = u < 0.12 ? 0.7 + 0.3 * (u / 0.12) : 1;
      s.sprite.scale.set(tagW * pop, tagH * pop, 1);
      s.mat.opacity = u < 0.12 ? u / 0.12 : u > 0.6 ? Math.max(0, 1 - (u - 0.6) / 0.4) : 1;
    }
    this.freeStale();
  }

  /** A new clash (or the prep page): tags vanish and cooldowns clear. */
  clear(): void {
    for (const s of this.slots) if (s.active) this.hide(s);
    this.limiter.reset();
    this.avoidActive = false;
    this.freeStale();
  }

  private hide(s: Slot): void {
    s.active = false;
    s.sprite.visible = false;
    s.mat.map = null;
    s.tex = '';
  }

  /** Disposes cached textures of other languages that no live tag still draws. */
  private freeStale(): void {
    if (!this.stale) return;
    let left = false;
    for (const [k, t] of this.cache) {
      if (k.startsWith(`${this.locale}:`)) continue;
      if (this.slots.some((s) => s.active && s.tex === k)) {
        left = true;
        continue;
      }
      t.dispose();
      this.cache.delete(k);
    }
    this.stale = left;
  }

  dispose(): void {
    for (const s of this.slots) {
      s.mat.map = null;
      s.mat.dispose();
    }
    for (const t of this.cache.values()) t.dispose();
    this.cache.clear();
    this.group.removeFromParent();
  }
}
