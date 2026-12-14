const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseFeed, createNews, feeds } = require('../electron/news.cjs');

const date = 'Fri, 04 Dec 2026 10:00:00 GMT';
const hosts = { bbc: 'www.bbc.com', guardian: 'www.theguardian.com', ars: 'arstechnica.com', pcgamer: 'www.pcgamer.com' };
const picture = 'https://ichef.bbci.co.uk/ace/standard/240/example.jpg';
function rss(feed, revision = 1) {
  const url = 'https://' + hosts[feed.source] + '/' + feed.id + '/' + revision;
  const media = feed.source === 'bbc' ? '<media:thumbnail url="' + picture + '" width="240"/>' : '';
  const story = '<item><title><![CDATA[News & analysis]]></title><pubDate>' + date + '</pubDate><link>' + url +
    '?utm_source=syndication#top</link><category>Football</category>' + media + '</item>';
  return '<rss xmlns:media="http://search.yahoo.com/mrss/"><channel>' + story + story + '</channel></rss>';
}

test('RSS normalizes real publication dates, deduplicates canonicals, and chooses publisher images', () => {
  const feed = feeds[0];
  const [story, duplicate] = parseFeed(rss(feed), feed);
  assert.equal(duplicate, undefined);
  assert.equal(story.title, 'News & analysis');
  assert.equal(story.url, 'https://www.bbc.com/bbctech/1');
  assert.equal(story.published, Date.parse(date));
  assert.deepEqual(story.tags, ['Football']);
  assert.equal(story.image, picture.replace('/240/', '/640/'));
  assert.throws(() => parseFeed(rss(feed).replaceAll('www.bbc.com','bbc.com.example.org'), feed));
  assert.throws(() => parseFeed('<!DOCTYPE rss>' + rss(feed), feed));
  assert.throws(() => parseFeed(rss(feed).replaceAll(date, 'missing'), feed));
  assert.equal(parseFeed(rss(feed).replaceAll('ichef.bbci.co.uk', 'example.org'), feed)[0].image, '');
});

test('concurrent refresh, partial failure, offline restart and cached photography', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'deepsearch-news-'));
  t.after(() => fs.rm(directory, {recursive:true, force:true}));
  let time = Date.parse(date), calls = 0, images = 0, revision = 1;
  const available = new Set(feeds.map(f => f.id));
  const fetchURL = async (url, options) => {
    assert.equal(options.credentials, 'omit');
    const feed = feeds.find(f => f.url === url);
    if (!feed) {
      assert.equal(url, picture.replace('/240/', '/640/'));
      images++;
      return new Response('fixture thumbnail', {headers:{'content-type':'image/jpeg'}});
    }
    calls++;
    if (!available.has(feed.id)) throw Error('offline fixture');
    return new Response(rss(feed, revision));
  };
  const service = createNews({directory, fetchURL, now:() => time, makeThumbnail:buf => buf});
  const first = await Promise.all([service.refresh(),service.refresh()]);
  assert.deepEqual(first[0], first[1]);
  assert.equal(first[0].stories.length, feeds.length);
  assert.equal(calls, feeds.length);
  const id = first[0].stories[0].id;
  const thumbs = await Promise.all([service.image(id),service.image(id)]);
  assert.equal(images, 1);
  assert.equal(thumbs[0], Buffer.from('fixture thumbnail').toString('base64'));
  assert.equal(await service.image('https://example.org'), null);
  assert.equal(await service.image('a'.repeat(32)), null);
  await service.refresh();
  assert.equal(calls, feeds.length);
  available.clear(); available.add(feeds[1].id);
  time += 16 * 60000; revision++;
  const partial = await service.refresh();
  assert.equal(partial.online, true);
  assert.equal(partial.stories.length, feeds.length);
  assert.ok(partial.stories.some(s => s.url.endsWith('/ars/2')));
  assert.ok(partial.stories.some(s => s.id === id));
  const offline = createNews({directory, fetchURL:async () => { throw Error('offline'); }});
  assert.deepEqual((await offline.cached()).stories, partial.stories);
  assert.equal((await offline.refresh()).online, false);
  assert.equal(await offline.image(id), thumbs[0]);
});

test('For You responds to pins, favorites and recent visits, and respects each cut and topic filter', async () => {
  const ts = require('typescript');
  const file = await fs.readFile(path.join(__dirname, '../src/rankNews.ts'), 'utf8');
  const js = ts.transpileModule(file,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
  const {rankNews,timeLabel} = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
  const now = Date.parse(date);
  const choices = {filter:'For You',hidden:[],muted:[],excluded:[]};
  const stories = ['World','Gaming','Sports','Tech & AI'].map((topic, i) => ({
    id:String(i), topic, source:'source'+i, title:topic, published:now, tags:[], image:''
  }));
  const pin = {title:'Football',url:'https://www.fcbarcelona.com/'};
  const visit = {...pin,time:now};
  const ranked = (pins,favorites,history,overrides={}) => rankNews(stories,pins,favorites,history,{...choices,...overrides},now);
  for(const inputs of [[[pin],[],[]],[[],[pin],[]],[[],[],[visit]]])
    assert.equal(ranked(...inputs)[0].topic,'Sports');
  assert.deepEqual(ranked([],[],[],{hidden:['0'],muted:['source1'],excluded:['Sports']}).map(s=>s.topic), ['Tech & AI']);
  assert.deepEqual(ranked([],[],[],{filter:'Gaming'}).map(s=>s.topic), ['Gaming']);
  assert.equal(timeLabel(now-75000,now),'1m ago');
  assert.equal(timeLabel(now-2*3600000,now),'2h ago');
});
