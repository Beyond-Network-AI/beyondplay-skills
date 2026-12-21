// Dance Off starter scene: what the player sees. It reads the engine's state
// and draws it; it never decides gameplay. The dancer is the player, as their
// own avatar (src/beyondplay-avatar.ts: the look they chose in the app, a
// Beyonder, an ape, a bull, a bear or their own COBI bull), loaded from the
// platform's asset host after the first frame (a stand-in grooves until it
// arrives) and animated through the platform Animator with the kit's dances:
// hip-hop while a combo holds, samba from ten, the slide from twenty, YMCA
// from thirty, a backflip every fifty, a stumble on a miss, victory at the end.
// The look never changes the run: the engine's notes and windows are the same
// for every avatar.
//
// The stage: a neon club. Four lit lanes run from the stage to the hit line in
// front of the camera; the notes ride them toward the line. Everything that
// pulses (the beams, the LED wall, the floor tiles, the stage rim) reads the
// engine's beat, so it pulses with the music the shell keeps in time.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Animator, loadClips } from './beyondplay-anim';
import { DEFAULT_AVATAR, fallbackAvatar, loadAvatar, loadPlayerAvatar, type LoadedAvatar } from './beyondplay-avatar';
import { onAvatarChange, type PlayerAvatar } from './beyondplay-platform';
import { BEAT, DT, GOOD, LANES, MISS, OPEN, PERFECT, type DanceGame, type Judgement } from './game';

const LANE_W = 1.05;
const HIGHWAY = 7.2;               // metres from where a note appears to the hit line
const HIT_Z = 0;
const ROAD_W = LANES * LANE_W;
const STAGE_Z = -HIGHWAY - 2.3;    // the stage's centre, just past the far end of the lanes
const STAGE_R = 2.6;
const STAGE_H = 0.55;
const STAR = 1.5;                  // the dancer is drawn larger than life: the star of the show
const DANCER_Z = STAGE_Z + 0.5;
const PAST = 0.35;                 // seconds a missed note keeps sliding past the line before it goes
// Where no host answers (a local run, the creator's preview), the pink Beyonder, built by the avatar kit like every
// player's look. Published, the platform answers player.avatar with the player's own (src/beyondplay.config.ts
// declares every avatar kit).
const LOCAL: PlayerAvatar = { ...DEFAULT_AVATAR, avatarKit: { body: 'beyonder-f', look: 'pink' } };

/** One neon colour per lane, left to right, and the way each lane's arrow points (left, down, up, right). */
export const LANE_COLORS = ['#ff3fd8', '#2fe7ff', '#9dff3a', '#ffb62e'];
const ARROW_TURN = [Math.PI / 2, Math.PI, 0, -Math.PI / 2];
const LANE_RGB = LANE_COLORS.map((c) => new THREE.Color(c));
const WHITE = new THREE.Color(0xffffff);
const laneX = (lane: number) => (lane - (LANES - 1) / 2) * LANE_W;

/** The dances by combo, the kit's retargeted ones; 'idle' grooves when there is no combo. */
const DANCES = [
  { from: 30, state: 'ymca' },
  { from: 20, state: 'slide' },
  { from: 10, state: 'samba' },
  { from: 1, state: 'hiphop' },
];
const danceFor = (combo: number) => DANCES.find((d) => combo >= d.from)?.state ?? 'idle';

function canvasTexture(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** An arrow pointing up (the texture's top is away from the camera once laid on the floor). */
function arrowPath(g: CanvasRenderingContext2D, s: number): void {
  const c = s / 2;
  g.beginPath();
  g.moveTo(c, s * 0.16);
  g.lineTo(s * 0.82, s * 0.52);
  g.lineTo(s * 0.63, s * 0.52);
  g.lineTo(s * 0.63, s * 0.84);
  g.lineTo(s * 0.37, s * 0.84);
  g.lineTo(s * 0.37, s * 0.52);
  g.lineTo(s * 0.18, s * 0.52);
  g.closePath();
}

/** A note: a tinted tile with a bright arrow (white parts take the lane's colour in full). */
function noteTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (g) => {
    roundRect(g, 8, 8, 112, 112, 26);
    g.fillStyle = 'rgba(255,255,255,0.34)'; g.fill();
    g.lineWidth = 7; g.strokeStyle = '#ffffff'; g.stroke();
    arrowPath(g, 128);
    g.lineJoin = 'round'; g.lineWidth = 10; g.strokeStyle = 'rgba(20,0,30,0.85)'; g.stroke();
    g.fillStyle = '#ffffff'; g.fill();
  });
}

/** A receptor on the hit line: the outline of a note. */
function receptorTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (g) => {
    roundRect(g, 9, 9, 110, 110, 26);
    g.lineWidth = 6; g.strokeStyle = '#ffffff'; g.stroke();
    arrowPath(g, 128);
    g.lineJoin = 'round'; g.lineWidth = 5; g.stroke();
  });
}

/** A soft round glow (halos, sparks). */
function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.25, 'rgba(255,255,255,0.75)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  });
}

/** Bright at the bottom edge, gone at the top: lane beams and light cones. */
function fadeTexture(): THREE.CanvasTexture {
  return canvasTexture(4, 128, (g) => {
    const r = g.createLinearGradient(0, 128, 0, 0);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 4, 128);
  });
}

/** The lanes: dark glass with thin separators and two bright rails, fading out toward the stage. */
function highwayTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 512, (g) => {
    g.fillStyle = 'rgba(10,4,26,0.86)'; g.fillRect(0, 0, 256, 512);
    const px = (x: number) => ((x + ROAD_W / 2 + 0.15) / (ROAD_W + 0.3)) * 256;
    for (let i = 0; i < LANES; i++) {
      const l = px(laneX(i) - LANE_W / 2 + 0.04), r = px(laneX(i) + LANE_W / 2 - 0.04);
      const grad = g.createLinearGradient(l, 0, r, 0);
      grad.addColorStop(0, `${LANE_COLORS[i]}22`); grad.addColorStop(0.5, `${LANE_COLORS[i]}0a`); grad.addColorStop(1, `${LANE_COLORS[i]}22`);
      g.fillStyle = grad; g.fillRect(l, 0, r - l, 512);
    }
    g.fillStyle = 'rgba(255,255,255,0.16)';
    for (let i = 1; i < LANES; i++) g.fillRect(px(laneX(i) - LANE_W / 2) - 1, 0, 2, 512);
    g.fillStyle = '#ff3fd8'; g.fillRect(px(-ROAD_W / 2) - 3, 0, 6, 512);
    g.fillStyle = '#2fe7ff'; g.fillRect(px(ROAD_W / 2) - 3, 0, 6, 512);
    // fade toward the far end (the top of the texture)
    g.globalCompositeOperation = 'destination-out';
    const fade = g.createLinearGradient(0, 0, 0, 160);
    fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fade; g.fillRect(0, 0, 256, 160);
  });
}

/** The club floor: a dark grid of fine neon lines. */
function floorTexture(): THREE.CanvasTexture {
  const t = canvasTexture(128, 128, (g) => {
    g.fillStyle = '#000000'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(150, 70, 255, 0.55)'; g.lineWidth = 2;
    g.strokeRect(1, 1, 126, 126);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** The night behind the club: one vertical gradient. */
function skyTexture(): THREE.CanvasTexture {
  return canvasTexture(4, 256, (g) => {
    const r = g.createLinearGradient(0, 0, 0, 256);
    r.addColorStop(0, '#05010f');
    r.addColorStop(0.55, '#1a0638');
    r.addColorStop(0.8, '#2b0a4a');
    r.addColorStop(1, '#12031f');
    g.fillStyle = r; g.fillRect(0, 0, 4, 256);
  });
}

/** The stage top: a glowing ring and spokes around the dance spot. */
function stageTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (g) => {
    g.fillStyle = '#16072b'; g.fillRect(0, 0, 256, 256);
    const c = 128;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      g.strokeStyle = k % 2 ? 'rgba(47,231,255,0.35)' : 'rgba(255,63,216,0.35)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(c + Math.cos(a) * 40, c + Math.sin(a) * 40); g.lineTo(c + Math.cos(a) * 120, c + Math.sin(a) * 120); g.stroke();
    }
    g.lineWidth = 8; g.strokeStyle = '#ff3fd8'; g.beginPath(); g.arc(c, c, 122, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 4; g.strokeStyle = '#2fe7ff'; g.beginPath(); g.arc(c, c, 40, 0, Math.PI * 2); g.stroke();
  });
}

/** A speaker front: two cones. */
function speakerTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 256, (g) => {
    g.fillStyle = '#0d0a14'; g.fillRect(0, 0, 128, 256);
    for (const [y, r] of [[78, 46], [190, 34]] as const) {
      g.fillStyle = '#1d1828'; g.beginPath(); g.arc(64, y, r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#ff3fd8'; g.lineWidth = 4; g.beginPath(); g.arc(64, y, r, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#2a2238'; g.beginPath(); g.arc(64, y, r * 0.35, 0, Math.PI * 2); g.fill();
    }
  });
}

const WORDS = ['PERFECT', 'GOOD', 'MISS'];
const WORD_COLORS = [['#ffffff', '#2fe7ff'], ['#eaffd0', '#9dff3a'], ['#ffd0d0', '#ff3a5c']];
/** The three judgements, one per row, drawn again once the game's font has loaded. */
function paintWords(g: CanvasRenderingContext2D): void {
  g.clearRect(0, 0, 512, 384);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = "italic 900 84px Geist, system-ui, -apple-system, sans-serif";
  WORDS.forEach((w, i) => {
    const y = i * 128 + 64;
    g.shadowColor = WORD_COLORS[i][1]; g.shadowBlur = 22;
    g.lineWidth = 10; g.strokeStyle = 'rgba(16,0,32,0.9)'; g.strokeText(w, 256, y);
    g.fillStyle = WORD_COLORS[i][0]; g.fillText(w, 256, y);
    g.shadowBlur = 0;
  });
}

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geometry, material, count);
  m.count = 0;
  m.frustumCulled = false; // instances are placed by hand every frame
  for (let i = 0; i < count; i++) m.setColorAt(i, new THREE.Color(0xffffff));
  return m;
}

const additive = (map: THREE.Texture | null, opacity = 1): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ map, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; color: THREE.Color }

export class DanceScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 120);
  private readonly dancer = new THREE.Group();
  private readonly standIn: THREE.Mesh;
  private readonly notes: THREE.InstancedMesh;
  private readonly halos: THREE.InstancedMesh;
  private readonly links: THREE.InstancedMesh;
  private readonly beatLines: THREE.InstancedMesh;
  private readonly receptors: THREE.InstancedMesh;
  private readonly laneBeams: THREE.InstancedMesh;
  private readonly sparks: THREE.InstancedMesh;
  private readonly rings: THREE.InstancedMesh;
  private readonly wall: THREE.InstancedMesh;
  private readonly lightBeams: THREE.InstancedMesh;
  private readonly tiles: THREE.InstancedMesh;
  private readonly speakers: THREE.InstancedMesh;
  private readonly hitGlow: THREE.Mesh;
  private readonly word: THREE.Mesh;
  private readonly wordMap: THREE.CanvasTexture;
  private readonly stageTop: THREE.Mesh;
  private readonly ball: THREE.Mesh;
  private readonly pinkLight = new THREE.PointLight(0xff3fd8, 30, 14, 1.6);
  private readonly blueLight = new THREE.PointLight(0x2fe7ff, 30, 14, 1.6);
  private readonly spot = new THREE.SpotLight(0xfff0fa, 20, 18, 0.4, 0.6, 1.2);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly c = new THREE.Color();
  private readonly c2 = new THREE.Color();
  private readonly e = new THREE.Euler();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  private readonly turn = new THREE.Quaternion();
  private readonly laneFlash = [0, 0, 0, 0];   // a lane beam's brightness, 1 on a tap
  private readonly laneHit = [0, 0, 0, 0];     // a receptor's pop, 1 on a hit
  private readonly laneGlow = [0, 0, 0, 0];    // a lane's beam after a hit, fading slower than the pop
  private readonly laneMiss = [0, 0, 0, 0];    // a receptor's red, 1 on a miss or a stray
  private readonly laneScreenX = [0, 0, 0, 0]; // the lanes' centres on the hit line, in CSS pixels (input)
  private readonly sparkList: Spark[] = [];
  private readonly ringList: { lane: number; life: number; color: THREE.Color }[] = [];
  private wordKind = -1;
  private wordLife = 0;
  private anim: Animator | null = null;
  private me: LoadedAvatar | null = null;
  private stopChange: (() => void) | null = null;
  private asked = 0;    // tickets, one per look asked for, in the order asked
  private shown = 0;    // the ticket of the look on screen: an older load that finishes later is dropped
  private ended = false; // the run is over: a look that arrives now shows the end pose
  private notesOf: unknown = null; // the chart drawn last frame (a new run has a new one)
  private first = 0;    // the first note still worth drawing
  private lastBeat = -1;
  private shake = 0;
  private energy = 0;   // how hot the club is: grows with the combo, drops on a miss
  private fovBase = 50;
  private disposed = false;

  /** `test` keeps the drawing readable for the platform's render check (?bp_test=1); leave it off in play. */
  constructor(canvas: HTMLCanvasElement, test = false) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: test });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = skyTexture();
    this.scene.fog = new THREE.Fog(0x12031f, 22, 48);

    // Light: a cool fill, a key from the front, coloured lights either side of the stage, a spot on the dancer.
    this.scene.add(new THREE.HemisphereLight(0x9c8cff, 0x1a0630, 0.9));
    const key = new THREE.DirectionalLight(0xfff1f8, 0.9);
    key.position.set(1.5, 7, 6);
    key.target.position.set(0, 1, DANCER_Z);
    this.scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(0x8a5cff, 1.8);
    rim.position.set(0, 4, DANCER_Z - 6);
    rim.target.position.set(0, 1, DANCER_Z);
    this.scene.add(rim, rim.target);
    this.pinkLight.position.set(-3.2, 3.2, DANCER_Z + 1.2);
    this.blueLight.position.set(3.2, 3.2, DANCER_Z + 1.2);
    this.spot.position.set(0, 8, DANCER_Z + 3.5);
    this.spot.target.position.set(0, STAGE_H, DANCER_Z);
    this.scene.add(this.pinkLight, this.blueLight, this.spot, this.spot.target);

    const fade = fadeTexture();
    const glow = glowTexture();

    // The floor and the stage.
    const floorMap = floorTexture();
    floorMap.repeat.set(36, 36);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(72, 72).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0c0518, roughness: 0.32, metalness: 0.55, emissive: 0xffffff, emissiveMap: floorMap, emissiveIntensity: 0.55 }));
    floor.position.set(0, 0, STAGE_Z + 8);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(STAGE_R, STAGE_R + 0.18, STAGE_H, 56).translate(0, STAGE_H / 2, 0), new THREE.MeshStandardMaterial({ color: 0x1b0d33, roughness: 0.4, metalness: 0.6, emissive: 0x3a0f5c, emissiveIntensity: 0.5 }));
    body.position.set(0, 0, STAGE_Z);
    this.stageTop = new THREE.Mesh(new THREE.CircleGeometry(STAGE_R, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: stageTexture() }));
    this.stageTop.position.set(0, STAGE_H + 0.005, STAGE_Z);
    this.scene.add(floor, body, this.stageTop);

    // A truss over the stage on two posts, a mirror ball under it, the LED wall behind, speakers either side.
    const truss = mergeGeometries([
      new THREE.BoxGeometry(8.6, 0.28, 0.28).translate(0, 6.2, STAGE_Z + 0.6),
      new THREE.BoxGeometry(0.28, 6.2, 0.28).translate(-4.3, 3.1, STAGE_Z + 0.6),
      new THREE.BoxGeometry(0.28, 6.2, 0.28).translate(4.3, 3.1, STAGE_Z + 0.6),
      new THREE.BoxGeometry(8.6, 0.12, 0.12).translate(0, 5.85, STAGE_Z + 0.6),
    ])!;
    this.scene.add(new THREE.Mesh(truss, new THREE.MeshStandardMaterial({ color: 0x2b2340, roughness: 0.5, metalness: 0.8 })));
    const ballGeo = new THREE.IcosahedronGeometry(0.5, 2); // one colour a facet (it is already a triangle list)
    const shades: number[] = [];
    for (let i = 0; i < ballGeo.attributes.position.count / 3; i++) {
      const k = 0.55 + ((Math.imul(i + 7, 2654435761) >>> 24) / 255) * 0.45;
      for (let j = 0; j < 3; j++) shades.push(k, k, k * 1.05);
    }
    ballGeo.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
    this.ball = new THREE.Mesh(ballGeo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.15, metalness: 0.4, emissive: 0x3a2a5a, emissiveIntensity: 0.6 }));
    this.ball.position.set(0, 5.35, STAGE_Z + 0.6);
    this.scene.add(this.ball);

    this.wall = instanced(new THREE.BoxGeometry(0.42, 1, 0.16).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ toneMapped: false }), 22);
    this.speakers = instanced(new THREE.BoxGeometry(1.4, 2.5, 1.0).translate(0, 1.25, 0), new THREE.MeshStandardMaterial({ map: speakerTexture(), roughness: 0.6, metalness: 0.2 }), 4);
    const fadeDown = fadeTexture();
    fadeDown.flipY = false; // bright at the lamp, fading toward the floor
    this.lightBeams = instanced(new THREE.CylinderGeometry(0.06, 1.25, 7.5, 20, 1, true).translate(0, -3.75, 0), additive(fadeDown, 0.24), 6);
    // Disco floor tiles beside the lanes: they light up on the beat (a wide screen sees them).
    this.tiles = instanced(new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2), additive(null, 0.5), 2 * 4 * 9);
    this.scene.add(this.wall, this.speakers, this.lightBeams, this.tiles);

    // The lanes: the glass, the beat lines, the beams a tap lights, the receptors and the hit line.
    const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W + 0.3, HIGHWAY + 1.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: highwayTexture(), transparent: true, depthWrite: false }));
    road.position.set(0, 0.012, HIT_Z - HIGHWAY / 2 + 0.7);
    this.beatLines = instanced(new THREE.PlaneGeometry(ROAD_W, 0.05).rotateX(-Math.PI / 2), additive(null, 0.55), 24);
    this.laneBeams = instanced(new THREE.PlaneGeometry(LANE_W * 0.94, 3.4).rotateX(-Math.PI / 2).translate(0, 0, -1.7), additive(fade, 0.9), LANES);
    // the beam's bright end at the hit line: the texture's bottom edge is at +z after the turn above
    this.receptors = instanced(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: receptorTexture(), transparent: true, depthWrite: false, toneMapped: false }), LANES);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W + 0.3, 0.06).rotateX(-Math.PI / 2), additive(null, 0.9));
    line.position.set(0, 0.03, HIT_Z);
    this.hitGlow = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W + 1.2, 1.1).rotateX(-Math.PI / 2), additive(glow, 0.5));
    this.hitGlow.position.set(0, 0.02, HIT_Z);
    (this.hitGlow.material as THREE.MeshBasicMaterial).color.set(0xb04dff);
    road.renderOrder = 1; this.tiles.renderOrder = 1; this.beatLines.renderOrder = 2; this.laneBeams.renderOrder = 3;
    this.hitGlow.renderOrder = 3; line.renderOrder = 4; this.receptors.renderOrder = 5;
    this.scene.add(road, this.beatLines, this.laneBeams, this.hitGlow, line, this.receptors);

    // The notes (a pool, one draw call each for the tiles, their halos and the links of two-lane steps), the sparks
    // and rings a hit throws, and the judgement word over the line.
    this.halos = instanced(new THREE.PlaneGeometry(1.7, 1.7), additive(glow, 0.55), 64);
    this.links = instanced(new THREE.PlaneGeometry(1, 0.16).rotateX(-Math.PI / 2), additive(null, 0.8), 16);
    this.notes = instanced(new THREE.PlaneGeometry(0.88, 0.88), new THREE.MeshBasicMaterial({ map: noteTexture(), transparent: true, depthWrite: false, toneMapped: false }), 64);
    this.sparks = instanced(new THREE.PlaneGeometry(1, 1), additive(glow), 320);
    this.rings = instanced(new THREE.RingGeometry(0.38, 0.44, 40).rotateX(-Math.PI / 2), additive(null, 0.8), 12);
    const words = document.createElement('canvas');
    words.width = 512; words.height = 384;
    paintWords(words.getContext('2d')!);
    this.wordMap = new THREE.CanvasTexture(words);
    this.wordMap.colorSpace = THREE.SRGBColorSpace;
    this.wordMap.repeat.set(1, 1 / 3);
    // Draw the words again once the template's font is in (the first paint may use the fallback).
    document.fonts?.ready.then(() => { if (!this.disposed) { paintWords(words.getContext('2d')!); this.wordMap.needsUpdate = true; } }).catch(() => {});
    this.word = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.55), new THREE.MeshBasicMaterial({ map: this.wordMap, transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
    this.word.visible = false;
    this.word.renderOrder = 10;
    this.halos.renderOrder = 6; this.links.renderOrder = 7; this.notes.renderOrder = 8; this.rings.renderOrder = 9; this.sparks.renderOrder = 9;
    this.scene.add(this.links, this.halos, this.notes, this.rings, this.sparks, this.word);

    // The stand-in grooves until the avatar arrives, so the first frame never waits for the network.
    this.standIn = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 0.95, 6, 14).translate(0, 0.88, 0), new THREE.MeshStandardMaterial({ color: 0xff7ae6, roughness: 0.35, emissive: 0x5a1050, emissiveIntensity: 0.6 }));
    this.dancer.add(this.standIn);
    this.dancer.position.set(0, STAGE_H, DANCER_Z);
    this.dancer.scale.setScalar(STAR);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.75, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
    shadow.position.set(0, STAGE_H + 0.02, DANCER_Z);
    this.scene.add(this.dancer, shadow);
  }

  /**
   * Fit the drawing to the viewport, device pixel ratio capped at 2. The camera keeps the hit line and the dancer in
   * view at any shape of screen: a tall phone sees the lanes from higher up, a wide screen sees the whole club.
   */
  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    const tall = THREE.MathUtils.clamp((1.3 - aspect) / 0.75, 0, 1); // 1 on a phone held upright, 0 on a wide screen
    this.fovBase = THREE.MathUtils.lerp(38, 42, tall);
    const pitch = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(17, 30, tall));
    this.camera.aspect = aspect;
    this.camera.fov = this.fovBase;
    this.camera.updateProjectionMatrix();
    // What must be in view: the hit line edge to edge (with a margin below it), and the dancer from feet to head.
    const keep = [
      [-ROAD_W / 2 - 0.15, 0, HIT_Z + 0.75], [ROAD_W / 2 + 0.15, 0, HIT_Z + 0.75],
      [-ROAD_W / 2, 0, -HIGHWAY], [ROAD_W / 2, 0, -HIGHWAY],
      [0, STAGE_H + 2.05 * STAR + 0.15, DANCER_Z], [-0.9, STAGE_H + 1.2, DANCER_Z], [0.9, STAGE_H + 1.2, DANCER_Z],
    ];
    const top = THREE.MathUtils.lerp(0.56, 0.78, tall);  // under the HUD's top rows (they draw larger on a large screen)
    const dir = new THREE.Vector3(0, -Math.sin(pitch), -Math.cos(pitch));
    const focus = new THREE.Vector3(0, 0, (HIT_Z + DANCER_Z) / 2);
    let best: { d: number; y: number } | null = null;
    for (let d = 4; d <= 40 && !best; d += 0.1) {
      // the nearest distance at which some height of the aim fits everything; the middle of the heights that do
      let lo = Infinity, hi = -Infinity;
      for (let fy = -1.5; fy <= 3.5; fy += 0.05) {
        focus.y = fy;
        this.camera.position.copy(focus).addScaledVector(dir, -d);
        this.camera.lookAt(focus);
        this.camera.updateMatrixWorld();
        let fits = true, minY = Infinity, maxY = -Infinity;
        for (const [x, y, z] of keep) {
          this.v.set(x, y, z).project(this.camera);
          if (this.v.z > 1 || Math.abs(this.v.x) > 0.95) { fits = false; break; }
          minY = Math.min(minY, this.v.y); maxY = Math.max(maxY, this.v.y);
        }
        if (fits && minY >= -0.93 && maxY <= top) { lo = Math.min(lo, fy); hi = Math.max(hi, fy); }
      }
      if (lo <= hi) best = { d, y: (lo + hi) / 2 };
    }
    const fit = best ?? { d: 16, y: 1 };
    focus.y = fit.y;
    this.camera.position.copy(focus).addScaledVector(dir, -fit.d);
    this.camera.lookAt(focus);
    this.camera.updateMatrixWorld();
    // Each lane's centre on the hit line, on screen: a tap goes to the nearest.
    for (let i = 0; i < LANES; i++) {
      this.v.set(laneX(i), 0, HIT_Z).project(this.camera);
      this.laneScreenX[i] = (this.v.x * 0.5 + 0.5) * width;
    }
  }

  /** The lane a touch at this point of the canvas (CSS pixels) plays: the nearest on the hit line, side to side. */
  laneAt(x: number): number {
    let best = 0;
    for (let i = 1; i < LANES; i++) if (Math.abs(x - this.laneScreenX[i]) < Math.abs(x - this.laneScreenX[best])) best = i;
    return best;
  }

  /** The kit's neutral figure in place of the stand-in, when the player's avatar is late (the lifecycle's loading
   *  timeout) or cannot load. It takes no ticket of its own, so the player's look still replaces it when it arrives. */
  showFallback(): void {
    if (this.me || this.disposed) return;
    void this.show(fallbackAvatar(), 0);
  }

  /** A lane's centre on the hit line, on the screen in CSS pixels (the first-play cue taps it). */
  laneOnScreen(lane: number): { x: number; y: number } | null {
    return this.screenOf(laneX(lane), 0, HIT_Z);
  }

  /** A point of the world on the screen, in CSS pixels, or null behind the camera (the first-play cue points at it). */
  screenOf(x: number, y: number, z: number): { x: number; y: number } | null {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  /** Load the player's avatar and its dances. Safe to fail: the stand-in keeps dancing. */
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

  /** Put an avatar on the stage with its dances: the kit's moves and dances by name (idle, the four dances, the
   *  backflip, victory) and, for a body the avatar kit built, the runner pack's hit-react fitted to it for the
   *  stumble (its own fall where the pack is missing). Each dance is slowed or hurried a little so one loop of it
   *  lasts whole bars of the music. */
  private async show(next: LoadedAvatar, ticket: number): Promise<void> {
    const [own, pack] = await Promise.all([
      next.clips(['idle', 'dance-hiphop', 'dance-samba', 'dance-slide', 'dance-ymca', 'backflip', 'victory', 'fall']).catch(() => ({})),
      next.kitAvatar ? loadClips('runner').then((c) => next.kitAvatar!.fit({ 'hit-react': c['hit-react'] })).catch(() => ({})) : Promise.resolve({}),
    ]);
    const clips: Record<string, THREE.AnimationClip> = { ...own, ...pack };
    // Keep what is on screen when this look is gone, older than the one shown, or has nothing to dance with
    // (a newer look still loading replaces it when it arrives).
    if (this.disposed || ticket < this.shown || !clips.idle) { next.kitAvatar?.release(); return; }
    const bars = (name: string) => {
      const d = clips[name]?.duration ?? 0;
      if (!d) return 1;
      const bar = 4 * BEAT;
      return THREE.MathUtils.clamp(d / (Math.max(1, Math.round(d / bar)) * bar), 0.8, 1.25);
    };
    const stumble = clips['hit-react'] ? 'hit-react' : 'fall';
    const anim = new Animator(next.character.root, clips, {
      idle: { clip: 'idle', fade: 0.25 },
      hiphop: { clip: 'dance-hiphop', speed: bars('dance-hiphop'), fade: 0.3 },
      samba: { clip: 'dance-samba', speed: bars('dance-samba'), fade: 0.3 },
      slide: { clip: 'dance-slide', speed: bars('dance-slide'), fade: 0.3 },
      ymca: { clip: 'dance-ymca', speed: bars('dance-ymca'), fade: 0.3 },
      flip: { clip: 'backflip', loop: false, fade: 0.12, then: 'ymca' },
      stumble: { clip: stumble, loop: false, fade: 0.08, speed: 1.5, then: 'idle' },
      win: { clip: 'victory', fade: 0.25 },
    });
    if (this.ended) { anim.play('win'); anim.update(5); } // straight to the end pose behind the end card
    else anim.play('idle');
    // Swap in one step: nothing renders between taking the old look off and putting the new one on.
    const old = this.me;
    this.anim?.dispose();
    this.dancer.remove(this.standIn);
    if (old) this.dancer.remove(old.character.root);
    this.dancer.add(next.character.root);
    this.anim = anim;
    this.me = next;
    this.shown = ticket;
    old?.kitAvatar?.release();
  }

  /** A moment to show: 'flip' (a big combo), 'stumble' (a miss that broke a combo), 'end', 'run' (a new run). */
  event(name: 'flip' | 'stumble' | 'end' | 'run'): void {
    if (name === 'end') this.ended = true;
    if (name === 'run') { this.ended = false; this.energy = 0; this.sparkList.length = 0; this.ringList.length = 0; this.wordLife = 0; }
    if (name === 'stumble') { this.shake = 0.18; this.energy *= 0.4; }
    if (!this.anim) return;
    if (name === 'end') this.anim.play('win');
    else if (name === 'run') this.anim.play('idle');
    else if (name === 'flip') this.anim.play('flip', { restart: true });
    else if (name === 'stumble' && this.anim.state !== 'flip') this.anim.play('stumble');
  }

  /** A tap on a lane: its beam lights whatever it reached. */
  press(lane: number): void {
    this.laneFlash[lane] = 1;
  }

  /** A note was judged (or a tap strayed, `kind` MISS with no note): sparks, a ring, the word over the line. */
  judge(lane: number, kind: Judgement, rng: () => number): void {
    if (kind === OPEN) return;
    this.wordKind = kind === PERFECT ? 0 : kind === GOOD ? 1 : 2;
    this.wordLife = 1;
    if (kind === MISS) { this.laneMiss[lane] = 1; return; }
    this.laneHit[lane] = 1;
    this.laneGlow[lane] = 1;
    this.energy = Math.min(1, this.energy + (kind === PERFECT ? 0.03 : 0.015));
    const color = LANE_RGB[lane];
    const count = kind === PERFECT ? 22 : 12;
    for (let i = 0; i < count; i++) {
      if (this.sparkList.length >= 320) this.sparkList.shift();
      const a = rng() * Math.PI * 2;
      const sp = 1.5 + rng() * (kind === PERFECT ? 3.2 : 2);
      this.sparkList.push({
        x: laneX(lane) + (rng() - 0.5) * 0.4, y: 0.15, z: HIT_Z + (rng() - 0.5) * 0.3,
        vx: Math.cos(a) * sp * 0.6, vy: 2.2 + rng() * 3.4, vz: Math.sin(a) * sp * 0.4,
        life: 0, max: 0.3 + rng() * 0.35, size: 0.08 + rng() * 0.16, color: i % 4 === 0 ? WHITE : color,
      });
    }
    if (kind === PERFECT) {
      if (this.ringList.length >= 12) this.ringList.shift();
      this.ringList.push({ lane, life: 0, color });
    }
  }

  private place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, q: THREE.Quaternion, sx = 1, sy = 1, sz = 1): void {
    this.m.compose(this.v.set(x, y, z), q, this.s.set(sx, sy, sz));
    mesh.setMatrixAt(i, this.m);
  }

  /** A note tile lying on the lanes, its arrow turned to its lane. */
  private flatTurned(lane: number): THREE.Quaternion {
    return this.turn.setFromAxisAngle(this.up, ARROW_TURN[lane]).multiply(this.flat);
  }

  /** Draw the engine's state. `dt` is render time in seconds (look only). */
  draw(g: DanceGame, dt: number): void {
    const beat = g.beat;
    const started = beat >= 0;
    const beatFrac = started ? beat - Math.floor(beat) : 0;
    const pulse = started ? Math.exp(-beatFrac * 5) : 0;   // 1 on each beat, fading before the next
    const barBeat = started ? Math.floor(beat) % 4 : 0;
    const crossed = started && Math.floor(beat) !== this.lastBeat;
    if (crossed) this.lastBeat = Math.floor(beat);
    if (g.phase === 'playing') this.energy = Math.max(this.energy, Math.min(1, g.combo / 40));
    const hot = 0.35 + 0.65 * this.energy;
    if (this.notesOf !== g.notes) { this.notesOf = g.notes; this.first = 0; }

    // ── the notes ──
    const now = g.step;
    let n = 0, l = 0;
    for (let i = this.first; i < g.notes.length; i++) {
      const note = g.notes[i];
      const ahead = (note.step - now) * DT; // seconds until its time
      if (ahead > note.approach + 0.6) break;
      if (ahead < -PAST - 0.1 && i === this.first) { this.first++; continue; }
      if (ahead > note.approach || n >= 64) continue;
      if (note.judged === PERFECT || note.judged === GOOD || ahead < -PAST) continue;
      const missed = note.judged === MISS || ahead < -0.12;
      const z = HIT_Z - (ahead / note.approach) * HIGHWAY;
      const grow = THREE.MathUtils.clamp((note.approach - ahead) / 0.22, 0, 1);
      const k = missed ? 0.22 : 1;
      this.place(this.notes, n, laneX(note.lane), 0.05, z, this.flatTurned(note.lane), grow, grow, grow);
      this.notes.setColorAt(n, this.c.copy(LANE_RGB[note.lane]).multiplyScalar(k));
      this.place(this.halos, n, laneX(note.lane), 0.03, z, this.flat, grow, grow, grow);
      this.halos.setColorAt(n, this.c.copy(LANE_RGB[note.lane]).multiplyScalar(missed ? 0 : 0.7 + 0.3 * pulse));
      n++;
      // the link between the two notes of a two-lane step
      const partner = g.notes[i + 1];
      if (note.chord && partner && partner.chord && partner.step === note.step && l < 16 && !missed) {
        const a = laneX(note.lane), b = laneX(partner.lane);
        this.place(this.links, l, (a + b) / 2, 0.04, z, this.q.identity(), Math.abs(b - a) * grow, 1, 1);
        this.links.setColorAt(l, this.c.set(0xffffff).multiplyScalar(0.8));
        l++;
      }
    }
    this.notes.count = n; this.halos.count = n; this.links.count = l;
    this.notes.instanceMatrix.needsUpdate = this.halos.instanceMatrix.needsUpdate = this.links.instanceMatrix.needsUpdate = true;
    if (n) this.notes.instanceColor!.needsUpdate = this.halos.instanceColor!.needsUpdate = true;
    if (l) this.links.instanceColor!.needsUpdate = true;

    // ── beat lines: one per beat ahead on the lanes, the bar's first brighter ──
    let b = 0;
    if (started || beat > -4) {
      const approachNow = g.notes.length ? g.notes[Math.min(this.first, g.notes.length - 1)].approach : 1.6;
      const first = Math.ceil(beat - 0.25);
      for (let k = first; b < 24; k++) {
        const ahead = (k - beat) * BEAT;
        if (ahead > approachNow) break;
        if (k < 0) continue;
        const z = HIT_Z - (ahead / approachNow) * HIGHWAY;
        const bar = k % 4 === 0;
        this.place(this.beatLines, b, 0, 0.02, z, this.q.identity(), 1, 1, bar ? 1.8 : 1);
        this.beatLines.setColorAt(b, this.c.set(bar ? 0xd9b8ff : 0x7a5cb0).multiplyScalar(0.6 + 0.4 * (1 - ahead / approachNow)));
        b++;
      }
    }
    this.beatLines.count = b;
    this.beatLines.instanceMatrix.needsUpdate = true;
    if (b) this.beatLines.instanceColor!.needsUpdate = true;

    // ── receptors and lane beams ──
    for (let i = 0; i < LANES; i++) {
      this.laneFlash[i] = Math.max(0, this.laneFlash[i] - dt * 5);
      this.laneHit[i] = Math.max(0, this.laneHit[i] - dt * 6);
      this.laneMiss[i] = Math.max(0, this.laneMiss[i] - dt * 3.5);
      this.laneGlow[i] = Math.max(0, this.laneGlow[i] - dt * 3);
      const pop = 1 + this.laneHit[i] * 0.28 - this.laneFlash[i] * 0.08 + pulse * 0.05;
      this.place(this.receptors, i, laneX(i), 0.04, HIT_Z, this.flatTurned(i), pop, pop, pop);
      const lit = 0.45 + 0.25 * pulse + 0.55 * Math.max(this.laneFlash[i], this.laneHit[i]);
      if (this.laneMiss[i] > 0.05) this.receptors.setColorAt(i, this.c.setRGB(1, 0.12, 0.2).multiplyScalar(0.4 + this.laneMiss[i] * 0.8));
      else this.receptors.setColorAt(i, this.c.copy(LANE_RGB[i]).multiplyScalar(lit));
      this.place(this.laneBeams, i, laneX(i), 0.025, HIT_Z, this.q.identity());
      const beam = Math.max(this.laneFlash[i] * 0.5, this.laneGlow[i] * this.laneGlow[i] * 0.9);
      this.laneBeams.setColorAt(i, this.laneMiss[i] > this.laneGlow[i] ? this.c.setRGB(1, 0.1, 0.2).multiplyScalar(this.laneMiss[i] * 0.5) : this.c.copy(LANE_RGB[i]).multiplyScalar(beam));
    }
    this.receptors.count = LANES; this.laneBeams.count = LANES;
    this.receptors.instanceMatrix.needsUpdate = this.laneBeams.instanceMatrix.needsUpdate = true;
    this.receptors.instanceColor!.needsUpdate = this.laneBeams.instanceColor!.needsUpdate = true;
    (this.hitGlow.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.35 * pulse;

    // ── sparks and rings ──
    let sIdx = 0;
    const camQ = this.camera.quaternion;
    for (let i = this.sparkList.length - 1; i >= 0; i--) {
      const sp = this.sparkList[i];
      sp.life += dt;
      if (sp.life >= sp.max) { this.sparkList.splice(i, 1); continue; }
      sp.vy -= 9 * dt;
      sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.z += sp.vz * dt;
      const left = 1 - sp.life / sp.max;
      const size = sp.size * (0.5 + left);
      this.place(this.sparks, sIdx, sp.x, Math.max(0.05, sp.y), sp.z, camQ, size, size, size);
      this.sparks.setColorAt(sIdx, this.c.copy(sp.color).multiplyScalar(left));
      sIdx++;
    }
    this.sparks.count = sIdx;
    this.sparks.instanceMatrix.needsUpdate = true;
    if (sIdx) this.sparks.instanceColor!.needsUpdate = true;
    let r = 0;
    for (let i = this.ringList.length - 1; i >= 0; i--) if ((this.ringList[i].life += dt) >= 0.32) this.ringList.splice(i, 1);
    for (const ring of this.ringList) {
      const t = ring.life / 0.32;
      const size = 1 + t * 0.7;
      this.place(this.rings, r, laneX(ring.lane), 0.06, HIT_Z, this.q.identity(), size, size, size);
      this.rings.setColorAt(r, this.c.copy(ring.color).lerp(this.c2.set(0xffffff), 0.25).multiplyScalar((1 - t) * 0.9));
      r++;
    }
    this.rings.count = r;
    this.rings.instanceMatrix.needsUpdate = true;
    if (r) this.rings.instanceColor!.needsUpdate = true;

    // ── the judgement word, over the middle of the line ──
    if (this.wordLife > 0 && this.wordKind >= 0) {
      this.wordLife = Math.max(0, this.wordLife - dt * 2.2);
      const t = 1 - this.wordLife;
      const scale = t < 0.12 ? 0.6 + (t / 0.12) * 0.55 : 1.15 - Math.min(0.15, (t - 0.12) * 0.5);
      this.word.visible = true;
      this.word.position.set(0, 1.05 + t * 0.25, HIT_Z - 1.6);
      this.word.quaternion.copy(camQ);
      this.word.scale.setScalar(scale);
      this.wordMap.offset.set(0, 1 - (this.wordKind + 1) / 3);
      (this.word.material as THREE.MeshBasicMaterial).opacity = Math.min(1, this.wordLife * 2.5);
    } else this.word.visible = false;

    // ── the club: wall, beams, tiles, speakers, ball, lights ──
    const bar = started ? Math.floor(beat / 4) : 0;
    for (let i = 0; i < 22; i++) {
      const side = i < 11 ? -1 : 1;
      const k = i % 11;
      const x = side * (1.1 + k * 0.62);
      const h = 1.2 + ((Math.imul(k + 3, 2654435761) >>> 26) / 63) * 3.2 + (k < 3 ? 1.6 : 0);
      const wave = started ? Math.max(0, Math.sin((beat * 0.5 - k * 0.18) * Math.PI)) : 0.4;
      const height = h * (0.55 + 0.45 * wave * hot + 0.15 * pulse);
      this.place(this.wall, i, x, 0, STAGE_Z - 3.2 + Math.abs(x) * 0.25, this.q.identity(), 1, height, 1);
      const lane = (k + bar) % 4;
      this.wall.setColorAt(i, this.c.copy(LANE_RGB[lane]).multiplyScalar(0.3 + 0.7 * hot * (0.5 + 0.5 * wave)));
    }
    this.wall.count = 22;
    this.wall.instanceMatrix.needsUpdate = true;
    this.wall.instanceColor!.needsUpdate = true;
    for (let i = 0; i < 6; i++) {
      const x = -3.6 + i * 1.44;
      const swing = started ? Math.sin(beat * Math.PI * 0.25 + i * 1.1) * 0.5 : 0;
      this.q.setFromEuler(this.e.set(-0.5 - (started ? Math.cos(beat * 0.4 + i) * 0.12 : 0), 0, swing * (i % 2 ? 1 : -1)));
      this.place(this.lightBeams, i, x, 6.05, STAGE_Z + 0.6, this.q);
      this.lightBeams.setColorAt(i, this.c.copy(LANE_RGB[(i + bar) % 4]).multiplyScalar(hot * (0.5 + 0.5 * pulse)));
    }
    this.lightBeams.count = 6;
    this.lightBeams.instanceMatrix.needsUpdate = true;
    this.lightBeams.instanceColor!.needsUpdate = true;
    let t = 0;
    for (let side = -1; side <= 1; side += 2) for (let col = 0; col < 4; col++) for (let row = 0; row < 9; row++) {
      const x = side * (ROAD_W / 2 + 0.75 + col * 1.0);
      const z = HIT_Z - 0.4 - row * 1.0;
      this.place(this.tiles, t, x, 0.01, z, this.q.identity());
      const on = started && ((Math.imul(col * 7 + row * 13 + (side > 0 ? 5 : 0) + Math.floor(beat) * 31, 2654435761) >>> 28) < 3 + this.energy * 5);
      const near = 0.45 + 0.55 * (row / 8); // dimmer toward the camera, where the lanes need the eye
      this.tiles.setColorAt(t, on ? this.c.copy(LANE_RGB[(col + row + Math.floor(beat)) % 4]).multiplyScalar((0.16 + 0.34 * pulse) * near * hot) : this.c.setRGB(0.03, 0.015, 0.06));
      t++;
    }
    this.tiles.count = t;
    this.tiles.instanceMatrix.needsUpdate = true;
    this.tiles.instanceColor!.needsUpdate = true;
    for (let i = 0; i < 4; i++) {
      const side = i < 2 ? -1 : 1;
      const stack = i % 2;
      const thump = 1 + pulse * 0.035 * (barBeat === 0 ? 1.6 : 1);
      this.q.setFromAxisAngle(this.up, -side * 0.35);
      this.place(this.speakers, i, side * (STAGE_R + 1.6 + stack * 1.5), 0, STAGE_Z + 0.4 + stack * 0.9, this.q, thump, thump * (stack ? 0.8 : 1), thump);
    }
    this.speakers.count = 4;
    this.speakers.instanceMatrix.needsUpdate = true;
    this.ball.rotation.y += dt * 0.8;
    (this.stageTop.material as THREE.MeshBasicMaterial).color.setScalar(0.55 + 0.45 * pulse * hot + 0.1);
    this.pinkLight.intensity = 10 + 26 * pulse * hot;
    this.blueLight.intensity = 10 + 26 * (started ? Math.exp(-((beat + 0.5) % 1) * 5) : 0) * hot;
    this.spot.intensity = 14 + 12 * this.energy;

    // ── the dancer ──
    if (this.anim) {
      const want = this.ended ? 'win' : danceFor(g.combo);
      const busy = this.anim.state === 'flip' || this.anim.state === 'stumble';
      // a new dance starts on a beat, so its loop (whole bars long) keeps time with the music
      if (!busy && this.anim.state !== want && (crossed || this.ended || want === 'idle')) this.anim.play(want);
      this.anim.update(dt);
      this.dancer.position.y = STAGE_H;
    } else {
      // the stand-in bobs on the beat
      this.dancer.position.y = STAGE_H + (started ? Math.abs(Math.sin(beat * Math.PI)) * 0.12 : 0);
      this.standIn.rotation.z = started ? Math.sin(beat * Math.PI) * 0.12 : 0;
    }

    // ── the camera: a punch on the beat as the club heats up, a shake on a miss ──
    this.shake = Math.max(0, this.shake - dt);
    this.camera.fov = this.fovBase - pulse * 0.7 * this.energy;
    this.camera.updateProjectionMatrix();
    const jx = this.shake > 0 ? (Math.sin(this.shake * 90) * this.shake * 0.25) : 0;
    this.camera.position.x = jx;
    this.renderer.render(this.scene, this.camera);
    this.camera.position.x = 0;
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
