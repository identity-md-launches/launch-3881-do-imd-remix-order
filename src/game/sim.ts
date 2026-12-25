// Game rules. No DOM, no rendering: the browser and the tests run the same code.
import { BLOCKS, DEPOT, LIMIT, PITCH, makeRng, makeTown, type Rng, type Town } from "./town.ts";

export const RULES = {
  startRope: 26,
  maxRope: 60,
  /** Centre to centre, in metres. */
  hookRange: 10,
  maxChain: 3,
  ropePerRescue: 1,
  ropePerCoil: 6,
  /** Water deeper than this is drawn dark and gets into the engine. */
  deep: 0.55,
  startLevel: 1.25,
  stageSeconds: 30,
  pumpPerRescue: 0.07,
  topSpeed: 11.5,
  /** Coins on the map: how many at the start and at most, seconds between new ones, seconds each one stays. */
  startCoins: 5,
  maxCoins: 8,
  coinEvery: 3.6,
  coinLife: 36,
  /** A new coin is never closer to the truck than this, so every coin has to be driven to. */
  coinAway: 12,
  coinReach: 2.3,
} as const;

export type CarKind = 0 | 1 | 2 | 3;
export type CarState = "stuck" | "hooked" | "saved" | "lost";

export interface Car {
  id: number;
  kind: CarKind;
  tint: number;
  x: number;
  z: number;
  heading: number;
  state: CarState;
  time: number;
  limit: number;
  /** Rope between this car and whatever pulls it. */
  line: number;
  /** Seconds since the last state change, for animation. */
  age: number;
}

export interface Coil { id: number; x: number; z: number; life: number }
export interface Coin { id: number; x: number; z: number; life: number }

export type EndReason = "flood" | "rope";

export type GameEvent =
  | { type: "hook"; car: Car; cost: number }
  | { type: "latch"; car: Car }
  | { type: "nohook"; why: "range" | "rope" | "full" }
  | { type: "rescue"; cars: Car[]; points: number }
  | { type: "lost"; car: Car; hooked: boolean }
  | { type: "coil"; x: number; z: number }
  | { type: "coin"; x: number; z: number }
  | { type: "bump"; force: number }
  | { type: "splash" }
  | { type: "stage"; stage: number }
  | { type: "end"; reason: EndReason };

export interface Input { x: number; z: number; hook: boolean; target?: number }

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Sim {
  town: Town;
  rng: Rng;
  time = 0;
  stage = 1;
  level: number = RULES.startLevel;
  pump = 0;
  rope: number = RULES.startRope;
  /** Water in the engine, 0 to 1. The round ends at 1. */
  flood = 0;
  score = 0;
  rescued = 0;
  bestChain = 0;
  over: EndReason | null = null;
  truck = { x: 0, z: 2.2, heading: Math.PI / 2, speed: 0 };
  cars: Car[] = [];
  chain: Car[] = [];
  coils: Coil[] = [];
  coins: Coin[] = [];
  /** Coins collected in this round. */
  collected = 0;
  events: GameEvent[] = [];
  private nextCar = 0;
  private nextCoil = 12;
  private nextCoin: number = RULES.coinEvery;
  /** Coins draw from their own numbers, so they do not change which cars and coils a town gets. */
  private coinRng: Rng;
  private ids = 1;
  private wasWet = false;

  constructor(seed: number) {
    this.town = makeTown(seed);
    this.rng = makeRng(seed ^ 0x5bd1e995);
    this.coinRng = makeRng(seed ^ 0x2c1b3c6d);
    // The first car waits on a street close to the garage, so the first rescue is quick.
    this.spawnCar(true);
    this.nextCar = 5;
    for (let i = 0; i < RULES.startCoins; i++) this.spawnCoin();
  }

  depth(x: number, z: number) {
    return this.level - this.town.height(x, z);
  }

  /** Rope a throw to this car would use, in metres. */
  cost(car: Car) {
    const d = Math.hypot(car.x - this.truck.x, car.z - this.truck.z);
    return Math.max(1, Math.round(d - 1.5));
  }

  inRange(car: Car) {
    return car.state === "stuck" && Math.hypot(car.x - this.truck.x, car.z - this.truck.z) <= RULES.hookRange;
  }

  /** The car a throw would go to: nearest in range. */
  target(): Car | null {
    let best: Car | null = null;
    let bd = Infinity;
    for (const c of this.cars) {
      if (!this.inRange(c)) continue;
      const d = Math.hypot(c.x - this.truck.x, c.z - this.truck.z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  step(dt: number, input: Input) {
    if (this.over) return;
    this.time += dt;
    this.advanceWater(dt);
    this.drive(dt, input);
    if (input.hook) this.throwHook(input.target);
    // The round is over the moment the rope is gone, even with a car on the hook.
    if (this.rope <= 0) return this.end("rope");
    this.tow(dt);
    this.updateCars(dt);
    this.updateCoils(dt);
    this.updateCoins(dt);
    this.deliver();
    this.checkEngine(dt);
  }

  private end(reason: EndReason) {
    this.over = reason;
    this.events.push({ type: "end", reason });
  }

  private advanceWater(dt: number) {
    const stage = 1 + Math.floor(this.time / RULES.stageSeconds);
    if (stage !== this.stage) {
      this.stage = stage;
      this.events.push({ type: "stage", stage });
    }
    const rate = 0.013 + 0.0045 * (this.stage - 1);
    this.level += rate * dt;
    if (this.pump > 0) {
      const out = Math.min(this.pump, 0.1 * dt);
      this.pump -= out;
      this.level = Math.max(RULES.startLevel, this.level - out);
    }
  }

  private drive(dt: number, input: Input) {
    const t = this.truck;
    const mag = Math.min(1, Math.hypot(input.x, input.z));
    const wet = this.depth(t.x, t.z);
    let top: number = RULES.topSpeed * (1 - 0.08 * this.chain.length);
    if (wet > RULES.deep) top *= clamp(0.72 - (wet - RULES.deep) * 0.2, 0.5, 0.72);
    else if (wet > 0) top *= 0.92;
    let want = 0;
    if (mag > 0.08) {
      const diff = wrap(Math.atan2(input.z, input.x) - t.heading);
      const turn = 5.2 * dt;
      t.heading = wrap(t.heading + clamp(diff, -turn, turn));
      want = top * mag * (Math.abs(diff) > 1.4 ? 0.3 : Math.abs(diff) > 0.6 ? 0.7 : 1);
    }
    const rate = want > t.speed ? 17 : 24;
    t.speed += clamp(want - t.speed, -rate * dt, rate * dt);
    t.x += Math.cos(t.heading) * t.speed * dt;
    t.z += Math.sin(t.heading) * t.speed * dt;

    const bx = t.x, bz = t.z;
    this.pushOut(t, 1);
    for (const c of this.cars) {
      if (c.state !== "stuck") continue;
      const dx = t.x - c.x, dz = t.z - c.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d < 2) { t.x = c.x + (dx / d) * 2; t.z = c.z + (dz / d) * 2; }
    }
    t.x = clamp(t.x, -LIMIT, LIMIT);
    t.z = clamp(t.z, -LIMIT, LIMIT);
    const px = t.x - bx, pz = t.z - bz;
    const push = Math.hypot(px, pz);
    if (push > 1e-4) {
      // Only the part of the speed that points into the wall is lost, so the truck slides along it.
      const into = -(Math.cos(t.heading) * px + Math.sin(t.heading) * pz) / push;
      if (into > 0.35 && t.speed > 5) this.events.push({ type: "bump", force: into * t.speed });
      t.speed *= 1 - clamp(into, 0, 1) * 0.35;
    }
    const isWet = wet > 0.08;
    if (isWet && !this.wasWet && t.speed > 4) this.events.push({ type: "splash" });
    this.wasWet = isWet;
  }

  private pushOut(p: { x: number; z: number }, r: number) {
    for (const q of this.town.rects) {
      const nx = clamp(p.x, q.x - q.w / 2, q.x + q.w / 2);
      const nz = clamp(p.z, q.z - q.d / 2, q.z + q.d / 2);
      const dx = p.x - nx, dz = p.z - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        p.x = nx + (dx / d) * r;
        p.z = nz + (dz / d) * r;
      } else {
        const ox = q.w / 2 + r - Math.abs(p.x - q.x);
        const oz = q.d / 2 + r - Math.abs(p.z - q.z);
        if (ox < oz) p.x += p.x < q.x ? -ox : ox;
        else p.z += p.z < q.z ? -oz : oz;
      }
    }
    for (const c of this.town.circles) {
      const dx = p.x - c.x, dz = p.z - c.z;
      const d = Math.hypot(dx, dz);
      if (d < c.r + r && d > 1e-6) {
        p.x = c.x + (dx / d) * (c.r + r);
        p.z = c.z + (dz / d) * (c.r + r);
      }
    }
  }

  private throwHook(id?: number) {
    // A picked car is a choice: out of range it is refused, never swapped for a nearer one.
    const car = id === undefined ? this.target() : this.cars.find((c) => c.id === id && this.inRange(c));
    if (!car) return void this.events.push({ type: "nohook", why: "range" });
    if (this.chain.length >= RULES.maxChain) return void this.events.push({ type: "nohook", why: "full" });
    const cost = this.cost(car);
    if (cost > this.rope) return void this.events.push({ type: "nohook", why: "rope" });
    this.rope -= cost;
    const last = this.chain[this.chain.length - 1] ?? this.truck;
    car.state = "hooked";
    car.age = 0;
    car.line = Math.hypot(car.x - last.x, car.z - last.z);
    this.chain.push(car);
    this.events.push({ type: "hook", car, cost });
  }

  private tow(dt: number) {
    let lead: { x: number; z: number } = this.truck;
    for (const c of this.chain) {
      const flying = c.age < 0.28;
      if (!flying) {
        // The winch reels the car in, then the rope holds its length.
        c.line = Math.max(3.1, c.line - 9 * dt);
        const dx = lead.x - c.x, dz = lead.z - c.z;
        const d = Math.hypot(dx, dz) || 1;
        if (d > c.line) {
          const pull = d - c.line;
          c.x += (dx / d) * pull;
          c.z += (dz / d) * pull;
          const diff = wrap(Math.atan2(dz, dx) - c.heading);
          c.heading = wrap(c.heading + diff * Math.min(1, 9 * dt));
          const fx = c.x, fz = c.z;
          this.pushOut(c, 0.85);
          // A car wedged behind a corner slips past it instead of stretching the rope forever.
          if (Math.hypot(lead.x - c.x, lead.z - c.z) > c.line + 2.5) { c.x = fx; c.z = fz; }
        }
        // The truck nudges a towed car aside instead of driving through it.
        const tx = c.x - this.truck.x, tz = c.z - this.truck.z;
        const td = Math.hypot(tx, tz) || 1;
        if (td < 2.4) {
          c.x = this.truck.x + (tx / td) * 2.4;
          c.z = this.truck.z + (tz / td) * 2.4;
          this.pushOut(c, 0.85);
        }
      }
      lead = c;
    }
  }

  private updateCars(dt: number) {
    for (const c of this.cars) {
      const before = c.age;
      c.age += dt;
      if (c.state === "hooked" && before < 0.28 && c.age >= 0.28) this.events.push({ type: "latch", car: c });
      if (c.state !== "stuck" && c.state !== "hooked") continue;
      c.time -= dt;
      if (c.time > 0) continue;
      const hooked = c.state === "hooked";
      c.state = "lost";
      c.age = 0;
      this.chain = this.chain.filter((o) => o !== c);
      this.events.push({ type: "lost", car: c, hooked });
    }
    this.cars = this.cars.filter((c) => (c.state === "saved" || c.state === "lost" ? c.age < 2.6 : true));

    this.nextCar -= dt;
    const waiting = this.cars.filter((c) => c.state === "stuck").length;
    const cap = Math.min(5, 2 + Math.floor(this.stage / 2));
    if (waiting === 0) this.nextCar = Math.min(this.nextCar, 1);
    if (this.nextCar <= 0 && waiting < cap) {
      this.spawnCar(false);
      this.nextCar = Math.max(4, 8.5 - this.stage * 0.6);
    }
  }

  /** A street position whose depth is within the band, away from the truck and other cars. */
  private findSpot(minD: number, maxD: number, far: number, near: number, rng = this.rng) {
    const span = BLOCKS * PITCH;
    let best: { x: number; z: number } | null = null;
    let bestMiss = Infinity;
    for (let i = 0; i < 70; i++) {
      const a = Math.floor(rng() * (BLOCKS + 1)) * PITCH - span / 2;
      const b = (rng() - 0.5) * span;
      const off = (rng() - 0.5) * 2;
      const [x, z] = rng() < 0.5 ? [a + off, b] : [b, a + off];
      const r = Math.hypot(x, z);
      if (r < 9.5) continue;
      if (this.town.rects.some((q) => Math.abs(x - q.x) < q.w / 2 + 1.5 && Math.abs(z - q.z) < q.d / 2 + 1.5)) continue;
      if (this.cars.some((c) => Math.hypot(c.x - x, c.z - z) < 6) || this.coils.some((c) => Math.hypot(c.x - x, c.z - z) < 4) || this.coins.some((c) => Math.hypot(c.x - x, c.z - z) < 4)) continue;
      const d = this.depth(x, z);
      let miss = d < minD ? minD - d : d > maxD ? d - maxD : 0;
      const td = Math.hypot(this.truck.x - x, this.truck.z - z);
      if (td < near) miss += (near - td) * 0.3;
      if (r > far) miss += (r - far) * 0.1;
      if (miss < bestMiss) { bestMiss = miss; best = { x, z }; }
      if (miss === 0) break;
    }
    return best;
  }

  private spawnCar(first: boolean) {
    const deepest = Math.min(1.5, 0.5 + this.stage * 0.17);
    const spot = first ? this.findSpot(-0.2, 0.45, 40, 0) : this.findSpot(0.1, deepest, 60, 11);
    if (!spot) return;
    const limit = first ? 60 : Math.max(20, 42 - this.stage * 2.4);
    this.cars.push({
      id: this.ids++,
      kind: Math.floor(this.rng() * 4) as CarKind,
      tint: Math.floor(this.rng() * 5),
      ...spot,
      heading: this.rng() * Math.PI * 2,
      state: "stuck",
      time: limit,
      limit,
      line: 0,
      age: 0,
    });
  }

  private updateCoils(dt: number) {
    this.nextCoil -= dt;
    if (this.nextCoil <= 0 && this.coils.length < 2) {
      const spot = this.findSpot(-0.6, 0.5, 60, 8);
      if (spot) this.coils.push({ id: this.ids++, ...spot, life: 24 });
      this.nextCoil = 13 + this.stage;
    }
    const t = this.truck;
    this.coils = this.coils.filter((c) => {
      c.life -= dt;
      if (Math.hypot(c.x - t.x, c.z - t.z) < 2) {
        this.rope = Math.min(RULES.maxRope, this.rope + RULES.ropePerCoil);
        this.events.push({ type: "coil", x: c.x, z: c.z });
        return false;
      }
      return c.life > 0;
    });
  }

  private spawnCoin() {
    const spot = this.findSpot(-6, 0.5, 60, RULES.coinAway, this.coinRng);
    // Late in a round little dry road is left. A spot next to the truck is skipped, not used.
    if (!spot || Math.hypot(spot.x - this.truck.x, spot.z - this.truck.z) < RULES.coinAway) return;
    this.coins.push({ id: this.ids++, ...spot, life: RULES.coinLife });
  }

  private updateCoins(dt: number) {
    this.nextCoin -= dt;
    if (this.nextCoin <= 0) {
      if (this.coins.length < RULES.maxCoins) this.spawnCoin();
      this.nextCoin = RULES.coinEvery;
    }
    const t = this.truck;
    this.coins = this.coins.filter((c) => {
      c.life -= dt;
      if (Math.hypot(c.x - t.x, c.z - t.z) < RULES.coinReach) {
        this.collected++;
        this.events.push({ type: "coin", x: c.x, z: c.z });
        return false;
      }
      return c.life > 0;
    });
  }

  private deliver() {
    if (!this.chain.length) return;
    if (Math.hypot(this.truck.x - DEPOT.x, this.truck.z - DEPOT.z) > DEPOT.r) return;
    if (this.chain[this.chain.length - 1].age < 0.3) return;
    const cars = this.chain;
    const n = cars.length;
    let points = 0;
    for (const c of cars) {
      points += (100 + Math.ceil(c.time) * 5) * n;
      c.state = "saved";
      c.age = 0;
    }
    this.chain = [];
    this.score += points;
    this.rescued += n;
    this.bestChain = Math.max(this.bestChain, n);
    this.rope = Math.min(RULES.maxRope, this.rope + RULES.ropePerRescue * n);
    this.pump += RULES.pumpPerRescue * n;
    this.events.push({ type: "rescue", cars, points });
  }

  private checkEngine(dt: number) {
    if (this.over) return;
    const d = this.depth(this.truck.x, this.truck.z);
    if (d > RULES.deep) this.flood += dt * (0.1 + 0.26 * clamp((d - RULES.deep) / 1.1, 0, 1));
    else this.flood -= dt * (d > 0 ? 0.14 : 0.24);
    this.flood = Math.max(0, this.flood);
    if (this.flood >= 1) { this.flood = 1; this.end("flood"); }
  }
}
