# Weybig games

The source of the games on weybig.com, kept apart from everything else so it can be shared
(and later made public) without exposing the admin page, the waitlists, payments or any internal material.

| Folder | What it is |
|---|---|
| `pot-rush/` | Pot Rush 3D (three.js + Vite). `npm install`, `npm run dev`, `npm run build`. The build goes into the website at `public/pot-rush`. |
| `weekly-challenge/` | The Weekly Pot Challenge page (`ScouterGamePage.jsx`), a copy of the page on weybig.com/scouter/game. |
| `game-server/` | The small server behind the weekly leaderboard: `game_top`, `game_submit`, `admin_game`. Own table, own role, nothing else. |

## Game server

- Test (no AWS, no network): `cd game-server` then `node --import ./register_stub.mjs test_game_server.mjs`
- Deploy: copy `deploy_settings.example.json` to `deploy_settings.json` (never committed), fill it in, run `python deploy.py`.
- It never holds the admin password (it asks the admin server), payment keys or mail keys.
  "Tell me about Scouter" is sent to the waitlist server as a normal public sign-up.

## New games

Each new game gets its own folder here (game + page), and its server actions go in `game-server/`.
Nothing from the admin side, the waitlists, payments or business documents ever goes in this repo.

## Licence

No licence yet: you may read the code, but copying or reusing it is not allowed (all rights reserved).

## Rule for this public repo

No keys, passwords, AWS account numbers, people's data, admin code or business documents, ever.
Server settings live in `game-server/deploy_settings.json`, which is never committed.
