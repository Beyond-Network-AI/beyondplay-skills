// Platformer starter scene: what the player sees. It reads the engine's state
// and draws it; it never decides gameplay. The climber is the player, as their
// own avatar (src/beyondplay-avatar.ts: the look they chose in the app, a
// Beyonder, an ape, a bull, a bear or their own COBI bull), loaded from the
// platform's asset host after the first frame (a stand-in climbs until it
// arrives) and animated through the platform Animator with the avatar's own
// moves: idle, run, jump, fall, land, and victory (or cheer) at the end. The
// look never changes the climb: the engine's hitbox is the same for every avatar.
//
// The look: a dark neon sky, floating platforms with a glowing rim in the colour
// of what they do (cyan stands still, magenta swings, yellow launches, green is
// a checkpoint), gold stars, a synthwave grid far below and fog. Platforms,
// rims, springs, beacons and stars are each one instanced mesh, and every glow
// and particle is one point cloud: about fifteen draw calls before the avatar.
// The chase camera rides behind and above, turns with the course and never
// goes inside a platform (place it in draw(); cameraYaw() tells the shell which
// way is forward on the stick).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Animator } from './beyondplay-anim';
import { DEFAULT_AVATAR, fallbackAvatar, loadAvatar, loadPlayerAvatar, type LoadedAvatar } from './beyondplay-avatar';
import { onAvatarChange, type PlayerAvatar } from './beyondplay-platform';
import { CHECKPOINT, MOVING, SPRING, type ClimbGame, type Platform, type Star } from './game';

// Where no host answers (a local run, the creator's preview), the pink Beyonder,
// built by the avatar kit like every player's look. Published, the platform
// answers player.avatar with the player's own (src/beyondplay.config.ts declares
// every avatar kit).
const LOCAL: PlayerAvatar = { ...DEFAULT_AVATAR, avatarKit: { body: 'beyonder-f', look: 'pink' } };
const AIR = 0.74;        // the engine's time in the air for a jump, so the jump clip lands with the climber
const BEHIND = 8;        // platforms drawn under the one stood on
const AHEAD = 18;        // and above it
const POOL = BEHIND + AHEAD + 2;
const STAR_POOL = 48;
const GLOW_POOL = 360;   // star halos and particles, one draw call

const COLORS = {
  fog: 0x170c3d,
  top: new THREE.Color(0x2c2563), side: new THREE.Color(0x191343), rock: new THREE.Color(0x120d33), tip: new THREE.Color(0x07051a),
  static: new THREE.Color(0x35e8ff), moving: new THREE.Color(0xff4fd8), spring: new THREE.Color(0xffd23a), checkpoint: new THREE.Color(0x3dff9a),
  star: new THREE.Color(0xffd23a), dust: new THREE.Color(0xbfe9ff), fall: new THREE.Color(0xff3d8b), white: new THREE.Color(0xffffff),
};
const rimColor = (p: Platform) => (p.kind === MOVING ? COLORS.moving : p.kind === SPRING ? COLORS.spring : p.kind === CHECKPOINT ? COLORS.checkpoint : COLORS.static);

/** The sky behind everything: dark at the top, a magenta glow rising from the void at the bottom. */
function skyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 512;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#04020f');
  grad.addColorStop(0.42, '#100834');
  grad.addColorStop(0.66, '#1d0d48');
  grad.addColorStop(0.84, '#3e1263');
  grad.addColorStop(1, '#7c1a6c');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The face of a platform: a bright edge, a fainter inner ring and a hex grid, white on black (tinted per platform). */
function faceTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  g.save();
  g.beginPath(); g.arc(S / 2, S / 2, S * 0.47, 0, Math.PI * 2); g.clip();
  g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 2;
  const hex = 22;
  for (let row = -1; row < S / (hex * 0.87) + 1; row++) {
    for (let col = -1; col < S / (hex * 1.5) + 1; col++) {
      const cx = col * hex * 1.5;
      const cy = row * hex * 1.732 + (col % 2 ? hex * 0.866 : 0);
      g.beginPath();
      for (let k = 0; k <= 6; k++) { const a = (k / 6) * Math.PI * 2; g.lineTo(cx + Math.cos(a) * hex * 0.92, cy + Math.sin(a) * hex * 0.92); }
      g.stroke();
    }
  }
  g.restore();
  g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 3;
  g.beginPath(); g.arc(S / 2, S / 2, S * 0.3, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#fff'; g.lineWidth = 9;
  g.beginPath(); g.arc(S / 2, S / 2, S * 0.455, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#fff'; g.fillRect(0, 0, 4, 4); // a solid texel the rim ring samples
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The void far below: magenta grid lines. */
function gridTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#ff3da8';
  g.fillRect(0, 0, 64, 3); g.fillRect(0, 0, 3, 64);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A beam that fades upward, for the checkpoints. */
function beamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0.9)');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft dark disc under the climber. */
function shadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.7)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Paint every vertex of a geometry one colour (for merged geometries drawn with vertex colours). */
function paint(geo: THREE.BufferGeometry, color: (y: number, ny: number) => THREE.Color): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const c = color(pos.getY(i), nrm.getY(i));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  return g;
}

/** A floating island: a flat-topped disc of radius 1 (its top at y = 0) on a rough rock cone. */
function islandGeometry(): THREE.BufferGeometry {
  const slab = paint(new THREE.CylinderGeometry(1, 0.93, 0.42, 28, 1).translate(0, -0.21, 0), (y, ny) => (ny > 0.5 ? COLORS.top : COLORS.side));
  const cone = new THREE.ConeGeometry(0.86, 1.7, 9, 3).rotateX(Math.PI).translate(0, -0.42 - 0.85, 0);
  const p = cone.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // Rough it up, the same every time: a hash of the vertex, not Math.random.
    const k = Math.imul(i * 2654435761, 1597334677) >>> 0;
    const j = ((k & 1023) / 1023 - 0.5) * 0.16;
    if (p.getY(i) > -0.45) continue;
    p.setXYZ(i, p.getX(i) * (1 + j), p.getY(i) + j * 0.5, p.getZ(i) * (1 - j));
  }
  cone.computeVertexNormals();
  const rock = paint(cone, (y) => COLORS.rock.clone().lerp(COLORS.tip, THREE.MathUtils.clamp((-y - 0.5) / 1.6, 0, 1)));
  return mergeGeometries([slab, rock])!;
}

/** The glowing face and rim of a platform, radius 1: a disc with the face texture and a ring on the edge. */
function faceGeometry(): THREE.BufferGeometry {
  const disc = new THREE.CircleGeometry(0.985, 40).rotateX(-Math.PI / 2).translate(0, 0.012, 0);
  const ring = new THREE.TorusGeometry(1, 0.045, 6, 56).rotateX(Math.PI / 2).translate(0, 0.02, 0);
  const uv = ring.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.004, 0.996); // the solid white texel
  return mergeGeometries([disc.toNonIndexed(), ring.toNonIndexed()])!;
}

/** A five-pointed star, about 0.8 m across, standing upright. */
function starGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + Math.PI / 2;
    const r = k % 2 === 0 ? 0.4 : 0.18;
    if (k === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 1 }).center();
}

/** A spring pad, radius about 0.8: a coil and a cap. */
function springGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) parts.push(new THREE.TorusGeometry(0.55, 0.06, 6, 24).rotateX(Math.PI / 2).translate(0, 0.08 + k * 0.13, 0));
  parts.push(new THREE.CylinderGeometry(0.78, 0.78, 0.12, 24).translate(0, 0.42, 0));
  return mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
}

const GLOW_VERTEX = `
attribute float size;
attribute float alpha;
attribute vec3 tint;
uniform float uScale;
varying vec3 vTint;
varying float vAlpha;
void main() {
  vTint = tint;
  vAlpha = alpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * uScale / max(0.2, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FRAGMENT = `
varying vec3 vTint;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.0, 1.0, d);
  gl_FragColor = vec4(vTint, a * a * vAlpha);
}`;

interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; color: THREE.Color; drag: number; fall: number }

export class ClimbScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(64, 1, 0.1, 400);
  private readonly hero = new THREE.Group();     // where the climber is
  private readonly body = new THREE.Group();     // its yaw and squash
  private readonly standIn: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly islands: THREE.InstancedMesh;
  private readonly faces: THREE.InstancedMesh;
  private readonly springs: THREE.InstancedMesh;
  private readonly beams: THREE.InstancedMesh;
  private readonly stars: THREE.InstancedMesh;
  private readonly grid: THREE.Mesh;
  private readonly sky: THREE.Points;
  private readonly glow: THREE.Points;
  private readonly glowGeo = new THREE.BufferGeometry();
  private readonly glowPos = new Float32Array(GLOW_POOL * 3);
  private readonly glowTint = new Float32Array(GLOW_POOL * 3);
  private readonly glowSize = new Float32Array(GLOW_POOL);
  private readonly glowAlpha = new Float32Array(GLOW_POOL);
  private readonly glowMat: THREE.ShaderMaterial;
  private readonly particles: Particle[] = [];
  private readonly course: THREE.InstancedMesh[];
  private readonly glowAttrs: THREE.BufferAttribute[];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly c = new THREE.Color();
  private readonly look = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private readonly want = new THREE.Vector3();
  private rng: () => number = () => 0.5;
  private anim: Animator | null = null;
  private me: LoadedAvatar | null = null;
  private stopChange: (() => void) | null = null;
  private asked = 0;    // tickets, one per look asked for, in the order asked
  private shown = 0;    // the ticket of the look on screen: an older load that finishes later is dropped
  private ended = false; // the run is over: a look that arrives now shows the end pose
  private yaw = 0;      // the camera's heading (0 looks along +Z)
  private camY = 0;     // the height the camera follows, eased
  private camDist = 6.4;
  private facing = 0;   // the climber's heading
  private squash = 0;   // > 0 stretched (a jump), < 0 squashed (a landing)
  private shake = 0;
  private landT = 0;    // seconds the landing pose still shows
  private airT = 0;
  private jumped = false; // in the air from a jump or a spring (else stepped off an edge)
  private fallT = -1;   // seconds since a fall (the climber drops out of sight), -1 when not falling
  private orbit = 0;
  private endT = 0;
  private time = 0;
  private readonly flash = new Map<number, number>(); // platform index to seconds of rim flash left
  private readonly bounce = new Map<number, number>(); // spring index to seconds of squash left
  private wide = false;
  private disposed = false;

  /** `test` keeps the drawing readable for the platform's render check (?bp_test=1); leave it off in play. */
  constructor(canvas: HTMLCanvasElement, test = false) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: test });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = skyTexture();
    this.scene.fog = new THREE.Fog(COLORS.fog, 26, 78);
    this.scene.add(new THREE.HemisphereLight(0xa99cff, 0x1a0b30, 1.5));
    const key = new THREE.DirectionalLight(0xffe9f4, 1.8);
    key.position.set(3, 8, -6); // from behind the camera: the climber's back and the platforms' faces
    const rim = new THREE.DirectionalLight(0x35e8ff, 1.6);
    rim.position.set(-2, 3, 8);  // from ahead: a cyan edge on everything
    this.scene.add(key, rim);

    // Platforms: the island (lit), and its face and rim (glowing, tinted by what the platform does).
    this.islands = new THREE.InstancedMesh(islandGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15, flatShading: true }), POOL);
    const faceMap = faceTexture();
    this.faces = new THREE.InstancedMesh(faceGeometry(), new THREE.MeshBasicMaterial({ map: faceMap, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), POOL);
    this.springs = new THREE.InstancedMesh(springGeometry(), new THREE.MeshStandardMaterial({ color: 0xffd23a, emissive: 0xff9d00, emissiveIntensity: 0.65, roughness: 0.35, metalness: 0.4 }), 8);
    this.beams = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.32, 0.62, 10, 16, 1, true).translate(0, 5, 0),
      new THREE.MeshBasicMaterial({ map: beamTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }),
      8,
    );
    this.stars = new THREE.InstancedMesh(starGeometry(), new THREE.MeshStandardMaterial({ color: 0xffd23a, emissive: 0xffa200, emissiveIntensity: 0.85, roughness: 0.3, metalness: 0.5 }), STAR_POOL);
    for (const mesh of [this.islands, this.faces, this.springs, this.beams, this.stars]) {
      mesh.count = 0;
      mesh.frustumCulled = false; // instances are placed by hand every frame
      mesh.setColorAt(0, COLORS.white);
    }
    this.course = [this.islands, this.faces, this.springs, this.beams];
    this.faces.renderOrder = 2;
    this.beams.renderOrder = 3;

    const gridMap = gridTexture();
    gridMap.repeat.set(240, 240);
    // Far below and outside the fog, so it reads as a long way down; its far lines blur into a glow on the horizon.
    this.grid = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: gridMap, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));

    // Distant stars: a shell of points that travels with the camera.
    const starPos = new Float32Array(600 * 3);
    let h = 7;
    const next = () => { h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x6d2b79f5 | 0; return ((h >>> 0) % 10000) / 10000; };
    for (let i = 0; i < 600; i++) {
      const u = next() * 2 - 1, a = next() * Math.PI * 2, rr = Math.sqrt(1 - u * u);
      starPos[i * 3] = Math.cos(a) * rr * 180; starPos[i * 3 + 1] = Math.abs(u) * 180 - 20; starPos[i * 3 + 2] = Math.sin(a) * rr * 180;
    }
    const skyGeo = new THREE.BufferGeometry();
    skyGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.sky = new THREE.Points(skyGeo, new THREE.PointsMaterial({ color: 0xcfc6ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }));
    this.sky.frustumCulled = false;

    // Every glow (star halos) and every particle: one point cloud, additive.
    this.glowGeo.setAttribute('position', new THREE.BufferAttribute(this.glowPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.glowGeo.setAttribute('tint', new THREE.BufferAttribute(this.glowTint, 3).setUsage(THREE.DynamicDrawUsage));
    this.glowGeo.setAttribute('size', new THREE.BufferAttribute(this.glowSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.glowGeo.setAttribute('alpha', new THREE.BufferAttribute(this.glowAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.glowGeo.setDrawRange(0, 0);
    this.glowAttrs = ['position', 'tint', 'size', 'alpha'].map((name) => this.glowGeo.getAttribute(name) as THREE.BufferAttribute);
    this.glowMat = new THREE.ShaderMaterial({
      vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, uniforms: { uScale: { value: 400 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.glow = new THREE.Points(this.glowGeo, this.glowMat);
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 4;

    // The stand-in climbs until the avatar arrives, so the first frame never waits for the network.
    this.standIn = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 1.0, 6, 12).translate(0, 0.86, 0), new THREE.MeshStandardMaterial({ color: 0xff6fd0, emissive: 0x5a1050, roughness: 0.45 }));
    this.body.add(this.standIn);
    this.hero.add(this.body);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.6, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    this.shadow.renderOrder = 1;
    this.scene.add(this.islands, this.faces, this.springs, this.beams, this.stars, this.grid, this.sky, this.glow, this.hero, this.shadow);
  }

  /** Fit the drawing to the viewport; device pixel ratio capped at 2. */
  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.wide = width > height;
    this.camera.fov = this.wide ? 50 : 64; // a wide screen sees the same climb, not more sky
    this.camera.updateProjectionMatrix();
    const px = height * this.renderer.getPixelRatio();
    this.glowMat.uniforms.uScale.value = px / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
  }

  /** Which way the camera looks across the ground (radians, 0 along +Z): the shell turns the stick by it. */
  cameraYaw(): number { return this.yaw; }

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

  /** Load the player's avatar and its moves. Safe to fail: the stand-in keeps climbing. */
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

  /** Put an avatar on the climber with its own moves: idle, run, jump, fall, land, and victory (or cheer). */
  private async show(next: LoadedAvatar, ticket: number): Promise<void> {
    const clips: Record<string, THREE.AnimationClip> = await next.clips(['idle', 'run', 'jump', 'fall', 'land', 'cheer', 'victory']).catch(() => ({}));
    // A jump clip starts with a crouch and ends with a landing; the engine's jump is already in the air on its first
    // step, so play only the leap: about the middle of the clip (a third of the way in to seven tenths).
    if (clips.jump) {
      const d = clips.jump.duration;
      clips.jump = THREE.AnimationUtils.subclip(clips.jump, 'jump', Math.floor(d * 0.33 * 30), Math.ceil(d * 0.7 * 30), 30);
    }
    // Keep what is on screen when this look is gone, older than the one shown, or has nothing to move with
    // (a newer look still loading replaces it when it arrives).
    if (this.disposed || ticket < this.shown || !clips.idle || !clips.run) { next.kitAvatar?.release(); return; }
    const win = clips.victory ? 'victory' : clips.cheer ? 'cheer' : 'idle';
    const anim = new Animator(next.character.root, clips, {
      idle: { clip: 'idle', fade: 0.15 },
      run: { clip: 'run', fade: 0.12 },
      jump: { clip: clips.jump ? 'jump' : 'idle', loop: false, fade: 0.06, speed: (clips.jump?.duration ?? AIR) / AIR },
      fall: { clip: clips.fall ? 'fall' : clips.jump ? 'jump' : 'idle', fade: 0.2 },
      land: { clip: clips.land ? 'land' : 'idle', loop: false, fade: 0.06, speed: 1.5, then: 'idle' },
      win: { clip: win, fade: 0.3 },
    });
    if (this.ended) { anim.play('win'); anim.update(5); } // straight to the end pose behind the end card
    else anim.play('idle');
    // Swap in one step: nothing renders between taking the old look off and putting the new one on.
    const old = this.me;
    this.anim?.dispose();
    this.body.remove(this.standIn);
    if (old) this.body.remove(old.character.root);
    this.body.add(next.character.root);
    this.anim = anim;
    this.me = next;
    this.shown = ticket;
    old?.kitAvatar?.release();
  }

  /** The particles' and shake's randomness: the engine's cosmetic stream, never the simulation's. */
  useRandom(rng: () => number): void { this.rng = rng; }

  /** A game event to show. */
  event(name: 'jump' | 'land' | 'spring' | 'star' | 'checkpoint' | 'fall' | 'respawn' | 'win' | 'reset', g: ClimbGame, at?: Platform | Star, impact = 0): void {
    const x = g.x, y = g.y, z = g.z;
    switch (name) {
      case 'jump':
        this.squash = 0.16; this.airT = 0; this.jumped = true;
        this.burst(x, y + 0.05, z, COLORS.dust, 6, 1.6, 0.6, 0.35, 0.55);
        this.anim?.play('jump', { restart: true });
        break;
      case 'land': {
        const p = at as Platform;
        const hard = Math.min(1, impact / 14);
        this.squash = -0.1 - 0.16 * hard;
        this.landT = impact > 8 ? 0.2 : 0;
        this.jumped = false;
        this.flash.set(p.i, 0.5);
        this.burst(x, y + 0.05, z, rimColor(p), 6 + Math.round(10 * hard), 2.2 + 2 * hard, 0.5, 0.45, 0.6);
        break;
      }
      case 'spring': {
        const p = at as Platform;
        this.bounce.set(p.i, 0.35);
        this.squash = 0.28; this.jumped = true; this.landT = 0;
        this.burst(p.x, p.y + 0.4, p.z, COLORS.spring, 22, 4.5, 3.5, 0.7, 0.8);
        this.anim?.play('jump', { restart: true });
        break;
      }
      case 'star': {
        const s = at as Star;
        this.burst(s.x, s.y, s.z, COLORS.star, 18, 3.6, 1.5, 0.6, 0.75);
        this.burst(s.x, s.y, s.z, COLORS.white, 6, 1.4, 0.5, 0.4, 1.4);
        break;
      }
      case 'checkpoint': {
        const p = at as Platform;
        this.flash.set(p.i, 1.2);
        this.burst(p.x, p.y + 0.3, p.z, COLORS.checkpoint, 36, 5, 4, 0.9, 0.85);
        break;
      }
      case 'fall':
        this.shake = 0.5;
        this.fallT = 0;
        break;
      case 'respawn': {
        const p = at as Platform;
        this.fallT = -1;
        this.squash = -0.2;
        this.jumped = false;
        this.facing = this.yaw;
        this.burst(p.x, p.y + 0.6, p.z, COLORS.fall, 28, 3.5, 2.5, 0.7, 0.8);
        this.anim?.play('land', { restart: true });
        break;
      }
      case 'win':
        this.ended = true;
        this.orbit = 0; this.endT = 0;
        this.burst(x, y + 1, z, COLORS.star, 40, 5, 5, 1.0, 0.9);
        this.anim?.play('win');
        break;
      case 'reset':
        this.ended = false;
        this.orbit = 0;
        this.fallT = -1;
        this.shake = 0;
        this.flash.clear(); this.bounce.clear();
        this.particles.length = 0;
        this.facing = 0; this.yaw = 0; this.camY = 0; this.camDist = 6.4;
        this.anim?.play('idle');
        break;
    }
  }

  private burst(x: number, y: number, z: number, color: THREE.Color, n: number, speed: number, up: number, life: number, size: number): void {
    for (let k = 0; k < n; k++) {
      if (this.particles.length >= GLOW_POOL - STAR_POOL) this.particles.shift();
      const a = this.rng() * Math.PI * 2;
      const s = speed * (0.35 + this.rng() * 0.65);
      const l = life * (0.6 + this.rng() * 0.6);
      this.particles.push({ x, y, z, vx: Math.cos(a) * s, vy: up * (0.3 + this.rng() * 0.9), vz: Math.sin(a) * s, life: l, max: l, size: size * (0.6 + this.rng() * 0.6), color, drag: 2.2, fall: 6 });
    }
  }

  private place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, yaw = 0, sx = 1, sy = 1, sz = 1, tilt = 0): void {
    this.e.set(tilt, yaw, 0);
    this.q.setFromEuler(this.e);
    this.m.compose(this.v.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    mesh.setMatrixAt(i, this.m);
  }

  /** The nearest point along the camera's line from `from` to `to` where it would enter a platform (0 to 1), or 1. */
  private blocked(g: ClimbGame, from: THREE.Vector3, to: THREE.Vector3): number {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    let best = 1;
    const lo = Math.max(0, g.on - BEHIND), hi = Math.min(g.platforms.length - 1, g.on + AHEAD);
    for (let i = lo; i <= hi; i++) {
      const p = g.platforms[i];
      const r = p.r + 0.25, top = p.y + 0.25, bottom = p.y - 2.3;
      const fx = from.x - p.x, fz = from.z - p.z;
      // A platform the line starts inside (the climber passing up through one) does not block it.
      if (fx * fx + fz * fz < r * r && from.y < top && from.y > bottom) continue;
      // Enter through the top or the bottom cap.
      if (Math.abs(dy) > 1e-6) {
        for (let c = 0; c < 2; c++) {
          const t = ((c === 0 ? top : bottom) - from.y) / dy;
          if (t <= 0 || t >= best) continue;
          const cx = fx + dx * t, cz = fz + dz * t;
          if (cx * cx + cz * cz <= r * r) best = t;
        }
      }
      // Enter through the side.
      const a = dx * dx + dz * dz;
      if (a < 1e-9) continue;
      const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - r * r;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t <= 0 || t >= best) continue;
      const y = from.y + dy * t;
      if (y <= top && y >= bottom) best = t;
    }
    return best;
  }

  /** Draw the engine's state. `dt` is render time in seconds (look only). */
  draw(g: ClimbGame, dt: number): void {
    this.time += dt;
    const k = (rate: number) => 1 - Math.exp(-rate * dt); // frame-rate independent easing

    // ── the climber ──────────────────────────────────────────────────────────
    const speed = Math.sqrt(g.vx * g.vx + g.vz * g.vz);
    if (speed > 0.6 && g.respawn === 0 && !this.ended) {
      const want = Math.atan2(g.vx, g.vz);
      let d = want - this.facing;
      d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
      this.facing += d * k(14);
    }
    if (this.ended) {
      // Turn to face the camera for the finish.
      let d = this.yaw + Math.PI + this.orbit - this.facing;
      d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
      this.facing += d * k(6);
    }
    let heroY = g.y;
    if (this.fallT >= 0) { this.fallT += dt; heroY = g.y - 4 * this.fallT * this.fallT; } // keeps dropping out of sight
    this.hero.position.set(g.x, heroY, g.z);
    this.hero.visible = this.fallT < 0 || this.fallT < 0.6;
    this.squash *= Math.exp(-9 * dt);
    const sq = this.squash;
    this.body.rotation.y = this.facing;
    this.body.scale.set(1 - sq * 0.6, 1 + sq, 1 - sq * 0.6);
    if (g.grounded) this.airT = 0; else this.airT += dt;
    if (this.landT > 0) this.landT -= dt;
    if (!this.anim) this.standIn.rotation.x = g.grounded ? 0 : THREE.MathUtils.clamp(-g.vy * 0.03, -0.3, 0.3);

    if (this.anim) {
      let want: string;
      if (this.ended) want = 'win';
      else if (g.respawn > 0) want = 'fall';
      else if (!g.grounded) {
        // A jump holds its leap until a long way down; stepping off an edge falls (after a moment of coyote time).
        if (this.jumped) want = g.vy < -9 || this.anim.state === 'fall' ? 'fall' : 'jump';
        else want = this.airT > 0.1 ? 'fall' : this.anim.state ?? 'idle';
      }
      else if (this.landT > 0 && speed < 1.2) want = 'land';
      else if (this.anim.state === 'land' && speed < 1.2) want = 'land';
      else want = speed > 0.8 ? 'run' : 'idle';
      if (want !== this.anim.state) this.anim.play(want);
      if (this.anim.state === 'run') this.anim.setSpeed('run', THREE.MathUtils.clamp(speed / 5.2, 0.7, 1.35));
      this.anim.update(dt);
    }

    // The shadow on the highest platform under the climber.
    let under: Platform | null = null;
    const lo = Math.max(0, g.on - BEHIND), hi = Math.min(g.platforms.length - 1, g.on + AHEAD);
    for (let i = lo; i <= hi; i++) {
      const p = g.platforms[i];
      if (p.y > g.y + 0.01) continue;
      const ox = g.x - p.x, oz = g.z - p.z;
      if (ox * ox + oz * oz > (p.r + 0.2) * (p.r + 0.2)) continue;
      if (!under || p.y > under.y) under = p;
    }
    this.shadow.visible = !!under && this.fallT < 0;
    if (under) {
      this.shadow.position.set(g.x, under.y + 0.03, g.z);
      this.shadow.scale.setScalar(Math.max(0.35, 1 - (g.y - under.y) * 0.18));
    }

    // ── the course ───────────────────────────────────────────────────────────
    let n = 0, sp = 0, bm = 0;
    for (let i = lo; i <= hi; i++) {
      const p = g.platforms[i];
      this.place(this.islands, n, p.x, p.y, p.z, i * 0.7, p.r, 1, p.r);
      this.place(this.faces, n, p.x, p.y, p.z, 0, p.r, 1, p.r);
      const f = this.flash.get(i) ?? 0;
      this.c.copy(rimColor(p)).multiplyScalar(0.85 + f * 1.4 + (p.kind === MOVING ? 0.12 * Math.sin(this.time * 6 + i) : 0));
      this.faces.setColorAt(n, this.c);
      n++;
      if (f > 0) { const left = f - dt; if (left > 0) this.flash.set(i, left); else this.flash.delete(i); }
      if (p.kind === SPRING && sp < 8) {
        const b = this.bounce.get(i) ?? 0;
        if (b > 0) { const left = b - dt; if (left > 0) this.bounce.set(i, left); else this.bounce.delete(i); }
        const squeeze = b > 0 ? 1 + Math.sin((0.35 - b) * 28) * b * 1.6 : 1 + Math.sin(this.time * 5 + i) * 0.05;
        this.place(this.springs, sp++, p.x, p.y, p.z, this.time * 0.8, 1, Math.max(0.4, squeeze), 1);
      }
      if (p.kind === CHECKPOINT && bm < 8) {
        const reached = i <= g.checkpoint;
        this.place(this.beams, bm, p.x, p.y, p.z, 0, 1, 1, 1);
        this.c.copy(COLORS.checkpoint).multiplyScalar(reached ? 0.18 : 0.5 + 0.12 * Math.sin(this.time * 4));
        this.beams.setColorAt(bm++, this.c);
      }
    }
    this.islands.count = n; this.faces.count = n; this.springs.count = sp; this.beams.count = bm;
    for (const mesh of this.course) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // Stars, and a halo behind each in the glow cloud.
    let st = 0, gl = 0;
    for (const s of g.starList) {
      if (s.taken || s.from < g.on - 4 || s.from > g.on + AHEAD) continue;
      if (st >= STAR_POOL) break;
      const bob = Math.sin(this.time * 2.4 + s.from) * 0.12;
      this.place(this.stars, st++, s.x, s.y + bob, s.z, this.time * 2.2 + s.from, 1, 1, 1);
      const o = gl * 3;
      this.glowPos[o] = s.x; this.glowPos[o + 1] = s.y + bob; this.glowPos[o + 2] = s.z;
      this.glowTint[o] = 1; this.glowTint[o + 1] = 0.72; this.glowTint[o + 2] = 0.2;
      this.glowSize[gl] = 2.2; this.glowAlpha[gl] = 0.55 + 0.15 * Math.sin(this.time * 5 + s.from);
      gl++;
    }
    this.stars.count = st;
    this.stars.instanceMatrix.needsUpdate = true;

    // Particles: drift, slow, fall, fade.
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag - p.fall * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (gl >= GLOW_POOL) continue;
      const o = gl * 3, f = p.life / p.max;
      this.glowPos[o] = p.x; this.glowPos[o + 1] = p.y; this.glowPos[o + 2] = p.z;
      this.glowTint[o] = p.color.r; this.glowTint[o + 1] = p.color.g; this.glowTint[o + 2] = p.color.b;
      this.glowSize[gl] = p.size * (0.4 + 0.6 * f); this.glowAlpha[gl] = Math.min(1, f * 1.6);
      gl++;
    }
    this.glowGeo.setDrawRange(0, gl);
    for (const attr of this.glowAttrs) attr.needsUpdate = true;

    // ── the camera ───────────────────────────────────────────────────────────
    // Behind the climber along the course (from the platform stood on to the next), above, looking a little ahead
    // and up toward the next platform. It eases, and it pulls in rather than pass through a platform.
    const here = g.platforms[g.on];
    const ahead = g.platforms[Math.min(g.platforms.length - 1, g.on + 1)];
    if (this.ended) { this.endT += dt; this.orbit += (2.5 + this.endT * 0.12 - this.orbit) * k(2.2); }
    else {
      // From where the platform stood on is now to where the next one is now: a swinging platform stays in view.
      const want = Math.atan2(ahead.x - here.x, ahead.z - here.z);
      let d = want - this.yaw;
      d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
      this.yaw += d * k(g.respawn > 0 ? 8 : 2.2);
    }
    // Follow the climber up and down, but not down a fall: the camera waits at the edge and watches them drop.
    const floor = g.groundY - 2.5;
    const followY = g.respawn > 0 ? Math.max(this.camY, floor) : Math.max(g.y, floor);
    this.camY += (followY - this.camY) * k(g.grounded ? 7 : 4.5);
    const yaw = this.yaw + this.orbit;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const lift = THREE.MathUtils.clamp((ahead.y - here.y) * 0.3, 0, 1.4);
    // At the finish the camera comes down and round to the front, low, with the climber under the end card.
    const back = this.ended ? 5.2 : this.wide ? 6.0 : 6.6;
    const up = this.ended ? 1.6 : this.wide ? 2.9 : 3.4;
    this.focus.set(g.x, this.camY + 1.45, g.z);
    this.want.set(g.x - fx * back, this.camY + up, g.z - fz * back);
    const t = this.blocked(g, this.focus, this.want);
    const full = this.focus.distanceTo(this.want);
    const dist = Math.max(1.2, t * full - (t < 1 ? 0.35 : 0));
    this.camDist = dist < this.camDist ? dist : this.camDist + (dist - this.camDist) * k(3);
    this.camera.position.copy(this.want).sub(this.focus).multiplyScalar(this.camDist / full).add(this.focus);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const a = this.shake * 0.5;
      this.camera.position.x += (this.rng() - 0.5) * a; this.camera.position.y += (this.rng() - 0.5) * a; this.camera.position.z += (this.rng() - 0.5) * a;
    }
    if (this.ended) {
      // The climber low on a tall screen, under the end card; on the left of a wide one, beside it.
      const side = this.wide ? THREE.MathUtils.clamp((this.endT - 0.9) * 2, 0, 1) * 2.4 : 0;
      this.look.set(g.x - fz * side, this.camY + (this.wide ? 1.25 : 2.4), g.z + fx * side);
    }
    else this.look.set(g.x + fx * 2.2, this.camY + 1.2 + lift, g.z + fz * 2.2);
    this.camera.lookAt(this.look);

    // The void far below and the sky's stars travel with the climb.
    this.grid.position.set(Math.round(g.x / 20) * 20, this.camY - 48, Math.round(g.z / 20) * 20);
    this.sky.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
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
