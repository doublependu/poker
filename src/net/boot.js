// p3p2 for this game: made once, when a room is wanted or the page may be coming back to one. `start()` puts a reloaded page back in its
// room, or asks "Join?" for a page opened from an invite link; on an ordinary visit it resolves at once and asks no server anything.

import { P3P2 } from '@p3p2/client';
import { OP_VERSION } from './state.js';
import { loadSettings } from '../save.js';
import { toast } from '../ui/dom.js';

let p3p2 = null;

export function getP3P2(app) {
  if (p3p2) return p3p2;
  p3p2 = new P3P2({ game: { id: 'living-room-poker', version: OP_VERSION }, ui: { corner: 'top-left' } });
  p3p2.on('room', async (room) => {
    try {
      const { RoomGame } = await import('./room-game.js');
      app.endGame();
      app.hidePanel('playing');
      const game = new RoomGame(app, room, { settings: loadSettings().room ?? {} });
      app.game = game;
      await game.open();
    } catch (error) {
      console.error(error);
      toast(`The room couldn’t open: ${error.message}`);
    }
  });
  p3p2.on('leave', () => {
    if (app.game?.mode === 'room') app.game.closed('left');
  });
  return p3p2;
}

export async function bootNet(app) {
  if (!window.isSecureContext || !crypto?.subtle) return null;
  return getP3P2(app).start();
}
