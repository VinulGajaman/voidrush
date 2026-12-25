// Fetches the CC0 source files that the game's art is made from into art/source (about 91 MB). Files already there are kept.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', 'art', 'source');
const TEXTURES = ['concrete_floor_damaged_01', 'concrete_floor_01', 'plastered_wall_04', 'painted_plaster_wall', 'factory_wall'];
const MODELS = { exterior_aircon_unit: '1k', modular_airduct_rectangular_01: '2k', modular_airduct_circular_01: '2k',
  modular_industrial_pipes_01: '1k', potted_plant_01: '2k', potted_plant_02: '2k' };
const headers = { 'User-Agent': 'asset-fetch' };
const list = async (id) => (await fetch('https://api.polyhaven.com/files/' + id, { headers })).json();

async function save(url, file, md5) {
  if (!file.startsWith(ROOT + path.sep)) throw Error('outside the source folder: ' + file);
  if (fs.existsSync(file)) return 0;
  const r = await fetch(url, { headers });
  if (!r.ok) throw Error(`${r.status} ${url}`);
  const data = Buffer.from(await r.arrayBuffer());
  if (md5 && crypto.createHash('md5').update(data).digest('hex') !== md5) throw Error('damaged download: ' + url);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data, { flag: 'wx' });
  return data.length;
}

(async () => {
  const jobs = [];
  for (const id of TEXTURES) {
    const f = await list(id);
    for (const map of ['Diffuse', 'nor_gl', 'arm']) { const j = f[map]['2k'].jpg; jobs.push([j.url, path.join(ROOT, id, map + '.jpg'), j.md5]); }
  }
  for (const [id, size] of Object.entries(MODELS)) {
    const g = (await list(id)).gltf[size].gltf;
    jobs.push([g.url, path.join(ROOT, id, id + '.gltf'), g.md5]);
    for (const [name, j] of Object.entries(g.include)) jobs.push([j.url, path.join(ROOT, id, name), j.md5]);
  }
  const sky = (await list('furry_clouds')).hdri['4k'].hdr;
  jobs.push([sky.url, path.join(ROOT, 'furry_clouds', 'furry_clouds_4k.hdr'), sky.md5]);
  jobs.push(['https://opengameart.org/sites/default/files/breathing%20tired.wav', path.join(ROOT, 'breathing_tired', 'breathing_tired.wav')]);
  let bytes = 0;
  for (let i = 0; i < jobs.length; i += 6) bytes += (await Promise.all(jobs.slice(i, i + 6).map((j) => save(...j)))).reduce((a, b) => a + b, 0);
  console.log(`${jobs.length} files, ${(bytes / 1048576).toFixed(1)} MB fetched`);
})();
