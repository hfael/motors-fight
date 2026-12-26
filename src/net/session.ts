import { completeSetup } from '../core/car';
import type { CarSetup } from '../core/types';
import type { DuoLink, DuoMessage } from './duo';

/** Partie à deux en cours. Survit aux changements d'écran, contrairement aux scènes. */
export class DuoSession {
  /** Voiture de l'ami, connue dès qu'il s'est présenté. */
  friend: CarSetup | null = null;
  open = true;
  onFriend: (() => void) | null = null;
  onStart: ((trackId: string) => void) | null = null;
  onRaceMessage: ((message: DuoMessage) => void) | null = null;
  onClosed: (() => void) | null = null;

  constructor(readonly link: DuoLink, readonly host: boolean) {
    link.onMessage((message) => {
      if (message.type === 'hello') {
        this.friend = completeSetup(message.setup);
        this.onFriend?.();
      } else if (message.type === 'start') {
        // Seul l'hôte choisit le circuit.
        if (!this.host) this.onStart?.(message.trackId);
      } else {
        if (message.type === 'ranking' && this.host) return;
        if (message.type === 'finish' && !this.host) return;
        this.onRaceMessage?.(message);
      }
    });
    link.onClose(() => {
      this.open = false;
      if (current === this) current = null;
      this.onClosed?.();
    });
  }

  close(): void {
    this.onClosed = null;
    this.link.close();
  }
}

let current: DuoSession | null = null;

export const duoSession = (): DuoSession | null => current;

export function openSession(link: DuoLink, host: boolean): DuoSession {
  current?.close();
  current = new DuoSession(link, host);
  return current;
}
