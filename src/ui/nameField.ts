import Phaser from 'phaser';
import { cleanName, NAME_LENGTH } from '../core/pilotName';
import { loadSave, writeSave } from '../core/save';
import { textButton } from './textButton';

/** Demande le pseudo dans un vrai champ de texte, pour que le clavier du téléphone s'ouvre. */
function askName(scene: Phaser.Scene, onDone: (name: string) => void): void {
  const veil = document.createElement('div');
  // En haut de l'écran : sur téléphone, le clavier couvre le bas.
  veil.style.cssText = 'position:fixed;inset:0;z-index:2;background:rgba(7,9,12,.7);display:flex;justify-content:center;align-items:flex-start;padding-top:min(12vh,90px);touch-action:manipulation';
  const form = document.createElement('form');
  form.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;justify-content:center;background:#14171c;border:2px solid #e5383b;padding:18px 22px;font:20px sans-serif;color:#fff;max-width:560px';
  const label = document.createElement('label');
  label.textContent = 'Votre pseudo, visible par les autres pilotes';
  label.style.cssText = 'flex-basis:100%;text-align:center';
  label.htmlFor = 'pilot-name';
  const input = document.createElement('input');
  Object.assign(input, { id: 'pilot-name', value: loadSave().pilot, maxLength: NAME_LENGTH, autocomplete: 'off', spellcheck: false, enterKeyHint: 'done' });
  input.style.cssText = 'font:22px sans-serif;padding:10px 12px;width:230px;border:0;background:#fff;color:#14171c';
  const button = (text: string, type: 'submit' | 'button', color: string) => {
    const b = document.createElement('button');
    b.type = type;
    b.textContent = text;
    b.style.cssText = `font:20px sans-serif;padding:10px 20px;border:0;color:#fff;background:${color};cursor:pointer`;
    return b;
  };
  const cancel = button('Annuler', 'button', '#2b313b');
  form.append(label, input, button('Valider', 'submit', '#e5383b'), cancel);
  veil.append(form);

  const close = () => {
    scene.events.off('shutdown', close);
    veil.remove();
  };
  scene.events.once('shutdown', close);
  cancel.addEventListener('click', close);
  // Le jeu écoute toute la page : sans cela, il prendrait les lettres et les touchers.
  for (const type of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend']) veil.addEventListener(type, (event) => event.stopPropagation());
  input.addEventListener('keydown', (event) => event.key === 'Escape' && close());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const pilot = cleanName(input.value);
    writeSave({ ...loadSave(), pilot });
    close();
    onDone(pilot);
  });
  document.body.append(veil);
  input.focus();
  input.select();
}

/** Bouton qui montre le pseudo et permet de le changer. */
export function nameButton(scene: Phaser.Scene, x: number, y: number, onChange?: (name: string) => void): Phaser.GameObjects.Text {
  const label = (name: string) => (name ? `Pseudo : ${name}` : 'Choisir un pseudo');
  const button = textButton(scene, x, y, label(loadSave().pilot), () =>
    askName(scene, (name) => {
      if (button.active) button.setText(label(name));
      onChange?.(name);
    }));
  return button;
}
