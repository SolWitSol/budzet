// Online version only: forcing the newest files onto this device.

/** Throws away the service worker and its cache, then reloads: the newest files are fetched from the server. */
export async function forceRefresh() {
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.();
    await Promise.all((regs || []).map((r) => r.unregister()));
    await Promise.all((await caches.keys()).filter((k) => k.startsWith('budzet-')).map((k) => caches.delete(k)));
  } catch (err) {
    console.warn('Odświeżanie:', err.message);
  }
  location.reload();
}

