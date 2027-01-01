/* TrackFlow background push notification worker (FCM / Web Push) */
/* Enforces same-origin click targets and bounded text fields. */

function toSafeSameOriginUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '/'), self.location.origin);
    if (
      parsed.origin === self.location.origin &&
      (parsed.protocol === 'https:' || parsed.protocol === 'http:')
    ) {
      return parsed.href;
    }
  } catch {
    // fall through to safe root URL
  }
  return new URL('/', self.location.origin).href;
}

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {
      notification: {
        title: 'TrackFlow Reminder',
        body: event.data ? event.data.text() : '',
      },
    };
  }

  const notif = payload.notification || payload.data || {};
  const title = String(notif.title || 'TrackFlow Reminder').slice(0, 120);
  const body = String(notif.body || 'You have an upcoming task or event reminder.').slice(0, 300);
  const safeUrl = toSafeSameOriginUrl(notif.url);

  const options = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: String(notif.tag || 'trackflow-reminder').slice(0, 120),
    data: { url: safeUrl },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = toSafeSameOriginUrl(
    event.notification.data && event.notification.data.url,
  );

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
