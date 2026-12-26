import Phaser from 'phaser';
import type { CarModel } from '../core/types';
import { CAR_MODELS } from '../three/cars';
import { textButton } from './textButton';

/** Rangée de boutons centrée pour choisir sa voiture. */
export function modelPicker(scene: Phaser.Scene, x: number, y: number, current: CarModel, onPick: (model: CarModel) => void): void {
  CAR_MODELS.forEach(({ value, label }, i) => {
    const button = textButton(scene, x + (i - (CAR_MODELS.length - 1) / 2) * 120, y, label, () => onPick(value));
    button.setFontSize(24).setPadding(16, 10);
    if (value === current) button.setColor('#14171c').setBackgroundColor('#ffffff').disableInteractive();
  });
}
