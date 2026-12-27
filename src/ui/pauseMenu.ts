import type Phaser from 'phaser';
import { setBackdrop } from './backdrop';
import { textButton } from './textButton';
import { TOUCH } from './touch';

export interface PauseChoices {
  resume: () => void;
  /** Absent en duo : on ne recommence pas la course d'un ami sans lui. */
  restart?: () => void;
  /** Coupe ou rétablit le son, et renvoie vrai s'il est coupé. */
  toggleSound: () => boolean;
  /** Coupe ou rétablit le commentateur, et renvoie vrai s'il est coupé. */
  toggleCommentator: () => boolean;
  quit: () => void;
}

const soundLabel = (muted: boolean) => (muted ? 'Remettre le son' : 'Couper le son');
const voiceLabel = (silent: boolean) => (silent ? 'Remettre le commentateur' : 'Couper le commentateur');

/** Affiche le menu pause par-dessus la course. Renvoie de quoi le fermer et mettre à jour le bouton du son. */
export function openPauseMenu(scene: Phaser.Scene, { muted, silent }: { muted: boolean; silent: boolean }, choices: PauseChoices): { close: () => void; showSound: (muted: boolean) => void } {
  const { resume, restart, toggleSound, toggleCommentator, quit } = choices;
  const style = { fontFamily: 'sans-serif', color: '#ffffff', align: 'center' };
  const count = restart ? 5 : 4;
  const height = 210 + count * 78;
  const top = 360 - height / 2;
  const sound = textButton(scene, 640, 0, soundLabel(muted), () => showSound(toggleSound()));
  const showSound = (off: boolean) => void sound.setText(soundLabel(off));
  const voice = textButton(scene, 640, 0, voiceLabel(silent), () => void voice.setText(voiceLabel(toggleCommentator())));
  const buttons = [
    textButton(scene, 640, 0, 'Reprendre', resume),
    ...(restart ? [textButton(scene, 640, 0, 'Recommencer', restart)] : []),
    sound,
    voice,
    textButton(scene, 640, 0, 'Quitter la course', quit),
  ];
  buttons.forEach((button, i) => button.setFixedSize(460, 64).setAlign('center').setY(top + 160 + i * 78));
  const brighten = setBackdrop(scene, 'rgba(7, 9, 12, 0.55)');
  const parts = [
    scene.add.rectangle(640, 360, 520, height, 0x14171c, 0.95).setStrokeStyle(2, 0xe5383b),
    scene.add.text(640, top + 62, 'Pause', { ...style, fontSize: '52px', fontStyle: 'bold' }).setOrigin(0.5),
    scene.add
      .text(640, top + height - 40, restart ? (TOUCH ? 'La course attend votre retour' : 'Échap ou P pour reprendre') : 'En ligne, la course continue pendant la pause', { ...style, fontSize: '18px', color: '#c3cad2' })
      .setOrigin(0.5),
  ];
  parts.forEach((part) => part.setScrollFactor(0).setDepth(30));
  buttons.forEach((button) => button.setScrollFactor(0).setDepth(31));
  const close = () => {
    brighten();
    [...parts, ...buttons].forEach((part) => part.destroy());
  };
  return { close, showSound };
}
