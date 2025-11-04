const CACHE_NAME = 'tienda-a-cache-v1';
const DB_NAME = 'tienda-a-db';
const DB_VERSION = 1;
const OBJECT_STORE = 'form-entries';

// Evento 'install' para precachear activos esenciales
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll([
        '/',                  // Página raíz
        '/index.html',        // HTML principal con el formulario
        '/styles.css',        // Estilos (ajustar si aplica)
        '/script.js',         // Scripts adicionales
        // Incluir imágenes u otros activos según el repositorio
      ]);
    })
  );
  self.skipWaiting();  // Activar inmediatamente para pruebas
});

// Evento 'activate' para limpieza de cachés obsoletos
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.filter(name => name !== CACHE_NAME).map(name => caches.delete(name))
      );
    })
  );
  self.clients.claim();  // Tomar control inmediato de las páginas
});

// Evento 'fetch' para interceptar solicitudes
self.addEventListener('fetch', event => {
  if (event.request.method === 'POST' && event.request.url.endsWith('/submit-form')) {  // Ajustar URL al action del form
    event.respondWith(
      fetch(event.request).catch(async () => {
        // Si falla la red, almacenar datos en IndexedDB
        const data = await event.request.json();
        const db = await openDB();
        const tx = db.transaction(OBJECT_STORE, 'readwrite');
        await tx.objectStore(OBJECT_STORE).add({ ...data, timestamp: Date.now() });
        await tx.done;
        return new Response(JSON.stringify({ message: 'Datos almacenados offline' }), { status: 200 });
      })
    );
  } else {
    // Estrategia network-first con fallback para recursos estáticos
    event.respondWith(
      fetch(event.request).catch(() => caches.match(event.request))
    );
  }
});

// Evento 'sync' para sincronizar datos pendientes
self.addEventListener('sync', event => {
  if (event.tag === 'sync-form') {
    event.waitUntil(syncData());
  }
});

// Función auxiliar para abrir IndexedDB
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(OBJECT_STORE)) {
        db.createObjectStore(OBJECT_STORE, { autoIncrement: true });
      }
    };
    request.onsuccess = e => resolve(e.target.result);
    request.onerror = e => reject(e.target.error);
  });
}

// Función para sincronizar datos
async function syncData() {
  const db = await openDB();
  const tx = db.transaction(OBJECT_STORE, 'readwrite');
  const store = tx.objectStore(OBJECT_STORE);
  const cursor = await store.openCursor();
  while (cursor) {
    const entry = cursor.value;
    try {
      await fetch('/submit-form', {  // Ajustar URL
        method: 'POST',
        body: JSON.stringify(entry),
        headers: { 'Content-Type': 'application/json' }
      });
      await cursor.delete();
    } catch (error) {
      console.error('Error en sincronización:', error);
      // Opcional: Reintentar en próximo sync
      break;
    }
    cursor = await cursor.continue();
  }
  await tx.done;
}