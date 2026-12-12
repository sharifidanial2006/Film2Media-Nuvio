import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { handleAddonRequest } from '../addon/handler.js';

const require = createRequire(import.meta.url);
const { getStreams } = require('../plugin/providers/film2media.js');

async function testAddon() {
  console.log('1) Testing Stremio/Nuvio Addon manifest...');
  const manifestRes = await handleAddonRequest(new Request('http://localhost/manifest.json'));
  assert.equal(manifestRes.status, 200);
  const manifest = await manifestRes.json();
  assert.equal(manifest.id, 'com.film2media.nuvio');
  assert.ok(Array.isArray(manifest.catalogs) && manifest.catalogs.length === 2);

  console.log('2) Testing Addon movie stream (Interstellar tt0816692)...');
  const movieRes = await handleAddonRequest(new Request('http://localhost/stream/movie/tt0816692.json'));
  assert.equal(movieRes.status, 200);
  const movieData = await movieRes.json();
  console.log('   -> Movie streams found:', movieData.streams.length);
  assert.ok(movieData.streams.length > 0, 'Expected Interstellar streams');
  assert.ok(movieData.streams[0].url.startsWith('https://'));
  console.log('   -> Sample:', movieData.streams[0].name.replace(/\n/g, ' | '), '=>', movieData.streams[0].url.slice(0, 80) + '...');

  console.log('3) Testing Addon series stream (Family Guy tt0182576 S01E01 & S22E01)...');
  const fg1Res = await handleAddonRequest(new Request('http://localhost/stream/series/tt0182576:1:1.json'));
  const fg1Data = await fg1Res.json();
  console.log('   -> FG S01E01 streams:', fg1Data.streams.length);
  assert.ok(fg1Data.streams.length > 0, 'Expected Family Guy S01E01 streams');
  assert.ok(/S01E01/i.test(fg1Data.streams[0].url), 'Expected S01E01 in URL');

  const fg22Res = await handleAddonRequest(new Request('http://localhost/stream/series/tt0182576:22:1.json'));
  const fg22Data = await fg22Res.json();
  console.log('   -> FG S22E01 streams:', fg22Data.streams.length);
  assert.ok(fg22Data.streams.length > 0, 'Expected Family Guy S22E01 streams');
  assert.ok(/S22E01/i.test(fg22Data.streams[0].url), 'Expected S22E01 in URL');

  console.log('4) Testing Addon catalog (f2m-movies)...');
  const catRes = await handleAddonRequest(new Request('http://localhost/catalog/movie/f2m-movies.json'));
  assert.equal(catRes.status, 200);
  const catData = await catRes.json();
  console.log('   -> Catalog items:', catData.metas.length);
  assert.ok(catData.metas.length > 0, 'Expected catalog items');
  console.log('   -> First catalog item:', catData.metas[0].id, catData.metas[0].name);
}

async function testPlugin() {
  console.log('5) Testing Nuvio Native Plugin getStreams (Movie TMDB 157336 = Interstellar)...');
  const mStreams = await getStreams(157336, 'movie', null, null);
  console.log('   -> Plugin movie streams:', mStreams.length);
  assert.ok(mStreams.length > 0, 'Expected plugin movie streams');
  assert.equal(mStreams[0].provider, 'film2media');
  console.log('   -> Sample:', mStreams[0].name, '|', mStreams[0].title, '| quality:', mStreams[0].quality);

  console.log('6) Testing Nuvio Native Plugin getStreams (Series TMDB 1434 = Family Guy S22E01)...');
  const sStreams = await getStreams(1434, 'tv', 22, 1);
  console.log('   -> Plugin series streams:', sStreams.length);
  assert.ok(sStreams.length > 0, 'Expected plugin series streams');
  assert.ok(/S22E01/i.test(sStreams[0].url), 'Expected S22E01 in plugin stream URL');

  console.log('7) Testing Nuvio Native Plugin inside Hermes/QuickJS-like global sandbox...');
  const pluginSrc = fs.readFileSync(new URL('../plugin/providers/film2media.js', import.meta.url), 'utf8');
  const sandbox = { fetch, console, Date, Math, Array, Object, String, Number, RegExp, Promise, encodeURIComponent, decodeURIComponent };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(pluginSrc, sandbox);
  assert.equal(typeof sandbox.getStreams, 'function');
  const sbStreams = await sandbox.getStreams(157336, 'movie', null, null);
  assert.ok(sbStreams.length > 0, 'Expected streams inside sandbox');
}

(async () => {
  await testAddon();
  await testPlugin();
  console.log('\nALL TESTS PASSED!');
})().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
