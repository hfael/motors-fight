import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Un matériau partagé reste partagé : le regroupement des dessins ne change pas. */
type Swap = (material: THREE.Material) => THREE.Material;

function swapper(build: (material: THREE.MeshStandardMaterial) => THREE.Material): Swap {
  const known = new Map<THREE.Material, THREE.Material>();
  return (material) => {
    if (!(material instanceof THREE.MeshStandardMaterial)) return material;
    let light = known.get(material);
    if (!light) {
      light = build(material);
      known.set(material, light);
      // Les images passent au nouveau matériau, elles ne sont pas libérées ici.
      material.dispose();
    }
    return light;
  };
}

/** Réglages communs aux deux matériaux. */
const common = (m: THREE.MeshStandardMaterial) => ({
  name: m.name, color: m.color, map: m.map, vertexColors: m.vertexColors, side: m.side, transparent: m.transparent, opacity: m.opacity,
  alphaTest: m.alphaTest, depthWrite: m.depthWrite, emissive: m.emissive, emissiveMap: m.emissiveMap, emissiveIntensity: m.emissiveIntensity,
  flatShading: m.flatShading, fog: m.fog, toneMapped: m.toneMapped,
  polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits,
});

const matt = (m: THREE.MeshStandardMaterial) => new THREE.MeshLambertMaterial(common(m));

/** Peinture sans vernis ni irisation, avec ses reflets. */
const glossy = (m: THREE.MeshStandardMaterial) =>
  new THREE.MeshStandardMaterial({
    ...common(m), roughness: m.roughness, metalness: m.metalness, roughnessMap: m.roughnessMap, metalnessMap: m.metalnessMap,
    envMap: m.envMap, envMapIntensity: m.envMapIntensity,
  });

function each(root: THREE.Object3D, change: (mesh: THREE.Mesh) => void): void {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) change(o);
  });
}

const apply = (mesh: THREE.Mesh, swap: Swap) => {
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
};

/** Décor d'un téléphone : mat, et sans ombre portée. */
export function simplifyWorld(scene: THREE.Scene): void {
  const swap = swapper(matt);
  each(scene, (mesh) => {
    apply(mesh, swap);
    mesh.castShadow = false;
  });
}

/** Géométrie ramenée dans le repère de `root`, avec la couleur du matériau dans ses sommets. */
function baked(mesh: THREE.Mesh, root: THREE.Object3D, color: THREE.Color): THREE.BufferGeometry {
  const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  const { position, normal, color: own } = source.attributes;
  const out = new THREE.BufferGeometry().setAttribute('position', position.clone()).setAttribute('normal', normal.clone());
  const colors = new Float32Array(position.count * 3);
  const shade = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    shade.setRGB(own ? own.getX(i) : 1, own ? own.getY(i) : 1, own ? own.getZ(i) : 1).multiply(color).toArray(colors, i * 3);
  }
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return out.applyMatrix4(new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld));
}

/** Soude les pièces unies d'un adversaire : une par roue et une pour le reste, au lieu d'une vingtaine. */
function weld(car: THREE.Group): void {
  car.updateMatrixWorld(true);
  const groups = new Map<THREE.Object3D, THREE.Mesh[]>();
  each(car, (mesh) => {
    const m = mesh.material;
    if (!(m instanceof THREE.MeshLambertMaterial) || m.map || m.transparent || m.emissive.getHex() !== 0 || m.flatShading || m.side !== THREE.FrontSide) return;
    let root: THREE.Object3D = mesh;
    while (root !== car && !root.name.startsWith('wheel-')) root = root.parent!;
    groups.set(root, [...(groups.get(root) ?? []), mesh]);
  });
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const [root, meshes] of groups) {
    const geometry = mergeGeometries(meshes.map((mesh) => baked(mesh, root, (mesh.material as THREE.MeshLambertMaterial).color)));
    for (const mesh of meshes) mesh.removeFromParent();
    for (const used of new Set(meshes.map((mesh) => mesh.geometry))) used.dispose();
    root.add(new THREE.Mesh(geometry, material));
  }
}

/** Voiture d'un téléphone : la carrosserie garde ses reflets, le reste devient mat, et elle seule fait de l'ombre. */
export function simplifyCar(car: THREE.Group, rival: boolean): void {
  const [shiny, plain] = [swapper(glossy), swapper(matt)];
  each(car, (mesh) => {
    const body = mesh.parent === car && mesh.material instanceof THREE.MeshPhysicalMaterial;
    apply(mesh, body ? shiny : plain);
    mesh.castShadow = body;
  });
  if (rival) weld(car);
}
