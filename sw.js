const CACHE_NAME = "tekststudio-v4";

const PDFJS_VERSION = "3.11.174";
const PDFJS_MAIN = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.min.js`;
const PDFJS_WORKER = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.js`;

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./parser.js",
  "./manifest.json",
  PDFJS_MAIN,
  PDFJS_WORKER
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const asset of CORE_ASSETS) {
        try {
          if (asset.startsWith("http")) {
            const req = new Request(asset, { mode: "cors" });
            const res = await fetch(req);
            if (res.ok) {
              await cache.put(req, res);
            }
          } else {
            await cache.add(asset);
          }
        } catch (err) {
          // Laat installatie niet blokkeren als één externe asset tijdelijk faalt;
          // fetch-handler zal deze later bij gebruik alsnog cachen.
          console.warn("Kon asset bij installatie nog niet cachen:", asset, err);
        }
      }
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  event.respondWith(
    caches.match(event.request).then(async (cachedResponse) => {
      const networkPromise = fetch(event.request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            (networkResponse.status === 200 || networkResponse.type === "opaque")
          ) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseClone).catch(() => {});
            });
          }
          return networkResponse;
        })
        .catch(() => null);

      if (cachedResponse) {
        return cachedResponse;
      }

      const networkResponse = await networkPromise;
      if (networkResponse) {
        return networkResponse;
      }

      return new Response("Offline of bron niet beschikbaar", {
        status: 503,
        statusText: "Service Unavailable",
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    })
  );
});
