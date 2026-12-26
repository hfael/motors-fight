import Phaser from 'phaser';
import { setAppearance } from '../core/garage';
import { loadSave, writeSave } from '../core/save';
import { TRACKS } from '../core/track';
import { GarageView } from '../three/garageView';
import { hideStage } from '../three/stage';
import { startRace } from '../ui/loading';
import { modelPicker } from '../ui/modelPicker';
import { textButton } from '../ui/textButton';
import { TOUCH } from '../ui/touch';

/** Choix de la voiture, juste avant une course en solo. */
export class ChooseScene extends Phaser.Scene {
  private trackId = '';
  private view!: GarageView;

  constructor() {
    super('choose');
  }

  /** Sans circuit, au retour du garage, on garde le précédent. */
  create(data: { trackId?: string }): void {
    this.trackId = data.trackId ?? this.trackId;
    this.view = new GarageView();
    this.events.once('back', () => this.scene.start('menu'));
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

  private draw(): void {
    this.children.removeAll(true);
    const save = loadSave();
    this.view.setCar(save.setup);
    const track = TRACKS.find((t) => t.id === this.trackId);
    const style = { fontFamily: 'sans-serif', color: '#ffffff' };
    this.add.text(60, 40, track?.name ?? '', { ...style, fontSize: '48px' });
    this.add.text(960, TOUCH ? 205 : 230, 'Choisissez votre voiture', { ...style, fontSize: '32px' }).setOrigin(0.5);
    modelPicker(this, 960, 310, save, (model) => {
      writeSave(setAppearance(save, { model }));
      this.draw();
    });
    textButton(this, 960, 440, 'Démarrer', () => startRace(this.scene, { trackId: this.trackId })).setBackgroundColor('#b3262e').on('pointerout', function (this: Phaser.GameObjects.Text) {
      this.setBackgroundColor('#b3262e');
    });
    textButton(this, 860, 540, 'Garage', () => this.scene.start('garage', { back: 'choose' }));
    textButton(this, 1060, 540, 'Menu', () => this.scene.start('menu'));
  }
}
