import { TIME_ZONE } from './club.js';

export const DEFAULT_WEEKLY_HOURS = Array.from({ length: 7 }, (_, day) => ({
  day, working: true, open: '10:00', close: '23:00'
}));

const clockFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true
});
const dateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
});
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const IST_OFFSET = 330 * 60_000;

export function localDateKey(value) {
  return dateFormat.format(value instanceof Date ? value : new Date(value));
}

function dayStart(key) {
  const [year, month, day] = key.split('-').map(Number);
  return Date.UTC(year, month - 1, day) - IST_OFFSET;
}

function addDays(key, count) {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + count));
  return [date.getUTCFullYear(), String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0')].join('-');
}

function weekdayOf(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function clockMinutes(value) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value ?? '')) return null;
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

export function validClockTime(value) {
  return clockMinutes(value) !== null;
}

export function localDateTimeToEpoch(date, time) {
  if (!validDateKey(date)) return null;
  const minutes = clockMinutes(time);
  return minutes === null ? null : dayStart(date) + minutes * 60_000;
}

export function localTimeKey(value) {
  return timeFormat.format(value);
}

export function validHours(hours) {
  return hours && typeof hours === 'object' &&
    typeof hours.working === 'boolean' &&
    (hours.working
      ? clockMinutes(hours.open) !== null && clockMinutes(hours.close) !== null &&
        clockMinutes(hours.open) < clockMinutes(hours.close)
      : true);
}

export function validDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

export function scheduleForDate(hours, key) {
  const override = hours?.overrides?.[key];
  if (override) return override;
  return hours?.weekly?.[weekdayOf(key)] ?? DEFAULT_WEEKLY_HOURS[weekdayOf(key)];
}

function intervalFor(schedule, key) {
  if (!schedule?.working) return null;
  const openMinutes = clockMinutes(schedule.open);
  const closeMinutes = clockMinutes(schedule.close);
  if (openMinutes === null || closeMinutes === null || openMinutes >= closeMinutes) return null;
  return {
    openAt: dayStart(key) + openMinutes * 60_000,
    closeAt: dayStart(key) + closeMinutes * 60_000
  };
}

export function clubStatus(hours, now = Date.now()) {
  const key = localDateKey(now);
  const schedule = scheduleForDate(hours, key);
  const interval = intervalFor(schedule, key);
  const clock = clockFormat.format(now);
  const nextDate = () => addDays(key, 1);
  const findNextOpening = () => {
    for (let offset = 0; offset < 14; offset++) {
      const date = addDays(key, offset);
      const day = scheduleForDate(hours, date);
      const range = intervalFor(day, date);
      if (range && range.openAt > now) return { ...range, date };
    }
    return null;
  };

  if (interval && now >= interval.openAt && now < interval.closeAt) {
    return {
      open: true, openAt: interval.openAt, closeAt: interval.closeAt,
      label: `Open Now | ${clockFormat.format(interval.openAt)} – ${clockFormat.format(interval.closeAt)}`
    };
  }
  const upcoming = findNextOpening();
  const holiday = !schedule?.working;
  if (holiday) return {
    open: false, holiday: true, nextOpenAt: upcoming?.openAt,
    label: 'Closed for Today – Holiday'
  };
  if (upcoming?.date === key) {
    return {
      open: false, nextOpenAt: upcoming.openAt,
      label: `Opens Today at ${clockFormat.format(upcoming.openAt)}`
    };
  }
  if (upcoming) {
    return {
      open: false, nextOpenAt: upcoming.openAt,
      label: `Closed – Opens ${upcoming.date === nextDate() ? 'Tomorrow' : upcoming.date} at ${clockFormat.format(upcoming.openAt)}`
    };
  }
  return { open: false, holiday, label: `Closed – ${clock}` };
}

export function openingInterval(hours, now) {
  const key = localDateKey(now);
  const schedule = scheduleForDate(hours, key);
  return intervalFor(schedule, key);
}

