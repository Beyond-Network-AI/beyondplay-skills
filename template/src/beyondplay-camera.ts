// BeyondPlay camera presets: four named framings for a three.js game, each fitted to the screen's shape so the hero
// and what lies ahead stay in view on a 9:16 phone, a narrower phone and a desktop, with a smooth follow.
//
//   import { createCamera } from './beyondplay-camera';
//
//   const rig = createCamera('followBehind', { target: () => hero.position, heading: () => hero.rotation.y });
//   rig.resize(width, height);   // on every resize: the distance is fitted to the screen's shape here
//   rig.snap();                  // a new run: in place at once, no fly-in
//   rig.update(dt);              // every frame, on the render clock, before rendering
//   renderer.render(scene, rig.camera);
//   rig.use('side');             // another framing; it eases there in half a second
//   rig.set({ zoom: 1.2 });      // a little further out ("too close"), or { see: 20 } to see further ahead
//   rig.shake(0.3);              // a hit
//
// The framings (CAMERAS below, every number overridable in the options or with set()):
//   followBehind  behind and above the hero, looking a little ahead along its heading: runners, racers, flyers,
//                 any game where the player moves away from the screen. The hero sits low in the middle, with room
//                 either side for a lane change and the way ahead open to the horizon.
//   side          from the hero's right, the heading to the screen's right (around: -90 for the left): platformers
//                 and side-scrollers. More room ahead than behind, and the height of a jump.
//   top           from high above and a little behind, up the screen is the heading: top-down arenas, mazes,
//                 twin-stick shooters, tower defence. A ring of ground around the hero is always in view.
//   wide          a high three-quarter view of a big area that drifts after the hero: arenas, boards, a whole level
//                 on one screen. Set `room` to the area's radius.
//
// How it fits: each framing names the points that must stay in view, in the hero's own frame (its feet and the top of
// a jump, `room` metres either side, `see` metres ahead, `back` metres behind), and a safe box on the screen clear of
// the HUD's rows. On every resize the camera stands back as far as it must for all of them to be inside the box at
// that screen shape, and no further. A tall phone needs the room either side; a wide desktop needs the feet and the
// top of the jump: the same framing works on both, and on a 390 x 844 phone narrower than 9:16.
//
// It moves the camera only: the engine never reads it. It reads no clock and no randomness of its own (the shake is a
// fixed wobble), so the same frames draw the same pictures.
//
// PLATFORM-OWNED. Do not edit: the validator compares this file with the template.
import * as THREE from 'three';

/** The four framings. */
export type CameraPreset = 'followBehind' | 'side' | 'top' | 'wide';
export const CAMERA_PRESETS: ReadonlyArray<CameraPreset> = ['followBehind', 'side', 'top', 'wide'];

/** A point: a THREE.Vector3, an object's position, or any { x, y, z }. */
export interface Point3 { x: number; y: number; z: number }

/** One framing. Distances in metres, angles in degrees, rates per second (higher follows tighter; 0 never moves). */
export interface CameraFraming {
  /** Where the camera stands around the hero, from straight behind: 0 behind, 90 its right (it moves to the screen's
   *  right), -90 its left, 180 in front (it faces the camera). */
  around: number;
  /** How steeply the camera looks down: 0 level, 90 straight down. */
  pitch: number;
  /** The point the camera looks at, from the hero's feet: this far ahead along its heading, and this high. */
  ahead: number;
  lift: number;
  /** What must stay in view, in the hero's frame: the hero's height and a jump above it, this much either side,
   *  this far ahead and this far behind. */
  height: number;
  headroom: number;
  room: number;
  see: number;
  back: number;
  /** Vertical field of view: on a 9:16 screen or taller, and on a 16:9 screen or wider (blended between). */
  fov: { tall: number; wide: number };
  /** Catch-up rates: along the heading, across it, up and down, and turning with the heading. */
  follow: { along: number; across: number; up: number; turn: number };
  /** Share of the hero's height the camera follows: 1 all of it, 0 none (a runner's jump leaves the camera still). */
  rise: number;
  /** Further out (above 1) or closer (below 1) than the fitted distance. */
  zoom: number;
  /** Never closer than `near` or further than `far`. */
  near: number;
  far: number;
  /** The safe box, as shares of the screen kept clear: the top (the HUD's top row and the notch), the bottom (the
   *  controls row) and each side. */
  safe: { top: number; bottom: number; side: number };
}

/** The tuned framings. Every number is a default: override any of them in createCamera's options or with set(). */
export const CAMERAS: Readonly<Record<CameraPreset, Readonly<CameraFraming>>> = {
  followBehind: {
    around: 0, pitch: 10, ahead: 6, lift: 1.2, height: 1.9, headroom: 0.4, room: 2.4, see: 16, back: 0,
    fov: { tall: 60, wide: 50 }, follow: { along: 30, across: 7, up: 4, turn: 4 }, rise: 0.5, zoom: 1,
    near: 3, far: 40, safe: { top: 0.16, bottom: 0.12, side: 0.04 },
  },
  side: {
    around: 90, pitch: 8, ahead: 2, lift: 1.4, height: 1.9, headroom: 1.8, room: 0, see: 5.5, back: 2,
    fov: { tall: 52, wide: 44 }, follow: { along: 12, across: 30, up: 4, turn: 3 }, rise: 0.7, zoom: 1,
    near: 4, far: 60, safe: { top: 0.16, bottom: 0.12, side: 0.05 },
  },
  top: {
    around: 0, pitch: 60, ahead: 1, lift: 0, height: 1.9, headroom: 0, room: 3.5, see: 5, back: 2.5,
    fov: { tall: 50, wide: 42 }, follow: { along: 8, across: 8, up: 4, turn: 3 }, rise: 0.3, zoom: 1,
    near: 6, far: 80, safe: { top: 0.16, bottom: 0.14, side: 0.05 },
  },
  wide: {
    around: 0, pitch: 50, ahead: 0, lift: 0, height: 1.9, headroom: 0, room: 7, see: 7, back: 7,
    fov: { tall: 46, wide: 38 }, follow: { along: 2.5, across: 2.5, up: 2, turn: 1.5 }, rise: 0.2, zoom: 1,
    near: 8, far: 120, safe: { top: 0.15, bottom: 0.12, side: 0.03 },
  },
};

/** Any framing field, the nested ones in part. */
export type CameraOverrides = Partial<Omit<CameraFraming, 'fov' | 'follow' | 'safe'>> & {
  fov?: Partial<CameraFraming['fov']>;
  follow?: Partial<CameraFraming['follow']>;
  safe?: Partial<CameraFraming['safe']>;
};

export interface CameraOptions extends CameraOverrides {
  /** What the camera follows: a point read every frame (hero.position), an object, or a function returning one. */
  target: Point3 | THREE.Object3D | (() => Point3);
  /** Which way is ahead, in radians around +Y (0 looks along +Z, the way the kit's characters face): a number or a
   *  function read every frame (() => hero.rotation.y). Default 0. */
  heading?: number | (() => number);
  /** Drive this camera instead of a new one. */
  camera?: THREE.PerspectiveCamera;
}

export interface KitCamera {
  /** The three.js camera to render with. */
  readonly camera: THREE.PerspectiveCamera;
  /** The framing in use. */
  readonly preset: CameraPreset;
  /** Its numbers, with the overrides applied. */
  readonly framing: Readonly<CameraFraming>;
  /** Change to another framing (with overrides); it eases there over `ease` seconds (0: at once). */
  use(preset: CameraPreset, overrides?: CameraOverrides, ease?: number): void;
  /** Change some numbers of the framing in use (zoom, see, room, pitch...). */
  set(overrides: CameraOverrides & { target?: CameraOptions['target']; heading?: CameraOptions['heading'] }): void;
  /** The screen's size in CSS pixels: fits the distance to its shape. Call it on every resize. */
  resize(width: number, height: number): void;
  /** One frame: follow the target, ease, shake. `dt` in seconds, on the render clock. */
  update(dt: number): void;
  /** In place at once: the first frame, a new run, a teleport. */
  snap(): void;
  /** A short wobble (a hit, a landing): its size in metres, fading over a little under half a second. */
  shake(amount?: number): void;
  /** The fitted distance from the camera to the point it looks at, for the screen's shape now (zoom included). */
  distance(): number;
}

const DEG = Math.PI / 180;
const TALL = 9 / 16;
const WIDE = 16 / 9;
const UP = new THREE.Vector3(0, 1, 0);

const smooth = (t: number) => t * t * (3 - 2 * t);
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
/** The share of the way to close in one frame at `rate` per second (exponential, the same at any frame rate). */
const catchUp = (rate: number, dt: number) => (rate <= 0 ? 0 : 1 - Math.exp(-rate * dt));

/** A framing with overrides applied. */
export function framingOf(preset: CameraPreset, overrides: CameraOverrides = {}): CameraFraming {
  const base = CAMERAS[preset] ?? CAMERAS.followBehind;
  return mergeFraming(base, overrides);
}

function mergeFraming(base: Readonly<CameraFraming>, o: CameraOverrides): CameraFraming {
  const pick = <K extends keyof CameraFraming>(k: K): CameraFraming[K] => {
    const v = (o as Record<string, unknown>)[k];
    return (typeof v === 'number' && Number.isFinite(v) ? v : base[k]) as CameraFraming[K];
  };
  const nested = <T extends Record<string, number>>(b: T, v: Partial<T> | undefined): T => {
    const out = { ...b };
    if (v) for (const k of Object.keys(b) as Array<keyof T>) { const n = v[k]; if (typeof n === 'number' && Number.isFinite(n)) out[k] = n as T[keyof T]; }
    return out;
  };
  return {
    around: pick('around'), pitch: pick('pitch'), ahead: pick('ahead'), lift: pick('lift'), height: pick('height'),
    headroom: pick('headroom'), room: pick('room'), see: pick('see'), back: pick('back'), rise: pick('rise'),
    zoom: pick('zoom'), near: pick('near'), far: pick('far'),
    fov: nested(base.fov, o.fov), follow: nested(base.follow, o.follow), safe: nested(base.safe, o.safe),
  };
}

/** The vertical field of view for a screen shape: the tall one at 9:16 and narrower, the wide one at 16:9 and wider. */
export function fovFor(framing: CameraFraming, aspect: number): number {
  const t = smooth(THREE.MathUtils.clamp((aspect - TALL) / (WIDE - TALL), 0, 1));
  return framing.fov.tall + (framing.fov.wide - framing.fov.tall) * t;
}

/** The points a framing keeps in view, in the hero's frame (feet at the origin, heading +Z, its right at -X). */
export function framingPoints(framing: CameraFraming): Point3[] {
  const top = framing.height + framing.headroom;
  const pts: Point3[] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: top, z: 0 }];
  if (framing.room > 0) pts.push({ x: framing.room, y: 0, z: 0 }, { x: -framing.room, y: 0, z: 0 }, { x: framing.room, y: top, z: 0 }, { x: -framing.room, y: top, z: 0 });
  if (framing.see > 0) pts.push({ x: 0, y: 0, z: framing.see }, { x: 0, y: top, z: framing.see });
  if (framing.back > 0) pts.push({ x: 0, y: 0, z: -framing.back }, { x: 0, y: top, z: -framing.back });
  return pts;
}

/** Where the camera stands from the point it looks at, as a unit vector, for a heading (radians). */
function backDir(framing: CameraFraming, heading: number, out: THREE.Vector3): THREE.Vector3 {
  const a = heading + Math.PI + framing.around * DEG;
  const p = framing.pitch * DEG;
  return out.set(Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p));
}

const probe = new THREE.PerspectiveCamera();
const v = new THREE.Vector3();
const look = new THREE.Vector3();
const dir = new THREE.Vector3();

/** Whether every point is inside the safe box, the camera `d` metres back from the point it looks at. */
function fits(framing: CameraFraming, aspect: number, fov: number, d: number, pts: Point3[]): boolean {
  look.set(0, framing.lift, framing.ahead);
  backDir(framing, 0, dir);
  probe.fov = fov;
  probe.aspect = aspect;
  probe.near = 0.05;
  probe.far = d * 4 + 400;
  probe.position.copy(look).addScaledVector(dir, d);
  probe.up.copy(UP);
  probe.lookAt(look);
  probe.updateMatrixWorld(true);
  probe.updateProjectionMatrix();
  const xMax = 1 - 2 * framing.safe.side;
  const yMax = 1 - 2 * framing.safe.top;    // NDC y is up: the top of the box
  const yMin = -1 + 2 * framing.safe.bottom;
  for (const p of pts) {
    v.set(p.x, p.y, p.z).applyMatrix4(probe.matrixWorldInverse);
    if (v.z > -probe.near) return false; // behind the camera
    v.applyMatrix4(probe.projectionMatrix);
    if (Math.abs(v.x) > xMax || v.y > yMax || v.y < yMin) return false;
  }
  return true;
}

/** The distance a framing needs on a screen shape: the nearest at which everything it keeps is inside the safe box
 *  (then zoomed, and kept between near and far), and the field of view it uses there. */
export function fitDistance(framing: CameraFraming, aspect: number): { distance: number; fov: number } {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : TALL;
  const fov = fovFor(framing, a);
  const pts = framingPoints(framing);
  // The nearest distance that fits, by halving: further back only ever brings the points closer to the middle.
  let lo = 0.5, hi = Math.max(framing.far, framing.near) * 4;
  if (fits(framing, a, fov, hi, pts)) {
    for (let i = 0; i < 32; i++) { const mid = (lo + hi) / 2; if (fits(framing, a, fov, mid, pts)) hi = mid; else lo = mid; }
  } // else nothing fits even far out: as far as allowed
  return { distance: THREE.MathUtils.clamp(hi * framing.zoom, framing.near, framing.far), fov };
}

/** A camera rig on one of the framings. */
export function createCamera(preset: CameraPreset, options: CameraOptions): KitCamera {
  const camera = options.camera ?? new THREE.PerspectiveCamera(60, TALL, 0.1, 400);
  let name: CameraPreset = CAMERAS[preset] ? preset : 'followBehind';
  let overrides: CameraOverrides = { ...options, fov: { ...options.fov }, follow: { ...options.follow }, safe: { ...options.safe } };
  let framing = framingOf(name, overrides);
  let target = options.target;
  let heading = options.heading ?? 0;
  let aspect = camera.aspect > 0 ? camera.aspect : TALL;
  let fitted = fitDistance(framing, aspect);

  const anchor = new THREE.Vector3();  // the followed point, eased
  const want = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const back = new THREE.Vector3();
  const fromPos = new THREE.Vector3();
  const fromLook = new THREE.Vector3();
  const wp = new THREE.Vector3();
  let baseY = 0;      // the height the camera began at, for `rise`
  let yaw = 0;        // the heading, eased
  let placed = false; // snapped at least once
  let blend = 1;      // a change of framing: 0 just changed, 1 arrived
  let blendFor = 0;
  let fromFov = 60;
  let shakeLeft = 0;
  let shakeSize = 0;
  let clock = 0;

  const read = (): Point3 => {
    const t = typeof target === 'function' ? target() : target;
    if (t instanceof THREE.Object3D) return t.getWorldPosition(wp);
    return t && Number.isFinite(t.x) && Number.isFinite(t.y) && Number.isFinite(t.z) ? t : wp.set(0, 0, 0);
  };
  const readHeading = (): number => {
    const h = typeof heading === 'function' ? heading() : heading;
    return Number.isFinite(h) ? h : 0;
  };
  const refit = () => { fitted = fitDistance(framing, aspect); };

  const place = () => {
    fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    right.crossVectors(fwd, UP); // the hero's right: -X when it faces +Z
    lookAt.copy(anchor).addScaledVector(fwd, framing.ahead).addScaledVector(UP, framing.lift);
    backDir(framing, yaw, back);
    pos.copy(lookAt).addScaledVector(back, fitted.distance);
  };

  const rig: KitCamera = {
    camera,
    get preset() { return name; },
    get framing() { return framing; },

    use(next, more = {}, ease = 0.5) {
      fromPos.copy(camera.position);
      fromLook.copy(lookAt);
      fromFov = camera.fov;
      name = CAMERAS[next] ? next : name;
      overrides = more;
      framing = framingOf(name, overrides);
      refit();
      blendFor = Math.max(0, ease);
      blend = placed && blendFor > 0 ? 0 : 1;
    },

    set(more) {
      if (more.target !== undefined) target = more.target;
      if (more.heading !== undefined) heading = more.heading;
      overrides = {
        ...overrides, ...more,
        fov: { ...overrides.fov, ...more.fov }, follow: { ...overrides.follow, ...more.follow }, safe: { ...overrides.safe, ...more.safe },
      };
      framing = framingOf(name, overrides);
      refit();
    },

    resize(width, height) {
      aspect = width > 0 && height > 0 ? width / height : TALL;
      camera.aspect = aspect;
      refit();
      camera.fov = fitted.fov;
      camera.far = Math.max(camera.far, fitted.distance * 4);
      camera.updateProjectionMatrix();
    },

    snap() {
      const t = read();
      anchor.set(t.x, t.y, t.z);
      baseY = t.y;
      yaw = readHeading();
      placed = true;
      blend = 1;
      place();
      camera.position.copy(pos);
      camera.fov = fitted.fov;
      camera.updateProjectionMatrix();
      camera.lookAt(lookAt);
    },

    update(dt) {
      const step = Math.min(0.1, Math.max(0, Number.isFinite(dt) ? dt : 0));
      if (!placed) { rig.snap(); return; }
      clock += step;
      const t = read();
      yaw += wrap(readHeading() - yaw) * catchUp(framing.follow.turn, step);
      fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
      right.crossVectors(fwd, UP);
      // Follow in the hero's own frame: tight along the way it goes, softer across it and up and down.
      want.set(t.x, baseY + (t.y - baseY) * framing.rise, t.z);
      delta.subVectors(want, anchor);
      const along = delta.dot(fwd), across = delta.dot(right);
      anchor.addScaledVector(fwd, along * catchUp(framing.follow.along, step));
      anchor.addScaledVector(right, across * catchUp(framing.follow.across, step));
      anchor.y += delta.y * catchUp(framing.follow.up, step);
      place();
      let fov = fitted.fov;
      if (blend < 1) {
        blend = Math.min(1, blend + step / Math.max(1e-3, blendFor));
        const k = smooth(blend);
        pos.lerpVectors(fromPos, pos, k);
        lookAt.lerpVectors(fromLook, lookAt, k);
        fov = fromFov + (fitted.fov - fromFov) * k;
      }
      if (shakeLeft > 0) {
        shakeLeft = Math.max(0, shakeLeft - step);
        const s = shakeSize * (shakeLeft / 0.45);
        pos.x += Math.sin(clock * 61) * s; pos.y += Math.sin(clock * 47) * s; pos.z += Math.sin(clock * 53) * s;
      }
      camera.position.copy(pos);
      if (Math.abs(camera.fov - fov) > 1e-4) { camera.fov = fov; camera.updateProjectionMatrix(); }
      camera.lookAt(lookAt);
    },

    shake(amount = 0.25) {
      shakeSize = Math.max(shakeLeft > 0 ? shakeSize * (shakeLeft / 0.45) : 0, Math.max(0, amount));
      shakeLeft = 0.45;
    },

    distance: () => fitted.distance,
  };
  return rig;
}
