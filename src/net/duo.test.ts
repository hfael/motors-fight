import EventEmitter from 'eventemitter3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETUP } from '../core/car';
import { hostDuo, joinDuo } from './duo';

const instances = vi.hoisted(() => [] as MockPeer[]);

class MockConnection extends EventEmitter {
  readonly serialization = 'raw';
  open = false;
  send = vi.fn();
  close = vi.fn(() => {
    this.open = false;
    this.emit('close');
  });

  ready(): void {
    this.open = true;
    this.emit('open');
  }
}

class MockPeer extends EventEmitter {
  outgoing = new MockConnection();
  connect = vi.fn(() => this.outgoing);
  destroy = vi.fn(() => this.emit('close'));

  constructor(readonly id?: string) {
    super();
    instances.push(this);
  }
}

vi.mock('peerjs', () => ({ Peer: function (id?: string) { return new MockPeer(id); } }));

afterEach(() => {
  instances.length = 0;
  vi.useRealTimers();
});

async function host() {
  const opening = hostDuo();
  const peer = instances[0];
  peer.emit('open', peer.id);
  return { peer, ...await opening };
}

describe('liaison duo', () => {
  it('accepte onze invites et garde les autres connexions après un départ', async () => {
    vi.useFakeTimers();
    const room = await host();
    expect(room.peer.id).toBe('motors-fight-race-v11-' + room.code);
    const guests = vi.fn();
    room.onGuest(guests);
    const connections = Array.from({ length: 12 }, () => new MockConnection());
    for (const connection of connections) {
      room.peer.emit('connection', connection);
      connection.ready();
    }
    expect(guests).toHaveBeenCalledTimes(11);
    expect(connections[11].send).toHaveBeenCalledWith(JSON.stringify({ type: 'reject', reason: 'full' }));
    connections[0].close();
    const replacement = new MockConnection();
    room.peer.emit('connection', replacement);
    replacement.ready();
    expect(guests).toHaveBeenCalledTimes(12);
    expect(room.peer.destroy).not.toHaveBeenCalled();
    room.close();
    await vi.advanceTimersByTimeAsync(310);
    expect(room.peer.destroy).toHaveBeenCalledOnce();
  });

  it('normalise le code et résout seulement après ouverture', async () => {
    const resolved = vi.fn();
    const joining = joinDuo(' ABCDEF123456 ').then(link => {
      resolved();
      return link;
    });
    const [peer] = instances;
    peer.emit('open');
    await Promise.resolve();
    expect(resolved).not.toHaveBeenCalled();
    expect(peer.connect).toHaveBeenCalledWith('motors-fight-race-v11-abcdef123456', {
      serialization: 'raw', reliable: true,
    });
    peer.outgoing.ready();
    const link = await joining;
    const opened = vi.fn();
    link.onOpen(opened);
    expect(opened).toHaveBeenCalledOnce();
    link.close();
  });

  it('ne transmet que des classements ordonnés avec des voitures distinctes', async () => {
    const { peer, onGuest } = await host();
    const guests = vi.fn();
    onGuest(guests);
    const connection = new MockConnection();
    peer.emit('connection', connection);
    connection.ready();
    const handler = vi.fn();
    guests.mock.calls[0][0].onMessage(handler);
    const hostResult = { id: 'host', timeMs: 9250 };
    const guestResult = { id: 'guest', timeMs: 9251 };
    for (const standings of [[hostResult, hostResult], [guestResult, hostResult], [hostResult], [hostResult, { ...guestResult, timeMs: -1 }]]) {
      connection.emit('data', JSON.stringify({ type: 'ranking', standings }));
    }
    const ranking = { type: 'ranking', standings: [hostResult, guestResult] };
    connection.emit('data', JSON.stringify(ranking));
    expect(handler.mock.calls).toEqual([[ranking]]);
    connection.close();
  });

  it('valide les messages, conserve le premier hello et permet le désabonnement', async () => {
    const joining = joinDuo('abcdef123456');
    const [peer] = instances;
    peer.emit('open');
    peer.outgoing.ready();
    const hello = { type: 'hello', name: 'Max', setup: DEFAULT_SETUP };
    const hello3D = { type: 'hello', name: 'Max', setup: { ...DEFAULT_SETUP, model: 'toro' } };
    const car = { id: 'guest', x: 1, y: 2, heading: 0, vx: 0, vy: 0, progress: -0.02, pit: 0.5 };
    const state = { type: 'state', cars: [car] };
    peer.outgoing.emit('data', JSON.stringify(hello));
    const link = await joining;
    const handler = vi.fn();
    const unsubscribe = link.onMessage(handler);
    peer.outgoing.emit('data', '{invalide');
    for (const invalid of [
      null,
      { type: 'hello', name: 'Max', setup: { ...DEFAULT_SETUP, upgrades: { engine: 4, tires: 0, brakes: 0 } } },
      { type: 'hello', name: 'Max', setup: { ...DEFAULT_SETUP, wheels: 'unknown' } },
      { type: 'hello', setup: DEFAULT_SETUP },
      { type: 'hello', name: ' \u202EMax', setup: DEFAULT_SETUP },
      { type: 'start' },
      { type: 'state', cars: [] },
      { type: 'state', cars: [car, car] },
      { type: 'state', cars: [{ ...car, vx: Infinity }] },
      { type: 'finish', timeMs: -1 },
      { type: 'unknown' },
    ]) peer.outgoing.emit('data', JSON.stringify(invalid));
    peer.outgoing.emit('data', JSON.stringify(state));
    peer.outgoing.emit('data', JSON.stringify(hello3D));
    expect(handler.mock.calls).toEqual([[hello], [state], [hello3D]]);
    unsubscribe();
    peer.outgoing.emit('data', JSON.stringify(state));
    expect(handler).toHaveBeenCalledTimes(3);
    link.close();
  });

  it('laisse passer la liste de douze pilotes aux voitures très décorées', async () => {
    const joining = joinDuo('abcdef123456');
    const [peer] = instances;
    peer.emit('open');
    peer.outgoing.ready();
    const link = await joining;
    const handler = vi.fn();
    link.onMessage(handler);
    const setup = { ...DEFAULT_SETUP, model: 'monoplace', livery: 'bicolor', kit: 'extreme', finish: 'chrome', rim: 'silver', color: 16777215, accent: 16777215, caliper: 16777215, neon: 16777215, number: 99 };
    const players = Array.from({ length: 12 }, (_, i) => ({ id: i ? `guest-${i}` : 'host', name: `${i}-quatorze-car`.slice(0, 14), setup }));
    const roster = { type: 'roster', self: 'guest-1', players };
    peer.outgoing.emit('data', JSON.stringify(roster));
    expect(handler).toHaveBeenCalledWith(roster);
    link.close();
  });

  it('signale un code inconnu et libère la connexion', async () => {
    await expect(joinDuo('!')).rejects.toThrow('Code de partie inconnu');
    expect(instances).toHaveLength(0);
    const joining = joinDuo('abcdef123456');
    const [peer] = instances;
    peer.emit('open');
    peer.emit('error', { type: 'peer-unavailable' });
    await expect(joining).rejects.toThrow('Code de partie inconnu');
    expect(peer.destroy).toHaveBeenCalledOnce();
  });

  it('applique un délai de 15 secondes à la liaison', async () => {
    vi.useFakeTimers();
    const joining = joinDuo('abcdef123456');
    const result = expect(joining).rejects.toThrow('15 secondes');
    const [peer] = instances;
    peer.emit('open');
    await vi.advanceTimersByTimeAsync(15_000);
    await result;
    expect(peer.destroy).toHaveBeenCalledOnce();
  });
});
