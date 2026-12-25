// Every model is built from primitives here. Vehicles face +x.
import * as THREE from "three";
import { Kit, ball, box, cyl, prism, soft } from "./kit.ts";
import { C } from "./palette.ts";
import { GARAGE, type Town } from "./town.ts";

export function makeWheel() {
  const k = new Kit();
  k.add(cyl(0.42, 0.42, 0.34, 16), C.tyre, { rx: Math.PI / 2 });
  k.add(cyl(0.22, 0.22, 0.38, 10), C.paper, { rx: Math.PI / 2 }, 0);
  k.add(box(0.1, 0.34, 0.4), C.steel, {}, 0);
  return k.build();
}

/** Boom tip in truck space, where the rope leaves the crane. */
export const BOOM = new THREE.Vector3(-1.62, 1.95, 0);

export function makeTruck() {
  const k = new Kit();
  k.add(soft(2.9, 0.34, 1.25, 0.1), C.tyre, { y: 0.52 });
  // Cab and bonnet.
  k.add(soft(1.05, 0.66, 1.34, 0.2), C.truck, { x: 1.05, y: 0.92 });
  k.add(soft(1.12, 1.2, 1.4, 0.24), C.truck, { x: 0.28, y: 1.26 });
  k.add(soft(0.12, 0.5, 1.14, 0.05), C.glass, { x: 0.83, y: 1.5, rz: 0.16 }, 0.03);
  for (const s of [-1, 1]) k.add(soft(0.62, 0.44, 0.08, 0.04), C.glass, { x: 0.26, y: 1.52, z: s * 0.7 }, 0.025);
  k.add(soft(0.9, 0.1, 1.44, 0.04), C.paper, { x: 0.28, y: 1.1 }, 0);
  k.add(soft(0.2, 0.26, 1.5, 0.08), C.paper, { x: 1.62, y: 0.6 });
  for (const s of [-1, 1]) {
    k.add(ball(0.16, 1), C.action, { x: 1.56, y: 0.95, z: s * 0.42 }, 0.035);
    k.add(soft(1.0, 0.16, 0.3, 0.07), C.truckDark, { x: 0.98, y: 0.86, z: s * 0.66 }, 0);
    k.add(soft(0.9, 0.18, 0.3, 0.07), C.truckDark, { x: -0.9, y: 0.86, z: s * 0.6 }, 0.03);
  }
  // Bed, winch and crane.
  k.add(soft(1.5, 0.3, 1.3, 0.08), C.truck, { x: -0.92, y: 0.82 });
  k.add(cyl(0.24, 0.24, 0.7, 12), C.paper, { x: -0.62, y: 1.16, rx: Math.PI / 2 });
  for (const s of [-1, 1]) {
    k.add(cyl(0.32, 0.32, 0.08, 12), C.steel, { x: -0.62, y: 1.16, z: s * 0.36, rx: Math.PI / 2 }, 0.03);
    k.add(soft(1.35, 0.17, 0.14, 0.05), C.action, { x: -1.08, y: 1.48, z: s * 0.22, rz: -0.72 }, 0.035);
  }
  k.add(cyl(0.17, 0.17, 0.62, 12), C.steel, { x: -1.58, y: 1.94, rx: Math.PI / 2 }, 0.035);
  k.add(soft(0.34, 0.1, 0.8, 0.04), C.tyre, { x: 0.28, y: 1.9 }, 0.02);
  return k.build();
}

export function makeCar(kind: number, tint: number) {
  const k = new Kit();
  const c = C.cars[tint];
  const wheels = (a: number, b: number, w = 0.62) => {
    for (const x of [a, b]) for (const s of [-1, 1]) k.add(cyl(0.36, 0.36, 0.28, 12), C.tyre, { x, y: 0.36, z: s * w, rx: Math.PI / 2 }, 0.03);
  };
  const lamps = (x: number, y: number) => {
    for (const s of [-1, 1]) {
      k.add(ball(0.13, 1), C.paper, { x, y, z: s * 0.42 }, 0.03);
      k.add(soft(0.08, 0.16, 0.22, 0.03), C.danger, { x: -x, y, z: s * 0.44 }, 0);
    }
  };
  if (kind === 0) {
    // Hatchback
    k.add(soft(2.3, 0.6, 1.3, 0.22), c, { y: 0.66 });
    k.add(soft(1.3, 0.6, 1.14, 0.24), c, { x: -0.18, y: 1.16 });
    k.add(soft(1.36, 0.34, 1.0, 0.1), C.glass, { x: -0.18, y: 1.16 }, 0);
    k.add(soft(0.8, 0.34, 1.2, 0.08), C.glass, { x: -0.18, y: 1.16 }, 0);
    k.add(soft(2.38, 0.16, 1.0, 0.06), C.paper, { y: 0.5 }, 0.02);
    wheels(0.72, -0.72); lamps(1.13, 0.74);
  } else if (kind === 1) {
    // Delivery van
    k.add(soft(1.7, 1.3, 1.36, 0.14), C.paper, { x: -0.35, y: 1.05 });
    k.add(soft(0.9, 0.85, 1.3, 0.2), c, { x: 0.86, y: 0.82 });
    k.add(soft(0.1, 0.36, 1.0, 0.04), C.glass, { x: 1.2, y: 1.06, rz: 0.24 }, 0);
    k.add(soft(1.2, 0.28, 1.4, 0.04), c, { x: -0.36, y: 0.98 }, 0);
    wheels(0.82, -0.8); lamps(1.3, 0.62);
  } else if (kind === 2) {
    // Ice cream van
    k.add(soft(2.3, 1.05, 1.36, 0.2), C.paper, { y: 0.92 });
    k.add(soft(2.34, 0.4, 1.4, 0.12), c, { y: 0.58 }, 0);
    k.add(soft(0.1, 0.4, 1.0, 0.04), C.glass, { x: 1.14, y: 1.12 }, 0);
    k.add(soft(1.0, 0.4, 1.42, 0.05), C.glass, { x: -0.3, y: 1.14 }, 0);
    k.add(cyl(0.3, 0.08, 0.6, 10), "#e0a050", { x: -0.35, y: 1.72 }, 0.035);
    k.add(ball(0.34, 2), c, { x: -0.35, y: 2.12 }, 0.035);
    wheels(0.74, -0.74); lamps(1.14, 0.6);
  } else {
    // Pickup
    k.add(soft(2.5, 0.5, 1.3, 0.14), c, { y: 0.68 });
    k.add(soft(0.95, 0.68, 1.2, 0.2), c, { x: 0.2, y: 1.2 });
    k.add(soft(1.0, 0.34, 0.98, 0.08), C.glass, { x: 0.2, y: 1.24 }, 0);
    k.add(box(0.95, 0.12, 0.96), C.tyre, { x: -0.72, y: 0.92 }, 0);
    k.add(soft(0.5, 0.4, 0.5, 0.05), "#c98f52", { x: -0.72, y: 1.12 }, 0.03);
    wheels(0.8, -0.78); lamps(1.22, 0.76);
  }
  return k.build();
}

const SHIRTS = ["#ffc632", "#46b9d6", "#e9447a", "#8fce68"];
const SKIN = ["#8a5a3c", "#f0bf95", "#c98a5e", "#5e3c2a"];
export function makePerson(i: number) {
  const k = new Kit();
  k.add(cyl(0.16, 0.22, 0.42, 10), SHIRTS[i % 4], { y: 0.21 }, 0.03);
  k.add(ball(0.21, 2), SKIN[i % 4], { y: 0.6 }, 0.03);
  k.add(ball(0.2, 1), C.ink, { y: 0.68, x: -0.05 }, 0);
  const g = k.build();
  for (const s of [-1, 1]) {
    const a = new Kit().add(cyl(0.055, 0.055, 0.42, 6), SKIN[i % 4], { y: 0.2 }, 0.025).build();
    a.position.set(0, 0.34, s * 0.17);
    a.name = "arm";
    g.add(a);
  }
  return g;
}

export function makeBalloon() {
  const k = new Kit();
  k.add(ball(0.55, 2), C.cars[0], { y: 1.9 });
  k.add(cyl(0.02, 0.02, 0.9, 5), C.ink, { y: 1.0 }, 0);
  return k.build();
}

export function makeCoil() {
  const k = new Kit();
  k.add(soft(1.3, 0.34, 1.3, 0.1), "#c98f52", { y: 0.12 });
  for (let i = 0; i < 3; i++) k.add(new THREE.TorusGeometry(0.42, 0.13, 8, 18), i % 2 ? C.paper : C.action, { y: 0.42 + i * 0.2, rx: Math.PI / 2 }, 0.035);
  return k.build();
}

/** A gold coin on its edge, with a water drop stamped on both faces. */
export function makeCoin() {
  const k = new Kit();
  k.add(cyl(0.82, 0.82, 0.24, 28), C.gold, { rx: Math.PI / 2 }, 0.07);
  const drop = new THREE.Shape();
  drop.moveTo(0, 0.44);
  drop.bezierCurveTo(0.08, 0.2, 0.29, 0.08, 0.29, -0.12);
  drop.absarc(0, -0.12, 0.29, 0, -Math.PI, true);
  drop.bezierCurveTo(-0.29, 0.08, -0.08, 0.2, 0, 0.44);
  for (const s of [-1, 1]) {
    k.add(cyl(0.62, 0.62, 0.04, 28), C.goldLight, { z: s * 0.125, rx: Math.PI / 2 }, 0);
    k.add(new THREE.ExtrudeGeometry(drop, { depth: 0.02, bevelEnabled: false }), C.ink, { z: s * 0.155 - 0.01 }, 0);
  }
  return k.build();
}

export function makeTownMesh(town: Town) {
  const k = new Kit();
  const ground = (x: number, z: number) => town.height(x, z);

  for (const h of town.houses) {
    const y = ground(h.x, h.z);
    const wall = C.walls[h.tint], roof = C.roofs[(h.tint * 5 + 1) % 6];
    k.at({ x: h.x, y, z: h.z }, () => {
      const pane = (x: number, py: number, z: number, side: boolean) => {
        k.add(box(side ? 0.1 : 0.72, 0.72, side ? 0.72 : 0.1), C.paper, { x, y: py, z }, 0.025);
        k.add(box(side ? 0.13 : 0.5, 0.5, side ? 0.5 : 0.13), C.glass, { x, y: py, z }, 0);
      };
      // Walls reach below the ground so they never float on the slope.
      k.add(box(h.w, h.h + 2, h.d), wall, { y: h.h / 2 - 1 });
      if (h.style === "gable") {
        k.add(prism(h.w + 0.5, 1.35, h.d + 0.6), roof, { y: h.h });
        k.add(box(0.42, 0.95, 0.42), C.kerb, { x: h.w * 0.27, y: h.h + 1.05, z: -h.d * 0.15 });
        k.add(soft(0.7, 1.15, 0.12, 0.05), roof, { x: -h.w * 0.22, y: 0.6, z: h.face * h.d / 2 }, 0.025);
        pane(h.w * 0.22, 1.05, h.face * h.d / 2, false);
        for (const s of [-1, 1]) pane(s * h.w / 2, 1.1, 0, true);
      } else if (h.style === "shop") {
        k.add(soft(h.w + 0.3, 0.32, h.d + 0.3, 0.06), C.paper, { y: h.h + 0.1 });
        for (let i = 0; i < 8; i++) k.add(box((h.w - 0.3) / 8, 0.12, 1.1), i % 2 ? C.paper : roof, { x: -h.w / 2 + 0.15 + ((h.w - 0.3) / 8) * (i + 0.5), y: h.h * 0.72, z: h.d / 2 + 0.45, rx: 0.42 }, 0.025);
        k.add(box(h.w * 0.56, 0.95, 0.12), C.glass, { x: -h.w * 0.14, y: 0.85, z: h.d / 2 }, 0.03);
        k.add(soft(0.8, 1.3, 0.12, 0.04), roof, { x: h.w * 0.32, y: 0.65, z: h.d / 2 }, 0.03);
        k.add(soft(1.1, 0.55, 0.9, 0.08), C.steel, { x: h.w * 0.26, y: h.h + 0.5, z: -0.4 });
        for (const s of [-1, 1]) pane(s * h.w / 2, 1.15, 0, true);
      } else {
        k.add(soft(h.w + 0.36, 0.34, h.d + 0.36, 0.06), roof, { y: h.h + 0.1 });
        for (let i = -1; i <= 1; i++) for (const py of [0.95, 2.35]) pane(i * h.w * 0.3, py, h.d / 2, false);
        for (const s of [-1, 1]) for (const z of [-1, 1]) pane(s * h.w / 2, 1.9, z, true);
        for (const x of [0.7, 2.1]) for (const z of [-1.5, -0.4]) k.add(cyl(0.07, 0.07, 0.9, 6), C.tyre, { x, y: h.h + 0.6, z }, 0);
        k.add(cyl(0.95, 0.95, 1.15, 14), "#c98f52", { x: 1.4, y: h.h + 1.5, z: -0.95 });
        k.add(cyl(0.05, 1.12, 0.65, 14), roof, { x: 1.4, y: h.h + 2.4, z: -0.95 });
      }
    });
  }

  for (const t of town.trees) {
    k.at({ x: t.x, y: ground(t.x, t.z), z: t.z }, () => {
      k.add(cyl(0.17 * t.s, 0.24 * t.s, 1.6, 8), "#8a5a3c", { y: 0.5 });
      if (t.kind === 0) {
        k.add(ball(1.05 * t.s, 1), "#4fae5a", { y: 1.95 * t.s });
        k.add(ball(0.66 * t.s, 1), "#6cc765", { x: 0.42 * t.s, y: 2.5 * t.s, z: 0.32 * t.s }, 0.04);
      } else {
        for (let i = 0; i < 3; i++) k.add(cyl(0.06, (1.15 - i * 0.27) * t.s, 1.1 * t.s, 10), i % 2 ? "#3f9a6b" : "#2f8763", { y: (1.35 + i * 0.68) * t.s });
      }
    });
  }

  for (const l of town.lamps) {
    k.at({ x: l.x, y: ground(l.x, l.z), z: l.z, ry: l.dir * Math.PI }, () => {
      k.add(cyl(0.07, 0.1, 2.9, 8), C.ink, { y: 1.2 }, 0);
      k.add(soft(0.75, 0.12, 0.14, 0.04), C.ink, { x: -0.3, y: 2.62 }, 0);
      k.add(ball(0.21, 1), C.action, { x: -0.62, y: 2.48 }, 0.03);
    });
  }

  for (const l of town.logs) {
    k.at({ x: l.x, y: ground(l.x, l.z) + 0.38, z: l.z, ry: l.along === "z" ? Math.PI / 2 : 0 }, () => {
      k.add(cyl(0.4, 0.44, l.len, 12), "#8a5a3c", { rz: Math.PI / 2 });
      for (const s of [-1, 1]) k.add(cyl(0.29, 0.29, 0.06, 12), "#e9c08a", { x: s * (l.len / 2 + 0.01), rz: Math.PI / 2 }, 0);
      k.add(cyl(0.09, 0.12, 0.8, 7), "#8a5a3c", { x: 0.35, y: 0.55, rz: -0.5 });
      k.add(ball(0.36, 1), "#4fae5a", { x: 0.58, y: 1.0 });
    });
  }

  // The garage, with its pump on the side.
  const gy = ground(GARAGE.x, GARAGE.z);
  k.at({ x: GARAGE.x, y: gy, z: GARAGE.z }, () => {
    k.add(box(GARAGE.w, 3.4, GARAGE.d), C.paper, { y: 1.2 });
    k.add(soft(GARAGE.w + 0.5, 0.42, GARAGE.d + 0.5, 0.08), C.truck, { y: 3.0 });
    for (const x of [-2.5, 0.7]) {
      k.add(box(2.6, 2.1, 0.12), C.ink, { x, y: 1.05, z: GARAGE.d / 2 }, 0.03);
      k.add(box(2.4, 0.5, 0.18), C.steel, { x, y: 1.85, z: GARAGE.d / 2 }, 0);
    }
    k.add(soft(0.9, 1.4, 0.12, 0.04), C.roofs[3], { x: 3.2, y: 0.7, z: GARAGE.d / 2 }, 0.03);
    k.add(cyl(0.34, 0.34, 2.3, 12), C.roofs[3], { x: 4.75, y: 1.1, z: 0.4 });
    k.add(cyl(0.44, 0.44, 0.22, 12), C.action, { x: 4.75, y: 2.2, z: 0.4 });
    k.add(cyl(0.3, 0.3, 1.1, 12), C.roofs[3], { x: 5.15, y: 1.85, z: 0.4, rz: Math.PI / 2 });
  });
  return k.build();
}
