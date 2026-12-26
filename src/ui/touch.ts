import type { DriveInput } from '../core/types';

/** Vrai sur un téléphone ou une tablette : l'écran se touche et il n'y a pas de souris. */
export const TOUCH = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

/** Le téléphone est tenu debout : le jeu demande de le tourner. */
export const upright = (): boolean => TOUCH && window.innerHeight > window.innerWidth;

/** Part de la demi-largeur du volant à parcourir pour braquer à fond, et zone morte au milieu. */
const FULL_LOCK = 0.62;
const DEAD_ZONE = 0.08;

/** Braquage de -1 à 1 selon la place du doigt : 0 au milieu du volant, -0,5 et 0,5 sur ses bords. */
export function steerAt(place: number): number {
  const lean = Math.min(1, Math.abs(place) * 2 / FULL_LOCK);
  if (lean < DEAD_ZONE) return 0;
  return (Math.sign(place) * (lean - DEAD_ZONE)) / (1 - DEAD_ZONE);
}

const STYLE = `
.pad { position: fixed; bottom: calc(14px + env(safe-area-inset-bottom)); z-index: 2; display: flex; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; font: 700 15px sans-serif; color: #fff; }
.pad > div { box-sizing: border-box; display: flex; align-items: center; justify-content: center; border: 2px solid rgba(255,255,255,.5); background: rgba(16,20,26,.42); pointer-events: none; }
.pad > div.on { background: rgba(229,56,59,.75); }
#wheel { left: calc(14px + env(safe-area-inset-left)); width: 176px; height: 104px; }
#wheel > div { flex: 1; font-size: 34px; }
#wheel > div:first-child { border-radius: 24px 0 0 24px; border-right-width: 1px; }
#wheel > div:last-child { border-radius: 0 24px 24px 0; border-left-width: 1px; }
#pedals { right: calc(14px + env(safe-area-inset-right)); height: 124px; gap: 10px; align-items: flex-end; }
#pedals > div { border-radius: 20px; }
#pedals > div:first-child { width: 78px; height: 92px; }
#pedals > div:last-child { width: 86px; height: 124px; }
`;

function pad(id: string, labels: [string, string]): { root: HTMLElement; parts: HTMLElement[] } {
  const root = document.createElement('div');
  root.id = id;
  root.className = 'pad';
  const parts = labels.map((label) => {
    const part = document.createElement('div');
    part.textContent = label;
    root.append(part);
    return part;
  });
  document.body.append(root);
  return { root, parts };
}

/** Volant sous le pouce gauche, pédales sous le pouce droit. Posés sur la page, par-dessus le jeu. */
export class TouchControls {
  private readonly style = document.createElement('style');
  private readonly wheel = pad('wheel', ['◀', '▶']);
  private readonly pedals = pad('pedals', ['FREIN', 'GAZ']);
  private steer = 0;
  private pedal: 'brake' | 'throttle' | null = null;

  constructor() {
    this.style.textContent = STYLE;
    document.head.append(this.style);
    this.follow(this.wheel.root, (place) => {
      this.steer = place === null ? 0 : steerAt(place);
      this.light(this.wheel.parts, this.steer < 0, this.steer > 0);
    });
    // Le pouce glisse d'une pédale à l'autre sans se lever.
    this.follow(this.pedals.root, (place) => {
      this.pedal = place === null ? null : place < -0.02 ? 'brake' : 'throttle';
      this.light(this.pedals.parts, this.pedal === 'brake', this.pedal === 'throttle');
    });
  }

  get input(): DriveInput {
    return { throttle: Number(this.pedal === 'throttle'), brake: Number(this.pedal === 'brake'), steer: this.steer };
  }

  /** Distance entre le bord gauche de l'écran et le bord droit du volant, en pixels de la page. */
  get wheelEdge(): number {
    return this.wheel.root.getBoundingClientRect().right;
  }

  show(visible: boolean): void {
    for (const { root } of [this.wheel, this.pedals]) root.style.display = visible ? 'flex' : 'none';
  }

  dispose(): void {
    for (const el of [this.style, this.wheel.root, this.pedals.root]) el.remove();
  }

  private light([first, second]: HTMLElement[], a: boolean, b: boolean): void {
    first.classList.toggle('on', a);
    second.classList.toggle('on', b);
  }

  /** Suit le doigt posé sur `root`, même s'il en sort : place de -0,5 à 0,5, ou null quand il se lève. */
  private follow(root: HTMLElement, onMove: (place: number | null) => void): void {
    let finger: number | null = null;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== finger) return;
      const { left, width } = root.getBoundingClientRect();
      onMove((event.clientX - left) / width - 0.5);
    };
    const release = (event: PointerEvent) => {
      if (event.pointerId !== finger) return;
      finger = null;
      onMove(null);
    };
    root.addEventListener('pointerdown', (event) => {
      finger = event.pointerId;
      root.setPointerCapture(event.pointerId);
      move(event);
    });
    root.addEventListener('pointermove', move);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) root.addEventListener(type, release);
    root.addEventListener('contextmenu', (event) => event.preventDefault());
  }
}

/** Plein écran couché dès le premier toucher, puis à chaque toucher d'un téléphone tenu debout, quand le navigateur le permet (Android). */
export function setUpPhone(): void {
  if (!TOUCH) return;
  let tried = false;
  document.addEventListener('pointerup', () => {
    // La voix du commentateur n'est permise qu'après un premier essai pendant un toucher.
    if (!tried && typeof speechSynthesis !== 'undefined') speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    const again = tried && !upright();
    tried = true;
    if (again || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    const lock = () => (screen.orientation as ScreenOrientation & { lock?: (way: string) => Promise<void> }).lock?.('landscape');
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(lock).catch(() => {
      // Refusé par le navigateur : le jeu reste dans sa page.
    });
  });
}
