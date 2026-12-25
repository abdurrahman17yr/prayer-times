/* All visible wording in Bangla and English, plus number / time / date formatting. */
const STRINGS = {
  bn: {
    docTitle: "ওয়াক্ত | বাংলাদেশের ৬৪ জেলার নামাজের সময়সূচি",
    skip: "মূল অংশে যান",
    brand: "ওয়াক্ত",
    tagline: "নামাজের সময়, বাংলাদেশ",
    locationPrompt: "আপনার জেলা স্বয়ংক্রিয়ভাবে বেছে নিতে লোকেশন ব্যবহার করবেন?",
    allow: "লোকেশন ব্যবহার করুন",
    later: "পরে",
    retry: "আবার চেষ্টা করুন",
    nowTime: "এখন সময়",
    nextPrayer: "পরবর্তী নামাজ",
    timeLeft: "সময় বাকি",
    hours: "ঘণ্টা",
    minutes: "মিনিট",
    seconds: "সেকেন্ড",
    progressLabel: "পরবর্তী নামাজ পর্যন্ত অগ্রগতি",
    sehri: "সেহরির শেষ সময়",
    iftar: "ইফতারের সময়",
    fullRamadan: "পুরো রমজানের সময়সূচি",
    hideSchedule: "সূচি লুকান",
    print: "প্রিন্ট করুন",
    todayTimes: "আজকের সময়সূচি",
    monthly: "মাসিক সময়সূচি",
    thisMonth: "এই মাস",
    verifiedMark: "যাচাইকৃত সূচি",
    aboutTitle: "পরিচিতি",
    about: "ওয়াক্ত বাংলাদেশের ৬৪ জেলার দৈনিক নামাজের সময় সহজভাবে দেখানোর একটি ওয়েবসাইট।",
    sourceTitle: "তথ্যের উৎস",
    source: "নামাজের সময় Aladhan Prayer Times API থেকে নেওয়া হয় এবং নিজস্ব জ্যোতির্বৈজ্ঞানিক হিসাব দিয়ে যাচাই করা হয়।",
    methodTitle: "গণনা পদ্ধতি",
    method: "করাচি পদ্ধতি (ফজর ও ইশা ১৮°), আসর হানাফি মাজহাব অনুযায়ী। সতর্কতামূলক সমন্বয় (মিনিট): {list}।",
    warningTitle: "সতর্কীকরণ",
    warning: "স্থানীয় মসজিদ বা ইসলামিক ফাউন্ডেশনের সূচির সঙ্গে কয়েক মিনিট পার্থক্য হতে পারে। রোজা ও নামাজের ক্ষেত্রে স্থানীয় সূচি মিলিয়ে নিন। হিজরি তারিখ ও রমজান চাঁদ দেখার ওপর নির্ভরশীল।",
    privacy: "পরিসংখ্যানের জন্য শুধু একটি এলোমেলো আইডি রাখা হয়। নাম, IP বা লোকেশন সংরক্ষণ করা হয় না।",
    chooseDistrict: "জেলা নির্বাচন করুন",
    division: "বিভাগ",
    district: "জেলা",
    pickDistrict: "জেলা বেছে নিন",
    useLocation: "আমার লোকেশন থেকে খুঁজুন",
    locationPrivacy: "আপনার অবস্থান শুধু এই ব্রাউজারে ব্যবহার হয়, কোথাও পাঠানো হয় না।",
    prevMonth: "আগের মাস",
    nextMonth: "পরের মাস",
    close: "বন্ধ করুন",
    heroTitle: "{name} জেলার নামাজের সময়",
    changeDistrict: "জেলা পরিবর্তন করুন, এখন {name}",
    langButton: "EN",
    langLabel: "Switch to English",
    toDark: "ডার্ক মোড চালু করুন",
    toLight: "লাইট মোড চালু করুন",
    currentNow: "এখন {name} ওয়াক্ত চলছে",
    fajrNow: "ফজরের ওয়াক্ত চলছে, সূর্যোদয়ে ({time}) শেষ হবে",
    noWaqt: "এখন কোনো ফরজ নামাজের ওয়াক্ত নেই",
    badgeCurrent: "চলছে",
    badgeNext: "পরবর্তী",
    tomorrow: "আগামীকাল",
    sunPath: "সূর্যের গতিপথ ও আজকের ওয়াক্ত: {list}",
    loading: "সূচি আনা হচ্ছে…",
    errorNoData: "নামাজের সময় আনা যাচ্ছে না। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।",
    offline: "সার্ভারে সংযোগ হচ্ছে না। {when} সংরক্ষিত পুরোনো সূচি দেখানো হচ্ছে।",
    staleData: "নতুন তথ্য আনা যায়নি। {when} সংরক্ষিত পুরোনো সূচি দেখানো হচ্ছে।",
    calculated: "অনলাইন সূচি (API) এখন পাওয়া যাচ্ছে না। নিজস্ব জ্যোতির্বৈজ্ঞানিক হিসাব থেকে সময় দেখানো হচ্ছে।",
    notToday: "সতর্কতা: এটি আজকের সূচি নয়। আজকের সূচি আনা যায়নি, তাই {date} তারিখের পুরোনো সূচি দেখানো হচ্ছে।",
    savedAt: "{date}, {time}-এ",
    calendarError: "এই মাসের সূচি আনা যায়নি।",
    dateColumn: "তারিখ",
    printTitle: "{district} জেলার নামাজের সময়সূচি, {month}",
    printRamadan: "{district} জেলার রমজান {year} সেহরি ও ইফতার সূচি",
    finding: "অবস্থান খোঁজা হচ্ছে…",
    found: "আপনার অবস্থানের সবচেয়ে কাছের জেলা হিসেবে {name} বেছে নেওয়া হয়েছে।",
    geoDenied: "লোকেশন অনুমতি দেওয়া হয়নি। তালিকা থেকে জেলা বেছে নিন।",
    geoUnavailable: "অবস্থান পাওয়া যায়নি। তালিকা থেকে জেলা বেছে নিন।",
    geoOutside: "আপনি বাংলাদেশের বাইরে আছেন বলে মনে হচ্ছে। তালিকা থেকে জেলা বেছে নিন।",
    geoUnsupported: "এই ব্রাউজারে লোকেশন সুবিধা নেই। তালিকা থেকে জেলা বেছে নিন।",
    ramadanTitle: "রমজান {year}",
    ramadanDay: "রমজান {day}, {year} হিজরি",
    ramadanSoon: "রমজান {year} শুরু হতে আনুমানিক {days} দিন বাকি",
    ramadanEve: "আগামীকাল থেকে রমজান (চাঁদ দেখা সাপেক্ষে)",
    ramadanVerified: "রমজানের তারিখ যাচাই করা হয়েছে।",
    ramadanEstimated: "রমজান শুরু ও শেষ হওয়া চাঁদ দেখার ওপর নির্ভরশীল।",
    ramadanPreview: "প্রিভিউ: রমজান মোড দেখতে যেমন হবে। আজ রমজান নয়।",
    eid: "রমজানের রোজা শেষ। ঈদ মোবারক! (চাঁদ দেখা সাপেক্ষে)",
    untilIftar: "ইফতারের বাকি",
    untilSehri: "সেহরি শেষ হতে বাকি",
    todayFast: "আজকের রোজা",
    nextFast: "আগামী রোজা",
    rozaColumn: "রোজা",
    scheduleError: "রমজানের সূচি আনা যায়নি।",
    noscript: "নামাজের সময় দেখতে ব্রাউজারে JavaScript চালু করুন।",
  },
  en: {
    docTitle: "Waqt | Prayer times for all 64 districts of Bangladesh",
    skip: "Skip to content",
    brand: "Waqt",
    tagline: "Prayer times, Bangladesh",
    locationPrompt: "Use your location to pick your district automatically?",
    allow: "Use my location",
    later: "Not now",
    retry: "Try again",
    nowTime: "Current time",
    nextPrayer: "Next prayer",
    timeLeft: "Time left",
    hours: "hours",
    minutes: "minutes",
    seconds: "seconds",
    progressLabel: "Progress towards the next prayer",
    sehri: "Sehri ends",
    iftar: "Iftar",
    fullRamadan: "Full Ramadan timetable",
    hideSchedule: "Hide timetable",
    print: "Print",
    todayTimes: "Today's times",
    monthly: "Monthly timetable",
    thisMonth: "This month",
    verifiedMark: "Verified timetable",
    aboutTitle: "About",
    about: "Waqt shows daily prayer times for all 64 districts of Bangladesh, simply.",
    sourceTitle: "Data source",
    source: "Times come from the Aladhan Prayer Times API and are checked against our own astronomical calculation.",
    methodTitle: "Calculation method",
    method: "University of Islamic Sciences, Karachi (Fajr and Isha 18°), Hanafi Asr. Precaution adjustment in minutes: {list}.",
    warningTitle: "Please note",
    warning: "Times may differ by a few minutes from your local mosque or the Islamic Foundation. Check your local timetable for fasting and prayer. Hijri dates and Ramadan depend on moon sighting.",
    privacy: "For statistics we keep only a random ID. No name, IP address or location is stored.",
    chooseDistrict: "Choose your district",
    division: "Division",
    district: "District",
    pickDistrict: "Choose a district",
    useLocation: "Find by my location",
    locationPrivacy: "Your location is used only in this browser and is not sent anywhere.",
    prevMonth: "Previous month",
    nextMonth: "Next month",
    close: "Close",
    heroTitle: "Prayer times in {name}",
    changeDistrict: "Change district, now {name}",
    langButton: "বাং",
    langLabel: "বাংলায় দেখুন",
    toDark: "Switch to dark mode",
    toLight: "Switch to light mode",
    currentNow: "It is {name} time now",
    fajrNow: "Fajr time now, it ends at sunrise ({time})",
    noWaqt: "No obligatory prayer time right now",
    badgeCurrent: "Now",
    badgeNext: "Next",
    tomorrow: "tomorrow",
    sunPath: "Path of the sun and today's prayer times: {list}",
    loading: "Loading times…",
    errorNoData: "Prayer times could not be loaded. Check your internet connection and try again.",
    offline: "Cannot reach the server. Showing the old timetable saved on {when}.",
    staleData: "Fresh data could not be fetched. Showing the old timetable saved on {when}.",
    calculated: "The online timetable (API) is unavailable. Showing times from our own astronomical calculation.",
    notToday: "Warning: this is not today's timetable. Today's could not be loaded, so the old timetable for {date} is shown.",
    savedAt: "{date} at {time}",
    calendarError: "This month's timetable could not be loaded.",
    dateColumn: "Date",
    printTitle: "{district} prayer timetable, {month}",
    printRamadan: "{district}: Ramadan {year} sehri and iftar timetable",
    finding: "Finding your location…",
    found: "{name} is the district nearest to you, so it has been selected.",
    geoDenied: "Location permission was not given. Choose your district from the list.",
    geoUnavailable: "Your location could not be found. Choose your district from the list.",
    geoOutside: "You appear to be outside Bangladesh. Choose a district from the list.",
    geoUnsupported: "This browser cannot share location. Choose your district from the list.",
    ramadanTitle: "Ramadan {year}",
    ramadanDay: "{day} Ramadan {year} AH",
    ramadanSoon: "About {days} days until Ramadan {year}",
    ramadanEve: "Ramadan begins tomorrow (subject to moon sighting)",
    ramadanVerified: "The Ramadan dates have been verified.",
    ramadanEstimated: "The start and end of Ramadan depend on moon sighting.",
    ramadanPreview: "Preview: this is how Ramadan mode looks. It is not Ramadan today.",
    eid: "The fasts of Ramadan are complete. Eid Mubarak! (subject to moon sighting)",
    untilIftar: "Until iftar",
    untilSehri: "Until sehri ends",
    todayFast: "Today's fast",
    nextFast: "Next fast",
    rozaColumn: "Fast",
    scheduleError: "The Ramadan timetable could not be loaded.",
    noscript: "Please turn on JavaScript to see the prayer times.",
  },
};

const NAMES = {
  bn: { fajr: "ফজর", sunrise: "সূর্যোদয়", dhuhr: "যোহর", jumua: "জুমা", asr: "আসর", maghrib: "মাগরিব", isha: "ইশা", sehri: "সেহরি শেষ", iftar: "ইফতার" },
  en: { fajr: "Fajr", sunrise: "Sunrise", dhuhr: "Dhuhr", jumua: "Jumu'ah", asr: "Asr", maghrib: "Maghrib", isha: "Isha", sehri: "Sehri ends", iftar: "Iftar" },
};

const POSSESSIVE_BN = { fajr: "ফজরের", dhuhr: "যোহরের", jumua: "জুমার", asr: "আসরের", maghrib: "মাগরিবের", isha: "ইশার" };

const GREGORIAN_MONTHS = {
  bn: ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};
const WEEKDAYS = {
  bn: ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};
const WEEKDAYS_SHORT = {
  bn: ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};
const BANGLA_MONTHS = {
  bn: ["বৈশাখ", "জ্যৈষ্ঠ", "আষাঢ়", "শ্রাবণ", "ভাদ্র", "আশ্বিন", "কার্তিক", "অগ্রহায়ণ", "পৌষ", "মাঘ", "ফাল্গুন", "চৈত্র"],
  en: ["Boishakh", "Joishtho", "Asharh", "Srabon", "Bhadro", "Ashwin", "Kartik", "Ogrohayon", "Poush", "Magh", "Falgun", "Chaitra"],
};
const HIJRI_MONTHS = {
  bn: ["মুহররম", "সফর", "রবিউল আউয়াল", "রবিউস সানি", "জমাদিউল আউয়াল", "জমাদিউস সানি", "রজব", "শাবান", "রমজান", "শাওয়াল", "জিলকদ", "জিলহজ"],
  en: ["Muharram", "Safar", "Rabi al-Awwal", "Rabi al-Thani", "Jumada al-Awwal", "Jumada al-Thani", "Rajab", "Shaban", "Ramadan", "Shawwal", "Dhul Qadah", "Dhul Hijjah"],
};

const BANGLA_DIGITS = "০১২৩৪৫৬৭৮৯";
const PERIOD_OF = { sehri: "dawn", fajr: "dawn", sunrise: "morning", dhuhr: "noon", asr: "afternoon", maghrib: "evening", iftar: "evening", isha: "night" };
const PERIODS = { dawn: "ভোর", morning: "সকাল", noon: "দুপুর", afternoon: "বিকাল", evening: "সন্ধ্যা", night: "রাত" };
const STORAGE_KEY = "waqt:lang";

let lang = "bn";
try {
  if (localStorage.getItem(STORAGE_KEY) === "en") lang = "en";
} catch {
  /* storage blocked: stay with Bangla */
}

export const getLang = () => lang;

export function setLang(next) {
  lang = next === "en" ? "en" : "bn";
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* not essential */
  }
}

/** Digits in the current language. */
export function num(value) {
  const text = String(value);
  return lang === "bn" ? text.replace(/\d/g, (d) => BANGLA_DIGITS[d]) : text;
}

export const pad = (value) => String(value).padStart(2, "0");

export function t(key, vars = {}) {
  const template = STRINGS[lang][key] ?? STRINGS.bn[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name) => (name in vars ? vars[name] : `{${name}}`));
}

export const nameOf = (field) => NAMES[lang][field] ?? field;
/** The name as used in "it is ___ time now". */
export const ownerName = (field) => (lang === "bn" ? (POSSESSIVE_BN[field] ?? field) : nameOf(field));
export const monthName = (month) => GREGORIAN_MONTHS[lang][month - 1];
export const weekdayName = (day, short = false) => (short ? WEEKDAYS_SHORT : WEEKDAYS)[lang][day];
export const hijriMonthName = (month) => HIJRI_MONTHS[lang][month - 1];

/** "05:19" -> { period: "ভোর" | "AM", time: "৫:১৯" } */
export function timeParts(hhmm, field) {
  const [hours, minutes] = hhmm.split(":").map(Number);
  const period = lang === "bn" ? PERIODS[PERIOD_OF[field]] : hours < 12 ? "AM" : "PM";
  return { period, time: num(`${hours % 12 || 12}:${pad(minutes)}`) };
}

export function timeText(hhmm, field) {
  const { period, time } = timeParts(hhmm, field);
  return lang === "bn" ? `${period} ${time}` : `${time} ${period}`;
}

/** Short 12-hour form for tables, where the column already says which prayer it is. */
export const tableTime = (hhmm) => {
  const [hours, minutes] = hhmm.split(":").map(Number);
  return num(`${hours % 12 || 12}:${pad(minutes)}`);
};

function periodOfHour(hour) {
  if (hour >= 4 && hour < 6) return "dawn";
  if (hour >= 6 && hour < 12) return "morning";
  if (hour >= 12 && hour < 15) return "noon";
  if (hour >= 15 && hour < 18) return "afternoon";
  if (hour >= 18 && hour < 20) return "evening";
  return "night";
}

/** The live clock: { hour, minute, second } in Dhaka. */
export function clockText({ hour, minute, second }) {
  const time = num(`${hour % 12 || 12}:${pad(minute)}:${pad(second)}`);
  return lang === "bn" ? `${PERIODS[periodOfHour(hour)]} ${time}` : `${time} ${hour < 12 ? "AM" : "PM"}`;
}

/** Hour and minute with the part of the day, e.g. "বিকাল ৩:২০". */
export function momentText({ hour, minute }) {
  const time = num(`${hour % 12 || 12}:${pad(minute)}`);
  return lang === "bn" ? `${PERIODS[periodOfHour(hour)]} ${time}` : `${time} ${hour < 12 ? "AM" : "PM"}`;
}

export function gregorianText(iso, weekdayIndex) {
  const [year, month, day] = iso.split("-").map(Number);
  return `${weekdayName(weekdayIndex)}, ${num(day)} ${monthName(month)} ${num(year)}`;
}

export function shortDate(iso) {
  const [, month, day] = iso.split("-").map(Number);
  return `${num(day)} ${monthName(month)}`;
}

export const banglaDateText = ({ day, month, year }) =>
  `${num(day)} ${BANGLA_MONTHS[lang][month]} ${num(year)} ${lang === "bn" ? "বঙ্গাব্দ" : "BS"}`;

export const hijriDateText = ({ day, month, year }) =>
  `${num(day)} ${hijriMonthName(month)} ${num(year)} ${lang === "bn" ? "হিজরি" : "AH"}`;

export function translatePage() {
  document.documentElement.lang = lang;
  document.title = t("docTitle");
  for (const element of document.querySelectorAll("[data-i18n]")) element.textContent = t(element.dataset.i18n);
  for (const element of document.querySelectorAll("[data-i18n-label]")) {
    element.setAttribute("aria-label", t(element.dataset.i18nLabel));
  }
}
