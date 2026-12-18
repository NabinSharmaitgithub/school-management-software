/* Firebase Cloud Messaging service worker.
   The (public) Firebase web config arrives via query string from
   lib/notification-client.ts; no secrets live in this file. */
importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js");

const params = new URL(self.location.href).searchParams;
const config = {
  apiKey: params.get("apiKey"),
  authDomain: params.get("authDomain"),
  projectId: params.get("projectId"),
  messagingSenderId: params.get("messagingSenderId"),
  appId: params.get("appId"),
};

if (config.apiKey && config.messagingSenderId) {
  firebase.initializeApp(config);
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage((payload) => {
    // Server sends data-only payloads so this is the single display path
    // (a notification payload would also auto-display = duplicates).
    const data = payload.data || {};
    const title = data.title || (payload.notification && payload.notification.title) || "School notification";
    const href = data.href || "/dashboard";
    self.registration.showNotification(title, {
      body: data.body || (payload.notification && payload.notification.body) || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { href },
    });
  });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = (event.notification.data && event.notification.data.href) || "/dashboard";
  const url = new URL(href, self.location.origin).href;
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url === url && "focus" in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow(url);
      return undefined;
    })
  );
});
