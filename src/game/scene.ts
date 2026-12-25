// Draws the simulation with three.js: town, water, vehicles, rope and particles.
import * as THREE from "three";
import { C } from "./palette.ts";
import { disposeGroup, inkMaterial, toonWith } from "./kit.ts";
import { BOOM, makeBalloon, makeCar, makeCoil, makeCoin, makePerson, makeTownMesh, makeTruck, makeWheel } from "./models.ts";
import { SPAN, paintGround } from "./ground.ts";
import { DEPOT, GARAGE, LIMIT, type Town } from "./town.ts";
import { RULES, type Car, type Sim } from "./sim.ts";

const FOV = 32;
const GRID = 120;
const REACH = 75;
const up = new THREE.Vector3(0, 1, 0);

interface CarView { group: THREE.Group; body: THREE.Group; person: THREE.Group; balloon: THREE.Group | null; dir: number }
interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; float: boolean }
interface Ring { x: number; z: number; life: number; max: number; size: number }

const WATER_VERT = /* glsl */ `
  attribute float ground;
  uniform float uLevel, uTime;
  varying float vGround; varying vec2 vPos;
  void main() {
    vGround = ground; vPos = position.xz;
    float y = uLevel + sin(position.x * 0.45 + uTime * 1.3) * 0.035 + cos(position.z * 0.5 + uTime * 1.1) * 0.035;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, y, position.z, 1.0);
  }`;
const WATER_FRAG = /* glsl */ `
  uniform float uLevel, uTime, uDeep;
  uniform vec3 uFoam, uShallow, uMid, uDark, uAbyss;
  varying float vGround; varying vec2 vPos;
  // Short hand-drawn wave strokes, one per cell, each opening and closing in its own time.
  float strokes(vec2 p) {
    p.y += mod(floor(p.x / 5.0), 2.0) * 1.6;
    vec2 cell = floor(p / vec2(5.0, 3.2));
    vec2 f = p - (cell + 0.5) * vec2(5.0, 3.2);
    float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
    f += vec2(h - 0.5, fract(h * 7.0) - 0.5) * 1.4;
    float open = max(0.0, sin((uTime * 0.22 + h) * 6.2832)) * 1.15;
    return step(abs(f.y - 0.17 * sin(f.x * 3.1)), 0.075) * step(abs(f.x), open);
  }
  void main() {
    float d = uLevel - vGround;
    float wob = sin(vPos.x * 1.7 + uTime * 1.6) * 0.012 + sin(vPos.y * 2.1 - uTime * 1.3) * 0.012;
    if (d + wob < 0.0) discard;
    float e = d + wob;
    vec3 col = e < uDeep * 0.55 ? uShallow : uMid;
    float a = 0.66;
    if (e > uDeep) { col = mix(uDark, uAbyss, smoothstep(uDeep, 2.6, d)); a = mix(0.84, 0.98, smoothstep(1.0, 3.0, d)); }
    // Two foam bands mark the shore, and a broken one marks where dark water starts.
    float shore = step(e, 0.045) + step(0.085, e) * step(e, 0.1);
    float brk = step(0.0, sin(vPos.x * 1.9 + vPos.y * 1.4 + uTime * 0.6) + 0.25);
    float edge = step(abs(e - uDeep), 0.014) * brk;
    float glint = strokes(vPos) * step(0.16, e);
    col = mix(col, uFoam, clamp(shore + edge * 0.85 + glint * (e > uDeep ? 0.4 : 0.8), 0.0, 1.0));
    a = max(a, clamp(shore, 0.0, 1.0) * 0.95);
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }`;

export type View = "menu" | "play";

export class Scene {
  renderer: THREE.WebGLRenderer;
  camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);
  width = 1;
  height = 1;
  private scene = new THREE.Scene();
  private sun = new THREE.DirectionalLight("#fff3d6", 2.15);
  private town: THREE.Group | null = null;
  private land: THREE.Mesh | null = null;
  private water: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private sea: THREE.Mesh;
  private truck = new THREE.Group();
  private wheels: THREE.Group[] = [];
  private beacon: THREE.Mesh;
  private cars = new Map<number, CarView>();
  private coils = new Map<number, THREE.Group>();
  private coilModel = makeCoil();
  private coins = new Map<number, THREE.Group>();
  private coinModel = makeCoin();
  private carModels = new Map<string, THREE.Group>();
  private people = [0, 1, 2, 3].map(makePerson);
  private balloonModel = makeBalloon();
  private rope: THREE.InstancedMesh;
  private hooks: THREE.InstancedMesh;
  private bits: Bit[] = [];
  private bitMesh: THREE.InstancedMesh;
  private rings: Ring[] = [];
  private ringMesh: THREE.InstancedMesh;
  private ringAlpha: THREE.InstancedBufferAttribute;
  private buoys: THREE.InstancedMesh;
  private buoyAt: { x: number; z: number; g: number }[] = [];
  private look = new THREE.Vector3(0, 0, 0);
  private blend = 0;
  private shake = 0;
  private lean = 0;
  private lastHeading = 0;
  private wakeAt = 0;
  private time = 0;
  private ratio: number;
  private slow = 0;
  private frames = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.ratio = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const fine = !window.matchMedia("(pointer: coarse)").matches;
    this.scene.background = new THREE.Color(C.abyss);

    this.scene.add(new THREE.HemisphereLight("#eef4ff", "#9a8fc4", 1.4));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(fine ? 2048 : 1280, fine ? 2048 : 1280);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.04;
    const sc = this.sun.shadow.camera;
    sc.near = 1; sc.far = 90;
    this.scene.add(this.sun, this.sun.target);

    const col = (c: string) => ({ value: new THREE.Color(c) });
    this.water = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, transparent: true, depthWrite: false,
      uniforms: { uLevel: { value: 0 }, uTime: { value: 0 }, uDeep: { value: RULES.deep }, uFoam: col(C.foam), uShallow: col(C.shallow), uMid: col(C.mid), uDark: col(C.deep), uAbyss: col(C.abyss) },
    }));
    this.water.renderOrder = 3;
    this.water.frustumCulled = false;
    this.sea = new THREE.Mesh(new THREE.RingGeometry(REACH - 2, 500, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: C.abyss }));
    this.scene.add(this.water, this.sea);

    const body = makeTruck();
    // A flat silhouette, drawn only where a building or tree hides the truck.
    const ghost = new THREE.Mesh((body.children[0] as THREE.Mesh).geometry, new THREE.MeshBasicMaterial({ color: C.truck, depthFunc: THREE.GreaterDepth, depthWrite: false }));
    ghost.renderOrder = 1;
    this.truck.add(ghost, body);
    for (const x of [1.02, -0.95]) for (const z of [-0.66, 0.66]) {
      const w = makeWheel();
      w.position.set(x, 0.42, z);
      this.truck.add(w);
      this.wheels.push(w);
    }
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), new THREE.MeshBasicMaterial({ color: C.action }));
    this.beacon.position.set(0.28, 2.02, 0);
    this.truck.add(this.beacon);
    this.truck.traverse((o) => { if (o !== ghost) o.renderOrder = 2; });
    this.truck.scale.setScalar(1.12);
    this.scene.add(this.truck);

    const inst = (g: THREE.BufferGeometry, mat: THREE.Material, n: number) => {
      const m = new THREE.InstancedMesh(g, mat, n);
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
      return m;
    };
    this.rope = inst(new THREE.CylinderGeometry(0.085, 0.085, 1, 6), new THREE.MeshBasicMaterial(), 64);
    this.hooks = inst(new THREE.TorusGeometry(0.2, 0.08, 6, 12), toonWith({ color: C.steel }), 4);
    this.bitMesh = inst(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial(), 220);
    this.buoys = inst(new THREE.SphereGeometry(0.42, 12, 8), toonWith({ color: C.truck }), 96);
    const ringGeo = new THREE.RingGeometry(0.86, 1, 28).rotateX(-Math.PI / 2);
    this.ringAlpha = new THREE.InstancedBufferAttribute(new Float32Array(70), 1);
    ringGeo.setAttribute("alpha", this.ringAlpha);
    this.ringMesh = inst(ringGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: "attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }",
      fragmentShader: "varying float vA; void main(){ gl_FragColor = vec4(1.0,1.0,1.0,vA); }",
    }), 70);
    this.ringMesh.renderOrder = 4;
    for (let i = 0; i < 24; i++) for (const s of [-1, 1]) {
      const a = ((i + 0.5) / 24 - 0.5) * 2 * (LIMIT + 1.6), b = s * (LIMIT + 1.6);
      this.buoyAt.push({ x: a, z: b, g: 0 }, { x: b, z: a, g: 0 });
    }
  }

  resize(w: number, h: number) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
  }

  setTown(sim: Sim) {
    const town = sim.town;
    if (this.town) { this.scene.remove(this.town); disposeGroup(this.town); }
    if (this.land) {
      this.scene.remove(this.land);
      const mat = this.land.material as THREE.MeshToonMaterial;
      mat.map?.dispose();
      mat.dispose();
      this.land.geometry.dispose();
    }
    for (const v of this.cars.values()) this.scene.remove(v.group);
    for (const g of this.coils.values()) this.scene.remove(g);
    this.cars.clear();
    this.coils.clear();
    for (const g of this.coins.values()) this.scene.remove(g);
    this.coins.clear();
    this.bits = [];
    this.rings = [];

    this.town = makeTownMesh(town);
    this.scene.add(this.town);
    const geo = this.landGeometry(town);
    const px = Math.min(window.matchMedia("(pointer: coarse)").matches ? 2048 : 3072, this.renderer.capabilities.maxTextureSize);
    this.land = new THREE.Mesh(geo, toonWith({ map: paintGround(town, px) }));
    this.land.receiveShadow = true;
    this.scene.add(this.land);

    const w = new THREE.BufferGeometry();
    const pos = geo.attributes.position;
    const ground = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) ground[i] = pos.getY(i);
    w.setAttribute("position", pos.clone());
    w.setAttribute("ground", new THREE.BufferAttribute(ground, 1));
    w.setIndex(geo.index!.clone());
    this.water.geometry.dispose();
    this.water.geometry = w;
    for (const b of this.buoyAt) b.g = town.height(b.x, b.z);
    this.lastHeading = sim.truck.heading;
  }

  private landGeometry(town: Town) {
    const g = new THREE.PlaneGeometry(REACH * 2, REACH * 2, GRID, GRID).rotateX(-Math.PI / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      p.setY(i, town.height(x, z));
      uv.setXY(i, (x + SPAN) / (SPAN * 2), (z + SPAN) / (SPAN * 2));
    }
    g.computeVertexNormals();
    return g;
  }

  // ---- Effects, called from game events ----

  splash(x: number, z: number, level: number, n = 10, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = (1 + Math.random() * 2.4) * power;
      this.bit(x + Math.cos(a) * 0.7, level + 0.1, z + Math.sin(a) * 0.7, Math.cos(a) * s, 2.5 + Math.random() * 3 * power, Math.sin(a) * s, 0.55, 0.13, i % 3 ? C.foam : C.shallow);
    }
    this.ring(x, z, 2.6, 0.8);
  }

  confetti(x: number, y: number, z: number, n: number) {
    const colours = [C.action, C.cars[0], C.cars[2], C.foam, C.truck, C.mid];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 4;
      this.bit(x, y, z, Math.cos(a) * s, 5 + Math.random() * 6, Math.sin(a) * s, 1.3, 0.17, colours[i % 6]);
    }
  }

  /** A small burst of gold where a coin was. */
  glitter(x: number, y: number, z: number) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, s = 2.6 + Math.random() * 1.4;
      this.bit(x, y, z, Math.cos(a) * s, 3 + Math.random() * 3, Math.sin(a) * s, 0.6, 0.14, i % 3 ? C.gold : C.foam);
    }
  }

  bubbles(x: number, z: number, level: number) {
    for (let i = 0; i < 3; i++) this.bit(x + (Math.random() - 0.5) * 2, level, z + (Math.random() - 0.5) * 2, 0, 1 + Math.random(), 0, 0.8, 0.12 + Math.random() * 0.12, C.foam, true);
  }

  bump(force: number) { this.shake = Math.min(0.5, this.shake + force * 0.03); }

  ring(x: number, z: number, size: number, max: number) {
    if (this.rings.length < 70) this.rings.push({ x, z, size, max, life: max });
  }

  private bit(x: number, y: number, z: number, vx: number, vy: number, vz: number, max: number, size: number, colour: string, float = false) {
    if (this.bits.length >= 220) return;
    this.bits.push({ x, y, z, vx, vy, vz, life: max, max, size, float });
    this.bitMesh.setColorAt(this.bits.length - 1, tmp.set(colour));
    this.colours.push(colour);
  }
  private colours: string[] = [];
  /** Clock for motion that is only decoration. */
  private idle = 0;

  // ---- Frame ----

  render(sim: Sim, dt: number, view: View, reduced: boolean) {
    this.time += dt;
    const u = this.water.material.uniforms;
    u.uLevel.value = sim.level;
    // With reduced motion ripples, bobbing and waving stand still. The level above still rises.
    if (!reduced) this.idle = this.time;
    u.uTime.value = this.idle;
    this.sea.position.y = sim.level - 0.06;
    this.placeTruck(sim, dt);
    this.placeCars(sim, dt, reduced);
    this.placeCoils(sim);
    this.placeCoins(sim, reduced);
    this.placeRope(sim);
    this.placeEffects(sim, dt);
    this.placeCamera(sim, dt, view, reduced);
    this.renderer.render(this.scene, this.camera);
  }

  /** Lowers the resolution on devices that cannot keep up. Returns the pixel ratio in use. */
  tune(ms: number) {
    this.frames++;
    if (this.frames < 40 || ms > 250) return this.ratio;
    this.slow = this.slow * 0.97 + ms * 0.03;
    if (this.slow > 24 && this.frames > 120) {
      this.frames = 40;
      if (this.ratio > 1) {
        this.ratio = Math.max(1, this.ratio - 0.35);
        this.renderer.setPixelRatio(this.ratio);
        this.renderer.setSize(this.width, this.height, false);
      } else if (this.sun.shadow.mapSize.x > 512) {
        this.sun.shadow.mapSize.set(512, 512);
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
      } else if (this.sun.castShadow) this.sun.castShadow = false;
      else if (this.ratio > 0.7) {
        this.ratio = 0.7;
        this.renderer.setPixelRatio(this.ratio);
        this.renderer.setSize(this.width, this.height, false);
      }
      this.slow = 16;
    }
    return this.ratio;
  }

  /** World point to CSS pixels. */
  project(x: number, y: number, z: number) {
    this.v.set(x, y, z).project(this.camera);
    return { x: (this.v.x * 0.5 + 0.5) * this.width, y: (-this.v.y * 0.5 + 0.5) * this.height };
  }

  /** CSS pixels to the ground plane at the truck's height. */
  pick(px: number, py: number, planeY: number) {
    this.v.set((px / this.width) * 2 - 1, -(py / this.height) * 2 + 1, 0.5).unproject(this.camera).sub(this.camera.position);
    const t = (planeY - this.camera.position.y) / this.v.y;
    return { x: this.camera.position.x + this.v.x * t, z: this.camera.position.z + this.v.z * t };
  }

  carHeight(sim: Sim, c: { x: number; z: number }) {
    return Math.max(sim.town.height(c.x, c.z), sim.level - 0.45);
  }

  private placeTruck(sim: Sim, dt: number) {
    const t = sim.truck, h = sim.town.height;
    const cx = Math.cos(t.heading), cz = Math.sin(t.heading);
    const f = h(t.x + cx, t.z + cz), b = h(t.x - cx, t.z - cz);
    const l = h(t.x + cz * 0.7, t.z - cx * 0.7), r = h(t.x - cz * 0.7, t.z + cx * 0.7);
    const depth = sim.level - h(t.x, t.z);
    const sunk = sim.over === "flood";
    // In very deep water the truck floats a little, so the roof always stays in sight.
    const y = Math.max((f + b) / 2, sim.level - 1.25) + (depth > 0.2 ? Math.sin(this.idle * 3) * 0.03 : 0) - (sunk ? 0.25 : 0);
    let turn = Math.atan2(Math.sin(t.heading - this.lastHeading), Math.cos(t.heading - this.lastHeading));
    this.lastHeading = t.heading;
    turn = dt > 0 ? turn / dt : 0;
    this.lean += (THREE.MathUtils.clamp(turn * t.speed * 0.0045, -0.16, 0.16) - this.lean) * Math.min(1, dt * 10);
    this.truck.position.set(t.x, y, t.z);
    this.truck.rotation.set(0, 0, 0);
    this.truck.rotateY(-t.heading);
    this.truck.rotateZ(Math.atan2(f - b, 2) + (sunk ? -0.16 : 0));
    this.truck.rotateX(-Math.atan2(r - l, 1.4) - this.lean + (sunk ? Math.sin(this.time * 1.6) * 0.06 : 0));
    this.wheels.forEach((w, i) => {
      w.rotation.set(0, i < 2 ? THREE.MathUtils.clamp(-turn * 0.12, -0.5, 0.5) : 0, 0);
      w.children[0].rotation.z = w.children[1].rotation.z = -(this.spin += (t.speed * dt) / 1.7);
    });
    const on = Math.sin(this.idle * 9) >= 0;
    (this.beacon.material as THREE.MeshBasicMaterial).color.set(on ? C.paper : C.action);
    this.truck.updateMatrixWorld();
    if (depth > 0.05 && t.speed > 2 && this.time > this.wakeAt) {
      this.wakeAt = this.time + 0.1;
      this.ring(t.x - cx, t.z - cz, 1.9, 0.75);
      const a = Math.random() < 0.5 ? 1 : -1;
      this.bit(t.x + cx - cz * a, sim.level + 0.05, t.z + cz + cx * a, -cz * a * 2, 2 + t.speed * 0.16, cx * a * 2, 0.45, 0.12, C.foam);
    }
    if (sim.flood > 0.35 && Math.random() < dt * 14 * sim.flood) {
      this.bit(t.x + cx * 1.3, y + 1.3, t.z + cz * 1.3, 0, 1.8, 0, 0.9, 0.2 + Math.random() * 0.14, C.foam, true);
    }
    if (sunk && Math.random() < dt * 8) this.bubbles(t.x, t.z, sim.level);
  }
  private spin = 0;

  private carView(c: Car): CarView {
    let v = this.cars.get(c.id);
    if (v) return v;
    const key = `${c.kind}-${c.tint}`;
    let model = this.carModels.get(key);
    if (!model) this.carModels.set(key, (model = makeCar(c.kind, c.tint)));
    const group = new THREE.Group();
    const body = model.clone();
    const person = this.people[c.id % 4].clone();
    person.position.set(c.kind === 1 ? -0.5 : c.kind === 2 ? 0.5 : c.kind === 3 ? 0.15 : -0.15, [1.42, 1.66, 1.42, 1.5][c.kind], 0);
    group.add(body, person);
    group.scale.setScalar(1.08);
    this.scene.add(group);
    v = { group, body, person, balloon: null, dir: c.heading };
    this.cars.set(c.id, v);
    return v;
  }

  private placeCars(sim: Sim, dt: number, reduced: boolean) {
    const live = new Set<number>();
    for (const c of sim.cars) {
      live.add(c.id);
      const v = this.carView(c);
      const wave = this.idle * 2.2 + c.id;
      const afloat = sim.level - 0.45 > sim.town.height(c.x, c.z);
      let x = c.x, z = c.z, y = this.carHeight(sim, c), size = 1.08;
      v.group.rotation.set(afloat ? Math.sin(wave) * 0.07 : 0, -c.heading, afloat ? Math.cos(wave * 0.8) * 0.06 : 0);
      const arms = c.state === "hooked" ? 0.35 : 0.9;
      v.person.children.forEach((a, i) => { if (a.name === "arm") a.rotation.x = (i % 2 ? 1 : -1) * (0.75 + Math.sin(this.idle * 11 + c.id + i) * arms * 0.7); });
      if (c.state === "saved") {
        // A hop into the garage door.
        const t = Math.min(1, c.age / 0.75);
        const door = c.id % 2 ? -2.5 : 0.7;
        x = THREE.MathUtils.lerp(c.x, door, t);
        z = THREE.MathUtils.lerp(c.z, GARAGE.z + 1.3, t);
        y += Math.sin(t * Math.PI) * 3;
        size *= 1 - t * t * 0.95;
        v.group.rotation.y = -c.heading + t * 6;
        v.group.visible = t < 1;
      } else if (c.state === "lost") {
        // The car settles under water while its driver leaves by balloon.
        y -= Math.min(2.6, c.age * 1.5);
        if (!v.balloon) { v.balloon = this.balloonModel.clone(); v.person.add(v.balloon); }
        v.person.position.y += dt * (1.6 + c.age * 3.2);
        if (c.age < 1.2 && Math.random() < dt * 12) this.bubbles(c.x, c.z, sim.level);
      } else if (c.state === "stuck" && afloat && !reduced && Math.random() < dt * 0.9) this.ring(c.x, c.z, 2.2, 1.2);
      v.group.position.set(x, y, z);
      v.group.scale.setScalar(size);
    }
    for (const [id, v] of this.cars) if (!live.has(id)) { this.scene.remove(v.group); this.cars.delete(id); }
  }

  private placeCoils(sim: Sim) {
    const live = new Set<number>();
    for (const c of sim.coils) {
      live.add(c.id);
      let g = this.coils.get(c.id);
      if (!g) { g = this.coilModel.clone(); this.scene.add(g); this.coils.set(c.id, g); }
      const y = Math.max(sim.town.height(c.x, c.z), sim.level - 0.1);
      g.position.set(c.x, y + 0.12 + Math.sin(this.idle * 2.6 + c.id) * 0.1, c.z);
      g.rotation.y = this.idle * 0.9;
      g.scale.setScalar(1.15);
      g.visible = c.life > 5 || Math.sin(this.time * 14) > -0.3;
    }
    for (const [id, g] of this.coils) if (!live.has(id)) { this.scene.remove(g); this.coils.delete(id); }
  }

  private placeCoins(sim: Sim, reduced: boolean) {
    const live = new Set<number>();
    for (const c of sim.coins) {
      live.add(c.id);
      let g = this.coins.get(c.id);
      if (!g) { g = this.coinModel.clone(); this.scene.add(g); this.coins.set(c.id, g); }
      const y = Math.max(sim.town.height(c.x, c.z), sim.level - 0.1);
      g.position.set(c.x, y + 1.15 + Math.sin(this.idle * 3 + c.id) * 0.12, c.z);
      // Leans back toward the camera and swings from side to side, so a face always shows.
      g.rotation.set(-0.55, reduced ? 0.35 : Math.sin(this.idle * 2.4 + c.id) * 0.95, 0);
      g.visible = c.life > 5 || Math.sin(this.time * 14) > -0.3;
    }
    for (const [id, g] of this.coins) if (!live.has(id)) { this.scene.remove(g); this.coins.delete(id); }
  }

  private placeRope(sim: Sim) {
    let n = 0, hooks = 0;
    const from = BOOM.clone().applyMatrix4(this.truck.matrixWorld);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), end = new THREE.Vector3();
    for (const c of sim.chain) {
      const y = this.carHeight(sim, c);
      const fx = Math.cos(c.heading), fz = Math.sin(c.heading);
      end.set(c.x + fx * 1.25, y + 0.75, c.z + fz * 1.25);
      const fly = Math.min(1, c.age / 0.28);
      const len = from.distanceTo(end);
      const tip = from.clone().lerp(end, fly);
      tip.y += Math.sin(fly * Math.PI) * 1.6;
      const sag = fly < 1 ? -0.8 : Math.max(0.05, 0.5 - c.age * 0.6);
      const segs = 16;
      for (let i = 0; i < segs; i++) {
        const point = (o: THREE.Vector3, t: number) => { o.copy(from).lerp(tip, t); o.y -= Math.sin(t * Math.PI) * sag; };
        point(a, i / segs); point(b, (i + 1) / segs);
        const l = a.distanceTo(b);
        this.q.setFromUnitVectors(up, this.v.copy(b).sub(a).divideScalar(l || 1));
        this.m.compose(a.add(b).multiplyScalar(0.5), this.q, this.s.set(1, l * 1.05, 1));
        this.rope.setMatrixAt(n, this.m);
        this.rope.setColorAt(n++, tmp.set(i % 2 ? C.paper : len > 0 ? C.truckDark : C.paper));
      }
      this.m.compose(tip, this.q.identity(), this.s.set(1, 1, 1));
      this.hooks.setMatrixAt(hooks++, this.m);
      from.set(c.x - fx * 1.25, y + 0.75, c.z - fz * 1.25);
    }
    this.rope.count = n;
    this.hooks.count = hooks;
    this.rope.instanceMatrix.needsUpdate = this.hooks.instanceMatrix.needsUpdate = true;
    if (this.rope.instanceColor) this.rope.instanceColor.needsUpdate = true;
  }

  private placeEffects(sim: Sim, dt: number) {
    let n = 0;
    const colours: string[] = [];
    this.bits = this.bits.filter((p, i) => {
      p.life -= dt;
      if (p.life <= 0) return false;
      if (!p.float) p.vy -= 13 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const k = p.float ? Math.sin((p.life / p.max) * Math.PI) : Math.min(1, (p.life / p.max) * 2);
      this.m.compose(this.v.set(p.x, p.y, p.z), this.q.identity(), this.s.setScalar(p.size * k));
      this.bitMesh.setMatrixAt(n, this.m);
      this.bitMesh.setColorAt(n++, tmp.set(this.colours[i]));
      colours.push(this.colours[i]);
      return true;
    });
    this.colours = colours;
    this.bitMesh.count = n;
    this.bitMesh.instanceMatrix.needsUpdate = true;
    if (this.bitMesh.instanceColor) this.bitMesh.instanceColor.needsUpdate = true;

    n = 0;
    this.rings = this.rings.filter((r) => {
      r.life -= dt;
      if (r.life <= 0) return false;
      const t = 1 - r.life / r.max;
      this.m.compose(this.v.set(r.x, sim.level + 0.07, r.z), this.q.identity(), this.s.setScalar(r.size * (0.35 + t * 0.65)));
      this.ringMesh.setMatrixAt(n, this.m);
      this.ringAlpha.setX(n++, (1 - t) * 0.8);
      return true;
    });
    this.ringMesh.count = n;
    this.ringMesh.instanceMatrix.needsUpdate = true;
    this.ringAlpha.needsUpdate = true;

    this.buoyAt.forEach((b, i) => {
      this.m.makeTranslation(b.x, Math.max(b.g + 0.2, sim.level + Math.sin(this.idle * 2 + i) * 0.08), b.z);
      this.buoys.setMatrixAt(i, this.m);
    });
    this.buoys.count = this.buoyAt.length;
    this.buoys.instanceMatrix.needsUpdate = true;
  }

  private placeCamera(sim: Sim, dt: number, view: View, reduced: boolean) {
    const t = sim.truck;
    const goal = view === "play" ? 1 : 0;
    this.blend = reduced ? goal : THREE.MathUtils.clamp(this.blend + Math.sign(goal - this.blend) * dt * 1.4, 0, 1);
    const k = this.blend * this.blend * (3 - 2 * this.blend);
    const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * 2;
    const portrait = this.camera.aspect < 0.8;
    const playDist = Math.min(78, Math.max(23 / half, 19.5 / (half * this.camera.aspect)));
    const menuDist = portrait ? 34 : 32;
    const dist = THREE.MathUtils.lerp(menuDist, playDist, k);
    const pitch = THREE.MathUtils.lerp(0.5, 1.0, k);
    const yaw = THREE.MathUtils.lerp(-0.42 + (reduced ? 0 : Math.sin(this.time * 0.13) * 0.16), 0, k);

    // The view leads the truck a little so the road ahead is on screen.
    const ahead = view === "play" ? t.speed * 0.28 : 0;
    const gx = THREE.MathUtils.lerp(0.4, t.x + Math.cos(t.heading) * ahead, k);
    const gz = THREE.MathUtils.lerp(0.6, t.z + Math.sin(t.heading) * ahead, k);
    const gy = Math.max(sim.town.height(t.x, t.z), sim.level - 1.25) + 0.6;
    const ease = dt === 0 || (this.blend > 0 && this.blend < 1) ? 1 : 1 - Math.exp(-dt * 6);
    this.look.x += (gx - this.look.x) * ease;
    this.look.z += (gz - this.look.z) * ease;
    this.look.y += (gy - this.look.y) * ease;
    this.shake = Math.max(0, this.shake - dt * 1.8);
    const sh = reduced ? 0 : this.shake;
    this.camera.position.set(
      this.look.x + Math.sin(yaw) * Math.cos(pitch) * dist + (Math.random() - 0.5) * sh,
      this.look.y + Math.sin(pitch) * dist + (Math.random() - 0.5) * sh,
      this.look.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    this.camera.lookAt(this.look);
    // The menu panel covers part of the frame, so the truck moves into the free part.
    const off = 1 - k;
    const wide = this.width > 760 || this.width > this.height;
    const ox = wide ? -this.width * 0.2 * off : 0;
    const oy = wide ? 0 : this.height * 0.03 * off;
    this.camera.setViewOffset(this.width, this.height, ox, oy, this.width, this.height);
    this.camera.updateMatrixWorld();

    const ext = Math.min(46, dist * half * (0.62 + 0.3 * (1 - k)) * Math.max(1, this.camera.aspect));
    const sc = this.sun.shadow.camera;
    if (Math.abs(sc.right - ext) > 1) { sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.updateProjectionMatrix(); }
    const snap = (v: number) => Math.round(v * 2) / 2;
    this.sun.target.position.set(snap(this.look.x), 0, snap(this.look.z));
    this.sun.position.copy(this.sun.target.position).add(this.v.set(-20, 30, 17));
    this.sun.target.updateMatrixWorld();
  }

  depotTop(sim: Sim) { return { x: DEPOT.x, y: sim.town.height(0, 0) + 3.8, z: GARAGE.z }; }

  dispose() {
    this.renderer.dispose();
    inkMaterial.dispose();
  }
}

const tmp = new THREE.Color();
