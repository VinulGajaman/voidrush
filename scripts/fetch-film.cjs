// Fetches the CC0 sky and surfaces for the intro film from Poly Haven into art/source/film.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'art', 'source', 'film'), headers = { 'User-Agent': 'asset-fetch' };
const save = async (url, name) => { const f = path.join(ROOT, name); if (fs.existsSync(f)) return; const r = await fetch(url, { headers }); if (!r.ok) throw Error(r.status + ' ' + url); const data = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(f, data, { flag: 'wx' }); console.log(name, data.length); };
(async () => {
  fs.mkdirSync(ROOT, { recursive: true });
  const list = async (id) => (await fetch('https://api.polyhaven.com/files/' + id, { headers })).json();
  const sky = await list('sunset_jhbcentral'); await save(sky.hdri['8k'].hdr.url, 'sky.hdr');
  for (const id of ['concrete_floor_worn_001', 'concrete_wall_008']) { const f = await list(id); for (const k of ['Diffuse', 'nor_gl', 'Rough']) await save(f[k]['4k'].jpg.url, `${id}_${k}.jpg`); }
})().catch((e) => { console.error(e.message); process.exit(1); });
