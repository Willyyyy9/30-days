# The Unwritten Atlas — Experiment Journal

## Vision

**The Unwritten Atlas** is a procedural world-builder that lives entirely in the browser.
You type any word ("salt harbour", "moth", your grandmother's name) and the atlas unfolds a
complete, coherent, *reproducible* fictional world from it: its continents and seas, climate
and biomes, rivers, peoples, their invented languages, their cities and borders, and centuries
of simulated history, all written up as an illustrated atlas you can browse, share by URL,
and print. The same word always opens the same world, so a seed becomes a place people can
send to each other.

The ambition is that every world feels *authored*: maps drawn in an antique-atlas style,
place names that sound like they belong to the same tongue, chronicles where wars and famines
have causes rooted in the geography, and an ambient soundtrack generated from the land itself.

## Constraints & architecture

- 100% client-side Angular app, deployed to GitHub Pages by the existing workflow. No backend,
  no paid APIs, no keys. Everything is computed from the seed at runtime.
- Determinism is sacred: all randomness flows from `Rng` (seeded mulberry32 + string hash),
  with `fork(label)` giving each subsystem its own stream so adding features never reshuffles
  older ones more than necessary.
- Engine (`src/app/engine/`) is pure TypeScript with no Angular dependency, so it can move to a
  Web Worker later and is unit-testable with vitest.
- Rendering on `<canvas>` (raster relief) with SVG overlays for labels/borders where crisp text
  matters.

## 30-day roadmap

| Day(s) | Milestone |
|---|---|
| 1 | **M1 Foundations**: seeded RNG, simplex noise, heightmap, shaded-relief map, seed landing page, `/world/:seed` route |
| 2 | Climate: temperature (latitude + altitude) and moisture (prevailing winds, rain shadow) fields |
| 3 | Biomes from climate (Whittaker-style table), biome-coloured map mode with legend |
| 4 | Hydrology: drainage with depression filling, rivers with flow accumulation, lakes |
| 5 | **M2 Living land**: conlang phonology generator (per-world syllable rules), naming of world, seas, mountains, rivers |
| 6 | Map interaction: pan/zoom, hover inspector (elevation, biome, region name) |
| 7 | Settlements: suitability scoring (water, fertility, coast), placement of cities/towns/villages |
| 8 | Roads & trade routes via A* over terrain cost |
| 9 | Peoples/cultures: seed cultures, spread across the land, each with its own conlang dialect |
| 10 | **M3 Inhabited world**: nations & borders (region growth from capitals), political map mode |
| 11 | Map labels: curved/placed text, collision avoidance, antique cartouche & compass rose |
| 12 | History engine I: year-by-year simulation scaffold (population, events queue) |
| 13 | History engine II: wars, alliances, border shifts driven by geography & resources |
| 14 | History engine III: disasters, plagues, migrations, founding/ruin of cities |
| 15 | **M4 Deep time**: timeline view with a scrubber that redraws borders at any year |
| 16 | Chronicle writer: grammar-based prose turning events into readable history |
| 17 | Gazetteer: page per city/nation/river with facts, history excerpts and a locator map |
| 18 | Religions/myths: pantheon generator tied to geography (sea gods for coastal peoples…) |
| 19 | Heraldry: procedural coats of arms and flags (SVG) per nation/city |
| 20 | **M5 Living culture**: culture pages, flags on map, myths in chronicle ✅ |
| 21 | Generated ambient soundtrack per world (Web Audio, scales derived from culture) |
| 22 | Performance: move generation into a Web Worker, progress UI, larger maps |
| 23 | Shareable postcards: export map/page as PNG, Open Graph-style card |
| 24 | Printable atlas: print stylesheet producing a multi-page book |
| 25 | **M6 Shareable**: "world of the day", gallery of curated seeds, compare two worlds ✅ |
| 26 | Traveller mode: pick a start and destination, generate a travelogue along the road |
| 27 | Accessibility & mobile polish, keyboard navigation, reduced motion, colour-blind palettes |
| 28 | Offline/PWA support, caching, install prompt |
| 29 | Content polish: tune generators across many seeds, fix ugly edge cases |
| 30 | **M7 Release**: landing page story, about page, final QA, retrospective in journal ✅ |

---

## Day 1 — 2026-12-02

**Done**
- Invented the project and wrote the vision, architecture and 30-day roadmap above.
- Replaced the Angular placeholder with the atlas shell: masthead, parchment theme
  (Cormorant Garamond + Inter), lazy-loaded routes `''` (home) and `world/:seed`, using
  router component input binding.
- Engine: `rng.ts` (cyrb53 hash, mulberry32, `fork`), `noise.ts` (seeded 2D simplex + fBm),
  `terrain.ts` (domain-warped fBm heightmap with randomised edge falloff and sea level;
  stats: land ratio, peak, landmass count via flood fill), `render.ts` (hypsometric colour ramp,
  NW hillshade, inked coastline), `world.ts` (`generateWorld(seed)` single entry point,
  seed normalisation).
- Home page with seed input, "surprise me", and suggested seeds. World page renders the relief
  map plus quick facts.
- Tests: 10 vitest specs (determinism, seed sensitivity, bounds, land/sea presence, masthead).

**Decisions**
- Seeds are normalised (trim, lowercase, collapse spaces) so "Salt Harbour" and "salt harbour"
  are the same world.
- Map resolution 480×320 for now; upscaled by CSS. Will revisit with the Web Worker on Day 22.
- World name is a title-cased seed placeholder until the conlang generator (Day 5).

**Milestones**: ✅ M1 Foundations reached.

**Next (Day 2)**: climate model: temperature from latitude/altitude, moisture from prevailing
winds with rain shadows; add a map-mode switcher (relief / temperature / moisture).

## Day 2 — 2026-12-03

**Done**
- New `engine/climate.ts`, wired into `generateWorld` via its own RNG fork (`climate`), so
  terrain from Day 1 is unchanged for every seed.
  - Each world is a slice of a planet: a seeded latitude band (22–48° tall, centred
    anywhere between 55°S and 55°N).
  - **Temperature**: cosine latitude profile, altitude lapse (~6.4 °C/km), light noise; seas
    moderated toward 4–28 °C.
  - **Prevailing wind** from Earth-like bands (trade winds from the east in the tropics,
    westerlies at mid latitudes, polar easterlies) with a seeded veer.
  - **Rainfall** by advecting humid air downwind across the map (cells processed in order of
    projection on the wind vector, bilinear upwind sampling): air recharges over sea, drops
    rain over land, heavily where it is forced uphill (measured on a smoothed surface), so
    windward coasts are wet and lee sides sit in rain shadow. 92nd-percentile normalisation,
    blur, plus a regional noise term for storm-track variety.
  - `climateStats`: mean/min/max land temperature, mean moisture.
- Map mode switcher on the world page: Relief / Temperature / Rainfall, with thematic colour
  ramps and soft relief shading, latitude labels on the map corners, a wind arrow, and
  legends. New facts: latitudes, mean temperature, range, prevailing wind.
- Tests: +2 specs (reproducibility, mountains colder than lowlands in the same row, moisture
  bounds, wind naming). 12/12 passing; build green.

**Decisions**
- Tuned rainfall twice after visual checks: the first pass dried out within a few cells of
  the coast. Lift now uses a blurred heightmap and a lower base rate.
- Thematic modes keep the sea in the relief palette (tinted for temperature) so coastlines
  stay readable.

**Milestones**: none new (M1 reached Day 1).

**Next (Day 3)**: biomes from temperature × moisture (Whittaker-style), a biome map mode with
legend, and make biome colouring the default "atlas" look.

## Day 3 — 2026-12-04

**Done**
- New `engine/biomes.ts`: 13 land biomes plus open sea (glacier, tundra, cold steppe, boreal
  forest, desert, grassland, scrub & heath, temperate forest, temperate rainforest, savanna,
  tropical seasonal forest, tropical rainforest, alpine rock), each with an antique-atlas colour.
  Whittaker-style `classifyBiome(temp, moisture, altitude)` with altitude overrides above the
  tree line. `generateBiomes` produces a per-cell biome map and land-area shares (entries under
  0.5% are hidden).
- New default **Atlas** map mode (`paintBiomes`): biome colours with relief shading, depth-tinted
  sea with pale shallows, inked coastline. Mode switcher is now Atlas / Relief / Temperature /
  Rainfall.
- "Lands & biomes" legend under the map (swatch, name, % of land) and a "Dominant land" fact.
- Tests: +2 specs (classification extremes; land/sea biome consistency and shares). 14/14
  passing, build green; checked three seeds visually with Playwright.

**Decisions**
- Biomes are derived, not random: no new RNG fork, so they follow climate tuning automatically.
- Tropical worlds currently skew dry (savanna/desert). Accepted for now; will retune moisture
  once rivers and lakes exist (Day 4) since water bodies should add local humidity.

**Milestones**: none new.

**Next (Day 4)**: hydrology: depression filling (priority-flood), flow directions and
accumulation, rivers drawn as tapering lines on the atlas, lakes in filled basins.

## Day 4 — 2026-12-05

**Done**
- New `engine/hydrology.ts`:
  - **Priority-flood** from every sea and map-edge cell (binary min-heap, 8-neighbour), with
    an epsilon gradient across flats. Each land cell drains to the cell that flooded it, so
    every drop reaches the sea and there are no dead-end pits.
  - **Lakes** where the filled surface sits >0.014 above the ground, pruning basins under
    24 cells.
  - **Flow accumulation** weighted by rainfall (0.15 + moisture²), processed in reverse flood
    order.
  - **Rivers**: cells over a discharge threshold (map area / 3500) traced from sources to the
    sea, a lake or a confluence; Chaikin-smoothed polylines with per-point discharge.
  - Distance-to-mouth field for the "longest river" figure.
- Rendering: the map canvas now renders at 2× map resolution. The raster layer is painted at
  map resolution on an offscreen canvas and upscaled smoothly; rivers are drawn on top as
  tapering vector strokes (width ∝ log discharge). Lakes are painted in atlas and relief
  modes; rivers are hidden on the temperature map and faded on rainfall.
- New facts: river mouths, lakes, longest river (km, at 5 km per cell).
- Tests: +3 specs (every land cell drains to sea/edge, flow monotonic downstream and
  reproducible, Chaikin endpoints). 17/17 passing, build green.

**Decisions**
- First pass produced hundreds of puddle lakes and almost invisible rivers; retuned lake depth,
  minimum lake size and river threshold after a visual check across seeds (now roughly 35–80
  river segments and 4–20 lakes per world).
- The 2× canvas is groundwork for labels (Day 11) and pan/zoom (Day 6).
- Generation takes about 1 s on the main thread; fine for now, Web Worker planned for Day 22.

**Milestones**: none new (M2 "Living land" due Day 5).

**Next (Day 5)**: conlang phonology generator: per-world sound inventory and syllable rules,
then name the world, seas, mountain ranges, rivers and lakes. Completes M2.

## Day 5 — 2026-12-06

**Done**
- New `engine/language.ts`: a per-world constructed language. Each world picks a consonant
  inventory, vowel set, codas, syllable shapes, characteristic endings, a compound joiner
  (none, apostrophe or hyphen) and modifier order, then builds a 14-morpheme lexicon (land,
  sea, river, lake, mountain, island, bay, great, old, north, south, white, red, deep) and a
  name for the tongue itself. `placeName` compounds fresh roots with morphemes and
  descriptors; `tidy` collapses tripled letters and breaks up harsh consonant clusters;
  `Namer` guarantees unique names.
- New `engine/naming.ts`: names the world, its ocean (deepest water away from the edges),
  up to 6 landmasses (continent vs island by relative size), the 4 highest well-separated
  peaks, the 6 largest rivers by mouth discharge, and the 4 largest lakes, each with a label
  anchor.
- **The world's name now comes from its own language** (seed shown underneath with the
  tongue's name), replacing the title-cased seed placeholder.
- Map labels (`drawLabels`): engraved-style canvas text by feature class (spaced capitals for
  continents and seas, italics for waters, peak triangles), with a halo and simple
  overlap rejection. A "names" toggle hides them.
- Gazetteer section: Seas & lands, Heights, Waters (with areas in km² and peak heights), and
  "Words of <tongue>" showing the lexicon.
- Tests: +3 specs (language reproducible with full lexicon, capitalised bounded names,
  world features named distinctly). 20/20 passing, build green.

**Decisions**
- Naming uses its own RNG forks (`naming` → `language`, `names`), so terrain/climate are
  untouched for existing seeds; only the displayed world name changed.
- Label placement is deliberately simple; proper curved labels and collision handling remain
  Day 11.

**Milestones**: ✅ M2 Living land reached (terrain, climate, biomes, rivers, lakes, named
features in a world-specific language).

**Next (Day 6)**: map interaction: pan and zoom (wheel/pinch/drag) and a hover inspector
showing elevation, temperature, rainfall, biome and the nearest named feature.

## Day 6 — 2026-12-07

**Done**
- **Pan & zoom** on the world map: mouse-wheel zoom anchored on the cursor (1×–6×), drag to
  pan, two-finger pinch zoom on touch, and on-map + / − / reset buttons. Implemented with a
  CSS transform on the map canvas inside an overflow-hidden viewport; pan is clamped so the
  map always fills the frame. A new world resets the view.
- Map now renders at 3× cell resolution (1440×960 canvas) so rivers and labels stay crisp when
  zoomed.
- **Hover inspector** (new `engine/inspect.ts`): biome (or open sea / lake), elevation or sea
  depth, temperature, rainfall, a "river" tag on river cells, and the nearest named feature
  with distance and compass direction ("220 km west to *Shoush*"). Clicking or tapping pins
  the card (with a close button), which makes it usable on phones.
- Peak triangles are now always drawn even when their name label is crowded out, so the
  inspector never points at an invisible mountain.
- Tests: +2 specs (inspector sea/land/out-of-bounds, pan clamping). 22/22 passing, build
  green; zoom, drag, hover and pin verified in Playwright.

**Decisions**
- CSS transform rather than redrawing the canvas per frame: zero-cost panning, and the 3×
  render keeps detail up to roughly 3× zoom. Re-rendering a zoomed window at full detail can
  come with the Web Worker (Day 22) if needed.
- Sea depth uses a 6000 m scale, land elevation the existing 9000 m scale.

**Milestones**: none new.

**Next (Day 7)**: settlements: score habitability (fresh water, river mouths, coast, fertile
biomes, flat ground, temperate climate), place cities/towns/villages with spacing, name
them in the world's tongue, draw them on the map and list them in the gazetteer.

## Day 7 — 2026-12-08

**Done**
- New `engine/settlements.ts`:
  - **Habitability** per cell: biome fertility table × flatness × climatic comfort (peaks at
    15 °C) × altitude penalty × water access (rivers scaled by discharge, coast, lake shores,
    and a big bonus for river mouths).
  - **Placement**: greedy best-site selection with seeded jitter. Up to 8 cities, 22 towns and
    60 villages, each rank with its own minimum spacing (30 / 15 / 8 cells) and a minimum
    quality cut-off for cities and towns.
  - Each settlement gets a population, port / river flags, a site description (river mouth,
    harbour, river crossing, inland) and a unique name in the world's tongue (`Namer.reserve`
    avoids clashing with feature names).
- Map: settlement markers (walled square for cities, the largest in red; ringed dot for towns;
  dot for villages) in Atlas and Relief modes, with city/town names right of their markers
  in the label pass (cities placed before peaks, towns after lakes).
- Gazetteer gains "Cities & towns" (population, site, ★ for the largest city); facts gain
  settlement counts and total population.
- Tests: +1 spec (reproducible, on dry land, city spacing, unique names). 23/23 passing,
  build green.

**Decisions**
- Biomes are now computed before settlements in `generateWorld` (same results, just
  reordered). Settlements use their own RNG fork.
- Villages stay unlabelled to keep the map legible.

**Milestones**: none new.

**Next (Day 8)**: roads and trade routes: A* over a terrain cost grid (slope, rivers to
ford, biome difficulty), connecting cities and towns into a network with shared road
segments, plus sea lanes between ports.

## Day 8 — 2026-12-09

**Done**
- New `engine/roads.ts`:
  - **Travel cost grid**: slope, altitude, biome difficulty (glacier, alpine rock, jungle,
    desert…), a penalty for fording rivers; sea and lakes impassable.
  - Generic **A\*** (8-connected, octile heuristic, binary heap now exported from hydrology).
  - **Road network**: cities and towns in population order each link to the nearest already
    connected place on the same landmass (a spanning tree), plus extra city-to-city links
    under 85 cells for a web. Cells already on a road cost 0.35, so later routes merge into
    shared trunk roads naturally.
  - **Tracks** from villages to the nearest town/city within 45 cells.
  - **Sea lanes**: each landmass's chief port links by A\* over water to the nearest port on
    another landmass in the same sea.
- Rendering (`drawRoads`): solid red-brown roads, dotted tracks, pale dashed sea lanes, under
  the settlement markers in Atlas and Relief modes.
- Inspector shows a "road" tag; facts show total road km and sea-lane km.
- Tests: +2 specs (A\* straight path & wall avoidance; roads exist and stay on land). 25/25
  passing, build green.

**Decisions**
- Load time per world rose to ~2–3 s on the main thread because of ~100 A\* searches. Accepted
  for now; the Web Worker (Day 22) will move generation off the UI thread, and a progress
  indicator should come with it. Consider moving the worker earlier if it starts to hurt.

**Milestones**: none new.

**Next (Day 9)**: peoples & cultures: seed a few cultures at major cities, spread them over
land by travel cost, give each a dialect derived from the world language (sound shifts),
and name settlements in their local culture's dialect.

## Day 9 — 2026-12-10

**Done**
- New `engine/cultures.ts`, **peoples & dialects**:
  - 3–6 culture hearths at the largest cities, at least 70 cells apart.
  - Cultures spread from their hearths by multi-source Dijkstra over the road travel-cost
    grid, each with a seeded vigour, crossing seas at a steep cost so islands can be settled.
    Very remote land stays unsettled.
  - Each culture speaks a **dialect of the world tongue**: 2–4 regular sound changes drawn
    from a pool of 20 (k → ch before e/i, intervocalic voicing, r → l, vowel shifts,
    prothetic a-, final -a…) applied to the whole lexicon. Settlements are renamed in their
    local dialect, so neighbouring towns share a "family" sound and distant ones diverge.
  - A way of life from the hearth's setting (seafarers, herders, forest people, highland
    folk, desert nomads, river farmers, farmers), plus land share, settlement count and
    population per culture.
- New **Peoples** map mode: culture colours over relief with dotted frontiers, roads and
  settlements on top, and a "Peoples of …" panel with sample words and each dialect's sound
  changes. The gazetteer lists each city or town's culture.
- **Performance fix**: the first culture spread took 37 s on a small map. Storing distances in
  Float32 rounded them up, so `nd < dist[j]` kept succeeding and re-pushing cells (145M heap
  pushes). Fixed with Float64 distances plus a finalised-cell check. Applied the same Float64
  fix to A\* in roads: whole-world generation is now ~1.3–1.5 s, down from ~2.5–3 s.
- Tests: +2 specs (sound-shift application; hearths own their culture, reproducible, unique
  settlement names). 27/27 passing in 1.5 s, build green.

**Decisions**
- Feature names (seas, rivers, peaks) stay in the old common tongue as "ancient" names;
  only settlements take dialect names. That leaves a nice hook for history: renamings when
  peoples conquer each other.

**Milestones**: none new (M3 "Inhabited world" due Day 10).

**Next (Day 10)**: nations: grow states from capitals (cultures as a strong bias), political
map mode with borders and capitals, nation names and a government type each. Completes M3.

## Day 10 — 2026-12-11

**Done**
- New `engine/nations.ts`, **realms**:
  - Capitals are every city, plus the chief town of any landmass without a city (island
    realms).
  - Territory grows from capitals by weighted multi-source Dijkstra: travel cost ÷ capital
    strength (√population × seeded might), seas cost 28 per cell, and lands of another
    people cost ×2.4, so borders settle on mountains, straits and cultural frontiers. A reach
    limit leaves remote land unclaimed.
  - Each realm gets a name and adjective built from its capital in the ruling people's
    dialect, and a government chosen by its people's way of life and size (Empire / High
    Kingdom for realms over 30% of the land; Khanate and Horde for herders, Thalassocracy and
    Free Port for seafarers, Clanholds for highlanders, League, Confederacy, Theocracy,
    Republic, Principality, Duchy, Kingdom…). Styled "Kingdom of X" or "The Xian Republic".
  - Settlements record their realm and whether they are its capital; capitals get the red
    marker.
- New **Realms** map mode: flat political colours (golden-ratio hues), dotted red borders,
  inked coasts, pale sea, realm names in large italic capitals at each territory's centre,
  roads, settlements and water labels on top. "Realms of …" panel with capital, area,
  population and ruling people. The inspector shows the realm under the cursor; facts
  show the realm count. Corner overlays switch to dark ink over the pale political sea.
- Tests: +2 specs (each capital inside its own realm, government in the full name, no realm
  at sea; colour validity). 29/29 passing, build green.

**Decisions**
- Realms are seeded from all cities rather than a random subset: 8–12 states per world reads
  well on the map and gives the history engine plenty of actors.

**Milestones**: ✅ M3 Inhabited world reached (settlements, roads, peoples with dialects,
realms with borders and capitals).

**Next (Day 11)**: map label quality: curved labels along rivers, realm names fitted to
their territory, smarter collision handling (try several positions before dropping a
label), an antique cartouche with the world's name and a compass rose.

## Day 11 — 2026-12-12

**Done**
- New `engine/labels.ts` replacing the old one-pass label drawer:
  - **Candidate placement**: settlements try right, left, above, below their marker; peaks
    below, right, left, above; area labels try their anchor and four nudges. A label is
    dropped only if every candidate collides or leaves the canvas.
  - **Reserved boxes**: settlement and peak markers, the cartouche and the compass rose are
    never covered by text.
  - **Curved river names**: rivers now carry their course (`NamedFeature.path`); names are
    laid letter by letter along it (read left to right, offset off the water line), trying
    five stretches of the river and rejecting hairpins, upside-down runs and collisions.
  - Letter-spaced capitals via `ctx.letterSpacing` for continents, seas and realms.
- **Cartouche**: double-ruled parchment frame with corner studs, the world's name, "being a
  true map of the lands of the … tongue", and a chequered scale bar with a round distance.
- **Compass rose**: eight-point star with a red north point.
- Both go in the two most seaward of the bottom-left, bottom-right and top-left corners
  (top-right is kept for the wind arrow), and appear on every map mode except the climate
  ones.
- Tests unchanged (29/29); build green; checked two seeds visually.

**Decisions**
- Labels and decorations are drawn on the canvas, not as HTML, so the planned PNG export
  (Day 23) captures the finished map.
- Realm names are still placed at their territory centre rather than fitted to its shape.
  That is enough for now; revisit during polish (Day 29) if needed.
- Large continent labels sometimes lose out to crowded city labels; a placement pass that
  tries smaller sizes is a polish item.

**Milestones**: none new.

**Next (Day 12)**: history engine I: a year-by-year simulation scaffold. A world calendar,
realm state (population, wealth, army, stability, relations), an event queue and a
deterministic yearly tick, with founding events recorded as the start of a chronicle.

## Day 12 — 2026-12-13

**Done**
- New `engine/history.ts`, the **history engine scaffold**:
  - A 300-year simulation in a named calendar era ("the Myzhezheand Reckoning", after the
    largest realm).
  - Per-realm state: population (towns × 3 for the countryside), wealth (ports and
    settlements), army, stability, and a list of rulers.
  - **Neighbour graph**: realms that share a land border or are joined by a sea lane.
    Starting relations are warmer between realms of the same people.
  - An **event queue** (year-keyed, stable order) so systems can schedule consequences in
    later years. Rulers use it now: each crowning schedules the next succession; disputed
    successions (likelier when unstable) cost stability.
  - Rulers get dialect names (world-tongue roots through the ruling people's sound
    changes) and epithets ("the Unready", "Twice-Crowned"…).
  - Yearly tick: growth tied to stability, wealth drift, army tracking population,
    mean-reverting stability with noise; golden ages and unrest with cooldowns; relations
    drift between neighbours, with treaty / rivalry events and hysteresis (first version
    logged the same treaty three times in eight years).
  - Snapshots of each realm every 10 years for the timeline and charts to come.
- `generateWorld` now builds the world and then runs `simulateHistory` on it.
- **Chronicle** section on the world page: era line, events grouped by century in
  collapsible sections, colour-coded by kind. The realms panel shows each realm's
  reigning ruler.
- Tests: +1 spec (reproducible, ordered, one founding per realm, snapshot count, multiple
  rulers, stability bounds). 30/30 passing, build green.

**Decisions**
- Event text is plain factual lines for now; Day 16's chronicle writer will turn events into
  varied prose. Events keep structured realm ids so that's possible.
- Territory is still static; wars and border shifts arrive tomorrow.

**Milestones**: none new.

**Next (Day 13)**: history engine II: wars (declared by enemies with an army edge or by
opportunists against unstable neighbours), battles and sieges at border towns, peace
treaties, conquest of settlements that changes realm territory, and annexation or
collapse of beaten realms.

## Day 13 — 2026-12-14

**Done**
- New `engine/districts.ts`: every claimed land cell belongs to the nearest settlement of its
  founding realm (BFS over land within the realm), and districts that touch or share a
  sea lane are adjacent. **Districts are what change hands in war**, so borders move in
  believable chunks and realm adjacency can be recomputed each year from ownership.
- **Wars** in the history engine:
  - Declaration chance grows with hostility × army edge, a foreign ruling people, and an
    unstable neighbour (opportunism). A realm fights one war at a time. Wars get names
    ("the Border War of Kailior", "the Kungia–Elaengand War").
  - Yearly campaigns: defenders get a home bonus, stability acts as morale, both sides bleed
    armies. An attacker victory **besieges and takes** the defender's district nearest the
    attacker's lands, moving its people too; the capital falls last.
  - Taking the capital **annexes** the realm: all its remaining districts pass over, it is
    marked fallen with its fate, and its rulers stop succeeding.
  - Peace through exhaustion, time or chance, with terms listing ceded places.
  - Conquerors of another people sometimes **rename** a captured town in their own dialect.
- History output adds wars, conquests, districts, initial and final ownership, final
  territory with areas and label anchors, and `territoryAt(year)` to replay borders at any
  year (groundwork for the timeline scrubber on Day 15).
- The Realms map, inspector and realms panel now show the world **after** its history:
  surviving realms with current area and population, plus a "Fallen realms" list with
  each one's fate. New facts: realms surviving / founded, and number of wars.
- Area labels (realms, continents) try more positions before being dropped.
- Tests: +1 spec (replaying conquests reproduces the final territory; year 0 equals the
  founding map; fallen realms hold no land; nobody fights itself). Nations spec updated for
  fallen capitals. 31/31 passing, build green.

**Decisions**
- First tuning only required "enemy" standing to declare war, which almost never happened
  (0 wars in 300 years for one seed). Switched to a continuous hazard. Now 6–15 wars and
  1–4 annexations per world over 300 years, which reads like real history.
- Governments don't yet change when a principality swallows half the world; titles and
  revolutions are a good fit for tomorrow.

**Milestones**: none new.

**Next (Day 14)**: history engine III: plagues and famines (spreading along roads),
natural disasters tied to terrain (eruptions near peaks, floods on rivers, storms on
coasts), migrations, founding of new towns and ruin of old ones, revolutions and
change of government titles.

## Day 14 — 2026-12-15

**Done (history engine III: the world fights back)**
- New `engine/calamities.ts`, ticked every simulated year inside the history loop:
  - **Plagues** come ashore at ports, travel the road and sea-lane graph, linger, kill 12–35% where they strike, then burn out (logged with a toll) and leave survivors migrating.
  - **Famines** weigh dryness, crowding and instability; they kill and push people towards neighbouring towns.
  - **Disasters**: eruptions near named peaks, river floods, coastal storms.
  - **Ruins**: a non-capital town that falls below 30% of its starting people is abandoned and drawn as a broken cross.
  - **Foundations**: stable realms found new villages on the best free land in their own territory, named in the local dialect.
  - **Revolutions & proclamations**: collapsing stability can overthrow a government (new title via `pickGovernment`); a realm holding a third of the land proclaims an empire. Realm titles are now mutable history state.
- Settlement populations now evolve yearly (growth by realm fortune, losses to calamity), and the final population is what the gazetteer shows.
- UI: facts panel counts calamities and rise & fall; chronicle colours for every new event kind; gazetteer marks ruins.
- Test: "calamities & society" spec over four seeds. 32/32 tests pass, build green.

**Decisions**
- Kept probabilities low so a 300-year chronicle has a handful of calamities, not a catalogue: famine ≈0.1–0.3%/town/yr with a 30-year cooldown, eruption 0.12%/peak/yr with modest tolls, foundations every 5 years only for stable realms.
- War targets exclude newly founded villages so new settlements are not instantly traded.

**Next (Day 15)**: Timeline scrubber: a year slider that redraws borders, settlements (founded/ruined) and the chronicle up to that year using `territoryAt`. This completes **M4**.

## Day 15 — 2026-12-16

**Done (timeline scrubber) — MILESTONE M4 REACHED: a living history you can watch.**
- New `engine/timeline.ts` with `worldAt(world, year)`: replays conquests to rebuild borders, shows settlements only once founded and as ruins only after they fell, recomputes capitals, realm areas, label anchors (owned cell nearest the centroid) and the most recent events up to that year.
- Realm snapshots (every 10 years) now record the realm's title, so revolutions and imperial proclamations show under the right name at the right time.
- Realms view gets a timeline bar: play/pause (2 years per tick, about 14 s for the full 300 years), ten-year steps, a year slider and the era name. While scrubbing, the map redraws borders, markers and realm names for that year, a live strip shows the latest events, the realm panel lists realms as they stood (with area and population of the time), and future entries fade in the chronicle.
- Test: timeline spec (end-of-chronicle reconstruction equals the final state; year 0 has no foundations or ruins; label anchors sit inside their realm; capitals are real capitals). 33/33 tests pass, build green. Checked visually at years 0, 120 and 300 and while playing; no console errors.

**Decisions**
- Kept the scrubber in the Realms view only; other modes always show the end of the chronicle so the atlas stays a single coherent picture.
- Reconstruct on demand rather than storing per-year territories: one `worldAt` is a few hundred thousand cell visits, fast enough for smooth playback.

**Next (Day 16)**: Chronicle prose writer: turn the event log into readable annals, with sentence variety, linked reigns and per-realm histories.

## Day 16 — 2026-12-17

**Done (chronicle prose writer)**
- New `engine/annals.ts`: `writeAnnals(world)` turns the event log into readable annals. Each century becomes a chapter with an italic summary of what defined it (the realm that rose, how warlike it was, which realms fell, plague and hunger, revolutions, golden ages, or "a quiet age") and flowing paragraphs. Sentences are linked by varied time phrases ("The following year", "Three years later", "Meanwhile", "By 120") that never repeat back to back; paragraphs break on long silences.
- Editing for readability: the founding is told as one opening paragraph naming every realm; successions and unrest are kept only for the three great realms; a siege that ends in annexation is told once; a renaming right after a conquest folds into the conquest's sentence; a few event kinds get alternative phrasings.
- Realm biographies: founding, number of rulers and the longest reign, wars with towns won and lost, golden ages, revolutions and proclamations, and either today's extent and ruler or the realm's fate. Shown as an "its history" fold-out under every living and fallen realm.
- Chronicle section now has Annals (default, with drop caps) and Ledger (the previous event list) tabs; paragraphs after the scrubbed year fade like ledger entries.
- Grammar fixes in source events: "after a single year", "with no change of borders" joined by a comma, lists with "and", "the Kingdom of X" mid-sentence via new `engine/words.ts` helpers, and fates now name the conqueror by its title at the time (e.g. an empire, not its founding principality).
- Test: annals spec (deterministic, one chapter per century, well-formed sentences, paragraph year ranges inside their chapter, a biography per realm). 34/34 tests pass, build green; checked in the browser with no console errors.

**Decisions**
- Prose is assembled from the factual lines rather than written from scratch per kind, so every future event kind reads acceptably without extra work; flavour comes from linking, folding and selective omission.

**Next (Day 17)**: Gazetteer pages: a page per settlement and realm (`/world/:seed/place/:id`) with its story, population over time, rulers and nearby features.

## Day 17 — 2026-12-18

**Fixed first**: the Day 16 CI run deployed fine but the screenshot job failed installing Playwright's system packages (a third-party apt source on the runner returned 403). The install step now retries without that source and falls back to a browser-only install.

**Done (gazetteer pages)**
- New routes `/world/:seed/place/:id` and `/world/:seed/realm/:id`, lazy-loaded. A root `WorldStore` caches the last three generated worlds, so moving between the atlas and its pages is instant.
- History now takes a census of every settlement every ten years (`history.censuses`).
- New `engine/places.ts`: `describePlace` (intro prose with site, land, height, founding, former names traced back through renamings, ruler, times it changed hands, past peak; owners over time; every chronicle line that mentions it under any of its names; nearest named features with distance and direction; nearest neighbours) and `describeRealm` (biography, rulers with reigns, wars with enemy and outcome from the realm's side, towns held, events, population/army/wealth series).
- New `engine/locator.ts`: a close-up atlas map centred on a place (cached full-resolution biome raster, rivers, roads, markers, names, a ring on the focus), and a realm map showing the realm's lands in colour against parchment (its last lands for fallen realms).
- New `ui/sparkline.ts`: small SVG line chart, each series on its own scale with its peak in the caption.
- Place and realm pages with a two-column layout that stacks on phones; links from the atlas's realm list, fallen realms and town gazetteer, and between places, realms and enemies.
- Render helpers accept separate marker/line sizes so close-ups do not draw giant symbols. Inspector shows a realm's current title.
- Test: gazetteer spec over every settlement and realm of a world. 35/35 tests pass, build green; checked place, realm and direct deep-link loads plus phone width (no horizontal scroll), no console errors.

**Next (Day 18)**: Religions and myths: faiths that rise from cultures, spread along roads, schism, with a creation myth written from the world's own geography.

## Day 18 — 2026-12-19

**Done (religions and myths)**
- New `engine/religions.ts`, run after the political history with its own random stream:
  - **Ancestral faiths**, one per people, each with a god named in the people's dialect, an epithet suited to their way of life (seafarers' Lord of the Deep, herders' Wind Shepherd, highland Sky Father...), a holy site chosen from nearby named features (peaks for highlanders, rivers for river farmers, seas for seafarers), three tenets (always a pilgrimage to the holy site) and a short myth.
  - **Prophets**: one or two prophetic faiths rise in great cities between years 40 and 230, carried by first disciples to neighbouring towns, with zeal that burns hottest in the first decades.
  - **Schisms**: after year 100 a faith that spans realms can lose one whose capital holds it; the breakaway church takes that realm's towns.
  - **Spread** every decade along roads and sea lanes, weighted by census population and zeal, with the realm's state faith (the capital's faith) pulling its towns and capitals resisting change. Realms "embrace" new faiths, and extinct faiths are noted. All of it lands in the chronicle and annals (century summaries mention prophets and schisms).
  - **Creation myth**: one of three story shapes told by the most widespread faith, built from the world's own largest sea, highest peak, longest river and greatest landmass.
- UI: new Faiths map mode (lands coloured by the faith of each district), a faiths panel (share, places, founder, deity, holy site, parent church, state faith of which realms, beliefs and myth fold-out, extinct faiths struck through), the creation myth as a quotation at the head of the chronicle, faith colours in the ledger, faith in place intros and state faith on realm pages.
- `paintNations` now takes any per-cell colouring, reused for faiths.
- Test: religions spec over three seeds. 36/36 tests pass, build green; checked in the browser with no console errors. Generation stays around one second.

**Decisions**
- Faiths simulate on the decade censuses rather than inside the yearly political loop, so they never change the political history already generated for a seed.

**Next (Day 19)**: Heraldry: a procedural coat of arms for every realm (tinctures, divisions, charges drawn from its land and faith) shown on realm pages, the realm list and the map.

## Day 19 — 2026-12-20

**Done (heraldry)**
- New `engine/heraldry.ts`: a coat of arms for every realm, seeded per realm and drawn from its people's way of life (lymphads and fish for seafarers, mounts and towers for highlanders, garbs for farmers, trees for forest peoples, suns and crescents for nomads, horseshoes for herders) with crowns for kingdoms, empires, principalities and duchies.
- Three designs: a single charge on a plain field; a divided field (per pale, per fess, per bend, quarterly) with the charge counterchanged; or an ordinary (chevron, fess, cross, saltire, bend, pale), chevrons and fesses often between three small charges. The rule of tincture always holds (metal on colour or colour on metal), no two realms share a blazon, and each coat gets a proper blazon, e.g. "Per pale Azure and Or, a tower counterchanged".
- One layer model (`armsLayers`: field, division, ordinary, charges with clip paths for counterchanging) feeds both renderers: an SVG component (`ui/arms.ts`, unique clip ids, soft shading, inked outline) and `drawArmsCanvas` with Path2D.
- Shown on the realm list and fallen realms (underlined in the realm's map colour), large on realm pages with the blazon under the title, small beside the realm on place pages, and on the Realms map above the names of great realms (their boxes are reserved so labels avoid them).
- Test: heraldry spec over four seeds (distinct blazons, rule of tincture, blazon matches design, valid paths). 37/37 tests pass, build green; checked in the browser with no console errors.

**Next (Day 20)**: Milestone M5: a polish pass over everything since M4 (faiths on the timeline, consistency of names and titles across pages, mobile layout of the new panels, performance check), then mark M5.

## Day 20 — 2026-12-21

**Done (people pages and polish) — MILESTONE M5 REACHED: living culture.** With culture pages today, M5's three parts are all in: culture pages, flags on the map (the heraldry of Day 19) and myths in the chronicle (the creation myth of Day 18).
- New route `/world/:seed/people/:id` and `describePeople`: an intro (way of life, tongue, share of the land, places and people, hearth, realms ruled or lost, the faith most now follow against their ancestral one, how often they renamed conquered places), their tongue beside the common tongue word by word with sound-shifted words highlighted, the realms they rule with arms, the faiths of their towns, the renamings they made, a map of their lands and a list of their places.
- Links everywhere: Peoples panel names, "ruled by the …" on the realm list and realm pages, and new People and Faith facts on place pages.
- The timeline bar now also works in Faiths mode: scrubbing redraws faith territories from the decade records and settlements as they stood.
- Performance: annals are cached per world (realm pages used to rewrite the whole annals each time). A world is ready in under a second in the browser and moving to a gazetteer page takes about 0.2 s.
- `drawRealmMap` generalised to highlight any owner map (realms or peoples).
- Checked every page at phone width (390 px): no horizontal scroll. Test: people spec. 38/38 tests pass, build green, no console errors.

**Next (Day 21)**: Soundtrack: a generative ambient score per world with the Web Audio API (scale and mode from the world's climate and its tongue's sounds, instruments by map mode), muted by default with a single toggle.

## Day 21 — 2026-12-22

**Done (soundtrack)**
- New `engine/music.ts` (pure, tested): `composeScore(world)` picks a mode from the land's warmth (lydian, mixolydian or pentatonic for hot worlds, ionian/dorian for temperate, aeolian, phrygian or minor pentatonic for cold, double harmonic or phrygian where desert dominates), a key from the seed, tempo and note density from rainfall, a four-bar chord progression, and a motif from the vowels of the world's name (consonant clusters lengthen notes). `melody()` is an endless generator that plays the motif, then varies it bar by bar (transposed to the chord, reversed, ornamented) with rests and breaths.
- New `ui/soundtrack.ts` service on the Web Audio API: a detuned drone (root, fifth and sub-octave through a slowly breathing low-pass) that glides with the progression, a lead voice scheduled with the standard look-ahead timer, and a warm feedback-delay echo. The lead's timbre follows the map mode: harp for the atlas, bells for Faiths, a vibrato flute for Peoples, and a soft frame drum joins in the Realms view.
- Muted by default: a "♪ music" pill in the map toolbar starts it with a fade-in (and says the key, mode and tempo); it fades out on toggle and stops when leaving the world.
- Test: music spec (deterministic, valid mode, tempo range, motif, melody notes in range). 39/39 tests pass, build green; checked in headless Chromium that voices are created when on and none after stopping, no console errors.

**Next (Day 22)**: Web Worker: move world generation off the main thread with a progress indicator, so the page stays responsive while a world is born.

## Day 22 — 2026-12-23

**Done (Web Worker)**
- World generation now runs in a module Web Worker (`engine/world.worker.ts`, built through `webWorkerTsConfig`). The world comes back by structured clone in about 10 ms; I checked first that the whole `World` is plain data (typed arrays, arrays, objects, RegExps) and that every page function works the same on a clone.
- `generateWorld` takes an optional stage reporter; ten weighted stages ("raising the land", "turning the winds", "running the rivers", … "writing three hundred years", "kindling the faiths") drive a progress overlay with the seed, the stage and a bar.
- `WorldStore` rewritten around `load(seed): Promise<World>`: de-duplicates concurrent requests, caches the last three worlds, exposes the world being born as a signal, and falls back to the main thread (lazy-loading the engine) if workers are missing or the worker fails.
- Routes now resolve their world before activating: every world, place, realm and people page receives `world` as a router-bound input, so components stay synchronous and deep links work the same as in-app navigation.
- The engine left the initial bundle: main dropped from 317 kB to 253 kB, with the engine in the worker chunk (and a lazy chunk for the fallback). `normaliseSeed` moved to its own tiny module.
- Measured in the browser: a new world is ready in about 1.5 s and the page records a single long task (about 100 ms, the first map render) instead of a frozen second. Test: stage-reporting spec. 40/40 tests pass, build green; deep links, back navigation and gazetteer links checked, no console errors.

**Next (Day 23)**: PNG export: download the current map view (any mode, with labels, cartouche and arms) as a high-resolution image, plus a "copy link" for the world.

## Day 23 — 2026-12-24

**Done (PNG export and shareable links)**
- The whole map drawing (raster, rivers, roads, towns, arms, labels, cartouche, compass) moved out of the world page into `engine/mapview.ts` as `renderMap(canvas, world, options)`, usable at any scale. Every size in it was already proportional to the scale, so a print renders identically to the screen, only sharper.
- "⤓ save image" renders the current view (mode, labels, scrubbed year) at 6 px per cell (2880 × 1920 map) and frames it with `framePoster`: parchment margin, double inked rule, the world's name in spaced capitals and a caption ("seed “moth” · realms map · year 150 of the Myzhezheand Reckoning · The Unwritten Atlas"). The file is named after the world, mode and year (e.g. `meal-political-150.png`, about 4 MB).
- Shareable views: the address bar now carries `?view=` (map mode) and `?at=` (timeline year) and stays in step as you change them (replaceState, so no navigation or regeneration); opening such a link restores the view. "⧉ copy link" copies it (clipboard API with a textarea fallback) and confirms briefly.
- Checked in Chromium: a `?view=political&at=150` link opens on Realms at year 150, switching modes updates the URL, the download arrives with the right name and size, and the copied link matches. 40/40 tests pass, build green, no console errors.

**Next (Day 24)**: Print stylesheet: printing a world gives a clean atlas page (map, legend, realms, annals) without controls, and gazetteer pages print as tidy entries.

## Day 24 — 2026-12-25

**Done (print)**
- A print stylesheet turns a world into an atlas: controls, zoom buttons, the inspector, timeline controls, share tools and the music line disappear; colours print exactly (`print-color-adjust`); the map keeps its frame and never splits across pages; the realms list follows it; the gazetteer starts a new page in three columns with towns in two; the chronicle starts its own page with the creation myth and annals set for paper (10.5 pt, widows and orphans controlled); links print as plain text; a footer gives the page's address.
- Folded sections would print empty, so on `beforeprint` the chronicle's centuries and gazetteer-page fold-outs open, and close again after printing. Realm biographies stay folded on the atlas page (they have their own pages).
- Realm, place and people pages print as two-column entries with their maps, facts and charts.
- A "⎙ print" pill joins the map toolbar.
- Checked by generating A4 PDFs in Chromium (world 8 pages, realm 7, place 2) and rendering them to images; fixed an overlapping gazetteer column and an orphaned heading found that way. 40/40 tests pass, build green.

**Next (Day 25)**: Milestone M6 "Shareable": a world of the day on the home page, a gallery of curated seeds with live thumbnails, and comparing two worlds side by side.

## Day 25 — 2026-12-26

**Done (M6 "Shareable", part one)**
- `engine/postcard.ts`: `sketchWorld(seed, w, h)` paints a low-resolution preview of a world (terrain, climate and biomes only, with the same noise and rng forks as the full world) plus its name and tongue, in about 30 ms instead of a full generation. A test checks the postcard's name and tongue match the real world's.
- `engine/daily.ts`: `seedOfTheDay()` picks an adjective-noun seed from the UTC day number, so everyone on the same day finds the same world; tested for stability within a day and variety across a week. Kept separate from the postcard code so the home page's main bundle stays at 254 kB.
- `postcard.worker.ts` + `ui/postcards.ts` (a cached sketching service; falls back to the main thread without workers) + `ui/postcard.ts` (`<app-postcard>`: a linked canvas thumbnail that fades in, with name, seed and tongue).
- Home page: "The world of the day" (dated, sketched at 3× detail) and a gallery of twelve curated worlds as postcards instead of plain links. All 13 postcards appear in under a second; no console errors; clicking the day's postcard opens its world.
- 42/42 tests pass, build green.

**Decision**: comparing two worlds moves to Day 26, so M6 is not marked reached yet.

**Next (Day 26)**: finish M6 with a side-by-side comparison of two worlds (maps, figures, tongues, faiths, histories), then begin traveller mode.

## Day 26 — 2026-12-27

**Done (comparison) — MILESTONE M6 REACHED: shareable.** With yesterday's world of the day and postcard gallery, all three parts are in.
- `engine/compare.ts`: `worldFigures(world)` measures seventeen traits (land, share of land, islands, highest peak, warmth, rainfall, commonest country, tongue, peoples, towns, people at the last census, realms standing, wars, calamities, revolutions, living faiths, calendar); `leaning()` says which side is greater (ties within 5%, or 1 °C); `compareWorlds()` writes a paragraph ("Meal is the warmer and more stricken world. Esemii is the larger, higher, wetter and more warlike. One speaks Riroukish, the other Miuese…"), with a joke for a world compared with itself.
- `/compare/:a/:b`: a resolver makes the two worlds one after the other (the overlay tells of each), then the page shows both atlas maps (linked to their worlds), the paragraph, a table with the greater value of each pair marked, and a form to change either seed or swap sides.
- Ways in: a "Set two worlds side by side" form on the home page (defaults: today's world and moth) and a "⚖ compare" pill on every world, which pairs it with the world of the day (or yesterday's, if it is today's).
- Checked in Chromium: compare page, swap, home form and world pill all navigate correctly; no horizontal overflow at 390 px; no console errors. 44/44 tests pass, build green, main bundle 254 kB.

**Next (Day 27)**: traveller mode (pushed one day by the M6 split): pick two towns and get a travelogue along the roads between them, then accessibility.

## Day 27 — 2026-12-28

**Done (traveller mode)**
- `engine/travel.ts`: `planJourney()` runs Dijkstra over the town graph made by the roads, tracks and sea lanes, weighing each by days (32 km a day by road, 20 by track, 110 by sea plus a day waiting for a ship). Each leg is surveyed along its densified polyline: the kinds of land it passes through, named rivers forded (matched to the named river courses) and nameless streams, its highest point, and realms entered (a border only counts once the road has stayed across it for a while, so frontier roads do not flicker). `travelogue()` tells the journey as a traveller's account: an opening with distance and days, a paragraph per leg (sea passages, roads, country, climbs, fords, boundary stones, a note on each stopping town and its faith), and an arrival. `suggestJourney()` picks a first journey from the greatest town to the farthest town it can reach; `reachableFrom()` limits destinations to places the network reaches.
- `/world/:seed/journey?from=&to=`: town pickers (destinations limited to reachable towns), "⇄ the way back", the atlas map with the way inked in red (dashed at sea, rings at each stop), the travelogue, and an itinerary with linked stops, distances and days.
- Ways in: a "🧭 journey" pill on the world toolbar and "Plan a journey from …" on every living town's gazetteer page.
- Checked in Chromium (salt harbour: Kaili to Kung, 2,177 km, 54 days, three roads and two sea passages); found and fixed a border flicker ("Koungyesh… Omuomene Horde… Koungyesh") and unreachable destinations in the picker. No overflow at 390 px, no console errors. 46/46 tests pass, build green.

**Next (Day 28)**: accessibility pass (keyboard use of the map and timeline, focus styles, contrast, screen-reader text for the canvases, reduced motion), then the PWA on Day 29.

## Day 28 — 2026-12-29

**Done (accessibility)**
- Audited every kind of page (home, world, world in a scrubbed year, place, realm, people, journey, compare) with axe-core in Chromium (installed outside the repo, not a dependency): no violations before or after today's changes, so the work went into what an automated audit cannot see.
- The map works from the keyboard: the viewport is focusable (`role="application"`, described by a spoken summary of the world: land, chief landmasses, realms, greatest cities); arrow keys move a ringed cursor six cells at a time (Shift for 24), opening the inspector where it rests and panning to follow when zoomed; + and − zoom around the cursor, 0 resets, Escape puts it away. A polite live region reads out each place ("Grassland, 2379 metres, 14 degrees, The Sholmosiene Empire, 93 km north to Loutlean").
- Map modes behave as a real radio group: one tab stop, arrow keys move between modes.
- A skip link ("Skip to the page") in the masthead goes to the page heading; every page's `<main>` has `id="content"`. After moving between pages, focus goes to the new page's heading so screen readers announce it.
- Global `:focus-visible` outlines; a stronger outline on the map; a global reduced-motion rule.
- Checked with Playwright keyboard scripts (skip link, radio arrows, map cursor, zoom, Escape, focus after navigation); axe 0 violations on all eight pages; 46/46 tests pass, build green.

**Next (Day 29)**: make it an installable PWA that works offline (manifest, icons, service worker caching the app shell; worlds are generated locally so everything works without a network), plus a polish pass.

## Day 29 — 2026-12-30

**Done (installable, offline atlas)**
- `public/sw.js`, a hand-written service worker (no new dependencies). On install it caches the shell, then follows `index.html` to every script and stylesheet and follows those to every lazily loaded chunk and both web workers, so every page works offline after the first visit. Navigations are network-first (new releases arrive) with the cached shell as the offline fallback for every route; hashed files and Google Fonts are cache-first. Old caches are dropped on activation.
- Registered from `main.ts` in production builds with a relative path, so it lives under the GitHub Pages base href.
- `manifest.webmanifest` (standalone, paper and ink colours, relative start URL and scope) and icons drawn for the atlas: an inked island with mountains and a compass star on a sea disc, at 192 and 512 px, a maskable 512 px and a 180 px apple-touch icon; theme-colour and Apple meta tags in `index.html`.
- `ui/install.ts`: notices when the atlas is cached ("✓ Kept on this device: the atlas works without a connection.") and catches the browser's install offer, shown as "⊕ install the atlas" on the home page.
- Checked with a production build under `/30-days/` in Chromium: all 33 scripts and styles cached after the first visit (only `sw.js` itself, correctly, is not); then offline, a new world, a journey page and the home page's postcards all generate and render with no errors. 46/46 tests pass, build green.

**Next (Day 30)**: M7 release: a final polish and consistency pass, an "about" page explaining how a world is made, an updated README, and the closing journal entry with a look back over the thirty days.

## Day 30 — 2026-12-31

**Done (release) — MILESTONE M7 REACHED: release.** All seven milestones are in.
- Final QA: generated twenty worlds from awkward seeds (one letter, a 64-character string, spaces, "Ω", "ñandú", an emoji, numbers) and ran every writer on each (annals, every place, realm and people page, the suggested journey, comparisons, postcards), scanning the prose for "undefined", "NaN", "null", doubled words, stray punctuation and bad plurals. No crashes and no bad text; every world builds in about 0.7–1 s. One real bug found: in six of twenty worlds the default journey came up empty, because the farthest towns from the greatest city lay on islands with no sea lane. `suggestJourney()` now chooses among towns the network actually reaches (and tries the next-greatest town if needed); a test covers two of those worlds.
- `/about`, "How a world is made": the nine stages of making a world in plain words, then a list of things to try. Linked from the masthead ("how a world is made").
- README rewritten for the release: what the atlas is, what you can do, how the engine works (module table), development commands, and a note on how it was built.
- Service worker cache bumped to `atlas-v2` so installed copies refresh cleanly; masthead link and skip link hidden in print.
- axe-core: 0 violations on all nine kinds of page; no overflow at 360 px; 47/47 tests pass, build green.

## Retrospective

**What was built.** In thirty sessions an empty Angular project became The Unwritten Atlas: about 6,900 lines of engine and 2,700 of app code, 47 tests, 60 commits. A word becomes terrain, climate, biomes, rivers, a tongue, towns, roads, peoples, realms, three centuries of history (wars, plagues, revolutions, ruins, faiths, schisms), a chronicle, a gazetteer, coats of arms and music, and then a map you can scrub through time, travel across, compare, print, export and carry offline.

**What went well.**
- The early rule that all randomness flows through forked `Rng` streams paid off every day: new systems never reshuffled old worlds, so seeds like "moth" stayed recognisable from Day 5 to Day 30 and could be used as fixed test cases.
- Keeping the engine free of Angular made the Web Worker move on Day 22 a small change, made tests cheap, and let quick `tsx` scripts check prose across many seeds.
- Checking every visual change in a real browser (screenshots, generated PDFs, keyboard scripts, an offline run) caught problems tests never would: an overlapping gazetteer column, border flicker in travelogues, unreachable destinations, a blank first print page.

**What was hard.**
- Prose generation is where most bugs lived: plurals, articles ("the the"), names with and without "The", faith names in mid-sentence. A shared `words.ts` helped, but each new writer met the same traps.
- History tuning (Days 13–18) took several attempts: faiths that died at once, conversions that flip-flopped, realms that conquered everything. Small damping terms (zeal decay, stubborn capitals) fixed more than big rules.
- The milestone calendar slipped by a day twice (M6 compare, then traveller mode); splitting work rather than rushing it kept the build green every day.

**If there were a Day 31.** Named rivers on more roads (most crossings are still "nameless streams"), a fuller sea-lane network so every island can be reached, a gallery chosen by measuring worlds rather than by hand, and translations of the interface into the world's own tongue as an Easter egg.
