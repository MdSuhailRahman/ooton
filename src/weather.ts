export type City={name:string;region:string;latitude:number;longitude:number;timezone?:string}
export type Conditions={temperature:number;code:number;day:boolean;time:number}
const storageKey='deepsearch.weather.v1'
export function validCity(value:unknown):value is City {
  const c=value as City|null
  return !!c&&typeof c.name==='string'&&typeof c.region==='string'&&Number.isFinite(c.latitude)&&Math.abs(c.latitude)<=90&&Number.isFinite(c.longitude)&&Math.abs(c.longitude)<=180
}
function validConditions(value:unknown):value is Conditions {
  const w=value as Conditions|null
  return !!w&&Number.isFinite(w.temperature)&&Number.isInteger(w.code)&&typeof w.day==='boolean'&&Number.isFinite(w.time)&&w.time>0
}
export function readWeather():{city?:City;weather?:Conditions} {
  try{
    const data=JSON.parse(localStorage.getItem(storageKey)||'null')
    if(validCity(data?.city))return {city:data.city,weather:validConditions(data.weather)?data.weather:undefined}
  }catch{}
  return {}
}
export function storeWeather(city:City,weather?:Conditions){
  try{localStorage.setItem(storageKey,JSON.stringify({city,weather}))}catch{}
}
async function getJSON(url:URL,signal:AbortSignal){
  const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.any([signal,AbortSignal.timeout(9000)])})
  if(!r.ok)throw Error('Weather service unavailable')
  return r.json()
}
export async function findCities(query:string,signal:AbortSignal):Promise<City[]>{
  const url=new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.search=new URLSearchParams({name:query.trim().slice(0,90),count:'6',language:'en',format:'json'}).toString()
  const data=await getJSON(url,signal)
  return (Array.isArray(data.results)?data.results:[]).map((v:{name:string;admin1?:string;country?:string;latitude:number;longitude:number;timezone?:string})=>({
    name:v.name,region:[v.admin1,v.country].filter(Boolean).join(', '),latitude:v.latitude,longitude:v.longitude,timezone:v.timezone,
  })).filter(validCity)
}
export async function fetchWeather(city:City,signal:AbortSignal):Promise<Conditions>{
  const url=new URL('https://api.open-meteo.com/v1/forecast')
  url.search=new URLSearchParams({latitude:String(city.latitude),longitude:String(city.longitude),current:'temperature_2m,weather_code,is_day',timeformat:'unixtime'}).toString()
  const {current}=await getJSON(url,signal)
  const w={temperature:current?.temperature_2m,code:current?.weather_code,day:current?.is_day===1,time:current?.time*1000}
  if(!validConditions(w))throw Error('Weather data unavailable')
  return w
}
export function weatherLabel(w:Conditions){
  const code=w.code
  if(code===0)return w.day?'Clear skies':'Clear night'
  if(code<=2)return 'Partly cloudy'
  if(code===3)return 'Overcast'
  if(code<=48)return 'Fog'
  if(code<=57)return 'Drizzle'
  if(code<=67)return 'Rain'
  if(code<=77)return 'Snow'
  if(code<=82)return 'Rain showers'
  if(code<=86)return 'Snow showers'
  return 'Thunderstorms'
}
