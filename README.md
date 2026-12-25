<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/logo.svg">
  <img src=".github/pictures/logo-dark.svg" alt="VOIDRUSH" width="420">
</picture>

A first-person parkour runner without an end. Rooftops, a supercar, a wingsuit, a forest and a rally bike, in one run, in the browser or on Windows.

![A jump between the roofs](.github/pictures/city.jpg)

| | |
| --- | --- |
| ![The supercar at night in the rain](.github/pictures/car.jpg) | ![The rally bike in the forest](.github/pictures/bike.jpg) |
| ![A wingsuit flight between towers](.github/pictures/fly.jpg) | ![A waterfall in the forest](.github/pictures/forest.jpg) |

## Play

**[Play it in the browser](https://voidrush.vinul.workers.dev)**, free and without an account. It needs a computer with a keyboard, and Chrome or Edge. The first start takes a little longer, because about 50 MB have to be loaded.

**[Download it for Windows](https://github.com/VinulGajaman/voidrush/releases/latest/download/VOIDRUSH-windows.zip)** (about 240 MB). Unpack the zip and start `VOIDRUSH.exe`; nothing is installed. The game is not signed yet, so Windows may warn you: click *More info*, then *Run anyway*.

## Start it from the code

Needs [Node.js](https://nodejs.org) 24.

| Command | What it does |
| --- | --- |
| `npm ci` | Installs what is needed |
| `npm run dev` | Starts the game in the browser while you change it |
| `npm test` | Runs all tests |
| `npm run package` | Builds the Windows game into `release/` |
| `npm run web` | Builds the small browser version into `web/` (needs Python, `pip install -r scripts/requirements.txt`, and ffmpeg) |
| `node server/local.mjs` | Tries the browser version with its leaderboard on this computer |

## What is where

| Folder | What |
| --- | --- |
| `src/` | The game: movement, world, car, bike, wingsuit, forest, picture and sound |
| `server/` | The leaderboard: a small Cloudflare Worker with a database |
| `electron/` | The window of the Windows version |
| `public/` | Finished models, surfaces and sounds |
| `blender/`, `motion/`, `sound/`, `film/`, `trailer/` | The scripts that made them |
| `tests/` | The tests |

Made with Three.js (WebGPU), Blender, TypeScript and Electron.

More: [putting it online](docs/online.md) · [security](SECURITY.md) · [credits](CREDITS.md)
