// IndexedDB v2: Adskiller lette metadata (trials) fra tunge tidsserier (trial_samples)
// for hurtig opstart ved mange forsøg og beskyttelse via navigator.storage.persist().
const DB_NAME = "accupower_lab_db";
const DB_VERSION = 2;
const META_STORE = "trials";
const SAMPLES_STORE = "trial_samples";

export async function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === "function") {
      const already = typeof navigator.storage.persisted === "function"
        ? await navigator.storage.persisted()
        : false;
      if (already) return true;
      return await navigator.storage.persist();
    }
  } catch (_) {}
  return false;
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB understøttes ikke i denne browser."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        const store = db.createObjectStore(META_STORE, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(SAMPLES_STORE)) {
        db.createObjectStore(SAMPLES_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Kunne ikke åbne IndexedDB."));
  });
}

export async function saveTrialToDb(trial) {
  const db = await openDb();
  const createdAt = trial.createdAt || Date.now();
  const { samples = [], ...metaOnly } = trial;
  const metaRecord = { ...metaOnly, sampleCount: samples.length, createdAt };
  const samplesRecord = { id: trial.id, samples };

  return new Promise((resolve, reject) => {
    const tx = db.transaction([META_STORE, SAMPLES_STORE], "readwrite");
    tx.objectStore(META_STORE).put(metaRecord);
    tx.objectStore(SAMPLES_STORE).put(samplesRecord);
    tx.oncomplete = () => resolve({ ...metaRecord, samples });
    tx.onerror = () => reject(tx.error || new Error("Kunne ikke skrive måling til IndexedDB."));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB-transaktion blev afbrudt."));
  });
}

export async function listTrialsFromDb() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, "readonly");
    const req = tx.objectStore(META_STORE).getAll();
    req.onsuccess = () => {
      const rawList = Array.isArray(req.result) ? req.result : [];
      // Returnér kun lette metadata til opstart og tabel (samples lazy-loades ved behov)
      const list = rawList.map((item) => {
        if (Array.isArray(item.samples)) {
          const { samples, ...meta } = item;
          return { ...meta, sampleCount: samples.length };
        }
        return item;
      });
      list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      resolve(list);
    };
    req.onerror = () => reject(req.error || new Error("Kunne ikke læse historik fra IndexedDB."));
  });
}

export async function getTrialSamplesFromDb(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([SAMPLES_STORE, META_STORE], "readonly");
    const sampleReq = tx.objectStore(SAMPLES_STORE).get(id);
    sampleReq.onsuccess = () => {
      if (sampleReq.result && Array.isArray(sampleReq.result.samples)) {
        resolve(sampleReq.result.samples);
        return;
      }
      // Fallback til ældre v1-poster hvor samples lå direkte i trials-storen
      const legacyReq = tx.objectStore(META_STORE).get(id);
      legacyReq.onsuccess = () => {
        resolve(Array.isArray(legacyReq.result?.samples) ? legacyReq.result.samples : []);
      };
      legacyReq.onerror = () => reject(legacyReq.error);
    };
    sampleReq.onerror = () => reject(sampleReq.error || new Error("Kunne ikke indlæse kurvedata."));
  });
}

export async function clearTrialsInDb() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([META_STORE, SAMPLES_STORE], "readwrite");
    tx.objectStore(META_STORE).clear();
    tx.objectStore(SAMPLES_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Kunne ikke rydde IndexedDB."));
  });
}
