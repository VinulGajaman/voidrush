# Security

Found something unsafe? Please do not open a public issue. Use **Security → Report a vulnerability** on this page; only the maker sees it.

## How the game is protected

**The download**
- The game runs in a closed box: it can draw, play sound and use the mouse, and nothing else. It cannot read files, use the camera or microphone, download anything or open other pages.
- The `.exe` cannot be used to run other programs, and it only starts with exactly the game files it was made with.
- It never asks for administrator rights and installs nothing.

**The leaderboard**
- The game holds no password of the database. It can only ask the server four small things: take a name, use a name again, begin, send a run.
- The server checks every message: length, form, how often, and whether the distance is possible in the time played.
- Of a player it keeps the chosen name, the best run and the times. Internet addresses are never kept; a fingerprint that changes every day counts new names.

**This repository**
- Every change is searched for keys and passwords, known weaknesses in packages and mistakes in the code, and the finished game is inspected before it can be used.

## What cannot be promised

The game runs on the player's computer, so a clever cheater can send a run that never happened. The server only stops the impossible ones.
