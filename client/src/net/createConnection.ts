import { USE_MOCK } from '../env';
import type { GameConnection } from './GameConnection';
import { MockConnection } from './MockConnection';
import { SocketConnection } from './SocketConnection';

export function createConnection(token?: string): GameConnection {
  if (USE_MOCK) {
    return new MockConnection();
  }
  return new SocketConnection(token ?? '');
}