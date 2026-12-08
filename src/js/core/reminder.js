import { monthKey } from './dates.js';

export const REMINDER_DAY = 10;

/**
 * Reminder to fill in the month: from the 10th on, as long as no income has been entered for the month
 * and the reminder was not dismissed for it. `dismissedMonth` = month key the user already said "later" to.
 */
export function reminderDue(state, today, dismissedMonth = null) {
  const key = monthKey(today);
  if (Number(today.slice(8, 10)) < REMINDER_DAY || dismissedMonth === key) return false;
  return !state.transactions.some((t) => t.type === 'income' && monthKey(t.date) === key);
}

/**
 * Calendar file with a monthly reminder on the 10th at 9:00 (the phone's calendar notifies even when the app is closed –
 * a web app without its own server cannot do that reliably itself).
 */
export function buildReminderIcs(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const year = now.getUTCFullYear();
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Budzet domowy//PL', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', 'UID:budzet-przypomnienie-10@budzet-domowy', `DTSTAMP:${stamp}`,
    `DTSTART:${year}0110T090000`, 'DTEND:' + `${year}0110T091500`, 'RRULE:FREQ=MONTHLY;BYMONTHDAY=10',
    'SUMMARY:Budżet domowy – uzupełnij wpisy', 'DESCRIPTION:Dodaj przychody i wpłaty na konta wirtualne za ten miesiąc.',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Budżet domowy – uzupełnij wpisy', 'TRIGGER:PT0S', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return `${lines.join('\r\n')}\r\n`;
}
