import { HistoryEvent } from './history';
import { Rng } from './rng';
import { World } from './world';
import { capitalise, count, list, midSentence, plural, theName, years } from './words';

/** A paragraph of prose covering a span of years. */
export interface AnnalsParagraph {
  from: number;
  to: number;
  text: string;
}

/** One century of the annals: a headline summary and the prose beneath it. */
export interface AnnalsChapter {
  title: string;
  from: number;
  to: number;
  summary: string;
  paragraphs: AnnalsParagraph[];
}

export interface Annals {
  chapters: AnnalsChapter[];
  /** A short biography per realm id. */
  realms: string[];
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const BREAK_GAP = 18;
const MAX_SENTENCES = 5;

/**
 * Turns the factual event log into annals: century chapters with a summary of
 * what defined each age, and flowing paragraphs whose sentences are linked by
 * varied time phrases. Deterministic per world.
 */
const annalsCache = new WeakMap<World, Annals>();

/** Cached per world: annals are needed by the atlas and by every realm page. */
export function writeAnnals(w: World, kmPerCell = 5): Annals {
  let a = annalsCache.get(w);
  if (!a) {
    a = composeAnnals(w, kmPerCell);
    annalsCache.set(w, a);
  }
  return a;
}

function composeAnnals(w: World, kmPerCell: number): Annals {
  const h = w.history;
  const rng = new Rng(`annals:${w.seed}`);
  const name = (id: number): string => w.nations.list[id]?.name ?? 'a forgotten realm';
  const settlement = (id: number): string => w.settlements.find((s) => s.id === id)?.name ?? 'its capital';

  // The three greatest founding realms get their successions recorded; the rest only when disputed.
  const major = new Set(
    [...w.nations.list].sort((a, b) => b.area - a.area).slice(0, 3).map((r) => r.id),
  );
  // A siege that ends in annexation the same year is told once, by the annexation.
  const annexed = new Set(h.events.filter((e) => e.kind === 'annexation').map((e) => `${e.year}:${e.realms[0]}:${e.realms[1]}`));
  const notable = (e: HistoryEvent): boolean => {
    if (e.kind === 'founding') return false;
    if (e.kind === 'succession' || e.kind === 'unrest') return major.has(e.realms[0]);
    if (e.kind === 'battle' && annexed.has(`${e.year}:${e.realms[0]}:${e.realms[1]}`)) return false;
    return true;
  };

  const chapters: AnnalsChapter[] = [];
  const centuries = Math.ceil(h.years / 100);
  for (let c = 0; c < centuries; c++) {
    const from = c === 0 ? 0 : c * 100 + 1;
    const to = Math.min(h.years, (c + 1) * 100);
    const events = h.events.filter((e) => e.year >= from && e.year <= to);
    const paragraphs: AnnalsParagraph[] = [];
    if (c === 0) paragraphs.push(opening());
    let sentences: string[] = [];
    let pFrom = -1;
    let prev: HistoryEvent | null = null;
    let lastPhrase = '';
    const flush = (): void => {
      if (sentences.length) paragraphs.push({ from: pFrom, to: prev!.year, text: sentences.join(' ') });
      sentences = [];
    };
    for (const e of events.filter(notable)) {
      const gap = prev ? e.year - prev.year : Infinity;
      if (gap > BREAK_GAP || sentences.length >= MAX_SENTENCES) {
        flush();
        prev = null;
      }
      // A renaming right after a conquest folds into the conquest's sentence.
      const rn = e.kind === 'rename' ? /^The (.+) renamed (.+) as (.+)$/.exec(e.text) : null;
      if (rn && prev && prev.year === e.year && sentences.length && sentences.at(-1)!.includes(rn[2])) {
        sentences[sentences.length - 1] = sentences.at(-1)!.replace(/\.$/, `, and the ${rn[1]} renamed it ${rn[3]}.`);
        continue;
      }
      if (!sentences.length) pFrom = e.year;
      let phrase = timePhrase(rng, e, prev);
      for (let k = 0; k < 4 && phrase === lastPhrase; k++) phrase = timePhrase(rng, e, prev);
      lastPhrase = phrase;
      sentences.push(`${phrase}, ${midSentence(rewrite(rng, e))}.`);
      prev = e;
    }
    flush();
    chapters.push({
      title: c === 0 ? 'The founding century' : `The ${ORDINALS[c] ?? `${c + 1}th`} century`,
      from,
      to,
      summary: summarise(rng, events, from, to),
      paragraphs,
    });
  }

  function opening(): AnnalsParagraph {
    const founders = h.realms.map((r) => ({ r, snap: h.snapshots[r.id][0], n: w.nations.list[r.id] }));
    founders.sort((a, b) => b.n.area - a.n.area);
    const [first, ...rest] = founders;
    const ruler = first.r.rulers[0];
    const others = rest.map((f) => theName(f.snap.fullName));
    const text =
      `When ${h.era} began, ${count(founders.length)} realms shared the land. ` +
      `Greatest among them was ${theName(first.snap.fullName)}, ruled from ${settlement(first.n.capital)} by ${ruler.name} ${ruler.epithet}` +
      (others.length ? `; beside it stood ${list(others)}.` : '.');
    return { from: 0, to: 0, text: capitalise(text) };
  }

  function summarise(r: Rng, events: HistoryEvent[], from: number, to: number): string {
    const out: string[] = [];
    const gains = new Map<number, number>();
    for (const q of h.conquests) {
      if (q.year < from || q.year > to) continue;
      gains.set(q.to, (gains.get(q.to) ?? 0) + 1);
      gains.set(q.from, (gains.get(q.from) ?? 0) - 1);
    }
    const best = [...gains].sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= 2) {
      out.push(
        r.pick([
          `It was the century of ${name(best[0])}, which took ${plural(best[1], 'town')} from its neighbours.`,
          `${capitalise(name(best[0]))} rose above all others, gaining ${plural(best[1], 'town')} by the sword.`,
        ]),
      );
    }
    const k = (kind: string): HistoryEvent[] => events.filter((e) => e.kind === kind);
    const wars = k('war').length;
    if (wars === 0) out.push('No war was declared in all those years.');
    else if (wars >= 8) out.push(r.pick([`War was seldom absent: ${count(wars)} were declared.`, `${capitalise(count(wars))} wars were fought, and few years passed in peace.`]));
    const fallen = k('annexation').map((e) => name(e.realms[1]));
    if (fallen.length) out.push(`${list(fallen)} ${fallen.length === 1 ? 'was' : 'were'} swept from the map.`);
    const plagues = k('plague').filter((e) => e.text.includes('came ashore')).length;
    const famines = k('famine').length;
    if (plagues && famines) out.push(`Pestilence and hunger thinned the towns.`);
    else if (plagues) out.push(plagues > 1 ? `${capitalise(count(plagues))} plagues came from the sea.` : 'Plague came from the sea.');
    else if (famines > 1) out.push(`Hunger returned ${count(famines)} times.`);
    const revs = k('revolution').length;
    if (revs) out.push(revs === 1 ? 'A revolution remade an old crown.' : `${capitalise(count(revs))} revolutions remade old crowns.`);
    const prophets = k('faith').filter((e) => e.text.startsWith('The prophet'));
    if (prophets.length && out.length < 3) {
      const m = /^The prophet (\S+(?: \S+)?) began to preach (.+) in (.+)$/.exec(prophets[0].text);
      if (m) out.push(`In ${m[3]} the prophet ${m[1]} preached ${m[2]}.`);
    }
    const schisms = k('schism').length;
    if (schisms && out.length < 3) out.push('A schism divided the faithful.');
    const golden = k('golden-age').map((e) => name(e.realms[0]));
    if (golden.length && out.length < 3) out.push(`${list([...new Set(golden)])} knew a golden age.`);
    if (!out.length) out.push('A quiet age, remembered for little but the turning of the seasons.');
    return out.slice(0, 3).join(' ');
  }

  const realms = w.nations.list.map((n) => {
    const st = h.realms[n.id];
    const snap0 = h.snapshots[n.id][0];
    const out: string[] = [];
    const first = st.rulers[0];
    out.push(`${capitalise(theName(snap0.fullName))} was founded in the first year of ${h.era} at ${settlement(n.capital)}, under ${first.name} ${first.epithet}.`);
    const reigns = st.rulers.map((ru) => ({ ru, len: (ru.to ?? h.years) - ru.from }));
    const longest = reigns.sort((a, b) => b.len - a.len)[0];
    if (st.rulers.length > 1) {
      out.push(
        `${capitalise(plural(st.rulers.length, 'ruler'))} held its throne; the longest reign was that of ${longest.ru.name} ${longest.ru.epithet}, ${years(longest.len)}.`,
      );
    }
    const wars = h.wars.filter((x) => x.attacker === n.id || x.defender === n.id).length;
    const won = h.conquests.filter((q) => q.to === n.id).length;
    const lost = h.conquests.filter((q) => q.from === n.id).length;
    if (!wars) out.push('It never went to war.');
    else
      out.push(
        `It fought ${plural(wars, 'war')}, ${won ? `taking ${plural(won, 'town')}` : 'winning no ground'}${lost ? ` and losing ${count(lost)}` : ''}.`,
      );
    for (const e of h.events) {
      if (e.realms[0] !== n.id) continue;
      if (e.kind === 'revolution' || e.kind === 'proclamation' || e.kind === 'golden-age') {
        out.push(`In ${e.year}, ${midSentence(e.text)}.`);
      }
    }
    if (st.alive && st.area > 0) {
      const ruler = st.rulers.at(-1)!;
      out.push(
        `Today ${theName(st.fullName)} holds ${Math.round(st.area * kmPerCell * kmPerCell).toLocaleString('en')} km² and ${(Math.round(st.population / 1000) * 1000).toLocaleString('en')} people under ${ruler.name} ${ruler.epithet}.`,
      );
    } else if (st.fate) out.push(`It was ${st.fate}.`);
    return out.join(' ');
  });

  return { chapters, realms };
}

/** Links an event to the one before it with a varied phrase of time. */
function timePhrase(r: Rng, e: HistoryEvent, prev: HistoryEvent | null): string {
  if (!prev) return r.pick([`In the year ${e.year}`, `In ${e.year}`, `In ${e.year}`]);
  const gap = e.year - prev.year;
  if (gap === 0) {
    const shared = e.realms.some((x) => prev.realms.includes(x));
    return shared ? r.pick(['That same year', 'In the same year', 'Before the year was out']) : r.pick(['That same year', 'Meanwhile', 'Elsewhere that year']);
  }
  if (gap === 1) return r.pick(['The following year', 'A year later', 'The next year']);
  if (gap <= 12) return r.pick([`${capitalise(count(gap))} years later`, `After ${count(gap)} more years`, `In ${e.year}`]);
  return r.pick([`In ${e.year}`, `By ${e.year}`, `Not until ${e.year}`]);
}

/** Small per-kind variations so repeated kinds of event do not read the same. */
function rewrite(r: Rng, e: HistoryEvent): string {
  if (e.kind === 'succession' && !e.text.includes('disputed')) {
    const m = /^(.+?) succeeded (.+) in (.+)$/.exec(e.text);
    if (m) {
      return r.pick([
        e.text,
        `${m[1]} took the throne of ${m[3]} after ${m[2]}`,
        `${m[2]} was laid to rest, and ${m[1]} ruled ${m[3]}`,
      ]);
    }
  }
  if (e.kind === 'unrest') return r.pick([e.text, e.text.replace('Unrest spread through', 'discontent grew in')]);
  return e.text;
}
