/* Runs before the page is drawn, so dark mode never flashes white first. */
(function () {
  var root = document.documentElement;
  root.classList.remove("no-js");
  var saved = null;
  try {
    saved = localStorage.getItem("waqt:theme");
  } catch (error) {
    /* storage can be blocked; follow the system setting */
  }
  var systemDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  if (saved ? saved === "dark" : systemDark) root.classList.add("dark");
})();
