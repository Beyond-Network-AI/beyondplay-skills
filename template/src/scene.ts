// The template's hero: the player, as their own avatar (src/beyondplay-avatar.ts: the look they chose in the app, a
// Beyonder, an ape, a bull, a bear or their own COBI bull), standing under the Tap Timing bar and reacting to each
// tap. It draws in 3D on its own see-through canvas over the game's 2D canvas (src/App.tsx), so the 2D drawing stays
// as it is. A stand-in shows from the first frame; the avatar loads after it and swaps in when it arrives; a look the
// player saves while the game runs swaps in the same way. Play waits for the avatar (src/App.tsx declares it with
// lifecycle.need), up to the lifecycle's loading timeout: a load still going then, or one that fails, shows the kit's
// neutral figure instead (showFallback, fallbackAvatar from src/beyondplay-avatar.ts), so no run is played with the
// stand-in, and the player's own still swaps in if it comes later. The look never changes the run: the engine never
// sees it.
//
// The genre starters (npm run new-game -- <slug> "Name" --starter runner) replace this file with their own scene, built
// the same way.
//
// A 2D game with no hero drops it: delete this file, the hero canvas and the lines marked `hero` in src/App.tsx,
// and the four player.avatar entries in src/beyondplay.config.ts; nothing else uses three.js.
// A character the game names (a ninja, a cat, a knight) is the player's avatar in that role, with a name, and at
// most small props on its head, back or hand attachment points; its face and body stay recognisable as the player's
// own avatar, with nothing covering the face or body and no tail or other piece that makes it look like a different
// character.
// Only a game about one established character of its own (a brand's mascot), or whose hero is a vehicle, keeps its
// own and says so in src/beyondplay.config.ts:
// defineSoloGame({ ..., hero: { kind: 'mascot', reason: 'Pip the penguin is the game' } }).
import * as THREE from 'three';
import { Animator } from './beyondplay-anim';
import { DEFAULT_AVATAR, fallbackAvatar, loadAvatar, loadPlayerAvatar, type LoadedAvatar } from './beyondplay-avatar';
import { onAvatarChange, type PlayerAvatar } from './beyondplay-platform';

// Where no host answers (a local run, the creator's preview), the pink Beyonder, built by the avatar kit like every
// player's look. Published, the platform answers player.avatar with the player's own (src/beyondplay.config.ts
// declares every avatar kit).
const LOCAL: PlayerAvatar = { ...DEFAULT_AVATAR, avatarKit: { body: 'beyonder-f', look: 'pink' } };

/** What the hero shows: a tap that hit, a perfect one, the end of the run, a new run. */
export type HeroEvent = 'hit' | 'perfect' | 'end' | 'reset';

export class HeroScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  private readonly hero = new THREE.Group();
  private readonly standIn: THREE.Mesh;
  private anim: Animator | null = null;
  private me: LoadedAvatar | null = null;
  private stopChange: (() => void) | null = null;
  private asked = 0;    // tickets, one per look asked for, in the order asked
  private shown = 0;    // the ticket of the look on screen: an older load that finishes later is dropped
  private ended = false; // the run is over: a look that arrives now shows the end pose
  private hop = 0;      // the stand-in's hop after a hit, in seconds left
  private disposed = false;

  /** `test` keeps the drawing readable for the platform's checks (?bp_test=1); leave it off in play. */
  constructor(canvas: HTMLCanvasElement, test = false) {
    // No antialiasing on a dense screen (device pixel ratio 2 or more): there it costs the most and shows the least.
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: (window.devicePixelRatio || 1) < 2, powerPreference: 'high-performance', preserveDrawingBuffer: test });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0); // see-through: the 2D game shows behind the hero
    this.scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x1b2140, 1.8));
    const key = new THREE.DirectionalLight(0xffe2b0, 2.2);
    key.position.set(-2, 4, 5);
    this.scene.add(key);
    // A lit disc to stand on, in the bar's colour.
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.7, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf5b942, transparent: true, opacity: 0.3, depthWrite: false }));
    disc.position.y = 0.01;
    // The stand-in shows until the avatar arrives, so the first frame never waits for the network.
    this.standIn = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 1.1, 6, 12).translate(0, 0.87, 0), new THREE.MeshStandardMaterial({ color: 0x7ad7ff, roughness: 0.5 }));
    this.hero.add(this.standIn);
    this.scene.add(disc, this.hero); // the hero faces +Z, toward the camera
  }

  /** Fit the drawing to the viewport, device pixel ratio capped at 2: the hero about a quarter of the height, feet
   *  near the bottom, under the bar. */
  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    const view = 1.8 / 0.26; // metres of height the camera sees: a 1.8 m hero is 26% of it
    const distance = view / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    const centre = 0.4 * view; // the feet 40% of the view below the middle: 90% down the screen
    this.camera.position.set(0, centre, distance);
    this.camera.lookAt(0, centre, 0);
    this.camera.updateProjectionMatrix();
  }

  /** The kit's neutral figure in place of the stand-in, when the player's avatar is late or cannot load. It takes no
   *  ticket of its own, so the player's look still replaces it when it arrives. */
  showFallback(): void {
    if (this.me || this.disposed) return;
    void this.show(fallbackAvatar(), 0);
  }

  /** Load the player's avatar and its moves. Safe to fail: the neutral figure takes the stand-in's place. */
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

  /** Put an avatar on the stand with its moves, by their shared names: idle, jump (a hit), cheer (a perfect one),
   *  victory (the end). Every body plays them in its own style; a move a body lacks is left out. */
  private async show(next: LoadedAvatar, ticket: number): Promise<void> {
    const clips = await next.clips(['idle', 'jump', 'cheer', 'victory']).catch(() => ({} as Record<string, THREE.AnimationClip>));
    // Keep what is on screen when this look is gone, older than the one shown, or has nothing to stand with
    // (a newer look still loading replaces it when it arrives).
    if (this.disposed || ticket < this.shown || !clips.idle) { next.kitAvatar?.release(); return; }
    const anim = new Animator(next.character.root, clips, {
      idle: { clip: 'idle' },
      hit: { clip: clips.jump ? 'jump' : 'idle', loop: false, fade: 0.08, then: 'idle' },
      perfect: { clip: clips.cheer ? 'cheer' : 'jump', loop: false, fade: 0.1, then: 'idle' },
      end: { clip: clips.victory ? 'victory' : 'idle' },
    });
    if (this.ended) { anim.play('end'); anim.update(2); } // straight to the end pose behind the end card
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

  /** A game event to show, from the shell's engine callbacks. */
  event(name: HeroEvent): void {
    if (name === 'end') this.ended = true;
    if (name === 'reset') this.ended = false;
    if (name === 'hit' || name === 'perfect') this.hop = 0.3;
    if (!this.anim) return;
    if (name === 'reset') this.anim.play('idle');
    else this.anim.play(name, { restart: name !== 'end' });
  }

  /** Draw a frame. `dt` is render time in seconds (look only). */
  draw(dt: number): void {
    this.hop = Math.max(0, this.hop - dt);
    this.standIn.position.y = Math.sin((this.hop / 0.3) * Math.PI) * 0.35; // the stand-in hops on a hit
    this.anim?.update(Math.min(dt, 0.05));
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
