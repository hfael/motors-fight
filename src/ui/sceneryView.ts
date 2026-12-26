import Phaser from 'phaser';
import { BEACH_Y, CURB_LENGTH, placeCurbs, placeProps, RADIUS, SEA_Y, themeOf, type PropKind } from '../core/scenery';
import { pointAlong, trackLength } from '../core/track';
import type { Track } from '../core/types';

type G = Phaser.GameObjects.Graphics;

const GROUND = { coast: 0x6fa05a, industry: 0x6d7466 };
const CONTAINERS = [0xb5483a, 0x2f6690, 0xd9a441, 0x4f7f52];
const ROOFS = [0xc8674b, 0xb55a42, 0xd08a5b, 0x9c5a4a];

/** Dessins centrés sur (0, 0). Chacun devient une image, réutilisée pour toutes ses copies. */
const DRAW: Record<PropKind, (g: G, variant: number) => void> = {
  palm: (g) => {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const tip = [Math.cos(a) * 34, Math.sin(a) * 34];
      const side = [Math.cos(a + 0.35) * 20, Math.sin(a + 0.35) * 20];
      const other = [Math.cos(a - 0.35) * 20, Math.sin(a - 0.35) * 20];
      g.fillStyle(i % 2 ? 0x3f8f4f : 0x57a85c);
      g.fillTriangle(0, 0, side[0], side[1], tip[0], tip[1]).fillTriangle(0, 0, other[0], other[1], tip[0], tip[1]);
    }
    g.fillStyle(0x8a5a33).fillCircle(0, 0, 6);
  },
  tree: (g, v) => {
    const [dark, mid, light] = v % 2 ? [0x2f6b3a, 0x3c8048, 0x4f9759] : [0x3d7033, 0x4d863f, 0x649c50];
    g.fillStyle(dark).fillCircle(0, 0, 36);
    g.fillStyle(mid).fillCircle(-6, -6, 27).fillCircle(12, 8, 16);
    g.fillStyle(light).fillCircle(-11, -12, 14);
  },
  bush: (g) => {
    g.fillStyle(0x3f7a3f).fillCircle(-6, 2, 11).fillCircle(7, 3, 10);
    g.fillStyle(0x5a9a50).fillCircle(0, -4, 10);
  },
  rock: (g) => {
    g.fillStyle(0x7d7f82).fillPoints([[-16, 4], [-9, -12], [6, -15], [16, -3], [11, 12], [-8, 14]].map(([x, y]) => new Phaser.Math.Vector2(x, y)), true);
    g.fillStyle(0xa3a6a9).fillPoints([[-9, -2], [-5, -10], [5, -12], [9, -3], [0, 3]].map(([x, y]) => new Phaser.Math.Vector2(x, y)), true);
  },
  house: (g, v) => {
    const roof = ROOFS[v];
    g.fillStyle(0xefe6d5).fillRect(-62, -42, 124, 84);
    g.fillStyle(roof).fillRect(-58, -38, 116, 38);
    g.fillStyle(Phaser.Display.Color.IntegerToColor(roof).darken(18).color).fillRect(-58, 0, 116, 38);
    g.fillStyle(0x6d4a3d).fillRect(28, -28, 14, 14);
  },
  parasol: (g, v) => {
    const color = CONTAINERS[v];
    for (let i = 0; i < 8; i++) {
      g.fillStyle(i % 2 ? 0xffffff : color).slice(0, 0, 20, (i * Math.PI) / 4, ((i + 1) * Math.PI) / 4).fillPath();
    }
  },
  boat: (g, v) => {
    g.fillStyle(0xffffff, 0.35).fillTriangle(-24, 0, -40, -12, -40, 12);
    g.fillStyle(0xf7f7f2).fillRect(-26, -13, 40, 26).fillTriangle(14, -13, 14, 13, 38, 0);
    g.fillStyle(CONTAINERS[v]).fillRect(-18, -8, 24, 16);
  },
  warehouse: (g, v) => {
    const color = [0x9aa5ad, 0x8c98a4, 0xa89f91, 0x7f8f95][v];
    g.fillStyle(0x4a5157).fillRect(-132, -72, 264, 144);
    g.fillStyle(color).fillRect(-127, -67, 254, 134);
    g.fillStyle(Phaser.Display.Color.IntegerToColor(color).darken(12).color);
    for (let x = -115; x < 120; x += 22) g.fillRect(x, -67, 5, 134);
    g.fillStyle(0xcfe3ea).fillRect(-80, -34, 44, 20).fillRect(40, -34, 44, 20).fillRect(-80, 14, 44, 20).fillRect(40, 14, 44, 20);
  },
  container: (g, v) => {
    g.fillStyle(CONTAINERS[v]).fillRect(-44, -18, 88, 36);
    g.fillStyle(0x000000, 0.18);
    for (let x = -38; x < 42; x += 10) g.fillRect(x, -18, 3, 36);
  },
  tank: (g) => {
    g.fillStyle(0x59636b).fillCircle(0, 0, 60);
    g.fillStyle(0xd5dade).fillCircle(0, 0, 54);
    g.fillStyle(0xeef1f3).fillCircle(-10, -10, 34);
    g.lineStyle(4, 0x8b949b).lineBetween(0, 0, 54, 0);
  },
  pallet: (g) => {
    g.fillStyle(0x8f6a42).fillRect(-16, -16, 32, 32);
    g.fillStyle(0xb98d5c);
    for (let y = -15; y < 15; y += 8) g.fillRect(-16, y, 32, 5);
  },
  tires: (g, v) => {
    g.fillStyle(v ? 0xd8dadc : 0xc0392b).fillCircle(0, 0, 16);
    g.fillStyle(0x1b1d20).fillCircle(0, 0, 13);
    g.fillStyle(0x4a4e54).fillCircle(0, 0, 6);
  },
};

function texture(scene: Phaser.Scene, key: string, radius: number, draw: (g: G) => void): string {
  if (!scene.textures.exists(key)) {
    const size = Math.ceil(radius) * 2 + 4;
    const g = scene.make.graphics({}, false);
    // Un graphisme n'est capturé qu'à partir de (0, 0) : on décale le dessin.
    g.translateCanvas(size / 2, size / 2);
    draw(g);
    g.generateTexture(key, size, size);
    g.destroy();
  }
  return key;
}

/** Sol et paysage, à dessiner avant la route. */
export function drawLandscape(scene: Phaser.Scene, track: Track): void {
  const theme = themeOf(track);
  scene.cameras.main.setBackgroundColor(GROUND[theme]);

  const ground = scene.add.graphics().setDepth(-3);
  // Taches plus sombres, pour sentir la vitesse sur l'herbe.
  const random = new Phaser.Math.RandomDataGenerator([track.id]);
  ground.fillStyle(0x000000, 0.06);
  for (let i = 0; i < 90; i++) {
    const w = random.between(120, 320);
    ground.fillEllipse(random.between(-500, 4500), random.between(-300, 3300), w, w * 0.55, 16);
  }
  if (theme === 'coast') {
    ground.fillStyle(0xe8d3a0).fillRect(-1000, BEACH_Y, 6000, SEA_Y - BEACH_Y);
    ground.fillStyle(0xbfe3e6).fillRect(-1000, SEA_Y, 6000, 14);
    ground.fillStyle(0x3b8fb5).fillRect(-1000, SEA_Y + 14, 6000, 1200);
    ground.fillStyle(0xffffff, 0.25);
    for (let i = 0; i < 60; i++) ground.fillRect(random.between(-900, 4900), random.between(SEA_Y + 40, 3700), random.between(30, 80), 3);
  }

  for (const p of placeProps(track)) {
    // La marge couvre les coins des modèles rectangulaires.
    const key = texture(scene, `prop-${p.kind}-${p.variant}`, RADIUS[p.kind] + 4, (g) => DRAW[p.kind](g, p.variant));
    const shadow = p.kind === 'boat' ? 0 : 0.22;
    if (shadow) scene.add.image(p.x + 7, p.y + 9, key).setRotation(p.angle).setScale(p.scale).setTintFill(0x000000).setAlpha(shadow).setDepth(-2);
    // Les arbres passent au-dessus des voitures.
    const tall = p.kind === 'tree' || p.kind === 'palm';
    scene.add.image(p.x, p.y, key).setRotation(p.angle).setScale(p.scale).setDepth(tall ? 3 : -1);
  }
}

/** Vibreurs, ligne médiane et cases de départ, à dessiner après la route. */
export function drawRoadMarkings(scene: Phaser.Scene, track: Track, gridSlots: { x: number; y: number; heading: number }[]): void {
  for (const red of [true, false]) {
    texture(scene, `curb-${red}`, CURB_LENGTH / 2 + 1, (g) => g.fillStyle(red ? 0xd0342c : 0xf4f4f4).fillRect(-CURB_LENGTH / 2 - 1, -8, CURB_LENGTH + 2, 16));
  }
  for (const c of placeCurbs(track)) scene.add.image(c.x, c.y, `curb-${c.red}`).setRotation(c.angle).setDepth(-1);

  const dash = texture(scene, 'dash', 24, (g) => g.fillStyle(0xffffff).fillRect(-20, -3, 40, 6));
  const length = trackLength(track);
  const count = Math.floor(length / 100);
  for (let i = 1; i < count; i++) {
    const p = pointAlong(track, (i * length) / count);
    const q = pointAlong(track, (i * length) / count + 10);
    scene.add.image(p.x, p.y, dash).setRotation(Math.atan2(q.y - p.y, q.x - p.x)).setAlpha(0.35).setDepth(-1);
  }

  const slot = texture(scene, 'grid-slot', 40, (g) => {
    g.fillStyle(0xffffff).fillRect(33, -20, 4, 40).fillRect(15, -20, 18, 4).fillRect(15, 16, 18, 4);
  });
  for (const s of gridSlots) scene.add.image(s.x, s.y, slot).setRotation(s.heading).setAlpha(0.8).setDepth(-1);
}
