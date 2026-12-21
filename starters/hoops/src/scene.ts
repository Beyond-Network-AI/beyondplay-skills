// Street Hoops starter scene: what the player sees. It reads the engine's state
// and draws it; it never decides gameplay. The shooter is the player, as their
// own avatar (src/beyondplay-avatar.ts: the look they chose in the app, a
// Beyonder, an ape, a bull, a bear or their own COBI bull), loaded from the
// platform's asset host after the first frame (a stand-in shoots until it
// arrives) and animated through the platform Animator with the shared moves:
// idle, the jump shot (jump), a clap or a cheer on a make, victory at the end.
// The look never changes a shot: the engine's ball and hoop are the same for
// every avatar.
//
// The look: a street court at night, a deep dark base with neon accents (cyan
// lines, a pink glow, the lit orange rim), soft additive glows in place of a
// bloom pass, blob shadows in place of shadow maps. About 25 draw calls for the
// world, the rest of the budget for the avatar.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Animator } from './beyondplay-anim';
import { DEFAULT_AVATAR, fallbackAvatar, loadAvatar, loadPlayerAvatar, type LoadedAvatar } from './beyondplay-avatar';
import { onAvatarChange, type PlayerAvatar } from './beyondplay-platform';
import {
  arcPoint, depthOf, BALL_R, DEAD_STEPS, BOARD_BOTTOM, BOARD_GAP, BOARD_TOP, BOARD_W, FLIGHT_T, NET_DEPTH, RELEASE, RIM_R, RIM_Y, TUBE_R, WINDUP,
  type Ball, type HoopsGame, type Make,
} from './game';

// Where no host answers (a local run, the creator's preview), the pink Beyonder,
// built by the avatar kit like every player's look. Published, the platform
// answers player.avatar with the player's own (src/beyondplay.config.ts declares
// every avatar kit).
const LOCAL: PlayerAvatar = { ...DEFAULT_AVATAR, avatarKit: { body: 'beyonder-f', look: 'pink' } };
const SHOT = 0.95; // seconds the jump shot plays for, whatever the clip's own length

const COLORS = {
  sky: ['#04030c', '#0d0826', '#2a0f4a', '#4a1650'],
  fog: 0x150a2c,
  asphalt: '#15131f',
  line: '#4ff3ff',
  paint: 'rgba(255, 46, 140, 0.16)',
  cyan: 0x46f0ff,
  pink: 0xff2e8c,
  orange: 0xff7a1a,
  warm: 0xffd9a0,
  metal: 0x2b2942,
  building: 0x171230,
};
const PREVIEW = 22;   // dots in the trajectory hint
const HINT = 0.8;     // how much of the flight the hint shows: up, over the top and most of the way down
// The camera, per screen shape: behind the shooter and a little over their right shoulder (x, in engine metres), so
// the shot's arc and its path on the floor show beside them rather than behind them; the point it looks at; its
// vertical field of view. Both follow the hoop sideways.
const VIEW = {
  portrait: { x: 1.1, y: 3.3, z: -5.4, lookY: 2.2, lookZ: 4.4, fov: 60 },
  landscape: { x: 1.3, y: 3.0, z: -6.0, lookY: 2.0, lookZ: 4.6, fov: 48 },
};
const TRAIL = 12;     // glows behind the ball in flight
const BURST = 48;     // sparks on a make

/** engine x (the shooter's right, the right of the screen) to three.js x: the camera looks along +z, where +x is on the left. */
const wx = (x: number) => -x;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}
function texture(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The night sky: one vertical gradient behind everything, a purple haze over the city. */
function skyTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(4, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, COLORS.sky[0]);
  grad.addColorStop(0.4, COLORS.sky[1]);
  grad.addColorStop(0.62, COLORS.sky[2]);
  grad.addColorStop(0.72, COLORS.sky[3]);
  grad.addColorStop(1, COLORS.sky[1]);
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  return texture(c);
}

// The court patch: 26 m wide, 30 m deep, centred 4 m in front of the shooter.
const COURT_W = 26;
const COURT_D = 30;
const COURT_Z = 4;

/** Asphalt and glowing court lines: a key, a free-throw circle and the three-point arc around a basket behind the spots. */
function courtTexture(): THREE.CanvasTexture {
  const S = 1024;
  const [c, g] = canvas(S, S);
  g.fillStyle = COLORS.asphalt; g.fillRect(0, 0, S, S);
  // Grain, the same every time: a few shades, many specks of each.
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  for (const shade of ['rgba(48, 44, 66, 0.6)', 'rgba(12, 10, 20, 0.6)', 'rgba(64, 52, 84, 0.45)']) {
    g.fillStyle = shade;
    for (let i = 0; i < 1600; i++) g.fillRect(rnd() * S, rnd() * S, 2, 2);
  }
  // Metres to pixels. The plane lies with the canvas's top row at its near edge (behind the shooter).
  const px = (x: number) => ((x + COURT_W / 2) / COURT_W) * S;
  const pz = (z: number) => ((z - (COURT_Z - COURT_D / 2)) / COURT_D) * S;
  const m = S / COURT_W;
  const basket = 9.4;
  const base = 10.8;
  // The painted key.
  g.fillStyle = COLORS.paint;
  g.fillRect(px(-2.45), pz(4.9), 4.9 * m, (base - 4.9) * (S / COURT_D));
  // Neon paint: each line stroked wide and faint, then narrow and bright (a glow without a blur pass).
  const neon = (color: string, path: () => void) => {
    g.strokeStyle = color;
    for (const [w, a] of [[16, 0.12], [8, 0.3], [3.5, 1]]) { g.lineWidth = w; g.globalAlpha = a; g.beginPath(); path(); g.stroke(); }
    g.globalAlpha = 1;
  };
  neon(COLORS.line, () => {
    g.rect(px(-2.45), pz(4.9), 4.9 * m, (base - 4.9) * (S / COURT_D));
    g.moveTo(px(1.8), pz(4.9)); g.ellipse(px(0), pz(4.9), 1.8 * m, 1.8 * (S / COURT_D), 0, 0, Math.PI * 2);
    // The arc, straight near the baseline.
    g.moveTo(px(-6.6), pz(base)); g.lineTo(px(-6.6), pz(basket - 1.4));
    for (let a = -1.36; a <= 1.36; a += 0.02) g.lineTo(px(Math.sin(a) * 6.75), pz(basket - Math.cos(a) * 6.75));
    g.lineTo(px(6.6), pz(base));
    // The spot the shooter stands on.
    g.moveTo(px(0.75), pz(0)); g.ellipse(px(0), pz(0), 0.75 * m, 0.75 * (S / COURT_D), 0, 0, Math.PI * 2);
  });
  // Baseline and sidelines.
  neon('#ff4fa3', () => { g.moveTo(px(-8), pz(-6)); g.lineTo(px(-8), pz(base)); g.lineTo(px(8), pz(base)); g.lineTo(px(8), pz(-6)); });
  const t = texture(c);
  t.anisotropy = 8;
  return t;
}

/** Chain-link fence: diamonds on nothing. */
function fenceTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  g.strokeStyle = 'rgba(190, 200, 255, 0.9)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 64); g.moveTo(64, 0); g.lineTo(0, 64); g.stroke();
  const t = texture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Lit windows for the towers: neon and warm, some dark, always the same. */
function windowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 128);
  g.fillStyle = '#000'; g.fillRect(0, 0, 64, 128);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
    const n = Math.imul(x * 31 + y * 17 + 7, 2654435761) >>> 27;
    if (n < 21) continue;
    g.fillStyle = n % 7 === 0 ? '#ff4fa0' : n % 5 === 0 ? '#46f0ff' : '#ffcf8a';
    g.globalAlpha = 0.45 + (n % 4) * 0.15;
    g.fillRect(x * 8 + 2, y * 8 + 2, 4, 5);
  }
  const t = texture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  return t;
}

/** Four neon signs side by side (each 128 x 128): a ball, a crown, a bolt and a ring. */
function signTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 128);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const tube = (color: string, draw: () => void) => {
    g.strokeStyle = color; g.shadowColor = color; g.shadowBlur = 16; g.lineWidth = 7;
    g.beginPath(); draw(); g.stroke();
    g.shadowBlur = 0; g.strokeStyle = '#ffffff'; g.lineWidth = 2.5; g.beginPath(); draw(); g.stroke();
  };
  tube('#ff7a1a', () => { g.arc(64, 64, 40, 0, Math.PI * 2); g.moveTo(24, 64); g.lineTo(104, 64); g.moveTo(64, 24); g.lineTo(64, 104); g.moveTo(36, 36); g.quadraticCurveTo(58, 64, 36, 92); g.moveTo(92, 36); g.quadraticCurveTo(70, 64, 92, 92); });
  tube('#ff2e8c', () => { g.moveTo(152, 96); g.lineTo(144, 40); g.lineTo(172, 66); g.lineTo(192, 32); g.lineTo(212, 66); g.lineTo(240, 40); g.lineTo(232, 96); g.closePath(); });
  tube('#46f0ff', () => { g.moveTo(330, 22); g.lineTo(296, 70); g.lineTo(324, 70); g.lineTo(306, 108); g.lineTo(350, 54); g.lineTo(320, 54); g.closePath(); });
  tube('#b98cff', () => { g.arc(448, 64, 40, 0, Math.PI * 2); g.moveTo(488, 64); g.arc(448, 64, 22, 0, Math.PI * 2); });
  return texture(c);
}

/** A soft round glow: white in the middle, nothing at the edge. */
function glowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return texture(c);
}

/** The ball: orange leather, black seams. */
function ballTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 128);
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#f0782a'); grad.addColorStop(0.5, '#e8641c'); grad.addColorStop(1, '#c74e12');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 1400; i++) { g.fillStyle = 'rgba(90, 30, 0, 0.25)'; g.fillRect((i * 97) % 256, (i * 57) % 128, 1, 1); }
  g.strokeStyle = '#1a0d06'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(0, 64); g.lineTo(256, 64); g.stroke();
  for (const x of [0, 128, 256]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
  for (const x0 of [64, 192]) {
    g.beginPath();
    for (let y = 0; y <= 128; y += 4) g.lineTo(x0 + Math.sin((y / 128) * Math.PI) * 30 * (x0 === 64 ? 1 : -1), y);
    g.stroke();
  }
  return texture(c);
}

/** The net: a diamond mesh of white cord. */
function netTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  g.strokeStyle = '#ffffff'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 64); g.moveTo(64, 0); g.lineTo(0, 64); g.stroke();
  const t = texture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 2);
  return t;
}

/** A canvas for the points that rise off a make. */
function popupCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] { return canvas(256, 128); }

/** A plane of `w` by `h` metres whose UVs repeat a texture once a metre. */
function tiledPlane(w: number, h: number): THREE.PlaneGeometry {
  const p = new THREE.PlaneGeometry(w, h);
  const uv = p.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * 1.6, uv.getY(i) * h * 1.6);
  return p;
}

/** A neon tube between two points (a thin box), for the board's frame. */
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(r, r, len);
  const m = new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0));
  g.applyMatrix4(m);
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

/** Tint every vertex of a geometry (for meshes that merge several colours under one material). */
function tint(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; size: number }

export class StreetScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(62, 1, 0.1, 160);
  private readonly player = new THREE.Group();
  private readonly standIn: THREE.Mesh;
  private readonly hoop = new THREE.Group();
  private readonly rimMat: THREE.MeshStandardMaterial;
  private readonly frameMat: THREE.MeshBasicMaterial;
  private readonly net: THREE.Mesh;
  private readonly netBase: Float32Array;
  private readonly hoopLight: THREE.PointLight;
  private readonly balls: THREE.InstancedMesh;
  private readonly shadows: THREE.InstancedMesh;
  private readonly glows: THREE.InstancedMesh;
  private readonly rings: THREE.InstancedMesh;
  private readonly trail: THREE.InstancedMesh;
  private readonly preview: THREE.InstancedMesh;
  private readonly previewFloor: THREE.InstancedMesh;
  private readonly sparks: THREE.InstancedMesh;
  private readonly wave: THREE.Mesh;
  private readonly popup: THREE.Sprite;
  private readonly popupCtx: CanvasRenderingContext2D;
  private readonly popupMap: THREE.CanvasTexture;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly hand = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly camAt = new THREE.Vector3(wx(VIEW.portrait.x), VIEW.portrait.y, VIEW.portrait.z);
  private readonly lookAt = new THREE.Vector3(wx(VIEW.portrait.x * 0.25), VIEW.portrait.lookY, VIEW.portrait.lookZ);
  private readonly arc = { x: 0, y: 0, z: 0 };
  private readonly trailPts = new Float32Array(TRAIL * 3);
  private trailN = 0;
  private trailOf: Ball | null = null;
  private readonly spin = new WeakMap<Ball, number>();
  private readonly spark: Spark[] = Array.from({ length: BURST }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, size: 0 }));
  private readonly sparkColor = new THREE.Color();
  private anim: Animator | null = null;
  private me: LoadedAvatar | null = null;
  private stopChange: (() => void) | null = null;
  private asked = 0;    // tickets, one per look asked for, in the order asked
  private shown = 0;    // the ticket of the look on screen: an older load that finishes later is dropped
  private ended = false; // the run is over: a look that arrives now shows the end pose
  private yaw = 0;
  private portrait = true;
  private baseFov = VIEW.portrait.fov;
  private time = 0;
  private ripple = 9;   // seconds since the net last moved
  private rippleAmp = 0;
  private flash = 0;    // the rim's glow after a make or a clang
  private boardFlash = 0;
  private ringPulse = 0;
  private waveT = 9;
  private popupT = 9;
  private shake = 0;
  private readyT = 9;   // seconds since the ball came back into the hands
  private cheerIn = -1; // seconds until the clap or cheer after a make
  private cheer: 'clap' | 'cheer' = 'clap';
  private rnd = 0x2545f491;
  private disposed = false;

  /** `test` keeps the drawing readable for the platform's render check (?bp_test=1); leave it off in play. */
  constructor(canvasEl: HTMLCanvasElement, test = false) {
    this.renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: test });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = this.scene;
    scene.background = skyTexture();
    scene.fog = new THREE.Fog(COLORS.fog, 22, 60);

    // Light: a cool sky, a key from behind the shooter, a pink edge from the city, the hoop's own glow.
    scene.add(new THREE.HemisphereLight(0x8f86ff, 0x1a1030, 1.5));
    const key = new THREE.DirectionalLight(0xd8e4ff, 1.9);
    key.position.set(2.5, 7, -6);
    const edge = new THREE.DirectionalLight(0xff4fa0, 1.6);
    edge.position.set(-5, 4, 10);
    scene.add(key, edge);
    this.hoopLight = new THREE.PointLight(0x7ff6ff, 14, 9, 1.6);
    scene.add(this.hoopLight);

    const glowMap = glowTexture();

    // The court, and plain ground around it.
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0c0a16, roughness: 1 }));
    ground.position.set(0, -0.01, 20);
    const courtMap = courtTexture();
    const court = new THREE.Mesh(
      new THREE.PlaneGeometry(COURT_W, COURT_D).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: courtMap, emissiveMap: courtMap, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.82, metalness: 0.05 }),
    );
    court.position.set(0, 0, COURT_Z);
    scene.add(ground, court);

    // The fence around the court: one mesh of chain link, one of posts and rails (with the lamp poles).
    const fenceH = 3.6;
    const back = tiledPlane(19, fenceH).translate(0, fenceH / 2, 11.8);
    const left = tiledPlane(16, fenceH).rotateY(Math.PI / 2).translate(9.5, fenceH / 2, 3.8);
    const right = tiledPlane(16, fenceH).rotateY(-Math.PI / 2).translate(-9.5, fenceH / 2, 3.8);
    const fence = new THREE.Mesh(mergeGeometries([back, left, right])!, new THREE.MeshBasicMaterial({ map: fenceTexture(), color: 0x6c6fb0, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide }));
    const posts: THREE.BufferGeometry[] = [];
    for (let x = -9.5; x <= 9.51; x += 2.375) posts.push(new THREE.CylinderGeometry(0.05, 0.05, fenceH + 0.1, 6).translate(x, (fenceH + 0.1) / 2, 11.8));
    for (let z = -4.2; z < 11.8; z += 2.5) for (const x of [-9.5, 9.5]) posts.push(new THREE.CylinderGeometry(0.05, 0.05, fenceH + 0.1, 6).translate(x, (fenceH + 0.1) / 2, z));
    posts.push(new THREE.BoxGeometry(19, 0.06, 0.06).translate(0, fenceH, 11.8));
    for (const x of [-9.5, 9.5]) posts.push(new THREE.BoxGeometry(0.06, 0.06, 16).translate(x, fenceH, 3.8));
    // Street lamps over the court's corners.
    const lamps: [number, number][] = [[-8.6, 1.5], [8.6, 1.5], [-8.6, 10.6], [8.6, 10.6]];
    const heads: THREE.BufferGeometry[] = [];
    for (const [x, z] of lamps) {
      posts.push(new THREE.CylinderGeometry(0.08, 0.11, 6.2, 8).translate(x, 3.1, z));
      posts.push(new THREE.BoxGeometry(0.9, 0.08, 0.12).translate(x - Math.sign(x) * 0.42, 6.15, z));
      heads.push(new THREE.BoxGeometry(0.5, 0.1, 0.3).translate(x - Math.sign(x) * 0.75, 6.08, z));
    }
    const metal = new THREE.MeshStandardMaterial({ color: COLORS.metal, roughness: 0.45, metalness: 0.6 });
    const frame = new THREE.Mesh(mergeGeometries(posts)!, metal);
    const lampHeads = new THREE.Mesh(mergeGeometries(heads)!, new THREE.MeshBasicMaterial({ color: COLORS.warm }));
    scene.add(fence, frame, lampHeads);

    // The city: towers with lit windows behind the fence, neon signs on their fronts, stars over them.
    const towers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: COLORS.building, emissive: 0xffffff, emissiveMap: windowTexture(), emissiveIntensity: 0.5, roughness: 0.9 }), 22);
    let k = 0;
    for (let i = 0; i < 22; i++) {
      const n = Math.imul(i * 7919 + 13, 2654435761) >>> 0;
      const x = -34 + i * 3.3 + ((n >>> 8) % 100) / 60;
      const z = 18 + ((n >>> 4) % 12);
      const h = 7 + ((n >>> 12) % 100) / 6;
      this.place(towers, k++, x, 0, z, 0, 2.6 + ((n >>> 20) % 10) / 6, h, 4);
    }
    towers.instanceMatrix.needsUpdate = true;
    const signs: THREE.BufferGeometry[] = [];
    const signAt: [number, number, number, number, number][] = [[-7.5, 8.5, 17.2, 2.8, 0], [6.8, 10.2, 18.6, 3, 1], [14, 6.5, 19.5, 2.6, 2], [-15, 11, 22, 3.4, 3], [0.6, 13.5, 26, 3.2, 3]];
    for (const [x, y, z, size, which] of signAt) {
      const p = new THREE.PlaneGeometry(size, size).rotateY(Math.PI).translate(x, y, z);
      const uv = p.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (which + uv.getX(i)) / 4);
      signs.push(p);
    }
    const signMesh = new THREE.Mesh(mergeGeometries(signs)!, new THREE.MeshBasicMaterial({ map: signTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(180 * 3);
    for (let i = 0; i < 180; i++) {
      const n = Math.imul(i * 2654435761 + 97, 40503) >>> 0;
      starPos[i * 3] = ((n % 1000) / 1000 - 0.5) * 160;
      starPos[i * 3 + 1] = 22 + (((n >>> 10) % 1000) / 1000) * 50;
      starPos[i * 3 + 2] = 40 + (((n >>> 20) % 100) / 100) * 30;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xcfd6ff, size: 0.35, fog: false, transparent: true, opacity: 0.8 }));
    scene.add(towers, signMesh, stars);

    // The hoop: pole and arm, the glass board in a neon frame, the lit rim, the net. It moves as one.
    const boardZ = RIM_R + BOARD_GAP;
    const poleZ = boardZ + 1.1;
    const steel = mergeGeometries([
      new THREE.BoxGeometry(0.16, 3.6, 0.16).translate(0, 1.8, poleZ),
      new THREE.BoxGeometry(0.1, 0.1, poleZ - boardZ).translate(0, 3.45, (poleZ + boardZ) / 2 + 0.05),
      new THREE.BoxGeometry(0.1, 0.1, poleZ - boardZ).rotateX(-0.5).translate(0, 3.05, (poleZ + boardZ) / 2 + 0.05),
      new THREE.BoxGeometry(0.7, 0.14, 0.9).translate(0, 0.07, poleZ),
    ])!;
    const pole = new THREE.Mesh(steel, metal);
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD_W, BOARD_TOP - BOARD_BOTTOM, 0.04).translate(0, (BOARD_TOP + BOARD_BOTTOM) / 2, boardZ + 0.02),
      new THREE.MeshStandardMaterial({ color: 0x163a5a, emissive: 0x0b2a48, transparent: true, opacity: 0.6, roughness: 0.15, metalness: 0.4, depthWrite: false }),
    );
    const L = -BOARD_W / 2, R = BOARD_W / 2, B = BOARD_BOTTOM, T = BOARD_TOP, Z = boardZ - 0.005;
    const V = (x: number, y: number, z = Z) => new THREE.Vector3(x, y, z);
    const sq = { l: -0.3, r: 0.3, b: RIM_Y + 0.08, t: RIM_Y + 0.53 };
    this.frameMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const neon = new THREE.Mesh(mergeGeometries([
      tint(tube(V(L, B), V(R, B), 0.05), COLORS.cyan), tint(tube(V(L, T), V(R, T), 0.05), COLORS.cyan),
      tint(tube(V(L, B), V(L, T), 0.05), COLORS.cyan), tint(tube(V(R, B), V(R, T), 0.05), COLORS.cyan),
      tint(tube(V(sq.l, sq.b), V(sq.r, sq.b), 0.035), 0xffffff), tint(tube(V(sq.l, sq.t), V(sq.r, sq.t), 0.035), 0xffffff),
      tint(tube(V(sq.l, sq.b), V(sq.l, sq.t), 0.035), 0xffffff), tint(tube(V(sq.r, sq.b), V(sq.r, sq.t), 0.035), 0xffffff),
      tint(new THREE.BoxGeometry(0.17, 0.5, 0.03).translate(0, 0.55, poleZ - 0.09), COLORS.pink),
      tint(new THREE.BoxGeometry(0.72, 0.04, 0.92).translate(0, 0.15, poleZ), COLORS.pink),
    ])!, this.frameMat);
    this.rimMat = new THREE.MeshStandardMaterial({ color: COLORS.orange, emissive: COLORS.orange, emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.5 });
    const rim = new THREE.Mesh(mergeGeometries([
      new THREE.TorusGeometry(RIM_R, TUBE_R * 1.2, 8, 36).rotateX(Math.PI / 2).translate(0, RIM_Y, 0),
      new THREE.BoxGeometry(0.16, 0.04, BOARD_GAP + 0.02).translate(0, RIM_Y - 0.01, RIM_R + BOARD_GAP / 2),
    ])!, this.rimMat);
    const netGeo = new THREE.CylinderGeometry(RIM_R * 0.98, 0.15, NET_DEPTH, 16, 4, true).translate(0, RIM_Y - NET_DEPTH / 2 - 0.01, 0);
    this.netBase = new Float32Array(netGeo.attributes.position.array as Float32Array);
    this.net = new THREE.Mesh(netGeo, new THREE.MeshBasicMaterial({ map: netTexture(), color: 0xf2f4ff, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide }));
    this.hoop.add(pole, glass, neon, rim, this.net);
    scene.add(this.hoop);

    // Glows (one draw for all of them): the lamps, the board's halo, the rim's, the spot under the hoop.
    this.glows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowMap, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), 8);
    this.glows.frustumCulled = false;
    for (let i = 0; i < lamps.length; i++) {
      const [x, z] = lamps[i];
      this.place(this.glows, i, x - Math.sign(x) * 0.75, 5.95, z, Math.PI, 2.6, 2.6, 1);
      this.glows.setColorAt(i, new THREE.Color(0xffb870).multiplyScalar(0.55));
    }
    this.glows.setColorAt(4, new THREE.Color(COLORS.cyan).multiplyScalar(0.55)); // the board's halo
    this.glows.setColorAt(5, new THREE.Color(COLORS.orange).multiplyScalar(0.7)); // the rim's
    this.glows.setColorAt(6, new THREE.Color(COLORS.pink).multiplyScalar(0.6));   // the floor under the hoop
    this.glows.setColorAt(7, new THREE.Color(COLORS.cyan).multiplyScalar(0.35));  // the shooter's spot
    this.glows.renderOrder = 2;
    // Rings on the floor: under the hoop (it shows where the hoop is) and under the shooter.
    this.rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.62, 0.72, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }), 2);
    this.rings.setColorAt(0, new THREE.Color(COLORS.pink));
    this.rings.setColorAt(1, new THREE.Color(COLORS.cyan).multiplyScalar(0.6));
    this.rings.frustumCulled = false;
    scene.add(this.glows, this.rings);

    // Balls: the one in the hands and up to three on court, one draw; their shadows, another.
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(BALL_R, 24, 16), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.55, metalness: 0, emissive: 0xff5a10, emissiveIntensity: 0.22 }), 4);
    this.balls.frustumCulled = false;
    this.shadows = new THREE.InstancedMesh(new THREE.CircleGeometry(BALL_R * 1.15, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }), 4);
    this.shadows.frustumCulled = false;
    // The trail behind a ball in flight, the trajectory hint, the sparks of a make.
    this.trail = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowMap, color: 0xff8a3a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), TRAIL);
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 3;
    this.preview = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }), PREVIEW);
    this.preview.frustumCulled = false;
    this.preview.renderOrder = 4;
    // The hint's shadow on the court: from behind, the arc stands almost upright, and the floor shows how deep it goes.
    this.previewFloor = new THREE.InstancedMesh(new THREE.CircleGeometry(0.085, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffc65a, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }), PREVIEW);
    this.previewFloor.frustumCulled = false;
    this.previewFloor.renderOrder = 4;
    this.sparks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowMap, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), BURST);
    for (let i = 0; i < BURST; i++) this.sparks.setColorAt(i, new THREE.Color(0xffffff));
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 5;
    this.sparks.count = 0;
    this.wave = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: COLORS.cyan, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.wave.visible = false;
    const [pc, pctx] = popupCanvas();
    this.popupCtx = pctx;
    this.popupMap = texture(pc);
    this.popup = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.popupMap, transparent: true, depthWrite: false, depthTest: false, fog: false }));
    this.popup.scale.set(1.2, 0.6, 1);
    this.popup.visible = false;
    this.popup.renderOrder = 6;
    scene.add(this.balls, this.shadows, this.trail, this.preview, this.previewFloor, this.sparks, this.wave, this.popup);

    // The stand-in shoots until the avatar arrives, so the first frame never waits for the network.
    this.standIn = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 1.0, 6, 12).translate(0, 0.86, 0), new THREE.MeshStandardMaterial({ color: 0xff5fa8, roughness: 0.5, emissive: 0x401030 }));
    this.player.add(this.standIn);
    const playerShadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
    playerShadow.position.y = 0.012;
    scene.add(this.player, playerShadow);
  }

  /** Fit the drawing to the viewport; device pixel ratio capped at 2. */
  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.portrait = width < height;
    // A taller screen starts from a wider lens; draw() widens it further when the shooter and the hoop need it.
    this.baseFov = this.portrait ? Math.min(70, VIEW.portrait.fov + 10 * (height / width - 2)) : VIEW.landscape.fov;
    this.camera.fov = this.baseFov;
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

  /** Load the player's avatar and its moves. Safe to fail: the stand-in keeps shooting. */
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

  /** Put an avatar on the court with the shooter's moves, by their shared names: idle, jump (the shot), clap and
   *  cheer (a make), victory (the end). Every body plays them in its own style. */
  private async show(next: LoadedAvatar, ticket: number): Promise<void> {
    const clips = await next.clips(['idle', 'jump', 'clap', 'cheer', 'victory']).catch(() => ({} as Record<string, THREE.AnimationClip>));
    // Keep what is on screen when this look is gone, older than the one shown, or has nothing to stand with
    // (a newer look still loading replaces it when it arrives).
    if (this.disposed || ticket < this.shown || !clips.idle) { next.kitAvatar?.release(); return; }
    const anim = new Animator(next.character.root, clips, {
      idle: { clip: 'idle' },
      shoot: { clip: 'jump', loop: false, fade: 0.08, speed: (clips.jump?.duration ?? SHOT) / SHOT, then: 'idle' },
      clap: { clip: 'clap', loop: false, fade: 0.15, then: 'idle' },
      cheer: { clip: 'cheer', loop: false, fade: 0.15, then: 'idle' },
      win: { clip: clips.victory ? 'victory' : 'cheer' },
    });
    if (this.ended) { anim.play('win'); anim.update(2); } // straight to the end pose behind the end card
    else anim.play('idle');
    // Swap in one step: nothing renders between taking the old look off and putting the new one on.
    const old = this.me;
    this.anim?.dispose();
    this.player.remove(this.standIn);
    if (old) this.player.remove(old.character.root);
    this.player.add(next.character.root);
    this.anim = anim;
    this.me = next;
    this.shown = ticket;
    old?.kitAvatar?.release();
  }

  private random(): number {
    this.rnd = (Math.imul(this.rnd, 1664525) + 1013904223) >>> 0;
    return this.rnd / 4294967296;
  }

  /** A game event to show: the shot's jump, a clang on the rim or the board (with how hard), the next ball in the
   *  hands, the hoop moving, the end of the run, a new run. */
  event(name: 'shoot' | 'rim' | 'board' | 'ready' | 'move' | 'win' | 'reset', strength = 1): void {
    switch (name) {
      case 'shoot': this.cheerIn = -1; this.anim?.play('shoot', { restart: true }); break;
      case 'rim':
        this.flash = Math.max(this.flash, Math.min(1, strength / 4));
        this.ripple = 0; this.rippleAmp = Math.min(0.35, strength * 0.06);
        this.shake = Math.max(this.shake, Math.min(0.5, strength * 0.08));
        break;
      case 'board': this.boardFlash = Math.min(1, strength / 5); break;
      case 'ready': this.readyT = 0; break;
      case 'move': this.ringPulse = 1; this.boardFlash = 1; break;
      case 'win': this.ended = true; this.cheerIn = -1; this.anim?.play('win'); break;
      case 'reset':
        this.ended = false; this.cheerIn = -1; this.anim?.play('idle');
        this.sparks.count = 0; this.popupT = 9; this.waveT = 9; this.trailN = 0;
        break;
    }
  }

  /** A make: the net snaps, sparks fly, the points rise off the rim, and the shooter claps (a swish: cheers). */
  made(g: HoopsGame, make: Make): void {
    const x = wx(g.hx), z = g.hz;
    this.ripple = 0; this.rippleAmp = make.swish ? 0.55 : 0.4;
    this.flash = 1; this.ringPulse = 1;
    this.shake = Math.max(this.shake, make.swish ? 0.55 : 0.3);
    const n = make.swish ? BURST : 30;
    const palette = [COLORS.cyan, COLORS.pink, COLORS.orange, 0xffffff];
    for (let i = 0; i < n; i++) {
      const p = this.spark[i];
      const a = this.random() * Math.PI * 2;
      const sp = 1.2 + this.random() * (make.swish ? 3.4 : 2.4);
      p.x = x; p.y = RIM_Y - 0.1; p.z = z;
      p.vx = Math.cos(a) * sp; p.vz = Math.sin(a) * sp * 0.6; p.vy = 1 + this.random() * 3.2;
      p.life = 0.55 + this.random() * 0.5;
      p.size = 0.16 + this.random() * 0.18;
      this.sparks.setColorAt(i, this.sparkColor.set(palette[i % palette.length]));
    }
    this.sparks.count = n;
    if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true;
    if (make.swish) { this.waveT = 0; this.wave.position.set(x, RIM_Y - 0.02, z); }
    // The points, drawn once on the popup's canvas.
    const ctx = this.popupCtx;
    ctx.clearRect(0, 0, 256, 128);
    ctx.font = '800 92px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const color = make.mult > 1 ? '#ff4fa3' : make.swish ? '#ffe14d' : '#ffffff';
    ctx.lineJoin = 'round'; ctx.lineWidth = 16; ctx.strokeStyle = '#120626';
    ctx.strokeText(`+${make.points}`, 128, 66);
    ctx.shadowColor = color; ctx.shadowBlur = 16; ctx.fillStyle = color;
    ctx.fillText(`+${make.points}`, 128, 66);
    ctx.shadowBlur = 0;
    this.popupMap.needsUpdate = true;
    this.popupT = 0;
    this.popup.position.set(x, BOARD_TOP + 0.3, z);
    // The clap or cheer lands a moment after the net, unless the next shot starts first.
    this.cheer = make.swish || make.multUp ? 'cheer' : 'clap';
    this.cheerIn = 0.12;
  }

  private place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, turn = 0, sx = 1, sy = 1, sz = 1): void {
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
    this.m.compose(this.v.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    mesh.setMatrixAt(i, this.m);
  }

  /** Where the ball sits in the hands: the avatar's right hand, or a spot by the stand-in's side. */
  private handSpot(out: THREE.Vector3): THREE.Vector3 {
    const kit = this.me?.kitAvatar;
    if (kit) {
      try {
        return kit.point('rightHand').getWorldPosition(out);
      } catch { /* a body without the point: the spot below */ }
    }
    return out.set(wx(0.3), 1.05, 0.3);
  }

  /** Draw the engine's state. `dt` is render time in seconds (look only). */
  draw(g: HoopsGame, dt: number): void {
    this.time += dt;
    const hx = wx(g.hx), hz = g.hz;

    // The shooter turns toward the shot: the aimed spot while aiming, else the hoop.
    const aimD = depthOf(g.power);
    const tx = g.aiming ? wx(g.aim * aimD) : hx;
    const tz = g.aiming ? aimD : hz;
    const yaw = Math.atan2(tx, tz);
    this.yaw += (yaw - this.yaw) * Math.min(1, dt * 10);
    this.player.rotation.y = this.yaw;
    if (this.cheerIn >= 0 && (this.cheerIn -= dt) < 0 && g.shooter !== 'windup' && !this.ended) this.anim?.play(this.cheer, { restart: true });
    this.anim?.update(dt);

    // The hoop and everything that rides with it.
    this.hoop.position.set(hx, 0, hz);
    this.hoopLight.position.set(hx, RIM_Y + 0.6, hz - 0.8);
    this.flash = Math.max(0, this.flash - dt * 2.2);
    this.boardFlash = Math.max(0, this.boardFlash - dt * 3);
    this.ringPulse = Math.max(0, this.ringPulse - dt * 1.6);
    this.rimMat.emissiveIntensity = 0.9 + this.flash * 2.2;
    this.frameMat.color.setScalar(1 + this.boardFlash * 0.8);
    this.hoopLight.intensity = 14 + this.flash * 30;
    const boardZ = hz + RIM_R + BOARD_GAP;
    this.place(this.glows, 4, hx, (BOARD_TOP + BOARD_BOTTOM) / 2, boardZ + 0.12, Math.PI, 3.4 + this.boardFlash, 2.3 + this.boardFlash * 0.6, 1);
    this.place(this.glows, 5, hx, RIM_Y, hz - 0.05, Math.PI, 1.2 + this.flash * 1.4, 0.7 + this.flash * 0.9, 1);
    this.q.setFromAxisAngle(this.v.set(1, 0, 0), -Math.PI / 2);
    const disc = 2.4 + this.ringPulse * 1.2;
    this.m.compose(this.v.set(hx, 0.02, hz), this.q, this.s.set(disc, disc, 1));
    this.glows.setMatrixAt(6, this.m);
    this.m.compose(this.v.set(0, 0.02, 0), this.q, this.s.set(1.8, 1.8, 1));
    this.glows.setMatrixAt(7, this.m);
    this.glows.instanceMatrix.needsUpdate = true;
    const ring = 1 + this.ringPulse * 0.6 + Math.sin(this.time * 3) * 0.03;
    this.place(this.rings, 0, hx, 0.025, hz, 0, ring, 1, ring);
    this.place(this.rings, 1, 0, 0.025, 0, 0, 0.85, 1, 0.85);
    this.rings.instanceMatrix.needsUpdate = true;

    // The net: a ripple that runs down it and dies away.
    this.ripple += dt;
    const pos = this.net.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    if (this.ripple < 1.4) {
      const decay = Math.exp(-this.ripple * 3.2) * this.rippleAmp;
      for (let i = 0; i < pos.count; i++) {
        const bx = this.netBase[i * 3], by = this.netBase[i * 3 + 1], bz = this.netBase[i * 3 + 2];
        const level = (RIM_Y - by) / NET_DEPTH;
        const wave = Math.sin(this.ripple * 26 - level * 5) * decay * level;
        arr[i * 3] = bx * (1 + wave * 0.5);
        arr[i * 3 + 1] = by - Math.abs(wave) * 0.12 * level;
        arr[i * 3 + 2] = bz * (1 + wave * 0.5) + decay * level * 0.08;
      }
      pos.needsUpdate = true;
    } else if (this.rippleAmp !== 0) {
      arr.set(this.netBase);
      pos.needsUpdate = true;
      this.rippleAmp = 0;
    }

    // Balls: the one in the hands, then the engine's.
    this.readyT += dt;
    let n = 0;
    let shadowN = 0;
    if (g.shooter === 'ready' || g.shooter === 'windup') {
      this.handSpot(this.hand);
      let size = Math.min(1, 0.35 + this.readyT * 5);
      if (g.shooter === 'windup') {
        // Up from the hands to the release over the head, faster and faster.
        const u = 1 - g.shooterT / WINDUP;
        const e = u * u;
        this.hand.lerp(this.v.set(wx(RELEASE.x), RELEASE.y, RELEASE.z), e);
        size = 1;
      }
      this.q.identity();
      this.m.compose(this.hand, this.q, this.s.setScalar(size));
      this.balls.setMatrixAt(n++, this.m);
      this.place(this.shadows, shadowN++, this.hand.x, 0.015, this.hand.z, 0, 0.8, 1, 0.8);
    }
    let live: Ball | null = null;
    for (const b of g.balls) {
      if (b.live) live = b;
      const turn = (this.spin.get(b) ?? 0) - dt * 14;
      this.spin.set(b, turn);
      this.q.setFromAxisAngle(this.v.set(1, 0, 0), turn);
      // A finished ball shrinks away in its last quarter second on court.
      const size = b.live ? 1 : Math.min(1, (DEAD_STEPS - (b.age - b.done)) / 30);
      this.m.compose(this.look.set(wx(b.x), b.y, b.z), this.q, this.s.setScalar(size));
      this.balls.setMatrixAt(n++, this.m);
      const lift = Math.max(0.35, 1 - b.y * 0.18);
      this.place(this.shadows, shadowN++, wx(b.x), 0.015, b.z, 0, lift, 1, lift);
    }
    this.balls.count = n;
    this.balls.instanceMatrix.needsUpdate = true;
    this.shadows.count = shadowN;
    this.shadows.instanceMatrix.needsUpdate = true;

    // The trail: where the ball in flight has been, a glow that shrinks behind it.
    if (live !== this.trailOf) { this.trailOf = live; this.trailN = 0; }
    if (live) {
      this.trailPts.copyWithin(3, 0, (TRAIL - 1) * 3);
      this.trailPts[0] = wx(live.x); this.trailPts[1] = live.y; this.trailPts[2] = live.z;
      this.trailN = Math.min(TRAIL, this.trailN + 1);
    } else this.trailN = Math.max(0, this.trailN - 1);
    for (let i = 0; i < this.trailN; i++) {
      const f = 1 - i / TRAIL;
      this.place(this.trail, i, this.trailPts[i * 3], this.trailPts[i * 3 + 1], this.trailPts[i * 3 + 2], Math.PI, 0.42 * f, 0.42 * f, 1);
    }
    this.trail.count = this.trailN;
    this.trail.instanceMatrix.needsUpdate = true;

    // The trajectory hint: most of the arc the aim and power give (no assist), from the release over the head,
    // fading toward its end. It breathes softly while nobody is aiming and lights up under the thumb.
    let shown = 0;
    if (g.shooter === 'ready' && g.phase === 'playing') {
      const idle = !g.aiming;
      const pulse = idle ? 0.5 + Math.sin(this.time * 4) * 0.2 : 1;
      for (let i = 0; i < PREVIEW; i++) {
        const t = ((i + 1) / PREVIEW) * FLIGHT_T * HINT;
        arcPoint(g.aim, g.power, t, this.arc);
        const f = (1.3 - (i / PREVIEW) * 0.85) * pulse * Math.min(1, this.readyT * 4);
        this.place(this.preview, shown, wx(this.arc.x), this.arc.y, this.arc.z, 0, f, f, f);
        this.place(this.previewFloor, shown++, wx(this.arc.x), 0.03, this.arc.z, 0, f, 1, f);
      }
    }
    this.preview.count = shown;
    this.preview.instanceMatrix.needsUpdate = true;
    this.previewFloor.count = shown;
    this.previewFloor.instanceMatrix.needsUpdate = true;

    // Sparks, the swish's ring, the points.
    let alive = 0;
    for (let i = 0; i < this.sparks.count; i++) {
      const p = this.spark[i];
      p.life -= dt;
      p.vy -= 6 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const s = Math.max(0, p.life) * p.size * 2.2;
      this.place(this.sparks, i, p.x, p.y, p.z, Math.PI, s, s, 1);
      if (p.life > 0) alive++;
    }
    if (alive === 0) this.sparks.count = 0;
    this.sparks.instanceMatrix.needsUpdate = true;
    this.waveT += dt;
    this.wave.visible = this.waveT < 0.6;
    if (this.wave.visible) {
      this.wave.scale.setScalar(0.3 + this.waveT * 3.4);
      (this.wave.material as THREE.MeshBasicMaterial).opacity = 1 - this.waveT / 0.6;
    }
    this.popupT += dt;
    this.popup.visible = this.popupT < 1;
    if (this.popup.visible) {
      this.popup.position.y = BOARD_TOP + 0.3 + this.popupT * 0.6;
      const grow = Math.min(1, this.popupT * 8) * (1 + Math.max(0, 0.25 - this.popupT) * 1.2);
      this.popup.scale.set(1.5 * grow, 0.75 * grow, 1);
      this.popup.material.opacity = this.popupT < 0.6 ? 1 : 1 - (this.popupT - 0.6) / 0.4;
    }

    // The camera: behind the shooter and a little above, turned halfway between the shooter and the hoop, and its
    // lens widened when the two would not both fit (a hoop far to one side on a narrow screen).
    const view = this.portrait ? VIEW.portrait : VIEW.landscape;
    const cx = wx(view.x + g.hx * 0.15);
    const toShooter = Math.atan2(-cx, -view.z);
    const toHoop = Math.atan2(hx - cx, hz - view.z);
    const mid = (toShooter + toHoop) / 2;
    const half = Math.abs(toHoop - toShooter) / 2 + 0.14; // and room for the body and the board
    const needFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) / this.camera.aspect));
    const fov = Math.min(78, Math.max(this.baseFov, needFov));
    if (Math.abs(fov - this.camera.fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 3);
      this.camera.updateProjectionMatrix();
    }
    const reach = view.lookZ - view.z + (hz - 5.5) * 0.4;
    this.camAt.lerp(this.v.set(cx, view.y, view.z), Math.min(1, dt * 3));
    this.lookAt.lerp(this.v.set(cx + Math.sin(mid) * reach, view.lookY, view.z + Math.cos(mid) * reach), Math.min(1, dt * 3));
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const sh = this.shake * this.shake * 0.12;
    this.camera.position.set(this.camAt.x + Math.sin(this.time * 61) * sh, this.camAt.y + Math.sin(this.time * 47) * sh, this.camAt.z);
    this.camera.lookAt(this.lookAt);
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
