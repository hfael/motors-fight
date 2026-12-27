import { completeSetup } from '../core/car';
import { freeName } from '../core/pilotName';
import type { CarSetup } from '../core/types';
import type { DuoLink, DuoMessage, DuoPlayer, DuoRoom } from './duo';

type RaceMessage = Extract<DuoMessage, { type: 'state' | 'finish' | 'ranking' }>;

/** Salon et grille commune, conservés quand la scène change. */
export class DuoSession {
  self = 'host';
  players: DuoPlayer[] = [];
  grid: DuoPlayer[] = [];
  open = true;
  error: string | undefined;
  onRoster: (() => void) | null = null;
  onStart: ((trackId: string) => void) | null = null;
  onRaceMessage: ((message: RaceMessage, sender: string) => void) | null = null;
  onDeparture: ((id: string) => void) | null = null;
  onClosed: (() => void) | null = null;
  private running = false;
  private nextGuest = 1;
  private guests = new Map<string, DuoLink>();

  constructor(private room: DuoRoom | null, private link: DuoLink | null) {
    room?.onClose(() => this.closed());
    room?.onGuest(guest => this.addGuest(guest));
    link?.onClose(() => this.closed());
    link?.onMessage(message => this.receiveHost(message));
  }

  get host(): boolean { return this.room !== null; }
  get code(): string | undefined { return this.room?.code; }

  lobby(name: string, setup: CarSetup): void {
    this.running = false;
    this.present(name, setup);
  }

  /** Annonce son pseudo et sa voiture, à l'arrivée puis à chaque changement. */
  present(name: string, setup: CarSetup): void {
    if (this.host) this.setPlayer('host', name, setup);
    else this.link?.send({ type: 'hello', name, setup });
  }

  start(trackId: string): void {
    if (!this.host || this.running || this.players.length < 2) return;
    this.running = true;
    this.grid = this.players.slice();
    for (const { id } of this.grid) this.guests.get(id)?.send({ type: 'start', trackId });
    this.onStart?.(trackId);
  }

  sendRace(message: RaceMessage): void {
    if (!this.host) {
      this.link?.send(message);
      return;
    }
    for (const { id } of this.grid) this.guests.get(id)?.send(message);
  }

  private addGuest(link: DuoLink): void {
    if (this.running) {
      link.send({ type: 'reject', reason: 'started' });
      link.close();
      return;
    }
    const id = 'guest-' + this.nextGuest++;
    this.guests.set(id, link);
    link.onMessage(message => {
      switch (message.type) {
        case 'hello':
          if (!this.running || this.grid.some(player => player.id === id)) this.setPlayer(id, message.name, message.setup);
          break;
        case 'state':
          if (this.running && this.grid.some(player => player.id === id)) {
            const cars = message.cars.filter(car => car.id === id);
            if (cars.length) this.onRaceMessage?.({ type: 'state', cars }, id);
          }
          break;
        case 'finish':
          if (this.running && this.grid.some(player => player.id === id)) this.onRaceMessage?.(message, id);
          break;
      }
    });
    link.onClose(() => {
      this.guests.delete(id);
      this.players = this.players.filter(player => player.id !== id);
      if (this.running) this.onDeparture?.(id);
      else this.broadcastRoster();
    });
  }

  private setPlayer(id: string, name: string, setup: CarSetup): void {
    const others = this.players.filter(entry => entry.id !== id).map(entry => entry.name);
    // Sans pseudo, l'hôte est « Hôte » et le premier invité « Pilote 2 ».
    const fallback = id === 'host' ? 'Hôte' : `Pilote ${Number(id.slice('guest-'.length)) + 1}`;
    const player = { id, name: freeName(name || fallback, others), setup: completeSetup(setup) };
    const previous = this.players.findIndex(entry => entry.id === id);
    if (previous < 0) this.players.push(player);
    else this.players[previous] = player;
    if (!this.running) this.broadcastRoster();
  }

  private broadcastRoster(): void {
    if (!this.open) return;
    for (const { id } of this.players) this.guests.get(id)?.send({ type: 'roster', self: id, players: this.players });
    this.onRoster?.();
  }

  private receiveHost(message: DuoMessage): void {
    switch (message.type) {
      case 'roster':
        this.self = message.self;
        this.players = message.players.map(player => ({ ...player, setup: completeSetup(player.setup) }));
        this.onRoster?.();
        break;
      case 'start':
        if (this.players.length < 2) return;
        this.grid = this.players.slice();
        this.running = true;
        this.onStart?.(message.trackId);
        break;
      case 'state':
      case 'ranking':
        this.onRaceMessage?.(message, 'host');
        break;
      case 'reject':
        this.error = message.reason === 'full' ? 'La partie est complète.' : 'La course a déjà commencé.';
        this.link?.close();
        break;
    }
  }

  private closed(): void {
    this.open = false;
    if (current === this) current = null;
    this.onClosed?.();
  }

  close(): void {
    this.onClosed = null;
    this.onRoster = null;
    this.room?.close();
    this.link?.close();
  }
}

let current: DuoSession | null = null;
export const duoSession = (): DuoSession | null => current;

export function openHostSession(room: DuoRoom): DuoSession {
  current?.close();
  current = new DuoSession(room, null);
  return current;
}

export function openGuestSession(link: DuoLink): DuoSession {
  current?.close();
  const session = new DuoSession(null, link);
  if (session.open) current = session;
  return session;
}
