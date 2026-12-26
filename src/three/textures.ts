import * as THREE from 'three';
import type { Look } from './looks';

type Painter = (c: CanvasRenderingContext2D, w: number, h: number) => void;

export function paint(w: number, h: number, painter: Painter): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  painter(canvas.getContext('2d')!, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

type Photo = 'sky' | 'grass' | 'asphalt';
const photos = new Map<Photo, THREE.Texture>();

/** Image de public/textures, chargée une seule fois. Elle est noire tant qu'elle n'est pas arrivée. */
export function photo(name: Photo): THREE.Texture {
  let texture = photos.get(name);
  if (!texture) {
    texture = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/${name}.jpg`);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
    photos.set(name, texture);
  }
  return texture;
}

/** À appeler à l'ouverture du jeu, pour que les images soient là au départ de la première course. */
export function preloadPhotos(): void {
  for (const name of ['sky', 'grass', 'asphalt'] as const) photo(name);
}

/** Grain aléatoire autour d'une couleur, pour l'herbe, le sable ou le bitume. */
function grain(c: CanvasRenderingContext2D, w: number, h: number, base: string, dark: string, light: string, count: number): void {
  c.fillStyle = base;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < count; i++) {
    c.fillStyle = i % 2 ? dark : light;
    const s = 1 + Math.random() * 2.5;
    c.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}

export const gravel = () => paint(512, 512, (c, w, h) => grain(c, w, h, '#85877f', 'rgba(60,62,58,.4)', 'rgba(170,168,155,.4)', 9000));
export const sand = () => paint(256, 256, (c, w, h) => grain(c, w, h, '#e6d2a0', 'rgba(180,150,95,.35)', 'rgba(255,245,215,.5)', 2500));

/** Sable ridé par le vent. */
export const dunes = () => paint(512, 512, (c, w, h) => {
  grain(c, w, h, '#e2bd8a', 'rgba(150,105,60,.3)', 'rgba(255,232,195,.45)', 12000);
  for (let i = 0; i < 32; i++) {
    const y = (i / 32) * h;
    for (const [shift, color] of [[0, 'rgba(140,92,52,.2)'], [5, 'rgba(255,236,200,.24)']] as const) {
      c.strokeStyle = color;
      c.lineWidth = 4;
      c.beginPath();
      // Deux ondes entières par image : les bords se raccordent.
      for (let x = 0; x <= w; x += 8) c.lineTo(x, y + shift + 7 * Math.sin((x / w) * Math.PI * 4 + i * 0.55) + 3 * Math.sin((x / w) * Math.PI * 10 + i));
      c.stroke();
    }
  }
});

export const water = () => paint(256, 256, (c, w, h) => {
  c.fillStyle = '#2b7fa6';
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 160; i++) {
    c.fillStyle = i % 3 ? 'rgba(20,90,130,.35)' : 'rgba(190,230,240,.3)';
    c.fillRect(Math.random() * w, Math.random() * h, 12 + Math.random() * 34, 1.5);
  }
});

/** Traces de gomme et lignes blanches de bord, posées sur le bitume. u = travers, v = longueur. */
export const roadMarks = () => paint(512, 256, (c, w, h) => {
  for (const [x, width, alpha] of [[0.36, 0.13, 0.22], [0.64, 0.13, 0.22], [0.5, 0.42, 0.1]]) {
    const g = c.createLinearGradient((x - width) * w, 0, (x + width) * w, 0);
    g.addColorStop(0, 'rgba(15,15,17,0)');
    g.addColorStop(0.5, `rgba(15,15,17,${alpha * 2})`);
    g.addColorStop(1, 'rgba(15,15,17,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  c.fillStyle = '#f2f2ee';
  c.fillRect(w * 0.012, 0, w * 0.02, h);
  c.fillRect(w * 0.968, 0, w * 0.02, h);
});

/** Grain du bitume et poussière, par-dessus une couleur. */
function dust(c: CanvasRenderingContext2D, w: number, h: number, count: number): void {
  for (let i = 0; i < count; i++) {
    c.fillStyle = i % 2 ? 'rgba(0,0,0,.12)' : 'rgba(255,255,255,.1)';
    c.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

/** Dégagements, de la piste (à gauche) aux glissières (à droite). */
export const RUNOFFS: Record<Look['runoff'], () => THREE.Texture> = {
  // Paul-Ricard : bandes bleues le long de la piste, puis rouges près des glissières.
  ricard: () => paint(512, 256, (c, w, h) => {
    const stripes = 13;
    const size = w / stripes;
    for (let i = 0; i < stripes; i++) {
      const red = i >= 9;
      c.fillStyle = i % 2 ? '#3d4146' : red ? '#c23b30' : '#2f86c1';
      c.fillRect(i * size, 0, size + 1, h);
    }
    dust(c, w, h, 5000);
  }),
  // Bande d'herbe tondue, puis bac à graviers ratissé.
  gravel: () => paint(512, 512, (c, w, h) => {
    grain(c, w, h, '#cdb58a', 'rgba(120,95,60,.45)', 'rgba(250,235,200,.55)', 16000);
    c.strokeStyle = 'rgba(120,95,60,.22)';
    c.lineWidth = 3;
    for (let x = w * 0.3; x < w * 0.97; x += 13) c.strokeRect(x, -5, 0, h + 10);
    c.fillStyle = '#6f7c3f';
    c.fillRect(0, 0, w * 0.22, h);
    for (let i = 0; i < 5200; i++) {
      c.fillStyle = `hsl(${66 + Math.random() * 30}, 38%, ${24 + Math.random() * 22}%)`;
      c.fillRect(Math.random() ** 1.2 * w * 0.25, Math.random() * h, 2, 5);
    }
    c.fillStyle = 'rgba(70,75,45,.5)';
    for (let i = 0; i < 260; i++) c.fillRect(w * (0.93 + Math.random() * 0.07), Math.random() * h, 4, 6);
  }),
  // Bitume gris bordé de jaune et noir, comme sur une zone industrielle.
  tarmac: () => paint(512, 256, (c, w, h) => {
    grain(c, w, h, '#5a5e62', 'rgba(30,32,35,.35)', 'rgba(150,152,155,.25)', 9000);
    c.fillStyle = '#e3b21c';
    c.fillRect(w * 0.3, 0, w * 0.05, h);
    c.fillRect(w * 0.42, 0, w * 0.025, h);
    c.save();
    c.beginPath();
    c.rect(w * 0.86, 0, w * 0.14, h);
    c.clip();
    c.fillRect(w * 0.86, 0, w * 0.14, h);
    c.fillStyle = '#1b1d20';
    for (let y = -h; y < h * 2; y += 64) {
      c.beginPath();
      c.moveTo(w * 0.86, y);
      c.lineTo(w, y + 60);
      c.lineTo(w, y + 92);
      c.lineTo(w * 0.86, y + 32);
      c.fill();
    }
    c.restore();
    dust(c, w, h, 5000);
  }),
  // Bandes turquoise et orange, que le sable recouvre peu à peu.
  oasis: () => paint(512, 512, (c, w, h) => {
    grain(c, w, h, '#6a625c', 'rgba(40,34,30,.35)', 'rgba(200,180,155,.3)', 9000);
    const size = w / 12;
    for (let i = 0; i < 9; i++) {
      if (i % 2) continue;
      c.fillStyle = i > 5 ? '#d9772c' : '#1f9c9c';
      c.fillRect(i * size, 0, size, h);
    }
    for (let i = 0; i < 26000; i++) {
      const x = Math.random();
      if (Math.random() > 0.06 + 0.94 * x ** 2.2) continue;
      c.fillStyle = i % 2 ? 'rgba(226,185,132,.75)' : 'rgba(205,160,108,.7)';
      c.fillRect(x * w, Math.random() * h, 3 + Math.random() * 5, 2 + Math.random() * 3);
    }
    dust(c, w, h, 3000);
  }),
  // Rue de grande ville : hachures blanches, puis bandes rose et bleue le long du mur.
  street: () => paint(512, 256, (c, w, h) => {
    grain(c, w, h, '#43474f', 'rgba(20,22,26,.35)', 'rgba(130,135,145,.22)', 9000);
    c.fillStyle = '#d9dde2';
    for (let y = -h; y < h * 2; y += 64) {
      c.beginPath();
      c.moveTo(w * 0.08, y);
      c.lineTo(w * 0.4, y + 64);
      c.lineTo(w * 0.4, y + 84);
      c.lineTo(w * 0.08, y + 20);
      c.fill();
    }
    c.fillRect(w * 0.42, 0, w * 0.018, h);
    c.fillStyle = '#d42a86';
    c.fillRect(w * 0.7, 0, w * 0.09, h);
    c.fillStyle = '#2a7fe0';
    c.fillRect(w * 0.82, 0, w * 0.09, h);
    dust(c, w, h, 5000);
  }),
  // Bande verte peinte, puis pelouse tondue en damier.
  alpine: () => paint(512, 512, (c, w, h) => {
    for (let k = 0; k < 2; k++) {
      c.fillStyle = k ? '#557d35' : '#648f3d';
      c.fillRect(0, (k * h) / 2, w, h / 2);
    }
    for (let i = 0; i < 15000; i++) {
      c.fillStyle = `hsla(${84 + Math.random() * 28}, 42%, ${22 + Math.random() * 26}%, .55)`;
      c.fillRect(Math.random() * w, Math.random() * h, 2, 4);
    }
    c.fillStyle = '#3f7f4c';
    c.fillRect(0, 0, w * 0.14, h);
    c.fillStyle = '#f1f1ec';
    c.fillRect(w * 0.14, 0, w * 0.018, h);
  }),
};

/** Grillage de sécurité. */
export const fenceMesh = () => paint(256, 256, (c, w, h) => {
  c.strokeStyle = 'rgba(205,212,216,.8)';
  c.lineWidth = 2.4;
  for (let k = -8; k <= 8; k++) {
    c.beginPath();
    c.moveTo((k * w) / 8, 0);
    c.lineTo((k * w) / 8 + w, h);
    c.moveTo((k * w) / 8 + w, 0);
    c.lineTo((k * w) / 8, h);
    c.stroke();
  }
});

/** Panneau de distance avant un freinage. */
export const distanceBoard = (metres: number) => paint(256, 256, (c, w, h) => {
  c.fillStyle = '#fbfbf8';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#c8221c';
  const bars = metres / 50;
  for (let i = 0; i < bars; i++) c.fillRect(34, 170 + i * 26 - (bars - 1) * 6, w - 68, 15);
  c.fillStyle = '#14171c';
  c.font = '900 118px sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(String(metres), w / 2, 84);
});

export const checker = () => paint(256, 64, (c, w, h) => {
  const s = h / 4;
  for (let y = 0; y < 4; y++) for (let x = 0; x < w / s; x++) {
    c.fillStyle = (x + y) % 2 ? '#f5f5f5' : '#111';
    c.fillRect(x * s, y * s, s, s);
  }
});

export const banner = (text: string, color = '#c62828') => paint(1024, 128, (c, w, h) => {
  c.fillStyle = color;
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#fff';
  c.font = '900 italic 92px sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, w / 2, h / 2 + 6, w * 0.94);
});

/** Panneau rond de limitation de vitesse. */
export const speedSign = (limit: number) => paint(256, 256, (c, w, h) => {
  c.fillStyle = '#d21f26';
  c.beginPath();
  c.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#fff';
  c.beginPath();
  c.arc(w / 2, h / 2, w * 0.38, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#15181c';
  c.font = '900 118px sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(String(limit), w / 2, h / 2 + 8);
});
