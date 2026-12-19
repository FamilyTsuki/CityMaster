import pool, { isDatabaseEnabled } from '../config/database.js';
import {
  CUSTOM_DISTRICTS_FILE,
  CUSTOM_ROUTES_FILE,
  DIFFICULTY_OVERRIDES_FILE,
} from '../config/paths.js';
import { readJsonFile, updateJsonFile } from '../utils/jsonStore.js';

export const MANUAL_DIFFICULTIES = ['easy', 'medium', 'hard'];

const normalizeStreetName = (name) => String(name).toLowerCase().trim();

async function readCityCollection(filePath, cityKey) {
  const all = await readJsonFile(filePath, {});
  return Array.isArray(all[cityKey]) ? all[cityKey] : [];
}

function findUpsertIndex(items, id, originalName) {
  return items.findIndex(
    (item) =>
      item.properties &&
      (item.properties.id === id ||
        (originalName &&
          (item.properties.name === originalName ||
            item.properties.originalName === originalName))),
  );
}

function findDeleteIndex(items, id) {
  return items.findIndex(
    (item) =>
      item.properties &&
      ((item.properties.id !== undefined && String(item.properties.id) === id) ||
        item.properties.name === id),
  );
}

function upsertFeature(filePath, cityKey, feature, originalName) {
  return updateJsonFile(filePath, {}, (all) => {
    if (!Array.isArray(all[cityKey])) all[cityKey] = [];
    const items = all[cityKey];
    const index = findUpsertIndex(items, feature.properties.id, originalName);
    if (index >= 0) {
      items[index] = feature;
    } else {
      items.push(feature);
    }
    return feature;
  });
}

function markFeatureDeleted(filePath, cityKey, id) {
  return updateJsonFile(filePath, {}, (all) => {
    if (!Array.isArray(all[cityKey])) all[cityKey] = [];
    const items = all[cityKey];
    const index = findDeleteIndex(items, id);
    if (index >= 0) {
      const previous = items[index].properties || {};
      items[index] = {
        type: 'Feature',
        properties: { ...previous, id, name: previous.name || id, isDeleted: true },
      };
    } else {
      items.push({ type: 'Feature', properties: { id, name: id, isDeleted: true } });
    }
  });
}

const COLLECTION_FILES = { district: CUSTOM_DISTRICTS_FILE, route: CUSTOM_ROUTES_FILE };

function collectionFile(itemType) {
  const file = COLLECTION_FILES[itemType];
  if (!file) throw new Error(`Unknown item type: ${itemType}`);
  return file;
}

export class CityCustomization {
  static async findStored(itemType, cityKey, { id, originalName = null, forDelete = false }) {
    const items = await readCityCollection(collectionFile(itemType), cityKey);
    const index = forDelete ? findDeleteIndex(items, String(id)) : findUpsertIndex(items, id, originalName);
    return index >= 0 ? items[index] : null;
  }

  static restoreStored(itemType, cityKey, id, feature) {
    return updateJsonFile(collectionFile(itemType), {}, (all) => {
      if (!Array.isArray(all[cityKey])) all[cityKey] = [];
      const items = all[cityKey];
      const index = items.findIndex((item) => item.properties && String(item.properties.id) === String(id));
      if (index >= 0 && feature) {
        items[index] = feature;
      } else if (index >= 0) {
        items.splice(index, 1);
      } else if (feature) {
        items.push(feature);
      }
    });
  }

  static getDistricts(cityKey) {
    return readCityCollection(CUSTOM_DISTRICTS_FILE, cityKey);
  }

  static getRoutes(cityKey) {
    return readCityCollection(CUSTOM_ROUTES_FILE, cityKey);
  }

  static saveDistrict(cityKey, feature, originalName = null) {
    return upsertFeature(CUSTOM_DISTRICTS_FILE, cityKey, feature, originalName);
  }

  static saveRoute(cityKey, feature, originalName = null) {
    return upsertFeature(CUSTOM_ROUTES_FILE, cityKey, feature, originalName);
  }

  static deleteDistrict(cityKey, id) {
    return markFeatureDeleted(CUSTOM_DISTRICTS_FILE, cityKey, String(id));
  }

  static deleteRoute(cityKey, id) {
    return markFeatureDeleted(CUSTOM_ROUTES_FILE, cityKey, String(id));
  }

  static async getDifficultyOverrides(cityKey) {
    const all = await readJsonFile(DIFFICULTY_OVERRIDES_FILE, {});
    const overrides = { ...(all[cityKey] || {}) };
    if (isDatabaseEnabled()) {
      const result = await pool.query(
        'SELECT street_name, difficulty FROM route_difficulties WHERE city_key = $1',
        [cityKey],
      );
      for (const row of result.rows) {
        overrides[normalizeStreetName(row.street_name)] = row.difficulty;
      }
    }
    return overrides;
  }

  static async setDifficultyOverride(cityKey, streetName, difficulty) {
    const nameKey = normalizeStreetName(streetName);
    const value = MANUAL_DIFFICULTIES.includes(difficulty) ? difficulty : null;

    if (isDatabaseEnabled()) {
      if (value) {
        await pool.query(
          `INSERT INTO route_difficulties (city_key, street_name, difficulty, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (city_key, street_name) DO UPDATE SET difficulty = $3, updated_at = NOW()`,
          [cityKey, nameKey, value],
        );
      } else {
        await pool.query(
          'DELETE FROM route_difficulties WHERE city_key = $1 AND street_name = $2',
          [cityKey, nameKey],
        );
      }
    }

    await updateJsonFile(DIFFICULTY_OVERRIDES_FILE, {}, (all) => {
      if (!all[cityKey] || typeof all[cityKey] !== 'object') all[cityKey] = {};
      if (value) {
        all[cityKey][nameKey] = value;
      } else {
        delete all[cityKey][nameKey];
      }
    });
    return value;
  }
}
