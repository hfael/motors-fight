import Phaser from 'phaser';
import { computeStats, MAX_UPGRADE_LEVEL } from '../core/car';
import { buyUpgrade, COLORS, setAppearance, upgradePrice } from '../core/garage';
import { isUnlocked, REWARDS, TRACK_REWARDS, type Reward } from '../core/rewards';
import { TRACKS } from '../core/track';
import { loadSave, writeSave } from '../core/save';
import type { BodyKit, CarModel, Livery, SaveData, SpoilerStyle, UpgradeKind, WheelStyle } from '../core/types';
import { CAR_MODELS } from '../three/cars';
import { GarageView } from '../three/garageView';
import { hideStage } from '../three/stage';
import { textButton } from '../ui/textButton';

const MODELS = Object.fromEntries(CAR_MODELS.map((m) => [m.value, m.label])) as Record<CarModel, string>;
const WHEELS: Record<WheelStyle, string> = { classic: 'Classiques', sport: 'Sport', star: 'Étoile' };
const SPOILERS: Record<SpoilerStyle, string> = { none: 'Aucun', small: 'Petit', large: 'Grand' };
const LIVERIES: Record<Livery, string> = { none: 'Aucune', stripes: 'Bandes', bicolor: 'Bicolore', racing: 'Course' };
const KITS: Record<BodyKit, string> = { none: 'Aucun', street: 'Route', race: 'Course' };
const PAINTS = [...COLORS, ...REWARDS.flatMap((r) => (r.kind === 'color' ? [{ value: r.value, label: r.label }] : []))];
const UPGRADES: Record<UpgradeKind, string> = { engine: 'Moteur', tires: 'Pneus', brakes: 'Freins' };

export class GarageScene extends Phaser.Scene {
  private save!: SaveData;
  private view!: GarageView;
  private back = 'menu';
  private hint!: Phaser.GameObjects.Text;

  constructor() {
    super('garage');
  }

  create(data: { back?: string }): void {
    this.back = data.back ?? 'menu';
    this.save = loadSave();
    this.view = new GarageView();
    this.events.once('shutdown', () => {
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
    writeSave(save);
    this.draw();
  }

  private draw(): void {
    this.children.removeAll(true);
    this.hint = this.label(640, 672, '', 20).setColor('#ffd166');
    const { setup, money } = this.save;
    this.label(60, 40, 'Garage', 48);
    this.label(1220, 50, `${money} crédits`, 30).setOrigin(1, 0);

    this.view.setCar(setup);
    const stats = computeStats(setup);
    this.label(60, 530, `Vitesse ${Math.round(stats.maxSpeed * 0.45)} km/h     Adhérence ${Math.round(stats.grip * 100)} %`, 22);

    const change = (c: Parameters<typeof setAppearance>[1]) => this.apply(setAppearance(this.save, c));
    this.choices(640, 95, 'Modèle', MODELS, setup.model, (model) => change({ model }));
    this.label(640, 182, 'Couleur', 20);
    PAINTS.forEach(({ value }, i) => {
      const locked = !isUnlocked(this.save, 'color', value);
      const swatch = this.add.circle(658 + i * 52, 230, 19, value, locked ? 0.3 : 1).setInteractive({ useHandCursor: !locked });
      swatch.setStrokeStyle(4, 0xffffff, value === setup.color ? 1 : 0.15);
      if (locked) this.explain(swatch, 'color', value);
      else swatch.on('pointerup', () => change({ color: value }));
    });
    this.choices(640, 266, 'Jantes', WHEELS, setup.wheels, (wheels) => change({ wheels }));
    this.choices(970, 266, 'Aileron', SPOILERS, setup.spoiler, (spoiler) => change({ spoiler }));
    this.choices(640, 353, 'Livrée', LIVERIES, setup.livery, (livery) => change({ livery }), 'livery');
    this.choices(1018, 353, 'Kit', KITS, setup.kit, (kit) => change({ kit }), 'kit');

    this.label(640, 445, 'Améliorations', 20);
    (Object.keys(UPGRADES) as UpgradeKind[]).forEach((kind, i) => {
      const y = 502 + i * 54;
      const level = setup.upgrades[kind];
      this.label(640, y - 14, UPGRADES[kind], 24);
      for (let n = 0; n < MAX_UPGRADE_LEVEL; n++) this.add.rectangle(790 + n * 46, y, 38, 14, n < level ? 0xe5383b : 0x6b7583);
      const price = upgradePrice(kind, level);
      if (price === null) this.label(960, y - 13, 'Au maximum', 22);
      else if (price > money) this.label(960, y - 13, `${price} crédits`, 22).setAlpha(0.5);
      else textButton(this, 1060, y, `Acheter, ${price}`, () => this.apply(buyUpgrade(this.save, kind))).setFontSize(22).setPadding(18, 8);
    });
    textButton(this, 140, 650, 'Retour', () => this.scene.start(this.back));
  }

  private label(x: number, y: number, text: string, size: number): Phaser.GameObjects.Text {
    return this.add.text(x, y, text, { fontFamily: 'sans-serif', fontSize: `${size}px`, color: '#ffffff' });
  }

  private choices<T extends string>(left: number, y: number, title: string, options: Record<T, string>, current: T, onPick: (value: T) => void, reward?: 'livery' | 'kit'): void {
    this.label(left, y, title, 20);
    let x = left;
    (Object.keys(options) as T[]).forEach((value) => {
      const button = textButton(this, x, y + 49, options[value], () => onPick(value)).setFontSize(18).setPadding(10, 7).setOrigin(0, 0.5);
      x += button.width + 8;
      if (value === current) button.setColor('#14171c').setBackgroundColor('#ffffff').disableInteractive();
      else if (reward && !isUnlocked(this.save, reward, value as Reward['value'])) {
        button.off('pointerup').off('pointerover').off('pointerout').setAlpha(0.4);
        this.explain(button, reward, value as Reward['value']);
      }
    });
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
