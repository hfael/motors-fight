import Phaser from 'phaser';
import { computeStats, MAX_UPGRADE_LEVEL } from '../core/car';
import { buyUpgrade, COLORS, setAppearance, upgradePrice } from '../core/garage';
import { loadSave, writeSave } from '../core/save';
import type { CarModel, SaveData, SpoilerStyle, UpgradeKind, WheelStyle } from '../core/types';
import { CAR_MODELS } from '../three/cars';
import { GarageView } from '../three/garageView';
import { hideStage } from '../three/stage';
import { textButton } from '../ui/textButton';

const MODELS = Object.fromEntries(CAR_MODELS.map((m) => [m.value, m.label])) as Record<CarModel, string>;
const WHEELS: Record<WheelStyle, string> = { classic: 'Classiques', sport: 'Sport', star: 'Étoile' };
const SPOILERS: Record<SpoilerStyle, string> = { none: 'Aucun', small: 'Petit', large: 'Grand' };
const UPGRADES: Record<UpgradeKind, string> = { engine: 'Moteur', tires: 'Pneus', brakes: 'Freins' };

export class GarageScene extends Phaser.Scene {
  private save!: SaveData;
  private view!: GarageView;
  private back = 'menu';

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
    const { setup, money } = this.save;
    this.label(60, 40, 'Garage', 48);
    this.label(1220, 50, `${money} crédits`, 30).setOrigin(1, 0);

    this.view.setCar(setup);
    const stats = computeStats(setup);
    this.label(60, 530, `Vitesse ${Math.round(stats.maxSpeed * 0.45)} km/h     Adhérence ${Math.round(stats.grip * 100)} %`, 22);

    this.choices(100, 'Modèle', MODELS, setup.model, (model) => this.apply(setAppearance(this.save, { model })));
    this.label(640, 192, 'Couleur', 22);
    COLORS.forEach(({ value }, i) => {
      const swatch = this.add.circle(665 + i * 66, 245, 21, value).setInteractive({ useHandCursor: true });
      swatch.setStrokeStyle(4, 0xffffff, value === setup.color ? 1 : 0.15);
      swatch.on('pointerup', () => this.apply(setAppearance(this.save, { color: value })));
    });
    this.choices(284, 'Jantes', WHEELS, setup.wheels, (wheels) => this.apply(setAppearance(this.save, { wheels })));
    this.choices(376, 'Aileron', SPOILERS, setup.spoiler, (spoiler) => this.apply(setAppearance(this.save, { spoiler })));

    this.label(640, 472, 'Améliorations', 22);
    (Object.keys(UPGRADES) as UpgradeKind[]).forEach((kind, i) => {
      const y = 530 + i * 54;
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

  private choices<T extends string>(y: number, title: string, options: Record<T, string>, current: T, onPick: (value: T) => void): void {
    this.label(640, y, title, 22);
    let x = 640;
    (Object.keys(options) as T[]).forEach((value) => {
      const button = textButton(this, 0, y + 54, options[value], () => onPick(value)).setFontSize(20).setPadding(16, 7).setOrigin(0, 0.5).setX(x);
      x += button.width + 14;
      if (value === current) button.setColor('#14171c').setBackgroundColor('#ffffff').disableInteractive();
    });
  }
}
