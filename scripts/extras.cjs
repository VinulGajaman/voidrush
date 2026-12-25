// node scripts/extras.cjs <intro|guard> <on|off>: puts a part of the game back in or sets it aside. Files are moved, never deleted.
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..'), [part, way] = process.argv.slice(2);
const FILES = { intro: ['film/film.mp4'], guard: ['art/guard.glb'] }, NAME = { intro: 'INTRO', guard: 'GUARD' };
if (!FILES[part] || !['on', 'off'].includes(way)) { console.log('node scripts/extras.cjs <intro|guard> <on|off>'); process.exit(1); }
for (const f of FILES[part]) {
  const inGame = path.join(root, 'public', f), aside = path.join(root, 'stored', f), [from, to] = way === 'on' ? [aside, inGame] : [inGame, aside];
  if (!fs.existsSync(from)) { if (fs.existsSync(to)) continue; console.log(`missing: ${from}`); process.exit(1); }
  fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to);
}
const file = path.join(root, 'src/extras.ts'), text = fs.readFileSync(file, 'utf8'), next = text.replace(new RegExp(`${NAME[part]}: boolean = \\w+`), `${NAME[part]}: boolean = ${way === 'on'}`);
fs.writeFileSync(file, next); console.log(`${part} is ${way}. Now build the game again.`);
