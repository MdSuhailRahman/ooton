// Shared by the Electron main process and the standalone phone app.
export const DHAKA = Object.freeze({name: 'Dhaka', region: 'Bangladesh', latitude: 23.71, longitude: 90.41, timezone: 'Asia/Dhaka'});
export const FORECAST_TTL = 15 * 60_000;
const LOCATION_TTL = 6 * 3_600_000;

function inRange(n, min, max) {
  return Number.isFinite(n) && n >= min && n <= max;
}

export function validLocation(city) {
  return typeof city?.name === 'string' && city.name.trim().length > 0 && city.name.length <= 120 &&
    typeof city.region === 'string' && city.region.length <= 200 &&
    inRange(city.latitude, -90, 90) && inRange(city.longitude, -180, 180);
}

export function locationKey(city) {
  return city ? [city.name, city.latitude, city.longitude].join('|') : 'auto';
}

function validDate(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const t = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day;
}

function validCode(code) {
  return Number.isInteger(code) && inRange(code, 0, 99);
}

export function validForecast(value) {
  if (!validLocation(value?.city) || !Number.isFinite(value.updatedAt) || value.updatedAt <= 0 ||
      !Number.isFinite(value.locatedAt) || typeof value.timezone !== 'string') return false;
  try { new Intl.DateTimeFormat('en', {timeZone: value.timezone}); } catch { return false; }
  const current = value.current;
  if (!current || !inRange(current.temperature, -110, 80) || !validCode(current.code) ||
      typeof current.day !== 'boolean' || !Number.isFinite(current.time) || current.time <= 0) return false;
  return Array.isArray(value.days) && value.days.length === 5 && value.days.every((day, i, days) =>
    validDate(day?.date) && validCode(day.code) && inRange(day.min, -110, 80) && inRange(day.max, day.min, 80) &&
    (day.rain === null || inRange(day.rain, 0, 100)) &&
    (!i || Date.parse(day.date) - Date.parse(days[i - 1].date) === 86_400_000));
}

async function json(fetchURL, url, timeout) {
  const response = await fetchURL(url, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw Error('Weather service unavailable.');
  return response.json();
}

async function detectCity(fetchURL) {
  const data = await json(fetchURL, 'https://get.geojs.io/v1/ip/geo.json', 3500);
  const coordinate = value => typeof value === 'string' && value.trim() ? Number(value) : value;
  const city = {name: data.city, region: data.country || '', latitude: coordinate(data.latitude), longitude: coordinate(data.longitude)};
  if (!validLocation(city)) throw Error('Location unavailable.');
  // City-level precision is enough for the forecast. Do not retain the address returned by GeoJS.
  return {...city, latitude: Number(city.latitude.toFixed(2)), longitude: Number(city.longitude.toFixed(2))};
}

async function requestForecast(fetchURL, city, updatedAt, locatedAt) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: String(city.latitude), longitude: String(city.longitude), timezone: 'auto', forecast_days: '5',
    current: 'temperature_2m,weather_code,is_day', temperature_unit: 'celsius',
    daily: 'weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max',
  }).toString();
  const {current, daily, timezone, utc_offset_seconds} = await json(fetchURL, url.href, 9000);
  const days = daily?.time?.map((date, i) => ({
    date, code: daily.weather_code?.[i], min: daily.temperature_2m_min?.[i],
    max: daily.temperature_2m_max?.[i], rain: daily.precipitation_probability_max?.[i] ?? null,
  }));
  const forecast = {city, timezone, updatedAt, locatedAt, days, current: {
    temperature: current?.temperature_2m, code: current?.weather_code, day: current?.is_day === 1,
    time: Date.parse(current?.time + 'Z') - utc_offset_seconds * 1000,
  }};
  if (!validForecast(forecast)) throw Error('Incomplete five-day forecast.');
  return forecast;
}

export function createForecastService({load, save, fetchURL = fetch, now = Date.now}) {
  const pending = new Map();
  const failures = new Map();
  let ready;
  let writes = Promise.resolve();

  function records() {
    if (!ready) ready = Promise.resolve().then(load).then(raw =>
      new Map(Object.entries(raw || {}).filter(([, v]) => validForecast(v)).slice(-8))
    ).catch(() => new Map());
    return ready;
  }

  async function cached(city) {
    return (await records()).get(locationKey(city)) ?? null;
  }

  async function update(city, key) {
    const entries = await records();
    const last = entries.get(key);
    const time = now();
    if (last && time >= last.updatedAt && time - last.updatedAt < FORECAST_TTL) return last;
    if (time < (failures.get(key) || 0)) throw Error('Forecast temporarily unavailable.');
    let locatedAt = last?.locatedAt || 0;
    if (!city) {
      city = last?.city || DHAKA;
      if (!locatedAt || time < locatedAt || time - locatedAt >= LOCATION_TTL) {
        try { city = await detectCity(fetchURL); locatedAt = time; } catch { /* reuse the last city or Dhaka */ }
      }
    }
    let forecast;
    try { forecast = await requestForecast(fetchURL, city, time, locatedAt); }
    catch (error) {
      for (const [k, expiry] of failures) if (expiry <= time) failures.delete(k);
      failures.set(key, time + 60_000);
      throw error;
    }
    failures.delete(key);
    entries.delete(key);
    entries.set(key, forecast);
    if (entries.size > 8) entries.delete(entries.keys().next().value);
    const snapshot = Object.fromEntries(entries);
    // Preserve commit order when two windows finish refreshing different cities.
    writes = writes.then(() => save(snapshot)).catch(() => {});
    await writes;
    return forecast;
  }

  function refresh(city = null) {
    if (city !== null && !validLocation(city)) return Promise.reject(Error('Invalid forecast location.'));
    const key = locationKey(city);
    if (!pending.has(key)) pending.set(key, update(city, key).finally(() => pending.delete(key)));
    return pending.get(key);
  }
  return {cached, refresh};
}
