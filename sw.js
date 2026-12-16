const CACHE_NAME = "accupower-lab-v7";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.svg",
  "./icon-512.svg",
  "./css/tokens.css",
  "./css/layout.css",
  "./css/components.css",
  "./js/main.js",
  "./js/hostBridge.js",
  "./js/engine/calibration.js",
  "./js/engine/AccuPowerEngine.js",
  "./js/engine/biomechanics.js",
  "./js/engine/mathFilter.js",
  "./js/engine/simulator.js",
  "./js/engine/serialBridge.js",
  "./js/ui/forceChart.js",
  "./js/ui/copView.js",
  "./js/ui/metricsPanel.js",
  "./js/storage/prefsStorage.js",
  "./js/storage/trialsDb.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((resp) => {
          if (!resp || resp.status !== 200 || resp.type !== "basic") return resp;
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          return resp;
        })
        .catch(() => caches.match("./index.html"));
    })
  );
});
