// Rules tests: npm test. They run the same simulation the browser runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RULES, Sim, type GameEvent, type Input } from "../src/game/sim.ts";
import { botInput } from "../src/game/bot.ts";
import { DEPOT, HILL, LIMIT, makeTown } from "../src/game/town.ts";

const DT = 1 / 60;
const idle: Input = { x: 0, z: 0, hook: false };

function run(sim: Sim, input: Input, seconds: number) {
  const events: GameEvent[] = [];
  for (let t = 0; t < seconds && !sim.over; t += DT) {
    sim.step(DT, input);
    events.push(...sim.events.splice(0));
  }
  return events;
}

/** Puts a stuck car at a set distance east of the truck on the flat garage lot. */
function withCar(distance: number) {
  const sim = new Sim(5);
  const car = sim.cars[0];
  Object.assign(car, { x: sim.truck.x + distance, z: sim.truck.z, time: 60 });
  return { sim, car };
}

test("a throw costs rope by distance", () => {
  const near = withCar(4), far = withCar(9);
  near.sim.step(DT, { ...idle, hook: true });
  far.sim.step(DT, { ...idle, hook: true });
  assert.equal(near.car.state, "hooked");
  assert.equal(far.car.state, "hooked");
  assert.ok(RULES.startRope - far.sim.rope > RULES.startRope - near.sim.rope);
});

test("a throw out of range costs nothing", () => {
  const { sim, car } = withCar(RULES.hookRange + 1);
  sim.step(DT, { ...idle, hook: true });
  assert.equal(car.state, "stuck");
  assert.equal(sim.rope, RULES.startRope);
});

test("towing a car onto the drop zone scores, returns rope and pumps water out", () => {
  const { sim, car } = withCar(4);
  assert.ok(Math.hypot(sim.truck.x - DEPOT.x, sim.truck.z - DEPOT.z) < DEPOT.r);
  sim.step(DT, { ...idle, hook: true });
  const rope = sim.rope;
  const events = run(sim, idle, 0.5);
  assert.ok(events.some((e) => e.type === "rescue"));
  assert.equal(car.state, "saved");
  assert.equal(sim.rescued, 1);
  assert.ok(sim.score >= 100);
  assert.equal(sim.rope, rope + RULES.ropePerRescue);
});

test("two cars in one tow score more than twice one car", () => {
  const { sim, car } = withCar(4);
  sim.cars.push({ ...car, id: 99, x: sim.truck.x - 4, state: "stuck" });
  sim.truck.z += 20;
  for (const c of sim.cars) c.z += 20;
  sim.step(DT, { ...idle, hook: true });
  sim.step(DT, { ...idle, hook: true });
  assert.equal(sim.chain.length, 2);
  sim.truck.x = DEPOT.x; sim.truck.z = DEPOT.z;
  run(sim, idle, 0.6);
  assert.equal(sim.rescued, 2);
  assert.ok(sim.score >= 400);
});

test("dark water floods the truck and lighter water drains it", () => {
  const sim = new Sim(3);
  sim.level = HILL + 1.6;
  run(sim, idle, 1);
  assert.ok(sim.flood > 0.1);
  const wet = sim.flood;
  sim.level = 3;
  run(sim, idle, 0.5);
  assert.ok(sim.flood < wet);
  sim.level = HILL + 3;
  run(sim, idle, 12);
  assert.equal(sim.over, "flood");
});

test("the round ends when the rope is gone", () => {
  const sim = new Sim(3);
  sim.rope = 0;
  sim.step(DT, idle);
  assert.equal(sim.over, "rope");
});

test("a throw that takes the last metre ends the round before anything can return rope", () => {
  const { sim, car } = withCar(4);
  sim.rope = sim.cost(car);
  // A coil under the truck and a delivery in the same place would both give rope back.
  sim.coils.push({ id: 98, x: sim.truck.x, z: sim.truck.z, life: 20 });
  sim.step(DT, { ...idle, hook: true });
  assert.deepEqual(sim.events.map((e) => e.type), ["hook", "end"]);
  run(sim, idle, 0.5);
  assert.equal(sim.over, "rope");
  assert.equal(sim.rope, 0);
  assert.equal(sim.score, 0);
});

test("a picked car out of range is refused, not swapped for a nearer one", () => {
  const { sim, car } = withCar(4);
  const far = { ...car, id: 99, z: car.z + 30 };
  sim.cars.push(far);
  sim.step(DT, { ...idle, hook: true, target: 99 });
  assert.equal(car.state, "stuck");
  assert.equal(far.state, "stuck");
  assert.equal(sim.rope, RULES.startRope);
  assert.ok(sim.events.some((e) => e.type === "nohook" && e.why === "range"));
  sim.step(DT, { ...idle, hook: true, target: car.id });
  assert.equal(car.state, "hooked");
});

test("the water rises faster at each storm level", () => {
  const sim = new Sim(8);
  const rise = (from: number) => {
    sim.time = from; sim.stage = 1 + Math.floor(from / RULES.stageSeconds);
    const a = sim.level;
    run(sim, idle, 2);
    return sim.level - a;
  };
  const first = rise(1), later = rise(91);
  assert.ok(first > 0 && later > first * 1.5);
});

test("the first car can be hooked without ever entering dark water, in 100 towns", () => {
  for (let s = 1; s <= 100; s++) {
    const sim = new Sim(s * 104729);
    const car = sim.cars[0];
    const open = (x: number, z: number) => Math.abs(x) <= LIMIT && Math.abs(z) <= LIMIT && sim.depth(x, z) < RULES.deep
      && !sim.town.rects.some((r) => Math.abs(x - r.x) < r.w / 2 + 1 && Math.abs(z - r.z) < r.d / 2 + 1);
    // Flood fill from the garage lot over a 1 m grid.
    const seen = new Set(["0,4"]);
    const queue: [number, number][] = [[0, 4]];
    let reached = false;
    while (queue.length && !reached) {
      const [x, z] = queue.pop()!;
      reached = Math.hypot(x - car.x, z - car.z) < RULES.hookRange - 1;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${x + dx},${z + dz}`;
        if (!seen.has(key) && open(x + dx, z + dz)) { seen.add(key); queue.push([x + dx, z + dz]); }
      }
    }
    assert.ok(reached, `town ${s}`);
  }
});

test("the garage lot is the highest ground, so every town has a safe start", () => {
  for (let s = 1; s <= 40; s++) {
    const town = makeTown(s);
    assert.ok(town.height(0, 0) > HILL - 0.2);
    assert.ok(town.height(LIMIT, LIMIT) < RULES.startLevel);
  }
});

test("a coin has to be driven to, and counts once", () => {
  for (let s = 1; s <= 60; s++) {
    const sim = new Sim(s * 104729);
    assert.equal(sim.coins.length, RULES.startCoins, `town ${s}`);
    const seen = new Set<number>();
    while (!sim.over && sim.time < 120) {
      sim.step(1 / 30, idle);
      for (const c of sim.coins) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        assert.ok(Math.hypot(c.x - sim.truck.x, c.z - sim.truck.z) >= RULES.coinAway - 0.01, `town ${s}`);
        assert.ok(!sim.town.rects.some((r) => Math.abs(c.x - r.x) < r.w / 2 + 1 && Math.abs(c.z - r.z) < r.d / 2 + 1), `town ${s}: coin inside a wall`);
      }
      assert.ok(sim.coins.length <= RULES.maxCoins);
    }
    // Waiting at the garage earns nothing.
    assert.equal(sim.collected, 0);
  }
  const sim = new Sim(4), coin = sim.coins[0];
  sim.truck.x = coin.x; sim.truck.z = coin.z;
  const events = run(sim, idle, 0.5);
  assert.equal(events.filter((e) => e.type === "coin").length, 1);
  assert.equal(sim.collected, 1);
  assert.ok(!sim.coins.includes(coin));
});

test("a good round is about 1000: 10 for a coin and 50 for a car, over 40 towns", () => {
  const pay = Array.from({ length: 40 }, (_, i) => {
    const sim = new Sim((i + 1) * 7919);
    while (!sim.over && sim.time < 900) { sim.step(1 / 30, botInput(sim, 5)); sim.events.length = 0; }
    return sim.collected * 10 + sim.rescued * 50;
  }).sort((a, b) => a - b);
  assert.ok(pay[20] > 700 && pay[20] < 1300, `median ${pay[20]}`);
});

test("rounds always end, and a simple driver scores in every one of 12 towns", () => {
  const ends = new Set<string>();
  for (let s = 1; s <= 12; s++) {
    const sim = new Sim(s * 7919);
    while (!sim.over && sim.time < 600) {
      sim.step(1 / 30, botInput(sim, s % 2 ? 5 : 9));
      sim.events.length = 0;
      assert.ok(Math.abs(sim.truck.x) <= LIMIT && Math.abs(sim.truck.z) <= LIMIT);
      assert.ok(sim.rope >= 0);
    }
    assert.ok(sim.over, `town ${s} never ended`);
    assert.ok(sim.score > 0, `town ${s} scored nothing`);
    ends.add(sim.over!);
  }
  assert.deepEqual([...ends].sort(), ["flood", "rope"]);
});
