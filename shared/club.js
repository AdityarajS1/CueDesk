export const CLUB = 'The Break Room, Pune';
export const TIME_ZONE = 'Asia/Kolkata';
export const MINUTE = 60_000;
export const TYPES = ['Pool', 'Snooker'];
export const TABLES = [
  { id: 'pool-1', type: 'Pool', name: 'Pool 01', rate: 180 },
  { id: 'pool-2', type: 'Pool', name: 'Pool 02', rate: 180 },
  { id: 'pool-3', type: 'Pool', name: 'Pool 03', rate: 180 },
  { id: 'snooker-1', type: 'Snooker', name: 'Snooker 01', rate: 300 },
  { id: 'snooker-2', type: 'Snooker', name: 'Snooker 02', rate: 300 },
  { id: 'snooker-3', type: 'Snooker', name: 'Snooker 03', rate: 300 }
];

export function findTable(id) {
  return TABLES.find(table => table.id === id);
}

export function validMinutes(value) {
  return Number.isInteger(value) && value >= 5 && value <= 480;
}

// All money is in whole rupees. A started minute is billable.
export function bill(startedAt, endedAt, rate) {
  const minutes = Math.max(1, Math.ceil((endedAt - startedAt) / MINUTE));
  return { minutes, amount: Math.round(minutes * rate / 60) };
}

export function remainingMinutes(session, now) {
  return Math.ceil((session.expectedEndAt - now) / MINUTE);
}

export function nextFinish(tables, now) {
  return tables.map(table => table.session)
    .filter(session => session && session.expectedEndAt > now)
    .sort((a, b) => a.expectedEndAt - b.expectedEndAt)[0];
}
