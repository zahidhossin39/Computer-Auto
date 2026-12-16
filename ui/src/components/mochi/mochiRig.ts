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
  facePhi: -0.015,
  faceEl: 0.467,
  faceHalfW: 0.53,
  faceHalfH: 0.3,
  faceExp: 2.2,
  faceRecess: 0.06,
  faceLip: 0.006,
  faceRim: 0.2,
  // eyes / mouth (angles relative to the face centre)
  eyeDx: 0.25,
  puckerDx: -0.1, // pursed lips sit left of centre, under the left eye (sheet's sip pose)
  eyeDy: 0.02,
  eyeLen: 0.09,
  eyeR: 0.038,
  mouthDy: -0.022,
  mouthW: 0.06,
  mouthR: 0.015,
  // belly x (angles)
  bellyPhi: -0.065,
  bellyEl: -0.5,
  bellySize: 0.135,
  // cap placement on the head (fitted to the mascot sheet)
  capX: 0.217,
  capY: 1.1291,
  capZ: -0.0325,
  capRx: 0.032,
  capRy: -0.85,
  capRz: -0.102,
  capSink: 0.0,
  capScale: 0.462,
  // cap shape in its own frame (fitted to the cap blueprint): half crown width 1, brim toward +z
  capH: 1.06, // apex height above the side of the base
  capDepth: 1.03, // base half-depth front-to-back
  crownP: 2.37, // dome profile: radius = (1 - h^P)^(1/E), h = height fraction (measured from the blueprint rows)
  crownE: 2.76, // E seen in the side view (front/back of the dome)
  crownEs: -0.27, // added to E at the sides (seen in the front/back views)
  apexZ: -0.1075, // button sits a little behind the base centre
  baseF: 0.1, // front of the base rises where the brim attaches (blueprint 0.22; lower so the worn cap meets the head)
  baseFP: 2.475,
  baseB: 0.1, // back of the base dips
  seamR: 0.044,
  seamBow: 0, // the two seams beside the brim swing toward the front on their way up (radians at mid height)
  seamPhase: 0.346, // turns the six seams round the crown relative to the brim
  rootBand: 1, // front-panel arch over the brim root (the loop beside the brim edge on the sheet)
  rootBandT: 0.58, // its height up the crown (radians of t)
  pipeR: 0.069, // headband
  btnR: 0.15,
  btnH: 0.085,
  brimSpan: 1.174, // brim root half-angle round the base
  brimFlare: 0.02,
  brimReach: 0.975, // how far the tip sits past the crown front
  brimHinge: 0.55, // 0 = each strip hinges on its own root, 1 = the whole brim flips about one axis like a stiff plate
  brimTipW: 1.0, // outline width at the tip relative to the root span
  brimSq: 3.0, // outline squareness seen from above
  brimPitch: -0.45, // slope of the brim away from its root
  brimCurl: 0.167, // extra rise toward the tip
  brimCamber: 0.1, // centre of the brim higher than its side edges
  brimFlip: 1.4, // how Mochi wears it: brim hinged up round its root (0 = as in the blueprint)
  brimTh: 0.04,
  brimPipeR: 0.056,
  archW: 0.3825, // back opening half-width
  archH: 0.4625,
  archR: 0.06,
  archPhase: 0.39, // turns the back opening round the crown away from straight behind the brim
  // free arm (character's left, +x)
  armX: 0.81,
  armY: -0.194,
  armZ: 0.298,
  armRx: 0.079,
  armRz: 0.076,
  armLen: 0.46,
  armW: 0.327,
  armD: 0.3,
  armTaper: 0.35, // how narrow the arm gets toward the shoulder
  armTaperD: 0.05, // the same, front to back (seen in the back view)
  // cup arm (character's right, -x)
  cupX: -0.9265,
  cupY: -0.2654,
  cupZ: 0.1825,
  cupRy: -0.4105,
  cupRz: 0.2982,
  cupH: 0.72,
  cupBot: 0.78, // bottom radius relative to the rim (the sheet's cup tapers)
  cupR: 0.33,
  pawR: 0.2,
  sipRx: -0.577,
  sipRy: -0.41,
  sipRz: -0.204,
  strawLean: -0.095, // how far the straw tips over in the cup toward the lips while sipping
  strawLift: -0.067, // straw slides along itself while sipping (< 0: pushed into the cup, so only a short stem shows)
  strawR: 0.052, // straw tube radius
  strawBend: 1.136,
  // listening pose (sheet's second view): cup lifted beside the face, as offsets from the resting hold
  nearDx: 0.425,
  nearDy: 0.182,
  nearDz: 1.036,
  nearRx: -0.181,
  nearRy: 0.341,
  nearRz: -0.473,
  nearScale: 0.817, // the sheet draws the cup and paw smaller in the listening and sipping views
  sipScale: 0.855,
  sipReach: 0.064, // straw tip stands this far out from the pursed lips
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
/** Depth of the back half relative to the front at height t: slimmer toward the top so the side view is a pear. */
const backAt = (t: number) => (BODY.back ?? 1) + (BODY.backT ?? 0) * t;
/** < 1 inside the raw (uncarved) body, in fit space (before BODY_OFFSET). */
function bodyField(x: number, y: number, z: number): number {
  const t = (y - BODY.y0) / BODY.H;
  if (Math.abs(t) >= 1) return 2;
  const { a, b, zc } = slice(t);
  if (a < 1e-6) return 2;
  // the back half can be slimmer than the front (the side view shows an egg, not a ball); 1 = symmetric
  const bz = z < zc ? b * backAt(t) : b;
  return Math.pow(Math.abs(x / a), BODY.n) + Math.pow(Math.abs((z - zc) / bz), BODY.n);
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
      const bz = cs < 0 ? b * backAt(t) : b; // slimmer back half, same as bodyField
      push(a * Math.sign(sn) * Math.pow(Math.abs(sn), e), y, zc + bz * Math.sign(cs) * Math.pow(Math.abs(cs), e));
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
const capBaseY = (p: MochiParams, a: number) =>
  p.baseF * Math.pow(Math.max(0, Math.cos(a)), p.baseFP) - p.baseB * Math.max(0, -Math.cos(a));
/** Crown radius factor at height fraction h (0 base, 1 apex) and angle a. */
function capProfile(p: MochiParams, a: number, h: number) {
  const e = Math.max(0.3, p.crownE + p.crownEs * Math.sin(a) ** 2);
  return Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, Math.max(0, h)), p.crownP)), 1 / e);
}
/** Point on the crown: a round the base (0 = front), t from the base (0) to the button (pi/2). */
function capCrownPt(p: MochiParams, a: number, t: number, off = 0) {
  const s = Math.sin(t);
  const rr = capProfile(p, a, s);
  const yb = capBaseY(p, a);
  const R = rr + off;
  return new THREE.Vector3(Math.sin(a) * R, yb + (p.capH - yb) * s + off * s, Math.cos(a) * R * p.capDepth + p.apexZ * (1 - rr));
}
/** Is a crown point inside the back opening? */
function inCapArch(p: MochiParams, v0: THREE.Vector3) {
  // turn the point so the opening (centred at pi + archPhase) is tested as if it sat straight at the back
  const c = Math.cos(p.archPhase), s = Math.sin(p.archPhase);
  const v = new THREE.Vector3(v0.x * c - v0.z * s, v0.y, v0.x * s + v0.z * c);
  if (v.z > 0) return false;
  const dy = (v.y - capBaseY(p, Math.PI + p.archPhase)) / p.archH;
  const dx = v.x / p.archW;
  return dx * dx + dy * dy < 1;
}
export function buildCap(p: MochiParams, mats: { body: THREE.Material; trim: THREE.Material; inner: THREE.Material }) {
  const g = new THREE.Group();
  const crownPt = (a: number, t: number, off = 0) => capCrownPt(p, a, t, off);
  const segA = 120;
  const segT = 44;
  const verts: number[] = [];
  const idx: number[] = [];
  const pts: THREE.Vector3[] = [];
  for (let j = 0; j <= segT; j++) {
    const t = (j / segT) * (Math.PI / 2);
    for (let i = 0; i <= segA; i++) {
      const v = crownPt((i / segA) * Math.PI * 2, t);
      pts.push(v);
      verts.push(v.x, v.y, v.z);
    }
  }
  const tmp = new THREE.Vector3();
  for (let j = 0; j < segT; j++)
    for (let i = 0; i < segA; i++) {
      const a = j * (segA + 1) + i;
      const b = a + segA + 1;
      tmp.copy(pts[a]).add(pts[b + 1]).multiplyScalar(0.5);
      if (inCapArch(p, tmp)) continue; // back opening
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  cg.setIndex(idx);
  cg.computeVertexNormals();
  const crownMesh = new THREE.Mesh(cg, mats.body);
  crownMesh.name = "capCrown";
  crownMesh.castShadow = true;
  g.add(crownMesh);
  // inside of the crown (seen through the back opening and from below)
  const inner = new THREE.Mesh(cg, mats.inner);
  inner.scale.set(0.975, 0.94, 0.975);
  (inner.material as THREE.Material).side = THREE.BackSide;
  g.add(inner);
  // six seams, the first down the front centre, all meeting at the button
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + p.seamPhase;
    // the seams either side of the brim bow toward the front panel (back to their own line at base and button)
    const bow = k === 1 ? -p.seamBow : k === 5 ? p.seamBow : 0;
    const seam: THREE.Vector3[] = [];
    for (let j = 0; j <= 18; j++) {
      const t = (j / 18) * (Math.PI / 2) * 0.995;
      const q = crownPt(a + bow * Math.sin(2 * t), t, p.seamR * 0.4);
      if (!inCapArch(p, q) || j === 18) seam.push(q);
    }
    // the back seam stops at the top of the opening
    const kept = k === 3 ? seam.filter((q) => !inCapArch(p, q)) : seam;
    if (kept.length > 1) g.add(tube(kept, p.seamR, mats.trim, false, 36));
  }
  // button
  const btn = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), mats.body);
  btn.scale.set(p.btnR, p.btnH, p.btnR);
  btn.position.set(0, p.capH + p.btnH * 0.5, p.apexZ);
  g.add(btn);
  // headband round the sides and back (it runs under the back opening too); along the brim root there is
  // no band: the brim's own edge pipe takes over at both ends, and the root reads as a shadow line
  const band: THREE.Vector3[] = [];
  const bandA0 = p.brimSpan * 1.04;
  for (let i = 0; i <= 96; i++) band.push(crownPt(bandA0 + (i / 96) * (Math.PI * 2 - 2 * bandA0), 0, -0.02)); // rolled edge, hugging the crown
  g.add(tube(band, p.pipeR, mats.trim, false, 192));
  if (p.rootBand) {
    // front-panel piping: an arch over the brim root, its feet on the headband at the brim ends, its top
    // hidden behind the flipped-up brim (seen on the sheet as a loop beside the brim's edge)
    const rb: THREE.Vector3[] = [];
    for (let i = 0; i <= 64; i++) {
      const a = -bandA0 + (i / 64) * 2 * bandA0;
      const t = p.rootBandT * Math.pow(Math.max(0, Math.cos((a / bandA0) * (Math.PI / 2))), 0.5);
      rb.push(crownPt(a, t, p.seamR * 0.4));
    }
    g.add(tube(rb, p.seamR * 1.2, mats.trim, false, 96));
  }
  // back opening border
  const ybB = capBaseY(p, Math.PI + p.archPhase);
  const arch: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const s = (i / 24) * Math.PI;
    const xw = p.archW * Math.cos(s);
    const hy = p.archH * Math.sin(s);
    const t = Math.asin(Math.min(1, Math.max(0, hy / (p.capH - ybB))));
    const rr = capProfile(p, Math.PI, Math.sin(t));
    const a = Math.PI + p.archPhase - Math.asin(Math.max(-1, Math.min(1, xw / rr)));
    arch.push(crownPt(a, t, 0.004));
  }
  g.add(tube(arch, p.archR, mats.trim, false, 48));
  // brim: from the root along the front of the base out to a rounded outline
  const span = p.brimSpan;
  const W = Math.sin(span) * (1 + Math.min(0.04, p.brimFlare)); // no stub past the crown
  const zEnd = Math.cos(span) * p.capDepth;
  const L = p.capDepth + p.brimReach - zEnd;
  const spow = (x: number, e: number) => Math.sign(x) * Math.pow(Math.abs(x), e);
  const brimPt = (u: number, v: number, off: number) => {
    const a = u * span;
    const root = crownPt(a, 0);
    const th = ((1 - u) / 2) * Math.PI;
    const ox = W * p.brimTipW * spow(Math.cos(th), 2 / p.brimSq); // brimTipW < 1 narrows the outline into a tongue
    const oz = zEnd + L * spow(Math.sin(th), 2 / p.brimSq);
    const x = root.x + (ox - root.x) * v;
    const z = root.z + (oz - root.z) * v;
    // same drop all across (the tip edge keeps the root's arch), fading out at the two ends where the brim is short
    const full = Math.hypot(ox - root.x, oz - root.z);
    const dc = p.brimReach * v * Math.min(1, full / (0.45 * p.brimReach)) ** 0.7;
    const y = root.y + dc * Math.tan(p.brimPitch) + p.brimCurl * dc * dc + p.brimCamber * v * (1 - (x / W) ** 2) + off;
    const q = new THREE.Vector3(x, y, z);
    if (p.brimFlip) {
      // hinge the strip up round its own root point, about the horizontal axis across the strip
      const dPlan = new THREE.Vector3(ox - root.x, 0, oz - root.z);
      if (dPlan.lengthSq() > 1e-8) {
        // per-strip hinge (wraps round the crown) blended toward one shared hinge across the brim (rigid plate)
        const axis = new THREE.Vector3(0, 1, 0).cross(dPlan).normalize().lerp(new THREE.Vector3(1, 0, 0), p.brimHinge).normalize();
        q.sub(root).applyAxisAngle(axis, -p.brimFlip).add(root);
      }
    }
    return q;
  };
  const nu = 64;
  const nv = 16;
  const bv: number[] = [];
  const bi: number[] = [];
  for (const side of [0, 1])
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const q = brimPt((i / nu) * 2 - 1, j / nv, side ? -p.brimTh : 0);
        bv.push(q.x, q.y, q.z);
      }
  const S = (nu + 1) * (nv + 1);
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + nu + 1;
      bi.push(a, b, a + 1, a + 1, b, b + 1);
      bi.push(S + a, S + a + 1, S + b, S + a + 1, S + b + 1, S + b);
    }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute("position", new THREE.Float32BufferAttribute(bv, 3));
  bg.setIndex(bi);
  bg.computeVertexNormals();
  const brim = new THREE.Mesh(bg, mats.body);
  brim.name = "capBrim";
  brim.castShadow = false; // its contact shade is baked; a cast shadow blacked out the crown front
  g.add(brim);
  // rolled purple edge round the brim outline
  // it runs into the headband at both ends instead of stopping in a knob
  const pipe: THREE.Vector3[] = [crownPt(-span * 1.04, 0, -0.02)];
  for (let i = 2; i <= nu - 2; i++) pipe.push(brimPt((i / nu) * 2 - 1, 1, -p.brimTh / 2));
  pipe.push(crownPt(span * 1.04, 0, -0.02));
  const pc = new THREE.CatmullRomCurve3(pipe, false, "centripetal");
  const pm = new THREE.Mesh(new THREE.TubeGeometry(pc, 160, p.brimPipeR, 12, false), mats.trim);
  pm.castShadow = true;
  g.add(pm);
  return g;
}

// ---------- arms and cup
function teardrop(len: number, w: number, d: number, mat: THREE.Material, taper = 0.55, taperD = taper) {
  // lathe profile: narrow at the top (shoulder), full and round at the bottom
  const prof = (t: number, k: number) => Math.sin(t * Math.PI) ** (1 - 0.4 * t) * (1 - k * t) ** 1.1; // rounder shoulder as the taper eases
  const pts: THREE.Vector2[] = [];
  const n = 32;
  for (let i = 0; i <= n; i++) {
    const t = i / n; // 0 bottom -> 1 top
    const y = -Math.cos(t * Math.PI) * 0.5 + 0.5;
    pts.push(new THREE.Vector2(Math.max(1e-4, prof(t, taper)), y - 0.5));
  }
  const geo = new THREE.LatheGeometry(pts, 48);
  if (taperD !== taper) {
    // front-to-back the drop can taper less than side-to-side (the back view shows a round-topped oval)
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const nv = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const t = Math.acos(THREE.MathUtils.clamp(1 - 2 * (pos.getY(i) + 0.5), -1, 1)) / Math.PI;
      const r = prof(t, taper);
      if (r < 1e-3) continue;
      const k = prof(t, taperD) / r;
      pos.setZ(i, pos.getZ(i) * k);
      // stretching z by k tilts the normal by 1/k (no recompute, so the lathe seam stays smooth)
      nv.set(nor.getX(i), nor.getY(i), nor.getZ(i) / k).normalize();
      nor.setXYZ(i, nv.x, nv.y, nv.z);
    }
  }
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(w, len, d);
  m.castShadow = true;
  return m;
}

function buildCup(p: MochiParams, mats: { cup: THREE.Material; trim: THREE.Material }) {
  const g = new THREE.Group();
  const H = p.cupH;
  const R = p.cupR;
  // tapered wall with a softly rounded bottom edge (lathe: bottom centre, round corner, up the wall)
  const wall: THREE.Vector2[] = [new THREE.Vector2(0, -H / 2)];
  const rb = 0.07;
  const rBot = R * p.cupBot;
  for (let i = 0; i <= 8; i++) {
    const a = -Math.PI / 2 + (i / 8) * (Math.PI / 2);
    wall.push(new THREE.Vector2(rBot - rb + Math.cos(a) * rb, -H / 2 + rb + Math.sin(a) * rb));
  }
  wall.push(new THREE.Vector2(R, H / 2));
  const body = new THREE.Mesh(new THREE.LatheGeometry(wall, 40), mats.cup);
  body.castShadow = true;
  g.add(body);
  // rounded bottom edge and lid
  const lidProfile: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    // flat-ish top that rolls over a fat rounded lip
    const a = (i / 24) * Math.PI;
    lidProfile.push(new THREE.Vector2(R * 0.99 + Math.sin(a) * 0.05, 0.048 * Math.cos(a))); // one fat lip, hiding the wall's top edge
  }
  lidProfile.unshift(new THREE.Vector2(0, 0.085), new THREE.Vector2(R * 0.7, 0.072));
  lidProfile.reverse();
  const lid = new THREE.Mesh(new THREE.LatheGeometry(lidProfile, 48), mats.cup);
  lid.position.y = H / 2 + 0.02;
  lid.castShadow = true;
  g.add(lid);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.99, 0.032, 10, 48), mats.trim);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = H / 2 - 0.105; // a small gap under the lid's rolled lip, as on the sheet
  g.add(ring);
  // straw: up from the lid, then bent sideways
  const s0 = new THREE.Vector3(0, H / 2 - 0.3, 0); // starts deep in the cup so the open end stays hidden when it rides up
  const s1 = new THREE.Vector3(0, H / 2 + 0.36, 0);
  const s2 = s1.clone().add(new THREE.Vector3(Math.sin(p.strawBend) * 0.24, Math.cos(p.strawBend) * 0.24, 0));
  const straw = new THREE.Group();
  // one smooth tube: straight stem, a rounded clay bend, straight tip (no kink at the knee)
  const bendR = 0.08;
  const d2 = s2.clone().sub(s1).normalize();
  const s1a = s1.clone().add(new THREE.Vector3(0, -bendR, 0));
  const s1b = s1.clone().addScaledVector(d2, bendR);
  const path = new THREE.CurvePath<THREE.Vector3>();
  path.add(new THREE.LineCurve3(s0, s1a));
  path.add(new THREE.QuadraticBezierCurve3(s1a, s1, s1b));
  path.add(new THREE.LineCurve3(s1b, s2));
  const strawTube = new THREE.Mesh(new THREE.TubeGeometry(path as unknown as THREE.Curve<THREE.Vector3>, 64, p.strawR, 16, false), mats.cup);
  strawTube.castShadow = true;
  // the plum stripe runs down one side of the straw, following the bend
  const stripePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 40; i++) {
    const u = i / 40;
    const q = path.getPointAt(u);
    const tg = path.getTangentAt(u);
    stripePts.push(q.add(new THREE.Vector3(-tg.y, tg.x, 0).multiplyScalar(p.strawR * 0.81)).add(new THREE.Vector3(0, 0, p.strawR * 0.29)));
  }
  const stripe = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(stripePts), 48, 0.015, 8, false), mats.trim);
  const tipCap = new THREE.Mesh(new THREE.CircleGeometry(p.strawR, 16), mats.cup);
  tipCap.position.copy(s2);
  tipCap.lookAt(s2.clone().add(d2));
  straw.add(strawTube, stripe, tipCap);
  g.add(straw);
  g.userData.strawTip = s2;
  g.userData.strawBase = new THREE.Vector3(0, H / 2 + 0.06, 0); // where the straw leaves the lid
  g.userData.straw = straw;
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
  // pursed lips: a "C" open to the right, the straw tip resting on its left side (as on the sheet)
  const puckerMouth = new THREE.Group();
  {
    const pts: THREE.Vector3[] = [];
    const cy = p.mouthDy - 0.09; // the pursed mouth sits lower than the smile (measured on the sheet)
    const rc = 0.039;
    for (let i = 0; i <= 20; i++) {
      const a = Math.PI * (0.3 + 1.4 * (i / 20)); // from upper right, round the left, to lower right
      pts.push(at(p.puckerDx + 0.03 + Math.cos(a) * rc * 0.8, cy + Math.sin(a) * rc * 1.25, 0.008).pos);
    }
    puckerMouth.add(tube(pts, p.mouthR * 1.1, plum, false, 48));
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
    occ[i] = 1 - 0.8 * (1 - Math.exp(-0.11 * s));
  }
  geo.userData.occ = occ;
}

/** Same contact occlusion for a part (arm, paw, brim, crown), written into its vertex colours. */
function bakePartOcclusion(mesh: THREE.Mesh, occluders: THREE.Object3D[], root: THREE.Object3D, strength = 0.75, rate = 0.11) {
  root.updateMatrixWorld(true);
  const samples: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  for (const o of occluders)
    o.traverse((m) => {
      if (!(m instanceof THREE.Mesh) || m === mesh || !m.visible) return;
      const pa = m.geometry.attributes.position as THREE.BufferAttribute;
      const step = Math.max(1, Math.floor(pa.count / 1500));
      for (let i = 0; i < pa.count; i += step) samples.push(v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld).clone());
    });
  const geo = mesh.geometry;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const col = geo.attributes.color as THREE.BufferAttribute;
  const nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    n.fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize();
    let sum = 0;
    for (const q of samples) {
      const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 0.16) continue;
      const along = (dx * n.x + dy * n.y + dz * n.z) / Math.sqrt(d2 + 1e-6);
      if (along <= 0.05) continue;
      sum += along / (1 + 120 * d2);
    }
    const o = 1 - strength * (1 - Math.exp(-rate * sum));
    col.setXYZ(i, col.getX(i) * o, col.getY(i) * o, col.getZ(i) * o);
  }
  col.needsUpdate = true;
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
    ring.push(capCrownPt(p, a, 0).applyMatrix4(cap.matrix).sub(BODY_OFFSET_V));
  }
  // drop it straight down (it is worn tipped back, so its own up axis points sideways)
  // until about a third of the band rests in the clay; capSink then presses it in further
  const up = new THREE.Vector3(0, 1, 0);
  const inside = (s: number) => {
    let k = 0;
    for (const q of ring) if (bodyField(q.x - up.x * s, q.y - up.y * s, q.z - up.z * s) < 1) k++;
    return k / ring.length;
  };
  let lo = -0.6, hi = 1.4; // s > 0 moves the cap down into the head
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (inside(m) < 0.35) lo = m;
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

  const clay = (hex: number, rough = 0.74) =>
    new THREE.MeshPhysicalMaterial({ color: hex, roughness: rough, metalness: 0, sheen: 0.2, sheenRoughness: 0.8, sheenColor: new THREE.Color(0xf4f6d0) });
  const bodyMat = clay(0xffffff);
  bodyMat.vertexColors = true;
  const limeMat = clay(0xb5ca4a);
  const limeBrightMat = clay(0xbed252);
  const purpleTrimMat = clay(0x877295, 0.55);
  const plumFeatureMat = clay(0x6f5a7e, 0.9);
  plumFeatureMat.sheen = 0;
  plumFeatureMat.specularIntensity = 0.15; // matte eyes and stitches, no glints
  const freckleMat = clay(0x9fb23e);
  const capInnerMat = new THREE.MeshStandardMaterial({ color: 0x84953a, roughness: 0.9 });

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
    const c = capsule(p.bellySize, 0.019, plumFeatureMat); // thin strokes pressed into the clay
    c.rotation.z = (s * Math.PI) / 4;
    c.scale.z = 0.5;
    belly.add(c);
  }
  placeOnBody(p, belly, p.bellyPhi, p.bellyEl, -0.006);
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
  const arm = teardrop(p.armLen * 2, p.armW, p.armD, limeMat, p.armTaper, p.armTaperD);
  leftArmGroup.add(arm);
  arm.position.y = -p.armLen * 0.5;
  leftArmGroup.position.set(p.armX, p.armY + p.armLen * 0.5, p.armZ);
  leftArmGroup.rotation.set(p.armRx, 0, p.armRz);
  bodyPivot.add(leftArmGroup);

  // cup arm: paw + cup
  const rightArmHoldGroup = new THREE.Group();
  const cupGroup = buildCup(p, { cup: limeBrightMat, trim: purpleTrimMat });
  const paw = new THREE.Mesh(new THREE.SphereGeometry(p.pawR, 32, 24), limeMat);
  // plush oval mitt wrapped round the cup's outer side at mid-height (as in the sheet)
  paw.scale.set(0.74, 1.1, 0.78); // soft mitten nub, not a ball
  paw.position.set(-p.cupR * 0.34, 0, p.cupR * 0.98);
  paw.castShadow = true;
  rightArmHoldGroup.add(cupGroup, paw);
  const pawRest = paw.position.clone();
  rightArmHoldGroup.position.set(p.cupX, p.cupY, p.cupZ);
  rightArmHoldGroup.rotation.set(0, p.cupRy, p.cupRz);
  bodyPivot.add(rightArmHoldGroup);

  // clay parts carry vertex colours so they can hold baked contact shading (white = unshaded)
  limeMat.vertexColors = true;
  root.traverse((o) => {
    // every part takes the key light's soft shadow: the body shades the free arm's inner side, the cap the head
    if (o instanceof THREE.Mesh) o.receiveShadow = true;
    if (o instanceof THREE.Mesh && o.material === limeMat && !o.geometry.attributes.color) {
      const n = o.geometry.attributes.position.count;
      o.geometry.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    }
  });
  if (MOCHI_BUILD.bakeAO) {
    bakeOcclusion(bodyGeo, [capGroup, leftArmGroup, rightArmHoldGroup], root);
    // the free arm and paw darken where they press on the body; the brim and crown where they meet each other and the head
    bakePartOcclusion(arm, [bodyMesh], root, 0.92, 0.3);
    bakePartOcclusion(paw, [bodyMesh, cupGroup], root, 0.35, 0.05); // the paw sits in the cup wall, so keep this light or it saturates
    const crown = capGroup.getObjectByName("capCrown") as THREE.Mesh;
    const brimM = capGroup.getObjectByName("capBrim") as THREE.Mesh;
    bakePartOcclusion(brimM, [crown, bodyMesh], root, 0.5);
    bakePartOcclusion(crown, [brimM, bodyMesh], root, 0.4);
  }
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
  const mouth = bodyPointAt(p, p.facePhi + p.puckerDx - 0.005, p.faceEl + p.mouthDy - 0.09, p.sipReach).pos;
  // while sipping the straw is pushed down into the cup, so the cup rides high by the face
  const strawDrop = 0.0; // full straw shows between lid and lips, as on the sheet
  const strawObj = cupGroup.userData.straw as THREE.Object3D;
  // the straw also leans in the cup toward the lips, pivoting where it leaves the lid, so the cup stays upright-ish
  const strawPivot = cupGroup.userData.strawBase as THREE.Vector3;
  const leanQ = (k: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -p.strawLean * k);
  const leanAbout = (v: THREE.Vector3, k: number) => v.clone().sub(strawPivot).applyQuaternion(leanQ(k)).add(strawPivot);
  const liftAlong = (k: number) => new THREE.Vector3(0, p.strawLift * k, 0).applyQuaternion(leanQ(k));
  const tipLocal = leanAbout(cupGroup.userData.strawTip as THREE.Vector3, 1).add(liftAlong(1)).add(new THREE.Vector3(0, -strawDrop, 0));
  const sipPos = mouth.sub(tipLocal.clone().multiplyScalar(p.sipScale).applyEuler(sipRot));
  // listening: cup lifted beside the face, straw tip resting near the cheek (the sheet's second pose)
  const nearRot = new THREE.Euler(cupRest.rot.x + p.nearRx, cupRest.rot.y + p.nearRy, cupRest.rot.z + p.nearRz);
  const nearPos = cupRest.pos.clone().add(new THREE.Vector3(p.nearDx, p.nearDy, p.nearDz)); // straw tip up by the face window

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
    rightArmHoldGroup.scale.setScalar(THREE.MathUtils.lerp(THREE.MathUtils.lerp(1, p.nearScale, near), p.sipScale, sip));
    strawObj.quaternion.copy(leanQ(sip));
    strawObj.position.copy(strawPivot).sub(strawPivot.clone().applyQuaternion(strawObj.quaternion));
    strawObj.position.add(liftAlong(sip));
    strawObj.position.y -= strawDrop * sip;
    // the hand stays on the cup's outer side while the cup turns toward the face
    paw.position.copy(pawRest).applyAxisAngle(new THREE.Vector3(0, 1, 0), -p.sipRy * sip);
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
    // the sheet's purple reads warmer (dusty mauve) under this light than the raw preset colour;
    // the stronger shift is sampled from the sheet (piping 127,106,121) so it only applies to the sheet's own matcha trim
    const sheetTrim = custom.trimColor.toLowerCase() === "#877295";
    purpleTrimMat.color.set(custom.trimColor).offsetHSL(sheetTrim ? 0.16 : 0.07, sheetTrim ? -0.16 : -0.06, sheetTrim ? 0.06 : 0.04);
    plumFeatureMat.color.set(custom.trimColor).offsetHSL(sheetTrim ? 0.14 : 0.07, sheetTrim ? -0.14 : -0.1, -0.03);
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
  exposure: 0.866,
  env: 0.28,
  hemi: 0.7,
  hemiSky: 0xfff9ec,
  hemiGround: 0xc9b4ec,
  key: 1.654,
  keyColor: 0xffe6c1, // warm key: the sheet's lit clay is a saturated yellow-green, not chalky (sampled per region)
  keyX: -2.5,
  keyY: 4.0,
  keyZ: 3.0,
  fill: 0.049,
  rim: 0,
  bounce: 1.06, // lavender floor bounce lighting the underside, as on the sheet
};

/** Soft, low-contrast studio light like the reference: big key from upper left, lavender bounce. */
export function setupMochiLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  RoomEnvironmentClass: new () => THREE.Scene
) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // honours shadow.radius: soft clay shadows like the sheet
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
  key.shadow.normalBias = 0.03; // no acne stripes on the small curved parts
  key.shadow.radius = 10;
  key.shadow.blurSamples = 16;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xf0e6ff);
  fill.position.set(3.5, 1.2, 3.0);
  scene.add(fill);
  const rimLight = new THREE.DirectionalLight(0xe4d0ff);
  rimLight.position.set(0.5, 3.0, -3.8);
  scene.add(rimLight);
  const bounce = new THREE.DirectionalLight(0xdcc8f8);
  bounce.position.set(-0.5, -3.0, 2.0);
  scene.add(bounce);
  const apply = () => {
    const L = MOCHI_LIGHT;
    renderer.toneMappingExposure = L.exposure;
    scene.environmentIntensity = L.env;
    hemi.color.set(L.hemiSky);
    hemi.groundColor.set(L.hemiGround);
    hemi.intensity = L.hemi;
    key.intensity = L.key;
    key.color.set(L.keyColor);
    key.position.set(L.keyX, L.keyY, L.keyZ);
    fill.intensity = L.fill;
    rimLight.intensity = L.rim;
    bounce.intensity = L.bounce;
  };
  apply();
  scene.userData.applyMochiLight = apply;
  return { pmremGenerator, envTarget, rimLight };
}
