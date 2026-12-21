// Arena starter scene: what the player sees. It reads the engine's state and
// draws it; it never decides gameplay. The hero is the player, as their own
// avatar (src/beyondplay-avatar.ts: the look they chose in the app, a Beyonder,
// an ape, a bull, a bear or their own COBI bull), loaded from the platform's
// asset host after the first frame (a stand-in runs until it arrives) and
// animated through the platform Animator with the moves every avatar shares:
// idle, run, jump (the dash hop), fall (a hit) and victory or cheer at the end.
// The look never changes the run: the engine's body is the same for every avatar.
//
// Plain three.js, everything that repeats drawn instanced: the whole floor is
// one mesh (each tile's slice of it is moved and tinted per frame), and the
// lasers, drones, gems, glows and sparks are one instanced mesh each. A frame
// is about twenty draw calls with a Beyonder, about thirty with the heaviest
// looks (a live bull), and under 50,000 triangles: the budget is 60 and 300,000.
import * as THREE from 'three';
import { Animator } from './beyondplay-anim';
import { DEFAULT_AVATAR, fallbackAvatar, loadAvatar, loadPlayerAvatar, type LoadedAvatar } from './beyondplay-avatar';
import { onAvatarChange, type PlayerAvatar } from './beyondplay-platform';
import { ARENA_R, DASH_STEPS, DT, TILES, tileAt, type ArenaGame } from './game';

// Where no host answers (a local run, the creator's preview), the pink Beyonder,
// built by the avatar kit like every player's look. Published, the platform
// answers player.avatar with the player's own (src/beyondplay.config.ts declares
// every avatar kit).
const LOCAL: PlayerAvatar = { ...DEFAULT_AVATAR, avatarKit: { body: 'beyonder-f', look: 'pink' } };
const HOP = DASH_STEPS * DT; // the engine's hop, so the jump clip lands with the player
const HERO = 1.2;            // the hero is drawn a little larger than life so they read on a phone (look only)

// The look: a deep dark base, one cold neon (the floor) and hot accents for what hurts.
const COLORS = {
  void: '#07041a',
  fog: 0x120a30,
  floor: [0x2ee6ff, 0x5aa8ff, 0x8c7bff, 0xc46bff, 0xff5ad2, 0xff4f7b], // the floor's tint, wave by wave: it heats up
  hub: 0xb48cff,          // the centre tile, which never drops
  warn: 0xff7a1a,         // anything about to hurt
  laser: 0xff2d6f,
  drone: 0xff3df0,
  gem: 0xffc93d,
  player: 0x35e0c8,
  hit: 0xff3b5c,
};

const TEX = {
  /** A tile: a dark plate with a lit edge on every side. */
  tile(): THREE.CanvasTexture {
    return canvasTexture(128, 128, (g) => {
      g.fillStyle = '#20264f'; g.fillRect(0, 0, 128, 128);
      const glow = g.createRadialGradient(64, 64, 10, 64, 64, 92);
      glow.addColorStop(0, 'rgba(10, 12, 40, 0.9)'); glow.addColorStop(1, 'rgba(70, 80, 150, 0.35)');
      g.fillStyle = glow; g.fillRect(0, 0, 128, 128);
      for (let k = 12; k >= 0; k--) {
        g.strokeStyle = `rgba(255, 255, 255, ${0.5 * (1 - k / 12) ** 2})`;
        g.lineWidth = 2; g.strokeRect(k + 1, k + 1, 126 - 2 * k, 126 - 2 * k);
      }
      g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.strokeRect(2.5, 2.5, 123, 123);
    });
  },
  /** A soft round glow, white in the middle. */
  glow(): THREE.CanvasTexture {
    return canvasTexture(64, 64, (g) => {
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    });
  },
  /** A thin bright ring with a soft edge. */
  ring(): THREE.CanvasTexture {
    return canvasTexture(128, 128, (g) => {
      for (let k = 0; k < 14; k++) {
        g.strokeStyle = `rgba(255,255,255,${(1 - k / 14) ** 2 * (k === 0 ? 1 : 0.35)})`;
        g.lineWidth = 3;
        g.beginPath(); g.arc(64, 64, 54 - k * 1.6, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.arc(64, 64, Math.min(62, 54 + k * 0.8), 0, Math.PI * 2); g.stroke();
      }
    });
  },
  /** A line seen from above: bright down the middle, fading to the sides (v across the line). */
  beam(): THREE.CanvasTexture {
    return canvasTexture(4, 64, (g) => {
      const r = g.createLinearGradient(0, 0, 0, 64);
      r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.38, 'rgba(255,255,255,0.35)'); r.addColorStop(0.5, 'rgba(255,255,255,1)');
      r.addColorStop(0.62, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0, 0, 4, 64);
    });
  },
  /** The void under the arena: a far grid. */
  grid(): THREE.CanvasTexture {
    const t = canvasTexture(128, 128, (g) => {
      g.fillStyle = '#0a0624'; g.fillRect(0, 0, 128, 128);
      g.strokeStyle = 'rgba(120, 90, 255, 0.55)'; g.lineWidth = 2; g.strokeRect(0, 0, 128, 128);
      g.fillStyle = 'rgba(46, 230, 255, 0.8)'; g.fillRect(0, 0, 4, 4);
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(36, 36);
    t.anisotropy = 4;
    return t;
  },
  /** The arena's outer skirt: lit at the top, gone below. `up` turns it over: lit at the bottom (a column of light). */
  skirt(up = false): THREE.CanvasTexture {
    const t = canvasTexture(4, 128, (g) => {
      const r = g.createLinearGradient(0, 0, 0, 128);
      r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.06, 'rgba(255,255,255,0.9)'); r.addColorStop(0.14, 'rgba(255,255,255,0.3)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0, 0, 4, 128);
    });
    t.flipY = !up;
    return t;
  },
  /** The sky behind the far rim: night at the top, a violet haze low down. */
  sky(): THREE.CanvasTexture {
    return canvasTexture(4, 256, (g) => {
      const r = g.createLinearGradient(0, 0, 0, 256);
      r.addColorStop(0, '#05031a'); r.addColorStop(0.55, '#130a3a'); r.addColorStop(1, '#2a0f4a');
      g.fillStyle = r; g.fillRect(0, 0, 4, 256);
    });
  },
};

function canvasTexture(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** An instanced mesh drawn by hand every frame: count set per frame, never culled. */
function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geometry, material, count);
  m.count = 0;
  m.frustumCulled = false;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.setColorAt(0, new THREE.Color(1, 1, 1)); // makes the colour buffer, filled per frame
  return m;
}
const additive = (map: THREE.Texture, extra: THREE.MeshBasicMaterialParameters = {}) =>
  new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, ...extra });

/**
 * The floor: every tile in one mesh. Each tile is a slab (its top and its walls), and the frame moves its slice of
 * the vertices down when it drops and tints them when it glows. `shade` darkens the walls.
 */
function buildFloor(): { geometry: THREE.BufferGeometry; ranges: Array<[number, number]>; base: Float32Array; shade: Float32Array } {
  const pos: number[] = [], uv: number[] = [], shade: number[] = [], index: number[] = [];
  const ranges: Array<[number, number]> = [];
  const GAP = 0.06, DEPTH = 0.7;
  const v = (x: number, y: number, z: number, u: number, w: number, s: number) => { pos.push(x, y, z); uv.push(u, w); shade.push(s); return pos.length / 3 - 1; };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  /** Two triangles over four vertices, wound to face `out`. */
  const quad = (i0: number, i1: number, i2: number, i3: number, ox: number, oy: number, oz: number) => {
    a.fromArray(pos, i0 * 3); b.fromArray(pos, i1 * 3); c.fromArray(pos, i2 * 3);
    n.subVectors(b, a).cross(c.sub(a));
    if (n.x * ox + n.y * oy + n.z * oz >= 0) index.push(i0, i1, i2, i0, i2, i3);
    else index.push(i0, i2, i1, i0, i3, i2);
  };
  for (const t of TILES) {
    const start = pos.length / 3;
    if (t.ring === 0) {
      // The centre: a disc.
      const segs = 32, r = t.r1 - GAP;
      const mid = v(0, 0, 0, 0.5, 0.86, 1); // its middle samples the plate's lit edge: a pad, not a pit
      const rim: number[] = [], low: number[] = [];
      for (let j = 0; j <= segs; j++) {
        const ang = (j / segs) * Math.PI * 2, x = r * Math.cos(ang), z = r * Math.sin(ang);
        rim.push(v(x, 0, z, 0.5, 1, 1));
      }
      for (let j = 0; j < segs; j++) quad(mid, rim[j], rim[j + 1], rim[j + 1], 0, 1, 0);
      for (let j = 0; j <= segs; j++) { const p = rim[j] * 3; rim[j] = v(pos[p], 0, pos[p + 2], 0.5, 1, 0.45); low.push(v(pos[p], -DEPTH, pos[p + 2], 0.5, 0.5, 0.45)); }
      for (let j = 0; j < segs; j++) { const ang = ((j + 0.5) / segs) * Math.PI * 2; quad(rim[j], rim[j + 1], low[j + 1], low[j], Math.cos(ang), 0, Math.sin(ang)); }
    } else {
      const r0 = t.r0 + GAP, r1 = t.r1 - GAP;
      const segs = Math.max(2, Math.ceil(((t.a1 - t.a0) * r1) / 0.45));
      const at = (r: number, j: number) => { const ang = t.a0 + GAP / r + ((t.a1 - t.a0 - (2 * GAP) / r) * j) / segs; return [r * Math.cos(ang), r * Math.sin(ang)] as const; };
      const inner: number[] = [], outer: number[] = [];
      for (let j = 0; j <= segs; j++) {
        const [xi, zi] = at(r0, j), [xo, zo] = at(r1, j);
        inner.push(v(xi, 0, zi, j / segs, 0, 1));
        outer.push(v(xo, 0, zo, j / segs, 1, 1));
      }
      for (let j = 0; j < segs; j++) quad(inner[j], outer[j], outer[j + 1], inner[j + 1], 0, 1, 0);
      // Walls: outer, inner, and the two ends; lit along their top edge.
      for (const [r, sign] of [[r1, 1], [r0, -1]] as const) {
        const top: number[] = [], low: number[] = [];
        for (let j = 0; j <= segs; j++) { const [x, z] = at(r, j); top.push(v(x, 0, z, j / segs, 1, 0.5)); low.push(v(x, -DEPTH, z, j / segs, 0.55, 0.5)); }
        for (let j = 0; j < segs; j++) { const [x, z] = at(r, j + 0.5); quad(top[j], top[j + 1], low[j + 1], low[j], (x / r) * sign, 0, (z / r) * sign); }
      }
      for (const [j, sign] of [[0, -1], [segs, 1]] as const) {
        const [xi, zi] = at(r0, j), [xo, zo] = at(r1, j);
        const ti = v(xi, 0, zi, 0, 1, 0.5), to = v(xo, 0, zo, 1, 1, 0.5), li = v(xi, -DEPTH, zi, 0, 0.55, 0.5), lo = v(xo, -DEPTH, zo, 1, 0.55, 0.5);
        const ang = j === 0 ? t.a0 : t.a1;
        quad(ti, to, lo, li, -Math.sin(ang) * sign, 0, Math.cos(ang) * sign);
      }
    }
    ranges.push([start, pos.length / 3 - start]);
  }
  const geometry = new THREE.BufferGeometry();
  const base = new Float32Array(pos);
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.length), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return { geometry, ranges, base, shade: new Float32Array(shade) };
}

/** A flat annulus on the floor with v running across it (0 inside, 1 outside). */
function annulus(r0: number, r1: number, segs: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= segs; j++) {
    const ang = (j / segs) * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
    pos.push(r0 * c, 0, r0 * s, r1 * c, 0, r1 * s);
    uv.push(j / segs, 0, j / segs, 1);
  }
  for (let j = 0; j < segs; j++) { const i = j * 2; index.push(i, i + 3, i + 1, i, i + 2, i + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; r: number; g: number; b: number; fall: number }
interface Pulse { x: number; z: number; life: number; max: number; from: number; to: number; r: number; g: number; b: number }

// Sparks, shake and pulses are look only: Math.random is fine here, never in src/game.ts.
const rnd = Math.random;
const SPARKS = 260;
const PULSES = 24;
const GLOWS = 96;
const BEAMS = 24;

export class ArenaScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.5, 160);
  private readonly player = new THREE.Group();
  private readonly standIn: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly floor: THREE.Mesh;
  private readonly floorRanges: Array<[number, number]>;
  private readonly floorBase: Float32Array;
  private readonly floorShade: Float32Array;
  private readonly rim: THREE.Mesh;
  private readonly rimGlow: THREE.Mesh;
  private readonly skirt: THREE.Mesh;
  private readonly beamCores: THREE.InstancedMesh;
  private readonly beamGlows: THREE.InstancedMesh;
  private readonly posts: THREE.InstancedMesh;
  private readonly droneBodies: THREE.InstancedMesh;
  private readonly droneRings: THREE.InstancedMesh;
  private readonly columns: THREE.InstancedMesh;
  private readonly gemMeshes: THREE.InstancedMesh;
  private readonly glows: THREE.InstancedMesh;
  private readonly rings: THREE.InstancedMesh;
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparks: Spark[] = [];
  private readonly pulses: Pulse[] = [];
  private readonly gemBorn = new Map<number, number>(); // gem id -> scene time it appeared (a pop-in, look only)
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly c2 = new THREE.Color();
  private readonly target = new THREE.Vector3();
  private readonly floorTint = new THREE.Color(COLORS.floor[0]);
  private anim: Animator | null = null;
  private me: LoadedAvatar | null = null;
  private stopChange: (() => void) | null = null;
  private asked = 0;    // tickets, one per look asked for, in the order asked
  private shown = 0;    // the ticket of the look on screen: an older load that finishes later is dropped
  private ended: 'down' | 'win' | null = null; // the run is over: a look that arrives now shows the end pose
  private time = 0;     // render clock, seconds (look only)
  private yaw = Math.PI;
  private shake = 0;
  private kick = 0;     // a moment of wider view on a dash
  private sinking = 0;  // the player's fall into the void after the last hit
  private sinkTile = -1;
  private portrait = true;
  private disposed = false;

  /** `test` keeps the drawing readable for the platform's render check (?bp_test=1); leave it off in play. */
  constructor(canvas: HTMLCanvasElement, test = false) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: test });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = TEX.sky();
    this.scene.fog = new THREE.Fog(COLORS.fog, 30, 70);
    this.scene.add(new THREE.HemisphereLight(0xb8c4ff, 0x2a1040, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 10, 8);
    const rimLight = new THREE.DirectionalLight(COLORS.drone, 2.4);
    rimLight.position.set(-3, 5, -9);
    this.scene.add(key, rimLight);

    // The void below: a far grid, and a violet haze right under the arena.
    const grid = new THREE.Mesh(new THREE.PlaneGeometry(220, 220).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: TEX.grid() }));
    grid.position.y = -16;
    const haze = new THREE.Mesh(new THREE.CircleGeometry(ARENA_R * 2.4, 48).rotateX(-Math.PI / 2), additive(TEX.glow(), { color: 0x5a1fa0, opacity: 0.8 }));
    haze.position.y = -3;
    this.scene.add(grid, haze);

    // The floor, the rim that holds the player in, its glow on the floor and the skirt below it.
    const floor = buildFloor();
    this.floorRanges = floor.ranges; this.floorBase = floor.base; this.floorShade = floor.shade;
    this.floor = new THREE.Mesh(floor.geometry, new THREE.MeshBasicMaterial({ map: TEX.tile(), vertexColors: true }));
    this.rim = new THREE.Mesh(new THREE.TorusGeometry(ARENA_R + 0.1, 0.13, 6, 120).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: COLORS.floor[0] }));
    this.rim.position.y = 0.08;
    this.rimGlow = new THREE.Mesh(annulus(ARENA_R - 0.5, ARENA_R + 1.8, 120), additive(TEX.beam(), { color: COLORS.floor[0], opacity: 0.7 }));
    this.rimGlow.position.y = 0.03;
    this.skirt = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_R + 0.12, ARENA_R - 1.2, 3.2, 96, 1, true), additive(TEX.skirt(), { color: COLORS.floor[0], opacity: 0.55, side: THREE.DoubleSide }));
    this.skirt.position.y = -1.6;
    this.scene.add(this.floor, this.rim, this.rimGlow, this.skirt);

    // Lasers: a hot core and a glow on the floor, with an emitter where each end meets the rim.
    this.beamCores = instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), BEAMS);
    this.beamGlows = instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), additive(TEX.beam()), BEAMS);
    this.posts = instanced(new THREE.CylinderGeometry(0.22, 0.3, 1, 8).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), BEAMS * 2);
    this.scene.add(this.beamGlows, this.beamCores, this.posts);

    // Drones: a dark hull lit by the scene, a glowing ring, and a column of light where one is about to land.
    const hull = new THREE.SphereGeometry(0.5, 14, 8).scale(1, 0.55, 1);
    this.droneBodies = instanced(hull, new THREE.MeshStandardMaterial({ color: 0x3a3060, metalness: 0.5, roughness: 0.3, emissive: 0x3a0a4a }), 8);
    this.droneRings = instanced(new THREE.TorusGeometry(0.68, 0.09, 6, 28).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }), 8);
    this.columns = instanced(new THREE.CylinderGeometry(0.5, 0.5, 1, 16, 1, true).translate(0, 0.5, 0), additive(TEX.skirt(true), { side: THREE.DoubleSide }), 8);
    this.scene.add(this.droneBodies, this.droneRings, this.columns);

    // Gems: faceted, lit, spinning.
    this.gemMeshes = instanced(new THREE.OctahedronGeometry(0.4, 0).scale(1, 1.45, 1), new THREE.MeshStandardMaterial({ color: COLORS.gem, emissive: 0xffb020, emissiveIntensity: 0.85, metalness: 0.2, roughness: 0.2, flatShading: true }), 8);
    this.scene.add(this.gemMeshes);

    // Glows and rings on the floor (under gems, drones, the player; spawn marks; shock rings), and sparks.
    this.glows = instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), additive(TEX.glow()), GLOWS);
    this.rings = instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), additive(TEX.ring()), GLOWS);
    this.sparkMesh = instanced(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), SPARKS);
    this.glows.renderOrder = this.rings.renderOrder = 1;
    this.scene.add(this.glows, this.rings, this.sparkMesh);

    // The stand-in runs until the avatar arrives, so the first frame never waits for the network.
    this.standIn = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.9, 6, 12).translate(0, 0.79, 0), new THREE.MeshStandardMaterial({ color: COLORS.player, roughness: 0.4, emissive: 0x0b4a44 }));
    this.player.add(this.standIn);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
    this.shadow.position.y = 0.015;
    this.player.scale.setScalar(HERO);
    this.scene.add(this.player, this.shadow);
  }

  /** Fit the drawing to the viewport; device pixel ratio capped at 2. */
  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.portrait = width < height;
    this.camera.updateProjectionMatrix();
  }

  /** The kit's neutral figure in place of the stand-in, when the player's avatar is late (the lifecycle's loading
   *  timeout) or cannot load. It takes no ticket of its own, so the player's look still replaces it when it arrives. */
  showFallback(): void {
    if (this.me || this.disposed) return;
    void this.show(fallbackAvatar(), 0);
  }

  /** A point of the world on the screen, in CSS pixels, or null behind the camera (the first-play cue points at it). */
  screenOf(x: number, y: number, z: number): { x: number; y: number } | null {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  /** Load the player's avatar and its moves. Safe to fail: the stand-in keeps playing. */
  async loadCharacter(): Promise<void> {
    // They saved another look and came back to the running game: swap it in. A look takes its ticket when it is
    // asked for, so a slow first load that finishes late never replaces a newer look.
    this.stopChange ??= onAvatarChange((avatar) => {
      if (!avatar) return;
      const ticket = ++this.asked;
      void loadAvatar(avatar).then((next) => this.show(next, ticket)).catch(() => {});
    });
    const ticket = ++this.asked;
    try {
      await this.show(await loadPlayerAvatar({ fallback: LOCAL }), ticket);
    } catch {
      this.showFallback(); // offline, or the asset host did not answer
    }
  }

  /** Put an avatar on the player with the moves every avatar shares by name. The dances (victory) are retargeted onto
   *  any body; a body that lacks a move leaves its state out, and the Animator ignores it. */
  private async show(next: LoadedAvatar, ticket: number): Promise<void> {
    const clips = await next.clips(['idle', 'run', 'jump', 'fall', 'cheer', 'victory']).catch(() => ({} as Record<string, THREE.AnimationClip>));
    // Keep what is on screen when this look is gone, older than the one shown, or has nothing to stand in
    // (a newer look still loading replaces it when it arrives).
    if (this.disposed || ticket < this.shown || !clips.idle || !clips.run) { next.kitAvatar?.release(); return; }
    const anim = new Animator(next.character.root, clips, {
      idle: { clip: 'idle' },
      run: { clip: 'run', fade: 0.14 },
      hop: { clip: 'jump', loop: false, fade: 0.06, speed: (clips.jump?.duration ?? HOP) / (HOP + 0.22) },
      hit: { clip: 'fall', fade: 0.08, speed: 1.4 },
      down: { clip: 'fall', fade: 0.12 },
      win: { clip: clips.victory ? 'victory' : 'cheer', fade: 0.25 },
    });
    if (this.ended) { anim.play(this.ended); anim.update(0.4); } // straight to the end pose behind the end card
    else anim.play('idle');
    // Swap in one step: nothing renders between taking the old look off and putting the new one on.
    const old = this.me;
    this.anim?.dispose();
    this.player.remove(this.standIn);
    if (old) this.player.remove(old.character.root);
    next.character.root.traverse((o) => { o.frustumCulled = false; });
    this.player.add(next.character.root);
    this.anim = anim;
    this.me = next;
    this.shown = ticket;
    old?.kitAvatar?.release();
  }

  /** A game event to show. Positions are the engine's metres. */
  event(name: 'dash' | 'land' | 'hit' | 'down' | 'win' | 'reset' | 'gem' | 'gem-lost' | 'drone-pop' | 'drop' | 'fire' | 'wave', x = 0, z = 0): void {
    switch (name) {
      case 'dash':
        this.kick = 1;
        if (this.anim) this.anim.play('hop', { restart: true });
        break;
      case 'land':
        this.pulse(x, z, 0.4, 2.2, 0.35, COLORS.player, 0.7);
        this.burst(x, 0.1, z, 8, COLORS.player, 2.2, 1.2, 0.05);
        break;
      case 'gem':
        this.burst(x, 0.7, z, 18, COLORS.gem, 4.5, 3.5, 0.07);
        this.pulse(x, z, 0.3, 2.4, 0.4, COLORS.gem, 1);
        break;
      case 'gem-lost':
        this.burst(x, 0.5, z, 8, COLORS.gem, 1.8, 0.5, 0.05, -14);
        break;
      case 'drone-pop':
        this.burst(x, 1.0, z, 22, COLORS.drone, 5, 3, 0.07);
        this.pulse(x, z, 0.4, 3, 0.45, COLORS.drone, 1);
        break;
      case 'hit':
        this.shake = 0.55;
        this.burst(x, 0.9, z, 26, COLORS.hit, 6, 4, 0.08);
        this.pulse(x, z, 0.5, 4.5, 0.5, COLORS.hit, 1.2);
        if (this.anim) this.anim.play('hit', { restart: true });
        break;
      case 'drop':
        this.shake = Math.max(this.shake, 0.12);
        break;
      case 'fire':
        this.shake = Math.max(this.shake, 0.08);
        break;
      case 'wave':
        this.pulse(0, 0, 1, ARENA_R * 2.4, 1.1, this.floorTint.getHex(), 0.9);
        break;
      case 'down':
        // The last hit: the player's tile gives way and they fall into the void.
        this.ended = 'down';
        this.sinking = 0.001;
        this.sinkTile = tileAt(x, z);
        this.anim?.play('down');
        break;
      case 'win':
        this.ended = 'win';
        for (const col of [COLORS.gem, COLORS.player, COLORS.drone]) this.burst(x, 1.6, z, 30, col, 6, 7, 0.09);
        this.anim?.play('win');
        break;
      case 'reset':
        this.ended = null;
        this.sinking = 0;
        this.sinkTile = -1;
        this.shake = 0;
        this.sparks.length = 0;
        this.pulses.length = 0;
        this.gemBorn.clear();
        this.anim?.play('idle', { restart: true });
        break;
    }
  }

  /** Sparks: `n` of them from a point, outward and up, a colour, a speed, an upward kick and a size. */
  private burst(x: number, y: number, z: number, n: number, color: number, speed: number, up: number, size: number, fall = -9): void {
    this.c.set(color);
    for (let i = 0; i < n; i++) {
      if (this.sparks.length >= SPARKS) this.sparks.shift();
      const a = rnd() * Math.PI * 2, s = speed * (0.35 + rnd() * 0.65);
      const life = 0.45 + rnd() * 0.45;
      this.sparks.push({ x, y, z, vx: Math.cos(a) * s, vy: up * (0.3 + rnd()), vz: Math.sin(a) * s, life, max: life, size: size * (0.6 + rnd() * 0.8), r: this.c.r, g: this.c.g, b: this.c.b, fall });
    }
  }

  /** A ring on the floor that grows and fades. */
  private pulse(x: number, z: number, from: number, to: number, life: number, color: number, strength: number): void {
    if (this.pulses.length >= PULSES) this.pulses.shift();
    this.c.set(color).multiplyScalar(strength);
    this.pulses.push({ x, z, life, max: life, from, to, r: this.c.r, g: this.c.g, b: this.c.b });
  }

  private place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, turn = 0, sx = 1, sy = 1, sz = 1): void {
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
    this.m.compose(this.v.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    mesh.setMatrixAt(i, this.m);
  }

  /** Draw the engine's state. `dt` is render time in seconds (look only). */
  draw(g: ArenaGame, dt: number): void {
    this.time += dt;
    const t = this.time;
    const wave = Math.min(COLORS.floor.length - 1, g.wave);
    this.floorTint.lerp(this.c2.set(COLORS.floor[wave]), Math.min(1, dt * 1.5));
    (this.rim.material as THREE.MeshBasicMaterial).color.copy(this.floorTint);
    (this.rimGlow.material as THREE.MeshBasicMaterial).color.copy(this.floorTint);
    (this.skirt.material as THREE.MeshBasicMaterial).color.copy(this.floorTint);

    this.drawFloor(g, t);
    this.drawLasers(g, t);
    let glow = 0, ring = 0;

    // A warm glow on every tile about to drop, beating with it: the warning reads even in a glance.
    for (let i = 1; i < g.tiles.length; i++) {
      const tile = g.tiles[i];
      if (tile.state !== 1) continue;
      const p = 1 - tile.t / tile.of;
      this.glowAt(glow++, TILES[i].cx, TILES[i].cz, 2.6, COLORS.warn, 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(t * (9 + 22 * p))));
    }

    // ── Gems ──
    let n = 0;
    for (const gem of g.gemList) {
      if (n >= 8) break;
      let born = this.gemBorn.get(gem.id);
      if (born === undefined) { born = t; this.gemBorn.set(gem.id, t); }
      const pop = Math.min(1, (t - born) * 4);
      const scale = pop < 1 ? pop * (1.3 - 0.3 * pop) : 1;
      const bob = 0.85 + Math.sin(t * 3 + gem.id) * 0.14;
      this.place(this.gemMeshes, n, gem.x, bob, gem.z, t * 2.2 + gem.id, scale, scale, scale);
      n++;
      this.glowAt(glow++, gem.x, gem.z, 2.2 * scale, COLORS.gem, 0.7 + Math.sin(t * 5 + gem.id) * 0.2);
    }
    if (this.gemBorn.size > 32) for (const id of [...this.gemBorn.keys()]) if (!g.gemList.some((x) => x.id === id)) this.gemBorn.delete(id);
    this.gemMeshes.count = n;
    this.gemMeshes.instanceMatrix.needsUpdate = true;

    // ── Drones ──
    let d = 0, col = 0;
    for (const dr of g.drones) {
      if (d >= 8) break;
      if (!dr.live) {
        // About to land: a column of light at the gate and the drone coming down through it.
        const p = Math.max(0, Math.min(1, 1 - (dr.liveAt - g.step) / Math.round(1 / DT)));
        this.place(this.columns, col, dr.x, 0, dr.z, 0, 1.1 - p * 0.4, 9 * (1 - p * 0.5), 1.1 - p * 0.4);
        this.columns.setColorAt(col++, this.c.set(COLORS.warn).multiplyScalar(0.35 + 0.35 * Math.abs(Math.sin(t * 12))));
        this.ringAt(ring++, dr.x, dr.z, 1.4 + Math.sin(t * 14) * 0.15, COLORS.warn, 1);
        const y = 1.1 + (1 - p) * 7;
        this.place(this.droneBodies, d, dr.x, y, dr.z, t * 3);
        this.place(this.droneRings, d, dr.x, y, dr.z, -t * 5);
        this.droneRings.setColorAt(d++, this.c.set(COLORS.warn));
        continue;
      }
      // Hovering, leaning into its chase.
      const y = 1.05 + Math.sin(t * 6 + dr.x) * 0.1;
      this.e.set(dr.vz * 0.08, t * 3, -dr.vx * 0.08);
      this.q.setFromEuler(this.e);
      this.m.compose(this.v.set(dr.x, y, dr.z), this.q, this.s.set(1, 1, 1));
      this.droneBodies.setMatrixAt(d, this.m);
      this.e.set(dr.vz * 0.08, -t * 6, -dr.vx * 0.08);
      this.q.setFromEuler(this.e);
      this.m.compose(this.v, this.q, this.s.setScalar(1 + Math.sin(t * 10) * 0.06));
      this.droneRings.setMatrixAt(d, this.m);
      // It burns hotter in its last two seconds.
      const ending = Math.max(0, 1 - (dr.endAt - g.step) / Math.round(2 / DT));
      this.droneRings.setColorAt(d++, this.c.set(COLORS.drone).lerp(this.c2.set(0xffffff), ending * (0.5 + 0.5 * Math.sin(t * 30))));
      this.glowAt(glow++, dr.x, dr.z, 2.4, COLORS.drone, 0.6);
    }
    this.droneBodies.count = this.droneRings.count = d;
    this.columns.count = col;
    for (const mesh of [this.droneBodies, this.droneRings, this.columns]) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }

    // The centre pad, which never drops: a slow ring on it.
    this.ringAt(ring++, 0, 0, 2.6 + Math.sin(t * 1.5) * 0.08, COLORS.hub, 0.45);

    // ── The player ──
    const speed = Math.hypot(g.vx, g.vz);
    const want = Math.atan2(g.fx, g.fz);
    let turn = want - this.yaw;
    turn -= Math.PI * 2 * Math.round(turn / (Math.PI * 2));
    this.yaw += turn * Math.min(1, dt * 16);
    if (this.sinking > 0) this.sinking += dt;
    const sink = this.sinking > 0 ? 3 * this.sinking * this.sinking : 0;
    this.player.position.set(g.x, g.hop - sink, g.z);
    this.player.rotation.y = this.yaw;
    // After a hit the player blinks while they cannot be hit again.
    this.player.visible = this.ended !== null || g.safe === 0 || Math.floor(g.safe / 6) % 2 === 0;
    this.shadow.position.set(g.x, 0.015, g.z);
    this.shadow.scale.setScalar(Math.max(0.5, 1 - g.hop * 0.6));
    this.shadow.visible = this.sinking === 0;
    // A ring under the player: bright when the dash is ready.
    const ready = g.dashCd === 0;
    if (this.sinking === 0) {
      this.ringAt(ring++, g.x, g.z, ready ? 1.5 + Math.sin(t * 4) * 0.05 : 1.25, COLORS.player, ready ? 0.9 : 0.3);
      this.glowAt(glow++, g.x, g.z, 2.2, COLORS.player, 0.22);
    }
    if (g.dashT > 0) this.burst(g.x - g.vx * 0.03, 0.25 + rnd() * 0.9 + g.hop, g.z - g.vz * 0.03, 2, COLORS.player, 0.8, 0.6, 0.06, 0); // the dash's trail
    if (this.anim) {
      if (!this.ended) {
        const state = g.dashT > 0 ? 'hop' : g.stun > 0 ? 'hit' : speed > 0.9 ? 'run' : 'idle';
        if (state !== this.anim.state) this.anim.play(state);
        if (state === 'run') this.anim.setSpeed('run', Math.max(0.7, Math.min(1.35, speed / 4.4)));
      }
      this.anim.update(dt);
    } else {
      this.standIn.scale.y = g.dashT > 0 ? 0.85 : 1;
      this.standIn.rotation.x = Math.min(0.3, speed * 0.05);
    }

    // ── Pulses and sparks ──
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.life -= dt;
      if (p.life <= 0) { this.pulses.splice(i, 1); continue; }
      const k = 1 - p.life / p.max;
      if (ring < GLOWS) {
        this.place(this.rings, ring, p.x, 0.06, p.z, 0, p.from + (p.to - p.from) * k, 1, p.from + (p.to - p.from) * k);
        this.rings.setColorAt(ring++, this.c.setRGB(p.r, p.g, p.b).multiplyScalar((1 - k) * (1 - k)));
      }
    }
    let sp = 0;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) { this.sparks.splice(i, 1); continue; }
      s.vy += s.fall * dt;
      const drag = Math.max(0, 1 - dt * 2.5);
      s.vx *= drag; s.vz *= drag;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      if (s.y < 0.04 && s.fall < 0) { s.y = 0.04; s.vy *= -0.4; }
      const k = s.life / s.max;
      this.place(this.sparkMesh, sp, s.x, s.y, s.z, s.life * 9, s.size * k, s.size * k * 1.6, s.size * k);
      this.sparkMesh.setColorAt(sp++, this.c.setRGB(s.r, s.g, s.b).multiplyScalar(0.6 + k));
    }
    this.sparkMesh.count = sp;
    this.glows.count = glow;
    this.rings.count = ring;
    for (const mesh of [this.sparkMesh, this.glows, this.rings]) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }

    this.drawCamera(g, dt);
    this.renderer.render(this.scene, this.camera);
  }

  private glowAt(i: number, x: number, z: number, size: number, color: number, strength: number): void {
    if (i >= GLOWS) return;
    this.place(this.glows, i, x, 0.04, z, 0, size, 1, size);
    this.glows.setColorAt(i, this.c.set(color).multiplyScalar(strength));
  }

  private ringAt(i: number, x: number, z: number, size: number, color: number, strength: number): void {
    if (i >= GLOWS) return;
    this.place(this.rings, i, x, 0.05, z, 0, size, 1, size);
    this.rings.setColorAt(i, this.c.set(color).multiplyScalar(strength));
  }

  /** Each tile's slice of the floor: where it is (dropping, rising) and its colour (calm, glowing, gone). */
  private drawFloor(g: ArenaGame, t: number): void {
    const position = this.floor.geometry.getAttribute('position') as THREE.BufferAttribute;
    const color = this.floor.geometry.getAttribute('color') as THREE.BufferAttribute;
    const P = position.array as Float32Array, C = color.array as Float32Array;
    const base = this.floorBase;
    const warn = this.c2.set(COLORS.warn);
    let moved = false;
    for (let i = 0; i < g.tiles.length; i++) {
      const tile = g.tiles[i];
      const [start, count] = this.floorRanges[i];
      let y = 0;
      if (i === 0) this.c.set(COLORS.hub).lerp(this.floorTint, 0.25);
      else this.c.copy(this.floorTint);
      let bright = 0.85;
      if (tile.state === 1) {
        // Glowing, faster as the drop comes, trembling at the end.
        const p = 1 - tile.t / tile.of;
        const beat = 0.5 + 0.5 * Math.sin(t * (9 + 22 * p)); // the whole pattern beats together
        this.c.lerp(warn, 0.8 + 0.2 * beat);
        bright = 1.2 + (0.5 + 0.9 * p) * beat;
        if (p > 0.55) y = Math.sin(t * 70 + i * 3) * 0.04 * p;
      } else if (tile.state === 2) {
        const e = (tile.of - tile.t) * DT;
        y = -(0.6 * e + 5 * e * e);
        bright = Math.max(0, 1 - e * 0.9);
        this.c.lerp(warn, 0.6);
      } else if (tile.state === 3) {
        const p = 1 - tile.t / tile.of;
        y = -2.5 * (1 - p) * (1 - p);
        bright = 0.85 * (0.4 + 0.6 * p);
      }
      if (i === this.sinkTile && this.sinking > 0) { y = -(3 * this.sinking * this.sinking); bright = Math.max(0, 1 - this.sinking); }
      y = Math.max(y, -40);
      for (let k = start; k < start + count; k++) {
        const s = this.floorShade[k] * bright;
        C[k * 3] = this.c.r * s; C[k * 3 + 1] = this.c.g * s; C[k * 3 + 2] = this.c.b * s;
        const ny = base[k * 3 + 1] + y;
        if (P[k * 3 + 1] !== ny) { P[k * 3 + 1] = ny; moved = true; }
      }
    }
    color.needsUpdate = true;
    if (moved) position.needsUpdate = true;
  }

  /** Lasers: a thin flickering line while it warns (and ghost lines where it is heading), a hot beam when live. */
  private drawLasers(g: ArenaGame, t: number): void {
    let n = 0, posts = 0;
    const line = (nx: number, nz: number, dd: number, live: boolean, strength: number) => {
      if (n >= BEAMS || Math.abs(dd) >= ARENA_R) return;
      const half = Math.sqrt(ARENA_R * ARENA_R - dd * dd);
      const cx = nx * dd, cz = nz * dd;
      const tx = -nz, tz = nx;              // along the beam
      const turn = Math.atan2(-tz, tx);     // local x onto the beam
      const width = live ? 0.13 : 0.05;
      this.place(this.beamCores, n, cx, 0.36, cz, turn, half * 2, width, width);
      this.beamCores.setColorAt(n, live ? this.c.setRGB(1, 0.86, 0.92) : this.c.set(COLORS.warn).multiplyScalar(strength));
      this.place(this.beamGlows, n, cx, 0.05, cz, turn, half * 2, 1, live ? 2.2 : 0.9);
      this.beamGlows.setColorAt(n, this.c.set(live ? COLORS.laser : COLORS.warn).multiplyScalar(live ? 1.1 + 0.15 * Math.sin(t * 40) : strength * 0.8));
      n++;
      if (strength > 0.25) {
        for (const end of [-1, 1]) {
          if (posts >= BEAMS * 2) break;
          this.place(this.posts, posts, cx + tx * half * end, 0, cz + tz * half * end, 0, 1, live ? 0.9 : 0.6, 1);
          this.posts.setColorAt(posts++, this.c.set(live ? COLORS.laser : COLORS.warn).multiplyScalar(live ? 1.2 : strength));
        }
      }
    };
    for (const L of g.lasers) {
      if (L.live) { line(L.nx, L.nz, L.d, true, 1); continue; }
      const p = Math.max(0, Math.min(1, 1 - (L.liveAt - g.step) / Math.max(1, L.liveAt - L.warnAt)));
      const flicker = 0.45 + 0.55 * Math.abs(Math.sin(t * (10 + 18 * p)));
      line(L.nx, L.nz, L.d, false, flicker);
      // Ghosts ahead of it, the way it will move.
      for (let k = 1; k <= 2; k++) {
        if (L.kind === 'sweep') { const a = Math.atan2(L.nz, L.nx) + Math.sign(L.spin) * 0.16 * k; line(Math.cos(a), Math.sin(a), 0, false, 0.22 / k); }
        else line(L.nx, L.nz, L.d + 0.8 * k, false, 0.22 / k);
      }
    }
    this.beamCores.count = this.beamGlows.count = n;
    this.posts.count = posts;
    for (const mesh of [this.beamCores, this.beamGlows, this.posts]) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
  }

  /** A high three-quarter view. A phone held upright sees about ten metres across and follows the player; a
   *  wide screen sees nearly the whole arena and drifts with the player. Shake on a hit, a moment of wider view on a dash. */
  private drawCamera(g: ArenaGame, dt: number): void {
    const pitch = this.portrait ? 0.86 : 0.9; // about 50 degrees down
    this.camera.fov = (this.portrait ? 40 : 36) + this.kick * 2.5;
    this.kick = Math.max(0, this.kick - dt * 3);
    this.camera.updateProjectionMatrix();
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = this.portrait ? 4.8 / (tanHalf * Math.max(0.42, this.camera.aspect)) : 8 / tanHalf;
    const follow = this.portrait ? 0.8 : 0.3;
    const tx = (this.sinking > 0 ? this.target.x : g.x * follow);
    const tz = (this.sinking > 0 ? this.target.z : g.z * (this.portrait ? 0.45 : 0.22)) + (this.portrait ? 0.6 : 0.4);
    this.target.x += (tx - this.target.x) * Math.min(1, dt * 4);
    this.target.z += (tz - this.target.z) * Math.min(1, dt * 4);
    const sx = this.shake > 0 ? (rnd() - 0.5) * this.shake : 0;
    const sy = this.shake > 0 ? (rnd() - 0.5) * this.shake : 0;
    this.shake = Math.max(0, this.shake - dt * 1.6);
    this.camera.position.set(this.target.x + sx, Math.sin(pitch) * dist + sy, this.target.z + Math.cos(pitch) * dist);
    this.camera.lookAt(this.target.x + sx * 0.5, 0, this.target.z);
    // The fog starts just past the arena, whatever the distance: the void fades, the floor stays crisp.
    const fog = this.scene.fog as THREE.Fog;
    fog.near = dist + 2; fog.far = dist + 40;
  }

  /** Draw calls and triangles of the last frame, for the performance check. */
  perf(): { calls: number; triangles: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
  }

  dispose(): void {
    this.disposed = true;
    this.stopChange?.();
    this.anim?.dispose();
    this.me?.kitAvatar?.release();
    this.renderer.dispose();
  }
}

