const MODERATOR_CITIES_KEY = 'moderator_cities';
const ROLE_KEY = 'role';
const ROLES = ['player', 'moderator', 'super_moderator', 'admin'];

export function isAdminSession() {
  return localStorage.getItem('is_admin') === 'true';
}

export function getModeratorCities() {
  try {
    const cities = JSON.parse(localStorage.getItem(MODERATOR_CITIES_KEY) || '[]');
    return Array.isArray(cities) ? cities.filter((c) => c && typeof c.key === 'string') : [];
  } catch {
    return [];
  }
}

export function setModeratorCities(cities) {
  if (Array.isArray(cities) && cities.length > 0) {
    localStorage.setItem(MODERATOR_CITIES_KEY, JSON.stringify(cities));
  } else {
    localStorage.removeItem(MODERATOR_CITIES_KEY);
  }
}

function getSessionRole() {
  if (isAdminSession()) return 'admin';
  const role = localStorage.getItem(ROLE_KEY);
  return ROLES.includes(role) ? role : 'player';
}

export function setSessionRole(role) {
  if (ROLES.includes(role) && role !== 'player') {
    localStorage.setItem(ROLE_KEY, role);
  } else {
    localStorage.removeItem(ROLE_KEY);
  }
}

export function canOpenEditor() {
  return isAdminSession() || getModeratorCities().length > 0;
}

export function canEditCity(cityKey) {
  if (!cityKey) return false;
  return isAdminSession() || getModeratorCities().some((c) => c.key === cityKey);
}

export function canValidateCity(cityKey) {
  if (!cityKey) return false;
  if (isAdminSession()) return true;
  return getSessionRole() === 'super_moderator' && getModeratorCities().some((c) => c.key === cityKey);
}

export function canReviewProposals() {
  return isAdminSession() || getSessionRole() === 'super_moderator';
}
