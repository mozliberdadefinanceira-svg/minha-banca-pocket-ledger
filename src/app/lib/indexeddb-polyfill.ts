import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';

if (typeof window !== 'undefined' && !window.indexedDB) {
  try {
    Object.defineProperty(window, 'indexedDB', {
      value: fakeIndexedDB,
      enumerable: false,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, 'IDBKeyRange', {
      value: fakeIDBKeyRange,
      enumerable: false,
      configurable: true,
      writable: true,
    });
    console.warn("IndexedDB is blocked or missing. Using in-memory fallback.");
  } catch (err) {
    console.error("Failed to load fake-indexeddb fallback", err);
  }
}
