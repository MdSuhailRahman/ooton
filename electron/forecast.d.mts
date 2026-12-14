import type {City, Conditions} from '../src/weather'

export interface ForecastDay {date:string; code:number; min:number; max:number; rain:number|null}
export interface Forecast {
  city:City; timezone:string; current:Conditions; days:ForecastDay[]; updatedAt:number; locatedAt:number
}
export interface ForecastService {
  cached(city:City|null):Promise<Forecast|null>
  refresh(city:City|null):Promise<Forecast>
}
export const DHAKA: Readonly<City>
export const FORECAST_TTL: number
export function validForecast(value:unknown):value is Forecast
export function validLocation(value:unknown):value is City
export function locationKey(city:City|null):string
export function createForecastService(options:{
  load():unknown; save(snapshot:Record<string,Forecast>):unknown; fetchURL?:typeof fetch; now?:()=>number
}):ForecastService
