import Phaser from 'phaser';
import { ownsCar } from '../core/garage';
import type { CarModel, SaveData } from '../core/types';
import { CAR_MODELS } from '../three/cars';
import { textButton } from './textButton';
import { TOUCH } from './touch';

const PER_ROW = 4;

/** Voitures possédées, en une ou deux rangées centrées. Les autres s'achètent au garage. */
export function modelPicker(scene: Phaser.Scene, x: number, y: number, save: SaveData, onPick: (model: CarModel) => void): void {
  const owned = CAR_MODELS.filter(({ value }) => ownsCar(save, value));
  const rows = Math.ceil(owned.length / PER_ROW);
  owned.forEach(({ value, label }, i) => {
    const row = Math.floor(i / PER_ROW);
    const count = Math.min(PER_ROW, owned.length - row * PER_ROW);
    const button = textButton(scene, x + ((i % PER_ROW) - (count - 1) / 2) * 135, y + (row - (rows - 1) / 2) * (TOUCH ? 74 : 56), label, () => onPick(value));
    button.setFontSize(22).setPadding(14, TOUCH ? 18 : 9);
    if (value === save.setup.model) button.setColor('#14171c').setBackgroundColor('#ffffff').disableInteractive();
  });
}
