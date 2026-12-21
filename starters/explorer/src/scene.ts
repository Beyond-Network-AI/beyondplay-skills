// Explorer starter scene (Star Park): what the player sees. It reads the
// engine's state and draws it; it never decides gameplay. The park's shapes
// come from the engine's PARK, so a block moved there moves here too.
//
// The hero is the player, as their own avatar (src/beyondplay-avatar.ts: the
// look they chose in the app, a Beyonder, an ape, a bull, a bear or their own
// COBI bull), loaded from the platform's asset host after the first frame (a
// stand-in runs until it arrives) and animated through the platform Animator
// with its own moves by their shared names: idle, walk and run (picked and
// paced by speed), jump, land, a wave when left alone, and a cheer or a
// victory dance at the end. The look never changes the run: the engine's
// hitbox is the same for every avatar.
//
// Night park, neon arcade: dark bodies with glowing edges, warm lamp pools,
// fog for depth. Budget (npm run smoke:perf): at most 60 draw calls and 300k
// triangles with the avatar loaded. Everything that repeats is one draw:
// trees, lamps, pickups and every glow and particle (one Points).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Animator } from './beyondplay-anim';
import { DEFAULT_AVATAR, fallbackAvatar, loadAvatar, loadPlayerAvatar, type LoadedAvatar } from './beyondplay-avatar';
import { onAvatarChange, type PlayerAvatar } from './beyondplay-platform';
import { COIN, LAMP, PARK, RUN_SPEED, STAR, TREE, rayDistance, type ParkGame } from './game';

// Where no host answers (a local run, the creator's preview), the pink Beyonder,
// built by the avatar kit like every player's look. Published, the platform
// answers player.avatar with the player's own (src/beyondplay.config.ts declares
// every avatar kit).
const LOCAL: PlayerAvatar = { ...DEFAULT_AVATAR, avatarKit: { body: 'beyonder-f', look: 'pink' } };
const AIR = 0.67; // the engine's time in the air on a flat jump, so the jump clip lands with the body

const COLORS = {
  fog: 0x1a1142,
  grass: '#319490', grassDeep: '#2a7f8c', sand: '#60468e', // the lawn's colours with the night light baked in
  body: 0x2a1f62, bodyAlt: 0x1f2a66,
  cyan: 0x35e0c8, pink: 0xff4fd8, gold: 0xffc93a, violet: 0x9b6bff,
  lamp: 0xffb35c, coin: 0xffcf3a, star: 0xfff27a,
};
const NEON = [COLORS.pink, COLORS.cyan, COLORS.gold, COLORS.violet];

// ── Textures, drawn once ────────────────────────────────────────────────────
function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** The night sky: one vertical gradient behind everything, a glow on the horizon. */
const skyTexture = () => canvasTexture(4, 256, (g) => {
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#04051a');
  grad.addColorStop(0.4, '#0e0b36');
  grad.addColorStop(0.62, '#251457');
  grad.addColorStop(0.74, '#4a1c6b');
  grad.addColorStop(0.82, '#1d1446');
  grad.addColorStop(1, '#1a1142');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
});
/** A soft round glow, white in the middle: halos, light pools, particles. */
const glowTexture = () => canvasTexture(64, 64, (g) => {
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
}, false);
/** A path, across its width: glowing cyan edges, a dark middle with a dotted pink centre line. */
const pathTexture = () => {
  const t = canvasTexture(128, 64, (g) => {
    g.fillStyle = '#1c1745'; g.fillRect(0, 0, 128, 64);
    const edge = (x: number) => {
      const grad = g.createLinearGradient(x - 14, 0, x + 14, 0);
      grad.addColorStop(0, 'rgba(53,224,200,0)'); grad.addColorStop(0.5, 'rgba(53,224,200,0.95)'); grad.addColorStop(1, 'rgba(53,224,200,0)');
      g.fillStyle = grad; g.fillRect(x - 14, 0, 28, 64);
      g.fillStyle = '#c8fff6'; g.fillRect(x - 1.5, 0, 3, 64);
    };
    edge(10); edge(118);
    g.fillStyle = 'rgba(255,79,216,0.85)'; g.fillRect(61, 8, 6, 22);
  });
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
};
/** Grass: mown stripes and speckles, light so the island's colours show through; repeated, it shows how fast you go. */
const grassTexture = () => {
  const t = canvasTexture(128, 128, (g) => {
    g.fillStyle = '#c9d6d2'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#b3c4c2'; g.fillRect(0, 0, 64, 128);
    for (let i = 0; i < 700; i++) {
      const x = (Math.imul(i, 2654435761) >>> 0) % 128, y = (Math.imul(i + 7, 2246822519) >>> 0) % 128;
      const v = 150 + ((i * 37) % 105);
      g.fillStyle = `rgb(${v * 0.8 | 0},${v},${v * 0.92 | 0})`;
      g.fillRect(x, y, 2, 3);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(12, 12);
  t.anisotropy = 4;
  return t;
};
/** A coin's face: a raised rim and a star, in gold. */
const coinTexture = () => canvasTexture(64, 64, (g) => {
  const grad = g.createRadialGradient(26, 24, 4, 32, 32, 32);
  grad.addColorStop(0, '#fff6c2'); grad.addColorStop(0.6, '#ffd23f'); grad.addColorStop(1, '#e08a00');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#fff3b0'; g.lineWidth = 4; g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#e89400'; g.beginPath();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, r = i % 2 ? 6 : 14; g.lineTo(32 + Math.sin(a) * r, 32 - Math.cos(a) * r); }
  g.closePath(); g.fill();
});
/** The bonus star's beam: bright at the foot, gone at the top. */
const beamTexture = () => canvasTexture(64, 128, (g) => {
  const v = g.createLinearGradient(0, 0, 0, 128);
  v.addColorStop(0, 'rgba(255,255,255,0)'); v.addColorStop(0.7, 'rgba(255,255,255,0.35)'); v.addColorStop(1, 'rgba(255,255,255,0.9)');
  g.fillStyle = v; g.fillRect(0, 0, 64, 128);
  g.globalCompositeOperation = 'destination-in';
  const h = g.createLinearGradient(0, 0, 64, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)'); h.addColorStop(0.5, 'rgba(0,0,0,1)'); h.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = h; g.fillRect(0, 0, 64, 128);
}, false);

// ── Geometry helpers ────────────────────────────────────────────────────────
/** A flat strip along a polyline (u across, v along in units of 3 m), for the paths. */
function ribbon(points: [number, number][], width: number, y: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let len = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    if (i > 0) len += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]);
    pos.push(p[0] - tz * width / 2, y, p[1] + tx * width / 2, p[0] + tz * width / 2, y, p[1] - tx * width / 2);
    uv.push(0, len / 3, 1, len / 3);
  }
  for (let i = 0; i < points.length - 1; i++) { const a = i * 2, b = a + 2; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
/** A thin neon bar from a to b (an edge of a block). */
function bar(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t = 0.07): THREE.BufferGeometry {
  const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz);
  const len = a.distanceTo(b);
  const up = Math.abs(by - ay) > len * 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const m = new THREE.Matrix4().lookAt(a, b, up).setPosition(a.clone().add(b).multiplyScalar(0.5));
  return new THREE.BoxGeometry(t, t, len + t).applyMatrix4(m);
}
/** A wedge rising toward +z: w wide (x), d long (z), h high at the far end, footprint centred on the origin. */
function wedge(w: number, d: number, h: number): THREE.BufferGeometry {
  const x0 = -w / 2, x1 = w / 2, z0 = -d / 2, z1 = d / 2;
  const v = (x: number, y: number, z: number) => [x, y, z];
  const tris = [
    // slope (counter-clockwise from outside, so the normals face out)
    v(x0, 0, z0), v(x1, h, z1), v(x1, 0, z0), v(x0, 0, z0), v(x0, h, z1), v(x1, h, z1),
    // high end
    v(x0, 0, z1), v(x1, 0, z1), v(x1, h, z1), v(x0, 0, z1), v(x1, h, z1), v(x0, h, z1),
    // sides
    v(x0, 0, z0), v(x0, 0, z1), v(x0, h, z1),
    v(x1, 0, z0), v(x1, h, z1), v(x1, 0, z1),
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((tris.length) * 2).fill(0), 2));
  g.computeVertexNormals();
  return g;
}
/** A five-pointed star, extruded and centred, facing +z. */
function starGeometry(outer: number, inner: number, depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, r = i % 2 === 0 ? outer : inner;
    const x = Math.sin(a) * r, y = Math.cos(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}
/** Paint a geometry one colour (a vertex colour) and drop its index, so different shapes merge into one draw. */
function painted(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color);
  const n = out.getAttribute('position').count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
  out.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  if (!out.getAttribute('uv')) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  return out;
}

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geometry, material, count);
  m.count = 0;
  m.frustumCulled = false; // instances are placed by hand
  return m;
}

// ── Glow: every halo, firefly, sparkle and puff of dust in one draw ─────────
const GLOW_VERT = `
attribute float size; attribute vec4 tint;
uniform float scale; uniform vec2 fog;
varying vec4 vTint;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vTint = tint;
  vTint.a *= (1.0 - smoothstep(fog.x, fog.y, -mv.z)) * smoothstep(1.2, 3.5, -mv.z); // gone in the fog, and close to the lens
  gl_PointSize = size * scale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FRAG = `
uniform sampler2D map;
varying vec4 vTint;
void main() {
  vec4 t = texture2D(map, gl_PointCoord);
  gl_FragColor = vec4(vTint.rgb * t.rgb, t.a * vTint.a);
}`;
const GLOW_MAX = 520;
interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; grow: number; r: number; g: number; b: number; a: number; gravity: number; drag: number }

class Glow {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(GLOW_MAX * 3);
  private readonly tint = new Float32Array(GLOW_MAX * 4);
  private readonly size = new Float32Array(GLOW_MAX);
  private readonly material: THREE.ShaderMaterial;
  private n = 0;
  readonly live: Particle[] = [];
  private readonly color = new THREE.Color();

  constructor(map: THREE.Texture) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('tint', new THREE.BufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, scale: { value: 400 }, fog: { value: new THREE.Vector2(26, 80) } },
      vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }
  setScale(pixelsPerUnitAtOneMetre: number): void { this.material.uniforms.scale.value = pixelsPerUnitAtOneMetre; }
  begin(): void { this.n = 0; }
  add(x: number, y: number, z: number, size: number, color: number | THREE.Color, alpha: number): void {
    if (this.n >= GLOW_MAX || alpha <= 0.002) return;
    const c = typeof color === 'number' ? this.color.setHex(color) : color;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.tint[i * 4] = c.r; this.tint[i * 4 + 1] = c.g; this.tint[i * 4 + 2] = c.b; this.tint[i * 4 + 3] = alpha;
    this.size[i] = size;
  }
  /** A particle; `hex` gives its colour (or r, g, b from 0 to 1). */
  spawn(p: Partial<Particle> & { x: number; y: number; z: number; hex?: number }): void {
    if (this.live.length >= 260) this.live.shift();
    const c = this.color.setHex(p.hex ?? 0xffffff);
    this.live.push({ vx: 0, vy: 0, vz: 0, life: 0, max: 0.6, size: 0.3, grow: 0, r: p.r ?? c.r, g: p.g ?? c.g, b: p.b ?? c.b, a: 1, gravity: 0, drag: 0, ...p });
  }
  /** Move the particles on by render time and queue them for this frame. */
  particles(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.life += dt;
      if (p.life >= p.max) { this.live.splice(i, 1); continue; }
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const t = p.life / p.max;
      this.color.setRGB(p.r, p.g, p.b);
      this.add(p.x, p.y, p.z, p.size * (1 + p.grow * t), this.color, p.a * (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85));
    }
  }
  end(): void {
    const g = this.points.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('tint') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('size') as THREE.BufferAttribute).needsUpdate = true;
    g.setDrawRange(0, this.n);
  }
}

/** The moves the avatar plays, by state. */
type Move = 'idle' | 'walk' | 'run' | 'jump' | 'land' | 'wave' | 'cheer' | 'win';

export class ParkScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 220);
  private readonly hero = new THREE.Group();
  private readonly standIn: THREE.Group;
  private readonly shadow: THREE.Mesh;
  private readonly coins: THREE.InstancedMesh;
  private readonly stars: THREE.InstancedMesh;
  private readonly bonusStar: THREE.Mesh;
  private readonly bonusMat: THREE.MeshStandardMaterial;
  private readonly beam: THREE.Mesh;
  private readonly ring: THREE.Mesh;
  private water!: THREE.Mesh;  // built with the world
  private readonly lampLight: THREE.PointLight;
  private readonly glow: Glow;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly look = new THREE.Vector3();
  private readonly hsl = new THREE.Color();
  private anim: Animator | null = null;
  private me: LoadedAvatar | null = null;
  private stopChange: (() => void) | null = null;
  private asked = 0;    // tickets, one per look asked for, in the order asked
  private shown = 0;    // the ticket of the look on screen: an older load that finishes later is dropped
  private ended: 'cheer' | 'win' | null = null; // the run is over: a look that arrives now shows the end pose
  private disposed = false;
  private time = 0;
  // Look-only state, on the render clock.
  private yaw = 0;          // the hero's drawn heading
  private camYaw = 0;
  private camDist = 7;
  private camX = 0; private camY = 0; private camZ = 0;
  private snap = true;      // put the camera in place at once (the first frame, a new run)
  private lift = 0;         // metres the camera has risen to see over a wall
  private endYaw: number | null = null; // the end shot's angle, chosen once with nothing in front of the face
  private rig = { dist: 7, height: 3.6, fov: 60, ahead: 2 };
  private still = 0;        // seconds standing still, for the wave
  private landing = 0;      // seconds since a hard landing
  private dip = 0;          // the camera's dip on a landing
  private bonusAt = -1;     // render time the bonus star appeared
  private bonusShown = -1;  // which bonus star the scene is showing
  private pops: { kind: number; x: number; y: number; z: number; t: number }[] = [];
  private flies: { x: number; y: number; z: number; p: number }[] = [];
  private flowers: { x: number; y: number; z: number; c: number }[] = [];
  private spray = 0;
  private readonly lamps = PARK.lamps.map((l) => ({ x: l.x, y: LAMP.h + 0.1, z: l.z }));

  /** `test` keeps the drawing readable for the platform's render check (?bp_test=1); leave it off in play. */
  constructor(canvas: HTMLCanvasElement, test = false) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: test });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = skyTexture();
    this.scene.fog = new THREE.Fog(COLORS.fog, 24, 78);
    this.scene.add(new THREE.HemisphereLight(0xa9c4ff, 0x2a1848, 1.5));
    const moon = new THREE.DirectionalLight(0xc6d4ff, 1.7);
    moon.position.set(-6, 10, 7);
    this.scene.add(moon);
    this.lampLight = new THREE.PointLight(COLORS.lamp, 22, 11, 1.6);
    this.scene.add(this.lampLight);
    const glowMap = glowTexture();
    this.glow = new Glow(glowMap);

    this.buildWorld(glowMap);

    // Pickups: every coin in one draw, every star in another, plus room for the ones popping.
    const coinMap = coinTexture();
    const gold = new THREE.MeshStandardMaterial({ color: 0xffffff, map: coinMap, emissive: 0xffffff, emissiveMap: coinMap, emissiveIntensity: 0.75, roughness: 0.4 });
    this.coins = instanced(new THREE.CylinderGeometry(0.34, 0.34, 0.09, 20).rotateX(Math.PI / 2), gold, 120);
    const starMat = new THREE.MeshStandardMaterial({ color: COLORS.star, emissive: 0xffa21a, emissiveIntensity: 1.0, roughness: 0.4 });
    const starGeo = starGeometry(0.5, 0.22, 0.16);
    this.stars = instanced(starGeo, starMat, 24);
    this.bonusMat = new THREE.MeshStandardMaterial({ color: 0xffe9a0, emissive: COLORS.pink, emissiveIntensity: 0.85, roughness: 0.35 });
    this.bonusStar = new THREE.Mesh(starGeo, this.bonusMat);
    this.bonusStar.visible = false;
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.7, 34, 16, 1, true).translate(0, 17, 0),
      new THREE.MeshBasicMaterial({ map: beamTexture(), color: COLORS.pink, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }),
    );
    this.beam.visible = false;
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.35, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: glowMap, color: COLORS.pink, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.ring.visible = false;
    this.scene.add(this.coins, this.stars, this.bonusStar, this.beam, this.ring);

    // The stand-in runs until the avatar arrives, so the first frame never waits for the network.
    this.standIn = new THREE.Group();
    const suit = new THREE.MeshStandardMaterial({ color: 0xf2b134, roughness: 0.5, emissive: 0x3a2200 });
    this.standIn.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.95, 6, 12).translate(0, 0.86, 0), suit));
    this.standIn.add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.2).translate(0, 1.42, 0.3), new THREE.MeshBasicMaterial({ color: COLORS.cyan })));
    this.hero.add(this.standIn);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: glowMap, color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false }),
    );
    this.scene.add(this.hero, this.shadow, this.glow.points);

    // Fireflies, drifting over the grass; where they start is look only.
    for (let i = 0; i < 28; i++) {
      const a = i * 2.399, r = 5 + ((i * 7.13) % 1) * 15 + (i % 3) * 1.3;
      this.flies.push({ x: Math.sin(a) * r, y: 0.6 + (i % 5) * 0.45, z: Math.cos(a) * r, p: i * 0.77 });
    }
    // Glowing flowers at the foot of every tree and on the beds.
    const petals = [COLORS.pink, COLORS.cyan, 0xfff27a, COLORS.violet];
    PARK.trees.forEach((tr, i) => {
      for (let k = 0; k < 4; k++) {
        const a = i * 1.7 + k * 1.57 + (k % 2) * 0.4, r = 0.9 + ((i + k) % 3) * 0.35;
        this.flowers.push({ x: tr.x + Math.sin(a) * r, y: 0.22, z: tr.z + Math.cos(a) * r, c: petals[(i + k) % petals.length] });
      }
    });
    PARK.boxes.filter((b) => b.h < 0.5).forEach((b, i) => {
      for (let k = 0; k < 9; k++) this.flowers.push({ x: b.x + ((k % 3) - 1) * b.w * 0.3, y: b.h + 0.2, z: b.z + (Math.floor(k / 3) - 1) * b.d * 0.3, c: petals[(i + k) % petals.length] });
    });
  }

  /** The island, the water, the paths, the solids with their neon edges, the fountain, trees, lamps and sky. */
  private buildWorld(glowMap: THREE.Texture): void {
    const R = PARK.radius;
    // The sky's stars and the moon, painted far away; fog leaves them alone.
    const sky: number[] = [], skyCol: number[] = [];
    for (let i = 0; i < 600; i++) {
      const u = ((Math.imul(i, 2654435761) >>> 0) / 4294967296), w = ((Math.imul(i + 13, 2246822519) >>> 0) / 4294967296);
      const a = u * Math.PI * 2, el = 0.08 + w * w * 1.3;
      sky.push(Math.cos(el) * Math.sin(a) * 160, Math.sin(el) * 160, Math.cos(el) * Math.cos(a) * 160);
      const k = 0.5 + ((i * 37) % 50) / 100;
      skyCol.push(k, k, k * (i % 7 === 0 ? 0.8 : 1.1));
    }
    const skyGeo = new THREE.BufferGeometry();
    skyGeo.setAttribute('position', new THREE.Float32BufferAttribute(sky, 3));
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyCol, 3));
    const skyStars = new THREE.Points(skyGeo, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, fog: false, transparent: true, depthWrite: false }));
    skyStars.frustumCulled = false;
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color: 0xfff1d0, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    moon.scale.set(34, 34, 1);
    moon.position.set(-80, 70, 120);
    this.scene.add(skyStars, moon);

    // The sea.
    this.water = new THREE.Mesh(new THREE.CircleGeometry(200, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0b1440 }));
    this.water.position.y = -0.7;
    // The island: grass that turns to sand at the shore, on a sandy cliff.
    // A disc in rings (a CircleGeometry has no vertices between centre and rim, so its colours would blend across all of it).
    const ground = new THREE.RingGeometry(0.01, R + 1.4, 96, 18).rotateX(-Math.PI / 2);
    const gp = ground.getAttribute('position');
    const gc = new Float32Array(gp.count * 3);
    const grass = new THREE.Color(COLORS.grass), deep = new THREE.Color(COLORS.grassDeep), sand = new THREE.Color(COLORS.sand), c = new THREE.Color();
    for (let i = 0; i < gp.count; i++) {
      const r = Math.hypot(gp.getX(i), gp.getZ(i));
      c.copy(deep).lerp(grass, Math.min(1, r / 9));
      if (r > R - 0.8) c.lerp(sand, Math.min(1, (r - (R - 0.8)) / 1.2));
      gc[i * 3] = c.r; gc[i * 3 + 1] = c.g; gc[i * 3 + 2] = c.b;
    }
    ground.setAttribute('color', new THREE.BufferAttribute(gc, 3));
    // The lawn is most of the screen: its light is baked into its colours (moonlight on flat ground is the same
    // everywhere, and the lamps' warmth is the pools), so it costs no lighting per pixel. Other matte surfaces use the
    // cheaper Lambert model.
    const island = new THREE.Mesh(ground, new THREE.MeshBasicMaterial({ map: grassTexture(), vertexColors: true }));
    const cliff = new THREE.Mesh(new THREE.CylinderGeometry(R + 1.4, R + 3, 2.2, 96, 1, true).translate(0, -1.1, 0), new THREE.MeshLambertMaterial({ color: 0x2a2150 }));
    this.scene.add(this.water, island, cliff);

    // Paths: a ring, spokes from the fountain to the shore, a ring around the fountain. One draw.
    const parts: THREE.BufferGeometry[] = [];
    const ring: [number, number][] = [];
    for (let i = 0; i <= 120; i++) { const a = (i / 120) * Math.PI * 2; ring.push([Math.sin(a) * PARK.ring, Math.cos(a) * PARK.ring]); }
    parts.push(ribbon(ring, 2.4, 0.02));
    const plaza: [number, number][] = [];
    for (let i = 0; i <= 64; i++) { const a = (i / 64) * Math.PI * 2; plaza.push([Math.sin(a) * (PARK.fountain.r + 0.9), Math.cos(a) * (PARK.fountain.r + 0.9)]); }
    parts.push(ribbon(plaza, 1.5, 0.025));
    for (let k = 0; k < PARK.spokes; k++) {
      const a = (k / PARK.spokes) * Math.PI * 2, sx = Math.sin(a), sz = Math.cos(a);
      const pts: [number, number][] = [];
      for (let r = PARK.fountain.r + 1.7; r <= R - 0.6; r += 1) pts.push([sx * r, sz * r]);
      parts.push(ribbon(pts, 2.0, 0.035));
    }
    const paths = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshBasicMaterial({ map: pathTexture(), side: THREE.DoubleSide }));
    this.scene.add(paths);

    // Solids: dark bodies in one draw, their glowing edges in another.
    const bodies: THREE.BufferGeometry[] = [];
    const edges: THREE.BufferGeometry[] = [];
    PARK.boxes.forEach((b, i) => {
      const y0 = b.y0 ?? 0, hue = NEON[i % NEON.length];
      bodies.push(painted(new THREE.BoxGeometry(b.w, b.h - y0, b.d).translate(b.x, (b.h + y0) / 2, b.z), i % 2 ? COLORS.body : COLORS.bodyAlt));
      const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
      const corners: [number, number][] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      corners.forEach(([x, z], k) => {
        const [nx, nz] = corners[(k + 1) % 4];
        edges.push(painted(bar(x, b.h, z, nx, b.h, nz), hue));
        if (y0 > 0) edges.push(painted(bar(x, y0, z, nx, y0, nz), hue));
        edges.push(painted(bar(x, y0, z, x, b.h, z, 0.06), hue));
      });
    });
    PARK.ramps.forEach((r, i) => {
      const along = r.up === '+z' || r.up === '-z';
      const turn = { '+z': 0, '+x': Math.PI / 2, '-z': Math.PI, '-x': -Math.PI / 2 }[r.up];
      const m = new THREE.Matrix4().makeRotationY(turn).setPosition(r.x, 0, r.z);
      const w = along ? r.w : r.d, d = along ? r.d : r.w;
      bodies.push(painted(wedge(w, d, r.h).applyMatrix4(m), COLORS.bodyAlt));
      const hue = NEON[(i + 1) % NEON.length];
      for (const sx of [-w / 2, w / 2]) {
        edges.push(painted(bar(sx, 0, -d / 2, sx, r.h, d / 2).applyMatrix4(m), hue));
        edges.push(painted(bar(sx, 0, d / 2, sx, r.h, d / 2, 0.06).applyMatrix4(m), hue));
      }
      edges.push(painted(bar(-w / 2, r.h, d / 2, w / 2, r.h, d / 2).applyMatrix4(m), hue));
      // Chevrons up the slope.
      for (let k = 1; k <= 3; k++) {
        const t = k / 4, y = r.h * t + 0.03, z = -d / 2 + d * t;
        edges.push(painted(bar(-w / 4, y - 0.12, z - 0.35, 0, y, z, 0.05).applyMatrix4(m), COLORS.gold));
        edges.push(painted(bar(w / 4, y - 0.12, z - 0.35, 0, y, z, 0.05).applyMatrix4(m), COLORS.gold));
      }
    });
    PARK.pads.forEach((p) => {
      const y0 = p.y0 ?? 0;
      bodies.push(painted(new THREE.CylinderGeometry(p.r, p.r * 0.8, p.h - y0, 28).translate(p.x, (p.h + y0) / 2, p.z), COLORS.body));
      edges.push(painted(new THREE.TorusGeometry(p.r, 0.07, 6, 40).rotateX(Math.PI / 2).translate(p.x, p.h, p.z), COLORS.cyan));
      edges.push(painted(new THREE.TorusGeometry(p.r * 0.8, 0.05, 6, 32).rotateX(Math.PI / 2).translate(p.x, y0, p.z), COLORS.pink));
    });
    // The fountain: a basin and a pillar, neon rims.
    const f = PARK.fountain;
    bodies.push(painted(new THREE.CylinderGeometry(f.r, f.r + 0.15, f.h, 40).translate(0, f.h / 2, 0), 0x2c2458));
    bodies.push(painted(new THREE.CylinderGeometry(f.pillarR * 0.75, f.pillarR, f.pillarH, 16).translate(0, f.pillarH / 2, 0), 0x3a2d6e));
    edges.push(painted(new THREE.TorusGeometry(f.r, 0.08, 6, 48).rotateX(Math.PI / 2).translate(0, f.h, 0), COLORS.cyan));
    edges.push(painted(new THREE.TorusGeometry(f.pillarR * 0.78, 0.06, 6, 24).rotateX(Math.PI / 2).translate(0, f.pillarH, 0), COLORS.pink));
    // Shore lights: a glowing post every few metres around the island.
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2, x = Math.sin(a) * (R + 0.45), z = Math.cos(a) * (R + 0.45);
      edges.push(painted(bar(x, 0, z, x, 0.45, z, 0.14), k % 2 ? COLORS.cyan : COLORS.pink));
    }
    const bodyMesh = new THREE.Mesh(mergeGeometries(bodies)!, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x140a30 }));
    const edgeMesh = new THREE.Mesh(mergeGeometries(edges)!, new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.scene.add(bodyMesh, edgeMesh);
    // The fountain's water, shimmering.
    const fw = new THREE.Mesh(new THREE.CircleGeometry(f.r - 0.12, 40).rotateX(-Math.PI / 2).translate(0, f.h + 0.01, 0),
      new THREE.MeshBasicMaterial({ color: 0x2bb7e0, transparent: true, opacity: 0.8 }));
    this.scene.add(fw);

    // Trees: trunks in one draw, two canopy blobs each in another, three colours.
    const trunks = instanced(new THREE.CylinderGeometry(0.7, 1, 1, 7).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0x3a2346 }), PARK.trees.length);
    const canopies = instanced(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, emissive: 0x150b2e }), PARK.trees.length * 2);
    const leaf = [new THREE.Color(0x1fd1a5), new THREE.Color(0x8a5cff), new THREE.Color(0xff6fb5), new THREE.Color(0x2fa8ff)];
    PARK.trees.forEach((t, i) => {
      this.place(trunks, i, t.x, 0, t.z, 0, TREE.trunkR * t.s, TREE.trunkH * t.s, TREE.trunkR * t.s);
      const r = TREE.canopyR * t.s;
      this.place(canopies, i * 2, t.x, TREE.canopyY * t.s, t.z, i, r, r * 0.92, r);
      this.place(canopies, i * 2 + 1, t.x + 0.25 * t.s, TREE.canopyY * t.s + r * 0.75, t.z - 0.2 * t.s, i + 1, r * 0.62, r * 0.62, r * 0.62);
      canopies.setColorAt(i * 2, leaf[i % leaf.length]);
      canopies.setColorAt(i * 2 + 1, leaf[i % leaf.length]);
    });
    trunks.count = PARK.trees.length; canopies.count = PARK.trees.length * 2;
    // Lamps: posts, heads, and the warm pools of light under them (with a cool one under each hover pad).
    const posts = instanced(new THREE.CylinderGeometry(0.06, 0.1, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0x2b2450 }), PARK.lamps.length);
    const heads = instanced(new THREE.SphereGeometry(0.15, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe9c4 }), PARK.lamps.length);
    const pools = instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowMap, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }), PARK.lamps.length + PARK.pads.length + 1);
    PARK.lamps.forEach((l, i) => {
      this.place(posts, i, l.x, 0, l.z, 0, 1, LAMP.h, 1);
      this.place(heads, i, l.x, LAMP.h + 0.1, l.z);
      this.place(pools, i, l.x, 0.05, l.z, 0, 5.6, 1, 5.6);
      pools.setColorAt(i, new THREE.Color(COLORS.lamp));
    });
    PARK.pads.forEach((p, i) => {
      this.place(pools, PARK.lamps.length + i, p.x, 0.06, p.z, 0, p.r * 3.4, 1, p.r * 3.4);
      pools.setColorAt(PARK.lamps.length + i, new THREE.Color(COLORS.cyan));
    });
    this.place(pools, PARK.lamps.length + PARK.pads.length, 0, 0.04, 0, 0, 11, 1, 11);
    pools.setColorAt(PARK.lamps.length + PARK.pads.length, new THREE.Color(0x2bb7e0));
    posts.count = heads.count = PARK.lamps.length;
    pools.count = PARK.lamps.length + PARK.pads.length + 1;
    for (const im of [trunks, canopies, posts, heads, pools]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    this.scene.add(trunks, canopies, posts, heads, pools);
  }

  /** Fit the drawing to the viewport; device pixel ratio capped at 2. */
  resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // A tall screen sees the same width of park from further back and higher; a wide one from closer.
    const tall = width < height;
    this.rig = tall ? { dist: 7.9, height: 4.9, fov: 66, ahead: 2.6 } : { dist: 6.8, height: 3.6, fov: 50, ahead: 1.8 };
    this.camera.fov = this.rig.fov;
    this.camera.updateProjectionMatrix();
    this.glow.setScale((height * dpr) / (2 * Math.tan((this.rig.fov * Math.PI) / 360)));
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

  /** Load the player's avatar and its moves. Safe to fail: the stand-in keeps running. */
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

  /** Put an avatar on the hero with its own moves by their shared names. A move a body lacks is left out: the walk
   *  falls back to the run, the land to nothing, the cheer to the victory dance (and the other way round). */
  private async show(next: LoadedAvatar, ticket: number): Promise<void> {
    const clips = await next.clips(['idle', 'walk', 'run', 'jump', 'land', 'wave', 'cheer', 'victory']).catch(() => ({} as Record<string, THREE.AnimationClip>));
    // Keep what is on screen when this look is gone, older than the one shown, or has nothing to move with
    // (a newer look still loading replaces it when it arrives).
    if (this.disposed || ticket < this.shown || !clips.idle || !(clips.run || clips.walk)) { next.kitAvatar?.release(); return; }
    const states: Record<Move, { clip: string; loop?: boolean; fade?: number; speed?: number; then?: string }> = {
      idle: { clip: 'idle', fade: 0.25 },
      walk: { clip: clips.walk ? 'walk' : 'run', fade: 0.22 },
      run: { clip: clips.run ? 'run' : 'walk', fade: 0.22 },
      jump: { clip: 'jump', loop: false, fade: 0.08, speed: Math.min(2, Math.max(0.7, (clips.jump?.duration ?? AIR) / (AIR + 0.25))) },
      land: { clip: 'land', loop: false, fade: 0.06, speed: 1.5, then: 'idle' },
      wave: { clip: 'wave', loop: false, fade: 0.3, then: 'idle' },
      cheer: { clip: clips.cheer ? 'cheer' : clips.victory ? 'victory' : 'idle', fade: 0.3 },
      win: { clip: clips.victory ? 'victory' : clips.cheer ? 'cheer' : 'idle', fade: 0.3 },
    };
    const anim = new Animator(next.character.root, clips, states);
    if (this.ended) { anim.play(this.ended); anim.update(0.5); } // straight to the end move behind the end card
    else anim.play('idle');
    // Swap in one step: nothing renders between taking the old look off and putting the new one on.
    const old = this.me;
    this.anim?.dispose();
    this.hero.remove(this.standIn);
    if (old) this.hero.remove(old.character.root);
    this.hero.add(next.character.root);
    this.anim = anim;
    this.me = next;
    this.shown = ticket;
    old?.kitAvatar?.release();
  }

  /** A game event to show: 'jump', 'land' (with how hard), 'start' (a new run), 'end' or 'record' (the run is over). */
  event(name: 'jump' | 'land' | 'start' | 'end' | 'record', g?: ParkGame, speed = 0): void {
    if (name === 'start') {
      this.ended = null; this.pops = []; this.bonusShown = -1; this.still = 0; this.snap = true; this.endYaw = null;
      this.anim?.play('idle', { fade: 0.2 });
      return;
    }
    if (name === 'end' || name === 'record') {
      this.ended = name === 'record' ? 'win' : 'cheer';
      this.anim?.play(this.ended);
      return;
    }
    if (name === 'jump') {
      this.still = 0;
      this.anim?.play('jump', { restart: true });
      if (g) for (let i = 0; i < 6; i++) this.puff(g.x, g.y + 0.05, g.z, g.cosmeticRng() * Math.PI * 2, 1.2, 0.5);
      return;
    }
    // A landing: dust and a small dip of the camera, harder for a bigger fall.
    if (g && speed > 4) {
      const n = Math.min(14, Math.round(speed * 1.3));
      for (let i = 0; i < n; i++) this.puff(g.x, g.y + 0.05, g.z, (i / n) * Math.PI * 2 + g.cosmeticRng() * 0.4, 1.6 + speed * 0.12, 0.55);
      this.dip = Math.min(0.25, Math.max(0, (speed - 8) * 0.05));
      this.landing = 0;
      if (this.anim?.state === 'jump') this.anim.play(this.anim.has('land') ? 'land' : 'idle', { restart: true });
    } else if (this.anim?.state === 'jump') this.anim.play('idle');
  }

  /** A footfall: a little dust at the feet. */
  footstep(x: number, y: number, z: number, speed: number, rng: () => number): void {
    const n = speed > RUN_SPEED * 0.6 ? 3 : 1;
    for (let i = 0; i < n; i++) this.puff(x, y + 0.05, z, rng() * Math.PI * 2, 0.5 + rng() * 0.4, 0.38 + rng() * 0.12);
  }

  private puff(x: number, y: number, z: number, a: number, speed: number, size: number): void {
    this.glow.spawn({ x, y, z, vx: Math.sin(a) * speed, vy: 0.5 + speed * 0.2, vz: Math.cos(a) * speed, max: 0.55, size, grow: 1.4, r: 0.55, g: 0.5, b: 0.85, a: 0.5, drag: 4, gravity: -0.4 });
  }

  /** A pickup taken: it pops and sparkles. */
  pop(kind: 'coin' | 'star' | 'bonus', x: number, y: number, z: number, rng: () => number): void {
    this.pops.push({ kind: kind === 'coin' ? COIN : kind === 'star' ? STAR : 2, x, y, z, t: this.time });
    const n = kind === 'coin' ? 10 : kind === 'star' ? 26 : 70;
    const hues = kind === 'coin' ? [COLORS.gold, 0xffffff] : kind === 'star' ? [COLORS.star, COLORS.pink, COLORS.cyan] : [COLORS.pink, COLORS.gold, COLORS.cyan, COLORS.violet];
    const power = kind === 'coin' ? 3 : kind === 'star' ? 5 : 8;
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, up = rng() * 2 - 0.6, sp = power * (0.4 + rng() * 0.8);
      this.glow.spawn({ x, y, z, vx: Math.sin(a) * sp, vy: up * sp * 0.8 + 1, vz: Math.cos(a) * sp, max: 0.45 + rng() * 0.45, size: kind === 'coin' ? 0.22 : 0.32, grow: -0.6, hex: hues[i % hues.length], gravity: 6, drag: 2.5 });
    }
    // A flash where it was.
    this.glow.spawn({ x, y, z, max: 0.25, size: kind === 'coin' ? 1.6 : kind === 'star' ? 3 : 6, grow: 0.6, hex: kind === 'coin' ? COLORS.gold : COLORS.pink });
  }

  private place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, turn = 0, sx = 1, sy = 1, sz = 1, tilt = 0): void {
    this.q.setFromEuler(this.e.set(tilt, turn, 0));
    this.m.compose(this.v.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    mesh.setMatrixAt(i, this.m);
  }

  /** Choose the avatar's move from the engine's state: idle, walk or run by speed, in the air, waving when left alone. */
  private moveBody(g: ParkGame, dt: number): void {
    const anim = this.anim;
    if (!anim || this.ended) return;
    const speed = g.speed;
    this.landing += dt;
    if (!g.grounded) {
      if (anim.state !== 'jump') anim.play('jump', { fade: 0.15 });
      return;
    }
    const state = anim.state;
    if (state === 'land' && (this.landing < 0.12 || speed < 0.4)) return; // let a landing show before moving on
    if (state === 'wave' && speed < 0.3) return;
    let want: Move = state === 'run' ? (speed > 2.8 ? 'run' : speed > 0.3 ? 'walk' : 'idle')
      : state === 'walk' ? (speed > 3.6 ? 'run' : speed > 0.2 ? 'walk' : 'idle')
      : speed > 3.6 ? 'run' : speed > 0.35 ? 'walk' : 'idle';
    if (want === 'idle') {
      this.still += dt;
      if (this.still > 3.2 && anim.has('wave')) { want = 'wave'; this.still = -5; }
    } else this.still = 0;
    if (want !== state && !(want === 'idle' && (state === 'wave' || state === 'land'))) anim.play(want);
    // Pace the feet to the ground speed.
    anim.setSpeed('walk', Math.min(1.8, Math.max(0.7, speed / 1.6)));
    anim.setSpeed('run', Math.min(1.5, Math.max(0.8, speed / 5.4)));
  }

  /** Draw the engine's state. `dt` is render time in seconds (look only). */
  draw(g: ParkGame, dt: number): void {
    this.time += dt;
    const t = this.time;
    // The hero: where the engine says, turned smoothly toward its facing.
    const want = Math.atan2(g.fx, g.fz);
    this.yaw += wrap(want - this.yaw) * Math.min(1, dt * 18);
    this.hero.position.set(g.x, g.y, g.z);
    this.hero.rotation.y = this.yaw;
    if (!this.anim) {
      // The stand-in squashes and stretches a little, so it reads alive.
      const s = g.grounded ? 1 + Math.sin(t * 12) * 0.03 * Math.min(1, g.speed / 3) : 1.08;
      this.standIn.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
    }
    const lift = g.y - g.floor;
    this.shadow.position.set(g.x, g.floor + 0.03, g.z);
    this.shadow.scale.setScalar(Math.max(0.45, 1 - lift * 0.22));
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.2, 0.6 - lift * 0.12);
    this.moveBody(g, dt);
    this.anim?.update(dt);

    this.glow.begin();
    // Coins and stars: spinning, bobbing; the ones just taken pop.
    let c = 0, s = 0;
    for (let i = 0; i < g.pickups.length; i++) {
      const p = g.pickups[i];
      if (p.taken) continue;
      const bob = Math.sin(t * 2.6 + i * 0.9) * 0.08;
      if (p.kind === COIN) {
        if (c < 100) this.place(this.coins, c++, p.x, p.y + bob, p.z, t * 3 + i);
        this.glow.add(p.x, p.y + bob, p.z, 1.3, COLORS.gold, 0.32);
      }
      else if (s < 16) {
        // A star keeps its face to the camera and rocks, so it never shows only its edge.
        this.place(this.stars, s++, p.x, p.y + bob * 1.5, p.z, this.camYaw + Math.sin(t * 2.2 + i) * 0.6, 1.15, 1.15, 1.15);
        this.glow.add(p.x, p.y + bob * 1.5, p.z, 2.6 + Math.sin(t * 4 + i) * 0.3, COLORS.star, 0.75);
      }
    }
    this.pops = this.pops.filter((p) => t - p.t < 0.3);
    for (const p of this.pops) {
      const k = (t - p.t) / 0.3, grow = 1 + k * 1.2, y = p.y + k * 0.8;
      if (p.kind === COIN && c < 120) this.place(this.coins, c++, p.x, y, p.z, t * 14, grow * (1 - k), grow, grow);
      else if (p.kind === STAR && s < 24) this.place(this.stars, s++, p.x, y, p.z, t * 10, grow * 1.15, grow * 1.15 * (1 - k * 0.8), grow * 1.15);
    }
    this.coins.count = c; this.stars.count = s;
    this.coins.instanceMatrix.needsUpdate = this.stars.instanceMatrix.needsUpdate = true;

    // The bonus star: it bursts in, spins in a rainbow, and a beam over it shows where it is from anywhere.
    const b = g.bonus >= 0 ? g.bonusSpots[g.bonus] : null;
    if (g.bonus !== this.bonusShown) { this.bonusShown = g.bonus; this.bonusAt = t; }
    this.bonusStar.visible = this.beam.visible = this.ring.visible = !!b;
    if (b) {
      const age = t - this.bonusAt;
      const pop = age < 0.5 ? easeOutBack(age / 0.5) : 1;
      const bob = Math.sin(t * 2) * 0.15;
      this.bonusStar.position.set(b.x, b.y + bob, b.z);
      this.bonusStar.rotation.set(0, this.camYaw + Math.sin(t * 2.4) * 0.7, Math.sin(t * 1.3) * 0.2);
      this.bonusStar.scale.setScalar(2.3 * pop);
      this.hsl.setHSL((t * 0.25) % 1, 1, 0.55);
      this.bonusMat.emissive.copy(this.hsl);
      this.beam.position.set(b.x, b.y - 1.2, b.z);
      this.beam.scale.set(1 + Math.sin(t * 5) * 0.08, Math.min(1, age * 2.5), 1 + Math.sin(t * 5) * 0.08);
      (this.beam.material as THREE.MeshBasicMaterial).color.copy(this.hsl);
      this.ring.position.set(b.x, b.y - 1.36, b.z); // on whatever it floats over
      const rk = (t * 0.8) % 1;
      this.ring.scale.setScalar(1 + rk * 1.6);
      (this.ring.material as THREE.MeshBasicMaterial).opacity = 1 - rk;
      (this.ring.material as THREE.MeshBasicMaterial).color.copy(this.hsl);
      this.glow.add(b.x, b.y + bob, b.z, 4.5 * pop, this.hsl, 0.7);
      if (this.glow.live.length < 240 && Math.floor(t * 20) !== Math.floor((t - dt) * 20)) {
        const a = t * 7;
        this.glow.spawn({ x: b.x + Math.sin(a) * 1.3, y: b.y + bob, z: b.z + Math.cos(a) * 1.3, vy: 1.2, max: 0.9, size: 0.3, grow: -0.5, r: this.hsl.r, g: this.hsl.g, b: this.hsl.b, drag: 1 });
      }
    }

    // Lamps: a halo each, and the warm light moves to the nearest one.
    let near = 0, best = Infinity;
    this.lamps.forEach((l, i) => {
      this.glow.add(l.x, l.y, l.z, 2.0 + Math.sin(t * 3 + i) * 0.1, COLORS.lamp, 0.85);
      const d = (l.x - g.x) * (l.x - g.x) + (l.z - g.z) * (l.z - g.z);
      if (d < best) { best = d; near = i; }
    });
    const lamp = this.lamps[near];
    this.lampLight.position.lerp(this.v.set(lamp.x, lamp.y - 0.4, lamp.z), Math.min(1, dt * 6));
    for (const f of this.flowers) this.glow.add(f.x, f.y, f.z, 0.42, f.c, 0.9);
    // Fireflies.
    for (const f of this.flies) {
      const x = f.x + Math.sin(t * 0.4 + f.p) * 1.4, y = f.y + Math.sin(t * 0.9 + f.p * 2) * 0.35, z = f.z + Math.cos(t * 0.33 + f.p) * 1.4;
      this.glow.add(x, y, z, 0.32, (f.p * 10) % 3 < 1 ? COLORS.cyan : 0xd8ff7a, 0.55 + 0.45 * Math.sin(t * 3 + f.p * 5));
    }
    // The fountain's spray.
    this.spray += dt * 40;
    while (this.spray >= 1) {
      this.spray -= 1;
      const a = g.cosmeticRng() * Math.PI * 2, sp = 1.0 + g.cosmeticRng() * 0.9;
      this.glow.spawn({ x: Math.sin(a) * 0.2, y: PARK.fountain.pillarH + 0.1, z: Math.cos(a) * 0.2, vx: Math.sin(a) * sp, vy: 3.4 + g.cosmeticRng() * 1.2, vz: Math.cos(a) * sp, max: 1.0, size: 0.4, grow: 0.4, r: 0.45, g: 0.9, b: 1, a: 0.85, gravity: 7.5 });
    }
    this.glow.add(0, PARK.fountain.pillarH + 0.2, 0, 2.2, 0x4fd8ff, 0.5);
    this.glow.particles(dt);
    this.glow.end();

    this.aim(g, dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** The camera: behind the engine's heading, smoothed, pulled in rather than through scenery; at the end it swings round to the face. */
  private aim(g: ParkGame, dt: number): void {
    const over = this.ended !== null;
    if (over && this.endYaw === null) {
      // The end shot looks at the face, from the first angle near the front with no block, tree or lamp in between.
      const face = Math.atan2(g.fx, g.fz) + Math.PI;
      this.endYaw = face;
      for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3]) {
        const a = face + turn, dx = -Math.sin(a) * 5.2, dy = 1, dz = -Math.cos(a) * 5.2, len = Math.hypot(dx, dy, dz);
        if (rayDistance(g.x, g.y + 1.5, g.z, dx / len, dy / len, dz / len, len, true) >= len - 0.01) { this.endYaw = a; break; }
      }
    }
    const yawWant = over ? this.endYaw! : Math.atan2(g.viewX, g.viewZ);
    this.camYaw += wrap(yawWant - this.camYaw) * Math.min(1, dt * (over ? 1.6 : 7));
    const k = Math.min(1, dt * 10), ky = Math.min(1, dt * 5);
    // The first frame of a run starts in place rather than flying in.
    if (this.snap) { this.snap = false; this.camX = g.x; this.camY = g.y; this.camZ = g.z; this.camYaw = yawWant; this.camDist = Math.hypot(this.rig.dist, this.rig.height - 1.5); this.lift = 0; }
    this.camX += (g.x - this.camX) * k;
    this.camZ += (g.z - this.camZ) * k;
    this.camY += (g.y - this.camY) * ky;
    this.dip = Math.max(0, this.dip - dt * 1.2);
    const dist = over ? 5.2 : this.rig.dist, height = over ? 2.5 : this.rig.height;
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    // The pivot is the head; the camera sits behind and above it. A block or a pad in the way: it rises over it
    // (a crane), and only pulls in when rising does not clear it, never closer than an arm's length.
    const px = this.camX, py = this.camY + 1.5, pz = this.camZ;
    const ray = (up: number) => {
      const dx = -fx * dist, dy = height + up - 1.5, dz = -fz * dist, len = Math.hypot(dx, dy, dz);
      return { dx: dx / len, dy: dy / len, dz: dz / len, len, hit: rayDistance(px, py, pz, dx / len, dy / len, dz / len, len) };
    };
    const level = ray(0);
    let want = 0;
    if (level.hit < level.len * 0.75) { const up = ray(2.5); want = up.hit >= up.len * 0.75 ? 2.5 : 5; }
    this.lift += (want - this.lift) * Math.min(1, dt * (want > this.lift ? 5 : 1.5));
    const r = ray(this.lift);
    const clear = Math.max(2.2, r.hit - 0.3);
    this.camDist += (clear - this.camDist) * Math.min(1, dt * (clear < this.camDist ? 12 : 3));
    this.camera.position.set(px + r.dx * this.camDist, py + r.dy * this.camDist - this.dip, pz + r.dz * this.camDist);
    const ahead = over ? 0 : this.rig.ahead;
    this.look.set(this.camX + fx * ahead, this.camY + (over ? 1.0 : 1.2) - this.dip * 0.5, this.camZ + fz * ahead);
    this.camera.lookAt(this.look);
  }

  /**
   * Where the bonus star is on screen, for the HUD's pointer: null when there is none or it is in view, else a point
   * on the edge of the box inset by `edge` (CSS pixels: top, right, bottom, left) and the angle toward it.
   */
  pointer(g: ParkGame, width: number, height: number, edge: [number, number, number, number]): { x: number; y: number; angle: number } | null {
    if (g.bonus < 0 || this.ended) return null;
    const b = g.bonusSpots[g.bonus];
    const [top, right, bottom, left] = edge;
    const cx = (left + width - right) / 2, cy = (top + height - bottom) / 2;
    // In the camera's frame: x right, y up, looking down -z.
    const cam = this.v.set(b.x, b.y, b.z).applyMatrix4(this.camera.matrixWorldInverse);
    let dx: number, dy: number;
    if (cam.z < -0.2) {
      const ndc = cam.applyMatrix4(this.camera.projectionMatrix);
      const x = (ndc.x + 1) / 2 * width, y = (1 - ndc.y) / 2 * height;
      if (x >= left && x <= width - right && y >= top && y <= height - bottom) return null;
      dx = x - cx; dy = y - cy;
    } else {
      // Behind: toward its side, and down, the way to turn.
      dx = cam.x; dy = Math.max(-cam.y, Math.abs(cam.x) * 0.5 + 0.5);
    }
    const kx = dx === 0 ? Infinity : ((dx > 0 ? width - right : left) - cx) / dx;
    const ky = dy === 0 ? Infinity : ((dy > 0 ? height - bottom : top) - cy) / dy;
    const k = Math.min(kx, ky);
    return { x: cx + dx * k, y: cy + dy * k, angle: Math.atan2(dy, dx) };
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

/** An angle brought into -π..π. */
function wrap(a: number): number {
  return a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
}
function easeOutBack(x: number): number {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}
