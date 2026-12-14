const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {createForecastService} = require('./forecast.mjs');

function createDiskWeather(directory, fetchURL) {
  const file = path.join(directory, 'forecast-v1.json');
  return createForecastService({
    fetchURL,
    load: async () => JSON.parse(await fs.readFile(file, 'utf8')),
    async save(snapshot) {
      await fs.mkdir(directory, {recursive: true});
      const temporary = file + '.' + randomUUID() + '.tmp';
      try {
        await fs.writeFile(temporary, JSON.stringify(snapshot), {mode: 0o600});
        await fs.rename(temporary, file);
      } finally { await fs.rm(temporary, {force: true}); }
    },
  });
}
module.exports = {createDiskWeather};
