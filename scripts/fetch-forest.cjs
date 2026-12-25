// Fetches the CC0 source files of the forest (Poly Haven) into art/source/forest. Files already there are kept.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', 'art', 'source', 'forest'), headers = { 'User-Agent': 'asset-fetch' };
const TEXTURES = { forrest_ground_01: '2k', brown_mud_leaves_01: '2k', forest_leaves_02: '2k', bark_brown_02: '2k', pine_bark: '2k', mossy_rock: '2k', lichen_rock: '2k', river_small_rocks: '2k' };
const MODELS = { fir_sapling_medium: '2k', fir_tree_01: '2k', tree_small_02: '2k', island_tree_01: '2k', fern_02: '2k', rock_moss_set_01: '2k', rock_moss_set_02: '2k', dead_tree_trunk_02: '2k', dead_tree_trunk: '2k',
  pine_roots: '2k', tree_stump_01: '2k', tree_stump_02: '2k', shrub_02: '2k', shrub_04: '2k', nettle_plant: '2k', weed_plant_02: '2k', periwinkle_plant: '2k', boulder_01: '2k', rock_face_02: '2k', coastal_cliff_02: '1k', moss_01: '1k', dry_branches_medium_01: '1k', root_cluster_01: '1k', grass_medium_01: '1k' };
const list = async (id) => (await fetch('https://api.polyhaven.com/files/' + id, { headers })).json();
async function save(url, file, md5) {
  if (!file.startsWith(ROOT + path.sep)) throw Error('outside the source folder: ' + file);
  if (fs.existsSync(file)) return 0;
  const r = await fetch(url, { headers }); if (!r.ok) throw Error(`${r.status} ${url}`);
  const data = Buffer.from(await r.arrayBuffer());
  if (md5 && crypto.createHash('md5').update(data).digest('hex') !== md5) throw Error('damaged download: ' + url);
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data, { flag: 'wx' }); return data.length;
}
// The shapes of the leaves are kept apart from the models.
const SHAPES = { fern_02: 'Alpha', shrub_02: 'Alpha', shrub_04: 'Alpha', weed_plant_02: 'Alpha', periwinkle_plant: 'opacity', grass_medium_01: 'Alpha', moss_01: 'Alpha', nettle_plant: 'Alpha', island_tree_01: 'leaves_alpha', tree_small_02: 'leaves_alpha', fir_tree_01: 'twig_alpha' };
(async () => {
  const jobs = [];
  await Promise.all(Object.entries(SHAPES).map(async ([id, key]) => { const m = (await list(id))[key]['2k'], j = m.png ?? m.jpg ?? m.exr; jobs.push([j.url, path.join(ROOT, id, 'shape' + path.extname(j.url)), j.md5]); }));
  await Promise.all(Object.entries(TEXTURES).map(async ([id, size]) => { const f = await list(id); for (const map of ['Diffuse', 'nor_gl', 'arm', 'Displacement']) { const j = f[map]?.[size]?.jpg; if (j) jobs.push([j.url, path.join(ROOT, id, map + '.jpg'), j.md5]); } }));
  await Promise.all(Object.entries(MODELS).map(async ([id, size]) => { const g = (await list(id)).gltf[size].gltf; jobs.push([g.url, path.join(ROOT, id, id + '.gltf'), g.md5]); for (const [name, j] of Object.entries(g.include)) jobs.push([j.url, path.join(ROOT, id, name), j.md5]); }));
  let bytes = 0; const todo = [...jobs]; await Promise.all([0, 1, 2, 3, 4, 5].map(async () => { while (todo.length) bytes += await save(...todo.pop()); }));
  console.log(`${jobs.length} files, ${(bytes / 1048576).toFixed(1)} MB fetched`);
})();
