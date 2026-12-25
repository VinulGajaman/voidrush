// Looks at what people will get: node scripts/guard.mjs <built folder> [folder with the .exe]. Stops the pipeline when something is not safe.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { FuseV1Options as F, FuseState, getCurrentFuseWire } from '@electron/fuses';
import { extractFile, listPackage } from '@electron/asar';

const [dir, program] = process.argv.slice(2), wrong = []; if (!dir || !existsSync(dir)) throw new Error('Which folder?');
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const KINDS = new Set(['.html', '.js', '.css', '.svg', '.ico', '.jpg', '.avif', '.json', '.ogg', '.wav', '.mp4', '.glb', '.bin', '.hdr', '.gz', '.webp', '.png', '.pack', '.sky']);
const SECRET = [[/[A-Z]:[\\/]+(?:Users|Vinul)[\\/]/i, 'a folder of the maker\'s computer'], [/-----BEGIN [A-Z ]*PRIVATE KEY/, 'a private key'], [/\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{20}/, 'a GitHub key'], [/\bAKIA[0-9A-Z]{16}\b/, 'an Amazon key'], [/CLOUDFLARE_API_TOKEN/, 'a Cloudflare key'], [/\/\/# sourceMappingURL=/, 'a source map']];

let bytes = 0; const files = walk(dir);
for (const f of files) {
  const name = relative(dir, f), data = readFileSync(f), size = data.length; bytes += size;
  if (!KINDS.has(extname(f)) && name !== '_headers') wrong.push(`${name}: this kind of file does not belong in the game`);
  if (size > 25 * 2 ** 20) wrong.push(`${name}: more than 25 MB, Cloudflare refuses it`);
  const text = data.toString('latin1'); for (const [what, says] of SECRET) if (what.test(text)) wrong.push(`${name}: holds ${says}`);
}
// The web game asks for the small files; _headers is written last. A build that was cut off would stand there without its sky.
if (!program) for (const f of [...files.filter((f) => /\.(glb|hdr)$/.test(f)).map((f) => relative(dir, f)), ...(existsSync(join(dir, '_headers')) ? [] : ['_headers'])]) wrong.push(`${f}: the build for the web is not finished`);
const page = readFileSync(join(dir, 'index.html'), 'utf8'), rule = /Content-Security-Policy" content="([^"]+)"/.exec(page)?.[1] ?? '';
for (const need of ["default-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"]) if (!rule.includes(need)) wrong.push(`index.html: the page rule ${need} is missing`);
if (/ws:|\*|unsafe-eval|script-src[^;]*unsafe-inline/.test(rule)) wrong.push('index.html: the page rules are too open');
if (/<script(?![^>]*\bsrc=)|\son\w+=/i.test(page)) wrong.push('index.html: holds a script of its own');
if (/(?:src|href)="(?:https?:)?\/\//.test(page)) wrong.push('index.html: loads something from another place');

if (program) {
  const wire = await getCurrentFuseWire(join(program, 'VOIDRUSH.exe'));
  for (const [f, on] of [[F.RunAsNode, false], [F.EnableNodeOptionsEnvironmentVariable, false], [F.EnableNodeCliInspectArguments, false], [F.GrantFileProtocolExtraPrivileges, false], [F.EnableCookieEncryption, true], [F.EnableEmbeddedAsarIntegrityValidation, true], [F.OnlyLoadAppFromAsar, true]])
    if (wire[f] !== (on ? FuseState.ENABLE : FuseState.DISABLE)) wrong.push(`VOIDRUSH.exe: ${F[f]} must be ${on ? 'on' : 'off'}`);
  const pack = join(program, 'resources', 'app.asar');
  for (const f of listPackage(pack)) if (!/^[\\/](dist|electron|package\.json|node_modules[\\/]?$)/.test(f)) wrong.push(`app.asar: ${f} does not belong in the game`);
  const main = extractFile(pack, 'electron/main.cjs').toString();
  for (const need of ['contextIsolation: true', 'sandbox: true', 'nodeIntegration: false', 'setPermissionRequestHandler', 'setWindowOpenHandler', "'will-navigate'", 'app.isPackaged']) if (!main.includes(need)) wrong.push(`electron/main.cjs: ${need} is missing`);
}
console.log(`${files.length} files, ${(bytes / 2 ** 20).toFixed(1)} MB${program ? ', and the .exe' : ''}`);
if (wrong.length) { console.error(wrong.map((w) => `NOT SAFE  ${w}`).join('\n')); process.exit(1); }
console.log('Everything as it should be');
