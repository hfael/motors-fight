import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom, type Prop } from '../core/scenery';
import type { Look } from './looks';
import { glows } from './night';
import { merge, part } from './parts';
import { banner, paint } from './textures';
import { tiles } from './tiles';

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Quatre façades : couleur des murs, des fenêtres allumées, et part de fenêtres allumées. */
const FACADES: { wall: string; glass: string; lit: string[]; share: number; ribbon: boolean }[] = [
  { wall: '#4a586c', glass: '#141c28', lit: ['#ffe2a8', '#fff3d6', '#ffd083'], share: 0.42, ribbon: false },
  { wall: '#34465f', glass: '#0f1826', lit: ['#bfe0ff', '#e6f3ff', '#9cc8f5'], share: 0.36, ribbon: true },
  { wall: '#7a685a', glass: '#1b1a1c', lit: ['#ffcf87', '#ffe7bd'], share: 0.3, ribbon: false },
  { wall: '#3e4658', glass: '#10131c', lit: ['#ffd9a0', '#c9e4ff', '#ffb46a'], share: 0.5, ribbon: true },
];

/** Façade et ses lumières : la même image, avec seulement ce qui éclaire pour la seconde. */
function facade({ wall, glass, lit, share, ribbon }: (typeof FACADES)[number], seed: number): [THREE.Texture, THREE.Texture] {
  const [columns, rows] = [12, 24];
  const picture = (glow: boolean) => paint(384, 768, (c, w, h) => {
    const random = seededRandom(seed);
    c.fillStyle = glow ? '#000' : wall;
    c.fillRect(0, 0, w, h);
    const [cw, ch] = [w / columns, h / rows];
    for (let y = 0; y < rows; y++) {
      // Des étages entiers restent éteints, d'autres travaillent encore.
      const floor = random() < 0.2 ? 0.15 : random() < 0.15 ? 1.9 : 1;
      for (let x = 0; x < columns; x++) {
        const on = random() < share * floor;
        const color = lit[Math.floor(random() * lit.length)];
        const dim = 0.45 + 0.55 * random();
        c.globalAlpha = on ? dim : 1;
        c.fillStyle = on ? color : glow ? '#000' : glass;
        c.fillRect(x * cw + (ribbon ? 1 : cw * 0.2), y * ch + ch * 0.24, cw - (ribbon ? 2 : cw * 0.4), ch * 0.56);
        c.globalAlpha = 1;
      }
    }
  });
  return [picture(false), picture(true)];
}

/** Volume avec ses fenêtres à l'échelle : `floor` unités par étage, toit sans image. */
function walls(w: number, h: number, d: number, y: number, floor = 32): THREE.BufferGeometry {
  const g = box(w, h, d).translate(0, y + h / 2, 0);
  const [uv, normal] = [g.getAttribute('uv'), g.getAttribute('normal')];
  for (let i = 0; i < uv.count; i++) {
    const across = Math.abs(normal.getX(i)) > 0.5 ? d : w;
    if (Math.abs(normal.getY(i)) > 0.5) uv.setXY(i, 0.001, 0.999);
    else uv.setXY(i, (uv.getX(i) * Math.round(across / 15)) / 12, (uv.getY(i) * Math.round(h / floor)) / 24);
  }
  return g;
}

const SIGNS: [string, string][] = [['HÔTEL MINUIT', '#e0218a'], ['CINÉMA ÉTOILE', '#7a2be0'], ['RADIO VIRAGE', '#0f9fd8'], ['CLUB 12 000 TOURS', '#e8590c']];

/** Immeubles de la ville la nuit : tours à étages en retrait, blocs plus bas, enseignes et feux de toit. */
export function addBuildings(scene: THREE.Scene, items: (Prop & { height: number })[]): void {
  const beacons: { at: THREE.Vector3; color: number }[] = [];
  const dummy = new THREE.Object3D();
  const place = (geometry: THREE.BufferGeometry, material: THREE.Material, list: typeof items) => {
    for (const group of tiles(list, (p) => p)) {
      const mesh = new THREE.InstancedMesh(geometry, material, group.length);
      group.forEach((p, i) => {
        dummy.position.set(p.x, p.height - 12, p.y);
        dummy.rotation.set(0, -p.angle, 0);
        dummy.scale.set(p.scale, tallness(p), p.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      scene.add(mesh);
    }
  };
  const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  FACADES.forEach((look, v) => {
    const [map, glow] = facade(look, 40 + v);
    const material = new THREE.MeshStandardMaterial({ map, emissiveMap: glow, emissive: 0xffffff, emissiveIntensity: 1.15, roughness: 0.45 });
    const pick = (kind: string) => items.filter((p) => p.kind === kind && p.variant === v);
    const [towers, blocks] = [pick('tower'), pick('block')];
    if (towers.length) {
      const top = 520 + v * 90;
      // Trois volumes de plus en plus étroits.
      place(mergeGeometries([walls(140, top * 0.55, 130, 0), walls(112, top * 0.3, 104, top * 0.55), walls(78, top * 0.15, 72, top * 0.85)])!, material, towers);
      place(merge([
        part(box(146, 6, 136), 0x59636f, 0, top * 0.55, 0), part(box(118, 5, 110), 0x59636f, 0, top * 0.85, 0), part(box(82, 5, 76), 0x59636f, 0, top, 0),
        part(new THREE.CylinderGeometry(0.8, 2.4, 90, 6), 0x8892a0, 0, top + 45, 0), part(box(30, 14, 24), 0x3c444e, 16, top + 8, 10),
        part(box(144, 34, 134), 0x10141b, 0, 17, 0),
      ]), plain, towers);
      for (const p of towers) beacons.push({ at: new THREE.Vector3(p.x, p.height - 12 + (top + 92) * tallness(p), p.y), color: 0xff2a1e });
    }
    if (blocks.length) {
      const h = 170 + v * 40;
      place(walls(190, h, 130, 0, 34), material, blocks);
      place(merge([
        part(box(196, 8, 136), 0x68717c, 0, h, 0), part(box(36, 18, 28), 0x46505b, -50, h + 12, 20), part(box(22, 12, 22), 0x59636f, 40, h + 9, -24),
        ...[-1, 1].map((side) => part(box(192, 5, 16), 0x8a2436 + v * 0x001a22, 0, 30, side * 70)),
      ]), plain, blocks);
      // Enseigne lumineuse sur le toit.
      const sign = new THREE.PlaneGeometry(150, 26).translate(0, h + 22, 60);
      const light = new THREE.MeshBasicMaterial({ map: banner(...SIGNS[v]), side: THREE.DoubleSide, toneMapped: false });
      place(sign, light, blocks);
    }
  });
  if (beacons.length) scene.add(glows(beacons, 60));
}
const tallness = (p: Prop) => 0.7 + ((p.scale - 0.85) / 0.35) * 0.65;

/** La ville au loin, tout autour : deux rangées d'immeubles éclairés, et la lueur au-dessus. */
export function addSkyline(sky: THREE.Object3D, look: Look): void {
  for (const [layer, [radius, height, base]] of ([[7000, 1500, '#1c2544'], [5600, 900, '#121a30']] as const).entries()) {
    const map = paint(4096, 512, (c, w, h) => {
      const random = seededRandom(300 + layer);
      for (let x = 0; x < w;) {
        const width = 26 + random() * 58;
        // Le centre des affaires monte plus haut que les faubourgs.
        const district = 0.35 + 0.65 * Math.max(0, Math.sin((x / w) * Math.PI * 4 + layer * 2)) ** 2;
        const tall = h * (0.12 + 0.8 * random() ** 1.6 * district);
        c.fillStyle = base;
        c.fillRect(x, h - tall, width, tall);
        if (random() < 0.25) c.fillRect(x + width / 2 - 1, h - tall - 26, 2, 26);
        const warm = random() < 0.6;
        for (let y = h - tall + 6; y < h - 4; y += 7) {
          for (let u = x + 3; u < x + width - 4; u += 6) {
            if (random() > 0.36) continue;
            c.fillStyle = warm ? `rgba(255,214,150,${0.3 + random() * 0.6})` : `rgba(190,220,255,${0.3 + random() * 0.6})`;
            c.fillRect(u, y, 3, 3);
          }
        }
        x += width + (random() < 0.3 ? 8 : 0);
      }
      // La brume de la ville monte du sol.
      const fog = c.createLinearGradient(0, h, 0, h * 0.4);
      const haze = `#${new THREE.Color(look.haze).getHexString()}`;
      fog.addColorStop(0, `${haze}c0`);
      fog.addColorStop(1, `${haze}00`);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = fog;
      c.fillRect(0, 0, w, h);
    });
    map.repeat.x = 2;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 64, 1, true).translate(0, height / 2 - 90, 0), new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
    mesh.renderOrder = -180 + layer;
    mesh.frustumCulled = false;
    sky.add(mesh);
  }
}

/** Grande roue illuminée, posée face à la piste. */
export function bigWheel(): THREE.Group {
  const group = new THREE.Group();
  const radius = 330;
  const hub = radius + 70;
  const spokes = 24;
  const steel = new THREE.Mesh(merge([
    ...[-16, 16].map((z) => part(new THREE.TorusGeometry(radius, 4, 6, 72), 0xe8ecf4, 0, hub, z)),
    ...Array.from({ length: spokes / 2 }, (_, i) => part(box(radius * 2, 2, 2), 0xaab4c4, 0, hub, 0, [1, 1, 1], [0, 0, (i / spokes) * Math.PI * 2])),
    ...[-1, 1].flatMap((x) => [-1, 1].map((z) => part(box(12, hub * 1.09, 12), 0xd5dbe6, x * 80, hub / 2, z * 34, [1, 1, 1], [0, 0, x * 0.2]))),
    part(new THREE.CylinderGeometry(20, 20, 84, 16), 0xd5dbe6, 0, hub, 0, [1, 1, 1], [Math.PI / 2, 0, 0]),
    ...Array.from({ length: spokes }, (_, i) => part(box(26, 30, 26), i % 2 ? 0x2f6fd8 : 0xd8327a, Math.cos((i / spokes) * Math.PI * 2) * radius, hub + Math.sin((i / spokes) * Math.PI * 2) * radius - 18, 0)),
  ]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: 0x303a55 }));
  const colors = [0xff3ea0, 0x46b4ff, 0xffd24a, 0x7a5cff];
  const lights = Array.from({ length: 96 }, (_, i) => ({ at: new THREE.Vector3(Math.cos((i / 96) * Math.PI * 2) * radius, hub + Math.sin((i / 96) * Math.PI * 2) * radius, 20), color: colors[Math.floor(i / 4) % 4] }));
  for (let i = 0; i < spokes; i++) {
    for (const k of [0.3, 0.55, 0.8]) lights.push({ at: new THREE.Vector3(Math.cos((i / spokes) * Math.PI * 2) * radius * k, hub + Math.sin((i / spokes) * Math.PI * 2) * radius * k, 20), color: 0xbfd4ff });
  }
  group.add(steel, glows(lights, 42));
  return group;
}
