export class StorageService {
  static #DB_NAME = 'citymaster_storage';
  static #DB_VERSION = 1;
  static #STORE_CITIES = 'cached_cities';
  static #dbPromise = null;

  static #getDB() {
    if (typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    if (!this.#dbPromise) {
      this.#dbPromise = new Promise((resolve) => {
        try {
          const request = indexedDB.open(this.#DB_NAME, this.#DB_VERSION);

          request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(this.#STORE_CITIES)) {
              db.createObjectStore(this.#STORE_CITIES, { keyPath: 'key' });
            }
          };
          request.onsuccess = (event) => resolve(event.target.result);
          request.onerror = (err) => {
            console.warn('IndexedDB access error:', err);
            resolve(null);
          };
        } catch (err) {
          console.warn('IndexedDB initialization error:', err);
          resolve(null);
        }
      }).then((db) => {
        if (!db) this.#dbPromise = null;
        return db;
      });
    }
    return this.#dbPromise;
  }

  static async getCity(cityKey) {
    if (!cityKey) return null;
    const db = await this.#getDB();
    if (!db) return null;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([this.#STORE_CITIES], 'readonly');
        const store = tx.objectStore(this.#STORE_CITIES);
        const req = store.get(cityKey);

        req.onsuccess = () => {
          const record = req.result;
          resolve(record ? record.data : null);
        };

        req.onerror = () => {
          resolve(null);
        };
      } catch (err) {
        console.warn(`Error reading city ${cityKey} from IndexedDB:`, err);
        resolve(null);
      }
    });
  }

  static async setCity(cityKey, data, cityData = null, etag = null) {
    if (!cityKey || !data) return false;
    const db = await this.#getDB();
    if (!db) return false;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([this.#STORE_CITIES], 'readwrite');
        const store = tx.objectStore(this.#STORE_CITIES);
        const existingRequest = store.get(cityKey);

        existingRequest.onsuccess = () => {
          const existing = existingRequest.result || {};
          const resolvedCityData = cityData ||
            existing.cityData || {
              key: cityKey,
              name: cityKey.charAt(0).toUpperCase() + cityKey.slice(1),
            };
          store.put({
            key: cityKey,
            name: resolvedCityData.name || cityKey,
            cityData: resolvedCityData,
            data,
            etag: etag || null,
            updatedAt: Date.now(),
          });
        };

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (err) {
        console.warn(`Error storing city ${cityKey} in IndexedDB:`, err);
        resolve(false);
      }
    });
  }

  static async getCityRecord(cityKey) {
    if (!cityKey) return null;
    const db = await this.#getDB();
    if (!db) return null;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([this.#STORE_CITIES], 'readonly');
        const store = tx.objectStore(this.#STORE_CITIES);
        const req = store.get(cityKey);

        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (err) {
        console.warn(`Error reading city record ${cityKey} from IndexedDB:`, err);
        resolve(null);
      }
    });
  }

  static async getAllCachedCities() {
    const db = await this.#getDB();
    if (!db) return [];

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([this.#STORE_CITIES], 'readonly');
        const store = tx.objectStore(this.#STORE_CITIES);
        const req = store.getAll();

        req.onsuccess = () => {
          const records = req.result || [];
          const cities = records.map((r) => {
            const base = r.cityData || { key: r.key, name: r.name || r.key };
            return {
              ...base,
              key: r.key,
              name: base.name || r.name || r.key,
              isOfflineCached: true,
            };
          });
          resolve(cities);
        };
        req.onerror = () => resolve([]);
      } catch (err) {
        console.warn('Error fetching all cached cities:', err);
        resolve([]);
      }
    });
  }

  static async hasCity(cityKey) {
    const data = await this.getCity(cityKey);
    return data !== null;
  }

  static async deleteCity(cityKey) {
    if (!cityKey) return false;
    const db = await this.#getDB();
    if (!db) return false;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([this.#STORE_CITIES], 'readwrite');
        const store = tx.objectStore(this.#STORE_CITIES);
        const req = store.delete(cityKey);

        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  static async clear() {
    const db = await this.#getDB();
    if (!db) return false;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([this.#STORE_CITIES], 'readwrite');
        const store = tx.objectStore(this.#STORE_CITIES);
        const req = store.clear();

        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }
}

