import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETUP } from '../core/car';
import type { DuoLink, DuoMessage, DuoRoom } from './duo';
import { DuoSession } from './session';

function setup() {
  let accept: (link: DuoLink) => void = () => {};
  const room: DuoRoom = {
    code: 'abcdef123456',
    onGuest: handler => { accept = handler; },
    onClose: () => {},
    close: () => {},
  };
  const host = new DuoSession(room, null);
  host.lobby('Fael', DEFAULT_SETUP);
  function join(name = '') {
    let receive: (message: DuoMessage) => void = () => {};
    let departure = () => {};
    const link: DuoLink = {
      send: vi.fn(),
      onMessage: handler => { receive = handler; return () => {}; },
      onClose: handler => { departure = handler; return () => {}; },
      onOpen: () => () => {},
      close: vi.fn(() => departure()),
    };
    accept(link);
    receive({ type: 'hello', name, setup: DEFAULT_SETUP });
    return { link, receive };
  }
  return { host, join };
}

describe('salon multijoueur', () => {
  it('donne la même grille à huit joueurs, avec quatre places disponibles pour les bots', () => {
    const { host, join } = setup();
    const guests = Array.from({ length: 7 }, () => join());
    host.start('littoral');
    expect(host.grid.map(p => p.id)).toEqual(['host', ...guests.map((_, i) => 'guest-' + (i + 1))]);
    for (const [index, { link }] of guests.entries()) {
      expect(link.send).toHaveBeenCalledWith({ type: 'roster', self: 'guest-' + (index + 1), players: host.grid });
      expect(link.send).toHaveBeenLastCalledWith({ type: 'start', trackId: 'littoral' });
    }
  });

  it('donne un nom différent à chacun, avec ou sans pseudo', () => {
    const { host, join } = setup();
    const guest = join('Max');
    join('max');
    join();
    expect(host.players.map(p => p.name)).toEqual(['Fael', 'Max', 'max 2', 'Pilote 4']);
    guest.receive({ type: 'hello', name: 'Fael', setup: DEFAULT_SETUP });
    expect(host.players[1].name).toBe('Fael 2');
  });

  it('isole les données du pilote, refuse les arrivées en course et identifie le joueur qui quitte', () => {
    const { host, join } = setup();
    const first = join();
    const second = join();
    host.start('littoral');
    const onMessage = vi.fn();
    const onDeparture = vi.fn();
    host.onRaceMessage = onMessage;
    host.onDeparture = onDeparture;
    const car = { id: 'guest-1', x: 1, y: 1, vx: 0, vy: 0, heading: 0, progress: 0.1, pit: 0 };
    first.receive({ type: 'state', cars: [car, { ...car, id: 'guest-2' }] });
    first.receive({ type: 'finish', timeMs: 1200 });
    first.receive({ type: 'ranking', standings: [] });
    expect(onMessage.mock.calls).toEqual([
      [{ type: 'state', cars: [car] }, 'guest-1'],
      [{ type: 'finish', timeMs: 1200 }, 'guest-1'],
    ]);
    const late = join();
    expect(late.link.send).toHaveBeenCalledWith({ type: 'reject', reason: 'started' });
    first.link.close();
    expect(onDeparture).toHaveBeenCalledWith('guest-1');
    const result = { type: 'ranking', standings: [{ id: 'host', timeMs: 2000 }, { id: 'guest-2', timeMs: 2200 }] } as const;
    host.sendRace({ type: result.type, standings: [...result.standings] });
    expect(second.link.send).toHaveBeenLastCalledWith(result);
    expect(first.link.send).not.toHaveBeenCalledWith(result);
    expect(host.grid).toHaveLength(3);
  });
});
