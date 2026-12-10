import { getPref, setPref } from './prefs.js';
import { pendingAlerts } from './core/alerts.js';

// Local notifications only (no server, no push): they appear when the app is opened or while it stays open.
// A phone cannot be woken by a static web page; for a reminder with the app closed use the calendar event in Ustawienia.

export const notificationsSupported = () => 'Notification' in window;
export const notificationsOn = () => notificationsSupported() && getPref('notify') === true && window.Notification.permission === 'granted';

/** Asks the browser for permission (must run from a tap) and remembers the choice on this device. */
export async function enableNotifications() {
  if (!notificationsSupported()) return { ok: false, message: 'Ta przeglądarka nie obsługuje powiadomień. Na iPhonie dodaj najpierw aplikację do ekranu początkowego.' };
  const permission = window.Notification.permission === 'granted' ? 'granted' : await window.Notification.requestPermission();
  if (permission !== 'granted') {
    setPref('notify', false);
    return { ok: false, message: permission === 'denied' ? 'Powiadomienia są zablokowane w ustawieniach przeglądarki/telefonu dla tej strony.' : 'Nie zezwolono na powiadomienia.' };
  }
  setPref('notify', true);
  return { ok: true, message: 'Powiadomienia włączone na tym urządzeniu.' };
}

export function disableNotifications() { setPref('notify', false); }

/** Shows a notification through the service worker when there is one (needed on phones), otherwise directly. */
export async function showNotification(title, body, tag = undefined) {
  const options = { body, tag, lang: 'pl', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' };
  try {
    const reg = await navigator.serviceWorker?.getRegistration?.();
    if (reg?.showNotification) { await reg.showNotification(title, options); return true; }
    new window.Notification(title, options);
    return true;
  } catch { return false; }
}

/** Shows what is due today and was not shown yet (once per day per situation). Safe to call often. */
export async function checkNotifications(state, today) {
  if (!notificationsOn()) return 0;
  const sent = new Set(getPref('notified', []));
  let shown = 0;
  for (const a of pendingAlerts(state, today)) {
    if (sent.has(a.key)) continue;
    if (await showNotification(a.title, a.body, a.tag)) { sent.add(a.key); shown += 1; }
  }
  if (shown) setPref('notified', [...sent].slice(-60));
  return shown;
}
