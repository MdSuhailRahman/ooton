import {useEffect, useRef, useState} from 'react'
import Icon from './Icons'
import {findCities, type City} from './weather'
import type {WeatherReading} from './useForecast'

export default function WeatherLocation({reading, onInteract}:{reading:WeatherReading; onInteract():void}) {
  const {chooseCity, automatic} = reading
  const [query,setQuery]=useState(''),[results,setResults]=useState<City[]>([]),[notice,setNotice]=useState('')
  const search=useRef<AbortController|null>(null)
  useEffect(()=>()=>search.current?.abort(),[])
  async function find(){
    search.current?.abort()
    const c=new AbortController();search.current=c
    setNotice('Searching…');setResults([])
    try{const list=await findCities(query,c.signal);if(!c.signal.aborted){setResults(list);setNotice(list.length?'':'No matching cities.')}}
    catch{if(!c.signal.aborted)setNotice('City search is unavailable.')}
  }
  return <details className="forecast-location" onFocus={onInteract} onClick={onInteract}>
    <summary>Change city</summary>
      <form onSubmit={e=>{e.preventDefault();if(query.trim().length>=2)void find()}}>
        <input aria-label="Weather city" placeholder="Search for a city" value={query} onChange={e=>{search.current?.abort();setQuery(e.target.value);setNotice('');setResults([])}}/>
        <button aria-label="Find city" disabled={query.trim().length<2}><Icon name="search" size={15}/></button></form>
      {notice&&<p role="status">{notice}</p>}
      {results.map(c=><button key={c.latitude+','+c.longitude} className="weather-choice" onClick={()=>{chooseCity(c);setResults([]);setQuery('')}}>{c.name}<small>{c.region}</small></button>)}
      {!automatic&&<button type="button" className="weather-choice" onClick={()=>{chooseCity(null);setQuery('');setResults([]);setNotice('')}}>Use automatic location</button>}
  </details>
}
