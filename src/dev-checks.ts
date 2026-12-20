// The dev card's checks (the dev bundle): what could be wrong on this page, from what the README's troubleshooting
// and the issues have turned up. Pure: the dev card looks at the page (dev-card.ts, `look`) and this says what it
// means, so it can be tested without one.
//
// Each check is fine, something to look at, or can't be told from here. It names the card it's about, and says what
// to do in the card's own terms. A check that doesn't apply to this page isn't listed.

import type { DevMotion } from './dev-link';
import { entitiesNamed } from './units';

export type CheckLevel = 'fine' | 'look' | 'unknown';

export interface Check {
    id: 'motion' | 'page' | 'files' | 'weather' | 'forecast' | 'note' | 'entities' | 'webgl';
    title: string;
    level: CheckLevel;
    /** One line each: what's so, and where something's wrong, what to do */
    lines: string[];
}

/** A card as the dev card saw it */
export interface SeenCard {
    kind: 'weather' | 'forecast' | 'tracker';
    config: Readonly<Record<string, unknown>>;
    /** What the card says of itself (devMotion) */
    motion?: DevMotion;
    /** Whether anything that should move on it changed since the last look: null with nothing on it to watch */
    moved: boolean | null;
    /** The forecast's level and the note's length, as the fit left them (data-fc, data-note) */
    fc?: string;
    note?: string;
}

export interface SeenEntity { state: string; attributes?: Readonly<Record<string, unknown>> }

/** The page as the dev card saw it */
export interface Seen {
    cards: SeenCard[];
    /** Home Assistant as it came, not as the dev card's world shows it */
    states: Readonly<Record<string, SeenEntity | undefined>>;
    components: readonly string[];
    haVersion?: string;
    page: { hidden: boolean; focused: boolean; reduced: boolean };
    /** Whether the cards' animation clock moved since the last look: null on the first */
    ticking: boolean | null;
    /** The other bundles' loads (bundles.ts) */
    files: Readonly<Record<string, 'loading' | 'ready' | 'failed'>>;
    /** The version each of them said as it ran, by file name: none from a copy older than the bundles saying it */
    fileVersions: Readonly<Record<string, string>>;
    /** How many addresses the main bundle was loaded from */
    mainScripts: number;
    versions: { card?: string; dev: string };
    webgl2: boolean | null;
}

const KIND = { weather: 'Weather card', forecast: 'Forecast card', tracker: 'Sun tracker' } as const;
/** The dev card's own weather, and a place's computed sun: no entity of Home Assistant's */
const OWN = (id: string) => id === 'weather.awc_dev' || id.startsWith('sun.awc_');

/** Each card's name on the dev card: its kind and what it shows, numbered where two are alike */
export function cardNames(cards: readonly SeenCard[]): string[] {
    const base = cards.map(c => {
        const of = c.kind === 'tracker' ? c.config.sun_entity : c.config.entity;
        return typeof of === 'string' && of && !OWN(of) ? `${KIND[c.kind]} (${of})` : KIND[c.kind];
    });
    const count = new Map<string, number>();
    const total = new Map<string, number>();
    for (const b of base) total.set(b, (total.get(b) ?? 0) + 1);
    return base.map(b => {
        if (total.get(b) === 1) return b;
        const n = (count.get(b) ?? 0) + 1;
        count.set(b, n);
        return `${b} #${n}`;
    });
}

const list = (names: string[]) => names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const cards = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;

/** Why a card's weather isn't moving, when that's worth a look */
const HELD: Partial<Record<DevMotion, string>> = {
    reduced: 'this browser or app asks for reduced motion. Turn it off in the device\'s accessibility settings; on Android, also set Developer options → Animator duration scale to 1x, then restart the app',
    hidden: 'the page says its tab is hidden, so the card is paused',
};
/** And when it's as it should be */
const RESTING: Partial<Record<DevMotion, string>> = {
    off: 'animate is off',
    sky: 'a forecast card without weather_effects shows its sky alone',
    paused: 'Pause all',
    offscreen: 'off screen',
    background: 'the window is in the background (auto_pause)',
};

function motion(seen: Seen, names: string[]): Check {
    const known = seen.cards.map((c, i) => ({ c, name: names[i] })).filter(x => x.c.motion);
    const lines: string[] = [];
    let level: CheckLevel = 'fine';
    const moving = known.filter(x => x.c.motion === 'moving');
    // A card that says it moves, with weather on it that hasn't
    const stuck = moving.filter(x => x.c.moved === false);
    if (stuck.length) {
        level = 'look';
        const clock = seen.ticking === false ? ' The cards\' animation clock isn\'t running either, as on a page the browser has put to sleep.' : '';
        lines.push(`${list(stuck.map(x => x.name))} should be moving, but nothing on ${stuck.length === 1 ? 'it' : 'them'} has changed for a few seconds.${clock}`);
    }
    for (const reason of Object.keys(HELD) as DevMotion[]) {
        const held = known.filter(x => x.c.motion === reason);
        if (!held.length) continue;
        level = 'look';
        lines.push(`${list(held.map(x => x.name))}: still, because ${HELD[reason]}.`);
    }
    for (const reason of Object.keys(RESTING) as DevMotion[]) {
        const resting = known.filter(x => x.c.motion === reason);
        if (resting.length) lines.push(`${list(resting.map(x => x.name))}: still (${RESTING[reason]}).`);
    }
    const free = moving.length - stuck.length;
    if (free) lines.unshift(`${cards(free)} moving.`);
    // A card that doesn't say is one from an older file than the dev card's
    const silent = seen.cards.map((c, i) => ({ c, name: names[i] })).filter(x => !x.c.motion);
    if (silent.length) {
        lines.push(`${list(silent.map(x => x.name))}: can't tell. ${silent.length === 1 ? 'It comes' : 'They come'} from an older file than the dev card's (see Files).`);
        if (level === 'fine') level = 'unknown';
    }
    if (!seen.cards.length) return { id: 'motion', title: 'Motion', level: 'unknown', lines: ['No cards on this page yet.'] };
    return { id: 'motion', title: 'Motion', level, lines };
}

function page(seen: Seen): Check {
    const lines: string[] = [];
    if (seen.page.hidden) lines.push('The page says it\'s hidden (visibilityState), so every card pauses. In an app, that\'s the web view believing it\'s in the background.');
    if (seen.page.reduced) lines.push('The browser or app asks for reduced motion (prefers-reduced-motion), so every sky is still.');
    if (lines.length) return { id: 'page', title: 'This page', level: 'look', lines };
    return { id: 'page', title: 'This page', level: 'fine', lines: [`Visible, ${seen.page.focused ? 'in front' : 'not in front'}, motion allowed.`] };
}

/** What each of the other files is for, in a few words */
const FILES: Record<string, string> = {
    'animated-weather-card-editor': 'the settings panel',
    'animated-weather-card-forecast': 'the forecast and the clock',
    'animated-weather-card-note': 'the weather note',
    'animated-weather-card-planes': 'the planes',
    'animated-weather-card-seasons': 'the seasons',
    'animated-weather-card-webgl': 'WebGL rain and snow',
    'animated-weather-card-dev': 'the dev card',
};

function files(seen: Seen): Check {
    const lines: string[] = [];
    if (seen.mainScripts > 1) lines.push(`animated-weather-card.js is loaded ${seen.mainScripts} times, usually once from the Marketplace and once from a manual install. Remove one of the resources in Settings → Dashboards → Resources.`);
    for (const [name, state] of Object.entries(seen.files)) {
        if (state === 'failed') lines.push(`${name}.js (${FILES[name] ?? 'part of the card'}) didn't load. On a manual install it has to sit next to animated-weather-card.js.`);
    }
    const { card, dev } = seen.versions;
    // A main bundle from before it said its version: older than this dev card's
    if (!card) lines.push(`animated-weather-card.js is an older copy than the dev card's file (${dev}), from a cache. Reload the page; in the Companion app, reset the frontend cache.`);
    if (card && card !== dev) lines.push(`The card is ${card} and the dev card's file ${dev}: one of them is an old copy from a cache. Reload the page; in the Companion app, reset the frontend cache.`);
    // Each other file the card loaded, against the card's own version. It draws as it always did, an old one too:
    // the planes of a copy from before their lanes fly on top of each other with nothing to say why. The dev card's
    // own file is compared above. One that says no version is from before the files said it: older than the card
    // only where the card is the dev card's version, since an old card's own files say none either.
    const mine = card ?? dev;
    const fix = 'Reload the page; in the Companion app, reset the frontend cache. On a manual install, copy every file of the release, not only animated-weather-card.js.';
    for (const [name, state] of Object.entries(seen.files)) {
        if (state !== 'ready' || name === 'animated-weather-card-dev') continue;
        const said = seen.fileVersions[name];
        const what = FILES[name] ?? 'part of the card';
        if (!said && card === dev) lines.push(`${name}.js (${what}) is an older copy than the card (${mine}), from a cache or left beside it by an earlier install. ${fix}`);
        else if (said && said !== mine) lines.push(`${name}.js (${what}) is ${said} and the card ${mine}: one of them is an old copy, from a cache or an earlier install. ${fix}`);
    }
    if (lines.length) return { id: 'files', title: 'Files', level: 'look', lines };
    const loaded = Object.entries(seen.files).filter(([, s]) => s === 'ready').map(([n]) => n.replace('animated-weather-card-', ''));
    return { id: 'files', title: 'Files', level: 'fine', lines: [`Version ${card ?? dev}${loaded.length ? `, with ${list(loaded)} loaded` : ''}.`] };
}

const FORECAST_DAILY = 1, FORECAST_HOURLY = 2, FORECAST_TWICE_DAILY = 4;
const gone = (e: SeenEntity | undefined) => !e ? 'isn\'t in Home Assistant' : e.state === 'unavailable' || e.state === 'unknown' ? `is ${e.state}` : '';

function weather(seen: Seen, names: string[]): Check | null {
    const lines: string[] = [];
    let any = false;
    seen.cards.forEach((c, i) => {
        const id = c.kind === 'tracker' ? c.config.sun_entity : c.config.entity;
        if (typeof id !== 'string' || !id || OWN(id)) return;
        any = true;
        const wrong = gone(seen.states[id]);
        if (wrong) lines.push(`${names[i]}: ${id} ${wrong}.`);
    });
    if (!any) return null;
    return lines.length ? { id: 'weather', title: 'Weather and sun entities', level: 'look', lines }
        : { id: 'weather', title: 'Weather and sun entities', level: 'fine', lines: ['Every card\'s entity is in Home Assistant and reporting.'] };
}

function forecast(seen: Seen, names: string[]): Check | null {
    const lines: string[] = [];
    let any = false, level: CheckLevel = 'fine';
    seen.cards.forEach((c, i) => {
        if (c.kind === 'tracker' || !(c.kind === 'forecast' || c.config.show_forecast === true) || c.config.layout === 'nightstand') return;
        any = true;
        const id = c.config.entity;
        const entity = typeof id === 'string' && !OWN(id) ? seen.states[id] : undefined;
        const features = Number(entity?.attributes?.supported_features);
        if (entity && isFinite(features)) {
            if (!(features & (FORECAST_DAILY | FORECAST_HOURLY | FORECAST_TWICE_DAILY))) { level = 'look'; lines.push(`${names[i]}: ${id} has no forecast, so the card shows today alone.`); return; }
            if (!(features & FORECAST_HOURLY)) { level = 'look'; lines.push(`${names[i]}: ${id} has no hourly forecast, so there's no hourly row: the card shows what turns and a rail that steps by days.`); return; }
        }
        if (c.kind === 'weather' && !c.fc) {
            // Not drawn yet (its file is on its way), or the wall, which lays the forecast out its own way
            if (level === 'fine') level = 'unknown';
            lines.push(`${names[i]}: can't tell how much of the forecast it shows.`);
        } else if (c.kind === 'weather' && !c.config.compact && (c.fc === 'none' || c.fc === 'bare')) {
            level = 'look';
            lines.push(`${names[i]}: too short for the hourly row, so it shows what turns and the rail to drag. Give it eight rows, and one more with a note.`);
        } else if (c.kind === 'weather' && (c.fc === 'row' || c.fc === 'glyphs')) {
            lines.push(`${names[i]}: a little short, so the row has dropped its ${c.fc === 'row' ? 'icons and buttons' : 'buttons'}. Eight rows show all of it.`);
        }
    });
    if (!any) return null;
    return { id: 'forecast', title: 'Forecast', level, lines: lines.length ? lines : ['Every forecast has its hourly row.'] };
}

function note(seen: Seen, names: string[]): Check | null {
    const lines: string[] = [];
    let any = false;
    seen.cards.forEach((c, i) => {
        const from = typeof c.config.note_entity === 'string' ? c.config.note_entity : '';
        if (c.kind !== 'weather' || !(from || c.config.show_note === true) || c.config.compact || c.config.layout === 'nightstand') return;
        any = true;
        if (from) {
            const wrong = gone(seen.states[from]);
            if (wrong) { lines.push(`${names[i]}: its note's entity, ${from}, ${wrong}.`); return; }
        } else if (!seen.components.includes('ai_task')) {
            lines.push(`${names[i]}: the note needs an AI Task (Home Assistant 2025.8 or later), set up in Settings → System → AI.`);
            return;
        }
        if (c.note === 'none') lines.push(`${names[i]}: no room for its note. It asks for one row more than the card without it.`);
    });
    if (!any) return null;
    return lines.length ? { id: 'note', title: 'Weather note', level: 'look', lines } : { id: 'note', title: 'Weather note', level: 'fine', lines: ['Every note has its source and its room.'] };
}

function entities(seen: Seen, names: string[]): Check | null {
    const lines: string[] = [];
    let any = false;
    seen.cards.forEach((c, i) => {
        const main = c.kind === 'tracker' ? c.config.sun_entity : c.config.entity;
        // The weather or sun and the note's entity have checks of their own; the gestures name entities that aren't the card's to read
        const { tap_action: _t, hold_action: _h, double_tap_action: _d, note_entity: _n, ...rest } = c.config as Record<string, unknown>;
        const named = [...entitiesNamed(rest)].filter(id => id !== main && !OWN(id));
        if (named.length) any = true;
        const missing = named.filter(id => gone(seen.states[id]));
        if (missing.length) lines.push(`${names[i]}: ${missing.map(id => `${id} ${gone(seen.states[id])}`).join('; ')}.`);
    });
    if (!any) return null;
    return lines.length ? { id: 'entities', title: 'Sensors', level: 'look', lines } : { id: 'entities', title: 'Sensors', level: 'fine', lines: ['Every sensor the cards name is in Home Assistant and reporting.'] };
}

function webgl(seen: Seen, names: string[]): Check | null {
    const using = seen.cards.map((c, i) => ({ c, name: names[i] })).filter(x => x.c.config.use_webgl === true);
    if (!using.length) return null;
    if (seen.webgl2 === false) return { id: 'webgl', title: 'WebGL', level: 'look', lines: [`This browser has no WebGL 2, so ${list(using.map(x => x.name))} ${using.length === 1 ? 'draws' : 'draw'} the standard rain and snow.`] };
    if (seen.files['animated-weather-card-webgl'] === 'failed') return { id: 'webgl', title: 'WebGL', level: 'look', lines: ['Its file didn\'t load (see Files), so the standard rain and snow are drawn.'] };
    if (seen.webgl2 === null) return { id: 'webgl', title: 'WebGL', level: 'unknown', lines: ['Can\'t tell from here whether this browser has WebGL 2.'] };
    return { id: 'webgl', title: 'WebGL', level: 'fine', lines: ['This browser has WebGL 2. It\'s used while it rains, snows or hails.'] };
}

/** Every check that applies to this page, in the order someone would rule things out; each card by its name, or by the names given */
export function runChecks(seen: Seen, names: string[] = cardNames(seen.cards)): Check[] {
    return [motion(seen, names), page(seen), files(seen), weather(seen, names), forecast(seen, names), note(seen, names), entities(seen, names), webgl(seen, names)]
        .filter((c): c is Check => !!c);
}

/** The checks in a few words, for the section's header: all clear, or how many to look at */
export function checksSummary(checks: readonly Check[]): string {
    const look = checks.filter(c => c.level === 'look').length;
    if (!look) return checks.some(c => c.level === 'unknown') ? 'Nothing wrong that it can see' : 'All clear';
    return `${look} to look at`;
}

/** Options whose value says nothing about who or where: shown as they are in a report */
const PLAIN = new Set(['type', 'layout', 'color_palette', 'hero', 'seasonal', 'seasonal_lights_style', 'forecast_metric', 'forecast_graph', 'modal_palette', 'engine_mode',
    'flight_label', 'note_tone', 'night', 'cloud_shapes', 'temperature_unit', 'wind_speed_unit', 'direction', 'daylight_delta', 'cards',
    'temperature_size', 'clock_size', 'condition_size', 'readings_size', 'forecast_size']);
const PLACE = new Set(['latitude', 'longitude']);

/** A card's options for a report: what's set, with the values that identify no one. Entities, names, places and notes are "set" */
export function optionsLine(config: Readonly<Record<string, unknown>>): string {
    return Object.keys(config).map(key => {
        const v = config[key];
        if (typeof v === 'boolean' || (typeof v === 'number' && !PLACE.has(key)) || (typeof v === 'string' && PLAIN.has(key))) return `${key}: ${v}`;
        return `${key}: set`;
    }).join(', ');
}

/** The other files the page loaded, each with the version it said or how its load stands: "planes 1.7.0, note failed" */
function otherFiles(seen: Seen): string {
    const files = Object.entries(seen.files).map(([name, state]) => {
        const short = name.replace('animated-weather-card-', '');
        if (state !== 'ready') return `${short} ${state}`;
        return `${short} ${seen.fileVersions[name] ?? '(no version)'}`;
    });
    return files.length ? files.join(', ') : 'none loaded';
}

/**
 * What to paste into an issue: the versions, the browser, each card's kind and options, and what the checks found.
 * No entity ids, names, coordinates, calendars or note text.
 */
export function reportText(seen: Seen, env: { userAgent: string; viewport: string; language: string }): string {
    const mark = { fine: 'ok', look: 'LOOK', unknown: '?' } as const;
    // Each card by its kind and a number, the same in the list and in the findings, since what it shows isn't said
    const counts = new Map<string, number>();
    const names = seen.cards.map(c => { const n = (counts.get(c.kind) ?? 0) + 1; counts.set(c.kind, n); return `${KIND[c.kind]} ${n}`; });
    const checks = runChecks(seen, names);
    // Longest first, so one id that starts another is taken whole
    const ids = [...new Set(seen.cards.flatMap(c => [...entitiesNamed(c.config)]))].sort((a, b) => b.length - a.length);
    return [
        `Animated Weather Card ${seen.versions.card ?? '?'} (dev card ${seen.versions.dev}), Home Assistant ${seen.haVersion ?? '?'}`,
        `Other files: ${otherFiles(seen)}`,
        `Browser: ${env.userAgent}`,
        `Viewport: ${env.viewport}, language ${env.language}`,
        `Page: ${seen.page.hidden ? 'hidden' : 'visible'}, ${seen.page.focused ? 'in front' : 'not in front'}, reduced motion ${seen.page.reduced ? 'on' : 'off'}`,
        '',
        'Cards:',
        ...seen.cards.map((c, i) => `- ${names[i]}: ${c.motion ?? 'n/a'}${c.fc ? `, forecast ${c.fc}` : ''}${c.note ? `, note ${c.note}` : ''} | ${optionsLine(c.config)}`),
        '',
        'Checks:',
        ...checks.flatMap(c => [`[${mark[c.level]}] ${c.title}`, ...c.lines.map(l => `    ${redact(l)}`)]),
    ].join('\n');

    /** A check's line with each entity the cards name down to its domain ("sensor.…") */
    function redact(line: string): string {
        let out = line;
        for (const id of ids) out = out.split(id).join(`${id.split('.')[0]}.…`);
        return out;
    }
}
