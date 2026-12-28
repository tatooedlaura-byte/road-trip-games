// Service Worker for Road Trip Games
const VERSION = '1.149.0';
const CACHE_NAME = `roadtrip-v${VERSION}`;

// Everything the app needs to run fully offline. Keep in sync when adding games/assets.
const urlsToCache = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.svg',
  './icon-512.svg',
  './icon-192.png',
  './icon-512.png',
  './travelFacts.js',
  './data/states.json',
  './data/ghost-words.txt',
  './data/spelling-bee-words.txt',
  // Games
  './games/2048.js',
  './games/anagrams.js',
  './games/arcade-common.js',
  './games/asteroids.js',
  './games/battleship.js',
  './games/boggle.js',
  './games/breakout.js',
  './games/caverns-of-mars.js',
  './games/centipede.js',
  './games/connect4.js',
  './games/connections.js',
  './games/crossword.js',
  './games/cryptogram.js',
  './games/dots-and-boxes.js',
  './games/downhill-skier.js',
  './games/drugwars.js',
  './games/frogger.js',
  './games/galaga.js',
  './games/galaxian.js',
  './games/ghost.js',
  './games/guess-who.js',
  './games/hangman.js',
  './games/joust.js',
  './games/letterboxed.js',
  './games/minesweeper.js',
  './games/othello.js',
  './games/pacman.js',
  './games/qix.js',
  './games/scattergories.js',
  './games/snake.js',
  './games/spelling-bee.js',
  './games/texttwist.js',
  './games/tictactoe.js',
  './games/trash.js',
  './games/tunnel-runner.js',
  './games/war.js',
  './games/word-ladder.js',
  './games/wordle.js',
  './games/would-you-rather.js',
  // Game assets
  './assets/joust/bird-animated.png',
  './assets/joust/birds-32x32.png',
  './assets/joust/dino-characters.png',
  './assets/joust/enemy-sprites.png',
  './assets/tunnel-runner/background.png',
  './assets/tunnel-runner/coin.png',
  './assets/tunnel-runner/fire00.png',
  './assets/tunnel-runner/fire01.png',
  './assets/tunnel-runner/fire02.png',
  './assets/tunnel-runner/fire03.png',
  './assets/tunnel-runner/fire04.png',
  './assets/tunnel-runner/fire05.png',
  './assets/tunnel-runner/fire06.png',
  './assets/tunnel-runner/fire07.png',
  './assets/tunnel-runner/fire08.png',
  './assets/tunnel-runner/fire09.png',
  './assets/tunnel-runner/fire10.png',
  './assets/tunnel-runner/fire11.png',
  './assets/tunnel-runner/fire12.png',
  './assets/tunnel-runner/fire13.png',
  './assets/tunnel-runner/fire14.png',
  './assets/tunnel-runner/fire15.png',
  './assets/tunnel-runner/fire16.png',
  './assets/tunnel-runner/fire17.png',
  './assets/tunnel-runner/fire18.png',
  './assets/tunnel-runner/fire19.png',
  './assets/tunnel-runner/meteorBrown_big1.png',
  './assets/tunnel-runner/meteorBrown_big2.png',
  './assets/tunnel-runner/meteorBrown_big3.png',
  './assets/tunnel-runner/meteorBrown_big4.png',
  './assets/tunnel-runner/meteorGrey_big1.png',
  './assets/tunnel-runner/meteorGrey_big2.png',
  './assets/tunnel-runner/meteorGrey_big3.png',
  './assets/tunnel-runner/meteorGrey_big4.png',
  './assets/tunnel-runner/ship.png',
  './assets/tunnel-runner/star1.png',
  './assets/tunnel-runner/star2.png',
];

// Cache key without the query string, so `games/foo.js?v=1.2.3` and `foo.js` share one entry.
function cacheKey(request) {
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  return url.href;
}

// Install: precache (one missing file must not abort the whole install)
self.addEventListener('install', event => {
  console.log('Installing service worker version:', VERSION);
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.all(urlsToCache.map(url =>
        fetch(new Request(url, { cache: 'reload' }))
          .then(resp => { if (resp.ok) return cache.put(url, resp); })
          .catch(err => console.warn('Precache failed for', url, err))
      ))
    )
  );
});

// Fetch: network-first (so updates are seen immediately when online), cache every
// good same-origin response, and fall back to the cache when offline.
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isNavigation = request.mode === 'navigate';

  event.respondWith(
    fetch(request)
      .then(response => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(cacheKey(request), copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(cacheKey(request), { ignoreSearch: true })
          .then(cached => cached || caches.match(request, { ignoreSearch: true }))
          .then(cached => {
            if (cached) return cached;
            // Only page navigations get the app shell; never hand index.html to an image/script
            if (isNavigation) return caches.match('./index.html', { ignoreSearch: true });
            return Response.error();
          })
      )
  );
});

// Activate: drop old caches, take control, and tell open pages a new version is live
// (the page shows a tap-to-refresh toast; it never force-reloads).
self.addEventListener('activate', event => {
  event.waitUntil(
    Promise.all([
      caches.keys().then(names => Promise.all(
        names.filter(name => name !== CACHE_NAME).map(name => caches.delete(name))
      )),
      clients.claim()
    ]).then(() => clients.matchAll().then(list => {
      list.forEach(client => client.postMessage({ type: 'UPDATE_AVAILABLE', version: VERSION }));
    }))
  );
});
