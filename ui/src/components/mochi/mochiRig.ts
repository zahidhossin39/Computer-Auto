// Mochi, rebuilt from scratch. The body is a stack of smooth superellipse slices fitted to the outlines
// of the reference sheet (see mochiData.ts); every other part is placed and sized from measurements of
// the same sheet. All shape numbers live in MOCHI_PARAMS so the debug lab can tune them live.
import * as THREE from "three";
import {
  DEFAULT_MASCOT_CUSTOMIZATION,
  type MascotCustomization,
  type MascotPoseVariant,
  type MascotRigHandles,
} from "../mascotRig";
import { BODY, BODY_OFFSET } from "./mochiData";

/** Every tunable shape number. Angles in radians, lengths in body units (body is ~2 tall). */
export const MOCHI_PARAMS = {
  // face window, in body angles: phi = azimuth from +Z toward +X, el = elevation
  facePhi: 0.01,
  faceEl: 0.457,
  faceHalfW: 0.491,
  faceHalfH: 0.241,
  faceExp: 2.6,
  faceRecess: 0.06,
  faceLip: 0.018,
  faceRim: 0.2,
  // eyes / mouth (angles relative to the face centre)
  eyeDx: 0.228,
  eyeDy: 0.004,
  eyeLen: 0.08,
  eyeR: 0.045,
  mouthDy: -0.032,
  mouthW: 0.06,
  mouthR: 0.015,
  // belly x (angles)
  bellyPhi: -0.03,
  bellyEl: -0.43,
  bellySize: 0.135,
  // cap
  capX: 0.3054,
  capY: 1.1291,
  capZ: 0.0963,
  capRx: 0.1,
  capRy: -0.5001,
  capRz: -0.337,
  capSink: 0.015,
  capScale: 0.4875,
  capH: 1.18,
  capDepth: 1.08,
  brimSpan: 0.8562,
  brimReach: 1.1701,
  brimPitch: 0.55,
  brimCurl: 0.1302,
  brimTip: 0.633,
  pipeR: 0.075,
  // free arm (character's left, +x)
  armX: 0.8302,
  armY: -0.1993,
  armZ: 0.1786,
  armRx: -0.0783,
  armRz: 0.0284,
  armLen: 0.5,
  armW: 0.3308,
  armD: 0.308,
  // cup arm (character's right, -x)
  cupX: -0.9435,
  cupY: -0.2319,
  cupZ: 0.2771,
  cupRy: -0.3649,
  cupRz: 0.1806,
  cupH: 0.8,
  cupR: 0.33,
  pawR: 0.16,
  sipRx: 0.0,
  sipRy: 0.1,
  sipRz: -0.1,
  strawBend: 1.209,
};
export type MochiParams = typeof MOCHI_PARAMS;
/** Build switches (the lab turns the slow occlusion bake off while searching). */
export const MOCHI_BUILD = { bakeAO: true };
const bodyCache = new Map<string, THREE.BufferGeometry>();
function bodyGeometryCached(p: MochiParams): THREE.BufferGeometry {
  const key = [p.facePhi, p.faceEl, p.faceHalfW, p.faceHalfH, p.faceExp, p.faceRecess, p.faceLip, p.faceRim].join(",");
  let base = bodyCache.get(key);
  if (!base) {
    if (bodyCache.size > 8) bodyCache.clear();
    base = buildBodyGeometry(p);
    bodyCache.set(key, base);
  }
  const g = base.clone();
  g.userData = { face: base.userData.face, rim: base.userData.rim };
  return g;
}

const smooth = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------- body: stacked superellipse slices (see mochiData.ts for the formula)
function slice(t: number) {
  const env = Math.sqrt(Math.max(0, 1 - t * t));
  const a = BODY.A * env * (1 + BODY.k1 * t + BODY.k2 * t * t + BODY.k3 * t * t * t);
  return { a, b: a * (BODY.r0 + BODY.r1 * t), zc: BODY.c1 * t + BODY.c2 * t * t };
}
/** < 1 inside the raw (uncarved) body, in fit space (before BODY_OFFSET). */
function bodyField(x: number, y: number, z: number): number {
  const t = (y - BODY.y0) / BODY.H;
  if (Math.abs(t) >= 1) return 2;
  const { a, b, zc } = slice(t);
  if (a < 1e-6) return 2;
  return Math.pow(Math.abs(x / a), BODY.n) + Math.pow(Math.abs((z - zc) / b), BODY.n);
}
/** Centre the angular coordinates (face window, features) are measured from. */
const C0 = new THREE.Vector3(0, BODY.y0, 0);
/** Distance from C0 to the raw body surface along unit direction d. */
function rawRadius(d: THREE.Vector3): number {
  let lo = 0, hi = 3;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (bodyField(C0.x + d.x * m, C0.y + d.y * m, C0.z + d.z * m) < 1) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/** Signed superellipse distance of (phi, el) from the face window edge: < 0 inside. */
function faceDist(p: MochiParams, phi: number, el: number): number {
  const u = Math.abs(phi - p.facePhi) / p.faceHalfW;
  const v = Math.abs(el - p.faceEl) / p.faceHalfH;
  const n = p.faceExp;
  return Math.pow(Math.pow(u, n) + Math.pow(v, n), 1 / n) - 1;
}

/** Carve the face window into a raw radius r0 along direction d (from C0). */
function carve(p: MochiParams, d: THREE.Vector3, r0: number): { r: number; face: number; rim: number } {
  if (d.z <= 0) return { r: r0, face: 0, rim: 0 };
  const phi = Math.atan2(d.x, d.z);
  const el = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
  const fd = faceDist(p, phi, el);
  // recess: full depth well inside, rolling up over a soft rounded lip at the edge
  const w = p.faceRim;
  const inside = 1 - smooth(-w, 0.15 * w, fd);
  const lip = Math.exp(-Math.pow((fd - 0.25 * w) / (0.55 * w), 2));
  const r = r0 * (1 - p.faceRecess * inside) + p.faceLip * lip;
  return { r, face: 1 - smooth(-0.6 * w, 0, fd), rim: Math.exp(-Math.pow((fd + 0.45 * w) / (0.35 * w), 2)) };
}

const BODY_OFFSET_V = new THREE.Vector3(BODY_OFFSET[0], BODY_OFFSET[1], BODY_OFFSET[2]);
const dirOf = (phi: number, el: number) =>
  new THREE.Vector3(Math.sin(phi) * Math.cos(el), Math.sin(el), Math.cos(phi) * Math.cos(el));

/** Rig-space point + outward normal on the carved body at body angles (phi, el), lifted along the normal. */
export function bodyPointAt(p: MochiParams, phi: number, el: number, lift = 0) {
  const at = (a: number, b: number) => {
    const d = dirOf(a, b);
    return d.clone().multiplyScalar(carve(p, d, rawRadius(d)).r).add(C0).add(BODY_OFFSET_V);
  };
  const e = 0.004;
  const c = at(phi, el);
  const tu = at(phi + e, el).sub(at(phi - e, el));
  const tv = at(phi, el + e).sub(at(phi, el - e));
  const n = new THREE.Vector3().crossVectors(tu, tv).normalize();
  if (n.dot(dirOf(phi, el)) < 0) n.negate();
  return { pos: c.addScaledVector(n, lift), normal: n };
}

function buildBodyGeometry(p: MochiParams): THREE.BufferGeometry {
  // rings of the slice surface, cosine-spaced in t, with one shared vertex at each pole
  const NT = 220;
  const NA = 280;
  const e = 2 / BODY.n;
  const verts: number[] = [];
  const face: number[] = [];
  const rim: number[] = [];
  const v = new THREE.Vector3();
  const d = new THREE.Vector3();
  const push = (x: number, y: number, z: number) => {
    v.set(x, y, z);
    d.copy(v).sub(C0);
    const r0 = d.length();
    d.divideScalar(r0 || 1);
    const c = carve(p, d, r0);
    verts.push(C0.x + d.x * c.r + BODY_OFFSET_V.x, C0.y + d.y * c.r + BODY_OFFSET_V.y, C0.z + d.z * c.r + BODY_OFFSET_V.z);
    face.push(c.face);
    rim.push(c.rim);
  };
  push(0, BODY.y0 - BODY.H, slice(-1).zc); // bottom pole
  for (let j = 1; j < NT; j++) {
    const t = -Math.cos((j / NT) * Math.PI);
    const { a, b, zc } = slice(t);
    const y = BODY.y0 + BODY.H * t;
    for (let i = 0; i < NA; i++) {
      const g = (i / NA) * Math.PI * 2;
      const sn = Math.sin(g), cs = Math.cos(g);
      push(a * Math.sign(sn) * Math.pow(Math.abs(sn), e), y, zc + b * Math.sign(cs) * Math.pow(Math.abs(cs), e));
    }
  }
  push(0, BODY.y0 + BODY.H, slice(1).zc); // top pole
  const idx: number[] = [];
  const ring = (j: number, i: number) => 1 + (j - 1) * NA + (i % NA);
  const top = 1 + (NT - 1) * NA;
  for (let i = 0; i < NA; i++) {
    idx.push(0, ring(1, i + 1), ring(1, i));
    idx.push(top, ring(NT - 1, i), ring(NT - 1, i + 1));
  }
  for (let j = 1; j < NT - 1; j++)
    for (let i = 0; i < NA; i++) {
      const a0 = ring(j, i), a1 = ring(j, i + 1), b0 = ring(j + 1, i), b1 = ring(j + 1, i + 1);
      idx.push(a0, a1, b0, b0, a1, b1);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.userData.face = new Float32Array(face);
  geo.userData.rim = new Float32Array(rim);
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(verts.length), 3));
  return geo;
}

function paintBody(geo: THREE.BufferGeometry, body: THREE.Color) {
  const face: Float32Array = geo.userData.face;
  const rim: Float32Array = geo.userData.rim;
  const occ: Float32Array | undefined = geo.userData.occ;
  const col = geo.attributes.color as THREE.BufferAttribute;
  const plate = body.clone().lerp(new THREE.Color(0xf4f2a8), 0.38);
  const c = new THREE.Color();
  for (let i = 0; i < col.count; i++) {
    c.copy(body).lerp(plate, face[i]);
    const shade = (1 - 0.1 * rim[i]) * (occ ? occ[i] : 1);
    col.setXYZ(i, c.r * shade, c.g * shade, c.b * shade);
  }
  col.needsUpdate = true;
}

// ---------- small geometry helpers
function tube(points: THREE.Vector3[], r: number, mat: THREE.Material, closed = false, seg = 64) {
  const curve = new THREE.CatmullRomCurve3(points, closed, "centripetal");
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, seg, r, 12, closed), mat);
  if (!closed) {
    for (const t of [0, 1]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), mat);
      cap.position.copy(curve.getPoint(t));
      m.add(cap);
    }
  }
  return m;
}
function capsule(len: number, r: number, mat: THREE.Material) {
  return new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 8, 16), mat);
}

/** Place `obj` on the body surface at (phi, el), facing outward, with its +Y kept "up". */
function placeOnBody(p: MochiParams, obj: THREE.Object3D, phi: number, el: number, lift: number) {
  const { pos, normal } = bodyPointAt(p, phi, el, lift);
  obj.position.copy(pos);
  const up = new THREE.Vector3(0, 1, 0);
  const x = new THREE.Vector3().crossVectors(up, normal).normalize();
  const y = new THREE.Vector3().crossVectors(normal, x).normalize();
  obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, normal));
}

// ---------- cap
function buildCap(p: MochiParams, mats: { body: THREE.Material; trim: THREE.Material; inner: THREE.Material }) {
  const g = new THREE.Group();
  const H = p.capH;
  const DZ = p.capDepth;
  // crown: superellipse dome over an oval base (radius 1 across, DZ front-to-back)
  const crownPt = (a: number, t: number, off = 0) => {
    const ct = Math.cos(t);
    const rr = Math.pow(Math.max(0, ct), 0.8) + off;
    return new THREE.Vector3(Math.sin(a) * rr, Math.sin(t) * (H + off), Math.cos(a) * rr * DZ);
  };
  const segA = 96;
  const segT = 40;
  const verts: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= segT; j++) {
    const t = (j / segT) * (Math.PI / 2);
    for (let i = 0; i <= segA; i++) {
      const a = (i / segA) * Math.PI * 2;
      const v = crownPt(a, t);
      verts.push(v.x, v.y, v.z);
    }
  }
  for (let j = 0; j < segT; j++)
    for (let i = 0; i < segA; i++) {
      const a = j * (segA + 1) + i;
      const b = a + segA + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  cg.setIndex(idx);
  cg.computeVertexNormals();
  const crownMesh = new THREE.Mesh(cg, mats.body);
  crownMesh.castShadow = true;
  g.add(crownMesh);
  // inner shell so the underside reads dark from below
  const inner = new THREE.Mesh(cg, mats.inner);
  inner.scale.setScalar(0.97);
  (inner.material as THREE.Material).side = THREE.BackSide;
  g.add(inner);
  const r = p.pipeR;
  // seams: six meridians, the first through the front centre
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const pts: THREE.Vector3[] = [];
    for (let j = 0; j <= 16; j++) pts.push(crownPt(a, (j / 16) * (Math.PI / 2) * 0.97, 0.004));
    g.add(tube(pts, r * 0.72, mats.trim, false, 32));
  }
  // button
  const btn = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), mats.body);
  btn.scale.set(1, 0.65, 1);
  btn.position.set(0, H + 0.03, 0);
  g.add(btn);
  // headband
  const band: THREE.Vector3[] = [];
  for (let i = 0; i < 64; i++) band.push(crownPt((i / 64) * Math.PI * 2, 0.02, 0.01));
  g.add(tube(band, r, mats.trim, true, 128));
  // back strap opening: dark half disc + purple arch
  const arch: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const s = (i / 16) * Math.PI;
    const a = Math.PI + Math.cos(s) * 0.32;
    arch.push(crownPt(a, Math.sin(s) * 0.36 + 0.02, 0.006));
  }
  g.add(tube(arch, r * 0.8, mats.trim, false, 32));
  const holeShape = new THREE.Shape();
  holeShape.absarc(0, 0, 0.3, 0, Math.PI, false);
  const hole = new THREE.Mesh(new THREE.ShapeGeometry(holeShape, 16), mats.inner);
  hole.position.copy(crownPt(Math.PI, 0.02, 0.004));
  hole.rotation.y = Math.PI;
  hole.scale.set(1, 1.05, 1);
  g.add(hole);
  // brim: leaf attached along the front of the band, pitched up by brimPitch, curled across
  const span = p.brimSpan;
  const nu = 40;
  const nv = 14;
  const brimSurf = (u: number, v: number, off: number) => {
    // u in [-1,1] across, v in [0,1] root->tip
    const a = u * span;
    const root = crownPt(a, 0.0);
    const out = Math.pow(Math.max(0, 1 - Math.abs(u) ** 2), Math.max(0.05, p.brimTip)) * p.brimReach;
    // leaf grows forward (+z) from the root
    const fwd = new THREE.Vector3(Math.sin(a) * 0.35, 0, 1).normalize();
    const pt = root.clone().addScaledVector(fwd, out * v);
    // curl: sides drop relative to the middle (a U across the brim)
    pt.y -= p.brimCurl * u * u * v;
    // pitch up about the x axis through the root line (z = DZ*cos(span)...)
    const pivotZ = Math.cos(span) * DZ * 0.5;
    const yz = new THREE.Vector2(pt.z - pivotZ, pt.y);
    const ca = Math.cos(p.brimPitch * v ** 0.6);
    const sa = Math.sin(p.brimPitch * v ** 0.6);
    pt.z = pivotZ + yz.x * ca - yz.y * sa;
    pt.y = yz.x * sa + yz.y * ca;
    pt.y += off;
    return pt;
  };
  const bv: number[] = [];
  const bi: number[] = [];
  const th = 0.09;
  for (const side of [0, 1]) {
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const q = brimSurf((i / nu) * 2 - 1, j / nv, side ? -th : 0);
        bv.push(q.x, q.y, q.z);
      }
  }
  const S = (nu + 1) * (nv + 1);
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + nu + 1;
      bi.push(a, b, a + 1, a + 1, b, b + 1);
      bi.push(S + a, S + a + 1, S + b, S + a + 1, S + b + 1, S + b);
    }
  // rim strip joining top and bottom along the outer edge
  const edge: THREE.Vector3[] = [];
  for (let i = 0; i <= nu; i++) edge.push(brimSurf((i / nu) * 2 - 1, 1, -th / 2));
  const bg = new THREE.BufferGeometry();
  bg.setAttribute("position", new THREE.Float32BufferAttribute(bv, 3));
  bg.setIndex(bi);
  bg.computeVertexNormals();
  const brim = new THREE.Mesh(bg, mats.body);
  (brim.material as THREE.Material).side = THREE.DoubleSide;
  brim.castShadow = true;
  g.add(brim);
  // piping all the way round the brim edge (tip edge + the two short sides)
  const pipe: THREE.Vector3[] = [];
  for (let j = 0; j <= 6; j++) pipe.push(brimSurf(-1, j / 6, -th / 2));
  for (let i = 1; i < nu; i++) pipe.push(edge[i]);
  for (let j = 6; j >= 0; j--) pipe.push(brimSurf(1, j / 6, -th / 2));
  g.add(tube(pipe, r * 0.85, mats.trim, false, 160));
  return g;
}

// ---------- arms and cup
function teardrop(len: number, w: number, d: number, mat: THREE.Material) {
  // lathe profile: narrow at the top (shoulder), full and round at the bottom
  const pts: THREE.Vector2[] = [];
  const n = 32;
  for (let i = 0; i <= n; i++) {
    const t = i / n; // 0 bottom -> 1 top
    const y = -Math.cos(t * Math.PI) * 0.5 + 0.5;
    const rad = Math.sin(t * Math.PI) * (1 - 0.55 * t) ** 1.1;
    pts.push(new THREE.Vector2(Math.max(1e-4, rad), y - 0.5));
  }
  const geo = new THREE.LatheGeometry(pts, 48);
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(w, len, d);
  m.castShadow = true;
  return m;
}

function buildCup(p: MochiParams, mats: { cup: THREE.Material; trim: THREE.Material }) {
  const g = new THREE.Group();
  const H = p.cupH;
  const R = p.cupR;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 0.86, H, 40, 1), mats.cup);
  body.castShadow = true;
  g.add(body);
  // rounded bottom edge and lid
  const lidProfile: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    // flat-ish top that rolls over a fat rounded lip
    const a = (i / 24) * Math.PI;
    lidProfile.push(new THREE.Vector2(R * 0.985 + Math.sin(a) * 0.045, 0.045 * Math.cos(a)));
  }
  lidProfile.unshift(new THREE.Vector2(0, 0.075), new THREE.Vector2(R * 0.7, 0.06));
  lidProfile.reverse();
  const lid = new THREE.Mesh(new THREE.LatheGeometry(lidProfile, 48), mats.cup);
  lid.position.y = H / 2 + 0.02;
  lid.castShadow = true;
  g.add(lid);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.99, 0.032, 10, 48), mats.trim);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = H / 2 - 0.13;
  g.add(ring);
  // straw: up from the lid, then bent sideways
  const s0 = new THREE.Vector3(0, H / 2 + 0.1, 0);
  const s1 = new THREE.Vector3(0, H / 2 + 0.36, 0);
  const s2 = s1.clone().add(new THREE.Vector3(Math.sin(p.strawBend) * 0.24, Math.cos(p.strawBend) * 0.24, 0));
  const straw = new THREE.Group();
  const seg = (a: THREE.Vector3, b: THREE.Vector3) => {
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, len, 16), mats.cup);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, len, 8), mats.trim);
    line.position.set(-0.046, 0, 0.014);
    m.add(line);
    return m;
  };
  straw.add(seg(s0, s1), seg(s1, s2));
  const knee = new THREE.Mesh(new THREE.SphereGeometry(0.056, 16, 12), mats.cup);
  knee.position.copy(s1);
  straw.add(knee);
  g.add(straw);
  g.userData.strawTip = s2;
  return g;
}

// ---------- expressions
function buildFace(p: MochiParams, plum: THREE.Material) {
  const g = new THREE.Group();
  const at = (dphi: number, del: number, lift: number) => {
    const { pos, normal } = bodyPointAt(p, p.facePhi + dphi, p.faceEl + del, lift);
    return { pos, normal };
  };
  const pillAt = (dphi: number) => {
    const o = new THREE.Group();
    const c = capsule(p.eyeLen, p.eyeR, plum);
    c.scale.z = 0.6;
    o.add(c);
    placeOnBody(p, o, p.facePhi + dphi, p.faceEl + p.eyeDy, p.eyeR * 0.3);
    return o;
  };
  const arc = (dphi: number, del: number, w: number, bend: number, r: number) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const s = i / 12 - 0.5;
      pts.push(at(dphi + s * 2 * w, del + bend * (1 - 4 * s * s), r * 0.4).pos);
    }
    return tube(pts, r, plum, false, 24);
  };
  const pillEyes = new THREE.Group();
  pillEyes.add(pillAt(-p.eyeDx), pillAt(p.eyeDx));
  const happyArchEyes = new THREE.Group();
  happyArchEyes.add(arc(-p.eyeDx, p.eyeDy - 0.02, 0.07, 0.04, p.mouthR), arc(p.eyeDx, p.eyeDy - 0.02, 0.07, 0.04, p.mouthR));
  const closedDownEyes = new THREE.Group();
  closedDownEyes.add(arc(-p.eyeDx, p.eyeDy, 0.075, -0.03, p.mouthR), arc(p.eyeDx, p.eyeDy, 0.075, -0.03, p.mouthR));
  const squintChevronEyes = new THREE.Group();
  for (const sx of [-1, 1]) {
    const pts = [
      at(sx * p.eyeDx - 0.05 * sx, p.eyeDy + 0.04, 0.008).pos,
      at(sx * p.eyeDx + 0.04 * sx, p.eyeDy, 0.008).pos,
      at(sx * p.eyeDx - 0.05 * sx, p.eyeDy - 0.04, 0.008).pos,
    ];
    squintChevronEyes.add(tube(pts, p.mouthR, plum, false, 16));
  }
  const smileMouth = new THREE.Group();
  smileMouth.add(arc(0, p.mouthDy, p.mouthW, -0.025, p.mouthR));
  const worryMouth = new THREE.Group();
  worryMouth.add(arc(0, p.mouthDy - 0.01, p.mouthW * 0.8, 0.02, p.mouthR));
  // pursed "C" mouth, open toward the straw on the left
  const puckerMouth = new THREE.Group();
  {
    const pts: THREE.Vector3[] = [];
    const cy = p.mouthDy - 0.035;
    for (let i = 0; i <= 16; i++) {
      const a = 0.7 + (i / 16) * (Math.PI * 2 - 1.4);
      pts.push(at(0.012 - Math.cos(a) * 0.03, cy + Math.sin(a) * 0.034, 0.008).pos);
    }
    puckerMouth.add(tube(pts, p.mouthR * 1.1, plum, false, 32));
  }
  // small kitty "y" mouth (used while listening, as in the sheet's second pose)
  const sipMouth = new THREE.Group();
  {
    const y0 = p.mouthDy + 0.005;
    const join = at(0, y0 - 0.012, 0.008).pos;
    for (const sx of [-1, 1])
      sipMouth.add(tube([at(sx * 0.042, y0 + 0.022, 0.008).pos, at(sx * 0.02, y0 + 0.002, 0.008).pos, join], p.mouthR, plum, false, 12));
    sipMouth.add(tube([join, at(0, y0 - 0.048, 0.008).pos], p.mouthR, plum, false, 8));
  }
  g.add(pillEyes, happyArchEyes, closedDownEyes, squintChevronEyes, smileMouth, worryMouth, puckerMouth, sipMouth);
  return { g, pillEyes, happyArchEyes, closedDownEyes, squintChevronEyes, smileMouth, worryMouth, puckerMouth, sipMouth };
}

// ---------- baked contact occlusion: darkens the body where other parts sit close
function bakeOcclusion(geo: THREE.BufferGeometry, occluders: THREE.Object3D[], root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  let samples: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  for (const o of occluders)
    o.traverse((m) => {
      if (!(m instanceof THREE.Mesh)) return;
      const pa = m.geometry.attributes.position as THREE.BufferAttribute;
      const step = Math.max(1, Math.floor(pa.count / 900));
      for (let i = 0; i < pa.count; i += step) samples.push(v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld).clone());
    });
  if (samples.length > 1600) {
    const step = samples.length / 1600;
    samples = Array.from({ length: 1600 }, (_, i) => samples[Math.floor(i * step)]);
  }
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const occ = new Float32Array(pos.count);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nrm, i);
    let s = 0;
    for (const q of samples) {
      const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 0.16) continue;
      const along = (dx * n.x + dy * n.y + dz * n.z) / Math.sqrt(d2 + 1e-6);
      if (along <= 0.05) continue;
      s += along / (1 + 120 * d2);
    }
    occ[i] = 1 - 0.7 * (1 - Math.exp(-0.08 * s));
  }
  geo.userData.occ = occ;
}


/**
 * Slide the cap along its own up axis until its headband just touches the head all the way round:
 * no gap anywhere (the band may sink a little into the clay where the head bulges).
 */
function seatCap(p: MochiParams, cap: THREE.Object3D) {
  cap.updateMatrix();
  const ring: THREE.Vector3[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ring.push(new THREE.Vector3(Math.sin(a), 0, Math.cos(a) * p.capDepth).applyMatrix4(cap.matrix).sub(BODY_OFFSET_V));
  }
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cap.quaternion);
  const worst = (s: number) => {
    let m = 0;
    for (const q of ring) m = Math.max(m, bodyField(q.x - up.x * s, q.y - up.y * s, q.z - up.z * s));
    return m;
  };
  let lo = -0.6, hi = 0.8; // s > 0 moves the cap down into the head
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (worst(m) > 1) lo = m;
    else hi = m;
  }
  cap.position.addScaledVector(up, -(hi + p.capSink));
}

export function createMochiRig(): MascotRigHandles {
  const p = MOCHI_PARAMS;
  const root = new THREE.Group();
  const floatGroup = new THREE.Group();
  root.add(floatGroup);
  const bodyPivot = new THREE.Group();
  floatGroup.add(bodyPivot);

  const clay = (hex: number, rough = 0.62) =>
    new THREE.MeshPhysicalMaterial({ color: hex, roughness: rough, metalness: 0, sheen: 0.2, sheenRoughness: 0.8, sheenColor: new THREE.Color(0xf4f6d0) });
  const bodyMat = clay(0xffffff);
  bodyMat.vertexColors = true;
  const limeMat = clay(0xb5ca4a);
  const limeBrightMat = clay(0xbed252);
  const purpleTrimMat = clay(0x877295, 0.55);
  const plumFeatureMat = clay(0x6f5a7e, 0.9);
  plumFeatureMat.sheen = 0;
  const freckleMat = clay(0x9fb23e);
  const capInnerMat = new THREE.MeshStandardMaterial({ color: 0x5f6b25, roughness: 0.9 });

  const bodyGeo = bodyGeometryCached(p);
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyPivot.add(bodyMesh);

  const face = buildFace(p, plumFeatureMat);
  const faceGroup = face.g;
  bodyPivot.add(faceGroup);

  // belly x
  const belly = new THREE.Group();
  for (const s of [-1, 1]) {
    const c = capsule(p.bellySize, 0.028, plumFeatureMat);
    c.rotation.z = (s * Math.PI) / 4;
    c.scale.z = 0.5;
    belly.add(c);
  }
  placeOnBody(p, belly, p.bellyPhi, p.bellyEl, 0.0);
  bodyPivot.add(belly);

  // freckles on the character's left cheek
  const freckles = new THREE.Group();
  for (const [a, b] of [[0.78, 0.32], [0.86, 0.28], [0.82, 0.22], [0.92, 0.33], [0.9, 0.24]] as const) {
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), freckleMat);
    placeOnBody(p, f, a, b, 0.0);
    freckles.add(f);
  }
  bodyPivot.add(freckles);

  // cap
  const capGroup = new THREE.Group();
  const capInner = buildCap(p, { body: limeMat, trim: purpleTrimMat, inner: capInnerMat });
  capGroup.add(capInner);
  capGroup.position.set(p.capX, p.capY, p.capZ);
  capGroup.rotation.set(p.capRx, p.capRy, p.capRz, "ZXY"); // brim direction about Y, then lean about world X and Z
  capGroup.scale.setScalar(p.capScale);
  seatCap(p, capGroup);
  bodyPivot.add(capGroup);

  // free arm
  const leftArmGroup = new THREE.Group();
  const arm = teardrop(p.armLen * 2, p.armW, p.armD, limeMat);
  leftArmGroup.add(arm);
  arm.position.y = -p.armLen * 0.5;
  leftArmGroup.position.set(p.armX, p.armY + p.armLen * 0.5, p.armZ);
  leftArmGroup.rotation.set(p.armRx, 0, p.armRz);
  bodyPivot.add(leftArmGroup);

  // cup arm: paw + cup
  const rightArmHoldGroup = new THREE.Group();
  const cupGroup = buildCup(p, { cup: limeBrightMat, trim: purpleTrimMat });
  const paw = new THREE.Mesh(new THREE.SphereGeometry(p.pawR, 32, 24), limeMat);
  paw.scale.set(0.95, 1.05, 0.9);
  paw.position.set(-p.cupR * 0.85, -p.cupH * 0.12, p.cupR * 0.6);
  paw.castShadow = true;
  rightArmHoldGroup.add(cupGroup, paw);
  rightArmHoldGroup.position.set(p.cupX, p.cupY, p.cupZ);
  rightArmHoldGroup.rotation.set(0, p.cupRy, p.cupRz);
  bodyPivot.add(rightArmHoldGroup);

  if (MOCHI_BUILD.bakeAO) bakeOcclusion(bodyGeo, [capGroup, leftArmGroup, rightArmHoldGroup], root);
  const custom: MascotCustomization = { ...DEFAULT_MASCOT_CUSTOMIZATION };
  paintBody(bodyGeo, new THREE.Color(custom.bodyColor));

  // bounce lines (shown on happy hops)
  const bounceLinesGroup = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const l = capsule(0.12, 0.018, purpleTrimMat);
    l.rotation.z = Math.PI / 2.6;
    l.position.set(0.75 + i * 0.13, -1.0 + i * 0.05, 0.3);
    bounceLinesGroup.add(l);
  }
  bounceLinesGroup.visible = false;
  floatGroup.add(bounceLinesGroup);

  // floor shadow: soft radial disc
  const shCanvas = document.createElement("canvas");
  shCanvas.width = shCanvas.height = 128;
  const sctx = shCanvas.getContext("2d")!;
  const grad = sctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(70,40,110,0.42)");
  grad.addColorStop(0.55, "rgba(70,40,110,0.18)");
  grad.addColorStop(1, "rgba(70,40,110,0)");
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 128, 128);
  const shTex = new THREE.CanvasTexture(shCanvas);
  const floorShadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 0.5),
    new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false })
  );
  floorShadowMesh.rotation.x = -Math.PI / 2;
  floorShadowMesh.position.y = -1.32;
  root.add(floorShadowMesh);

  const expressions = {
    pillEyes: face.pillEyes,
    closedDownEyes: face.closedDownEyes,
    happyArchEyes: face.happyArchEyes,
    squintChevronEyes: face.squintChevronEyes,
    smileMouth: face.smileMouth,
    puckerMouth: face.puckerMouth,
    sipMouth: face.sipMouth,
    worryMouth: face.worryMouth,
  };
  const showExpr = (eyes: keyof typeof expressions, mouth: keyof typeof expressions) => {
    for (const [k, g] of Object.entries(expressions)) g.visible = k === eyes || k === mouth;
  };

  // rest transforms for the cup hand, so poses can blend from them
  const cupRest = { pos: rightArmHoldGroup.position.clone(), rot: rightArmHoldGroup.rotation.clone() };
  // sipping: tilt the cup toward the face and slide it so the straw tip lands on the mouth
  const sipRot = new THREE.Euler(p.sipRx, p.sipRy, p.sipRz);
  // the pursed mouth sits a little below the resting smile
  // straw tip goes into the left side of the pursed "C" mouth, below the closed eyes
  const mouth = bodyPointAt(p, p.facePhi - 0.02, p.faceEl + p.mouthDy - 0.035, 0.03).pos;
  const tipLocal = (cupGroup.userData.strawTip as THREE.Vector3).clone();
  const sipPos = mouth.sub(tipLocal.clone().applyEuler(sipRot));
  // listening: cup lifted beside the face, straw tip resting near the cheek (the sheet's second pose)
  const nearRot = new THREE.Euler(cupRest.rot.x, cupRest.rot.y, cupRest.rot.z - 0.1);
  const nearPos = cupRest.pos.clone().add(new THREE.Vector3(0.05, 0.12, 0.05));

  let blink = 0;
  let nextBlink = 2.5;
  let sipBlend = 0;
  let nearBlend = 0;
  const lerpEuler = (a: THREE.Euler, b: THREE.Euler, k: number) =>
    new THREE.Euler(THREE.MathUtils.lerp(a.x, b.x, k), THREE.MathUtils.lerp(a.y, b.y, k), THREE.MathUtils.lerp(a.z, b.z, k));

  function applyPose(variant: MascotPoseVariant, t: number, sip: number, near = 0) {
    // expressions
    if (variant === "happy_sip") showExpr("closedDownEyes", "puckerMouth");
    else if (variant === "listening") showExpr("pillEyes", "sipMouth");
    else if (variant === "processing" || variant === "executing") showExpr("closedDownEyes", "smileMouth");
    else if (variant === "guardrail" || variant === "error") showExpr("squintChevronEyes", "worryMouth");
    else showExpr("pillEyes", "smileMouth");
    // cup to the mouth while sipping
    const basePos = cupRest.pos.clone().lerp(nearPos, near);
    const baseRot = lerpEuler(cupRest.rot, nearRot, near);
    rightArmHoldGroup.position.lerpVectors(basePos, sipPos, sip);
    rightArmHoldGroup.rotation.copy(lerpEuler(baseRot, sipRot, sip));
    // free arm: gentle sway, waves on error
    leftArmGroup.rotation.z = p.armRz + Math.sin(t * 1.6) * 0.04 + (variant === "error" ? Math.sin(t * 9) * 0.12 : 0);
  }

  const setPoseSnapshot: MascotRigHandles["setPoseSnapshot"] = (variant, options) => {
    const yaw = options?.yaw ?? 0;
    const pitch = options?.pitch ?? 0;
    const time = options?.time ?? 0;
    bodyPivot.rotation.set(pitch, yaw, 0);
    floatGroup.position.y = 0;
    applyPose(variant, time, variant === "happy_sip" || variant === "processing" ? 1 : 0, variant === "listening" ? 1 : 0);
    floorShadowMesh.visible = options?.showShadow ?? true;
    bounceLinesGroup.visible = false;
  };

  const updateAnimation: MascotRigHandles["updateAnimation"] = ({ state, audioLevel, time, dt, pointerX, pointerY, clickImpulse, playfulOverride }) => {
    const variant: MascotPoseVariant = playfulOverride ?? state;
    // float + squash
    const bob = Math.sin(time * 1.8) * 0.045;
    floatGroup.position.y = bob + clickImpulse * 0.18 * Math.sin(Math.min(1, clickImpulse) * Math.PI);
    const squash = 1 + Math.sin(time * 3.6) * 0.008 + audioLevel * 0.03;
    bodyPivot.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    floorShadowMesh.scale.setScalar(1 - bob * 1.4);
    // look toward the pointer
    const ty = THREE.MathUtils.clamp(pointerX * 0.45, -0.45, 0.45) - 0.18;
    const tx = THREE.MathUtils.clamp(-pointerY * 0.12, -0.12, 0.12);
    bodyPivot.rotation.y += (ty - bodyPivot.rotation.y) * Math.min(1, dt * 4);
    bodyPivot.rotation.x += (tx - bodyPivot.rotation.x) * Math.min(1, dt * 4);
    // blink
    nextBlink -= dt;
    if (nextBlink <= 0) {
      blink = 0.14;
      nextBlink = 2.2 + Math.random() * 2.8;
    }
    blink = Math.max(0, blink - dt);
    const sipTarget = variant === "happy_sip" || variant === "processing" ? 1 : 0;
    sipBlend += (sipTarget - sipBlend) * Math.min(1, dt * 5);
    nearBlend += ((variant === "listening" ? 1 : 0) - nearBlend) * Math.min(1, dt * 5);
    applyPose(variant, time, sipBlend, nearBlend);
    if (blink > 0 && expressions.pillEyes.visible) {
      expressions.pillEyes.visible = false;
      expressions.closedDownEyes.visible = true;
    }
    bounceLinesGroup.visible = variant === "ready" && clickImpulse > 0.2;
  };

  const applyCustomization = (c: Partial<MascotCustomization>) => {
    Object.assign(custom, c);
    const bodyCol = new THREE.Color(custom.bodyColor);
    paintBody(bodyGeo, bodyCol);
    limeMat.color.copy(bodyCol);
    limeBrightMat.color.set(custom.cupColor);
    // the sheet's purple reads warmer (dusty mauve) under this light than the raw preset colour
    purpleTrimMat.color.set(custom.trimColor).offsetHSL(0.07, -0.06, 0.04);
    plumFeatureMat.color.set(custom.trimColor).offsetHSL(0.07, -0.1, -0.03);
    freckleMat.color.copy(bodyCol).offsetHSL(0, 0, -0.08);
    capGroup.visible = custom.showCap;
    rightArmHoldGroup.visible = custom.showCup;
  };

  const dispose = () => {
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    for (const m of [bodyMat, limeMat, limeBrightMat, purpleTrimMat, plumFeatureMat, freckleMat, capInnerMat]) m.dispose();
    shTex.dispose();
    (floorShadowMesh.material as THREE.Material).dispose();
  };

  applyCustomization(custom);
  applyPose("ready", 0, 0);
  return {
    root,
    floatGroup,
    bodyMesh,
    capGroup,
    leftArmGroup,
    rightArmHoldGroup,
    cupGroup,
    faceGroup,
    bounceLinesGroup,
    floorShadowMesh,
    expressions,
    materials: { bodyMat, limeMat, limeBrightMat, purpleTrimMat, plumFeatureMat, freckleMat, capInnerMat },
    setPoseSnapshot,
    updateAnimation,
    applyCustomization,
    dispose,
  };
}

/** Lighting knobs (tuned against the reference sheet's colours in the debug lab). */
export const MOCHI_LIGHT = {
  exposure: 0.953,
  env: 0.342,
  hemi: 1.0,
  hemiSky: 0xfffcf2,
  hemiGround: 0xc9b4ec,
  key: 1.242,
  keyX: -2.5,
  keyY: 4.0,
  keyZ: 3.0,
  fill: 0.013,
  rim: 0.014,
};

/** Soft, low-contrast studio light like the reference: big key from upper left, lavender bounce. */
export function setupMochiLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  RoomEnvironmentClass: new () => THREE.Scene
) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTarget = pmremGenerator.fromScene(new RoomEnvironmentClass(), 0.04);
  scene.environment = envTarget.texture;
  const hemi = new THREE.HemisphereLight();
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfffbf0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 14;
  key.shadow.camera.left = key.shadow.camera.bottom = -2.6;
  key.shadow.camera.right = key.shadow.camera.top = 2.6;
  key.shadow.bias = -0.0005;
  key.shadow.radius = 6;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xf0e6ff);
  fill.position.set(3.5, 1.2, 3.0);
  scene.add(fill);
  const rimLight = new THREE.DirectionalLight(0xe4d0ff);
  rimLight.position.set(0.5, 3.0, -3.8);
  scene.add(rimLight);
  const apply = () => {
    const L = MOCHI_LIGHT;
    renderer.toneMappingExposure = L.exposure;
    scene.environmentIntensity = L.env;
    hemi.color.set(L.hemiSky);
    hemi.groundColor.set(L.hemiGround);
    hemi.intensity = L.hemi;
    key.intensity = L.key;
    key.position.set(L.keyX, L.keyY, L.keyZ);
    fill.intensity = L.fill;
    rimLight.intensity = L.rim;
  };
  apply();
  scene.userData.applyMochiLight = apply;
  return { pmremGenerator, envTarget, rimLight };
}
