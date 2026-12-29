import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DecimalPipe, Location, PercentPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { World } from '../../engine/world';
import { riverThreshold } from '../../engine/hydrology';
import { CellInfo, clampPan, inspectCell } from '../../engine/inspect';

/** Canvas pixels per map cell, so vector overlays stay crisp when zoomed in. */
const RENDER_SCALE = 3;
/** Print resolution for PNG export: 480×320 cells → 2880×1920 px. */
const EXPORT_SCALE = 6;
const MAX_ZOOM = 6;
/** Rough real-world size of one map cell, for display. */
export const KM_PER_CELL = 5;
import { WorldAt, worldAt } from '../../engine/timeline';
import { writeAnnals } from '../../engine/annals';
import { tenetLine } from '../../engine/religions';
import { ArmsView } from '../../ui/arms';
import { composeScore } from '../../engine/music';
import { Soundtrack } from '../../ui/soundtrack';
import { MapMode } from '../../engine/render';
import { framePoster, renderMap } from '../../engine/mapview';
import { seedOfTheDay } from '../../engine/daily';

@Component({
  selector: 'app-world',
  imports: [RouterLink, PercentPipe, DecimalPipe, ArmsView],
  templateUrl: './world.html',
})
export class WorldPage {
  /** Bound from the `:seed` route param. */
  readonly seed = input.required<string>();

  private readonly title = inject(Title);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('map');

  protected readonly sound = inject(Soundtrack);
  protected readonly score = computed(() => composeScore(this.world()));
  /** Resolved by the router once the worker has made it. */
  readonly world = input.required<World>();
  protected readonly mode = signal<MapMode>('atlas');
  /** Today's world is the default partner for a comparison (yesterday's, if this is today's). */
  protected readonly partner = computed(() => {
    const today = seedOfTheDay();
    return this.world().seed === today ? seedOfTheDay(new Date(Date.now() - 86_400_000)) : today;
  });
  protected readonly modes: { id: MapMode; label: string }[] = [
    { id: 'atlas', label: 'Atlas' },
    { id: 'relief', label: 'Relief' },
    { id: 'temperature', label: 'Temperature' },
    { id: 'moisture', label: 'Rainfall' },
    { id: 'peoples', label: 'Peoples' },
    { id: 'political', label: 'Realms' },
    { id: 'faiths', label: 'Faiths' },
  ];
  /** Rotation (deg) for the wind arrow, pointing the way the wind travels. */
  protected readonly windAngle = computed(() => {
    const { x, y } = this.world().climate.wind;
    return (Math.atan2(y, x) * 180) / Math.PI;
  });

  protected readonly kmPerCell = KM_PER_CELL;

  // --- Sharing & export ---------------------------------------------------------
  /** `?view=` query parameter: the map mode to open on. */
  readonly view = input<string | undefined>();
  /** `?at=` query parameter: the year to open the timeline on. */
  readonly atParam = input<string | undefined>(undefined, { alias: 'at' });
  private readonly location = inject(Location);
  protected readonly exporting = signal(false);
  protected readonly copied = signal(false);

  /** The link to this world as it is being viewed (mode and year included). */
  protected shareUrl(): string {
    const base = location.href.split('?')[0];
    return base + this.query();
  }

  private query(): string {
    const q = new URLSearchParams();
    if (this.mode() !== 'atlas') q.set('view', this.mode());
    const y = this.year();
    if (y !== null && (this.mode() === 'political' || this.mode() === 'faiths')) q.set('at', String(y));
    const s = q.toString();
    return s ? `?${s}` : '';
  }

  protected print(): void {
    window.print();
  }

  protected async copyLink(): Promise<void> {
    const url = this.shareUrl();
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Older browsers: a hidden textarea and execCommand.
      const t = document.createElement('textarea');
      t.value = url;
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1800);
  }

  /** Renders the current view at print resolution, frames it and downloads it as PNG. */
  protected async exportPng(): Promise<void> {
    if (this.exporting()) return;
    this.exporting.set(true);
    await new Promise((r) => setTimeout(r, 40));
    try {
      const w = this.world();
      const mode = this.mode();
      const map = document.createElement('canvas');
      renderMap(map, w, {
        mode,
        scale: EXPORT_SCALE,
        labels: this.showLabels(),
        at: this.at(),
        faithMap: mode === 'faiths' ? this.faithMap() : null,
      });
      const label = this.modes.find((m) => m.id === mode)?.label ?? mode;
      const yearText = this.at() ? ` · year ${this.shownYear()} of ${w.history.era}` : '';
      const poster = framePoster(map, w.name, `seed “${w.seed}” · ${label.toLowerCase()} map${yearText} · The Unwritten Atlas`);
      const blob = await new Promise<Blob | null>((r) => poster.toBlob(r, 'image/png'));
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      const slug = `${w.name}-${mode}${this.at() ? `-${this.shownYear()}` : ''}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `${slug}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } finally {
      this.exporting.set(false);
    }
  }

  // --- Timeline ---------------------------------------------------------------
  /** Year shown on the Realms map; null means the end of the chronicle. */
  protected readonly year = signal<number | null>(null);
  protected readonly playing = signal(false);
  private playTimer: ReturnType<typeof setInterval> | null = null;
  /** The world as it stood in the scrubbed year (political mode only). */
  protected readonly at = computed<WorldAt | null>(() => {
    const y = this.year();
    return y === null || (this.mode() !== 'political' && this.mode() !== 'faiths') ? null : worldAt(this.world(), y);
  });
  protected readonly shownYear = computed(() => this.year() ?? this.world().history.years);

  protected scrub(value: string): void {
    this.stop();
    const y = Number(value);
    this.year.set(y >= this.world().history.years ? null : y);
  }

  protected togglePlay(): void {
    if (this.playing()) return this.stop();
    const end = this.world().history.years;
    if (this.year() === null) this.year.set(0);
    this.playing.set(true);
    this.playTimer = setInterval(() => {
      const next = (this.year() ?? end) + 2;
      if (next >= end) {
        this.year.set(null);
        this.stop();
      } else this.year.set(next);
    }, 90);
  }

  protected stop(): void {
    if (this.playTimer) clearInterval(this.playTimer);
    this.playTimer = null;
    this.playing.set(false);
  }

  protected step(delta: number): void {
    this.stop();
    const end = this.world().history.years;
    const y = Math.max(0, Math.min(end, (this.year() ?? end) + delta));
    this.year.set(y >= end ? null : y);
  }

  /** Realm list for the side panel, following the scrubbed year when there is one. */
  protected readonly realmsShown = computed(() => {
    const at = this.at();
    if (!at) return this.realms();
    return at.realms.map((r) => {
      const n = this.world().nations.list[r.id];
      return { ...n, fullName: r.fullName, area: r.area, population: r.population, alive: true, fate: null };
    });
  });

  // --- Pan & zoom -------------------------------------------------------------
  private readonly viewport = viewChild.required<ElementRef<HTMLElement>>('viewport');
  protected readonly zoom = signal(1);
  protected readonly panX = signal(0);
  protected readonly panY = signal(0);
  protected readonly transform = computed(
    () => `translate(${this.panX()}px, ${this.panY()}px) scale(${this.zoom()})`,
  );
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private dragMoved = false;
  private pinchStart: { dist: number; zoom: number } | null = null;

  // --- Inspector --------------------------------------------------------------
  protected readonly probe = signal<{ info: CellInfo; left: number; top: number } | null>(null);
  protected readonly pinned = signal(false);
  protected readonly showLabels = signal(true);
  private readonly fontsReady = signal(0);
  protected readonly gazetteer = computed(() => {
    const groups: { title: string; kinds: string[] }[] = [
      { title: 'Seas & lands', kinds: ['sea', 'landmass', 'island'] },
      { title: 'Heights', kinds: ['peak'] },
      { title: 'Waters', kinds: ['river', 'lake'] },
    ];
    const f = this.world().names.features;
    return groups
      .map((g) => ({ title: g.title, items: f.filter((x) => g.kinds.includes(x.kind)) }))
      .filter((g) => g.items.length);
  });
  protected readonly towns = computed(() =>
    this.world().settlements.filter((s) => s.rank !== 'village'),
  );
  protected readonly settlementCounts = computed(() => {
    const c = { city: 0, town: 0, village: 0, people: 0 };
    for (const s of this.world().settlements) {
      c[s.rank]++;
      c.people += s.population;
    }
    return c;
  });
  protected readonly realms = computed(() =>
    this.world()
      .nations.list.map((r) => {
        const h = this.world().history.realms[r.id];
        return { ...r, fullName: h.fullName, government: h.government, area: h.area, population: Math.round(h.population), alive: h.alive, fate: h.fate };
      })
      .filter((r) => r.alive && r.area > 0)
      .sort((a, b) => b.area - a.area),
  );
  protected readonly fallen = computed(() =>
    this.world().nations.list.filter((r) => !this.world().history.realms[r.id].alive).map((r) => ({
      ...r,
      fate: this.world().history.realms[r.id].fate,
    })),
  );
  protected readonly warCount = computed(() => this.world().history.wars.length);
  protected readonly calamityCounts = computed(() => {
    const c = { plague: 0, famine: 0, disaster: 0, ruin: 0, foundation: 0, revolution: 0 };
    for (const e of this.world().history.events) {
      if (e.kind === 'plague' && e.text.includes('came ashore')) c.plague++;
      else if (e.kind === 'famine') c.famine++;
      else if (e.kind === 'eruption' || e.kind === 'flood' || e.kind === 'storm') c.disaster++;
      else if (e.kind === 'revolution') c.revolution++;
      else if (e.kind === 'foundation') c.foundation++;
    }
    c.ruin = this.world().settlements.filter((s) => s.ruined !== undefined).length;
    return c;
  });

  /** Faith per land cell, through each cell's district seat. */
  protected readonly faithMap = computed(() => {
    const w = this.world();
    const y = this.at()?.year;
    // While scrubbing, use the last decade's record at or before the year.
    let faithOf = w.religions.faithOf;
    if (y !== undefined) {
      for (const t of w.religions.timeline) if (t.year <= y) faithOf = t.faith;
    }
    const seat = w.history.districts.seat;
    const m = new Int16Array(seat.length).fill(-1);
    for (let i = 0; i < m.length; i++) if (seat[i] >= 0) m[i] = faithOf[seat[i]] ?? -1;
    return m;
  });
  protected readonly faiths = computed(() => {
    const w = this.world();
    const total = w.religions.list.reduce((a, f) => a + f.adherents, 0) || 1;
    return [...w.religions.list]
      .sort((a, b) => b.adherents - a.adherents)
      .map((f) => ({
        ...f,
        share: f.adherents / total,
        tenetText: tenetLine(f),
        parentName: f.parent >= 0 ? w.religions.list[f.parent].name : null,
        originName: this.settlementName(f.origin),
        realms: w.nations.list.filter((n) => w.religions.stateFaith[n.id] === f.id).map((n) => n.name),
      }));
  });
  protected readonly annals = computed(() => writeAnnals(this.world(), KM_PER_CELL));
  protected readonly chronicleView = signal<'annals' | 'ledger'>('annals');

  protected readonly chronicle = computed(() => {
    const h = this.world().history;
    const centuries: { label: string; events: typeof h.events }[] = [];
    for (const e of h.events) {
      const c = e.year === 0 ? 0 : Math.floor((e.year - 1) / 100);
      const label = c === 0 ? 'The founding century' : `The ${ordinal(c + 1)} century`;
      if (!centuries.length || centuries[centuries.length - 1].label !== label) centuries.push({ label, events: [] });
      centuries[centuries.length - 1].events.push(e);
    }
    return centuries;
  });
  protected currentRuler(realm: number): string {
    const r = this.world().history.realms[realm]?.rulers.at(-1);
    return r ? `${r.name} ${r.epithet}` : '';
  }
  protected settlementName(id: number): string {
    return this.world().settlements.find((s) => s.id === id)?.name ?? '';
  }
  protected area(cells: number): number {
    return cells * KM_PER_CELL * KM_PER_CELL;
  }
  protected cultureName(id: number): string {
    return id >= 0 ? this.world().cultures.list[id].name : '';
  }
  protected sampleWords(lex: Record<string, string>): string {
    return ['land', 'river', 'mountain', 'sea'].map((k) => `${lex[k]} “${k}”`).join(', ');
  }
  protected shiftLabels(c: { shifts: { label: string }[] }): string {
    return c.shifts.map((s) => s.label).join('; ');
  }
  protected readonly lexicon = computed(() =>
    Object.entries(this.world().names.language.lexicon).slice(0, 10),
  );

  protected describe(kind: string, size: number, seaLevel: number): string {
    switch (kind) {
      case 'peak':
        return `mountain, ${Math.round(((size - seaLevel) * 9000) / 10) * 10} m`;
      case 'landmass':
        return `continent, ${Math.round(size * KM_PER_CELL * KM_PER_CELL).toLocaleString('en')} km²`;
      case 'island':
        return `island, ${Math.round(size * KM_PER_CELL * KM_PER_CELL).toLocaleString('en')} km²`;
      case 'lake':
        return `lake, ${Math.round(size * KM_PER_CELL * KM_PER_CELL).toLocaleString('en')} km²`;
      case 'river':
        return 'river';
      default:
        return 'ocean';
    }
  }
  protected readonly riverMouths = computed(
    () => this.world().hydrology.rivers.filter((r) => r.toSea).length,
  );

  protected rgb(c: readonly [number, number, number]): string {
    return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  }

  protected formatLat(lat: number): string {
    return `${Math.abs(Math.round(lat))}°${lat >= 0 ? 'N' : 'S'}`;
  }

  protected zoomBy(factor: number, cx?: number, cy?: number): void {
    const el = this.viewport().nativeElement;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const px = cx ?? w / 2;
    const py = cy ?? h / 2;
    const z0 = this.zoom();
    const z1 = Math.max(1, Math.min(MAX_ZOOM, z0 * factor));
    // Keep the content point under the cursor fixed.
    const nx = px - ((px - this.panX()) / z0) * z1;
    const ny = py - ((py - this.panY()) / z0) * z1;
    this.zoom.set(z1);
    this.panX.set(clampPan(nx, z1, w));
    this.panY.set(clampPan(ny, z1, h));
  }

  protected resetView(): void {
    this.zoom.set(1);
    this.panX.set(0);
    this.panY.set(0);
  }

  protected onWheel(ev: WheelEvent): void {
    ev.preventDefault();
    const r = this.viewport().nativeElement.getBoundingClientRect();
    this.zoomBy(Math.exp(-ev.deltaY * 0.0015), ev.clientX - r.left, ev.clientY - r.top);
  }

  protected onPointerDown(ev: PointerEvent): void {
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    this.dragMoved = false;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchStart = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom() };
    }
  }

  protected onPointerMove(ev: PointerEvent): void {
    const prev = this.pointers.get(ev.pointerId);
    if (prev) {
      const el = this.viewport().nativeElement;
      if (this.pointers.size === 2 && this.pinchStart) {
        this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const r = el.getBoundingClientRect();
        const target = (this.pinchStart.zoom * d) / this.pinchStart.dist;
        this.zoomBy(target / this.zoom(), (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        this.dragMoved = true;
        return;
      }
      const dx = ev.clientX - prev.x;
      const dy = ev.clientY - prev.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.dragMoved = true;
      this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      this.panX.set(clampPan(this.panX() + dx, this.zoom(), el.clientWidth));
      this.panY.set(clampPan(this.panY() + dy, this.zoom(), el.clientHeight));
    }
    if (!this.pinned() || this.pointers.size) this.updateProbe(ev);
  }

  protected onPointerUp(ev: PointerEvent): void {
    this.pointers.delete(ev.pointerId);
    if (this.pointers.size < 2) this.pinchStart = null;
    if (!this.dragMoved && ev.type === 'pointerup') {
      // A tap/click pins the inspector (essential on touch, handy with a mouse).
      this.updateProbe(ev);
      this.pinned.set(true);
    }
  }

  protected onPointerLeave(): void {
    if (!this.pinned()) this.probe.set(null);
  }

  protected closeProbe(): void {
    this.pinned.set(false);
    this.probe.set(null);
  }

  private updateProbe(ev: PointerEvent): void {
    this.keyCursor.set(null);
    const canvas = this.canvas().nativeElement;
    const rect = canvas.getBoundingClientRect();
    const w = this.world();
    const x = ((ev.clientX - rect.left) / rect.width) * w.heightmap.width;
    const y = ((ev.clientY - rect.top) / rect.height) * w.heightmap.height;
    const info = inspectCell(w, x, y, riverThreshold(w.heightmap));
    const vp = this.viewport().nativeElement.getBoundingClientRect();
    this.probe.set(info ? { info, left: ev.clientX - vp.left, top: ev.clientY - vp.top } : null);
  }

  // --- Keyboard ---------------------------------------------------------------

  /** The map cell under the keyboard cursor, while the map is used from the keyboard. */
  protected readonly keyCursor = signal<{ x: number; y: number } | null>(null);
  /** What the keyboard cursor rests on, read out by screen readers. */
  protected readonly announcement = signal('');

  /**
   * Arrow keys move a cursor over the map (Shift for long strides), opening the
   * inspector wherever it rests; + and − zoom around it, 0 resets the view and
   * Escape puts the inspector away.
   */
  protected onMapKey(ev: KeyboardEvent): void {
    const w = this.world();
    const { width, height } = w.heightmap;
    const step = ev.shiftKey ? 24 : 6;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
    };
    const cur = this.keyCursor() ?? { x: Math.round(width / 2), y: Math.round(height / 2) };
    if (ev.key in moves) {
      const [dx, dy] = moves[ev.key];
      this.moveCursor(Math.max(0, Math.min(width - 1, cur.x + dx)), Math.max(0, Math.min(height - 1, cur.y + dy)));
    } else if (ev.key === '+' || ev.key === '=') {
      const p = this.cellToViewport(cur.x, cur.y);
      this.zoomBy(1.5, p.left, p.top);
      this.moveCursor(cur.x, cur.y);
    } else if (ev.key === '-' || ev.key === '_') {
      const p = this.cellToViewport(cur.x, cur.y);
      this.zoomBy(1 / 1.5, p.left, p.top);
      this.moveCursor(cur.x, cur.y);
    } else if (ev.key === '0') {
      this.resetView();
      this.moveCursor(cur.x, cur.y);
    } else if (ev.key === 'Escape') {
      this.keyCursor.set(null);
      this.closeProbe();
      this.announcement.set('');
    } else if (ev.key === 'Enter' || ev.key === ' ') {
      this.moveCursor(cur.x, cur.y);
    } else {
      return;
    }
    ev.preventDefault();
  }

  /** Where a map cell's centre sits in the viewport, in CSS pixels. */
  private cellToViewport(x: number, y: number): { left: number; top: number } {
    const el = this.viewport().nativeElement;
    const { width, height } = this.world().heightmap;
    const z = this.zoom();
    return {
      left: this.panX() + ((x + 0.5) / width) * el.clientWidth * z,
      top: this.panY() + ((y + 0.5) / height) * el.clientHeight * z,
    };
  }

  private moveCursor(x: number, y: number): void {
    const w = this.world();
    const el = this.viewport().nativeElement;
    // Pan so the cursor stays in view when zoomed in.
    let p = this.cellToViewport(x, y);
    const margin = 40;
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    if (p.left < margin || p.left > vw - margin) this.panX.set(clampPan(this.panX() + vw / 2 - p.left, this.zoom(), vw));
    if (p.top < margin || p.top > vh - margin) this.panY.set(clampPan(this.panY() + vh / 2 - p.top, this.zoom(), vh));
    p = this.cellToViewport(x, y);
    this.keyCursor.set({ x, y });
    const info = inspectCell(w, x + 0.5, y + 0.5, riverThreshold(w.heightmap));
    this.probe.set(info ? { info, left: p.left, top: p.top } : null);
    this.pinned.set(true);
    this.announcement.set(info ? this.describeCell(info) : '');
  }

  private describeCell(i: CellInfo): string {
    const parts = [i.biome];
    if (i.river) parts.push('river');
    if (i.road) parts.push('road');
    parts.push(i.elevation < 0 ? `${Math.round(-i.elevation)} metres deep` : `${Math.round(i.elevation)} metres`);
    parts.push(`${Math.round(i.temperature)} degrees`);
    if (i.realm) parts.push(i.realm);
    const n = i.nearest;
    if (n) {
      parts.push(
        n.distance < 4
          ? n.feature.name
          : `${Math.round(n.distance * KM_PER_CELL)} km ${this.direction(n.feature.x - i.x - 0.5, n.feature.y - i.y - 0.5)} to ${n.feature.name}`,
      );
    }
    return parts.join(', ');
  }

  /** Arrow keys move between map modes, as in any radio group. */
  protected onModeKey(ev: KeyboardEvent): void {
    const d = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    ev.preventDefault();
    const k = this.modes.findIndex((m) => m.id === this.mode());
    const next = (k + d + this.modes.length) % this.modes.length;
    this.mode.set(this.modes[next].id);
    const group = (ev.currentTarget as HTMLElement).closest('[role=radiogroup]');
    (group?.querySelectorAll<HTMLElement>('[role=radio]')[next])?.focus();
  }

  /** A sentence for screen readers in place of the picture. */
  protected readonly mapSummary = computed(() => {
    const w = this.world();
    const alive = w.history.realms.filter((r) => r.alive).map((r) => r.fullName);
    const cities = w.settlements.filter((s) => s.rank === 'city').slice(0, 5).map((s) => s.name);
    const land = w.names.features.filter((f) => f.kind === 'landmass').map((f) => f.name);
    return (
      `${w.name} is a world of ${Math.round(w.stats.landRatio * 100)}% land in ${w.stats.islandCount} islands and continents` +
      `${land.length ? `, chief among them ${land.slice(0, 3).join(', ')}` : ''}. ` +
      `${alive.length ? `It is divided between ${alive.join(', ')}. ` : ''}` +
      `${cities.length ? `Its greatest cities are ${cities.join(', ')}. ` : ''}` +
      `Use the arrow keys on the map to explore it place by place.`
    );
  });

  protected direction(dx: number, dy: number): string {
    if (Math.hypot(dx, dy) < 1) return '';
    const names = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
    const idx = Math.round((Math.atan2(dy, dx) / (Math.PI * 2)) * 8 + 8) % 8;
    return names[idx];
  }

  constructor() {
    // A new world starts zoomed out with no probe.
    effect(() => {
      this.world();
      this.resetView();
      this.closeProbe();
      this.stop();
      this.year.set(null);
    });
    inject(DestroyRef).onDestroy(() => {
      this.stop();
      this.sound.stop();
    });
    effect(() => this.sound.load(this.score(), this.world().seed));
    // Open on the view and year a shared link asks for.
    effect(() => {
      this.world();
      const v = untracked(() => this.view());
      const y = untracked(() => this.atParam());
      untracked(() => {
        if (v && this.modes.some((m) => m.id === v)) this.mode.set(v as MapMode);
        const n = y !== undefined ? Number(y) : NaN;
        if (Number.isFinite(n) && n >= 0 && n < this.world().history.years) this.year.set(Math.round(n));
      });
    });
    // Keep the address bar in step, so the page's own link is always shareable.
    effect(() => {
      const q = this.query();
      const path = this.location.path().split('?')[0];
      this.location.replaceState(path, q.slice(1));
    });
    effect(() => {
      const m = this.mode();
      this.sound.setTimbre(m === 'political' ? 'march' : m === 'faiths' ? 'bells' : m === 'peoples' ? 'flute' : 'harp');
    });
    document.fonts?.ready.then(() => this.fontsReady.update((v) => v + 1));
    effect(() => {
      const w = this.world();
      const mode = this.mode();
      const at = this.at();
      const settlements = at ? at.settlements : w.settlements;
      // Re-render once web fonts are in so labels use the atlas typeface.
      this.fontsReady();
      this.title.setTitle(`${w.name} · The Unwritten Atlas`);
      renderMap(this.canvas().nativeElement, w, {
        mode,
        scale: RENDER_SCALE,
        labels: this.showLabels(),
        at,
        faithMap: mode === 'faiths' ? this.faithMap() : null,
      });
    });
  }
}

function ordinal(n: number): string {
  const words = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
  return words[n] ?? `${n}th`;
}
