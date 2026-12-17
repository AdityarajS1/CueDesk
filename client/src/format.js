import { TIME_ZONE } from '../../shared/club.js';

const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true
});
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric'
});

export const time = value => timeFormat.format(value);
export const date = value => dateFormat.format(value);
export const money = amount => '₹' + amount.toLocaleString('en-IN');

export function duration(value) {
  if (value < 60) return value + ' min';
  const minutes = value % 60;
  return Math.floor(value / 60) + ' hr' + (minutes ? ' ' + minutes + ' min' : '');
}
