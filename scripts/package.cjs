// Makes release/VOIDRUSH-win32-x64/VOIDRUSH.exe from the built game.
const path = require('node:path'), fs = require('node:fs');

(async () => {
  const { packager } = await import('@electron/packager');
  const root = path.join(__dirname, '..');
  const [out] = await packager({
    dir: root,
    out: path.join(root, 'release'),
    name: 'VOIDRUSH',
    platform: 'win32',
    arch: 'x64',
    overwrite: true,
    asar: true,
    icon: path.join(root, 'public', 'favicon.ico'),
    // Everything the game needs is already bundled into dist.
    ignore: (file) => file !== '' && !/^\/(dist|electron|package\.json)(\/|$)/.test(file.replace(/\\/g, '/')),
  });
  // The game speaks one language: the browser's own 50 others would only make the download bigger.
  const words = path.join(out, 'locales'); for (const f of fs.readdirSync(words)) if (f !== 'en-US.pak') fs.unlinkSync(path.join(words, f));
  // Nobody can use the .exe to run other programs, and it only starts with exactly the game files it was made with.
  const { flipFuses, FuseVersion, FuseV1Options: F } = await import('@electron/fuses');
  await flipFuses(path.join(out, 'VOIDRUSH.exe'), {
    version: FuseVersion.V1,
    [F.RunAsNode]: false, [F.EnableNodeOptionsEnvironmentVariable]: false, [F.EnableNodeCliInspectArguments]: false, [F.GrantFileProtocolExtraPrivileges]: false,
    [F.EnableCookieEncryption]: true, [F.EnableEmbeddedAsarIntegrityValidation]: true, [F.OnlyLoadAppFromAsar]: true,
  });
  console.log(out);
})();
