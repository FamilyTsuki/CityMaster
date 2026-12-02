export class HapticService {
  static isSupported() {
    return typeof navigator !== 'undefined' && 'vibrate' in navigator && typeof navigator.vibrate === 'function';
  }

  static isEnabled() {
    if (typeof localStorage === 'undefined') return true;
    return localStorage.getItem('haptic_enabled') !== 'false';
  }

  static setEnabled(enabled) {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('haptic_enabled', enabled ? 'true' : 'false');
    }
  }

  static toggle() {
    const next = !this.isEnabled();
    this.setEnabled(next);
    return next;
  }

  static vibrate(pattern) {
    if (!this.isEnabled() || !this.isSupported()) return false;
    try {
      return navigator.vibrate(pattern);
    } catch {
      return false;
    }
  }

  static tap() {
    return this.vibrate(15);
  }

  static success() {
    return this.vibrate([35, 30, 45]);
  }

  static combo(multiplier = 2) {
    if (multiplier >= 3) {
      return this.vibrate([40, 30, 40, 30, 75]);
    }
    return this.vibrate([40, 35, 55]);
  }

  static error() {
    return this.vibrate([70, 50, 90]);
  }

  static warning() {
    return this.vibrate(25);
  }
}

