(function () {
  const version = new URL(document.currentScript.src).searchParams.get("v");

  const savedTheme = localStorage.getItem("theme");
  if (
    savedTheme === "dark" ||
    (!savedTheme &&
      window.matchMedia("(prefers-color-scheme: dark)").matches)
  ) {
    document.documentElement.setAttribute("data-theme", "dark");
  } else {
    document.documentElement.setAttribute("data-theme", "light");
  }

  const fav = document.getElementById("dynamic-favicon");
  if (fav) {
    fav.href = version ? `/favicon.png?v=${version}` : "/favicon.png";
  }

  let savedLang = null;
  try {
    savedLang = localStorage.getItem("lang");
  } catch (_) {}
  const browserLang = (
    (typeof navigator !== "undefined" && navigator.language) ||
    ""
  )
    .toLowerCase()
    .startsWith("en")
    ? "en"
    : "fr";
  const urlLang = new URLSearchParams(window.location.search).get("lang");
  const isCrawler = /bot|crawl|spider|slurp|facebookexternalhit/i.test(
    navigator.userAgent || "",
  );
  const targetLang =
    (urlLang === "fr" || urlLang === "en" ? urlLang : null) ||
    savedLang ||
    (isCrawler ? "fr" : browserLang);
  document.documentElement.lang = targetLang;
  document.documentElement.classList.add("i18n-loading");

})();

document.addEventListener("DOMContentLoaded", () => {
  (function () {
    if (document.documentElement.lang === "en") {
      const lm = document.getElementById("loading-message");
      if (lm) lm.textContent = "Loading CityMaster...";
      const ls = document.querySelector(".loader-spinner");
      if (ls) ls.setAttribute("aria-label", "Loading in progress");
    }
  })();
});
