import {useCallback, useEffect, useState} from 'react'
import {createForecastService, DHAKA, FORECAST_TTL, locationKey, validForecast, validLocation, type Forecast} from '../electron/forecast.mjs'
import {readWeather, type City, type Conditions} from './weather'

const selectionKey = 'deepsearch.weather.selection.v1'
const lastKey = 'deepsearch.weather.last.v1'
const webCache = 'deepsearch.weather.forecasts.v1'
function read(key:string) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') } catch { return null }
}
function write(key:string, value:unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* an in-memory forecast still works */ }
}
const webService = createForecastService({load: () => read(webCache), save: value => write(webCache, value)})

function preferredCity():City|null {
  const choice = read(selectionKey)
  if (choice === 'auto') return null
  if (validLocation(choice)) return choice
  const legacy = readWeather().city
  const zoneCity = Intl.DateTimeFormat().resolvedOptions().timeZone.split('/').pop()?.replaceAll('_',' ')
  return legacy && legacy.name !== zoneCity ? legacy : null
}
function lastForecast(city:City|null):Forecast|null {
  const saved = read(lastKey)
  return saved?.key === locationKey(city) && validForecast(saved.forecast) ? saved.forecast : null
}

export interface WeatherReading {
  city:City; forecast:Forecast|null; current:Conditions|undefined; saved:boolean; unavailable:boolean; automatic:boolean
  chooseCity(city:City|null):void
}

export function useForecast(enabled:boolean):WeatherReading {
  const [preferred, setPreferred] = useState(preferredCity)
  const key = locationKey(preferred)
  const [state, setState] = useState(() => ({key, forecast:lastForecast(preferred), failed:false}))
  const [online, setOnline] = useState(() => navigator.onLine)
  const [legacy] = useState(readWeather)
  const chooseCity = useCallback((city:City|null) => {
    write(selectionKey, city || 'auto')
    setPreferred(city)
  }, [])

  useEffect(() => {
    const changed = (event:StorageEvent) => { if (event.key === selectionKey) setPreferred(preferredCity()) }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])

  useEffect(() => {
    if (!enabled) return
    const service = window.nativeBrowser?.weather || webService
    let live = true, busy = false
    setOnline(navigator.onLine)
    setState({key, forecast:lastForecast(preferred), failed:false})
    async function refresh() {
      if (!live || busy || document.hidden || !navigator.onLine) return
      busy = true
      try {
        const forecast = await service.refresh(preferred)
        if (live && validForecast(forecast)) {
          write(lastKey, {key, forecast})
          setState({key, forecast, failed:false})
        }
      } catch {
        if (live) setState(old => ({...old, failed:true}))
      } finally { busy = false }
    }
    void service.cached(preferred).then(forecast => {
      if (live && validForecast(forecast)) setState({key, forecast, failed:false})
    }).catch(() => {}).finally(refresh)
    const connected = () => { setOnline(true); void refresh() }
    const disconnected = () => setOnline(false)
    const timer = window.setInterval(refresh, FORECAST_TTL)
    window.addEventListener('online', connected)
    window.addEventListener('offline', disconnected)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      live = false
      clearInterval(timer)
      window.removeEventListener('online', connected)
      window.removeEventListener('offline', disconnected)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [preferred, key, enabled])

  const forecast = state.key === key ? state.forecast : null
  const city = forecast?.city || preferred || DHAKA
  const current = forecast?.current || (legacy.city?.name === city.name &&
    Math.abs(legacy.city.latitude - city.latitude) < .05 && Math.abs(legacy.city.longitude - city.longitude) < .05 ? legacy.weather : undefined)
  const unavailable = !online || (state.key === key && state.failed)
  return {city, forecast, current, automatic:!preferred, chooseCity, unavailable,
    saved:unavailable || !!current && Date.now() - current.time > 2*3_600_000}
}

export type TemperatureUnit = 'C'|'F'
export function temperature(celsius:number, unit:TemperatureUnit) {
  return Math.round(unit === 'F' ? celsius * 9 / 5 + 32 : celsius) + '°'
}
