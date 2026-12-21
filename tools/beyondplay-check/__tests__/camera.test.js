// The camera presets (template/src/beyondplay-camera.ts): every framing keeps the hero and what lies ahead inside the
// screen's safe box (clear of the HUD's rows) on a 390 x 844 phone, a 9:16 phone, a tablet and a desktop, at any
// heading and place; the follow is smooth and tight where it should be; a change of framing eases; overrides work.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CAMERAS, CAMERA_PRESETS, createCamera, fitDistance, framingOf, framingPoints } from '../../../template/src/beyondplay-camera.ts';

const SCREENS = [['a 390 x 844 phone', 390, 844], ['a 9:16 phone', 360, 640], ['a 3:4 tablet', 768, 1024], ['a 4:3 tablet', 1024, 768], ['a 16:9 desktop', 1280, 720], ['a 21:9 desktop', 2520, 1080]];

/** Where a world point lands on the screen: x and y as shares of the width and height from the top left. */
function onScreen(camera, p) {
  camera.updateMatrixWorld(true);
  const view = new THREE.Vector3(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse);
  const ndc = new THREE.Vector3(p.x, p.y, p.z).project(camera);
  return { x: (ndc.x + 1) / 2, y: (1 - ndc.y) / 2, inFront: view.z < 0 };
}

/** A framing's points in the world, for a hero at `at` facing `heading`. */
function worldPoints(framing, at, heading) {
  const fwd = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
  return framingPoints(framing).map((q) => new THREE.Vector3(at.x, at.y, at.z).addScaledVector(right, -q.x).addScaledVector(fwd, q.z).add(new THREE.Vector3(0, q.y, 0)));
}

function placed(preset, w, h, { at = { x: 0, y: 0, z: 0 }, heading = 0, ...more } = {}) {
  const target = new THREE.Vector3(at.x, at.y, at.z);
  const rig = createCamera(preset, { target, heading, ...more });
  rig.resize(w, h);
  rig.snap();
  rig.update(1 / 60);
  return { rig, target };
}

describe('the camera presets', () => {
  it('has the four named framings', () => {
    expect(CAMERA_PRESETS).toEqual(['followBehind', 'side', 'top', 'wide']);
    for (const p of CAMERA_PRESETS) expect(CAMERAS[p].fov.tall).toBeGreaterThan(CAMERAS[p].fov.wide);
  });

  for (const preset of ['followBehind', 'side', 'top', 'wide']) {
    for (const [name, w, h] of SCREENS) {
      it(`${preset} keeps the hero and what lies ahead inside the safe box on ${name}`, () => {
        const at = { x: 12, y: 0.5, z: -30 };
        const heading = 0.9;
        const { rig } = placed(preset, w, h, { at, heading });
        const f = rig.framing;
        for (const p of worldPoints(f, at, heading)) {
          const s = onScreen(rig.camera, p);
          expect(s.inFront).toBe(true);
          expect(s.x).toBeGreaterThanOrEqual(f.safe.side - 1e-3);
          expect(s.x).toBeLessThanOrEqual(1 - f.safe.side + 1e-3);
          expect(s.y).toBeGreaterThanOrEqual(f.safe.top - 1e-3);
          expect(s.y).toBeLessThanOrEqual(1 - f.safe.bottom + 1e-3);
        }
      });
    }
  }

  it('followBehind puts the hero low in the middle with the road ahead above it, big enough to read on a phone', () => {
    for (const [, w, h] of SCREENS) {
      const { rig } = placed('followBehind', w, h);
      const feet = onScreen(rig.camera, { x: 0, y: 0, z: 0 });
      const head = onScreen(rig.camera, { x: 0, y: 1.9, z: 0 });
      const ahead = onScreen(rig.camera, { x: 0, y: 0, z: 30 });
      expect(Math.abs(feet.x - 0.5)).toBeLessThan(0.01);
      expect(feet.y).toBeGreaterThan(0.6);       // the lower part of the screen
      expect(ahead.y).toBeLessThan(head.y);      // the way ahead shows above the hero
      expect(ahead.y).toBeGreaterThan(0.2);      // and below the HUD's top row
      expect(feet.y - head.y).toBeGreaterThan(0.13); // at least 13% of the screen's height
    }
  });

  it('side shows the heading to the right of the screen, and more ahead than behind', () => {
    const { rig } = placed('side', 390, 844);
    const hero = onScreen(rig.camera, { x: 0, y: 0, z: 0 });
    const ahead = onScreen(rig.camera, { x: 0, y: 0, z: 4 });
    expect(ahead.x).toBeGreaterThan(hero.x);
    expect(hero.x).toBeLessThan(0.5);
    const left = placed('side', 390, 844, { around: -90 }).rig;
    expect(onScreen(left.camera, { x: 0, y: 0, z: 4 }).x).toBeLessThan(onScreen(left.camera, { x: 0, y: 0, z: 0 }).x);
  });

  it('a narrower phone stands further back, so the room either side still fits', () => {
    const f = framingOf('followBehind');
    expect(fitDistance(f, 390 / 844).distance).toBeGreaterThan(fitDistance(f, 9 / 16).distance);
    expect(fitDistance(f, 9 / 16).fov).toBe(f.fov.tall);
    expect(fitDistance(f, 16 / 9).fov).toBe(f.fov.wide);
  });

  it('zoom, see and room change the distance; near and far bound it', () => {
    const base = fitDistance(framingOf('followBehind'), 9 / 16).distance;
    expect(fitDistance(framingOf('followBehind', { zoom: 1.3 }), 9 / 16).distance).toBeCloseTo(base * 1.3, 5);
    expect(fitDistance(framingOf('followBehind', { room: 4 }), 9 / 16).distance).toBeGreaterThan(base);
    expect(fitDistance(framingOf('followBehind', { far: 5 }), 9 / 16).distance).toBe(5);
    expect(fitDistance(framingOf('wide', { near: 200, far: 300 }), 1).distance).toBe(200);
  });

  it('follows tight along the heading and smoothly across it, and settles where a snap would put it', () => {
    const { rig, target } = placed('followBehind', 390, 844);
    const start = rig.camera.position.clone();
    target.x -= 2; // a lane change to the hero's right
    rig.update(1 / 60);
    const moved = rig.camera.position.distanceTo(start);
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(1); // not the whole two metres in one frame
    for (let i = 0; i < 180; i++) rig.update(1 / 60);
    const settled = rig.camera.position.clone();
    rig.snap();
    expect(settled.distanceTo(rig.camera.position)).toBeLessThan(0.01);
    // Along the heading it keeps up with a runner at 14 m/s: well under half a metre behind.
    const run = placed('followBehind', 390, 844).rig;
    const t = new THREE.Vector3();
    run.set({ target: t });
    run.snap();
    for (let i = 0; i < 120; i++) { t.z += 14 / 60; run.update(1 / 60); }
    const lag = run.camera.position.clone();
    run.snap();
    expect(lag.distanceTo(run.camera.position)).toBeLessThan(0.5);
  });

  it('with rise 0 a jump leaves the camera where it was; the default rises with part of it', () => {
    const still = placed('followBehind', 390, 844, { rise: 0 });
    const y0 = still.rig.camera.position.y;
    still.target.y = 1.2;
    for (let i = 0; i < 60; i++) still.rig.update(1 / 60);
    expect(still.rig.camera.position.y).toBeCloseTo(y0, 6);
    const half = placed('followBehind', 390, 844);
    const h0 = half.rig.camera.position.y;
    half.target.y = 1.2;
    for (let i = 0; i < 240; i++) half.rig.update(1 / 60);
    expect(half.rig.camera.position.y - h0).toBeCloseTo(1.2 * CAMERAS.followBehind.rise, 2);
  });

  it('turns with the heading, and reads a function, an object or a point as the target', () => {
    let heading = 0;
    const hero = new THREE.Object3D();
    hero.position.set(3, 0, 3);
    const rig = createCamera('followBehind', { target: hero, heading: () => heading });
    rig.resize(390, 844);
    rig.snap();
    expect(rig.camera.position.z).toBeLessThan(3); // behind a hero facing +Z
    heading = Math.PI / 2; // now facing +X
    for (let i = 0; i < 300; i++) rig.update(1 / 60);
    expect(rig.camera.position.x).toBeLessThan(3);
    expect(Math.abs(rig.camera.position.z - 3)).toBeLessThan(0.05);
    const fn = createCamera('top', { target: () => ({ x: 5, y: 0, z: 5 }) });
    fn.resize(390, 844);
    fn.update(1 / 60); // the first update snaps
    expect(onScreen(fn.camera, { x: 5, y: 0, z: 5 }).inFront).toBe(true);
  });

  it('a change of framing eases there, and lands where a snap to it would', () => {
    const { rig } = placed('followBehind', 390, 844);
    const from = rig.camera.position.clone();
    rig.use('side');
    rig.update(0.2);
    const mid = rig.camera.position.clone();
    for (let i = 0; i < 60; i++) rig.update(1 / 60);
    const end = rig.camera.position.clone();
    rig.snap();
    expect(end.distanceTo(rig.camera.position)).toBeLessThan(0.01);
    expect(mid.distanceTo(from)).toBeGreaterThan(0.01);
    expect(mid.distanceTo(end)).toBeGreaterThan(0.01);
    expect(rig.preset).toBe('side');
    expect(rig.camera.fov).toBeCloseTo(CAMERAS.side.fov.tall, 3);
  });

  it('shakes for a moment and comes back to rest; drives a camera it is given', () => {
    const camera = new THREE.PerspectiveCamera();
    const { rig } = placed('followBehind', 390, 844, { camera });
    expect(rig.camera).toBe(camera);
    const rest = camera.position.clone();
    rig.shake(0.4);
    rig.update(0.05);
    expect(camera.position.distanceTo(rest)).toBeGreaterThan(0);
    for (let i = 0; i < 40; i++) rig.update(1 / 60);
    expect(camera.position.distanceTo(rest)).toBeLessThan(1e-6);
  });
});
