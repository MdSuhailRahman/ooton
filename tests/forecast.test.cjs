const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const {createForecastService, DHAKA, FORECAST_TTL, validForecast} = require('../electron/forecast.mjs');
const {createDiskWeather} = require('../electron/weather.cjs');
const {weatherResponse} = require('./forecast-fixture.cjs');
const ok = data => Response.json(data);

test('automatic location uses only city-level coordinates and combines current conditions and five days in one request', async () => {
  let now = Date.UTC(2026,11,5,7), persisted;
  const calls = [];
  const service = createForecastService({load:()=>null, save:data=>{persisted=data}, now:()=>now,
    async fetchURL(url, options) {
      calls.push(new URL(url)); assert.equal(options.credentials,'omit');
      if (url.includes('geojs.io')) return ok({city:'Sylhet',country:'Bangladesh',latitude:'24.8949',longitude:'91.8687',ip:'192.0.2.50'});
      return ok(weatherResponse());
    }});
  assert.equal(await service.cached(null), null);
  const [a,b] = await Promise.all([service.refresh(),service.refresh()]);
  assert.equal(a,b);assert.equal(a.city.name,'Sylhet');assert.equal(a.city.latitude,24.89);
  assert.equal(a.current.time,Date.UTC(2026,11,5,6));assert.equal(a.days.length,5);
  assert.equal(a.days[0].rain,0);assert.equal(a.days[4].rain,null);
  assert.equal(calls[1].searchParams.get('forecast_days'),'5');assert.equal(calls[1].searchParams.get('timezone'),'auto');
  assert.ok(calls[1].searchParams.get('daily').includes('precipitation_probability_max'));
  assert.ok(!JSON.stringify(persisted).includes('192.0.2.50'));
  await service.refresh();assert.equal(calls.length,2);
  now+=FORECAST_TTL+1;await service.refresh();assert.equal(calls.length,3);assert.equal(calls[2].hostname,'api.open-meteo.com');
});

test('Dhaka fallback and offline restart retain the last complete forecast; invalid updates cannot replace it', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(),'deepsearch-forecast-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const service = createDiskWeather(directory,async url=>{
    if (url.includes('geojs.io')) throw Error('Location unavailable');
    return ok(weatherResponse());
  });
  const good = await service.refresh();assert.equal(good.city.name,'Dhaka');
  const offline = createDiskWeather(directory,async()=>{throw Error('offline')});
  assert.deepEqual(await offline.cached(null),good);
  const broken = weatherResponse();broken.daily.temperature_2m_min[4]=null;
  const cached = await fs.readFile(path.join(directory,'forecast-v1.json'),'utf8');
  let now=good.updatedAt+FORECAST_TTL;
  const recovering = createForecastService({now:()=>now,load:()=>JSON.parse(cached),save:()=>assert.fail('invalid replacement'),fetchURL:async()=>ok(broken)});
  await assert.rejects(recovering.refresh(),/Incomplete/);
  assert.deepEqual(await recovering.cached(null),good);
  await assert.rejects(recovering.refresh(),/temporarily/);
  assert.equal(validForecast({...good,days:good.days.slice(0,4)}),false);
});

test('a manually selected city has its own forecast and never invokes IP location', async () => {
  const city={...DHAKA,name:'Chattogram',latitude:22.36,longitude:91.78};
  const calls=[];
  const service=createForecastService({load:()=>({bad:{days:[]}}),save:()=>{},
    fetchURL:async url=>{calls.push(new URL(url));return ok(weatherResponse())}});
  await assert.rejects(service.refresh({...city,latitude:200}));
  const result=await service.refresh(city);
  assert.equal(calls.length,1);assert.equal(calls[0].searchParams.get('longitude'),'91.78');
  assert.equal(result.city.name,city.name);assert.equal(await service.cached(null),null);
  assert.equal(await service.cached(city),result);
});
