import {useEffect, useId, useRef, useState} from 'react'
import Icon, {type Glyph} from './Icons'
import {temperature, type TemperatureUnit, type WeatherReading} from './useForecast'
import {weatherLabel} from './weather'
import WeatherLocation from './WeatherStatus'
import './forecast.css'

const clockFormat = new Intl.DateTimeFormat(undefined, {hour:'numeric', minute:'2-digit'})
const compactClock = new Intl.DateTimeFormat(undefined, {hour:'2-digit', minute:'2-digit', hourCycle:'h23'})
const weekday = new Intl.DateTimeFormat(undefined, {weekday:'short', timeZone:'UTC'})
const updatedFormat = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'})
function glyph(code?:number, day=true):Glyph {
  if (code === 0) return day ? 'sun' : 'moon'
  if (code === 1 || code === 2) return day ? 'partlySunny' : 'cloud'
  if (code === 45 || code === 48) return 'fog'
  if (code !== undefined && code >= 95) return 'thunder'
  if (code !== undefined && ((code >= 71 && code <= 77) || code === 85 || code === 86)) return 'snow'
  return code !== undefined && code >= 51 ? 'precipitation' : 'cloud'
}

function calendarDate(time:number, timeZone:string) {
  const parts = new Intl.DateTimeFormat('en', {timeZone, year:'numeric', month:'2-digit', day:'2-digit'}).formatToParts(time)
  return ['year','month','day'].map(key => parts.find(p => p.type === key)?.value).join('-')
}

function useMinuteClock() {
  const [time, setTime] = useState(Date.now)
  useEffect(() => {
    let timer:number
    function sync() {
      clearTimeout(timer)
      if (document.hidden) return
      const now = Date.now()
      setTime(now)
      timer = window.setTimeout(sync, 60_000 - now % 60_000)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {clearTimeout(timer); document.removeEventListener('visibilitychange', sync)}
  }, [])
  return time
}

export default function ForecastPill({reading, unit, onOpen, compact=false}:{compact?:boolean; reading:WeatherReading; unit:TemperatureUnit; onOpen(url:string):void}) {
  const [mode, setMode] = useState<'closed'|'hover'|'pinned'>('closed')
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  const id = useId(), time = useMinuteClock(), open = mode !== 'closed'
  const {city, forecast, current, unavailable, saved} = reading
  const today = open && forecast && calendarDate(time, forecast.timezone)
  const todayRow = forecast?.days.find(row => row.date === today)
  const clock = (compact ? compactClock : clockFormat).format(time)
  const degrees = current ? temperature(current.temperature, unit) + unit : '—'
  const condition = current && weatherLabel(current)
  const currentIsToday = open && forecast && current && calendarDate(current.time, forecast.timezone) === today
  const conditionToday = currentIsToday ? condition : todayRow && weatherLabel({temperature:todayRow.max, code:todayRow.code, day:true, time})

  useEffect(() => {
    if (!open) return
    const outside = (event:Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setMode('closed')
    }
    const escape = (event:KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (root.current?.contains(document.activeElement)) trigger.current?.focus({preventScroll:true})
      setMode('closed')
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])

  return <div className="forecast-widget" ref={root}
    onPointerEnter={e => {if (e.pointerType === 'mouse') setMode(previous => previous === 'closed' ? 'hover' : previous)}}
    onPointerLeave={() => setMode(previous => previous === 'hover' ? 'closed' : previous)}>
    <button type="button" className="forecast-pill" ref={trigger} aria-expanded={open} aria-controls={id} aria-haspopup="dialog"
      aria-label={['5-day forecast for ' + city.name, clock, condition, degrees].filter(Boolean).join(', ')}
      onClick={() => setMode(previous => previous === 'pinned' ? 'closed' : 'pinned')}
      onKeyDown={e => {if (e.key === 'ArrowDown') {e.preventDefault(); setMode('pinned')}}}>
      <time dateTime={new Date(time).toISOString()}>{clock}</time>
      {compact?<span className="forecast-dot" aria-hidden="true">·</span>:<span className="forecast-city">{city.name}</span>}
      <Icon name={glyph(current?.code,current?.day)} size={15}/><span>{degrees}</span>
    </button>
    <div id={id} role="dialog" aria-label={'5-day forecast for ' + city.name} aria-hidden={!open} inert={!open}
      className="forecast-overlay" data-open={open}>
      <div className="forecast-panel">
        <h2>5-Day Forecast</h2>
        {open && (forecast ? <>
          {todayRow && <p className="forecast-today">{conditionToday} <span>H {temperature(todayRow.max,unit)} · L {temperature(todayRow.min,unit)}</span></p>}
          <ul aria-label="Daily forecasts">{forecast.days.map(row => <li key={row.date}>
            <time dateTime={row.date} title={row.date}>{row.date === today ? 'Today' : weekday.format(Date.parse(row.date + 'T12:00:00Z'))}</time>
            <span role="img" aria-label={weatherLabel({temperature:row.max, code:row.code, day:true, time})}><Icon name={glyph(row.code)} size={16}/></span>
            <span className="forecast-rain" aria-label={row.rain === null ? 'Precipitation chance unavailable' : row.rain + '% chance of precipitation'}>{row.rain === null ? '—' : row.rain + '%'}</span>
            <span className="forecast-low" aria-label={'Low ' + temperature(row.min,unit)}>{temperature(row.min,unit)}</span>
            <span aria-label={'High ' + temperature(row.max,unit)}>{temperature(row.max,unit)}</span>
          </li>)}</ul>
          <p className="forecast-update">{saved ? 'Saved' : 'Updated'} {updatedFormat.format(forecast.current.time)}</p>
        </> : <p className="forecast-empty">{unavailable ? 'Forecast unavailable. A connection is needed for the first forecast.' : 'Getting the forecast…'}</p>)}
        {open && <WeatherLocation reading={reading} onInteract={() => setMode('pinned')}/>}
        <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" onClick={e => {
          if (window.nativeBrowser) {e.preventDefault(); setMode('closed'); onOpen(e.currentTarget.href)}
        }}>Weather by Open-Meteo</a>
      </div>
    </div>
  </div>
}
