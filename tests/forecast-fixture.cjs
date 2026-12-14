function weatherResponse(date = '2026-12-05', temperature = 24) {
  const start = Date.parse(date + 'T00:00:00Z');
  return {
    timezone: 'Asia/Dhaka', utc_offset_seconds: 21600,
    current: {temperature_2m: temperature, weather_code: 2, is_day: 1, time: date + 'T12:00'},
    daily: {
      time: Array.from({length:5}, (_, i) => new Date(start + i * 86400000).toISOString().slice(0,10)),
      weather_code:[2,3,61,95,0], temperature_2m_min:[18,17,19,18,20], temperature_2m_max:[27,26,28,24,29],
      precipitation_probability_max:[0,25,70,90,null],
    },
  };
}
module.exports = {weatherResponse};
