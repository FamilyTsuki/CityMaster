import { ApiService } from "../services/ApiService.js";
import { I18nService } from "../services/I18nService.js";
import { canOpenEditor, setModeratorCities, setSessionRole } from "../utils/roles.js";

export class AuthController {
  #router;
  #authView;
  #navbarView;
  #isLoginMode = true;
  #logoutListeners = [];

  constructor(router, authView, navbarView) {
    this.#router = router;
    this.#authView = authView;
    this.#navbarView = navbarView;

    this.#initEvents();
    this.#initTheme();
  }

  setRouter(router) {
    this.#router = router;
  }

  #initEvents() {
    this.#authView.onSubmit((username, password) =>
      this.#handleAuthSubmit(username, password),
    );
    this.#authView.onSwitchMode(() => this.#toggleMode());
    this.#authView.initGoogleSignIn((credential) =>
      this.#handleGoogleLogin(credential),
    );

    this.#navbarView.onThemeToggle(() => this.#toggleTheme());
    this.#navbarView.onLoginClick(() => this.#router.navigate("/login"));
    this.#navbarView.onLogoutClick(() => this.logout());
  }

  #initTheme() {
    const savedTheme = localStorage.getItem("theme") || localStorage.getItem("citymaster_theme");
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)")
      .matches
      ? "dark"
      : "light";
    const activeTheme = savedTheme || systemTheme;
    document.documentElement.setAttribute("data-theme", activeTheme);
    this.#navbarView.setTheme(activeTheme);
  }

  #toggleTheme() {
    const currentTheme = document.documentElement.getAttribute("data-theme");
    const newTheme = currentTheme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", newTheme);
    localStorage.setItem("theme", newTheme);
    localStorage.setItem("citymaster_theme", newTheme);
    this.#navbarView.setTheme(newTheme);
  }

  #toggleMode() {
    this.#isLoginMode = !this.#isLoginMode;
    if (this.#isLoginMode) {
      this.#router.navigate("/login");
    } else {
      this.#router.navigate("/register");
    }
  }

  setMode(isLogin) {
    this.#isLoginMode = isLogin;
    this.#authView.setMode(isLogin);
  }

  /**
   * Recharge les communes confiées au joueur, pour afficher l'accès à
   * l'éditeur dès la connexion.
   */
  async #refreshEditorAccess() {
    const res = await ApiService.get("/profile");
    if (!res.ok || !res.data) return;
    setModeratorCities(res.data.moderatorCities);
    setSessionRole(res.data.role);
    this.isAuthenticated();
  }

  /**
   * La redirection qui suit recharge la page : la requête /profile doit être
   * terminée avant, sinon elle est interrompue et signalée comme hors-ligne.
   */
  async #persistAuthSession(data) {
    localStorage.removeItem("is_guest");
    ApiService.setToken(data.token);
    localStorage.setItem("username", data.username);
    if (data.isAdmin || data.is_admin) {
      localStorage.setItem("is_admin", "true");
    } else {
      localStorage.removeItem("is_admin");
    }
    setModeratorCities([]);
    setSessionRole(data.role);
    await this.#refreshEditorAccess();
    const avatar = data.profileImageUrl || data.profile_image_url;
    if (avatar) {
      localStorage.setItem("citymaster_profile_image", avatar);
    } else {
      localStorage.removeItem("citymaster_profile_image");
    }
  }

  async #handleAuthSubmit(username, password) {
    if (!username || !password) {
      this.#authView.showError("Veuillez remplir tous les champs.");
      return;
    }

    const endpoint = this.#isLoginMode ? "/login" : "/register";

    try {
      const res = await ApiService.post(
        endpoint,
        { username, password },
        { includeAuth: false },
      );

      if (!res.ok) {
        throw new Error(res.data?.error || "Erreur de connexion");
      }

      const data = res.data;

      if (this.#isLoginMode) {
        await this.#persistAuthSession(data);
        this.#authView.clearInputs();
        window.location.href = "/";
      } else {
        this.#authView.showError("Compte créé ! Connexion...", true);
        this.#isLoginMode = true;
        await this.#handleAuthSubmit(username, password);
      }
    } catch (err) {
      const i18n = I18nService.getInstance();
      let friendlyMessage = err.message;
      if (
        err.name === "TypeError" ||
        err.message?.includes("Failed to fetch") ||
        err.message?.includes("NetworkError") ||
        err.message?.includes("connection")
      ) {
        friendlyMessage = i18n.t("errors.network_error");
      }
      this.#authView.showError(friendlyMessage);
    }
  }

  async #handleGoogleLogin(credential) {
    try {
      const res = await ApiService.post(
        "/google",
        { credential },
        { includeAuth: false },
      );

      if (!res.ok) {
        throw new Error(res.data?.error || "Erreur Google Auth");
      }

      await this.#persistAuthSession(res.data);
      this.#authView.clearInputs();
      window.location.href = "/";
    } catch (err) {
      this.#authView.showError(
        "Erreur de connexion via Google: " + err.message,
      );
    }
  }

  isAuthenticated() {
    const token = ApiService.getToken();
    const username = localStorage.getItem("username");
    const isGuest = localStorage.getItem("is_guest") === "true";
    const profileImageUrl = localStorage.getItem("citymaster_profile_image");
    if (token && username && !isGuest) {
      this.#navbarView.setLoggedIn(username, profileImageUrl, canOpenEditor());
      return true;
    }

    this.#navbarView.setLoggedOut();
    return false;
  }

  /**
   * Abonne une fonction à la déconnexion (par exemple pour abandonner la partie en cours).
   * @param {() => void} callback
   */
  onLogout(callback) {
    if (typeof callback === "function") {
      this.#logoutListeners.push(callback);
    }
  }

  logout() {
    ApiService.clearToken();
    localStorage.removeItem("username");
    localStorage.removeItem("is_admin");
    setModeratorCities([]);
    setSessionRole(null);
    localStorage.removeItem("is_guest");
    localStorage.removeItem("citymaster_profile_image");
    // La partie sauvegardée appartient au compte qui se déconnecte.
    localStorage.removeItem("citymaster_session");
    this.#logoutListeners.forEach((listener) => listener());
    this.isAuthenticated();
    this.#router.navigate("/");
  }
}
