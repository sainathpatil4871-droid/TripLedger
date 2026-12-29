const SHARE_DB_NAME = 'tripledger_share_db';
const SHARE_STORE_NAME = 'pending_receipt';
const SHARE_KEY = 'latest';

function openShareDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SHARE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SHARE_STORE_NAME)) {
        db.createObjectStore(SHARE_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveSharedReceiptRecord(record) {
  const db = await openShareDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SHARE_STORE_NAME, 'readwrite');
    tx.objectStore(SHARE_STORE_NAME).put(record, SHARE_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method === 'POST' &&
    url.origin === self.location.origin &&
    url.pathname === '/share-receipt'
  ) {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const rawFile = formData.get('receipt');
          const title = String(formData.get('title') || '').slice(0, 300);
          const text = String(formData.get('text') || '').slice(0, 4000);
          const sharedUrl = String(formData.get('url') || '').slice(0, 500);

          let fileBlob = null;
          let fileName = '';
          let mimeType = '';
          if (rawFile && typeof rawFile === 'object' && 'arrayBuffer' in rawFile && rawFile.size > 0) {
            fileBlob = rawFile;
            fileName = String(rawFile.name || 'upi-receipt.jpg').slice(0, 120);
            mimeType = String(rawFile.type || 'image/jpeg').slice(0, 64);
          }

          await saveSharedReceiptRecord({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            createdAt: Date.now(),
            title,
            text,
            url: sharedUrl,
            fileBlob,
            fileName,
            mimeType,
          });
        } catch {
          // Proceed to app even if saving failed so user gets control back cleanly
        }
        return Response.redirect('/?shared-receipt=1', 303);
      })(),
    );
  }
});
