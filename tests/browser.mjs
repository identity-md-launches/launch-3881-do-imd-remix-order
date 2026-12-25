// Plays the built export in Chromium with real keys, mouse and touch.
//   PLAYWRIGHT=/path/to/playwright/index.mjs node tests/browser.mjs [case ...]
// Playwright is not a dependency of the game. State is read through the #debug handle; input is real.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { Sim } from "../src/game/sim.ts";
import { makeTown } from "../src/game/town.ts";
import { botInput } from "../src/game/bot.ts";

const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : "playwright");
const shots = process.env.SHOTS;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/frame.html") {
    res.setHeader("content-type", "text/html");
    return res.end('<body style="margin:0"><iframe src="./game/#debug" sandbox="allow-scripts" style="border:0;width:100vw;height:100vh;display:block"></iframe>');
  }
  if (!path.startsWith("/game/")) return res.writeHead(404).end();
  const file = path.slice(6) || "index.html";
  try {
    const body = await readFile(join("dist", file));
    res.setHeader("content-type", types[extname(file)] ?? "application/octet-stream");
    res.end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });

const phone = { hasTouch: true, isMobile: true };
const results = [];
const check = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : `: ${detail}`}`); };

async function open(name, options, path = "/game/#debug", init = null) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  if (init) await page.addInitScript(init);
  page.problems = [];
  page.on("pageerror", (e) => page.problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") page.problems.push(m.text()); });
  page.on("request", (r) => { if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) page.problems.push(`outside request ${r.url()}`); });
  page.on("response", (r) => { if (r.status() >= 400) page.problems.push(`${r.status()} ${r.url()}`); });
  await page.goto(origin + path);
  page.done = async () => { check(`${name}: no errors or outside requests`, page.problems.length === 0, page.problems.join(" | ")); await context.close(); };
  page.shot = (n) => (shots ? page.screenshot({ path: join(shots, `${n}.png`) }) : null);
  return page;
}
const peek = (page) => page.evaluate(() => {
  const { sim: s, phase, snapshot } = window.gameDebug;
  return { phase, hint: snapshot.hint?.text ?? null, sim: { truck: s.truck, cars: s.cars, coils: s.coils, chain: s.chain, rope: s.rope, flood: s.flood, level: s.level, time: s.time, score: s.score, rescued: s.rescued, collected: s.collected, over: s.over }, seed: s.town.seed };
});
const phaseIs = (page, p, ms = 8000) => page.waitForFunction((v) => window.gameDebug.phase === v, p, { timeout: ms }).then(() => true, () => false);

/** Waits for game time, because software rendering can run slower than real time. */
const play = async (page, seconds) => {
  const target = page.frames().at(-1);
  const from = await target.evaluate(() => window.gameDebug.sim.time);
  await target.waitForFunction((t) => window.gameDebug.sim.time >= t, from + seconds, { timeout: 15000 });
};

/** Drives by steering keys until `until` is true. The driver only sees state and only presses keys. */
async function drive(page, seconds, until) {
  const down = new Set();
  let towns = {}, last;
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    last = await peek(page);
    if (last.phase !== "play" || until(last.sim)) break;
    const town = (towns[last.seed] ??= makeTown(last.seed));
    const want = botInput(Object.assign(Object.create(Sim.prototype), last.sim, { town }), 5);
    const keys = new Set();
    if (want.x > 0.38) keys.add("ArrowRight"); if (want.x < -0.38) keys.add("ArrowLeft");
    if (want.z > 0.38) keys.add("ArrowDown"); if (want.z < -0.38) keys.add("ArrowUp");
    for (const k of [...down]) if (!keys.has(k)) { await page.keyboard.up(k); down.delete(k); }
    for (const k of keys) if (!down.has(k)) { await page.keyboard.down(k); down.add(k); }
    if (want.hook) await page.keyboard.press("Space");
    await page.waitForTimeout(40);
  }
  for (const k of down) await page.keyboard.up(k);
  return last;
}

const cases = {
  async keyboard() {
    const page = await open("keyboard", { viewport: { width: 900, height: 600 } });
    await page.locator(".primary:enabled").waitFor();
    check("sound is not created before the first click", await page.evaluate(() => window.gameDebug.sound.ctx === null));
    await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => document.activeElement.textContent);
    await page.shot("focus-start");
    await page.keyboard.press("Enter");
    check("Start works from the keyboard", focused === "Start" && await phaseIs(page, "play"), `focus on "${focused}"`);
    check("sound runs after Start", await page.evaluate(() => window.gameDebug.sound.ctx?.state === "running"));
    const end = await drive(page, 45, (s) => s.rescued >= 1);
    await page.waitForTimeout(150);
    await page.shot("rescue");
    check("a car is hooked and towed in with keys only", end.sim.rescued >= 1, `score ${end.sim.score}, ${end.sim.collected} coins, rope ${end.sim.rope} m, ${end.sim.time.toFixed(1)} s`);
    await page.keyboard.press("p");
    check("P pauses", await phaseIs(page, "pause"));
    await page.waitForTimeout(200); await page.shot("pause");
    const t0 = (await peek(page)).sim.time;
    await page.waitForTimeout(400);
    check("time stops while paused", (await peek(page)).sim.time === t0);
    check("focus moves into the pause panel", await page.evaluate(() => document.activeElement.textContent === "Resume"));
    await page.keyboard.press("Escape");
    check("Escape resumes", await phaseIs(page, "play"));
    await page.keyboard.press("m");
    check("M mutes and is remembered", await page.evaluate(() => window.gameDebug.sound.muted && localStorage.getItem("soggy-haul:muted") === "1"));
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    check("losing focus pauses", await phaseIs(page, "pause"));
    await page.keyboard.press("r");
    check("R starts over with a clean round", await phaseIs(page, "play") && (await peek(page)).sim.score === 0);
    await page.done();
  },
  async earn() {
    // Stands in for the arcade: an object that writes down every call.
    const page = await open("earn", { viewport: { width: 900, height: 600 } }, "/game/#debug", () => {
      const log = (window.earned = []);
      window.PlayToEarn = Object.fromEntries(["start", "coin", "task", "end"].map((n) => [n, () => log.push(n)]));
    });
    const calls = () => page.evaluate(() => window.earned.splice(0));
    const count = (log, n) => log.filter((c) => c === n).length;
    await page.locator(".primary:enabled").waitFor();
    await page.waitForTimeout(600);
    check("nothing is reported before Start", (await calls()).length === 0);
    await page.click(".primary"); await phaseIs(page, "play");
    // A whole round with real keys, to whatever end it has.
    let shot = false;
    const end = await drive(page, 240, (s) => { if (!shot && s.rescued && s.collected) { shot = true; page.shot("earn-play"); } return false; });
    if (end.phase === "play") await page.evaluate(() => { window.gameDebug.sim.rope = 0; });
    await page.locator(".dialog").waitFor();
    await page.shot("earn-over");
    const log = await calls(), s = (await peek(page)).sim;
    check("one start, one end, in that order", log[0] === "start" && log.at(-1) === "end" && count(log, "start") === 1 && count(log, "end") === 1, `${end.phase === "play" ? "stopped by the check" : `ended by ${s.over}`} at ${s.time.toFixed(0)} s`);
    check("one call per coin and per car delivered", s.collected > 0 && s.rescued > 0 && count(log, "coin") === s.collected && count(log, "task") === s.rescued, `${s.collected} coins, ${s.rescued} cars`);
    const rows = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll(".result dl div")].map((d) => [d.querySelector("dt").textContent, d.querySelector("dd").textContent])));
    check("the end screen shows both counts", rows["Coins collected"] === String(s.collected) && rows["Cars rescued"] === String(s.rescued), JSON.stringify(rows));
    await page.keyboard.press("r"); await phaseIs(page, "play");
    check("a new round reports a start and clears the counts", (await calls()).join() === "start" && (await page.locator(".tally dd").allTextContents()).join() === "0,0");
    await page.waitForTimeout(3000);
    check("waiting reports nothing", (await calls()).length === 0);
    await page.keyboard.press("p"); await phaseIs(page, "pause");
    await page.keyboard.press("p"); await phaseIs(page, "play");
    check("pausing reports nothing", (await calls()).length === 0);
    await page.keyboard.press("p"); await phaseIs(page, "pause");
    await page.getByRole("button", { name: "Start over" }).click(); await phaseIs(page, "play");
    check("Start over ends the old round and starts a new one", (await calls()).join() === "end,start");
    // Three cars in one tow are three deliveries.
    await page.evaluate(() => { const s = window.gameDebug.sim, c = s.cars[0]; s.coins = []; s.nextCoin = s.nextCar = 99; s.cars = [-3, 0, 3].map((x, i) => ({ ...c, id: 300 + i, x, z: 5.5, time: 40, state: "hooked", line: 3.1, age: 1 })); s.chain = [...s.cars]; });
    await page.waitForFunction(() => window.gameDebug.snapshot.rescued === 3);
    await page.waitForTimeout(150); await page.shot("earn-three");
    check("three cars in one tow are three tasks", (await calls()).join() === "task,task,task" && (await page.locator(".tally dd").last().textContent()) === "3");
    await page.done();
  },
  async mouse() {
    const page = await open("mouse", { viewport: { width: 1280, height: 720 } });
    await page.click(".primary");
    await phaseIs(page, "play");
    await page.waitForTimeout(900);
    const a = (await peek(page)).sim.truck;
    await page.mouse.move(1000, 380); await page.mouse.down(); await play(page, 1);
    const b = (await peek(page)).sim.truck;
    await page.mouse.up();
    check("holding the mouse drives toward it", b.x - a.x > 2, `moved ${(b.x - a.x).toFixed(1)} m east`);
    // Bring the waiting car next to the truck, then click it on the screen.
    const at = await page.evaluate(() => { const g = window.gameDebug, s = g.sim; s.truck.x = 0; s.truck.z = 9; s.cars[0].x = 6; s.cars[0].z = 9; return new Promise((ok) => setTimeout(() => ok(g.scene.project(s.cars[0].x, g.scene.carHeight(s, s.cars[0]) + 1, s.cars[0].z)), 900)); });
    await page.shot("aim");
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(500);
    check("clicking a car hooks it", (await peek(page)).sim.chain.length === 1);
    await page.shot("towing");
    // End by flood, then by rope, and restart from the panel.
    await page.evaluate(() => { const s = window.gameDebug.sim; s.score = 1240; s.rescued = 6; s.bestChain = 2; s.level = 8; s.flood = 0.97; });
    await page.locator(".dialog").waitFor();
    await page.waitForTimeout(200); await page.shot("over-flood");
    check("a flooded truck ends the round and saves the best score", (await page.textContent("h2")) === "The truck flooded" && await page.evaluate(() => localStorage.getItem("soggy-haul:best") === "1240"));
    await page.click(".primary");
    check("one click plays again", await phaseIs(page, "play") && (await peek(page)).sim.rope === 26);
    await page.evaluate(() => { window.gameDebug.sim.rope = 0; });
    await page.locator(".dialog").waitFor();
    check("no rope ends the round", (await page.textContent("h2")) === "Out of rope");
    await page.reload(); await page.locator(".best").waitFor();
    check("the best score is shown after a reload", (await page.textContent(".best")).includes("1,240"));
    await page.done();
  },
  async touch() {
    const page = await open("touch", { viewport: { width: 360, height: 640 }, ...phone, deviceScaleFactor: 2 });
    await page.locator(".primary:enabled").waitFor();
    await page.shot("menu-360");
    await page.tap(".primary");
    check("a tap starts the round", await phaseIs(page, "play"));
    await page.waitForTimeout(900);
    const cdp = await page.context().newCDPSession(page);
    const finger = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    const a = (await peek(page)).sim.truck;
    await finger("touchStart", [{ x: 110, y: 480, id: 1 }]);
    await finger("touchMove", [{ x: 60, y: 480, id: 1 }]);
    await play(page, 1);
    const b = (await peek(page)).sim.truck;
    await page.shot("touch-360");
    check("dragging a thumb drives", b.x - a.x < -2, `moved ${(b.x - a.x).toFixed(1)} m`);
    await page.evaluate(() => { const s = window.gameDebug.sim, c = s.cars[0]; s.truck.x = 0; s.truck.z = 9; c.x = -5; c.z = 9; });
    const h = await page.locator(".hook").boundingBox();
    await finger("touchStart", [{ x: 60, y: 480, id: 1 }, { x: h.x + h.width / 2, y: h.y + h.height / 2, id: 2 }]);
    await page.waitForTimeout(400);
    check("a second thumb throws the hook while driving", (await peek(page)).sim.chain.length === 1);
    await finger("touchEnd", []);
    check("the page does not scroll", await page.evaluate(() => scrollY === 0 && document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth));
    await page.done();
  },
  async sizes() {
    await Promise.all([[320, 568], [360, 480], [360, 360], [360, 640], [568, 320], [390, 844], [520, 800], [720, 600], [844, 390], [768, 1024], [1040, 700], [2560, 1300]].map(async ([width, height]) => {
      const name = `${width}x${height}`;
      const page = await open(name, { viewport: { width, height }, ...(width < 900 ? phone : {}) });
      const inside = () => page.evaluate(() => [...document.querySelectorAll("button, h1, h2, .lead, .plate, .hint:not([data-empty=true])")].filter((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight; }).map((e) => e.className || e.tagName).join());
      await page.locator(".primary:enabled").waitFor();
      await page.waitForTimeout(400); await page.shot(`menu-${name}`);
      check(`${name}: menu fits`, (await inside()) === "", await inside());
      const spill = await page.evaluate(() => { const c = document.querySelector(".card").getBoundingClientRect(); return [...document.querySelectorAll(".card *")].filter((e) => { const r = e.getBoundingClientRect(); return r.left < c.left || r.right > c.right || r.bottom > Math.min(c.bottom, innerHeight); }).length; });
      check(`${name}: the panel holds its text, button and controls`, spill === 0, `${spill} outside`);
      await page.click(".primary"); await phaseIs(page, "play"); await page.waitForTimeout(1000); await page.shot(`play-${name}`);
      check(`${name}: round display fits`, (await inside()) === "", await inside());
      // The widest numbers a long round shows, with a warning on both gauges.
      await page.evaluate(() => {
        const s = window.gameDebug.sim;
        Object.assign(s, { score: 12840, rescued: 31, collected: 48, rope: 5, flood: 0.8, level: 6.5 });
        s.cars = []; s.chain = []; s.nextCar = 99;
      });
      await page.waitForFunction(() => window.gameDebug.phase === "play" && document.querySelector(".score .number").textContent === "12,840" && document.querySelector(".tally dd").textContent === "48" && document.querySelector(".hint").dataset.tone === "warn");
      const clash = await page.evaluate(() => {
        const all = [...document.querySelectorAll(".score, .gauge, .tally .plate, .round, .hook, .hint:not([data-empty=true])")].map((e) => [e.className + e.textContent, e.getBoundingClientRect()]);
        const hits = all.flatMap(([a, p], i) => all.slice(0, i).filter(([, q]) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom).map(([b]) => `${a} on ${b}`));
        const cut = [...document.querySelectorAll(".plate")].filter((e) => e.scrollWidth > e.clientWidth).map((e) => `cut ${e.textContent}`);
        return [...hits, ...cut].join("; ");
      });
      await page.shot(`full-${name}`);
      check(`${name}: nothing in the round display overlaps with long numbers`, clash === "" && (await inside()) === "", clash + (await inside()));
      await page.evaluate(() => { const s = window.gameDebug.sim; s.score = 12840; s.rescued = 31; s.rope = 0; s.chain = []; });
      await page.locator(".dialog").waitFor(); await page.shot(`over-${name}`);
      check(`${name}: result fits`, (await inside()) === "", await inside());
      await page.done();
    }));
  },
  async rope() {
    const page = await open("rope", { viewport: { width: 390, height: 844 } });
    await page.click(".primary"); await phaseIs(page, "play");
    await page.evaluate(() => { const s = window.gameDebug.sim, c = s.cars[0]; s.rope = 5; s.truck.x = 0; s.truck.z = 9; c.x = 6; c.z = 9; c.time = 30; });
    await page.waitForFunction(() => window.gameDebug.snapshot.cost === 5);
    await page.waitForTimeout(150);
    check("the last throw is announced", (await peek(page)).hint === "That throw uses your last rope and ends the round.");
    await page.shot("last-rope");
    await page.keyboard.press("Space");
    await page.waitForTimeout(500); await page.shot("last-throw");
    await page.locator(".dialog").waitFor();
    const end = await peek(page);
    check("the last metre ends the round at once", (await page.textContent("h2")) === "Out of rope" && end.sim.rope === 0 && end.sim.score === 0, `rope ${end.sim.rope} m, score ${end.sim.score}`);
    await page.done();
  },
  async tabs() {
    const a = await open("tabs", { viewport: { width: 900, height: 600 } });
    const b = await a.context().newPage();
    await b.goto(`${origin}/game/#debug`);
    for (const [page, score, label] of [[a, 400, "New best score"], [b, 250, "Score"]]) {
      await page.bringToFront();
      await page.click(".primary"); await phaseIs(page, "play");
      await page.evaluate((n) => { const s = window.gameDebug.sim; s.score = n; s.rope = 0; }, score);
      await page.locator(".dialog").waitFor();
      check(`tab with ${score}: labelled "${label}", best is 400`, (await page.textContent(".result .label")) === label && (await page.textContent(".result dd")) === "400" && await page.evaluate(() => localStorage.getItem("soggy-haul:best") === "400"));
    }
    await a.done();
  },
  async markers() {
    const page = await open("markers", { viewport: { width: 390, height: 844 }, ...phone });
    await page.tap(".primary"); await phaseIs(page, "play");
    // Tapping a car that is out of range, with another one in range.
    const at = await page.evaluate(() => { const g = window.gameDebug, s = g.sim, c = s.cars[0]; s.truck.x = 0; s.truck.z = 9; c.x = 6; c.z = 9; s.nextCar = 99; const far = { ...c, id: 99, x: 0, z: 21 }; s.cars.push(far); return new Promise((ok) => setTimeout(() => ok(g.scene.project(far.x, g.scene.carHeight(s, far) + 1, far.z)), 2000)); });
    await page.touchscreen.tap(at.x, at.y); await page.waitForTimeout(400);
    const t = (await peek(page)).sim;
    check("tapping a car out of range throws nothing", t.rope === 26 && t.chain.length === 0, `rope ${t.rope} m`);
    // Five cars beyond the same edge, and one beyond another.
    const near = await page.evaluate(() => {
      const g = window.gameDebug, s = g.sim, c = s.cars[0], o = g.overlay, timer = o.timer.bind(o);
      s.cars = [[-34, 8], [-36, 9], [-38, 8.5], [-35, 10], [-37, 7], [0, -38]].map(([x, z], i) => ({ ...c, id: 200 + i, x, z }));
      let seen = [];
      o.timer = (...a) => { seen.push(a); timer(...a); };
      return new Promise((ok) => requestAnimationFrame(() => { seen = []; requestAnimationFrame(() => {
        let min = Infinity;
        seen.forEach((m, i) => seen.slice(0, i).forEach((n) => { min = Math.min(min, Math.hypot(m[0] - n[0], m[1] - n[1])); }));
        ok({ count: seen.length, min });
      }); }));
    });
    await page.shot("edge-markers");
    check("edge timers never cover each other", near.count === 6 && near.min >= 42, `${near.count} timers, closest ${near.min.toFixed(0)}px`);
    await page.done();
  },
  async motion() {
    const page = await open("motion", { viewport: { width: 900, height: 600 }, reducedMotion: "reduce" });
    const water = () => page.evaluate(() => { const u = window.gameDebug.scene.water.material.uniforms; return { time: u.uTime.value, level: u.uLevel.value }; });
    const a = await water(); await page.waitForTimeout(600); const b = await water();
    await page.click(".primary"); await phaseIs(page, "play"); await play(page, 2); const c = await water();
    check("with reduced motion the ripples stand still and the level still rises", a.time === b.time && b.time === c.time && c.level > b.level, `level ${b.level.toFixed(3)} to ${c.level.toFixed(3)}`);
    await page.done();
  },
  async webgl() {
    const page = await open("webgl", { viewport: { width: 390, height: 844 } }, "/game/favicon.svg");
    await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    await page.goto(`${origin}/game/`);
    check("without WebGL the page says how to fix it", (await page.locator(".error").textContent()).includes("graphics acceleration"));
    await page.context().close();
  },
  async frame() {
    // A sandboxed frame without storage access, as a host page might use.
    const page = await open("frame", { viewport: { width: 800, height: 600 }, reducedMotion: "reduce" }, "/frame.html");
    const inner = page.frames()[1];
    await inner.locator(".primary:enabled").click({ timeout: 8000 });
    await page.keyboard.down("ArrowDown"); await play(page, 1); await page.keyboard.up("ArrowDown");
    const z = await inner.evaluate(() => window.gameDebug.sim.truck.z);
    check("plays inside a sandboxed frame, with reduced motion", z > 4, `truck at z ${z.toFixed(1)}`);
    check("no links leave the game", await inner.evaluate(() => document.querySelectorAll("a, form").length === 0));
    await page.done();
  },
};

const picked = process.argv.slice(2);
for (const name of picked.length ? picked : Object.keys(cases)) {
  try { await cases[name](); } catch (e) { check(name, false, String(e).split("\n")[0]); }
}
await browser.close();
server.close();
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
