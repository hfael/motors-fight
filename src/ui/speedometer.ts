import Phaser from 'phaser';
import { ENGINES } from '../core/engines';
import type { Gearbox } from '../core/gearbox';
import type { CarModel } from '../core/types';
import { pixelScale } from './sharp';

type Ctx = CanvasRenderingContext2D;
/** Met à jour les parties mobiles : vitesse en km/h, régime en tours par minute, rapport à partir de 1. */
type Refresh = (kmh: number, rpm: number, gear: number) => void;

const DEPTH = 10;
/** Coin bas gauche de l'écran, avec une marge. */
const LEFT = 20;
const BOTTOM = 704;
const FONT = '"Helvetica Neue", Arial, sans-serif';

/** Cadran à aiguille : de 135° à 405°, dans le sens horaire, 0 vers la droite. */
const START = Math.PI * 0.75;
const SWEEP = Math.PI * 1.5;

interface Dial {
  x: number;
  y: number;
  r: number;
  max: number;
}

const angleOf = (dial: Dial, value: number) => START + SWEEP * Math.min(1.02, value / dial.max);

/** Image dessinée une seule fois, à la résolution de l'écran. (x, y) est son coin haut gauche. */
function picture(scene: Phaser.Scene, name: string, x: number, y: number, width: number, height: number, draw: (c: Ctx) => void): Phaser.GameObjects.Image {
  const k = pixelScale();
  const key = `meter-${name}-${k.toFixed(2)}`;
  if (!scene.textures.exists(key)) {
    const texture = scene.textures.createCanvas(key, Math.ceil(width * k), Math.ceil(height * k))!;
    const c = texture.getContext();
    c.scale(k, k);
    draw(c);
    texture.refresh();
  }
  return scene.add.image(x, y, key).setOrigin(0).setDisplaySize(width, height).setScrollFactor(0).setDepth(DEPTH);
}

function label(scene: Phaser.Scene, x: number, y: number, size: number, color: string, style: Phaser.Types.GameObjects.Text.TextStyle = {}): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, '', { fontFamily: FONT, fontSize: `${size}px`, fontStyle: 'bold', color, ...style })
    .setOrigin(0.5)
    .setScrollFactor(0)
    .setDepth(DEPTH + 2);
}

function write(c: Ctx, text: string, x: number, y: number, size: number, color: string, weight = 'bold'): void {
  c.font = `${weight} ${size}px ${FONT}`;
  c.fillStyle = color;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, x, y);
}

function disc(c: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient): void {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
}

/** Cerclage de métal, puis fond légèrement creusé et reflet de la vitre. */
function dialBase(c: Ctx, { x, y, r }: Dial, rim: [string, string], face: [string, string]): void {
  const metal = c.createLinearGradient(x - r, y - r, x + r, y + r);
  metal.addColorStop(0, rim[0]);
  metal.addColorStop(0.5, rim[1]);
  metal.addColorStop(1, rim[0]);
  disc(c, x, y, r, metal);
  disc(c, x, y, r * 0.95, '#050607');
  const inside = c.createRadialGradient(x, y, r * 0.1, x, y, r * 0.93);
  inside.addColorStop(0, face[0]);
  inside.addColorStop(1, face[1]);
  disc(c, x, y, r * 0.93, inside);
}

/** Graduations. Une grande tous les `major`, une petite tous les `minor`. */
function ticks(c: Ctx, dial: Dial, major: number, minor: number, color: string, red: { from: number; color: string } | null = null): void {
  const { x, y, r, max } = dial;
  const count = Math.round(max / minor);
  for (let i = 0; i <= count; i++) {
    const value = i * minor;
    const big = Math.abs(value / major - Math.round(value / major)) < 1e-6;
    const a = angleOf(dial, value);
    c.beginPath();
    c.moveTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9);
    c.lineTo(x + Math.cos(a) * r * (big ? 0.78 : 0.84), y + Math.sin(a) * r * (big ? 0.78 : 0.84));
    c.lineWidth = r * (big ? 0.026 : 0.013);
    c.strokeStyle = red && value >= red.from ? red.color : color;
    c.stroke();
  }
}

function numbers(c: Ctx, dial: Dial, step: number, size: number, at: number, color: (value: number) => string, divide = 1): void {
  for (let value = 0; value <= dial.max; value += step) {
    const a = angleOf(dial, value);
    write(c, String(value / divide), dial.x + Math.cos(a) * dial.r * at, dial.y + Math.sin(a) * dial.r * at, size, color(value));
  }
}

/** Zone rouge du compte-tours. */
function redZone(c: Ctx, dial: Dial, from: number, color: string): void {
  c.beginPath();
  c.arc(dial.x, dial.y, dial.r * 0.87, angleOf(dial, from), angleOf(dial, dial.max));
  c.lineWidth = dial.r * 0.06;
  c.strokeStyle = color;
  c.stroke();
}

/** Aiguille avec son moyeu. Rend la fonction qui la place. */
function needle(scene: Phaser.Scene, name: string, dial: Dial, x: number, y: number, color: string, hub: string): (value: number) => void {
  const { r } = dial;
  const [length, tail, half] = [r * 0.82, r * 0.2, r * 0.13];
  const image = picture(scene, name, x + dial.x, y + dial.y, length + tail, half * 2, (c) => {
    c.shadowColor = 'rgba(0,0,0,0.6)';
    c.shadowBlur = r * 0.03;
    c.beginPath();
    c.moveTo(0, half - r * 0.03);
    c.lineTo(tail + length - r * 0.02, half - r * 0.008);
    c.lineTo(tail + length - r * 0.02, half + r * 0.008);
    c.lineTo(0, half + r * 0.03);
    c.closePath();
    c.fillStyle = color;
    c.fill();
    const metal = c.createRadialGradient(tail - r * 0.03, half - r * 0.04, 0, tail, half, half * 0.9);
    metal.addColorStop(0, hub);
    metal.addColorStop(1, '#0b0c0e');
    disc(c, tail, half, half * 0.85, metal);
  });
  image.setOrigin(tail / (length + tail), 0.5).setDepth(DEPTH + 1);
  return (value) => image.setRotation(angleOf(dial, Math.max(0, value)));
}

/** Rossa : instruments à aiguilles des années 80 et grille de boîte en métal, avec la première en bas à gauche. */
function rossa(scene: Phaser.Scene): Refresh {
  const [width, height] = [352, 240];
  const [x, y] = [LEFT, BOTTOM - height];
  const speed: Dial = { x: 120, y: 120, r: 118, max: 360 };
  const revs: Dial = { x: 292, y: 60, r: 58, max: 10000 };
  const amber = '#ffb52e';
  const gate = { x: 252, y: 132, width: 86, height: 100 };
  const columns = [gate.x + 21, gate.x + 43, gate.x + 65];
  const rows = [gate.y + 26, gate.y + 74];
  // Marche arrière et première à gauche, puis 2-3 et 4-5.
  const slots = [[0, 1], [1, 0], [1, 1], [2, 0], [2, 1]].map(([column, row]) => [columns[column], rows[row]]);

  picture(scene, 'rossa', x, y, width, height, (c) => {
    dialBase(c, speed, ['#d5d8dc', '#53585f'], ['#1d1f22', '#0c0d0f']);
    ticks(c, speed, 20, 10, '#f4efe2');
    numbers(c, speed, 40, 17, 0.63, () => amber);
    write(c, 'km/h', speed.x, speed.y - 36, 13, '#d9d4c6', 'normal');

    dialBase(c, revs, ['#d5d8dc', '#53585f'], ['#1d1f22', '#0c0d0f']);
    redZone(c, revs, ENGINES.rossa.maxRpm, '#d5271e');
    ticks(c, revs, 1000, 500, '#f4efe2');
    numbers(c, revs, 2000, 11, 0.58, () => amber, 1000);
    write(c, 'tr/min ×1000', revs.x, revs.y + 38, 7.5, '#d9d4c6', 'normal');

    // Plaque brossée.
    const metal = c.createLinearGradient(gate.x, gate.y, gate.x + gate.width, gate.y + gate.height);
    ['#eceff1', '#9aa1a8', '#dfe3e6', '#878e95'].forEach((color, i) => metal.addColorStop(i / 3, color));
    c.beginPath();
    c.roundRect(gate.x, gate.y, gate.width, gate.height, 7);
    c.fillStyle = metal;
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = '#3c4147';
    c.stroke();
    c.lineCap = 'round';
    for (const [color, thickness] of [['#4a4f55', 11], ['#0a0b0c', 8.5]] as const) {
      c.beginPath();
      for (const column of columns) {
        c.moveTo(column, rows[0]);
        c.lineTo(column, rows[1]);
      }
      c.moveTo(columns[0], gate.y + 50);
      c.lineTo(columns[2], gate.y + 50);
      c.lineWidth = thickness;
      c.strokeStyle = color;
      c.stroke();
    }
    ['R', '2', '4'].forEach((name, i) => write(c, name, columns[i], gate.y + 11, 11, '#22262b'));
    ['1', '3', '5'].forEach((name, i) => write(c, name, columns[i], gate.y + 90, 11, '#22262b'));
  });
  const knob = picture(scene, 'rossa-knob', x, y, 22, 22, (c) => {
    const ball = c.createRadialGradient(8, 7, 0.5, 11, 11, 10);
    ball.addColorStop(0, '#ffffff');
    ball.addColorStop(0.25, '#6a7078');
    ball.addColorStop(1, '#0c0d0f');
    disc(c, 11, 11, 10, ball);
  }).setOrigin(0.5).setDepth(DEPTH + 1);
  const setSpeed = needle(scene, 'rossa-speed', speed, x, y, '#ff5a1f', '#7a7f86');
  const setRevs = needle(scene, 'rossa-revs', revs, x, y, '#ff5a1f', '#7a7f86');
  const digit = label(scene, x + speed.x, y + 196, 40, amber);
  const place = { x: 0, y: 0 };
  [place.x, place.y] = slots[0];

  return (kmh, rpm, gear) => {
    setSpeed(kmh);
    setRevs(rpm);
    digit.setText(String(gear));
    // Le levier glisse d'un cran à l'autre par le couloir du milieu.
    const [toX, toY] = slots[gear - 1];
    const middle = gate.y + 50;
    const step = (from: number, to: number) => from + Math.max(-9, Math.min(9, to - from));
    if (place.x !== toX && place.y !== middle) place.y = step(place.y, middle);
    else if (place.x !== toX) place.x = step(place.x, toX);
    else place.y = step(place.y, toY);
    knob.setPosition(x + place.x, y + place.y);
  };
}

/** Kurve : grand compte-tours central, chiffres blancs sur fond noir, vitesse et rapport dans une fenêtre. */
function kurve(scene: Phaser.Scene): Refresh {
  const size = 250;
  const [x, y] = [LEFT, BOTTOM - size];
  const revs: Dial = { x: 125, y: 125, r: 123, max: 10000 };
  const screen = { x: 83, y: 152, width: 84, height: 74 };
  picture(scene, 'kurve', x, y, size, size, (c) => {
    dialBase(c, revs, ['#4b5056', '#16181b'], ['#15171a', '#08090a']);
    redZone(c, revs, ENGINES.kurve.maxRpm, '#e01e26');
    ticks(c, revs, 1000, 200, '#ffffff');
    numbers(c, revs, 1000, 21, 0.63, (value) => (value >= ENGINES.kurve.maxRpm ? '#ff4a48' : '#ffffff'), 1000);
    write(c, '1/min ×1000', revs.x, 76, 9.5, '#b9bfc6', 'normal');
    c.beginPath();
    c.roundRect(screen.x, screen.y, screen.width, screen.height, 9);
    c.fillStyle = '#020303';
    c.fill();
    c.lineWidth = 1.2;
    c.strokeStyle = '#3a3f45';
    c.stroke();
    write(c, 'km/h', screen.x + 31, screen.y + 59, 10, '#aeb4bb', 'normal');
    c.fillStyle = '#3a3f45';
    c.fillRect(screen.x + 58, screen.y + 12, 1.2, screen.height - 24);
  });
  const setRevs = needle(scene, 'kurve-revs', revs, x, y, '#ffd400', '#565b62');
  const speed = label(scene, x + screen.x + 31, y + screen.y + 33, 28, '#ffffff');
  const digit = label(scene, x + screen.x + 71, y + screen.y + 37, 30, '#ffd400');
  return (kmh, rpm, gear) => {
    setRevs(rpm);
    speed.setText(String(Math.round(kmh)));
    digit.setText(String(gear));
  };
}

/** Arc du compte-tours numérique du Toro : de gauche à droite, par le haut. */
const ARC = { from: Math.PI * 0.86, to: Math.PI * 2.14, steps: 46 };

/** Toro : écran anguleux, arc de segments jaunes puis rouges, et très grand rapport au milieu. */
function toro(scene: Phaser.Scene): Refresh {
  const [width, height] = [300, 232];
  const [x, y] = [LEFT, BOTTOM - height];
  const [cx, cy, r] = [150, 138, 112];
  const { maxRpm } = ENGINES.toro;
  const scale = 9000;
  const at = (rpm: number) => ARC.from + ((ARC.to - ARC.from) * rpm) / scale;
  const hexagon = (c: Ctx, radius: number, squash = 1) => {
    c.beginPath();
    for (let i = 0; i < 6; i++) c.lineTo(cx + Math.cos((i * Math.PI) / 3) * radius, cy + Math.sin((i * Math.PI) / 3) * radius * squash);
    c.closePath();
  };
  picture(scene, 'toro', x, y, width, height, (c) => {
    // Cadre taillé à la serpe.
    c.beginPath();
    for (const [px, py] of [[38, 4], [262, 4], [297, 88], [272, 206], [240, 229], [60, 229], [28, 206], [3, 88]]) c.lineTo(px, py);
    c.closePath();
    const back = c.createLinearGradient(0, 0, 0, height);
    back.addColorStop(0, '#22252a');
    back.addColorStop(1, '#07080a');
    c.fillStyle = back;
    c.fill();
    c.lineWidth = 2.5;
    c.strokeStyle = '#5c626a';
    c.stroke();
    // Fond en nid d'abeille, très discret.
    c.save();
    c.clip();
    c.lineWidth = 0.8;
    c.strokeStyle = 'rgba(255,255,255,0.05)';
    for (let row = 0; row < 14; row++) {
      for (let column = 0; column < 12; column++) {
        c.beginPath();
        const [px, py] = [column * 27 + (row % 2) * 13.5, row * 16 + 6];
        for (let i = 0; i <= 6; i++) c.lineTo(px + Math.sin((i * Math.PI) / 3) * 13, py + Math.cos((i * Math.PI) / 3) * 10);
        c.stroke();
      }
    }
    c.restore();
    for (let thousand = 0; thousand <= 9; thousand++) {
      const a = at(thousand * 1000);
      write(c, String(thousand), cx + Math.cos(a) * 78, cy + Math.sin(a) * 78, 14, thousand * 1000 >= maxRpm - 500 ? '#ff4136' : '#e8eaec');
    }
    hexagon(c, 56, 0.92);
    c.fillStyle = '#050607';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = '#f2b400';
    c.stroke();
    write(c, 'km/h', 196, 211, 13, '#c9ced3', 'normal');
  });
  const arc = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH + 1);
  const digit = label(scene, x + cx, y + cy + 1, 76, '#ffffff', { fontStyle: 'bold italic' });
  const speed = label(scene, x + 172, y + 206, 34, '#f2b400', { fontStyle: 'bold italic' }).setOrigin(1, 0.5);
  return (kmh, rpm, gear) => {
    arc.clear();
    const step = (ARC.to - ARC.from) / ARC.steps;
    for (let i = 0; i < ARC.steps; i++) {
      const value = ((i + 0.5) / ARC.steps) * scale;
      const color = value > maxRpm - 700 ? 0xff2a1f : value > maxRpm * 0.7 ? 0xff8c00 : 0xf2c200;
      arc.lineStyle(17, value <= rpm ? color : 0x3a3f46, value <= rpm ? 1 : 0.75);
      arc.beginPath();
      arc.arc(x + cx, y + cy, r - 11, ARC.from + step * (i + 0.12), ARC.from + step * (i + 0.88));
      arc.strokePath();
    }
    digit.setText(String(gear)).setColor(rpm > maxRpm * 0.95 ? '#ff4136' : '#ffffff');
    speed.setText(String(Math.round(kmh)));
  };
}

/** Apex : bandeau d'écran de course, voyants de régime en ligne, vitesse et rapport en grand. */
function apex(scene: Phaser.Scene): Refresh {
  const [width, height] = [340, 160];
  const [x, y] = [LEFT, BOTTOM - height];
  const { maxRpm } = ENGINES.apex;
  const lights = 15;
  const barWidth = 296;
  picture(scene, 'apex', x, y, width, height, (c) => {
    const back = c.createLinearGradient(0, 0, 0, height);
    back.addColorStop(0, '#24282d');
    back.addColorStop(1, '#0b0d0f');
    c.beginPath();
    c.roundRect(1, 1, width - 2, height - 2, 24);
    c.fillStyle = back;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#4b5159';
    c.stroke();
    c.beginPath();
    c.roundRect(10, 32, width - 20, height - 42, 16);
    c.fillStyle = '#030405';
    c.fill();
    write(c, 'km/h', 164, 118, 15, '#9aa1a9', 'normal');
    write(c, 'RAPPORT', 278, 131, 10, '#9aa1a9', 'normal');
    c.fillStyle = '#ff7a00';
    c.fillRect(219, 66, 3, 72);
    for (let thousand = 0; thousand <= 8; thousand++) write(c, String(thousand), 22 + (barWidth * thousand * 1000) / maxRpm, 58, 10, thousand === 8 ? '#ff5148' : '#c3c8cd', 'normal');
  });
  const live = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH + 1);
  const speed = label(scene, x + 142, y + 99, 58, '#ffffff').setOrigin(1, 0.5);
  const digit = label(scene, x + 278, y + 94, 62, '#ff7a00');
  return (kmh, rpm, gear) => {
    live.clear();
    const revs = rpm / maxRpm;
    // Voyants : vert, rouge puis bleu, allumés sur la fin de la montée en régime.
    for (let i = 0; i < lights; i++) {
      const on = revs > 0.55 + (0.42 * i) / lights;
      const color = i < 5 ? 0x25d366 : i < 10 ? 0xff2a1f : 0x3d8bff;
      live.fillStyle(on ? color : 0x3a3f46).fillCircle(x + 58 + i * 16, y + 17, 5);
    }
    live.fillStyle(0x262a2f).fillRect(x + 22, y + 41, barWidth, 8);
    live.fillStyle(revs > 0.93 ? 0xff2a1f : 0xff7a00).fillRect(x + 22, y + 41, barWidth * revs, 8);
    speed.setText(String(Math.round(kmh)));
    digit.setText(String(gear));
  };
}

/** Valeur affichée qui rejoint doucement la vraie, comme une sonde de température ou une aiguille lourde. */
const follow = (from: number, to: number, rate: number) => from + (to - from) * rate;

/** Ronin : grand compte-tours cranté comme un engrenage au centre, vitesse à gauche, rapport à droite, et écran de contrôle. */
function ronin(scene: Phaser.Scene): Refresh {
  const [width, height] = [372, 262];
  const [x, y] = [LEFT, BOTTOM - height];
  const speed: Dial = { x: 53, y: 144, r: 52, max: 340 };
  const revs: Dial = { x: 186, y: 95, r: 94, max: 9000 };
  const pod: Dial = { x: 319, y: 144, r: 52, max: 1 };
  const screen = { x: 26, y: 200, width: 320, height: 60 };
  const cells = [68, 146, 226, 304].map((cx) => screen.x + cx - 26);
  const [white, red] = ['#f2f4f6', '#e3262e'];
  const { maxRpm } = ENGINES.ronin;
  picture(scene, 'ronin', x, y, width, height, (c) => {
    // Écran multifonction : noir, chiffres blancs, filets rouges.
    c.beginPath();
    c.roundRect(screen.x, screen.y, screen.width, screen.height, 8);
    c.fillStyle = '#050608';
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = '#4a4f56';
    c.stroke();
    const titles = ['TURBO bar', 'HUILE °C', 'BOÎTE °C', 'COUPLE AV/AR'];
    titles.forEach((title, i) => {
      write(c, title, cells[i], screen.y + 50, 8, '#a5acb4', 'normal');
      if (i > 0) {
        c.fillStyle = red;
        c.fillRect((cells[i - 1] + cells[i]) / 2, screen.y + 10, 1, 42);
      }
    });

    for (const dial of [speed, pod]) dialBase(c, dial, ['#dfe3e7', '#5d646c'], ['#25282d', '#0d0f11']);
    ticks(c, speed, 40, 10, white);
    numbers(c, speed, 40, 9, 0.61, () => white);
    write(c, 'km/h', speed.x, speed.y + 34, 8, '#a5acb4', 'normal');

    // La couronne crantée passe devant les deux petits cadrans.
    disc(c, revs.x, revs.y, revs.r, '#07080a');
    const teeth = 60;
    c.beginPath();
    for (let i = 0; i < teeth * 4; i++) {
      const a = (i / (teeth * 4)) * Math.PI * 2;
      const r = revs.r * (i % 4 < 2 ? 0.995 : 0.955);
      c.lineTo(revs.x + Math.cos(a) * r, revs.y + Math.sin(a) * r);
    }
    c.closePath();
    const steel = c.createLinearGradient(revs.x - revs.r, revs.y - revs.r, revs.x + revs.r, revs.y + revs.r);
    ['#f4f6f8', '#7a828a', '#d3d8dd', '#4c5259'].forEach((color, i) => steel.addColorStop(i / 3, color));
    c.fillStyle = steel;
    c.fill();
    const face = { ...revs, r: revs.r * 0.95 };
    dialBase(c, face, ['#2c3036', '#0b0c0e'], ['#2a2d32', '#0e1012']);
    // Trame de carbone, très discrète.
    c.save();
    c.beginPath();
    c.arc(revs.x, revs.y, face.r * 0.92, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = 'rgba(255,255,255,0.028)';
    for (let py = 0; py < revs.r * 2; py += 4) for (let px = (py / 4) % 2 ? 4 : 0; px < revs.r * 2; px += 8) c.fillRect(revs.x - revs.r + px, revs.y - revs.r + py, 4, 4);
    c.restore();
    redZone(c, face, maxRpm, red);
    ticks(c, face, 1000, 200, white, { from: maxRpm, color: '#ff5a55' });
    numbers(c, face, 1000, 17, 0.65, (value) => (value > maxRpm ? '#ff5a55' : white), 1000);
    write(c, '×1000 tr/min', revs.x, revs.y - 27, 7.5, '#a5acb4', 'normal');
    write(c, 'km/h', revs.x, revs.y + 66, 9, '#a5acb4', 'normal');

    // Indicateur de rapport : anneau de six crans, un par vitesse.
    write(c, 'RAPPORT', pod.x, pod.y + 28, 7, '#a5acb4', 'normal');
  });
  const setSpeed = needle(scene, 'ronin-speed', speed, x, y, red, '#8b929a');
  const setRevs = needle(scene, 'ronin-revs', { ...revs, r: revs.r * 0.95 }, x, y, red, '#8b929a');
  const live = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH + 1);
  const digital = label(scene, x + revs.x, y + revs.y + 47, 27, white);
  const digit = label(scene, x + pod.x, y + pod.y - 4, 38, white);
  const [turbo, oil, gears, torque] = cells.map((cx) => label(scene, x + cx, y + screen.y + 20, 18, white));
  let [pressure, lastRpm, oilHeat, boxHeat, front] = [0, 0, 82, 74, 2];
  return (kmh, rpm, gear) => {
    const load = rpm / maxRpm;
    const pulling = rpm >= lastRpm - 1;
    // La pression monte avec le régime, passe en dépression au ralenti et retombe dès qu'on lâche les gaz.
    const wanted = pulling ? -0.6 + 1.5 * Math.min(1, Math.max(0, load - 0.12) / 0.4) : -0.7;
    pressure = follow(pressure, wanted, wanted > pressure ? 0.05 : 0.2);
    lastRpm = rpm;
    oilHeat = follow(oilHeat, 88 + 26 * load, 0.0012);
    boxHeat = follow(boxHeat, 80 + 22 * load, 0.0009);
    // Transmission intégrale : l'avant n'aide qu'au moment d'accélérer fort.
    front = follow(front, pulling && kmh < 180 ? 46 - kmh * 0.2 : 2, 0.08);
    setSpeed(kmh);
    setRevs(rpm);
    digital.setText(String(Math.round(kmh)));
    digit.setText(String(gear)).setColor(load > 0.94 ? '#ff4a48' : white);
    turbo.setText((pressure < 0 ? '−' : '') + Math.abs(pressure).toFixed(2));
    oil.setText(String(Math.round(oilHeat)));
    gears.setText(String(Math.round(boxHeat)));
    torque.setText(`${Math.round(front)}/${100 - Math.round(front)}`);

    live.clear();
    const step = SWEEP / 6;
    for (let i = 0; i < 6; i++) {
      live.lineStyle(5, i === gear - 1 ? 0xe3262e : 0x3a4048);
      live.beginPath();
      live.arc(x + pod.x, y + pod.y, 40, START + step * (i + 0.08), START + step * (i + 0.92));
      live.strokePath();
    }
    // Barres sous les chiffres : pression, températures, couple envoyé à l'avant.
    [(pressure + 0.7) / 1.7, (oilHeat - 60) / 80, (boxHeat - 60) / 80, front / 50].forEach((part, i) => {
      const left = x + cells[i] - 30;
      live.fillStyle(0x2a2f35).fillRect(left, y + screen.y + 36, 60, 4);
      live.fillStyle(part > 0.85 ? 0xe3262e : 0x9fd4ff).fillRect(left, y + screen.y + 36, 60 * Phaser.Math.Clamp(part, 0, 1), 4);
    });
    // Témoin de changement de rapport, au-dessus des chiffres.
    live.fillStyle(load > 0.94 ? 0xff2a22 : 0x3a1214).fillCircle(x + revs.x, y + revs.y - 41, 5);
  };
}

/** Titan : cinq cadrans d'horlogerie. Tours au centre, puissance et huile à gauche, vitesse et essence à droite. */
function titan(scene: Phaser.Scene): Refresh {
  const [width, height] = [372, 250];
  const [x, y] = [LEFT, BOTTOM - height];
  const revs: Dial = { x: 186, y: 112, r: 90, max: 8000 };
  const power: Dial = { x: 62, y: 184, r: 52, max: 1001 };
  const speed: Dial = { x: 310, y: 184, r: 52, max: 430 };
  const oil: Dial = { x: 57, y: 92, r: 32, max: 1 };
  const fuel: Dial = { x: 315, y: 92, r: 32, max: 1 };
  const cream = '#f6eedd';
  const { maxRpm } = ENGINES.titan;
  /** Aluminium bouchonné : de petits disques brossés qui se recouvrent. */
  const turned = (c: Ctx) => {
    for (let py = 0; py < height + 8; py += 9) {
      for (let px = (py / 9) % 2 ? 4.5 : 0; px < width + 8; px += 9) {
        const shine = c.createLinearGradient(px - 7, py - 7, px + 7, py + 7);
        ['#d5dade', '#8b9299', '#c2c8cd', '#757c83'].forEach((color, i) => shine.addColorStop(i / 3, color));
        disc(c, px, py, 7, shine);
      }
    }
  };
  /** Lunette polie, liseré noir, fond bleu nuit guilloché et petite vis de chaque côté. */
  const face = (c: Ctx, dial: Dial) => {
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.7)';
    c.shadowBlur = dial.r * 0.12;
    disc(c, dial.x, dial.y, dial.r * 0.97, '#0a0f17');
    c.restore();
    dialBase(c, dial, ['#ffffff', '#6d747b'], ['#22334a', '#0a111b']);
    c.strokeStyle = 'rgba(255,255,255,0.05)';
    c.lineWidth = 0.6;
    for (let r = dial.r * 0.12; r < dial.r * 0.52; r += 2) {
      c.beginPath();
      c.arc(dial.x, dial.y, r, 0, Math.PI * 2);
      c.stroke();
    }
  };
  picture(scene, 'titan', x, y, width, height, (c) => {
    // Le bloc : aluminium bouchonné, découpé en forme de casquette.
    const hood = new Path2D('M14 58C60 24 110 8 186 8C262 8 312 24 358 58C376 100 376 200 352 240L20 240C-4 200 -4 100 14 58Z');
    c.save();
    c.clip(hood);
    turned(c);
    c.restore();
    c.lineWidth = 2.5;
    c.strokeStyle = '#2a2e33';
    c.stroke(hood);

    for (const dial of [oil, fuel, power, speed, revs]) face(c, dial);
    ticks(c, oil, 0.5, 0.25, cream);
    [['60', 0], ['100', 0.5], ['140', 1]].forEach(([text, at]) => {
      const a = angleOf(oil, at as number);
      write(c, text as string, oil.x + Math.cos(a) * 16, oil.y + Math.sin(a) * 16, 7, cream, 'normal');
    });
    write(c, 'HUILE °C', oil.x, oil.y + 23, 5.5, cream, 'normal');
    ticks(c, fuel, 0.5, 0.25, cream);
    [['0', 0], ['½', 0.5], ['1', 1]].forEach(([text, at]) => {
      const a = angleOf(fuel, at as number);
      write(c, text as string, fuel.x + Math.cos(a) * 16, fuel.y + Math.sin(a) * 16, 8, cream, 'normal');
    });
    write(c, 'ESSENCE', fuel.x, fuel.y + 23, 5.5, cream, 'normal');

    // Puissance : la dernière graduation est 1001.
    ticks(c, power, 200, 50, cream);
    for (let value = 0; value <= 1000; value += 200) {
      const a = angleOf(power, value);
      write(c, String(value === 1000 ? 1001 : value), power.x + Math.cos(a) * (value === 1000 ? 36 : 31), power.y + Math.sin(a) * (value === 1000 ? 24 : 32), 9, value === 1000 ? '#ff8d6e' : cream);
    }
    ticks(c, speed, 50, 10, cream);
    numbers(c, speed, 50, 8, 0.62, () => cream);
    write(c, 'ch', power.x, power.y + 41, 8, cream, 'normal');
    write(c, 'km/h', speed.x, speed.y + 41, 8, cream, 'normal');

    redZone(c, revs, maxRpm, '#c8322b');
    ticks(c, revs, 1000, 200, cream);
    numbers(c, revs, 1000, 17, 0.66, (value) => (value > maxRpm ? '#ff8d6e' : cream), 1000);
    write(c, 'tr/min ×1000', revs.x, revs.y - 28, 7.5, cream, 'normal');
    write(c, 'W16', revs.x, revs.y - 39, 9, '#b9c4d0');
    // Fenêtres d'affichage numérique.
    for (const [px, py, w, h] of [[revs.x - 33, revs.y + 24, 66, 46], [power.x - 14, power.y + 20, 28, 13], [speed.x - 16, speed.y + 19, 32, 14]]) {
      c.beginPath();
      c.roundRect(px, py, w, h, 4);
      c.fillStyle = '#04070b';
      c.fill();
      c.lineWidth = 1;
      c.strokeStyle = '#8d959d';
      c.stroke();
    }
    write(c, 'km/h', revs.x, revs.y + 63, 8, '#aeb8c3', 'normal');
  });
  const chrome = '#eef1f3';
  const setOil = needle(scene, 'titan-oil', oil, x, y, '#ff5a36', chrome);
  const setFuel = needle(scene, 'titan-fuel', fuel, x, y, '#ff5a36', chrome);
  const setPower = needle(scene, 'titan-power', power, x, y, '#ff5a36', chrome);
  const setSpeed = needle(scene, 'titan-speed', speed, x, y, '#ff5a36', chrome);
  const setRevs = needle(scene, 'titan-revs', revs, x, y, '#ff5a36', chrome);
  const main = label(scene, x + revs.x, y + revs.y + 43, 29, '#ffffff');
  const horses = label(scene, x + power.x, y + power.y + 26.5, 10, '#ffffff');
  const digit = label(scene, x + speed.x, y + speed.y + 26, 11, '#ffd9a0');
  let [shown, last, heat, tank] = [0, 0, 0.3, 1];
  return (kmh, rpm, gear) => {
    const load = Math.min(1, rpm / maxRpm);
    // Puissance estimée : pleine en accélérant, presque nulle dès que la voiture ralentit.
    const wanted = kmh > last + 0.01 || (kmh > 200 && kmh > last - 0.01) ? 1001 * load ** 1.3 : 0;
    shown = follow(shown, wanted, 0.08);
    last = kmh;
    heat = follow(heat, 0.35 + 0.3 * load, 0.001);
    // Pied au plancher, son vrai réservoir se vide en une douzaine de minutes.
    tank = Math.max(0.05, tank - (shown / 1001) / (60 * 720));
    setOil(heat);
    setFuel(tank);
    setSpeed(kmh);
    setPower(shown);
    setRevs(rpm);
    main.setText(String(Math.round(kmh)));
    horses.setText(String(Math.round(shown)));
    digit.setText(`D${gear}`);
  };
}

/** Monoplace : volant en carbone, grand écran central, rampe de diodes, boutons et molettes légendés. */
function monoplace(scene: Phaser.Scene): Refresh {
  const [width, height] = [372, 232];
  const [x, y] = [LEFT, BOTTOM - height];
  const { maxRpm, idleRpm } = ENGINES.monoplace;
  const lights = 15;
  const screen = { x: 88, y: 46, width: 196, height: 112 };
  picture(scene, 'monoplace', x, y, width, height, (c) => {
    const outline = [[52, 6], [320, 6], [348, 30], [366, 74], [370, 150], [350, 226], [306, 226], [296, 204], [76, 204], [66, 226], [22, 226], [2, 150], [6, 74], [24, 30]];
    const path = () => {
      c.beginPath();
      outline.forEach(([px, py]) => c.lineTo(px, py));
      c.closePath();
    };
    c.save();
    path();
    c.clip();
    // Carbone sergé : chaque mèche accroche la lumière dans un sens.
    for (let py = 0; py < height; py += 5) {
      for (let px = 0; px < width; px += 5) {
        const lit = ((px + py) / 5) % 4 < 2;
        const weave = c.createLinearGradient(px, py, px + 5, py + 5);
        weave.addColorStop(0, lit ? '#2f343a' : '#15181b');
        weave.addColorStop(1, lit ? '#1b1e22' : '#0c0e10');
        c.fillStyle = weave;
        c.fillRect(px, py, 5, 5);
      }
    }
    // Poignées en daim.
    for (const side of [0, 1]) {
      const at = side ? 338 : -6;
      const suede = c.createLinearGradient(at, 0, at + 40, 0);
      ['#0b0c0d', '#2b2d30', '#0b0c0d'].forEach((color, i) => suede.addColorStop(i / 2, color));
      c.fillStyle = suede;
      c.fillRect(at, 112, 40, 120);
    }
    c.restore();
    path();
    c.lineWidth = 2;
    c.strokeStyle = '#59616a';
    c.stroke();

    c.beginPath();
    c.roundRect(74, 12, 224, 24, 6);
    c.fillStyle = '#050607';
    c.fill();
    c.beginPath();
    c.roundRect(screen.x, screen.y, screen.width, screen.height, 6);
    const glass = c.createLinearGradient(0, screen.y, 0, screen.y + screen.height);
    glass.addColorStop(0, '#0a1216');
    glass.addColorStop(1, '#03070a');
    c.fillStyle = glass;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#6a727b';
    c.stroke();
    c.fillStyle = '#25323a';
    c.fillRect(screen.x + 66, screen.y + 8, 1, 78);
    c.fillRect(screen.x + 130, screen.y + 8, 1, 78);
    write(c, 'KM/H', screen.x + 34, screen.y + 46, 9, '#7fa0ad', 'normal');
    write(c, 'TR/MIN', screen.x + 162, screen.y + 46, 9, '#7fa0ad', 'normal');
    write(c, 'EAU', screen.x + 16, screen.y + 74, 8, '#7fa0ad', 'normal');
    write(c, 'HUILE', screen.x + 148, screen.y + 74, 8, '#7fa0ad', 'normal');

    // Boutons : point mort, limiteur des stands, radio, départ, affichage, freins.
    const buttons = [
      [58, 52, 'N', '#1c9a4b', '#ffffff'], [32, 78, 'L', '#d6231c', '#ffffff'], [60, 92, 'R', '#f4cf1f', '#16181b'],
      [314, 52, 'LC', '#0f1113', '#ff5148'], [340, 78, 'M', '#e8eaec', '#16181b'], [312, 92, 'Bo', '#e8eaec', '#16181b'],
    ] as const;
    for (const [px, py, text, color, ink] of buttons) {
      disc(c, px, py, 11.5, '#8b939b');
      disc(c, px, py, 10.5, '#0a0b0d');
      disc(c, px, py, 8.8, color);
      write(c, text, px, py + 0.5, text.length > 1 ? 7.5 : 9.5, ink);
    }
    // Molettes : richesse, frein moteur, différentiel, antipatinage.
    const knobs = [[60, 134, 'MIX', '#2378d8'], [312, 134, 'MOT', '#c9362c'], [128, 177, 'DIF', '#d8a21d'], [244, 177, 'ANTI', '#e6e8ea']] as const;
    for (const [px, py, text, color] of knobs) {
      for (let i = 0; i < 9; i++) {
        const a = Math.PI * (0.8 + (1.4 * i) / 8);
        disc(c, px + Math.cos(a) * 17, py + Math.sin(a) * 17, 0.9, '#dfe3e6');
      }
      const cap = c.createRadialGradient(px - 4, py - 5, 1, px, py, 13);
      cap.addColorStop(0, color);
      cap.addColorStop(1, '#0c0d0f');
      disc(c, px, py, 12.5, '#050607');
      disc(c, px, py, 11.5, cap);
      c.save();
      c.translate(px, py);
      c.rotate(-0.5);
      c.fillStyle = '#ffffff';
      c.fillRect(-1, -11, 2, 9);
      c.restore();
      write(c, text, px, py + 19, 7, '#cfd5da', 'normal');
    }
    for (const px of [80, 292]) for (const py of [58, 146]) {
      disc(c, px, py, 2.6, '#aab1b8');
      c.fillStyle = '#33383d';
      c.fillRect(px - 2, py - 0.4, 4, 0.8);
    }
  });
  const live = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH + 1);
  const at = (px: number, py: number, size: number, color: string) => label(scene, x + screen.x + px, y + screen.y + py, size, color);
  const speed = at(34, 26, 28, '#ffffff');
  const digit = at(98, 48, 74, '#ffe100');
  const turns = at(162, 26, 20, '#5fe3ff');
  const water = at(44, 74, 13, '#ffffff');
  const oil = at(178, 74, 13, '#ffffff');
  let [waterHeat, oilHeat] = [88, 96];
  let frames = 0;
  return (kmh, rpm, gear) => {
    live.clear();
    frames++;
    const revs = rpm / maxRpm;
    waterHeat = follow(waterHeat, 90 + 24 * revs, 0.0012);
    oilHeat = follow(oilHeat, 96 + 28 * revs, 0.001);
    // Au moment de changer de rapport, toute la rampe clignote en bleu.
    const change = revs > 0.96;
    const flash = change && frames % 8 < 5;
    for (let i = 0; i < lights; i++) {
      const on = change ? flash : revs > 0.5 + (0.45 * i) / lights;
      const color = change ? 0x4d7bff : i < 5 ? 0x25d366 : i < 10 ? 0xff2a1f : 0x4d7bff;
      const [lx, ly] = [x + 87 + i * 14.1, y + 24];
      if (on) live.fillStyle(color, 0.3).fillCircle(lx, ly, 8.5);
      live.fillStyle(on ? color : 0x23282d).fillCircle(lx, ly, 5.2);
      if (on) live.fillStyle(0xffffff, 0.75).fillCircle(lx - 1.4, ly - 1.6, 1.5);
    }
    // Bande de régime en bas de l'écran, avec la zone de couple en vert.
    const [bx, by, bw] = [x + screen.x + 8, y + screen.y + 94, screen.width - 16];
    live.fillStyle(0x18232a).fillRect(bx, by, bw, 10);
    const filled = Math.max(0, (rpm - idleRpm) / (maxRpm - idleRpm));
    for (let i = 0; i < 36; i++) {
      if (i / 36 > filled) break;
      live.fillStyle(i < 20 ? 0x5fe3ff : i < 32 ? 0x25d366 : 0xff2a1f).fillRect(bx + (i * bw) / 36, by, bw / 36 - 1.2, 10);
    }
    speed.setText(String(Math.round(kmh)));
    turns.setText(String(Math.round(rpm / 50) * 50));
    digit.setText(String(gear)).setColor(change ? '#8fb0ff' : '#ffe100');
    water.setText(`${Math.round(waterHeat)}°`);
    oil.setText(`${Math.round(oilHeat)}°`);
  };
}

/** Nocturne : poste de pilotage blindé, noir mat et lueur bleue. Régime, turbine, compresseur et radar. */
function nocturne(scene: Phaser.Scene): Refresh {
  const [width, height] = [372, 240];
  const [x, y] = [LEFT, BOTTOM - height];
  const { maxRpm, idleRpm } = ENGINES.nocturne;
  const [cx, cy] = [126, 126];
  const radar = { x: 303, y: 86, r: 42 };
  const bars = { x: 258, width: 96, turbine: 152, blower: 180 };
  const steps = 44;
  const [glow, dim] = ['#58c8ff', '#8fa3b0'];
  const luminous = (c: Ctx, draw: () => void, width = 1.4) => {
    c.save();
    c.shadowColor = glow;
    c.shadowBlur = 9;
    c.lineWidth = width;
    c.strokeStyle = glow;
    c.beginPath();
    draw();
    c.stroke();
    c.restore();
  };
  picture(scene, 'nocturne', x, y, width, height, (c) => {
    /** Plaque de blindage à arêtes chanfreinées. */
    const plate = (points: number[][], top: string, bottom: string) => {
      c.beginPath();
      points.forEach(([px, py]) => c.lineTo(px, py));
      c.closePath();
      const paint = c.createLinearGradient(0, 0, width * 0.4, height);
      paint.addColorStop(0, top);
      paint.addColorStop(1, bottom);
      c.fillStyle = paint;
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = '#363b42';
      c.stroke();
    };
    plate([[46, 2], [206, 2], [236, 22], [346, 22], [370, 46], [370, 208], [340, 238], [46, 238], [2, 194], [2, 46]], '#1b1d21', '#0a0b0d');
    plate([[50, 10], [202, 10], [232, 40], [232, 200], [202, 230], [50, 230], [12, 192], [12, 48]], '#101215', '#16181c');
    plate([[250, 30], [342, 30], [362, 50], [362, 204], [336, 230], [250, 230], [242, 222], [242, 38]], '#101215', '#15171b');
    // Rivets.
    for (const [px, py] of [[54, 17], [198, 17], [225, 196], [54, 223], [19, 189], [19, 52], [250, 38], [355, 200], [250, 222]]) {
      disc(c, px, py, 2.4, '#2f343a');
      disc(c, px - 0.6, py - 0.6, 1, '#5b636c');
    }
    luminous(c, () => c.arc(cx, cy, 80, START, START + SWEEP));
    for (let i = 0; i <= 12; i++) {
      const a = START + (SWEEP * i * 500) / maxRpm;
      const big = i % 2 === 0;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * 78, cy + Math.sin(a) * 78);
      c.lineTo(cx + Math.cos(a) * (big ? 70 : 74), cy + Math.sin(a) * (big ? 70 : 74));
      c.lineWidth = big ? 2 : 1;
      c.strokeStyle = i > 10 ? '#ff5148' : dim;
      c.stroke();
      if (big) write(c, String(i / 2), cx + Math.cos(a) * 60, cy + Math.sin(a) * 60, 12, i > 10 ? '#ff5148' : dim);
    }
    write(c, 'km/h', cx, cy + 34, 11, dim, 'normal');
    write(c, 'RAPPORT', cx - 26, cy + 72, 8, dim, 'normal');

    // Radar : cercles, croix, et la voiture au centre.
    disc(c, radar.x, radar.y, radar.r, '#071017');
    for (const part of [1, 0.66, 0.33]) luminous(c, () => c.arc(radar.x, radar.y, radar.r * part, 0, Math.PI * 2), part === 1 ? 1.4 : 0.5);
    c.fillStyle = 'rgba(88,200,255,0.3)';
    c.fillRect(radar.x - radar.r, radar.y - 0.3, radar.r * 2, 0.6);
    c.fillRect(radar.x - 0.3, radar.y - radar.r, 0.6, radar.r * 2);
    c.beginPath();
    for (const [px, py] of [[0, -8], [3, -3], [5, 7], [2, 5], [0, 8], [-2, 5], [-5, 7], [-3, -3]]) c.lineTo(radar.x + px, radar.y + py);
    c.closePath();
    c.fillStyle = '#e6f6ff';
    c.fill();

    write(c, 'TURBINE', bars.x + 22, bars.turbine - 10, 8, dim, 'normal');
    write(c, 'PRESSION', bars.x + 24, bars.blower - 10, 8, dim, 'normal');
    write(c, 'POSTCOMBUSTION', bars.x + bars.width / 2, 212, 8.5, '#3c444c');
  });
  const live = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH + 1);
  const speed = label(scene, x + cx, y + cy + 4, 48, '#e6f6ff');
  const digit = label(scene, x + cx + 14, y + cy + 71, 24, glow);
  const load = label(scene, x + bars.x + 80, y + bars.turbine - 10, 10, '#e6f6ff');
  const bar = label(scene, x + bars.x + 80, y + bars.blower - 10, 10, '#e6f6ff');
  const burner = label(scene, x + bars.x + bars.width / 2, y + 212, 8.5, '#ff9a3d').setText('POSTCOMBUSTION');
  let [turbine, blower, sweep, last] = [0, 0, 0, 0];
  return (kmh, rpm, gear) => {
    live.clear();
    const revs = rpm / maxRpm;
    const step = SWEEP / steps;
    for (let i = 0; i < steps; i++) {
      const on = (i + 0.5) / steps <= revs;
      const color = i > steps * 0.9 ? 0xff3b30 : 0x58c8ff;
      const [from, to] = [START + step * (i + 0.14), START + step * (i + 0.86)];
      if (on) {
        live.lineStyle(17, color, 0.18);
        live.beginPath();
        live.arc(x + cx, y + cy, 92, from, to);
        live.strokePath();
      }
      live.lineStyle(11, on ? color : 0x262b31, on ? 1 : 0.9);
      live.beginPath();
      live.arc(x + cx, y + cy, 92, from, to);
      live.strokePath();
    }
    // La turbine monte et redescend lentement ; le compresseur suit le moteur au doigt et à l'œil.
    turbine = follow(turbine, Math.max(0, (rpm - idleRpm) / (maxRpm - idleRpm)), 0.03);
    const pulling = kmh > last + 0.01;
    blower = follow(blower, pulling ? revs : revs * 0.35, 0.15);
    last = kmh;
    for (const [part, top] of [[turbine, bars.turbine], [blower, bars.blower]]) {
      for (let i = 0; i < 16; i++) {
        const on = i / 16 < part - 0.02;
        live.fillStyle(on ? (i > 13 ? 0xff3b30 : 0x58c8ff) : 0x262b31).fillRect(x + bars.x + i * 6, y + top, 4.6, 9);
      }
    }
    burner.setVisible(pulling && turbine > 0.75);
    if (burner.visible) live.lineStyle(1.2, 0xff9a3d).strokeRect(x + bars.x, y + 203, bars.width, 18);

    // Balayage du radar, avec sa traînée.
    sweep = (sweep + 0.045) % (Math.PI * 2);
    for (let i = 0; i < 12; i++) live.fillStyle(0x58c8ff, 0.3 * (1 - i / 12)).slice(x + radar.x, y + radar.y, radar.r - 1, sweep - (i + 1) * 0.07, sweep - i * 0.07).fillPath();
    speed.setText(String(Math.round(kmh)));
    digit.setText(String(gear));
    load.setText(`${Math.round(turbine * 100)} %`);
    bar.setText(`${(blower * 1.2).toFixed(1)} bar`);
  };
}

const METERS: Record<CarModel, (scene: Phaser.Scene) => Refresh> = { rossa, kurve, toro, apex, ronin, titan, monoplace, nocturne };

/** Compteur propre à chaque voiture, en bas à gauche. Rend la fonction à appeler à chaque image. */
export function createSpeedometer(scene: Phaser.Scene, model: CarModel): (kmh: number, box: Gearbox) => void {
  const refresh = METERS[model](scene);
  return (kmh, box) => refresh(kmh, box.rpm, box.gear + 1);
}
