import { ApiService } from "./ApiService.js";
import { applyRouteMeta } from "./SeoService.js";
import { normalizeLang } from "../utils/seo.js";

export class I18nService {
  #currentLang;
  #translations;
  #listeners;
  static #instance = null;

  constructor() {
    if (I18nService.#instance) {
      return I18nService.#instance;
    }
    let saved = null;
    const fromUrl =
      typeof window !== "undefined" && window.location
        ? normalizeLang(new URLSearchParams(window.location.search).get("lang"))
        : null;
    try {
      if (typeof localStorage !== "undefined" && localStorage) {
        if (fromUrl) localStorage.setItem("lang", fromUrl);
        saved = fromUrl || localStorage.getItem("lang");
      }
    } catch (_) {
      saved = fromUrl;
    }
    const userAgent = (typeof navigator !== "undefined" && navigator.userAgent) || "";
    const isCrawler = /bot|crawl|spider|slurp|facebookexternalhit/i.test(userAgent);
    const browser = !isCrawler && (
      (typeof navigator !== "undefined" && navigator.language) ||
      ""
    )
      .toLowerCase()
      .startsWith("en")
      ? "en"
      : "fr";
    this.#currentLang = saved || browser;
    this.#translations = {};
    this.#listeners = [];
    I18nService.#instance = this;
  }

  static getInstance() {
    if (!I18nService.#instance) {
      I18nService.#instance = new I18nService();
    }
    return I18nService.#instance;
  }

  get currentLang() {
    return this.#currentLang;
  }

  async init() {
    await this.#loadDictionary(this.#currentLang);
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.lang = this.#currentLang;
    }
    this.translateDOM();
  }

  async setLanguage(lang) {
    if (this.#currentLang === lang && this.#translations[lang]) return;
    await this.#loadDictionary(lang);
    this.#currentLang = lang;
    localStorage.setItem("lang", lang);
    document.documentElement.lang = lang;
    this.translateDOM();
    this.#notifyListeners();
  }

  async #loadDictionary(lang) {
    if (this.#translations[lang]) return;
    try {
      const res = await ApiService.get(
        `/assets/i18n/${lang}.json?t=${Date.now()}`,
        { includeAuth: false },
      );
      if (!res.ok || !res.data) {
        throw new Error(`Could not load dictionary for language: ${lang}`);
      }
      this.#translations[lang] = res.data;
    } catch (err) {
      console.warn(`Failed loading ${lang}.json fallback to fr`, err);
      if (lang !== "fr" && !this.#translations["fr"]) {
        await this.#loadDictionary("fr");
      }
    }
  }

  t(keyPath, params = {}, fallback = null) {
    const dict =
      this.#translations[this.#currentLang] || this.#translations["fr"] || {};
    const keys = keyPath.split(".");
    let result = dict;

    for (const key of keys) {
      if (result && typeof result === "object" && key in result) {
        result = result[key];
      } else {
        return fallback !== null ? fallback : keyPath;
      }
    }

    if (typeof result !== "string")
      return fallback !== null ? fallback : keyPath;

    let text = result;
    Object.entries(params).forEach(([k, v]) => {
      text = text.replace(new RegExp(`\\{${k}\\}`, "g"), v);
    });

    return text;
  }

  formatError(rawError) {
    if (!rawError || typeof rawError !== "string") {
      return this.t("errors.network_error");
    }

    const lower = rawError.toLowerCase();
    if (
      lower.includes("token") ||
      lower.includes("expired") ||
      lower.includes("unauthorized") ||
      lower.includes("access token")
    ) {
      return this.t("errors.session_expired");
    }
    if (
      lower.includes("invalid username or password") ||
      lower.includes("credentials")
    ) {
      return this.t("errors.invalid_credentials");
    }
    if (lower.includes("already exists") || lower.includes("existe déjà")) {
      return this.t("errors.user_exists");
    }
    if (lower.includes("large") || lower.includes("volumineuse")) {
      return this.t("errors.file_too_large");
    }
    if (
      lower.includes("not_enough_streets_difficulty") ||
      lower.includes("not enough streets")
    ) {
      return this.t("errors.not_enough_streets_difficulty");
    }
    if (lower.includes("overpass")) {
      return this.t(
        "errors.overpass_busy",
        {},
        "Le serveur de cartographie (Overpass API) est surchargé ou indisponible. Veuillez réessayer.",
      );
    }

    if (
      rawError.includes(" ") &&
      !lower.includes("failed to fetch") &&
      !lower.includes("networkerror") &&
      !lower.includes("error")
    ) {
      return rawError;
    }

    if (lower.includes("city") || lower.includes("commune")) {
      return this.t("errors.select_city_valid");
    }

    return this.t("errors.network_error");
  }

  translateDOM(root = (typeof document !== 'undefined' ? document : null)) {
    if (!root) return;

    if (typeof document !== 'undefined' && root === document && typeof window !== 'undefined') {
      applyRouteMeta(window.location.pathname, this);
    }

    const checkEl = (el) => {
      const key = el.getAttribute('data-i18n');
      if (key) {
        const translated = this.t(key);
        if (translated && translated !== key) {
          if (translated.includes('<') && translated.includes('>')) {
            el.innerHTML = translated;
          } else {
            el.textContent = translated;
          }
        }
      }

      const phKey = el.getAttribute('data-i18n-placeholder');
      if (phKey) {
        const translated = this.t(phKey);
        if (translated && translated !== phKey) {
          el.setAttribute('placeholder', translated);
        }
      }

      const titleKey = el.getAttribute('data-i18n-title');
      if (titleKey) {
        const translated = this.t(titleKey);
        if (translated && translated !== titleKey) {
          el.title = translated;
        }
      }

      const ariaKey =
        el.getAttribute('data-i18n-aria') ||
        el.getAttribute('data-i18n-aria-label');
      if (ariaKey) {
        const translated = this.t(ariaKey);
        if (translated && translated !== ariaKey) {
          el.setAttribute('aria-label', translated);
        }
      }

      const altKey = el.getAttribute('data-i18n-alt');
      if (altKey) {
        const translated = this.t(altKey);
        if (translated && translated !== altKey) {
          el.setAttribute('alt', translated);
        }
      }
    };

    if (root.getAttribute) checkEl(root);
    if (root.querySelectorAll) {
      root
        .querySelectorAll(
          '[data-i18n], [data-i18n-placeholder], [data-i18n-title], [data-i18n-aria], [data-i18n-aria-label], [data-i18n-alt]',
        )
        .forEach(checkEl);
    }
  }

  onLanguageChange(callback) {
    this.#listeners.push(callback);
  }

  #notifyListeners() {
    this.#listeners.forEach((cb) => cb(this.#currentLang));
  }
}
