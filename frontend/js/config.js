/* Front-end settings. No secrets belong here: this file is public. */
export const CONFIG = {
  aladhanBase: "https://api.aladhan.com/v1", // used only if our own server cannot be reached
  defaultDistrict: "dhaka",
  refreshAfterMs: 60 * 60 * 1000, // how long a saved timetable is trusted before asking again
  timeoutMs: 9000,
  analytics: true,
};

/* Mirrors DEFAULT_SETTINGS in backend/prayer.py. The server normally sends the live values
   (which the admin can change); these are only the starting point when it is unreachable. */
export const DEFAULT_SETTINGS = {
  offsets: { sehri: -2, fajr: 2, sunrise: 0, dhuhr: 1, asr: 0, maghrib: 2, isha: 2 },
  hijri_offset: -1,
  hijri_anchors: [{ date: "2026-12-11", month: 7, year: 1448 }],
  ramadan: { start: "2027-02-09", end: "2027-03-10", verified: false },
};
