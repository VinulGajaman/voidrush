# Putting VOIDRUSH online

The game goes to **Cloudflare**: a Worker with static files (the game) and a D1 database (names and best runs).
Online since 25 December 2026: https://voidrush.vinul.workers.dev. To publish a newer version: `npm run web`, then `npx wrangler deploy`.

## What is ready

| Part | Where |
| --- | --- |
| The game for the browser | `npm run web` writes it to `web/` |
| The leaderboard server | `server/worker.ts` |
| The database tables | `server/schema.sql` |
| The settings for Cloudflare | `wrangler.jsonc` |
| Trying it all on this computer | `npm run web`, then `node server/local.mjs`, then open http://localhost:8790 |

## Steps (done; here for a new start)

1. Make a free Cloudflare account (the owner does this).
2. `npx wrangler login` opens the browser to sign in.
3. `npx wrangler d1 create voidrush` prints a `database_id`. Put it into `wrangler.jsonc`.
4. `npx wrangler d1 execute voidrush --remote --file server/schema.sql` makes the tables.
5. `npm run web`, then `npx wrangler deploy`. It prints the address of the game.
6. For the .exe: put that address into `ONLINE` in `src/maker.ts` and build it again (`npm run package`).
   Until then the .exe lists only the runs of its own player.

## The download for Windows

- `release/VOIDRUSH-windows.zip` (235 MB). Cloudflare takes files up to 25 MB only, so the zip goes to **GitHub Releases** or **itch.io**, and the page of the game links to it.
- Do step 6 first: without the address the download cannot reach the shared leaderboard. Then `npm run package` and zip the folder again.
- With the address it has the same leaderboard. Runs played without internet wait on the computer and are sent at a later start (tested on this computer).
- The program is not signed, so Windows may warn at the first start ("More info", then "Run anyway").

## A new version of the download

1. Raise `version` in `package.json`, push, and wait until the pipeline **Game** is green.
2. Start the pipeline **Release** with the version and the number of that run: `gh workflow run release.yml -f version=v1.0.1 -f run=<number>`. It checks the signature and prepares a draft.
3. Look at the draft under Releases and publish it. The download link on the front page always leads to the newest one.

## The trailer

- `trailer/VOIDRUSH-trailer.mp4` (1080p, 60 pictures a second) and `trailer/VOIDRUSH-trailer-small.mp4` for messages.
- Music: "Epic Trailer" by Rafael Krux, CC BY 4.0. It is named at the end of the film; name it in the text of the post too.

## What the free plan allows

- Game files: unlimited requests, no fee for traffic. Each file may be 25 MB at most (the biggest one is about 6 MB).
- Leaderboard: 100,000 requests a day. One player needs about 3 to 6 in an evening, so that is roughly 20,000 players a day.
- Database: 5 million rows read and 100,000 rows written a day. The list is asked for once a minute, not by every player.
- If the leaderboard ever reaches a limit, the game itself goes on; best runs wait on the device and are sent later.
- The next step up is the paid plan, 5 dollars a month.

## How the downloaded game reaches the leaderboard

- There is no settings file and no password in the download. The game holds one thing: the public web address of the server (`ONLINE` in `src/maker.ts`), the same one everybody opens in the browser.
- The game asks that address over an encrypted connection (https). The server looks at every question and is the only one that can touch the database. The key to the database exists only inside Cloudflare.

## If somebody cheats

- Look at the list: `npx wrangler d1 execute voidrush --remote --command "SELECT id, name, metres, datetime(ran/1000,'unixepoch') FROM players ORDER BY metres DESC LIMIT 20"`
- Take one run away: `npx wrangler d1 execute voidrush --remote --command "UPDATE players SET metres = 0 WHERE id = 123"`

## Automatic publishing (optional)

GitHub can publish every tested change by itself. Make a Cloudflare API token that may only edit Workers, put it and the account number into the GitHub environment `online` as `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and set the repository variable `LIVE` to `yes`.

## How names work

- A name belongs to one player only; `Vinul` and `vinul` are the same name. The database itself refuses a second one.
- There is no password. The game keeps a secret code; the Leaderboard page shows it, for using the name on another device.
- The server keeps the name, the best run, its style points and the times. Of the code it only keeps a fingerprint.
- Runs that are too far for the time played are refused. That stops simple cheating, not every clever one:
  the game runs on the player's computer, so nobody can prove every run.
