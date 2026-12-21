// The in-game calendar and weather.
//
// One game day is GAME_DAY_MS of real time (4 hours), so a game hour is 10 real minutes and there are about six game
// years in a real one. A year has 12 months of 30 days, then 5 Dark Days that belong to no month (365 days). Weeks have
// 7 days and run on through the Dark Days without a break.
// Day 1 of the first month of the year 1000 began at CALENDAR_EPOCH: the start of 1 January 2027 (UTC), so every player
// shares the same date, and the same weather.
//
// Everything "daily" or "weekly" in the game (shops, quests, once-a-day encounters, TU) runs on this calendar.

export const GAME_DAY_MS = 4 * 60 * 60 * 1000;
export const GAME_HOUR_MS = GAME_DAY_MS / 24;
export const CALENDAR_EPOCH = Date.UTC(2027, 0, 1);
export const FIRST_YEAR = 1000;
export const DAYS_PER_MONTH = 30;
export const DARK_DAYS = 5;
export const DAYS_PER_YEAR = 12 * DAYS_PER_MONTH + DARK_DAYS;

export const MONTHS = [
  { id: 'hearthmoon', name: 'Hearthmoon', season: 'winter', about: 'Deep winter: long nights by the fire.' },
  { id: 'thawmonth', name: 'Thawmonth', season: 'winter', about: 'The ice breaks on the rivers.' },
  { id: 'seedtide', name: 'Seedtide', season: 'spring', about: 'Ploughing and sowing; spring rains.' },
  { id: 'blossomrun', name: 'Blossomrun', season: 'spring', about: 'The orchards bloom.' },
  { id: 'greenreach', name: 'Greenreach', season: 'spring', about: 'Everything grows.' },
  { id: 'highsun', name: 'Highsun', season: 'summer', about: 'Midsummer and the longest days.' },
  { id: 'emberfield', name: 'Emberfield', season: 'summer', about: 'Hot, dry, and thundery.' },
  { id: 'goldharvest', name: 'Goldharvest', season: 'summer', about: 'The wheat comes in.' },
  { id: 'reapmoon', name: 'Reapmoon', season: 'autumn', about: 'The last of the harvest, and the hunt.' },
  { id: 'leaffall', name: 'Leaffall', season: 'autumn', about: 'The forests turn red and gold.' },
  { id: 'mistwane', name: 'Mistwane', season: 'autumn', about: 'Fog in the valleys; the year grows old.' },
  { id: 'frostfall', name: 'Frostfall', season: 'winter', about: 'The first snows.' },
];
export const DARK_DAYS_NAME = 'the Dark Days';

// Old real-world weekday keys (sun, mon…) still work in content and map onto these.
export const WEEKDAYS = [
  { id: 'solday', key: 'sun', name: 'Solday' },
  { id: 'moonday', key: 'mon', name: 'Moonday' },
  { id: 'embersday', key: 'tue', name: 'Embersday' },
  { id: 'tidesday', key: 'wed', name: 'Tidesday' },
  { id: 'stormsday', key: 'thu', name: 'Stormsday' },
  { id: 'faeday', key: 'fri', name: 'Faeday' },
  { id: 'starsday', key: 'sat', name: 'Starsday' },
];
const EPOCH_WEEKDAY = 1; // Hearthmoon 1, 1000 was a Moonday

/** Whole game days since the epoch (negative before it). */
export const gameDayNumber = (now = Date.now()) => Math.floor((now - CALENDAR_EPOCH) / GAME_DAY_MS);

/** The weekday index (0 = Solday … 6 = Starsday) of a game day number. */
export const weekdayOf = (dayNumber) => ((((dayNumber + EPOCH_WEEKDAY) % 7) + 7) % 7);

/** Everything about a moment in game time. */
export function gameDate(now = Date.now()) {
  const n = gameDayNumber(now);
  const yearIndex = Math.floor(n / DAYS_PER_YEAR);
  const dayOfYear = n - yearIndex * DAYS_PER_YEAR; // 0-based
  const year = FIRST_YEAR + yearIndex;
  const dark = dayOfYear >= 12 * DAYS_PER_MONTH;
  const month = dark ? null : Math.floor(dayOfYear / DAYS_PER_MONTH) + 1; // 1–12
  const day = dark ? dayOfYear - 12 * DAYS_PER_MONTH + 1 : (dayOfYear % DAYS_PER_MONTH) + 1;
  const into = (now - CALENDAR_EPOCH) - n * GAME_DAY_MS;
  const hour = Math.floor(into / GAME_HOUR_MS);
  const minute = Math.floor((into % GAME_HOUR_MS) / (GAME_HOUR_MS / 60));
  const wd = WEEKDAYS[weekdayOf(n)];
  const season = dark ? 'winter' : MONTHS[month - 1].season;
  return { dayNumber: n, year, month, monthName: dark ? null : MONTHS[month - 1].name, monthId: dark ? 'dark_days' : MONTHS[month - 1].id, day, dark, dayOfYear: dayOfYear + 1,
    hour, minute, weekday: wd.id, weekdayKey: wd.key, weekdayName: wd.name, season, timeOfDay: timeOfDay(hour), moon: moonPhase(n).id };
}

// ---------------- The moon ----------------
// One moon cycle is MOON_CYCLE game days: eight phases of three days each, the same for every player. Game day 0 of
// the calendar fell on a new moon. Moon elves' magic waxes with it, and some encounters only happen at one phase.
export const MOON_PHASES = [
  { id: 'new', name: 'New Moon', icon: '🌑' },
  { id: 'waxing_crescent', name: 'Waxing Crescent', icon: '🌒' },
  { id: 'first_quarter', name: 'First Quarter', icon: '🌓' },
  { id: 'waxing_gibbous', name: 'Waxing Gibbous', icon: '🌔' },
  { id: 'full', name: 'Full Moon', icon: '🌕' },
  { id: 'waning_gibbous', name: 'Waning Gibbous', icon: '🌖' },
  { id: 'last_quarter', name: 'Last Quarter', icon: '🌗' },
  { id: 'waning_crescent', name: 'Waning Crescent', icon: '🌘' },
];
export const MOON_PHASE_DAYS = 3;
export const MOON_CYCLE = MOON_PHASES.length * MOON_PHASE_DAYS; // 24 game days (4 real days)
/** The moon on a game day number (default today): { id, name, icon, index 0–7, dayOfPhase 1–3 }. */
export function moonPhase(dayNumber = gameDayNumber()) {
  const d = ((dayNumber % MOON_CYCLE) + MOON_CYCLE) % MOON_CYCLE;
  const index = Math.floor(d / MOON_PHASE_DAYS);
  return { ...MOON_PHASES[index], index, dayOfPhase: (d % MOON_PHASE_DAYS) + 1 };
}

/** night (21–4), dawn (5–6), morning (7–11), afternoon (12–16), evening (17–20) */
export function timeOfDay(hour) {
  if (hour >= 21 || hour < 5) return 'night';
  if (hour < 7) return 'dawn';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 >= 11 && n % 100 <= 13) ? 0 : (n % 10 < 4 ? n % 10 : 0)] ?? 'th'}`;
/** "Moonday, 3 Hearthmoon 1000" / "Solday, the 2nd Dark Day of 1000" */
export function formatDate(d = gameDate()) {
  return d.dark ? `${d.weekdayName}, the ${ordinal(d.day)} Dark Day of ${d.year}` : `${d.weekdayName}, ${d.day} ${d.monthName} ${d.year}`;
}
/** "14:00" */
export const formatHour = (d = gameDate()) => `${String(d.hour).padStart(2, '0')}:00`;

/** The key for "today" (once-a-day things, rotating shop stock, daily quests): "1000-01-03", or "1000-D2" on a Dark Day. */
export function dayKey(now = Date.now()) {
  const d = gameDate(now);
  return d.dark ? `${d.year}-D${d.day}` : `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}
/** The key for "this week" (weekly quests): the game day number its Solday fell on, "w<n>". Weeks start on Solday. */
export function weekKey(now = Date.now()) {
  const n = gameDayNumber(now);
  return weekKeyOfDay(n);
}
const weekKeyOfDay = (n) => `w${n - weekdayOf(n)}`;
/** The game day number of a dayKey ("1000-01-03", "1000-D2"), or null if it isn't one. */
export function dayNumberOfKey(key) {
  const m = /^(-?\d+)-(?:(\d\d)-(\d\d)|D(\d))$/.exec(String(key ?? ''));
  if (!m) return null;
  const y = Number(m[1]) - FIRST_YEAR;
  return y * DAYS_PER_YEAR + (m[4] ? 12 * DAYS_PER_MONTH + Number(m[4]) - 1 : (Number(m[2]) - 1) * DAYS_PER_MONTH + Number(m[3]) - 1);
}
/** The weekKey of the week a dayKey fell in (null if it isn't one). */
export const weekKeyOfDayKey = (key) => { const n = dayNumberOfKey(key); return n == null ? null : weekKeyOfDay(n); };

// ---------------- Weather ----------------
// Each zone has a "climate" (zone.climate): temperate (default), cold or arid. Weather is worked out from the zone, the
// date and the hour, so it is the same for every player and needs nothing saved. It changes every WEATHER_SPAN game
// hours, drifting smoothly: a slow "cloud" value (rain is more likely when it's high), a "storm" value (how violent
// the rain is) and, for cold zones, a "cold" value (whether it falls as snow), each made of smoothly blended noise
// and pushed by the season.

export const WEATHER = {
  sunny: { id: 'sunny', name: 'Sunny', icon: '☀️' },
  cloudy: { id: 'cloudy', name: 'Cloudy', icon: '☁️' },
  rainy: { id: 'rainy', name: 'Rainy', icon: '🌧️' },
  thunderstorms: { id: 'thunderstorms', name: 'Thunderstorms', icon: '⛈️' },
  snowing: { id: 'snowing', name: 'Snowing', icon: '🌨️' },
  blizzard: { id: 'blizzard', name: 'Blizzard', icon: '❄️' },
  squall: { id: 'squall', name: 'Squall', icon: '🌬️' },          // alpine zones: a sudden storm of wind and snow
  dust_storm: { id: 'dust_storm', name: 'Dust Storm', icon: '🌪️' }, // arid zones
  scorching: { id: 'scorching', name: 'Scorching', icon: '🥵' },     // arid zones
  indoors: { id: 'indoors', name: 'Indoors', icon: '🏠' }, // shown for indoor places ("indoors": true on the location or zone)
};
export const WEATHER_SPAN = 3; // game hours per weather period
/** Game hours per weather period in a zone: alpine weather turns every hour, everywhere else every three. */
export const weatherSpanOf = (zone) => (climateOf(zone) === 'alpine' ? 1 : WEATHER_SPAN);

// Season pushes: cloud (wetter), storm (more violent when wet), cold (snow chance in cold zones).
const SEASON = {
  winter: { cloud: 0.12, storm: -0.2, cold: 0.5 },
  spring: { cloud: 0.08, storm: 0.0, cold: 0.0 },
  summer: { cloud: -0.12, storm: 0.22, cold: -0.7 },
  autumn: { cloud: 0.05, storm: -0.05, cold: 0.0 },
};

function hash01(...parts) { // 0..1, stable for the same parts
  let h = 2166136261;
  for (const ch of parts.join('|')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
/** Smooth value noise along t (one new random point per whole t, eased in between). */
function smooth(seed, t) {
  const i = Math.floor(t); const f = t - i; const e = f * f * (3 - 2 * f);
  return hash01(seed, i) * (1 - e) + hash01(seed, i + 1) * e;
}

/** The zone's climate: "temperate", "cold", "arid" or "alpine" (high mountains: cold, and quick to turn). */
export const CLIMATES = ['temperate', 'cold', 'arid', 'alpine'];
export const climateOf = (zone) => (CLIMATES.includes(zone?.climate) ? zone.climate : 'temperate');

// Arid zones: dry, so rain is rare (and violent when it comes: a flash flood); wind raises dust storms; and the heat
// builds through the day and the summer, so middays in the hot months are often Scorching. Never snow.
const HEAT_SEASON = { winter: -0.35, spring: 0.05, summer: 0.35, autumn: 0 };
function aridWeather(zoneId, period, d, cloud, storm) {
  const wind = 0.7 * smooth(`${zoneId}:wind`, period / 4) + 0.3 * hash01(zoneId, 'wind', period);
  const dayHeat = d.hour >= 10 && d.hour < 17 ? 0.22 : d.hour >= 20 || d.hour < 6 ? -0.45 : 0;
  const heat = smooth(`${zoneId}:heat`, period / 8) + (HEAT_SEASON[d.season] ?? 0) + dayHeat;
  if (cloud > 0.92) return { id: storm > 0.62 ? 'thunderstorms' : 'rainy', heat, wind };
  if (wind > 0.78) return { id: 'dust_storm', heat, wind };
  if (heat > 0.78) return { id: 'scorching', heat, wind };
  return { id: cloud < 0.7 ? 'sunny' : 'cloudy', heat, wind };
}

/** The weather in a zone at a moment: { id, name, icon, period, values }. Indoors still has weather outside. */
export function weatherAt(zone, now = Date.now()) {
  const zoneId = zone?.id ?? String(zone ?? 'world');
  const alpine = climateOf(zone) === 'alpine';
  const period = Math.floor((now - CALENDAR_EPOCH) / (GAME_HOUR_MS * weatherSpanOf(zone)));
  const d = gameDate(now);
  const s = SEASON[d.season] ?? SEASON.spring;
  const cold = climateOf(zone) === 'cold' || alpine;
  // Weather systems last a game day or two (slow), with a little hour-to-hour wobble (fast).
  const cloud = 0.75 * smooth(`${zoneId}:cloud`, period / 6) + 0.25 * smooth(`${zoneId}:cloud2`, period / 2) + s.cloud + (d.dark ? 0.15 : 0);
  const storm = 0.7 * smooth(`${zoneId}:storm`, period / 3) + 0.3 * hash01(zoneId, 'storm', period) + s.storm;
  const chill = smooth(`${zoneId}:cold`, period / 10) + s.cold + (alpine ? 0.45 : cold ? 0.1 : -1); // cold zones: snow all winter, about half the time in spring and autumn, never in summer; alpine: snow most of the year
  if (alpine) {
    // High mountains: an hour at a time, and a storm can blow up out of a clear sky (a squall), worst in winter.
    const gust = 0.45 * smooth(`${zoneId}:gust`, period / 2) + 0.55 * hash01(zoneId, 'gust', period) + (d.season === 'winter' ? 0.06 : d.season === 'summer' ? -0.15 : 0);
    let id;
    if (chill > 0.5 && gust > 0.8) id = 'squall';
    else if (cloud < 0.4) id = 'sunny';
    else if (cloud < 0.6) id = 'cloudy';
    else if (chill > 0.5) id = storm > 0.7 ? 'blizzard' : 'snowing';
    else id = storm > 0.75 ? 'thunderstorms' : 'rainy';
    return { ...WEATHER[id], period, values: { cloud, storm, chill, gust } };
  }
  if (climateOf(zone) === 'arid') {
    const a = aridWeather(zoneId, period, d, cloud, storm);
    return { ...WEATHER[a.id], period, values: { cloud, storm, heat: a.heat, wind: a.wind } };
  }
  let id;
  if (cloud < 0.42) id = 'sunny';
  else if (cloud < 0.62) id = 'cloudy';
  else if (cold && chill > 0.55) id = storm > 0.68 ? 'blizzard' : 'snowing';
  else id = storm > 0.72 ? 'thunderstorms' : 'rainy';
  return { ...WEATHER[id], period, values: { cloud, storm, chill } };
}
