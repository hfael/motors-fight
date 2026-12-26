import * as THREE from 'three';
import { merge, part } from './parts';

/** Étapes de l'arrêt, en avancement de 0 à 1. */
const JACK_IN: Span = [0, 0.09];
const RAISE: Span = [0.08, 0.16];
const LOOSEN: Span = [0.15, 0.3];
const OLD_OFF: Span = [0.31, 0.46];
const NEW_ON: Span = [0.42, 0.6];
const TIGHTEN: Span = [0.62, 0.77];
const DROP: Span = [0.83, 0.89];
const LEAVE: Span = [0.88, 1];
/** Chaque roue a son équipe, un peu décalée des autres. */
const DELAY = [0.012, 0, 0.026, 0.018];

/** Avancements où une visseuse se met à tourner, pour le son. */
export const WHEEL_GUNS: readonly number[] = [LOOSEN, TIGHTEN].flatMap(([from]) => DELAY.map((d) => from + d)).sort((a, b) => a - b);

const LIFT = 2.4;
const THIGH = 5.9;
const SHIN = 5.7;
const ARM = 4.2;
const BLACK = 0x1b1d21;

type Span = readonly [from: number, to: number];
type Vec = THREE.Vector3;
const vec = (x = 0, y = 0, z = 0): Vec => new THREE.Vector3(x, y, z);
const UP = vec(0, 1, 0);
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

/** Avancement dans une étape, de 0 à 1, avec un départ et une fin en douceur. */
function during([from, to]: Span, t: number): number {
  const k = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return k * k * (3 - 2 * k);
}

/** Position sur un trajet : une suite de points et l'avancement où chacun est atteint. */
function along(path: [at: number, point: Vec][], t: number): Vec {
  let place = path[0][1].clone();
  for (let i = 1; i < path.length; i++) place = place.lerp(path[i][1], during([path[i - 1][0], path[i][0]], t));
  return place;
}

/** Ce qu'il faut pour dessiner une personne : où elle est, ce qu'elle regarde, sa posture et ses mains. */
interface Pose {
  x: number;
  z: number;
  look: Vec;
  /** 0 debout, 1 un genou presque au sol. */
  crouch: number;
  lean: number;
  hands: [Vec, Vec];
}

/** Pièces répétées d'un personnage à l'autre, dessinées en une fois. */
class Pieces {
  readonly mesh: THREE.InstancedMesh;
  private count = 0;

  constructor(geometry: THREE.BufferGeometry, max: number, roughness = 0.75) {
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness }), max);
    this.mesh.castShadow = true;
    // Les personnes bougent : la zone calculée au départ ne serait plus la bonne.
    this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.count = 0;
  }

  add(matrix: THREE.Matrix4, color: THREE.Color): void {
    this.mesh.setMatrixAt(this.count, matrix);
    this.mesh.setColorAt(this.count++, color);
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/** Mécaniciens en combinaison et casque. Les genoux et les coudes se plient d'après la place des pieds et des mains. */
class Crew {
  readonly group = new THREE.Group();
  private readonly limbs: Pieces;
  private readonly torsos: Pieces;
  private readonly helmets: Pieces;
  private readonly shoes: Pieces;
  private readonly gloves: Pieces;
  private readonly suit: THREE.Color;
  private readonly plain = new THREE.Color(0xffffff);

  constructor(people: number, color: number) {
    this.suit = new THREE.Color(color);
    // Membre d'une unité de long, un peu plus fin vers le bout.
    this.limbs = new Pieces(part(new THREE.CylinderGeometry(0.8, 1, 1, 10), 0xffffff, 0, 0.5), people * 8);
    this.torsos = new Pieces(merge([
      part(new THREE.CylinderGeometry(2.75, 2.15, 5.6, 12), 0xffffff, 0, 3.9, 0, [1, 1, 0.66]),
      part(new THREE.SphereGeometry(2.75, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0xffffff, 0, 6.65, 0, [1, 0.42, 0.66]),
      part(new THREE.CylinderGeometry(2.2, 2.2, 1.8, 12), 0xffffff, 0, 0.4, 0, [1, 1, 0.72]),
      part(new THREE.CylinderGeometry(2.26, 2.24, 0.7, 12), 0x23262b, 0, 1.3, 0, [1, 1, 0.7]),
      part(new THREE.CylinderGeometry(2.72, 2.6, 1, 12), 0x202227, 0, 5.1, 0, [1.015, 1, 0.68]),
    ]), people);
    this.helmets = new Pieces(merge([
      part(new THREE.SphereGeometry(2.15, 16, 12), 0xf4f4f2, 0, 0, 0, [0.92, 1.02, 1.06]),
      part(new THREE.SphereGeometry(2.2, 14, 6, Math.PI * 0.12, Math.PI * 0.76, Math.PI * 0.38, Math.PI * 0.2), 0x0b0e12, 0, 0, 0.06, [0.92, 1.02, 1.06]),
      part(box(0.7, 0.35, 4), color, 0, 2.05, -0.2),
    ]), people, 0.3);
    this.shoes = new Pieces(part(box(1.7, 1.2, 3.5), BLACK, 0, 0.6, 0.7), people * 2);
    this.gloves = new Pieces(part(new THREE.SphereGeometry(0.85, 8, 6), BLACK), people * 2);
    this.group.add(...this.all.map((pieces) => pieces.mesh));
  }

  private get all(): Pieces[] {
    return [this.limbs, this.torsos, this.helmets, this.shoes, this.gloves];
  }

  draw(poses: Pose[]): void {
    for (const pieces of this.all) pieces.begin();
    for (const pose of poses) this.person(pose);
    for (const pieces of this.all) pieces.end();
  }

  private person({ x, z, look, crouch, lean, hands }: Pose): void {
    const ahead = vec(look.x - x, 0, look.z - z).normalize();
    const side = vec().crossVectors(UP, ahead);
    const at = (forward: number, up: number, right: number) => vec(x, up, z).addScaledVector(ahead, forward).addScaledVector(side, right);
    const spine = UP.clone().multiplyScalar(Math.cos(lean)).addScaledVector(ahead, Math.sin(lean));
    const hip = at(-1.6 * crouch - 2.4 * Math.sin(lean) * (1 - crouch), 11.7 - 6.4 * crouch, 0);
    const chest = hip.clone().addScaledVector(spine, 6.5);
    this.torsos.add(basis(side, spine, hip), this.suit);

    const head = hip.clone().addScaledVector(spine, 9.4);
    // La tête reste tournée vers le travail.
    const gaze = look.clone().sub(head).normalize();
    const across = vec().crossVectors(UP, gaze).normalize();
    this.helmets.add(basis(across, vec().crossVectors(gaze, across), head), this.plain);

    for (const [i, s] of [-1, 1].entries()) {
      // Un pied devant et l'autre derrière, dès qu'on se baisse.
      const foot = at(s * 2.7 * crouch, 0, s * (1.5 + 0.6 * crouch));
      const ankle = foot.clone().add(vec(0, 0.9, 0));
      const thigh = hip.clone().addScaledVector(side, s * 1.25);
      const knee = joint(thigh, ankle, THIGH, SHIN, ahead);
      this.limb(thigh, knee, 1.3);
      this.limb(knee, ankle, 1);
      this.shoes.add(basis(side, UP, foot), this.plain);

      const shoulder = chest.clone().addScaledVector(side, s * 2.75);
      const hand = hands[i];
      const reach = hand.clone().sub(shoulder);
      if (reach.length() > ARM * 1.98) hand.copy(shoulder).add(reach.setLength(ARM * 1.98));
      const elbow = joint(shoulder, hand, ARM, ARM, vec(0, -1, 0).addScaledVector(side, s * 0.7));
      this.limb(shoulder, elbow, 0.98);
      this.limb(elbow, hand, 0.8);
      this.gloves.add(new THREE.Matrix4().setPosition(hand), this.plain);
    }
  }

  private limb(from: Vec, to: Vec, radius: number): void {
    const direction = to.clone().sub(from);
    const length = direction.length();
    const turn = new THREE.Quaternion().setFromUnitVectors(UP, direction.divideScalar(length));
    this.limbs.add(new THREE.Matrix4().compose(from, turn, vec(radius, length, radius)), this.suit);
  }
}

/** Repère dont l'axe x va vers `x` et l'axe y vers `y`. */
function basis(x: Vec, y: Vec, origin: Vec): THREE.Matrix4 {
  return new THREE.Matrix4().makeBasis(x, y, vec().crossVectors(x, y)).setPosition(origin);
}

/** Place du genou ou du coude, entre deux points, plié vers `toward`. */
function joint(from: Vec, to: Vec, first: number, second: number, toward: Vec): Vec {
  const line = to.clone().sub(from);
  const length = Math.min(line.length(), first + second - 0.01);
  line.normalize();
  const bend = toward.clone().addScaledVector(line, -toward.dot(line)).normalize();
  const run = (length ** 2 + first ** 2 - second ** 2) / (2 * length);
  return from.clone().addScaledVector(line, run).addScaledVector(bend, Math.sqrt(Math.max(0, first ** 2 - run ** 2)));
}

function tool(parts: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25 }));
  mesh.castShadow = true;
  return mesh;
}

/** Visseuse : la douille est à l'origine et la poignée vers +z. */
const gunModel = () => tool([
  part(new THREE.CylinderGeometry(0.62, 0.62, 1.6, 10), 0xc9ced3, 0, 0, 0.8, [1, 1, 1], [Math.PI / 2, 0, 0]),
  part(new THREE.CylinderGeometry(1.05, 1.2, 3.6, 12), 0xd8a41c, 0, 0, 3.3, [1, 1, 1], [Math.PI / 2, 0, 0]),
  part(box(0.9, 3.2, 1.2), BLACK, 0, -1.8, 4.2),
]);

/** Cric de stand : la tête est à l'origine, le long manche part vers +x. */
const jackModel = () => tool([
  part(box(2.4, 0.9, 8), 0xc8322b, 0.4, 0),
  part(box(12, 1, 1.4), 0xc8322b, 6, -0.2, 0, [1, 1, 1], [0, 0, 0.06]),
  part(new THREE.CylinderGeometry(1.5, 1.5, 6, 14), BLACK, 5, 0.2, 0, [1, 1, 1], [Math.PI / 2, 0, 0]),
  part(box(9.5, 0.8, 0.8), 0xd9dde0, 15.6, 3, 0, [1, 1, 1], [0, 0, 0.72]),
  part(box(0.8, 0.8, 7), BLACK, 19.1, 6, 0),
]);

export interface PitCrew {
  /** À ajouter à la scène. L'équipe reste où on l'a placée, même quand la voiture repart. */
  group: THREE.Group;
  /** Installe l'équipe autour d'un emplacement : la voiture arrêtée, ou tout objet posé à sa place. */
  place(at: THREE.Object3D): void;
  /**
   * Montre l'arrêt à cet avancement : 0, l'équipe attend ; 1, la voiture peut partir.
   * À appeler après avoir posé la voiture au sol : le cric la soulève, et ses roues sont démontées puis remontées.
   */
  pose(progress: number): void;
  /** Retire l'équipe et remet les roues en place. */
  remove(): void;
}

/** Équipe des stands : quatre postes de trois mécaniciens, deux crics et le porteur du panneau. */
export function createPitCrew(car: THREE.Group, color: number): PitCrew {
  const group = new THREE.Group();
  const crew = new Crew(15, color);
  group.add(crew.group);

  const wheels = ['fl', 'fr', 'rl', 'rr'].flatMap((name, i) => {
    const wheel = car.getObjectByName(`wheel-${name}`);
    if (!wheel) return [];
    const [old, fresh, gun] = [wheel.clone(), wheel.clone(), gunModel()];
    group.add(old, fresh, gun);
    return [{ wheel, old, fresh, gun, home: wheel.position.clone(), side: Math.sign(wheel.position.z), delay: DELAY[i] }];
  });
  const jacks = [jackModel(), jackModel()];
  jacks[1].rotation.y = Math.PI;
  const paddle = new THREE.MeshStandardMaterial({ color: 0xd21f26, roughness: 0.5 });
  const sign = new THREE.Group().add(
    tool([part(new THREE.CylinderGeometry(0.35, 0.35, 15, 8), 0xe8eaec, 0, 7.5), part(new THREE.CylinderGeometry(3.9, 3.9, 0.5, 24), 0xf4f4f2, 0, 17.5, 0, [1, 1, 1], [0, 0, Math.PI / 2])]),
    new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.7, 24).rotateZ(Math.PI / 2).translate(0, 17.5, 0), paddle),
  );
  group.add(...jacks, sign);

  /** Les trois mécaniciens d'une roue. */
  function change({ wheel, old, fresh, gun, home, side, delay }: (typeof wheels)[number], progress: number, lift: number): Pose[] {
    const t = progress - delay;
    const raised = home.clone().setY(home.y + lift);
    const beside = (x: number, y: number, out: number) => vec(home.x + x, y, home.z + side * out);

    // L'ancienne roue sort et part vers l'avant, la neuve arrive de l'arrière.
    old.position.copy(along([[OLD_OFF[0], raised], [OLD_OFF[0] + 0.05, beside(0, raised.y, 5)], [OLD_OFF[1], beside(9.5, home.y, 8)]], t));
    fresh.position.copy(along([[NEW_ON[0], beside(-9.5, 6.4, 7.5)], [NEW_ON[1] - 0.05, beside(0, raised.y, 5)], [NEW_ON[1], raised]], t));
    const mounted = t >= NEW_ON[1];
    wheel.visible = t < OLD_OFF[0] || mounted;
    old.visible = t >= OLD_OFF[0];
    fresh.visible = !mounted;

    const working = (span: Span) => during([span[0] - 0.05, span[0]], t) * (1 - during([span[1], span[1] + 0.04], t));
    const effort = Math.max(working(LOOSEN), working(TIGHTEN));
    // La visseuse tremble quand elle frappe.
    const shake = effort > 0.95 ? Math.sin(progress * 900) * 0.12 : 0;
    const hub = beside(shake, raised.y + shake, 2.2);
    const rest = beside(1.5, 6, 8.2);
    gun.position.copy(rest.lerp(hub, effort));
    gun.rotation.y = side > 0 ? 0 : Math.PI;
    const grip = gun.position.clone().add(vec(0, -1.6, side * 4.2));
    const ending = during(LEAVE, t);
    // À la fin, tous s'écartent.
    const away = 5 * ending;
    // Le bras le plus proche de l'avant de la voiture est à droite d'un côté, à gauche de l'autre.
    const pair = (front: Vec, back: Vec): [Vec, Vec] => (side > 0 ? [front, back] : [back, front]);
    const hold = (center: Vec) => pair(center.clone().add(vec(3.7, 0.4, side * 1.4)), center.clone().add(vec(-3.7, 0.4, side * 1.4)));

    const gunner: Pose = {
      x: home.x, z: home.z + side * (12.6 + away), look: home, crouch: 1 - 0.7 * ending, lean: 0.35 + 0.22 * effort,
      hands: pair(gun.position.clone().add(vec(0, 0.6, side * 3)), grip),
    };
    // Avant de prendre la roue, il s'y tient prêt.
    const taken = t < OLD_OFF[0] ? beside(4, raised.y + 0.6, 3.6) : old.position;
    const remover: Pose = {
      x: old.position.x + 2 + (t < OLD_OFF[0] ? 6 : 0), z: home.z + side * (11.5 + during(OLD_OFF, t) * 3.5 + away), look: taken.clone(), crouch: 0.85, lean: 0.5,
      hands: t < OLD_OFF[0] ? pair(taken.clone().add(vec(1, 0, side * 1.5)), taken.clone().add(vec(-1.5, 0, side * 1.5))) : hold(old.position),
    };
    const free = during([NEW_ON[1], NEW_ON[1] + 0.06], t);
    const carrier: Pose = {
      x: home.x - 9 + 5 * during(NEW_ON, t) - 6 * free, z: home.z + side * (14.6 - 2.2 * during(NEW_ON, t) + 2 * free + away), look: home, crouch: 0.35 + 0.5 * during(NEW_ON, t) - 0.7 * free, lean: 0.35 - 0.3 * free,
      hands: hold(fresh.position),
    };
    if (free > 0) {
      // Roue posée : il lève un bras.
      const [low, high] = [vec(carrier.x + 2, 10, carrier.z - side * 2), vec(carrier.x - 2, 10 + 14 * free, carrier.z - side)];
      carrier.hands = pair(carrier.hands[side > 0 ? 0 : 1].lerp(low, free), carrier.hands[side > 0 ? 1 : 0].lerp(high, free));
    }
    return [gunner, remover, carrier];
  }

  /** Porteur de cric, devant (1) ou derrière (-1) la voiture. */
  function jack(end: 1 | -1, progress: number): Pose {
    const mesh = jacks[end > 0 ? 0 : 1];
    const nose = end * 26.5;
    const [entering, leaving] = [during(JACK_IN, progress), during(LEAVE, progress)];
    // Devant, il recule puis s'écarte. Derrière, il vient du côté, la voiture étant arrivée par là.
    const out = end > 0 ? leaving : Math.max(1 - entering, leaving);
    const x = nose + end * (4 * (1 - entering) + 6 * Math.min(1, leaving * 2));
    const z = -24 * Math.max(0, out * 1.4 - 0.4);
    const push = during(RAISE, progress) * (1 - during(DROP, progress));
    mesh.position.set(x, 1.9 + LIFT * push * 0.6, z);
    mesh.rotation.z = -0.1 * push;
    const handle = vec(x + end * 19.1, 7.9 - 1.2 * push, z);
    const hands: [Vec, Vec] = [handle.clone().add(vec(0, 0, end * 2.6)), handle.clone().add(vec(0, 0, -end * 2.6))];
    return { x: x + end * 23.5, z, look: vec(x, 6, z), crouch: 0.16 + 0.16 * push, lean: 0.42 + 0.18 * push, hands };
  }

  /** Le panneau barre la route, puis se lève quand tout est prêt. */
  function signal(progress: number): Pose {
    const go = during([0.9, 0.96], progress);
    const [x, z] = [35, 21];
    sign.position.set(x, 9.5 + 3 * go, z - 2.4);
    sign.rotation.x = -0.95 * (1 - go);
    paddle.color.set(go > 0.5 ? 0x22b14c : 0xd21f26);
    const along = vec(0, 1, 0).applyEuler(sign.rotation);
    return { x, z, look: vec(18, 9, 0), crouch: 0, lean: 0.05, hands: [sign.position.clone(), sign.position.clone().addScaledVector(along, 3)] };
  }

  return {
    group,
    place(at) {
      group.position.copy(at.position);
      group.quaternion.copy(at.quaternion);
    },
    pose(progress) {
      const lift = LIFT * during(RAISE, progress) * (1 - during(DROP, progress));
      if (progress > 0 && progress < 1) car.position.y = group.position.y + lift;
      crew.draw([...wheels.flatMap((w) => change(w, progress, lift)), jack(1, progress), jack(-1, progress), signal(progress)]);
    },
    remove() {
      for (const { wheel } of wheels) wheel.visible = true;
      group.removeFromParent();
      // Les roues copiées partagent leurs formes avec la voiture : on ne les libère pas.
      const own = [crew.group, ...jacks, sign, ...wheels.map((w) => w.gun)];
      for (const root of own) {
        root.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          if (o instanceof THREE.InstancedMesh) o.dispose();
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        });
      }
    },
  };
}
