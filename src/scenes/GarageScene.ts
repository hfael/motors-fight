import Phaser from 'phaser';
import { computeStats, MAX_UPGRADE_LEVEL } from '../core/car';
import { buyCar, buyUpgrade, CAR_PRICES, COLORS, FIXED_LOOKS, ownsCar, setAppearance, upgradePrice, type Look } from '../core/garage';
import { canUse, REWARDS, TRACK_REWARDS, type Reward } from '../core/rewards';
import { TRACKS } from '../core/track';
import { loadSave, writeSave } from '../core/save';
import type { BodyKit, CarModel, CarSetup, Livery, PaintFinish, RimColor, SaveData, SpoilerStyle, UpgradeKind, WheelStyle } from '../core/types';
import { CAR_MODELS } from '../three/cars';
import { GarageView } from '../three/garageView';
import { hideStage } from '../three/stage';
import { accent, displayFont, muted, panel } from '../ui/menuStyle';
import { textButton } from '../ui/textButton';
import { TOUCH } from '../ui/touch';

const MODELS = Object.fromEntries(CAR_MODELS.map((m) => [m.value, m.label])) as Record<CarModel, string>;
const WHEELS: Record<WheelStyle, string> = { classic: 'Classiques', sport: 'Sport', star: 'Étoile', mesh: 'Nid d’abeille', turbine: 'Turbine' };
const SPOILERS: Record<SpoilerStyle, string> = { none: 'Aucun', duck: 'Béquet', small: 'Petit', large: 'Grand', double: 'Biplan' };
const LIVERIES: Record<Livery, string> = { none: 'Aucune', stripes: 'Bandes', bicolor: 'Bicolore', racing: 'Course', flames: 'Flammes', camo: 'Camouflage' };
const KITS: Record<BodyKit, string> = { none: 'Aucun', street: 'Route', race: 'Course', wide: 'Ailes larges', extreme: 'Extrême' };
const FINISHES: Record<PaintFinish, string> = { gloss: 'Brillante', matte: 'Mate', metal: 'Métallisée', pearl: 'Nacrée', chrome: 'Chrome' };
const RIMS: Record<RimColor | 'stock', string> = { stock: 'Origine', silver: 'Argent', black: 'Noir', gold: 'Or', white: 'Blanc', red: 'Rouge', body: 'Carrosserie' };
/** Teintes des détails : décoration, étriers et éclairage. */
const TINTS = [0xffffff, 0x15171b, 0xe5202b, 0xff7a00, 0xffd400, 0x22c55e, 0x00d5ff, 0x2962ff, 0xa53dff, 0xff3fa4];
const TABS = TOUCH
  ? { car: 'Voiture', body: 'Carrosserie', paint: 'Peinture', livery: 'Décoration', details: 'Roues', lights: 'Détails', engine: 'Moteur' }
  : { car: 'Voiture', body: 'Carrosserie', paint: 'Peinture', details: 'Roues et détails', engine: 'Moteur' };
/** Sur téléphone, les réglages sont agrandis pour les doigts et répartis sur plus d'onglets. */
const PANEL = { x: 478, y: 178, scale: 1.3 };
type Tab = 'car' | 'body' | 'paint' | 'livery' | 'details' | 'lights' | 'engine';
const [LEFT, RIGHT] = [640, 1244];
/** Hauteur du premier réglage, sous les onglets. */
const START = 168;
const PAINTS = [...COLORS, ...REWARDS.flatMap((r) => (r.kind === 'color' ? [{ value: r.value, label: r.label }] : []))];
const UPGRADES: Record<UpgradeKind, string> = { engine: 'Moteur', tires: 'Pneus', brakes: 'Freins' };

export class GarageScene extends Phaser.Scene {
  private save!: SaveData;
  private view!: GarageView;
  private back = 'menu';
  /** Voiture regardée sans la posséder. */
  private preview: CarModel | null = null;
  private hint!: Phaser.GameObjects.Text;
  private tab: Tab = 'car';
  /** Hauteur où se pose le prochain réglage. */
  private y = 0;

  constructor() {
    super('garage');
  }

  create(data: { back?: string }): void {
    this.back = data.back ?? 'menu';
    this.save = loadSave();
    this.preview = null;
    this.view = new GarageView();
    this.events.once('back', () => this.scene.start(this.back));
    this.events.once('shutdown', () => {
      this.events.off('back');
      this.view.dispose();
      hideStage();
    });
    this.draw();
  }

  update(_time: number, delta: number): void {
    this.view.update(Math.min(delta / 1000, 0.1));
  }

  private apply(save: SaveData | null): void {
    if (!save) return;
    this.save = save;
    this.preview = null;
    writeSave(save);
    this.draw();
  }

  private draw(): void {
    this.children.removeAll(true);
    panel(this, TOUCH ? 38 : 616, 88, TOUCH ? 1204 : 646, 64);
    panel(this, TOUCH ? 454 : 616, 157, TOUCH ? 808 : 646, 493, 0.88);
    panel(this, 40, 468, TOUCH ? 402 : 555, this.preview ? 167 : 144, 0.88);
    accent(this, 40, 30, 45);
    this.hint = this.label(640, 672, '', 20).setColor('#ffd166');
    const { money } = this.save;
    const setup = this.preview ? { ...this.save.setup, model: this.preview } : this.save.setup;
    const fixed = (key: keyof CarSetup) => FIXED_LOOKS[setup.model]?.includes(key) ?? false;
    this.label(62, 24, 'GARAGE', 46).setFontFamily(displayFont).setFontStyle('bold italic').setPadding(0, 0, 8, 0);
    this.label(1220, 37, `${money.toLocaleString('fr-FR')} crédits`, 26).setOrigin(1, 0).setColor('#ffcf7e');

    this.view.setCar(setup);
    const stats = computeStats(setup);
    this.label(60, 482, MODELS[setup.model].toUpperCase(), 34).setFontFamily(displayFont).setFontStyle('bold');
    this.label(60, 534, `${Math.round(stats.maxSpeed * 0.45)} km/h`, 24).setFontStyle('bold');
    this.label(213, 534, `${Math.round(stats.grip * 100)} %`, 24).setFontStyle('bold');
    this.label(60, 564, 'VITESSE', 14).setColor(muted);
    this.label(213, 564, 'ADHÉRENCE', 14).setColor(muted);

    const change = (c: Partial<Look>) => this.apply(setAppearance(this.save, c));
    this.sale(money);
    this.tabs();
    const before = new Set(this.children.list);
    if (this.tab === 'car') {
      this.choices('Modèle', MODELS, setup.model, (model) => {
        if (ownsCar(this.save, model)) return change({ model });
        this.preview = model;
        this.draw();
      });
      this.label(LEFT, this.y, 'Numéro de course', 20);
      const number = setup.number ?? 0;
      const pick = (n: number) => change({ number: (n + 100) % 100 || undefined });
      [[-10, '−10'], [-1, '−'], [1, '+'], [10, '+10']].forEach(([step, text], i) => {
        textButton(this, [LEFT + 36, LEFT + 110, LEFT + 250, LEFT + 324][i], this.y + 54, text as string, () => pick(number + (step as number))).setFontSize(22).setPadding(16, 8);
      });
      this.label(LEFT + 180, this.y + 54, number ? String(number) : '–', 30).setOrigin(0.5);
      this.y += 110;
      textButton(this, LEFT, this.y + 24, 'Tenue au hasard', () => this.shuffle()).setOrigin(0, 0.5).setFontSize(22).setPadding(18, 10);
    }
    if (this.tab === 'body') {
      this.choices('Kit carrosserie', KITS, setup.kit, (kit) => change({ kit }), 'kit');
      if (!fixed('spoiler')) this.choices('Aileron', SPOILERS, setup.spoiler, (spoiler) => change({ spoiler }));
    }
    if (this.tab === 'paint') {
      if (fixed('color')) this.label(LEFT, this.y, 'Cette voiture reste en noir mat.', 20);
      else {
        this.label(LEFT, this.y, 'Couleur', 20);
        PAINTS.forEach(({ value }, i) => {
          const locked = !canUse(this.save, 'color', value);
          const swatch = this.swatch(i, value, value === setup.color, locked);
          if (locked) this.explain(swatch, 'color', value);
          else swatch.on('pointerup', () => change({ color: value }));
        });
        this.y += 50 + 50 * Math.ceil(PAINTS.length / 11);
      }
      if (!fixed('finish')) this.choices('Finition', FINISHES, setup.finish ?? 'gloss', (finish) => change({ finish }));
    }
    if (this.tab === (TOUCH ? 'livery' : 'paint')) {
      if (!fixed('livery')) this.choices('Décoration', LIVERIES, setup.livery, (livery) => change({ livery }), 'livery');
      if (!fixed('accent')) this.tints('Couleur de la décoration', 'Auto', setup.accent, (accent) => change({ accent }));
    }
    if (this.tab === 'details') {
      this.choices('Jantes', WHEELS, setup.wheels, (wheels) => change({ wheels }));
      this.choices('Couleur des jantes', RIMS, setup.rim ?? 'stock', (rim) => change({ rim: rim === 'stock' ? undefined : rim }));
    }
    if (this.tab === (TOUCH ? 'lights' : 'details')) {
      this.tints('Étriers de frein', 'Origine', setup.caliper, (caliper) => change({ caliper }));
      this.tints('Éclairage sous la voiture', 'Aucun', setup.neon, (neon) => change({ neon }));
    }
    if (this.tab === 'engine') this.upgrades(setup, money);
    if (TOUCH) this.enlarge(this.children.list.filter((o) => !before.has(o)));
    textButton(this, 140, 663, '‹  Retour', () => this.scene.start(this.back)).setFontSize(25);
  }

  /** Agrandit les réglages, à droite de la voiture. */
  private enlarge(settings: Phaser.GameObjects.GameObject[]): void {
    const { x, y, scale } = PANEL;
    for (const o of settings) if (o instanceof Phaser.GameObjects.Text) o.setResolution(o.style.resolution * scale);
    this.add.container(x - LEFT * scale, y - START * scale, settings).setScale(scale);
  }

  private upgrades(setup: CarSetup, money: number): void {
    (Object.keys(UPGRADES) as UpgradeKind[]).forEach((kind, i) => {
      const y = this.y + 26 + i * 64;
      const level = setup.upgrades[kind];
      this.label(LEFT, y - 14, UPGRADES[kind], 24);
      for (let n = 0; n < MAX_UPGRADE_LEVEL; n++) this.add.rectangle(790 + n * 46, y, 38, 14, n < level ? 0xe5383b : 0x6b7583);
      const price = upgradePrice(kind, level);
      if (price === null) this.label(960, y - 13, 'Au maximum', 22);
      else if (price > money) this.label(960, y - 13, `${price} crédits`, 22).setAlpha(0.5);
      else textButton(this, 1060, y, `Acheter, ${price}`, () => this.apply(buyUpgrade(this.save, kind))).setFontSize(22).setPadding(18, 8);
    });
  }

  private tabs(): void {
    let x = TOUCH ? 60 : LEFT;
    for (const [value, label] of Object.entries(TABS) as [Tab, string][]) {
      const button = textButton(this, x, 120, label, () => {
        this.tab = value;
        this.draw();
      }).setOrigin(0, 0.5).setFontSize(TOUCH ? 26 : 18).setPadding(TOUCH ? 17 : 10, TOUCH ? 16 : 11);
      if (value === this.tab) button.setBackgroundColor('#b52237').disableInteractive();
      x += button.width + 6;
    }
    this.y = START;
  }

  /** Tire une apparence complète parmi ce que le joueur peut utiliser. */
  private shuffle(): void {
    const one = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
    const keys = <T extends string>(options: Record<T, string>) => Object.keys(options) as T[];
    const rim = one(keys(RIMS));
    this.apply(setAppearance(this.save, {
      color: one(PAINTS.filter(({ value }) => canUse(this.save, 'color', value))).value,
      finish: one(keys(FINISHES)),
      livery: one(keys(LIVERIES).filter((value) => canUse(this.save, 'livery', value))),
      kit: one(keys(KITS).filter((value) => canUse(this.save, 'kit', value))),
      accent: one([undefined, ...TINTS]),
      wheels: one(keys(WHEELS)),
      spoiler: one(keys(SPOILERS)),
      rim: rim === 'stock' ? undefined : rim,
      caliper: one(TINTS),
      neon: one([undefined, ...TINTS]),
      number: 1 + Math.floor(Math.random() * 99),
    }));
  }

  /** Prix de la voiture regardée, avec l'achat si les crédits suffisent. */
  private sale(money: number): void {
    const model = this.preview;
    if (!model) return;
    const price = CAR_PRICES[model] ?? 0;
    if (money < price) this.label(60, 599, `${price} crédits · Il en manque ${price - money}`, 22).setColor('#ffd166');
    else textButton(this, 60, 609, `Acheter la ${MODELS[model]}, ${price} crédits`, () => this.apply(buyCar(this.save, model)), 'primary').setOrigin(0, 0.5).setFontSize(24).setPadding(18, 10);
  }

  private label(x: number, y: number, text: string, size: number): Phaser.GameObjects.Text {
    return this.add.text(x, y, text, { fontFamily: 'sans-serif', fontSize: `${size}px`, color: '#ffffff' });
  }

  /** Pastille de couleur, à sa place sur des rangées de onze. */
  private swatch(i: number, color: number, chosen: boolean, locked = false): Phaser.GameObjects.Arc {
    const swatch = this.add.circle(LEFT + 20 + (i % 11) * 52, this.y + 52 + Math.floor(i / 11) * 50, 19, color, locked ? 0.3 : 1);
    return swatch.setStrokeStyle(4, 0xffffff, chosen ? 1 : 0.15).setInteractive({ useHandCursor: !locked });
  }

  /** Rangée de teintes, avec un premier bouton pour revenir à l'origine. */
  private tints(title: string, none: string, current: number | undefined, onPick: (value: number | undefined) => void): void {
    this.label(LEFT, this.y, title, 20);
    TINTS.forEach((value, i) => this.swatch(i, value, value === current).on('pointerup', () => onPick(value)));
    const button = textButton(this, RIGHT, this.y + 8, none, () => onPick(undefined)).setOrigin(1, 0.5).setFontSize(18).setPadding(10, 6);
    if (current === undefined) button.setColor('#101826').setBackgroundColor('#e3ebf7').disableInteractive();
    this.y += 90;
  }

  /** Boutons au choix, qui passent à la ligne au bord de l'écran. */
  private choices<T extends string>(title: string, options: Record<T, string>, current: T, onPick: (value: T) => void, reward?: 'livery' | 'kit'): void {
    this.label(LEFT, this.y, title, 20);
    let x = LEFT;
    this.y += 50;
    (Object.keys(options) as T[]).forEach((value) => {
      const button = textButton(this, x, this.y, options[value], () => onPick(value)).setFontSize(20).setPadding(13, 8).setOrigin(0, 0.5);
      if (x + button.width > RIGHT) {
        this.y += 48;
        button.setPosition(LEFT, this.y);
      }
      x = button.x + button.width + 8;
      if (value === current) button.setColor('#101826').setBackgroundColor('#e3ebf7').disableInteractive();
      else if (reward && !canUse(this.save, reward, value as Reward['value'])) {
        button.off('pointerup').off('pointerover').off('pointerout').setAlpha(0.4);
        this.explain(button, reward, value as Reward['value']);
      }
    });
    this.y += 38;
  }

  /** Au survol ou au clic d'un élément verrouillé, dit comment le gagner. */
  private explain(target: Phaser.GameObjects.GameObject, kind: Reward['kind'], value: Reward['value']): void {
    const show = () => {
      for (const track of TRACKS) {
        const { podium, win } = TRACK_REWARDS[track.id] ?? {};
        const match = (r?: Reward) => r?.kind === kind && r.value === value;
        if (match(podium)) this.hint.setText(`À gagner : podium sur ${track.name}`);
        if (match(win)) this.hint.setText(`À gagner : victoire sur ${track.name}`);
      }
    };
    target.on('pointerover', show).on('pointerdown', show).on('pointerout', () => this.hint.setText(''));
  }
}
