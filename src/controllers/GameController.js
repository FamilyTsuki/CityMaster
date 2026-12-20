import { GameSession } from "../models/GameSession.js";
import { loadMapLibs } from "../services/MapLibsService.js";
import { OverpassService } from "../services/OverpassService.js";
import {
  SpatialService,
  mergeCityStreets,
} from "../services/SpatialService.js";
import { ApiService } from "../services/ApiService.js";
import { I18nService } from "../services/I18nService.js";
import { NetworkService } from "../services/NetworkService.js";
import { FlashMessageService } from "../services/FlashMessageService.js";
import { StorageService } from "../services/StorageService.js";
import {
  RouteDifficultyService,
  isMotorway,
} from "../services/RouteDifficultyService.js";
import { HapticService } from "../services/HapticService.js";
import {
  DEFAULT_SERIES_COUNT,
  buildRoundFeedback,
  evaluateRound,
  getRoundTimeLimit,
} from "../services/ScoringService.js";

const OFFLINE_GAME_TOKEN = "offline_token";

const INVALID_SESSION_CODES = [
  "INVALID_GAME_TOKEN",
  "GAME_SESSION_MISMATCH",
  "STALE_GAME_TOKEN",
  "GAME_FINISHED",
];

export class GameController {
  #gameView;
  #mapView;
  #certificateView;
  #spatialService;
  #overpassService;
  #session;
  #router;
  #audioService;

  #hasPlacedMarker;
  #currentStepState;
  #allCityStreets;
  #timerInterval;
  #totalTime;
  #remainingTime;
  #lastGameSettings;
  #lastClickedStreetName;
  #lastFeedback;
  #isOfflineGame;
  #isRevealingPrompt = false;
  #offlineStreets;
  #offlineRoundIndex;
  #offlineScores;
  #offlineStreakCount;
  #offlineRoundOffset;
  #offlineBaseScore;

  constructor(
    gameView,
    mapView,
    certificateView,
    router,
    audioService,
  ) {
    this.#gameView = gameView;
    this.#mapView = mapView;
    this.#certificateView = certificateView;
    this.#router = router;
    this.#audioService = audioService;
    this.#spatialService = new SpatialService();
    this.#overpassService = new OverpassService();
    this.#session = null;
    this.#hasPlacedMarker = false;
    this.#currentStepState = "guessing";
    this.#allCityStreets = [];
    this.#timerInterval = null;
    this.#totalTime = 90;
    this.#remainingTime = 0;
    this.#lastGameSettings = null;
    this.#lastClickedStreetName = null;
    this.#lastFeedback = null;
    this.#isOfflineGame = false;
    this.#offlineStreets = [];
    this.#offlineRoundIndex = 0;
    this.#offlineScores = [];
    this.#offlineStreakCount = 0;
    this.#offlineRoundOffset = 0;
    this.#offlineBaseScore = 0;

    this.#initEvents();
  }

  #initEvents() {
    this.#gameView.onStart((name, city, mode, difficultyOptions) =>
      this.#startGame(name, city, mode, difficultyOptions),
    );
    this.#gameView.onSubmitAnswer((answer) => this.#checkTextAnswer(answer));
    this.#gameView.onValidate(() => this.#validateGuess());
    this.#gameView.onNextStreet(() => this.#nextStreet());
    this.#gameView.onQuit(() => this.#quitGame());
    this.#gameView.onRestart(() => this.#restartGame());
    if (this.#gameView.onHome) {
      this.#gameView.onHome(() => this.#goHome());
    }
    this.#gameView.onMapStyleChange((style) =>
      this.#mapView.setMapStyle(style),
    );
    this.#gameView.onReportRequest(() => this.#handleReportRequest());
    this.#gameView.onReportClose(() => this.#resumeRoundTimer());

    this.#mapView.onClickMap((lat, lng) => this.#handleMapClick(lat, lng));
    NetworkService.getInstance().onStatusChange((online) =>
      this.#mapView.setOfflineMode(!online),
    );
  }

  async #startGame(
    playerName,
    cityData,
    selectedMode = "target",
    difficulty = "hard",
    testNumber = null,
    seriesCount = null,
  ) {
    try {
      await loadMapLibs();
      const mode = selectedMode || "target";
      const diff = difficulty || "hard";
      localStorage.setItem("citymaster_last_difficulty", diff);
      localStorage.setItem("citymaster_last_mode", mode);

      if (!cityData || typeof cityData !== "object") {
        cityData = { key: "paris", name: "Paris" };
      }

      let cityKey = cityData.key || "paris";
      let bbox = cityData.bbox;
      let center = cityData.center;

      if (!bbox || !center || !cityData.osmId) {
        try {
          const res = await ApiService.get(
            `/cities?q=${encodeURIComponent(cityData.name || cityKey)}`,
          );
          if (res.ok && Array.isArray(res.data)) {
            const matched = res.data.find(
              (c) =>
                c.key === cityKey ||
                c.name.toLowerCase() ===
                  (cityData.name || "").toLowerCase().trim(),
            );
            if (matched) {
              cityData = matched;
              cityKey = matched.key;
              bbox = matched.bbox;
              center = matched.center;
            }
          }
        } catch (e) {}
      }

      const i18n = I18nService.getInstance();
      let isOnline = NetworkService.getInstance().isOnline();
      let startData = null;
      let geojson = null;

      if (isOnline) {
        this.#gameView.updateComboBadge(1);
        this.#gameView.showLoading(i18n.t("loading.generating_city"));

        const generation = this.#watchCityGeneration(cityKey);
        let generateResponse;
        try {
          generateResponse = await ApiService.post("/cities/generate", {
            cityKey: cityKey,
            name: cityData.name,
            osmId: cityData.osmId || cityData.osm_id,
            osm_id: cityData.osm_id || cityData.osmId,
            bbox: bbox,
          });
          if (generateResponse.status === 202) {
            generateResponse = await generation.result;
          }
        } finally {
          generation.stop();
        }

        let startResponse = generateResponse;
        if (generateResponse.ok) {
          this.#gameView.showLoading(i18n.t("loading.init_session"));
          startResponse = await ApiService.post("/game/start", {
            cityKey,
            mode,
            difficulty: diff,
            testNumber,
            seriesCount,
          });
        }

        if (startResponse.offline && !this.roomCode) {
          isOnline = false;
        } else if (!startResponse.ok) {
          if (startResponse.status === 401 || startResponse.status === 403) {
            this.#handleAuthError();
            return;
          }
          const retryAfter = startResponse.data?.retryAfter;
          throw new Error(
            retryAfter
              ? i18n.t("errors.overpass_retry", { seconds: retryAfter })
              : i18n.formatError(startResponse.data?.error),
          );
        } else {
          startData = startResponse.data;
        }
      }

      if (!isOnline) {
        const cached = await StorageService.getCityRecord(cityKey);
        if (!cached || !cached.data) {
          throw new Error(
            i18n.t(
              "offline.city_not_cached",
              {},
              "Cette ville n'est pas encore enregistrée pour le mode hors-ligne. Jouez-y d'abord avec une connexion Internet pour la sauvegarder.",
            ),
          );
        }

        this.#isOfflineGame = true;
        geojson = cached.data;
        if (cached.cityData) {
          cityData = { ...cityData, ...cached.cityData };
          bbox = cityData.bbox || bbox;
          center = cityData.center || center;
        }

        this.#gameView.updateComboBadge(1);
        this.#gameView.showLoading(i18n.t("loading.loading_streets"));

        const hideLabels = selectedMode === "target";
        await this.#mapView.initMap(center, 14, bbox, hideLabels);
        this.#mapView.setOfflineMode(true);

        const [customDistricts, customRoutes] = await Promise.all([
          this.#fetchCustomDistricts(cityKey),
          this.#fetchCustomRoutes(cityKey),
        ]);

        this.#allCityStreets = mergeCityStreets(
          geojson.features || [],
          customDistricts,
          customRoutes,
        );

        const eligibleStreets = this.#getEligibleStreets(diff, center, seriesCount);

        const targetCount = Math.min(
          seriesCount || DEFAULT_SERIES_COUNT,
          eligibleStreets.length,
        );
        const shuffled = [...eligibleStreets].sort(() => 0.5 - Math.random());
        this.#offlineStreets = shuffled.slice(0, targetCount);
        this.#offlineRoundIndex = 0;
        this.#offlineScores = [];
        this.#offlineStreakCount = 0;
        this.#offlineRoundOffset = 0;
        this.#offlineBaseScore = 0;

        if (this.#offlineStreets.length === 0) {
          throw new Error(i18n.t("errors.network_error"));
        }

        startData = {
          gameToken: OFFLINE_GAME_TOKEN,
          nextPrompt: this.#buildOfflinePrompt(0, mode, diff),
          isFinished: false,
        };
      } else {
        this.#isOfflineGame = false;
        if (startData && startData.disablePlaces !== undefined) {
          localStorage.setItem(
            "citymaster_disable_places",
            String(startData.disablePlaces),
          );
        }

        this.#gameView.showLoading(i18n.t("loading.loading_streets"));

        const hideLabels = selectedMode === "target";
        const mapReadyPromise = this.#mapView.initMap(
          center,
          14,
          bbox,
          hideLabels,
        );
        const streetsPromise = this.#overpassService.fetchStreets(bbox, cityKey, {
          key: cityKey,
          name: cityData.name || cityKey,
          bbox: bbox || cityData.bbox,
          center: center || cityData.center,
          osmId: cityData.osmId || cityData.osm_id,
        });

        const [, loadedGeojson, customDistricts, customRoutes] =
          await Promise.all([
            mapReadyPromise,
            streetsPromise,
            this.#fetchCustomDistricts(cityKey),
            this.#fetchCustomRoutes(cityKey),
          ]);
        geojson = loadedGeojson;
        this.#mapView.setOfflineMode(false);
        this.#mapView
          .prefetchCityTiles(bbox || cityData.bbox)
          .catch(() => {});

        this.#allCityStreets = mergeCityStreets(
          geojson.features,
          customDistricts,
          customRoutes,
        );

      }

      if (diff === "lotissement" || difficulty === "lotissement") {
        const lotissements = this.#allCityStreets.filter(
          (f) =>
            f.properties &&
            f.properties.isLotissement &&
            (f.geometry.type === "Polygon" ||
              f.geometry.type === "MultiPolygon"),
        );
        this.#mapView.renderLotissements(lotissements);
      } else {
        this.#mapView.renderLotissements([]);
      }

      const streetNames = Array.from(
        new Set(this.#allCityStreets.map((f) => f.properties.name)),
      );
      this.#gameView.setupAutocomplete(streetNames);

      if (this.#allCityStreets.length === 0) {
        throw new Error(i18n.t("errors.network_error"));
      }

      this.#session = new GameSession(
        playerName,
        cityData,
        selectedMode,
        startData.gameToken,
        startData.nextPrompt,
        difficulty,
        testNumber,
      );
      this.#saveState();

      this.#gameView.showScreen("game");
      this.#mapView.invalidateSize();
      await this.#loadNextQuestion();
      if (this.roomCode) {
        this.#router.navigate(`/room/${this.roomCode}/play`);
      } else {
        this.#router.navigate("/play");
      }
    } catch (error) {
      const i18n = I18nService.getInstance();
      this.#gameView.showError(i18n.formatError(error.message));
      this.#clearState();
      if (!this.roomCode) {
        this.#router.navigate("/setup");
      }
      this.roomCode = null;
    }
  }

  #watchCityGeneration(cityKey) {
    const i18n = I18nService.getInstance();
    const startedAt = Date.now();
    let progress = null;
    let pollTimer = null;
    let tickTimer = null;
    let resolveResult;
    const result = new Promise((resolve) => {
      resolveResult = resolve;
    });
    const finishedStatus = { done: 200, empty: 422, failed: 503 };
    let jobSeen = false;

    const render = () => {
      const parts = [];
      if (progress?.status === "running") {
        parts.push(
          i18n.t("loading.overpass_server", {
            server: progress.server,
            count: progress.serverCount,
          }),
        );
      }
      parts.push(`${Math.round((Date.now() - startedAt) / 1000)} s`);
      this.#gameView.showLoadingDetails({
        why: i18n.t("loading.generating_why"),
        status: parts.join(" · "),
      });
    };

    const poll = async () => {
      const res = await ApiService.get(`/cities/${encodeURIComponent(cityKey)}/generation`);
      if (res.ok && res.data) {
        progress = res.data;
        // "idle" après un job vu : le serveur a redémarré pendant la génération.
        const status =
          finishedStatus[progress.status] ?? (jobSeen && progress.status === "idle" ? 503 : null);
        jobSeen ||= progress.status !== "idle";
        if (status) resolveResult({ ok: status === 200, status, data: progress });
      }
      if (tickTimer) pollTimer = setTimeout(poll, 2000);
    };

    const showTimer = setTimeout(() => {
      tickTimer = setInterval(render, 1000);
      render();
      poll();
    }, 1500);

    return {
      result,
      stop: () => {
        clearTimeout(showTimer);
        clearTimeout(pollTimer);
        clearInterval(tickTimer);
        tickTimer = null;
        this.#gameView.showLoadingDetails(null);
      },
    };
  }

  #handleAuthError() {
    this.#clearState();
    localStorage.removeItem("token");
    localStorage.removeItem("username");
    const i18n = I18nService.getInstance();
    this.#gameView.showError(i18n.t("errors.session_expired"));
    this.#router.navigate("/login");
  }

  #runTimerInterval() {
    if (this.#timerInterval) {
      clearInterval(this.#timerInterval);
    }

    this.#timerInterval = setInterval(() => {
      this.#remainingTime -= 0.1;
      if (this.#remainingTime <= 0) {
        this.#remainingTime = 0;
        this.#stopRoundTimer();

        if (this.#session && this.#currentStepState === "guessing") {
          if (this.#session.currentMode === "target") {
            this.#validateGuess(true);
          } else if (this.#session.currentMode === "sprint") {
            this.#submitSprintRound(null, this.#totalTime, false);
          } else {
            this.#checkTextAnswer("", true);
          }
        }
      } else {
        this.#gameView.updateTimer(this.#remainingTime, this.#totalTime);
      }
    }, 100);
  }

  #startRoundTimer() {
    this.#stopRoundTimer();

    const promptLimit = this.#session?.currentPrompt?.timeLimit;
    this.#totalTime =
      typeof promptLimit === "number" && promptLimit > 0
        ? promptLimit
        : getRoundTimeLimit(this.#session?.difficulty);

    this.#remainingTime = this.#totalTime;
    this.#gameView.showTimer();
    this.#gameView.updateTimer(this.#remainingTime, this.#totalTime);

    this.#runTimerInterval();
  }

  #stopRoundTimer() {
    if (this.#timerInterval) {
      clearInterval(this.#timerInterval);
      this.#timerInterval = null;
    }
    this.#gameView.hideTimer();
  }

  #pauseRoundTimer() {
    if (this.#timerInterval) {
      clearInterval(this.#timerInterval);
      this.#timerInterval = null;
    }
  }

  #resumeRoundTimer() {
    if (
      !this.#session ||
      this.#currentStepState !== "guessing" ||
      this.#remainingTime <= 0 ||
      this.#timerInterval
    ) {
      return;
    }

    this.#gameView.showTimer();
    this.#gameView.updateTimer(this.#remainingTime, this.#totalTime);
    this.#runTimerInterval();
  }

  setRouter(router) {
    this.#router = router;
  }

  hasActiveSession() {
    return (
      this.#session !== null &&
      this.#session.playerName === localStorage.getItem("username")
    );
  }

  abandonSession() {
    this.#stopRoundTimer();
    this.roomCode = null;
    this.#clearState();
  }

  resumeGame() {
    const savedState = localStorage.getItem("citymaster_session");
    if (!savedState) return false;

    this.#session = GameSession.deserialize(savedState);
    if (
      !this.#session ||
      this.#session.gameToken === OFFLINE_GAME_TOKEN ||
      this.#session.playerName !== localStorage.getItem("username")
    ) {
      this.#clearState();
      return false;
    }

    const city = this.#session.city;
    const cityKey = city.key;
    const bbox = city.bbox;
    const cityCenter = city.center;

    this.#gameView.showLoading(
      I18nService.getInstance().t(
        "loading.restoring",
        {},
        "Restauration de votre partie...",
      ),
    );

    const hideLabels = this.#session.currentMode === "target";
    const mapReadyPromise = this.#mapView.initMap(
      cityCenter,
      14,
      bbox,
      hideLabels,
    );
    this.#updateHUD();

    const streetsPromise = this.#overpassService.fetchStreets(bbox, cityKey);
    const customDistrictsPromise = this.#fetchCustomDistricts(cityKey);
    const customRoutesPromise = this.#fetchCustomRoutes(cityKey);

    Promise.all([
      mapReadyPromise,
      streetsPromise,
      customDistrictsPromise,
      customRoutesPromise,
    ])
      .then(([, geojson, customDistricts, customRoutes]) => {
        this.#allCityStreets = mergeCityStreets(
          geojson.features,
          customDistricts,
          customRoutes,
        );
        const streetNames = Array.from(
          new Set(this.#allCityStreets.map((f) => f.properties.name)),
        );
        this.#gameView.setupAutocomplete(streetNames);
        this.#gameView.showScreen("game");
        this.#mapView.invalidateSize();
        this.#loadNextQuestion();
        this.#router.navigate("/play");
      })
      .catch((err) => {
        console.error(
          "Failed to load city streets for snapping on resume",
          err,
        );
        this.#clearState();
        this.#router.navigate("/setup");
      });

    return true;
  }

  #saveState() {
    if (this.#session) {
      localStorage.setItem("citymaster_session", this.#session.serialize());
    }
  }

  #clearState() {
    localStorage.removeItem("citymaster_session");
    this.#session = null;
    this.#lastFeedback = null;
    this.#lastClickedStreetName = null;
    this.#isOfflineGame = false;
    this.#offlineStreets = [];
    this.#offlineRoundIndex = 0;
    this.#offlineScores = [];
    this.#offlineStreakCount = 0;
    this.#offlineRoundOffset = 0;
    this.#offlineBaseScore = 0;
  }

  async #fetchCustomDistricts(cityKey) {
    try {
      const res = await ApiService.get(
        `/assets/data/custom_districts.json`,
      );
      if (res.ok && res.data) {
        return res.data[cityKey] || [];
      }
    } catch (err) {
      console.warn("Could not fetch custom districts:", err);
    }
    return [];
  }

  async #fetchCustomRoutes(cityKey) {
    try {
      const res = await ApiService.get(
        `/assets/data/custom_routes.json`,
      );
      if (res.ok && res.data) {
        return res.data[cityKey] || [];
      }
    } catch (err) {
      console.warn("Could not fetch custom routes:", err);
    }
    return [];
  }

  #updateHUD() {
    if (this.#session) {
      this.#gameView.updateHUD(this.#session.currentMode, this.#session.score);
      this.#gameView.updateRoundProgress(
        this.#session.roundIndex || 1,
        this.#session.totalRounds || 5,
        this.#session.roundHistory || [],
      );
    }
  }

  async #loadNextQuestion() {
    if (!this.#session || this.#isRevealingPrompt) return;

    if (this.#session.nextPrompt) {
      this.#session.currentPrompt = this.#session.nextPrompt;
      this.#session.nextPrompt = null;
    }

    if (this.#session.isFinished()) {
      this.#endGame();
      return;
    }

    if (this.#session.currentPrompt?.pending && !this.#isOfflineGame) {
      this.#isRevealingPrompt = true;
      try {
        if (!(await this.#revealPrompt())) return;
      } finally {
        this.#isRevealingPrompt = false;
      }
    }

    const prompt = this.#session.currentPrompt;
    const mode = this.#session.currentMode;

    this.#hasPlacedMarker = false;
    this.#lastClickedStreetName = null;
    this.#lastFeedback = null;
    this.#currentStepState = "guessing";
    this.#gameView.setActionsState("none");
    this.#gameView.setModeLayout(mode);
    this.#updateHUD();
    this.#saveState();

    const cityCenter = this.#session.city.center;

    if (mode === "target" || mode === "sprint") {
      this.#mapView.clearStreets();
      this.#mapView.setView(cityCenter, 14);

      this.#gameView.showBanner(true);
      const safeStreetName =
        prompt && prompt.streetName && typeof prompt.streetName === "string"
          ? prompt.streetName.trim()
          : I18nService.getInstance().t(
              "common.unnamed_street",
              {},
              "Rue sans nom",
            );
      const promptText = I18nService.getInstance().t("feedback.prompt_target", {
        name: safeStreetName,
      });
      this.#gameView.setInstruction(
        promptText,
      );
    } else if (mode === "identify") {
      if (prompt && prompt.geometry) {
        this.#mapView.renderStreet(prompt.geometry, true);
        const bounds = L.geoJSON(prompt.geometry).getBounds();
        if (bounds.isValid()) {
          this.#mapView.setView(bounds.getCenter(), 15);
        }
      }
      this.#gameView.showBanner(true);
      this.#gameView.setInstruction(
        I18nService.getInstance().t("feedback.prompt_identify"),
      );
    }

    this.#startRoundTimer();
  }

  async #revealPrompt() {
    const res = await ApiService.post("/game/prompt", {
      gameToken: this.#session.gameToken,
    });
    if (!this.#session) return false;

    if (res.offline && this.#switchToOfflineGame()) {
      this.#session.gameToken = OFFLINE_GAME_TOKEN;
      this.#session.currentPrompt = this.#buildOfflinePrompt(
        0,
        this.#session.currentMode,
        this.#session.difficulty,
      );
      return true;
    }

    if (!res.ok || !res.data?.prompt) {
      const code = res.data?.code;
      if (!code && (res.status === 401 || res.status === 403)) {
        this.#handleAuthError();
        return false;
      }
      const error = new Error(I18nService.getInstance().formatError(res.data?.error));
      error.code = code;
      if (!this.#recoverFromInvalidSession(error)) {
        this.#gameView.showError(error.message);
      }
      return false;
    }

    this.#session.currentPrompt = res.data.prompt;
    this.#saveState();
    return true;
  }

  #handleMapClick(lat, lng) {
    if (!this.#session) return;
    if (
      this.#gameView.isReportModalOpen &&
      this.#gameView.isReportModalOpen()
    ) {
      return;
    }

    const mode = this.#session.currentMode;
    if (mode === "identify" || this.#currentStepState !== "guessing") return;

    HapticService.tap();

    let targetLat = lat;
    let targetLng = lng;
    let selectedStreet = null;

    this.#mapView.placeTempMarker(targetLat, targetLng);
    this.#mapView.renderSelection(null, false);

    if (this.#allCityStreets && this.#allCityStreets.length > 0) {
      let streetsToSearch = this.#allCityStreets;
      let maxDist = 120;
      if (this.#session.difficulty === "lotissement") {
        streetsToSearch = this.#allCityStreets.filter(
          (f) => f.properties && f.properties.isLotissement,
        );
        maxDist = 0;
      }
      const closest = this.#spatialService.findClosestStreet(
        lat,
        lng,
        streetsToSearch,
      );
      if (closest && closest.point && closest.distance <= maxDist) {
        targetLat = closest.point[0];
        targetLng = closest.point[1];
        selectedStreet = closest.street;
      }
    }

    this.#lastClickedStreetName =
      selectedStreet && selectedStreet.properties
        ? selectedStreet.properties.name
        : null;

    if (mode === "sprint") {
      this.#stopRoundTimer();
      const elapsedSeconds = this.#totalTime - this.#remainingTime;
      const guess = selectedStreet ? { lat: targetLat, lng: targetLng } : null;
      this.#submitSprintRound(guess, elapsedSeconds, true);
      return;
    }

    this.#mapView.placeTempMarker(targetLat, targetLng);
    if (selectedStreet) {
      this.#mapView.renderSelection(selectedStreet, true);
    } else {
      this.#mapView.renderSelection(null, false);
    }

    this.#hasPlacedMarker = true;
    this.#gameView.setActionsState("validate");
  }

  async #submitSprintRound(guess, elapsedSeconds, playFeedback) {
    if (!this.#session || this.#currentStepState !== "guessing") return;
    this.#currentStepState = "submitting";

    try {
      const result = await this.#submitRoundToBackend(guess, elapsedSeconds);
      this.#session.gameToken = result.gameToken;
      this.#session.score = result.totalScore;
      this.#session.sprintHistory = result.sprintHistory;
      this.#session.setFinished(result.isFinished);
      this.#session.nextPrompt = result.nextPrompt;
      this.#lastFeedback = result.feedback;

      if (playFeedback && result.feedback) {
        this.#playRoundFeedback(result.feedback);
      }

      this.#saveState();

      if (result.isFinished) {
        this.#endGame();
      } else {
        await this.#loadNextQuestion();
      }
    } catch (err) {
      this.#currentStepState = "guessing";
      if (!this.#recoverFromInvalidSession(err)) {
        this.#gameView.showError(err.message);
      }
    }
  }

  #playRoundFeedback(feedback) {
    if (feedback.multiplier > 1) {
      this.#audioService.playCombo(feedback.multiplier);
      HapticService.combo(feedback.multiplier);
    } else if (feedback.isCorrect) {
      this.#audioService.playSuccess();
      HapticService.success();
    } else {
      this.#audioService.playError();
      HapticService.error();
    }
  }

  #recoverFromInvalidSession(err) {
    if (!INVALID_SESSION_CODES.includes(err?.code)) return false;
    const roomCode = this.roomCode;
    this.abandonSession();
    this.#gameView.showError(
      I18nService.getInstance().t(
        "errors.game_session_invalid",
        {},
        "Cette partie n'est plus valide. Veuillez en lancer une nouvelle.",
      ),
    );
    this.#router.navigate(roomCode ? `/room/${roomCode}` : "/setup");
    return true;
  }

  async #submitRoundToBackend(guess, elapsedSeconds) {
    if (this.#isOfflineGame) {
      return this.#evaluateOfflineRound(guess, elapsedSeconds);
    }

    const res = await ApiService.post("/game/submit-round", {
      gameToken: this.#session.gameToken,
      guess,
      elapsedSeconds,
    });

    if (res.offline && this.#switchToOfflineGame()) {
      return this.#evaluateOfflineRound(guess, elapsedSeconds);
    }

    if (!res.ok) {
      const code = res.data?.code;
      if (!code && (res.status === 401 || res.status === 403)) {
        this.#handleAuthError();
        throw new Error(I18nService.getInstance().t("errors.session_expired"));
      }
      const error = new Error(
        I18nService.getInstance().formatError(res.data?.error),
      );
      error.code = code;
      throw error;
    }

    return res.data;
  }

  #getEligibleStreets(diff, center, seriesCount) {
    let eligibleStreets = this.#allCityStreets.filter((f) => {
      if (
        !f ||
        !f.properties ||
        !f.properties.name ||
        f.properties.name.trim().length === 0 ||
        !f.geometry
      ) {
        return false;
      }
      if (isMotorway(f)) return false;
      if (f.geometry.type !== "Point") {
        const len = RouteDifficultyService.getFeatureLengthMeters(f);
        if (len > 0 && len < 15) return false;
      }
      return true;
    });

    const disablePlaces =
      localStorage.getItem("citymaster_disable_places") === "true";
    if (disablePlaces) {
      const nonPlaces = eligibleStreets.filter(
        (s) => !RouteDifficultyService.isPlaceStreet(s),
      );
      if (nonPlaces.length >= 5) {
        eligibleStreets = nonPlaces;
      }
    }

    if (diff === "lotissement") {
      eligibleStreets = this.#allCityStreets.filter(
        (f) =>
          f &&
          f.properties &&
          f.properties.isLotissement &&
          (f.geometry.type === "Polygon" ||
            f.geometry.type === "MultiPolygon"),
      );
    } else if (diff === "easy" || diff === "medium" || diff === "hard") {
      const matching = eligibleStreets.filter((f) => {
        const d = RouteDifficultyService.getRouteDifficulty(
          f,
          center ? center[0] : 0,
          center ? center[1] : 0,
        );
        return diff === "hard" || d === diff;
      });
      const targetNeeded = Math.min(
        seriesCount || DEFAULT_SERIES_COUNT,
        eligibleStreets.length,
      );
      if (matching.length >= targetNeeded) {
        eligibleStreets = matching;
      } else {
        const fallbackDiff = diff === "easy" ? "medium" : "easy";
        const fallbackMatching = eligibleStreets.filter((f) => {
          const d = RouteDifficultyService.getRouteDifficulty(
            f,
            center ? center[0] : 0,
            center ? center[1] : 0,
          );
          return d === fallbackDiff;
        });
        const combined = [...matching, ...fallbackMatching];
        if (combined.length >= targetNeeded) {
          eligibleStreets = combined;
        } else if (matching.length > 0) {
          eligibleStreets = matching;
        }
      }
    }

    return eligibleStreets;
  }

  #switchToOfflineGame() {
    const prompt = this.#session?.currentPrompt;
    if (this.roomCode || !prompt) return false;

    const currentStreet = prompt.pending ? null : this.#findPromptStreet(prompt);
    if (!prompt.pending && !currentStreet) return false;

    const roundIndex = typeof prompt.roundIndex === "number" ? prompt.roundIndex : 0;
    const totalRounds =
      typeof prompt.totalRounds === "number" ? prompt.totalRounds : roundIndex + 1;
    const remaining = Math.max(1, totalRounds - roundIndex);
    const center = this.#session.city?.center;
    const others = this.#getEligibleStreets(this.#session.difficulty, center, remaining)
      .filter((f) => !currentStreet || f.properties.name !== currentStreet.properties.name)
      .sort(() => 0.5 - Math.random())
      .slice(0, currentStreet ? remaining - 1 : remaining);
    if (!currentStreet && others.length === 0) return false;

    this.#isOfflineGame = true;
    this.#offlineStreets = currentStreet ? [currentStreet, ...others] : others;
    this.#offlineRoundIndex = 0;
    this.#offlineScores = [];
    this.#offlineStreakCount = 0;
    this.#offlineRoundOffset = roundIndex;
    this.#offlineBaseScore = this.#session.score || 0;
    this.#mapView.setOfflineMode(true);

    FlashMessageService.info(
      I18nService.getInstance().t(
        "offline.game_continues_offline",
        {},
        "Connexion perdue : la partie continue hors-ligne. Le score ne sera pas enregistré au classement.",
      ),
      6000,
    );
    return true;
  }

  #findPromptStreet(prompt) {
    if (prompt.streetName) {
      return (
        this.#allCityStreets.find(
          (f) => f?.properties?.name === prompt.streetName && f.geometry,
        ) || null
      );
    }
    if (prompt.geometry) {
      const target = JSON.stringify(prompt.geometry.coordinates);
      return (
        this.#allCityStreets.find(
          (f) =>
            f?.properties?.name &&
            f.geometry?.type === prompt.geometry.type &&
            JSON.stringify(f.geometry.coordinates) === target,
        ) || null
      );
    }
    return null;
  }

  #buildOfflinePrompt(roundIndex, mode, difficulty) {
    const street = this.#offlineStreets[roundIndex];
    const prompt = {
      roundIndex: this.#offlineRoundOffset + roundIndex,
      totalRounds: this.#offlineRoundOffset + this.#offlineStreets.length,
      mode,
      timeLimit: getRoundTimeLimit(difficulty),
    };
    if (mode === "identify") {
      prompt.geometry = street.geometry;
    } else {
      prompt.streetName = street.properties.name;
    }
    return prompt;
  }

  #evaluateOfflineRound(guess, elapsedSeconds) {
    const currentStreet = this.#offlineStreets[this.#offlineRoundIndex];
    const mode = this.#session.currentMode;
    const street = {
      name: currentStreet.properties?.name || "Rue",
      geometry: currentStreet.geometry,
    };
    const hasGuess =
      guess && typeof guess.lat === "number" && typeof guess.lng === "number";

    const result = evaluateRound({
      mode,
      streetName: street.name,
      distanceMeters:
        mode !== "identify" && hasGuess
          ? this.#spatialService.getDistanceToStreet(
              guess.lat,
              guess.lng,
              currentStreet,
            )
          : null,
      answer: guess,
      elapsedSeconds,
      timeLimit: this.#totalTime,
      streakCount: this.#offlineStreakCount,
    });

    if (mode === "sprint") {
      this.#session.sprintHistory.push({
        name: street.name,
        distance: result.distance,
        points: result.pointsEarned,
        timeBonus: result.timeBonus,
      });
    }

    this.#offlineStreakCount = result.streakCount;
    this.#offlineScores.push(result.pointsEarned);
    this.#offlineRoundIndex++;

    const isFinished = this.#offlineRoundIndex >= this.#offlineStreets.length;
    return {
      gameToken: OFFLINE_GAME_TOKEN,
      nextPrompt: isFinished
        ? null
        : this.#buildOfflinePrompt(
            this.#offlineRoundIndex,
            mode,
            this.#session.difficulty,
          ),
      isFinished,
      totalScore:
        this.#offlineBaseScore + this.#offlineScores.reduce((a, b) => a + b, 0),
      feedback: buildRoundFeedback(result, street),
      sprintHistory: this.#session.sprintHistory,
    };
  }

  async #validateGuess(forced = false) {
    if (!this.#session || this.#currentStepState !== "guessing") return;
    if (!forced && !this.#hasPlacedMarker) return;

    this.#stopRoundTimer();
    this.#currentStepState = "validated";

    let latlng = this.#mapView.getTempMarkerLatLng();
    const elapsedSeconds = this.#totalTime - this.#remainingTime;

    const guess = latlng ? { lat: latlng.lat, lng: latlng.lng } : null;

    try {
      const result = await this.#submitRoundToBackend(guess, elapsedSeconds);

      this.#session.gameToken = result.gameToken;
      this.#session.score = result.totalScore;
      this.#session.setFinished(result.isFinished);
      if (result.feedback) {
        this.#session.addRoundResult({
          score: result.feedback.pointsEarned || 0,
          isCorrect: result.feedback.isCorrect || false,
        });
      }
      this.#session.nextPrompt = result.nextPrompt;
      this.#lastFeedback = result.feedback;
      this.#saveState();

      const feedback = result.feedback;
      const i18n = I18nService.getInstance();
      let displayMsg = feedback.message;
      if (feedback.code) {
        displayMsg = i18n.t(`feedback.${feedback.code}`, {
          distance: feedback.distance,
          name: feedback.correctName,
        });
        if (feedback.timeBonus) {
          displayMsg += i18n.t("feedback.time_bonus", {
            bonus: feedback.timeBonus,
          });
        }
      }
      this.#gameView.setInstruction(displayMsg);
      this.#gameView.updateComboBadge(feedback.multiplier);

      this.#playRoundFeedback(feedback);

      this.#updateHUD();

      const targetLatLng = this.#spatialService.getNearestPoint(
        latlng ? latlng.lat : this.#session.city.center[0],
        latlng ? latlng.lng : this.#session.city.center[1],
        feedback.geometry,
      );

      this.#mapView.renderSelection(feedback.geometry, true);
      this.#mapView.showFeedbackLine(
        latlng ? latlng.lat : targetLatLng[0],
        latlng ? latlng.lng : targetLatLng[1],
        targetLatLng[0],
        targetLatLng[1],
        feedback.isCorrect,
      );

      this.#mapView.fitToGuessAndStreet(
        latlng ? latlng.lat : targetLatLng[0],
        latlng ? latlng.lng : targetLatLng[1],
        targetLatLng[0],
        targetLatLng[1],
      );

      this.#gameView.setActionsState("next");
    } catch (err) {
      this.#currentStepState = "guessing";
      if (this.#recoverFromInvalidSession(err)) return;
      this.#gameView.setActionsState("validate");
      this.#gameView.showError(err.message);
    }
  }

  #nextStreet() {
    if (!this.#session) return;
    return this.#loadNextQuestion();
  }

  async #checkTextAnswer(answer, forced = false) {
    if (!this.#session || this.#currentStepState !== "guessing") return;

    this.#stopRoundTimer();
    this.#currentStepState = "validated";
    const elapsedSeconds = this.#totalTime - this.#remainingTime;

    try {
      const result = await this.#submitRoundToBackend(answer, elapsedSeconds);

      this.#session.gameToken = result.gameToken;
      this.#session.score = result.totalScore;
      this.#session.setFinished(result.isFinished);
      if (result.feedback) {
        this.#session.addRoundResult({
          score: result.feedback.pointsEarned || 0,
          isCorrect: result.feedback.isCorrect || false,
        });
      }
      this.#session.nextPrompt = result.nextPrompt;
      this.#lastFeedback = result.feedback;
      this.#saveState();

      const feedback = result.feedback;
      this.#gameView.setInstruction(feedback.message);
      this.#gameView.updateComboBadge(feedback.multiplier);

      this.#playRoundFeedback(feedback);

      this.#updateHUD();

      this.#mapView.renderStreet(feedback.geometry, true);
      this.#gameView.setActionsState("next");
    } catch (err) {
      this.#currentStepState = "guessing";
      if (this.#recoverFromInvalidSession(err)) return;
      this.#gameView.setActionsState("validate");
      this.#gameView.showError(err.message);
    }
  }

  async #endGame() {
    if (!this.#session) return;

    const score = this.#session.score;
    const name = this.#session.playerName;
    const mode = this.#session.currentMode;
    const sprintHistory = this.#session.sprintHistory;

    this.#lastGameSettings = {
      playerName: name,
      cityData: this.#session.city,
      selectedMode: mode,
      difficulty: this.#session.difficulty,
      testNumber: this.#session.testNumber,
    };

    if (this.roomCode) {
      const roomCode = this.roomCode;
      this.roomCode = null;
      this.#gameView.showLoading(
        I18nService.getInstance().t(
          "loading.calculating_room_results",
          {},
          "Calcul du classement du salon...",
        ),
      );
      await this.#submitRoomScore(roomCode, score);
      this.#clearState();
      this.#router.navigate(`/room/${roomCode}`);
      return;
    }

    const isOffline = Boolean(this.#isOfflineGame);

    this.#certificateView.render(
      name,
      score,
      mode,
      sprintHistory,
      this.#session.testNumber,
      isOffline,
    );
    this.#gameView.showScreen("certificate");
    this.#router.navigate("/certificate");
    this.#clearState();
  }

  async #submitRoomScore(roomCode, score, maxRetries = 3) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const res = await ApiService.post(`/rooms/${roomCode}/submit-score`, {
          score,
        });
        if (res && res.ok) return true;
      } catch (err) {
        console.warn(`Attempt ${attempt} to submit room score failed:`, err);
      }
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      }
    }
    return false;
  }

  async #quitGame() {
    this.#stopRoundTimer();
    if (this.roomCode) {
      const code = this.roomCode;
      const score =
        this.#session && typeof this.#session.score === "number"
          ? this.#session.score
          : 0;
      this.roomCode = null;
      await this.#submitRoomScore(code, score);
      this.#clearState();
      this.#router.navigate(`/room/${code}`);
    } else {
      this.#clearState();
      this.#router.navigate("/");
    }
  }

  async #goHome() {
    this.#stopRoundTimer();
    if (this.roomCode) {
      const code = this.roomCode;
      const score =
        this.#session && typeof this.#session.score === "number"
          ? this.#session.score
          : 0;
      this.roomCode = null;
      await this.#submitRoomScore(code, score);
      this.#clearState();
      this.#router.navigate(`/room/${code}`);
    } else {
      this.#clearState();
      this.#router.navigate("/");
    }
  }

  #restartGame() {
    this.#stopRoundTimer();
    this.#clearState();
    if (this.#lastGameSettings) {
      this.#startGame(
        this.#lastGameSettings.playerName,
        this.#lastGameSettings.cityData,
        this.#lastGameSettings.selectedMode,
        this.#lastGameSettings.difficulty,
        this.#lastGameSettings.testNumber,
      );
    } else {
      this.#router.navigate("/");
    }
  }

  startRoomGame(
    playerName,
    cityData,
    selectedMode,
    difficulty,
    testNumber,
    roomCode,
    seriesCount = 10,
  ) {
    this.#clearState();
    this.roomCode = roomCode;
    this.#startGame(
      playerName,
      cityData,
      selectedMode,
      difficulty,
      testNumber,
      seriesCount,
    );
  }

  #handleReportRequest() {
    this.#pauseRoundTimer();

    let targetStreet = I18nService.getInstance().t(
      "common.unknown",
      {},
      "Inconnue",
    );

    if (this.#lastFeedback && this.#lastFeedback.correctName) {
      targetStreet = this.#lastFeedback.correctName;
    } else {
      const prompt = this.#session?.currentPrompt;
      if (prompt) {
        if (prompt.streetName) {
          targetStreet = prompt.streetName;
        } else if (prompt.name) {
          targetStreet = prompt.name;
        } else if (typeof prompt === "string") {
          targetStreet = prompt;
        } else if (this.#session?.currentMode === "identify") {
          targetStreet = I18nService.getInstance().t(
            "game.street_to_identify",
            {},
            "Rue à identifier",
          );
        }
      }
    }

    const context = {
      username:
        localStorage.getItem("username") ||
        this.#session?.playerName ||
        I18nService.getInstance().t("common.anonymous", {}, "Anonyme"),
      cityKey:
        this.#session?.city?.key ||
        this.#session?.cityKey ||
        I18nService.getInstance().t("common.unknown", {}, "Inconnu"),
      targetStreet,
      clickedStreet: this.#lastClickedStreetName || null,
      gameMode: this.#session?.currentMode || "target",
      difficulty:
        localStorage.getItem("citymaster_last_difficulty") ||
        this.#session?.difficulty ||
        "hard",
    };

    this.#gameView.openReportModal(context);
  }
}
