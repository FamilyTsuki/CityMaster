import path from 'path';
import { fileURLToPath } from 'url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export const ROOT_DIR = path.resolve(currentDir, '..', '..', '..');
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
export const CONFIG_DIR = path.join(ROOT_DIR, 'config');
export const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');

export const DATA_DIR = process.env.CITYMASTER_DATA_DIR
  ? path.resolve(process.env.CITYMASTER_DATA_DIR)
  : path.join(PUBLIC_DIR, 'assets', 'data');

export const STATE_DIR = process.env.CITYMASTER_STATE_DIR
  ? path.resolve(process.env.CITYMASTER_STATE_DIR)
  : CONFIG_DIR;

export const BASE_CITIES_FILE = path.join(CONFIG_DIR, 'cities.json');
export const CUSTOM_CITIES_FILE = path.join(STATE_DIR, 'custom_cities.json');
export const USERS_FILE = path.join(STATE_DIR, 'users.json');
export const MODERATOR_APPLICATIONS_FILE = path.join(STATE_DIR, 'moderator_applications.json');
export const USER_ZONES_FILE = path.join(STATE_DIR, 'user_zones.json');
export const EDIT_PROPOSALS_FILE = path.join(STATE_DIR, 'edit_proposals.json');
export const EDIT_HISTORY_FILE = path.join(STATE_DIR, 'edit_history.json');

export const CUSTOM_DISTRICTS_FILE = path.join(DATA_DIR, 'custom_districts.json');
export const CUSTOM_ROUTES_FILE = path.join(DATA_DIR, 'custom_routes.json');
export const DIFFICULTY_OVERRIDES_FILE = path.join(DATA_DIR, 'difficulty_overrides.json');
export const GLOBAL_SETTINGS_FILE = path.join(DATA_DIR, 'global_settings.json');

const CITY_KEY_PATTERN = /^[a-z0-9_]+$/;

export function isValidCityKey(cityKey) {
  return typeof cityKey === 'string' && CITY_KEY_PATTERN.test(cityKey);
}

export function cityDataFile(cityKey) {
  if (!isValidCityKey(cityKey)) {
    throw new Error(`Invalid city key: ${cityKey}`);
  }
  return path.join(DATA_DIR, `${cityKey}.json`);
}
