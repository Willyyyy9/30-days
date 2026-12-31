# The Unwritten Atlas

**Type a word. Receive a world.**

The Unwritten Atlas turns any word into a whole fictional world, drawn as an antique atlas and
made entirely in your browser: coasts and mountains, winds and rainfall, rivers and lakes, an
invented tongue that names everything, towns and roads, peoples and realms, three hundred years
of history told as a chronicle, faiths with their creation myth, coats of arms, and its own music.
The same word always opens the same world, so a word is a place you can send to someone.

## What you can do

- **Explore the map** in seven modes (atlas, relief, temperature, rainfall, peoples, realms,
  faiths), pan and zoom, and inspect any spot; from the keyboard too.
- **Scrub through time**: drag the timeline to watch borders and faiths move across three centuries.
- **Read the chronicle**, century by century, and the gazetteer: a page for every town, realm and people.
- **Travel**: pick two towns and read a traveller's account of the way between them.
- **Compare** two worlds side by side, or visit the **world of the day** and the gallery.
- **Share**: copy a link to the exact view, save a print-quality PNG, or print the world as an atlas.
- **Listen** to the world's generated music.
- **Install it**: after one visit it works offline, since nothing needs a server.

## How it works

Everything is computed from the seed, in a Web Worker, in about a second. All randomness flows
from one seeded generator (`Rng`), and each subsystem forks its own stream, so worlds are
reproducible everywhere. The pipeline lives in `src/app/engine/` as plain TypeScript with no
Angular dependency:

| Stage | Module |
|---|---|
| Heights, climate, biomes, rivers | `terrain.ts`, `climate.ts`, `biomes.ts`, `hydrology.ts` |
| Tongue and names | `language.ts`, `naming.ts` |
| Towns, roads, peoples, realms | `settlements.ts`, `roads.ts`, `cultures.ts`, `nations.ts` |
| Three hundred years | `history.ts`, `calamities.ts`, `timeline.ts`, `annals.ts` |
| Faiths, heraldry, music | `religions.ts`, `heraldry.ts`, `music.ts` |
| Pages and features | `places.ts`, `travel.ts`, `compare.ts`, `postcard.ts`, `daily.ts` |
| Drawing | `render.ts`, `labels.ts`, `mapview.ts`, `locator.ts` |

The app (`src/app/pages/`) is Angular with standalone components and signals. A hand-written
service worker (`public/sw.js`) caches the app for offline use.

## Development

```bash
npm ci
npx ng serve            # http://localhost:4200/
npx ng test --watch=false
npx ng build
```

Pushes to `main` build and deploy to GitHub Pages through `.github/workflows/deploy.yml`.
Everything is free: no backend, no API keys, no paid services.

## About this project

The atlas was built in thirty daily sessions, from an empty Angular project to this release.
The plan, the roadmap and a journal entry for every day are in
[`.experiment/JOURNAL.md`](.experiment/JOURNAL.md).
