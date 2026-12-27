import { Peer, type DataConnection } from 'peerjs';
import { MAX_UPGRADE_LEVEL, SPOILER_STYLES, WHEEL_STYLES } from '../core/car';
import { cleanName } from '../core/pilotName';
import type { CarSetup, CarState } from '../core/types';

export type DuoCarState = CarState & {
  id: string;
  progress: number;
  /** Changement de pneus : 0 pas encore, 1 terminé. */
  pit: number;
};
export type DuoStanding = { id: string; timeMs: number };
export type DuoPlayer = { id: string; name: string; setup: CarSetup };

export type DuoMessage =
  | { type: 'hello'; name: string; setup: CarSetup }
  | { type: 'roster'; self: string; players: DuoPlayer[] }
  | { type: 'start'; trackId: string }
  | { type: 'reject'; reason: 'full' | 'started' }
  | { type: 'state'; cars: DuoCarState[] }
  | { type: 'finish'; timeMs: number }
  | { type: 'ranking'; standings: DuoStanding[] };

type Listener<T> = (value: T) => void;

export interface DuoLink {
  send(message: DuoMessage): void;
  onMessage(handler: Listener<DuoMessage>): () => void;
  onOpen(handler: () => void): () => void;
  onClose(handler: () => void): () => void;
  close(): void;
}

export interface DuoRoom {
  code: string;
  onGuest(handler: Listener<DuoLink>): void;
  onClose(handler: () => void): void;
  close(): void;
}

const TIMEOUT_MS = 15_000;
/** La liste de douze voitures décorées tient largement dedans. */
const LONGEST_MESSAGE = 16_384;
const CLOSE_MESSAGE = '{"type":"disconnect"}';
const PREFIX = 'motors-fight-race-v11-';
/** Voitures dans une course. */
export const MAX_CARS = 12;
const CODE = /^[a-f0-9]{12}$/;
const TIMEOUT = 'La connexion à la partie n’a pas répondu en 15 secondes.';
const UNKNOWN_CODE = 'Code de partie inconnu. Vérifiez le code et demandez à l’hôte de garder sa partie ouverte.';

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const integerIn = (value: unknown, min: number, max: number): boolean =>
  finite(value) && Number.isInteger(value) && value >= min && value <= max;
const identifier = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9_-]{1,48}$/i.test(value);

/** Un pseudo déjà nettoyé, ou vide. */
const validName = (value: unknown): value is string => typeof value === 'string' && value === cleanName(value);

function validSetup(value: unknown): boolean {
  if (!record(value) || !record(value.upgrades)) return false;
  return integerIn(value.color, 0, 0xffffff) &&
    WHEEL_STYLES.some((style) => style === value.wheels) &&
    SPOILER_STYLES.some((style) => style === value.spoiler) &&
    integerIn(value.upgrades.engine, 0, MAX_UPGRADE_LEVEL) &&
    integerIn(value.upgrades.tires, 0, MAX_UPGRADE_LEVEL) &&
    integerIn(value.upgrades.brakes, 0, MAX_UPGRADE_LEVEL);
}

function validCar(value: unknown): value is DuoCarState {
  return record(value) && identifier(value.id) && finite(value.x) && finite(value.y) &&
    finite(value.heading) && finite(value.vx) && finite(value.vy) && finite(value.progress) &&
    finite(value.pit) && value.pit >= 0 && value.pit <= 1;
}

function validStanding(value: unknown): value is DuoStanding {
  return record(value) && identifier(value.id) && finite(value.timeMs) && value.timeMs >= 0;
}

function validMessage(value: unknown): value is DuoMessage {
  if (!record(value)) return false;
  switch (value.type) {
    case 'hello': return validName(value.name) && validSetup(value.setup);
    case 'roster': {
      const { players, self } = value;
      return identifier(self) && Array.isArray(players) && players.length >= 1 && players.length <= MAX_CARS &&
        players.every(player => record(player) && identifier(player.id) && validName(player.name) && player.name !== '' && validSetup(player.setup)) &&
        new Set(players.map(player => player.id)).size === players.length &&
        players.some(player => player.id === 'host') && players.some(player => player.id === self);
    }
    case 'start': return identifier(value.trackId);
    case 'reject': return value.reason === 'full' || value.reason === 'started';
    case 'state':
      return Array.isArray(value.cars) && value.cars.length >= 1 && value.cars.length <= MAX_CARS &&
        value.cars.every(validCar) && new Set(value.cars.map(car => car.id)).size === value.cars.length;
    case 'finish': return finite(value.timeMs) && value.timeMs >= 0;
    case 'ranking': {
      const { standings } = value;
      return Array.isArray(standings) && standings.length >= 2 && standings.length <= MAX_CARS &&
        standings.every(validStanding) && new Set(standings.map(entry => entry.id)).size === standings.length &&
        standings.every((entry, index) => index === 0 || standings[index - 1].timeMs <= entry.timeMs);
    }
    default: return false;
  }
}

function createLink(dispose: (connection?: DataConnection) => void) {
  let connection: DataConnection | undefined;
  let status: 'waiting' | 'open' | 'closed' = 'waiting';
  const openings = new Set<() => void>();
  const closings = new Set<() => void>();
  const messages = new Set<Listener<DuoMessage>>();
  const buffered: DuoMessage[] = [];

  function close(graceful = false): void {
    if (status === 'closed') return;
    status = 'closed';
    if (graceful && connection?.open) {
      connection.send(CLOSE_MESSAGE);
      // Let the data channel deliver the notice before destroying the peer.
      setTimeout(() => dispose(connection), 300);
    } else {
      dispose(connection);
    }
    openings.clear();
    messages.clear();
    buffered.length = 0;
    for (const handler of closings) handler();
    closings.clear();
  }

  function attach(incoming: DataConnection): void {
    if (status === 'closed' || connection || incoming.serialization !== 'raw') {
      incoming.close();
      return;
    }
    connection = incoming;
    const handshake = setTimeout(close, TIMEOUT_MS);
    closings.add(() => clearTimeout(handshake));
    incoming.once('open', () => {
      if (status !== 'waiting') return;
      clearTimeout(handshake);
      status = 'open';
      for (const handler of openings) handler();
      openings.clear();
    });
    incoming.once('close', close);
    incoming.once('error', () => close());
    incoming.on('data', (raw: unknown) => {
      if (status !== 'open' || typeof raw !== 'string' || raw.length > LONGEST_MESSAGE) return;
      if (raw === CLOSE_MESSAGE) {
        close();
        return;
      }
      let data: unknown;
      try {
        data = JSON.parse(raw);
      } catch {
        return;
      }
      if (!validMessage(data)) return;
      if (!messages.size) {
        if (buffered.length < 32) buffered.push(data);
        return;
      }
      for (const handler of messages) handler(data);
    });
  }

  const link: DuoLink = {
    send(message) {
      if (status === 'open' && connection?.open) connection.send(JSON.stringify(message));
    },
    onMessage(handler) {
      if (status === 'closed') return () => {};
      messages.add(handler);
      for (const message of buffered.splice(0)) handler(message);
      return () => { messages.delete(handler); };
    },
    onOpen(handler) {
      if (status === 'open') handler();
      if (status === 'waiting') openings.add(handler);
      return () => { openings.delete(handler); };
    },
    onClose(handler) {
      if (status === 'closed') handler();
      else closings.add(handler);
      return () => { closings.delete(handler); };
    },
    close: () => close(true),
  };
  return { link, attach };
}

function connectionError(type: string): Error {
  if (type === 'peer-unavailable') return new Error(UNKNOWN_CODE);
  if (type === 'unavailable-id') return new Error('Ce code de partie est déjà utilisé. Réessayez.');
  return new Error('Connexion à la partie impossible. Vérifiez votre connexion et réessayez.');
}

export function hostDuo(): Promise<DuoRoom> {
  return new Promise((resolve, reject) => {
    const code = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
    const peer = new Peer(PREFIX + code);
    const links = new Set<DuoLink>();
    let guest: Listener<DuoLink> | undefined;
    let closed: (() => void) | undefined;
    let roomClosed = false;
    const timer = setTimeout(() => fail(new Error(TIMEOUT)), TIMEOUT_MS);

    function fail(error: Error): void {
      clearTimeout(timer);
      reject(error);
      room.close();
    }

    const room: DuoRoom = {
      code,
      onGuest(handler) { guest = handler; },
      onClose(handler) { closed = handler; if (roomClosed) handler(); },
      close() {
        if (roomClosed) return;
        roomClosed = true;
        for (const link of links) link.close();
        setTimeout(() => peer.destroy(), 310);
        closed?.();
      },
    };
    peer.once('close', () => fail(connectionError('closed')));
    peer.on('disconnected', () => fail(connectionError('disconnected')));
    peer.on('error', error => fail(connectionError(error.type)));
    peer.on('connection', connection => {
      if (roomClosed || connection.serialization !== 'raw') return connection.close();
      if (links.size >= MAX_CARS - 1) {
        connection.once('open', () => {
          connection.send(JSON.stringify({ type: 'reject', reason: 'full' }));
          setTimeout(() => connection.close(), 300);
        });
        return;
      }
      const { link, attach } = createLink(incoming => incoming?.close());
      links.add(link);
      link.onClose(() => links.delete(link));
      link.onOpen(() => guest?.(link));
      attach(connection);
    });
    peer.once('open', () => {
      clearTimeout(timer);
      resolve(room);
    });
  });
}

export function joinDuo(code: string): Promise<DuoLink> {
  const cleanCode = code.trim().toLowerCase();
  if (!CODE.test(cleanCode)) return Promise.reject(new Error(UNKNOWN_CODE));

  return new Promise((resolve, reject) => {
    const peer = new Peer();
    const { link, attach } = createLink(() => peer.destroy());
    const timer = setTimeout(() => fail(new Error(TIMEOUT)), TIMEOUT_MS);

    function fail(error: Error): void {
      clearTimeout(timer);
      reject(error);
      link.close();
    }

    link.onClose(() => fail(connectionError('closed')));
    peer.once('close', () => fail(connectionError('closed')));
    peer.on('disconnected', () => fail(connectionError('disconnected')));
    peer.on('error', error => fail(connectionError(error.type)));
    link.onOpen(() => {
      clearTimeout(timer);
      resolve(link);
    });
    peer.once('open', () => {
      const connection = peer.connect(PREFIX + cleanCode, { serialization: 'raw', reliable: true });
      if (connection) attach(connection);
      else fail(connectionError('disconnected'));
    });
  });
}
