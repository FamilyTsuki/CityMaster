import { NetworkService } from "./NetworkService.js";

export class ApiService {
  static #tokenKey = "token";

  static getToken() {
    if (typeof localStorage === "undefined") return null;
    return localStorage.getItem(this.#tokenKey);
  }

  static setToken(token) {
    if (typeof localStorage === "undefined") return;
    if (token) {
      localStorage.setItem(this.#tokenKey, token);
    } else {
      localStorage.removeItem(this.#tokenKey);
    }
  }

  static clearToken() {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(this.#tokenKey);
  }

  static getHeaders(customHeaders = {}, includeAuth = true) {
    const headers = { ...customHeaders };
    if (includeAuth) {
      const token = this.getToken();
      if (token && !headers["Authorization"]) {
        headers["Authorization"] = `Bearer ${token}`;
      }
    }
    return headers;
  }

  static formatEndpoint(endpoint) {
    if (endpoint.startsWith("http://") || endpoint.startsWith("https://")) {
      return endpoint;
    }
    if (endpoint.startsWith("/assets/")) {
      return endpoint;
    }
    if (!endpoint.startsWith("/")) {
      return `/api/${endpoint}`;
    }
    if (
      !endpoint.startsWith("/api/") &&
      !endpoint.startsWith("/api?") &&
      endpoint !== "/api"
    ) {
      return `/api${endpoint}`;
    }
    return endpoint;
  }

  static async request(endpoint, options = {}) {
    const url = this.formatEndpoint(endpoint);
    const method = (options.method || "GET").toUpperCase();
    const headers = this.getHeaders(
      options.headers || {},
      options.includeAuth !== false,
    );

    const config = {
      ...options,
      method,
      headers,
    };

    if (options.body !== undefined && options.body !== null) {
      if (
        typeof options.body === "object" &&
        !(options.body instanceof FormData)
      ) {
        if (!headers["Content-Type"]) {
          headers["Content-Type"] = "application/json";
        }
        config.body = JSON.stringify(options.body);
      } else {
        config.body = options.body;
      }
    }

    const isOwnServer = !/^https?:\/\//.test(url);
    const provesReachable = url.startsWith("/api/");

    try {
      const res = await fetch(url, config);
      const offline = Boolean(res.headers.get("X-CityMaster-Offline"));
      if (isOwnServer) {
        if (offline) {
          NetworkService.getInstance().reportUnreachable();
        } else if (provesReachable) {
          NetworkService.getInstance().reportReachable();
        }
      }

      let data = null;
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        try {
          data = await res.json();
        } catch {
          data = null;
        }
      } else {
        try {
          data = await res.text();
        } catch {
          data = null;
        }
      }

      return {
        ok: res.ok,
        status: res.status,
        data,
        response: res,
        offline,
      };
    } catch (err) {
      if (isOwnServer) NetworkService.getInstance().reportUnreachable();
      return {
        ok: false,
        status: 0,
        data: null,
        error: err.message,
        response: null,
        offline: isOwnServer,
      };
    }
  }

  static async get(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: "GET" });
  }

  static async post(endpoint, body = null, options = {}) {
    return this.request(endpoint, { ...options, method: "POST", body });
  }

  static async put(endpoint, body = null, options = {}) {
    return this.request(endpoint, { ...options, method: "PUT", body });
  }

  static async patch(endpoint, body = null, options = {}) {
    return this.request(endpoint, { ...options, method: "PATCH", body });
  }

  static async delete(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: "DELETE" });
  }
}
