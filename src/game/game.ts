// Ties the simulation to the screen, the speakers and the player's hands.
import { Overlay, type Box, type Stick } from "./overlay.ts";
import { Scene } from "./scene.ts";
import { RULES, Sim, type EndReason, type GameEvent } from "./sim.ts";
import { Sound } from "./audio.ts";
import { load, save } from "./store.ts";

export type Phase = "menu" | "play" | "pause" | "ending" | "over";
export interface Hint { text: string; tone: "plain" | "warn" }

export interface Snapshot {
  phase: Phase;
  score: number;
  best: number;
  newBest: boolean;
  rope: number;
  flood: number;
  stage: number;
  coins: number;
  rescued: number;
  bestChain: number;
  reason: EndReason | null;
  /** Rope a throw would use now, or null when no car is in range. */
  cost: number | null;
  hint: Hint | null;
  muted: boolean;
  touch: boolean;
}

const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
};

declare global {
  interface Window {
    /** Put on the page by an arcade that shows the game. Missing everywhere else, and the game plays the same without it. */
    PlayToEarn?: { start(): void; coin(): void; task(): void; end(): void };
  }
}

export class Game {
  snapshot: Snapshot;
  sim: Sim;
  /** Set by the interface after each layout change. */
  covered: Box[] = [];
  private scene: Scene;
  private overlay: Overlay;
  private sound: Sound;
  private phase: Phase = "menu";
  private keys = new Set<string>();
  private stick: (Stick & { id: number; at: number }) | null = null;
  private mouse: { x: number; y: number; id: number; at: number; sx: number; sy: number } | null = null;
  private wantHook = false;
  private hookTarget: number | undefined;
  private touch = window.matchMedia("(pointer: coarse)").matches;
  private reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  private best = Number(load("best")) || 0;
  private newBest = false;
  private toast: (Hint & { left: number }) | null = null;
  private endWait = 0;
  private raf = 0;
  private last = 0;
  private sinceEmit = 0;
  private time = 0;
  private fresh = true;
  private stage: HTMLElement;
  private onChange: (s: Snapshot) => void;
  private observer: ResizeObserver;
  private stop = new AbortController();

  constructor(stage: HTMLElement, view: HTMLCanvasElement, flat: HTMLCanvasElement, onChange: (s: Snapshot) => void) {
    this.stage = stage;
    this.onChange = onChange;
    this.scene = new Scene(view);
    this.overlay = new Overlay(flat);
    this.sound = new Sound(load("muted") === "1");
    this.sim = new Sim(seed());
    this.scene.setTown(this.sim);
    this.snapshot = this.read();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(stage);
    this.resize();
    this.listen(view);
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---- Commands from the interface ----

  start = () => {
    // Start over leaves the round that was paused, so that one ends first.
    if (this.phase === "pause") window.PlayToEarn?.end();
    this.sound.start();
    this.sound.begin();
    // The town behind the menu is the first round's town. Later rounds get a new one.
    if (!this.fresh) {
      this.sim = new Sim(seed());
      this.scene.setTown(this.sim);
    }
    this.fresh = false;
    this.newBest = false;
    this.toast = null;
    this.overlay.pops = [];
    this.release();
    this.setPhase("play");
    window.PlayToEarn?.start();
  };

  pause = () => {
    if (this.phase !== "play") return;
    this.release();
    this.setPhase("pause");
  };

  resume = () => {
    if (this.phase !== "pause") return;
    this.sound.start();
    this.sound.click();
    this.release();
    this.setPhase("play");
  };

  toggleMute = () => {
    this.sound.setMuted(!this.sound.muted);
    save("muted", this.sound.muted ? "1" : "0");
    this.sound.start();
    if (!this.sound.muted) this.sound.click();
    this.emit();
  };

  hook = (target?: number) => {
    if (this.phase !== "play") return;
    this.wantHook = true;
    this.hookTarget = target;
  };

  destroy() {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.stop.abort();
    this.scene.dispose();
  }

  // ---- State out ----

  private setPhase(p: Phase) {
    this.phase = p;
    this.emit();
  }

  private emit() {
    this.snapshot = this.read();
    this.onChange(this.snapshot);
  }

  private read(): Snapshot {
    const s = this.sim;
    const t = s.target();
    return {
      phase: this.phase, score: s.score, best: this.best, newBest: this.newBest,
      rope: s.rope, flood: Math.round(s.flood * 50) / 50, stage: s.stage, coins: s.collected, rescued: s.rescued, bestChain: s.bestChain,
      reason: s.over, cost: t && s.chain.length < RULES.maxChain ? s.cost(t) : null,
      hint: this.phase === "play" ? this.hint() : null, muted: this.sound.muted, touch: this.touch,
    };
  }

  private hint(): Hint | null {
    const s = this.sim;
    const wet = s.depth(s.truck.x, s.truck.z) > RULES.deep;
    if (wet && s.flood > 0.3) return { text: "Engine flooding. Drive to lighter water.", tone: "warn" };
    if (this.toast) return this.toast;
    const next = s.chain.length < RULES.maxChain ? s.target() : null;
    if (next && s.cost(next) === s.rope) return { text: "That throw uses your last rope and ends the round.", tone: "warn" };
    if (s.rope <= 5 && s.chain.length === 0) return { text: `Only ${s.rope} m of rope left. Get close first.`, tone: "warn" };
    if (s.rescued > 0) return null;
    if (s.chain.length) return { text: "Tow the car to the garage.", tone: "plain" };
    if (s.target()) return { text: this.touch ? "Tap Hook. Closer throws use less rope." : "Press Space. Closer throws use less rope.", tone: "plain" };
    return { text: "Follow the timer to a stuck car.", tone: "plain" };
  }

  // ---- Loop ----

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const ms = this.last ? now - this.last : 16;
    this.last = now;
    const dt = Math.min(0.1, ms / 1000);
    const live = this.phase !== "pause";
    if (live) this.time += dt;
    const reduced = this.reducedQuery.matches;

    if (this.phase === "play") this.simulate(dt);
    else if (this.phase === "ending") {
      // The rules have stopped, but a last throw still flies to its car.
      for (const c of this.sim.chain) c.age += dt;
      if ((this.endWait -= dt) <= 0) this.setPhase("over");
    }
    if (this.toast && (this.toast.left -= dt) <= 0) this.toast = null;

    const playing = this.phase === "play";
    this.scene.render(this.sim, live ? dt : 0, this.phase === "menu" ? "menu" : "play", reduced);
    this.overlay.draw(this.sim, this.scene, live ? dt : 0, { playing: playing || this.phase === "pause", reduced, stick: this.stick, covered: this.covered, time: this.time });
    this.sound.update({ playing, speed: this.sim.truck.speed, flood: this.sim.flood, stage: this.sim.stage });
    if (playing) this.scene.tune(ms);
    this.sinceEmit += dt;
    if (playing && this.sinceEmit > 0.1) { this.sinceEmit = 0; this.emit(); }
  };

  private simulate(dt: number) {
    const steps = Math.max(1, Math.ceil(dt * 60 - 0.01));
    for (let i = 0; i < steps; i++) {
      const d = this.direction();
      this.sim.step(dt / steps, { ...d, hook: this.wantHook, target: this.hookTarget });
      this.wantHook = false;
      this.hookTarget = undefined;
      for (const e of this.sim.events) this.react(e);
      this.sim.events.length = 0;
      if (this.phase !== "play") break;
    }
  }

  private direction() {
    let x = 0, z = 0;
    for (const k of this.keys) { x += KEYS[k][0]; z += KEYS[k][1]; }
    if (x || z) { const d = Math.hypot(x, z); return { x: x / d, z: z / d }; }
    if (this.stick) {
      const dx = this.stick.x - this.stick.ox, dy = this.stick.y - this.stick.oy, d = Math.hypot(dx, dy);
      if (d < 7) return { x: 0, z: 0 };
      const m = Math.min(1, d / 34);
      return { x: (dx / d) * m, z: (dy / d) * m };
    }
    if (this.mouse && performance.now() - this.mouse.at > 110) {
      const t = this.sim.truck;
      const p = this.scene.pick(this.mouse.x, this.mouse.y, this.scene.carHeight(this.sim, t));
      const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz);
      if (d < 1.4) return { x: 0, z: 0 };
      const m = Math.min(1, d / 4);
      return { x: (dx / d) * m, z: (dz / d) * m };
    }
    return { x: 0, z: 0 };
  }

  private react(e: GameEvent) {
    const s = this.sim, { scene, sound, overlay } = this;
    const top = (c: { x: number; z: number }) => ({ x: c.x, y: scene.carHeight(s, c) + 2.6, z: c.z });
    switch (e.type) {
      case "hook":
        sound.throwRope();
        overlay.pops.push({ text: `-${e.cost} m`, ...top(s.truck), age: 0, tone: "bad" });
        break;
      case "latch":
        sound.latch();
        if (s.depth(e.car.x, e.car.z) > 0) scene.splash(e.car.x, e.car.z, s.level, 14);
        break;
      case "nohook":
        sound.deny();
        this.say(e.why === "range" ? "Too far to hook. Drive nearer." : e.why === "rope" ? "Not enough rope from here. Drive nearer." : "Three cars is the limit. Tow them in.", "plain");
        break;
      case "rescue": {
        const n = e.cars.length;
        // Every car delivered is one task.
        for (let i = 0; i < n; i++) window.PlayToEarn?.task();
        sound.rescue(n);
        scene.confetti(0, scene.depotTop(s).y, -1.6, 26 + n * 14);
        overlay.pops.push({ text: n > 1 ? `+${e.points} for ${n} cars` : `+${e.points}`, x: 0, y: scene.depotTop(s).y, z: 1, age: 0, tone: "good" });
        if (s.rescued === n) this.say("Rescued. Tow up to three cars at once for more points.", "plain", 4);
        else this.say(n > 1 ? `${n} cars rescued.` : "Car rescued.", "plain", 1.6);
        break;
      }
      case "lost":
        sound.lost();
        overlay.pops.push({ text: "Too late", ...top(e.car), age: 0, tone: "bad" });
        this.say("Time ran out. The driver left by balloon.", "plain");
        break;
      case "coil":
        sound.coil();
        overlay.pops.push({ text: `+${RULES.ropePerCoil} m rope`, x: e.x, y: scene.carHeight(s, e) + 2, z: e.z, age: 0, tone: "good" });
        break;
      case "coin":
        window.PlayToEarn?.coin();
        sound.coin();
        scene.glitter(e.x, scene.carHeight(s, e) + 1.2, e.z);
        overlay.pops.push({ text: "+1 coin", x: e.x, y: scene.carHeight(s, e) + 2.4, z: e.z, age: 0, tone: "good" });
        break;
      case "bump": sound.bump(e.force); scene.bump(e.force); break;
      case "splash": sound.splash(); scene.splash(s.truck.x, s.truck.z, s.level, 9); break;
      case "stage": sound.stage(); this.say(`Storm level ${e.stage}. The water rises faster.`, "plain", 2.6); break;
      case "end":
        window.PlayToEarn?.end();
        // Another tab may have saved a higher score since this one loaded.
        this.best = Math.max(this.best, Number(load("best")) || 0);
        this.newBest = s.score > this.best;
        if (this.newBest) { this.best = s.score; save("best", String(s.score)); }
        sound.over(this.newBest);
        if (e.reason === "flood") scene.splash(s.truck.x, s.truck.z, s.level, 24, 1.4);
        this.endWait = 1.1;
        this.release();
        this.setPhase("ending");
    }
  }

  private say(text: string, tone: Hint["tone"], left = 2.2) {
    this.toast = { text, tone, left };
  }

  // ---- Input ----

  private release() {
    this.keys.clear();
    this.stick = null;
    this.mouse = null;
    this.wantHook = false;
  }

  private listen(view: HTMLCanvasElement) {
    const on = { signal: this.stop.signal };
    window.addEventListener("keydown", (e) => this.keyDown(e), on);
    window.addEventListener("keyup", (e) => this.keys.delete(e.code), on);
    window.addEventListener("blur", () => this.pause(), on);
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.pause(); }, on);

    const local = (e: PointerEvent) => { const r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    view.addEventListener("pointerdown", (e) => {
      if (this.phase !== "play") return;
      e.preventDefault();
      this.stage.focus({ preventScroll: true });
      const p = local(e);
      this.setTouch(e.pointerType !== "mouse");
      if (e.pointerType === "mouse") {
        if (e.button === 2) return this.hook();
        this.mouse = { ...p, sx: p.x, sy: p.y, id: e.pointerId, at: e.timeStamp };
      } else if (!this.stick) this.stick = { ox: p.x, oy: p.y, ...p, id: e.pointerId, at: e.timeStamp };
      view.setPointerCapture(e.pointerId);
    }, on);
    view.addEventListener("pointermove", (e) => {
      const p = local(e);
      if (this.mouse?.id === e.pointerId) Object.assign(this.mouse, p);
      const s = this.stick;
      if (s?.id === e.pointerId) {
        Object.assign(s, p);
        // The base follows a long drag, so reversing never needs a long swipe back.
        const dx = s.x - s.ox, dy = s.y - s.oy, d = Math.hypot(dx, dy);
        if (d > 60) { s.ox += (dx / d) * (d - 60); s.oy += (dy / d) * (d - 60); }
      }
    }, on);
    const lift = (e: PointerEvent) => {
      // Event times, not handler times: a slow frame must not turn a tap into a hold.
      const now = e.timeStamp;
      const m = this.mouse, s = this.stick;
      if (m?.id === e.pointerId) {
        if (now - m.at < 240 && Math.hypot(m.x - m.sx, m.y - m.sy) < 8) this.tapCar(m.x, m.y);
        this.mouse = null;
      }
      if (s?.id === e.pointerId) {
        if (now - s.at < 240 && Math.hypot(s.x - s.ox, s.y - s.oy) < 12) this.tapCar(s.x, s.y);
        this.stick = null;
      }
    };
    view.addEventListener("pointerup", lift, on);
    view.addEventListener("pointercancel", () => { this.mouse = null; this.stick = null; }, on);
    this.stage.addEventListener("contextmenu", (e) => e.preventDefault(), on);
  }

  private tapCar(x: number, y: number) {
    let near = 52, id: number | undefined;
    for (const c of this.sim.cars) {
      if (c.state !== "stuck") continue;
      const p = this.scene.project(c.x, this.scene.carHeight(this.sim, c) + 1, c.z);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < near) { near = d; id = c.id; }
    }
    if (id !== undefined) this.hook(id);
  }

  private setTouch(t: boolean) {
    if (this.touch !== t) { this.touch = t; this.emit(); }
  }

  private keyDown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "KeyM" && !e.repeat) return this.toggleMute();
    if (e.code === "KeyP" || e.code === "Escape") {
      if (e.repeat) return;
      if (this.phase === "play") this.pause();
      else this.resume();
      return;
    }
    if (e.code === "KeyR" && !e.repeat && (this.phase === "over" || this.phase === "pause")) return this.start();
    if (this.phase !== "play") return;
    if (KEYS[e.code]) {
      e.preventDefault();
      this.keys.add(e.code);
      this.setTouch(false);
      return;
    }
    if (e.code === "Space" || e.code === "Enter" || e.code === "KeyE") {
      // A focused button keeps its own Space and Enter.
      const el = document.activeElement;
      if (el instanceof HTMLButtonElement && e.code !== "KeyE") return;
      e.preventDefault();
      if (!e.repeat) this.hook();
    }
  }

  private resize() {
    const r = this.stage.getBoundingClientRect();
    this.scene.resize(r.width, r.height);
    this.overlay.resize(r.width, r.height);
  }
}

function seed() {
  return Math.floor(Math.random() * 2 ** 31);
}
