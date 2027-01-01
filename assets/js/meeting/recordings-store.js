/* ME MEET — مخزن التسجيلات الدائم (IndexedDB، على جهاز المستخدم فقط)
 * العقد: MeetingRecordings.add({blob, name, mime, durationMs, code}) -> id
 *        MeetingRecordings.list() -> [meta...]  (الأحدث الأول)
 *        MeetingRecordings.get(id) -> {meta, blob}
 *        MeetingRecordings.remove(id)
 */
(function (global) {
  'use strict';
  var DB_NAME = 'memmet', STORE = 'recordings', VERSION = 1;

  function open() {
    return new Promise(function (resolve, reject) {
      if (!global.indexedDB) return reject(new Error('IndexedDB مش متاح'));
      var req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function tx(db, mode) { return db.transaction(STORE, mode).objectStore(STORE); }

  var API = {
    add: function (rec) {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var id = 'rec-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
          var row = {
            id: id, name: rec.name || ('me-meet-' + id + '.webm'),
            mime: rec.mime || 'video/webm', size: rec.blob.size,
            durationMs: rec.durationMs || 0, code: rec.code || '',
            at: Date.now(), blob: rec.blob
          };
          var r = tx(db, 'readwrite').put(row);
          r.onsuccess = function () { resolve(row); };
          r.onerror = function () { reject(r.error); };
        });
      });
    },
    /* مسودة تسجيل جارية: بتتحدث كل ثواني، ولو الصفحة اتقفلت بتفضل موجودة */
    saveDraft: function (id, rec) {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var row = {
            id: id, name: rec.name || ('مسودة-' + id + '.webm'),
            mime: rec.mime || 'video/webm', size: rec.blob ? rec.blob.size : 0,
            durationMs: rec.durationMs || 0, code: rec.code || '',
            at: Date.now(), draft: true, blob: rec.blob
          };
          var r = tx(db, 'readwrite').put(row);
          r.onsuccess = function () { resolve(row); };
          r.onerror = function () { reject(r.error); };
        });
      });
    },
    removeDraft: function (id) {
      return open().then(function (db) {
        return new Promise(function (resolve) {
          var r = tx(db, 'readwrite').delete(id);
          r.onsuccess = function () { resolve(true); };
          r.onerror = function () { resolve(false); };
        });
      });
    },
    list: function () {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var out = [];
          var r = tx(db, 'readonly').openCursor();
          r.onsuccess = function (e) {
            var c = e.target.result;
            if (c) {
              var v = c.value;
              out.push({ id: v.id, name: v.name, mime: v.mime, size: v.size, durationMs: v.durationMs, code: v.code, at: v.at, draft: !!v.draft });
              c.continue();
            } else {
              out.sort(function (a, b) { return b.at - a.at; });
              resolve(out);
            }
          };
          r.onerror = function () { reject(r.error); };
        });
      });
    },
    get: function (id) {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var r = tx(db, 'readonly').get(id);
          r.onsuccess = function () { resolve(r.result || null); };
          r.onerror = function () { reject(r.error); };
        });
      });
    },
    remove: function (id) {
      return open().then(function (db) {
        return new Promise(function (resolve) {
          var r = tx(db, 'readwrite').delete(id);
          r.onsuccess = function () { resolve(true); };
          r.onerror = function () { resolve(false); };
        });
      });
    }
  };

  global.MeetingRecordings = API;
})(typeof window !== 'undefined' ? window : globalThis);
