const appVersion = new URL(document.currentScript.src).searchParams.get("v");
if ("serviceWorker" in navigator) {
  let refreshing = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  const bootTime = Date.now();

  const reload = () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  };

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return;
    if (Date.now() - bootTime < 3000 || document.visibilityState === "hidden") {
      reload();
      return;
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") reload();
    });
  });

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(appVersion ? `/sw.js?v=${appVersion}` : "/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        if (reg.waiting) {
          reg.waiting.postMessage({ type: "SKIP_WAITING" });
        }

        reg.addEventListener("updatefound", () => {
          const newWorker = reg.installing;
          if (newWorker) {
            newWorker.addEventListener("statechange", () => {
              if (
                newWorker.state === "installed" &&
                navigator.serviceWorker.controller
              ) {
                newWorker.postMessage({ type: "SKIP_WAITING" });
              }
            });
          }
        });

        reg.update().catch(() => {});

        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") {
            reg.update().catch(() => {});
          }
        });

        window.addEventListener("online", () => {
          reg.update().catch(() => {});
        });

        setInterval(() => {
          reg.update().catch(() => {});
        }, 30 * 60 * 1000);
      })
      .catch((err) => {
        console.error("ServiceWorker registration failed:", err);
      });
  });
}

let deferredPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
});

const installBtn = document.getElementById("pwa-install-btn");
const installModal = document.getElementById("install-modal");
const installCloseBtn = document.getElementById(
  "install-modal-close-btn",
);
const installShowAllBtn = document.getElementById("install-show-all-btn");

const isStandalone =
  window.matchMedia("(display-mode: standalone)").matches ||
  window.navigator.standalone === true;
if (isStandalone) {
  document.documentElement.classList.add("is-standalone");
}

const detectInstallPlatform = () => {
  const ua = navigator.userAgent;
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (isIOS) return "ios";
  if (/Android/.test(ua)) return "android";
  if (/Firefox\//.test(ua)) return "unsupported";
  if (/Chrome\/|Chromium\/|Edg\//.test(ua)) return "desktop";
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return "mac";
  return "unsupported";
};

const showInstallPlatforms = (platform) => {
  if (!installModal) return;
  installModal
    .querySelectorAll("[data-install-platform]")
    .forEach((el) => {
      const p = el.getAttribute("data-install-platform");
      el.hidden = platform
        ? p !== platform
        : p === "unsupported";
    });
  if (installShowAllBtn) installShowAllBtn.hidden = !platform;
};

const openInstallModal = () => {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(() => {
      deferredPrompt = null;
    });
  } else if (installModal) {
    showInstallPlatforms(detectInstallPlatform());
    installModal.classList.remove("hidden");
  }
};

if (installShowAllBtn) {
  installShowAllBtn.onclick = () => showInstallPlatforms(null);
}

if (installBtn) {
  installBtn.onclick = (e) => {
    e.preventDefault();
    openInstallModal();
  };
}

if (installCloseBtn && installModal) {
  installCloseBtn.onclick = () => installModal.classList.add("hidden");
  installModal.onclick = (e) => {
    if (e.target === installModal) installModal.classList.add("hidden");
  };
}

document.addEventListener("click", (e) => {
  if (e.target.closest(".open-install-modal")) {
    e.preventDefault();
    openInstallModal();
  }
});

window.addEventListener("appinstalled", () => {
  document.documentElement.classList.add("is-standalone");
  if (installModal) installModal.classList.add("hidden");
});
