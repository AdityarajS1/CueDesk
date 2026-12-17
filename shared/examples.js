import { findTable, MINUTE } from './club.js';

// Demo fixtures are relative to server time, so the board is useful on first launch.
export const DEMO_PIN = '246810';

export function exampleSessions(now) {
  function session(tableId, startedAgo, duration, completed = false) {
    const startedAt = now - startedAgo * MINUTE;
    const expectedEndAt = startedAt + duration * MINUTE;
    return {
      tableId, rate: findTable(tableId).rate, startedAt, expectedEndAt,
      endedAt: completed ? expectedEndAt : null
    };
  }
  return [
    session('pool-2', 36, 60),
    session('snooker-1', 48, 60),
    session('snooker-3', 19, 60),
    session('pool-1', 51, 45, true),
    session('snooker-2', 94, 70, true),
    session('pool-3', 130, 60, true),
    session('snooker-3', 174, 90, true),
    session('pool-2', 221, 75, true)
  ];
}
