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

/** Ronin : grand compte-tours blanc cerclé de rouge, rapport au centre, et pression des turbos dans un petit cadran. */
function ronin(scene: Phaser.Scene): Refresh {
  const [width, height] = [348, 240];
  const [x, y] = [LEFT, BOTTOM - height];
  const revs: Dial = { x: 120, y: 120, r: 118, max: 9000 };
  const boost: Dial = { x: 290, y: 62, r: 56, max: 2 };
  const { maxRpm } = ENGINES.ronin;
  picture(scene, 'ronin', x, y, width, height, (c) => {
    dialBase(c, revs, ['#6b1418', '#d8323a'], ['#fbfbf9', '#d9dbdc']);
    redZone(c, revs, maxRpm, '#d5161f');
    ticks(c, revs, 1000, 250, '#16181b', { from: maxRpm, color: '#d5161f' });
    numbers(c, revs, 1000, 21, 0.63, (value) => (value > maxRpm ? '#d5161f' : '#16181b'), 1000);
    write(c, 'tr/min ×1000', revs.x, revs.y + 88, 10, '#4a4f55', 'normal');
    disc(c, revs.x, revs.y, 45, '#0b0d10');
    dialBase(c, boost, ['#4b5056', '#17191c'], ['#1a1d21', '#090a0c']);
    ticks(c, boost, 0.5, 0.1, '#f1f3f5', { from: 1.5, color: '#ff4a48' });
    numbers(c, boost, 0.5, 11, 0.58, () => '#f1f3f5');
    write(c, 'TURBO bar', boost.x, boost.y + 40, 8.5, '#b9bfc6', 'normal');
    c.beginPath();
    c.roundRect(242, 140, 98, 78, 10);
    c.fillStyle = '#0b0d10';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#d8323a';
    c.stroke();
    write(c, 'km/h', 291, 203, 12, '#b9bfc6', 'normal');
  });
  const setRevs = needle(scene, 'ronin-revs', revs, x, y, '#e01b24', '#3a3f45');
  const setBoost = needle(scene, 'ronin-boost', boost, x, y, '#ff3b30', '#565b62');
  // Le moyeu de l'aiguille passe sous une pastille qui porte le rapport.
  scene.add.circle(x + revs.x, y + revs.y, 34, 0x0b0d10).setScrollFactor(0).setDepth(DEPTH + 1);
  const digit = label(scene, x + revs.x, y + revs.y, 50, '#ffffff');
  const speed = label(scene, x + 291, y + 172, 42, '#ffffff');
  let pressure = 0;
  let lastRpm = 0;
  return (kmh, rpm, gear) => {
    // La pression monte avec le régime et retombe dès qu'il baisse.
    const wanted = rpm >= lastRpm - 1 ? 1.7 * Math.min(1, Math.max(0, rpm / maxRpm - 0.3) / 0.45) : 0;
    pressure += (wanted - pressure) * (wanted > pressure ? 0.05 : 0.2);
    lastRpm = rpm;
    setRevs(rpm);
    setBoost(pressure);
    digit.setText(String(gear)).setColor(rpm > maxRpm * 0.94 ? '#ff4a48' : '#ffffff');
    speed.setText(String(Math.round(kmh)));
  };
}

/** Titan : tachymètre de grand tourisme gradué jusqu'à 440, aluminium bouchonné, et jauge de puissance. */
function titan(scene: Phaser.Scene): Refresh {
  const [width, height] = [352, 244];
  const [x, y] = [LEFT, BOTTOM - height];
  const speed: Dial = { x: 122, y: 122, r: 120, max: 440 };
  const power: Dial = { x: 294, y: 60, r: 56, max: 1000 };
  const revs: Dial = { x: 294, y: 182, r: 56, max: 8000 };
  const cream = '#f3ead6';
  const { maxRpm } = ENGINES.titan;
  /** Aluminium bouchonné : de petits disques brossés qui se recouvrent. */
  const turned = (c: Ctx, { x: cx, y: cy, r }: Dial) => {
    c.save();
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.clip();
    for (let py = cy - r; py < cy + r + 8; py += 8) {
      for (let px = cx - r; px < cx + r + 8; px += 8) {
        const shine = c.createLinearGradient(px - 6, py - 6, px + 6, py + 6);
        shine.addColorStop(0, '#c7ccd1');
        shine.addColorStop(0.5, '#7e858c');
        shine.addColorStop(1, '#b3b9bf');
        disc(c, px, py, 6, shine);
      }
    }
    c.restore();
  };
  picture(scene, 'titan', x, y, width, height, (c) => {
    dialBase(c, speed, ['#f5f7f8', '#7c838a'], ['#1b2634', '#0a0f17']);
    turned(c, { ...speed, r: 48 });
    ticks(c, speed, 40, 10, cream);
    numbers(c, speed, 40, 14.5, 0.64, () => cream);
    write(c, 'km/h', speed.x, speed.y + 82, 13, cream, 'normal');
    dialBase(c, power, ['#f5f7f8', '#7c838a'], ['#1b2634', '#0a0f17']);
    ticks(c, power, 200, 50, cream);
    numbers(c, power, 200, 9.5, 0.58, () => cream);
    write(c, 'ch', power.x, power.y + 38, 11, cream, 'normal');
    dialBase(c, revs, ['#f5f7f8', '#7c838a'], ['#1b2634', '#0a0f17']);
    redZone(c, revs, maxRpm, '#c8322b');
    ticks(c, revs, 1000, 500, cream);
    numbers(c, revs, 2000, 10.5, 0.58, () => cream, 1000);
    write(c, 'tr/min ×1000', revs.x, revs.y + 38, 7.5, cream, 'normal');
  });
  const setSpeed = needle(scene, 'titan-speed', speed, x, y, '#e8462e', '#dfe3e6');
  const setPower = needle(scene, 'titan-power', power, x, y, '#e8462e', '#dfe3e6');
  const setRevs = needle(scene, 'titan-revs', revs, x, y, '#e8462e', '#dfe3e6');
  scene.add.circle(x + speed.x, y + speed.y, 25, 0x0a0f17).setStrokeStyle(2, 0xdfe3e6).setScrollFactor(0).setDepth(DEPTH + 1);
  const digit = label(scene, x + speed.x, y + speed.y, 36, cream);
  let shown = 0;
  let last = 0;
  return (kmh, rpm, gear) => {
    // Puissance estimée : pleine en accélérant, presque nulle dès que la voiture ralentit.
    const wanted = kmh > last + 0.01 || (kmh > 200 && kmh > last - 0.01) ? 1000 * Math.min(1, rpm / maxRpm) ** 1.3 : 0;
    shown += (wanted - shown) * 0.08;
    last = kmh;
    setSpeed(kmh);
    setPower(shown);
    setRevs(rpm);
    digit.setText(String(gear));
  };
}

/** Monoplace : écran du volant, rampe de diodes, rapport géant au centre. */
function monoplace(scene: Phaser.Scene): Refresh {
  const [width, height] = [330, 196];
  const [x, y] = [LEFT, BOTTOM - height];
  const { maxRpm } = ENGINES.monoplace;
  const lights = 14;
  const carbon = (c: Ctx) => {
    for (let py = 0; py < height; py += 6) {
      for (let px = 0; px < width; px += 6) {
        c.fillStyle = (px + py) % 12 === 0 ? '#1d2024' : '#121417';
        c.fillRect(px, py, 6, 6);
      }
    }
  };
  picture(scene, 'monoplace', x, y, width, height, (c) => {
    // Volant en carbone, avec le départ de ses deux poignées.
    c.save();
    c.beginPath();
    for (const [px, py] of [[30, 0], [300, 0], [330, 44], [322, 196], [286, 196], [276, 168], [54, 168], [44, 196], [8, 196], [0, 44]]) c.lineTo(px, py);
    c.closePath();
    c.clip();
    carbon(c);
    c.restore();
    c.lineWidth = 2;
    c.strokeStyle = '#4c525a';
    c.stroke();
    c.beginPath();
    c.roundRect(44, 40, 242, 114, 8);
    c.fillStyle = '#04070a';
    c.fill();
    c.strokeStyle = '#2c3238';
    c.stroke();
    c.fillStyle = '#1c2329';
    c.fillRect(126, 48, 1.5, 98);
    c.fillRect(203, 48, 1.5, 98);
    write(c, 'KM/H', 85, 124, 12, '#7f8a94', 'normal');
    write(c, 'TR/MIN', 245, 124, 12, '#7f8a94', 'normal');
    // Boutons du volant.
    for (const [px, py, color] of [[22, 66, '#d5271e'], [22, 100, '#f0c22e'], [22, 134, '#2f7fd0'], [308, 66, '#22b14c'], [308, 100, '#e8eaec'], [308, 134, '#ff7a00']] as const) {
      disc(c, px, py, 9, '#07080a');
      disc(c, px, py, 7, color);
    }
  });
  const live = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH + 1);
  const speed = label(scene, x + 85, y + 92, 36, '#ffffff');
  const digit = label(scene, x + 165, y + 97, 84, '#ffe100');
  const turns = label(scene, x + 245, y + 92, 24, '#5fe3ff');
  return (kmh, rpm, gear) => {
    live.clear();
    const revs = rpm / maxRpm;
    // Au moment de changer de rapport, toute la rampe devient bleue.
    const change = revs > 0.96;
    for (let i = 0; i < lights; i++) {
      const on = revs > 0.5 + (0.44 * i) / lights;
      const color = change ? 0x3d6bff : i < 5 ? 0x25d366 : i < 10 ? 0xff2a1f : 0x3d6bff;
      live.fillStyle(on ? color : 0x2b3036).fillCircle(x + 48 + i * 18, y + 21, 6.5);
    }
    speed.setText(String(Math.round(kmh)));
    turns.setText(String(Math.round(rpm / 50) * 50));
    digit.setText(String(gear)).setColor(change ? '#7fa0ff' : '#ffe100');
  };
}

/** Nocturne : instruments furtifs, noir mat et lueur bleue, avec la charge de la turbine. */
function nocturne(scene: Phaser.Scene): Refresh {
  const [width, height] = [336, 220];
  const [x, y] = [LEFT, BOTTOM - height];
  const { maxRpm, idleRpm } = ENGINES.nocturne;
  const [cx, cy] = [122, 120];
  const steps = 40;
  const [from, to] = [Math.PI * 0.75, Math.PI * 2.25];
  const glow = '#58c8ff';
  picture(scene, 'nocturne', x, y, width, height, (c) => {
    // Plaque blindée, à facettes.
    c.beginPath();
    for (const [px, py] of [[44, 2], [196, 2], [222, 40], [316, 40], [334, 66], [334, 190], [306, 218], [44, 218], [2, 176], [2, 44]]) c.lineTo(px, py);
    c.closePath();
    const back = c.createLinearGradient(0, 0, width, height);
    back.addColorStop(0, '#1a1c20');
    back.addColorStop(0.5, '#0d0e11');
    back.addColorStop(1, '#17191d');
    c.fillStyle = back;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#30353b';
    c.stroke();
    c.save();
    c.shadowColor = glow;
    c.shadowBlur = 10;
    c.lineWidth = 1.6;
    c.strokeStyle = glow;
    c.beginPath();
    c.arc(cx, cy, 72, from, to);
    c.stroke();
    c.restore();
    for (let i = 0; i <= 6; i++) {
      const a = from + ((to - from) * i * 1000) / maxRpm;
      write(c, String(i), cx + Math.cos(a) * 60, cy + Math.sin(a) * 60, 12, i === 6 ? '#ff5148' : '#8fa3b0');
    }
    write(c, 'km/h', cx, 160, 12, '#8fa3b0', 'normal');
    write(c, 'RAPPORT', 278, 58, 10, '#8fa3b0', 'normal');
    write(c, 'TURBINE', 278, 144, 10, '#8fa3b0', 'normal');
  });
  const live = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH + 1);
  const speed = label(scene, x + cx, y + cy + 4, 52, '#e6f6ff');
  const digit = label(scene, x + 278, y + 98, 60, glow);
  const load = label(scene, x + 278, y + 184, 20, '#e6f6ff');
  let turbine = 0;
  return (kmh, rpm, gear) => {
    live.clear();
    const step = (to - from) / steps;
    for (let i = 0; i < steps; i++) {
      const on = (i + 0.5) / steps <= rpm / maxRpm;
      const color = i > steps * 0.9 ? 0xff3b30 : 0x58c8ff;
      live.lineStyle(13, on ? color : 0x262b31, on ? 1 : 0.9);
      live.beginPath();
      live.arc(x + cx, y + cy, 88, from + step * (i + 0.14), from + step * (i + 0.86));
      live.strokePath();
    }
    // La turbine monte et redescend lentement.
    turbine += (Math.max(0, (rpm - idleRpm) / (maxRpm - idleRpm)) - turbine) * 0.03;
    live.fillStyle(0x262b31).fillRect(x + 232, y + 156, 92, 9);
    live.fillStyle(turbine > 0.9 ? 0xff3b30 : 0x58c8ff).fillRect(x + 232, y + 156, 92 * Math.min(1, turbine), 9);
    speed.setText(String(Math.round(kmh)));
    digit.setText(String(gear));
    load.setText(`${Math.round(turbine * 100)} %`);
  };
}

const METERS: Record<CarModel, (scene: Phaser.Scene) => Refresh> = { rossa, kurve, toro, apex, ronin, titan, monoplace, nocturne };

/** Compteur propre à chaque voiture, en bas à gauche. Rend la fonction à appeler à chaque image. */
export function createSpeedometer(scene: Phaser.Scene, model: CarModel): (kmh: number, box: Gearbox) => void {
  const refresh = METERS[model](scene);
  return (kmh, box) => refresh(kmh, box.rpm, box.gear + 1);
}
