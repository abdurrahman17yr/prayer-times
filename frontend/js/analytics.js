/* Anonymous visit counting. The only identifier is a random number made in this browser.
   Nothing is sent if the visitor asked not to be tracked. */
const STORAGE_KEY = "waqt:visitor";
const HEARTBEAT_MS = 60_000;

function randomId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function visitorId() {
  try {
    let id = localStorage.getItem(STORAGE_KEY);
    if (!id) {
      id = randomId();
      localStorage.setItem(STORAGE_KEY, id);
    }
    return id;
  } catch {
    return null; // without storage every reload would look like a new person, so do not count
  }
}

export function initAnalytics() {
  if (navigator.webdriver || navigator.doNotTrack === "1" || navigator.globalPrivacyControl) return;
  const id = visitorId();
  if (!id) return;

  const send = (kind) =>
    fetch("api/analytics/collect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitor_id: id, kind }),
      keepalive: true,
    }).catch(() => {}); // statistics must never disturb the page

  let counted = false;
  let timer = null;

  // A page view counts once the page has really been on screen for a moment.
  function schedule() {
    clearTimeout(timer);
    if (counted || document.visibilityState !== "visible") return;
    timer = setTimeout(() => {
      counted = true;
      send("pageview");
    }, 1500);
  }

  schedule();
  document.addEventListener("visibilitychange", schedule);
  setInterval(() => {
    if (counted && document.visibilityState === "visible") send("heartbeat");
  }, HEARTBEAT_MS);
}
