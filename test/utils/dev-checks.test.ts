import { describe, it, expect } from 'vitest';
import { runChecks, checksSummary, cardNames, optionsLine, reportText, type Seen, type SeenCard } from '../../src/dev-checks';

const card = (over: Partial<SeenCard> = {}): SeenCard => ({ kind: 'weather', config: { entity: 'weather.home' }, motion: 'moving', moved: true, ...over });
const weatherEntity = (features = 3, state = 'cloudy') => ({ state, attributes: { supported_features: features } });
const seen = (over: Partial<Seen> = {}): Seen => ({
    cards: [card()],
    states: { 'weather.home': weatherEntity(), 'sun.sun': { state: 'above_horizon' } },
    components: ['ai_task'],
    haVersion: '2026.12.0',
    page: { hidden: false, focused: true, reduced: false },
    ticking: true,
    files: {},
    fileVersions: {},
    mainScripts: 1,
    versions: { card: '1.6.0', dev: '1.6.0' },
    webgl2: true,
    ...over,
});
const find = (s: Seen, id: string) => runChecks(s).find(c => c.id === id);

describe('the dev card\'s checks', () => {
    it('are all clear on a page with nothing wrong, and list only what applies to it', () => {
        const checks = runChecks(seen());
        expect(checks.map(c => c.id)).toEqual(['motion', 'page', 'files', 'weather']);
        expect(checks.every(c => c.level === 'fine')).toBe(true);
        expect(checksSummary(checks)).toBe('All clear');
        expect(find(seen(), 'motion')!.lines).toEqual(['1 card moving.']);
        expect(find(seen(), 'files')!.lines).toEqual(['Version 1.6.0.']);
    });

    it('name each card by its kind and what it shows, numbered where two are alike', () => {
        expect(cardNames([card(), card(), card({ kind: 'forecast' }), card({ kind: 'tracker', config: { sun_entity: 'sun.sun' } }), card({ config: { entity: 'weather.awc_dev' } })]))
            .toEqual(['Weather card (weather.home) #1', 'Weather card (weather.home) #2', 'Forecast card (weather.home)', 'Sun tracker (sun.sun)', 'Weather card']);
    });

    it('say why a card is still: what needs a look apart from what\'s as it should be', () => {
        const held = find(seen({ cards: [card({ motion: 'reduced' }), card({ motion: 'hidden', config: { entity: 'weather.b' } })], states: { 'weather.home': weatherEntity(), 'weather.b': weatherEntity() } }), 'motion')!;
        expect(held.level).toBe('look');
        expect(held.lines[0]).toMatch(/^Weather card \(weather\.home\): still, because this browser or app asks for reduced motion\..*Animator duration scale/);
        expect(held.lines[1]).toBe('Weather card (weather.b): still, because the page says its tab is hidden, so the card is paused.');
        const resting = find(seen({ cards: [card({ motion: 'off' }), card({ motion: 'offscreen' }), card({ motion: 'paused' }), card({ motion: 'background' }), card({ kind: 'forecast', motion: 'sky' })] }), 'motion')!;
        expect(resting.level).toBe('fine');
        expect(resting.lines).toHaveLength(5);
        expect(resting.lines.join(' ')).toMatch(/animate is off.*a forecast card without weather_effects.*Pause all.*off screen.*auto_pause/);
    });

    it('catch a card that says it moves while nothing on it does, which a card\'s own word can\'t', () => {
        const stuck = find(seen({ cards: [card({ moved: false })], ticking: false }), 'motion')!;
        expect(stuck.level).toBe('look');
        expect(stuck.lines).toEqual(['Weather card (weather.home) should be moving, but nothing on it has changed for a few seconds. The cards\' animation clock isn\'t running either, as on a page the browser has put to sleep.']);
        // A clear sky has nothing to watch: no claim either way
        expect(find(seen({ cards: [card({ moved: null })] }), 'motion')!.level).toBe('fine');
    });

    it('can\'t tell of a card that doesn\'t say, which comes from an older file, and say so of that file', () => {
        const old = seen({ cards: [card({ motion: undefined })], versions: { dev: '1.6.1' } });
        expect(find(old, 'motion')).toMatchObject({ level: 'unknown', lines: ['Weather card (weather.home): can\'t tell. It comes from an older file than the dev card\'s (see Files).'] });
        expect(find(old, 'files')).toMatchObject({ level: 'look', lines: [expect.stringMatching(/older copy than the dev card's file \(1\.6\.1\), from a cache/)] });
        expect(find(seen({ cards: [] }), 'motion')).toMatchObject({ level: 'unknown', lines: ['No cards on this page yet.'] });
    });

    it('say what the page tells the cards', () => {
        expect(find(seen({ page: { hidden: true, focused: false, reduced: true } }), 'page')).toMatchObject({ level: 'look', lines: [expect.stringContaining('hidden'), expect.stringContaining('reduced motion')] });
        expect(find(seen({ page: { hidden: false, focused: false, reduced: false } }), 'page')!.lines).toEqual(['Visible, not in front, motion allowed.']);
    });

    it('catch the card loaded twice, a file that didn\'t load and an old copy in a cache', () => {
        const check = find(seen({ mainScripts: 2, files: { 'animated-weather-card-forecast': 'failed', 'animated-weather-card-planes': 'ready' }, versions: { card: '1.5.0', dev: '1.6.0' } }), 'files')!;
        expect(check.level).toBe('look');
        expect(check.lines[0]).toMatch(/loaded 2 times.*Remove one of the resources/);
        expect(check.lines[1]).toBe('animated-weather-card-forecast.js (the forecast and the clock) didn\'t load. On a manual install it has to sit next to animated-weather-card.js.');
        expect(check.lines[2]).toMatch(/The card is 1\.5\.0 and the dev card's file 1\.6\.0/);
        expect(find(seen({ files: { 'animated-weather-card-forecast': 'ready', 'animated-weather-card-planes': 'ready' },
            fileVersions: { 'animated-weather-card-forecast': '1.6.0', 'animated-weather-card-planes': '1.6.0' } }), 'files')!.lines).toEqual(['Version 1.6.0, with forecast and planes loaded.']);
    });

    it('catch an old copy of another file beside the card', () => {
        const files = {
            'animated-weather-card-planes': 'ready', 'animated-weather-card-seasons': 'ready', 'animated-weather-card-forecast': 'ready',
            'animated-weather-card-note': 'loading', 'animated-weather-card-dev': 'ready',
        } as const;
        // The planes from before the files said their version, the seasons from another, the forecast the card's own;
        // a file still loading has said nothing yet, and the dev card's own file is compared with the card already
        const fileVersions = { 'animated-weather-card-seasons': '1.5.0', 'animated-weather-card-forecast': '1.6.0', 'animated-weather-card-dev': '1.6.0' };
        const check = find(seen({ files, fileVersions }), 'files')!;
        expect(check.level).toBe('look');
        expect(check.lines).toEqual([
            'animated-weather-card-planes.js (the planes) is an older copy than the card (1.6.0), from a cache or left beside it by an earlier install. Reload the page; in the Companion app, reset the frontend cache. On a manual install, copy every file of the release, not only animated-weather-card.js.',
            'animated-weather-card-seasons.js (the seasons) is 1.5.0 and the card 1.6.0: one of them is an old copy, from a cache or an earlier install. Reload the page; in the Companion app, reset the frontend cache. On a manual install, copy every file of the release, not only animated-weather-card.js.',
        ]);
        // With no version from the card itself, against the dev card's
        const old = find(seen({ files: { 'animated-weather-card-planes': 'ready' }, fileVersions: { 'animated-weather-card-planes': '1.6.0' }, versions: { dev: '1.6.0' } }), 'files')!;
        expect(old.lines).toHaveLength(1);
        expect(old.lines[0]).toMatch(/^animated-weather-card\.js is an older copy/);
        // An old card's own files say no version either: only the card against the dev card is said
        const stale = find(seen({ files: { 'animated-weather-card-planes': 'ready' }, versions: { card: '1.6.0', dev: '1.7.0' } }), 'files')!;
        expect(stale.lines).toHaveLength(1);
        expect(stale.lines[0]).toMatch(/^The card is 1\.6\.0 and the dev card's file 1\.7\.0/);
        // One that says a version other than the card's is said whatever the dev card's
        expect(find(seen({ files: { 'animated-weather-card-planes': 'ready' }, fileVersions: { 'animated-weather-card-planes': '1.7.0' }, versions: { card: '1.6.0', dev: '1.7.0' } }), 'files')!.lines[1])
            .toMatch(/^animated-weather-card-planes\.js \(the planes\) is 1\.7\.0 and the card 1\.6\.0/);
    });

    it('catch an entity that\'s gone or not reporting, by card', () => {
        const check = find(seen({ cards: [card({ config: { entity: 'weather.gone' } }), card({ kind: 'tracker', config: { sun_entity: 'sun.sun' } }), card({ config: { entity: 'weather.home' } })],
            states: { 'weather.home': weatherEntity(3, 'unavailable'), 'sun.sun': { state: 'above_horizon' } } }), 'weather')!;
        expect(check).toMatchObject({ level: 'look', lines: ['Weather card (weather.gone): weather.gone isn\'t in Home Assistant.', 'Weather card (weather.home): weather.home is unavailable.'] });
        // The dev card's own weather and a place's computed sun are no entity of Home Assistant's
        expect(find(seen({ cards: [card({ config: { entity: 'weather.awc_dev' } }), card({ kind: 'tracker', config: { sun_entity: 'sun.awc_44.6_26.1' } })] }), 'weather')).toBeUndefined();
    });

    it('say why a forecast has no hourly row: the entity, or the room', () => {
        const fc = (over: Partial<SeenCard>, features = 3) => find(seen({ cards: [card({ config: { entity: 'weather.home', show_forecast: true }, ...over })], states: { 'weather.home': weatherEntity(features) } }), 'forecast')!;
        expect(fc({ fc: 'full' })).toMatchObject({ level: 'fine', lines: ['Every forecast has its hourly row.'] });
        expect(fc({ fc: 'none' }).lines[0]).toMatch(/too short for the hourly row.*Give it eight rows/);
        expect(fc({ fc: 'bare' }).level).toBe('look');
        expect(fc({ fc: 'glyphs' })).toMatchObject({ level: 'fine', lines: [expect.stringContaining('dropped its buttons')] });
        expect(fc({ fc: 'none' }, 1).lines[0]).toMatch(/has no hourly forecast/);
        expect(fc({ fc: 'none' }, 0).lines[0]).toMatch(/has no forecast, so the card shows today alone/);
        // Not drawn yet, or the wall: no claim
        expect(fc({})).toMatchObject({ level: 'unknown', lines: ['Weather card (weather.home): can\'t tell how much of the forecast it shows.'] });
        // No card with a forecast: no check
        expect(find(seen(), 'forecast')).toBeUndefined();
    });

    it('say why a note is missing: its entity, the AI Task, or the room', () => {
        const noted = (config: object, over: Partial<Seen> = {}, c: Partial<SeenCard> = {}) => find(seen({ cards: [card({ config: { entity: 'weather.home', ...config }, ...c })], ...over }), 'note');
        expect(noted({ show_note: true })).toMatchObject({ level: 'fine' });
        expect(noted({ show_note: true }, { components: [] })!.lines[0]).toMatch(/needs an AI Task \(Home Assistant 2025\.8 or later\)/);
        expect(noted({ note_entity: 'sensor.summary' })!.lines[0]).toBe('Weather card (weather.home): its note\'s entity, sensor.summary, isn\'t in Home Assistant.');
        expect(noted({ show_note: true }, {}, { note: 'none' })!.lines[0]).toMatch(/no room for its note/);
        // The strip and the nightstand have no note
        expect(noted({ show_note: true, compact: true })).toBeUndefined();
    });

    it('catch a sensor a card names that isn\'t there, and leave the gestures\' entities alone', () => {
        const check = find(seen({ cards: [card({ config: { entity: 'weather.home', uv_entity: 'sensor.uv', readings: [{ type: 'sensor', entity: 'sensor.co2' }], tap_action: { action: 'toggle', entity: 'light.hall' } } })],
            states: { 'weather.home': weatherEntity(), 'sensor.co2': { state: '612' } } }), 'entities')!;
        expect(check).toMatchObject({ level: 'look', lines: ['Weather card (weather.home): sensor.uv isn\'t in Home Assistant.'] });
    });

    it('say whether WebGL can be used, only where a card asks for it', () => {
        expect(find(seen(), 'webgl')).toBeUndefined();
        const cards = [card({ config: { entity: 'weather.home', use_webgl: true } })];
        expect(find(seen({ cards }), 'webgl')!.level).toBe('fine');
        expect(find(seen({ cards, webgl2: false }), 'webgl')).toMatchObject({ level: 'look', lines: [expect.stringContaining('no WebGL 2')] });
        expect(find(seen({ cards, webgl2: null }), 'webgl')!.level).toBe('unknown');
        expect(checksSummary(runChecks(seen({ cards, webgl2: null })))).toBe('Nothing wrong that it can see');
    });

    it('write a report with the options that identify no one, and no entity, name or place', () => {
        expect(optionsLine({ type: 'custom:animated-weather-card', entity: 'weather.home', name: 'Home', latitude: 44.6, show_forecast: true, plane_speed: 0.5, layout: 'nightstand', note_calendar: ['calendar.family'] }))
            .toBe('type: custom:animated-weather-card, entity: set, name: set, latitude: set, show_forecast: true, plane_speed: 0.5, layout: nightstand, note_calendar: set');
        const s = seen({ cards: [card({ config: { entity: 'weather.gone', uv_entity: 'sensor.my_uv', name: 'Snagov' }, fc: 'none', note: 'line' }), card({ config: { entity: 'weather.other' } })], states: {},
            files: { 'animated-weather-card-forecast': 'ready', 'animated-weather-card-planes': 'ready', 'animated-weather-card-note': 'failed' },
            fileVersions: { 'animated-weather-card-forecast': '1.6.0' } });
        const report = reportText(s, { userAgent: 'TestBrowser/1', viewport: '400 × 800 at 2x', language: 'en' });
        expect(report).toContain('Animated Weather Card 1.6.0 (dev card 1.6.0), Home Assistant 2026.12.0');
        expect(report).toContain('Other files: forecast 1.6.0, planes (no version), note failed');
        expect(reportText(seen(), { userAgent: 'TestBrowser/1', viewport: '400 × 800 at 2x', language: 'en' })).toContain('Other files: none loaded');
        expect(report).toContain('Browser: TestBrowser/1');
        expect(report).toContain('- Weather card 1: moving, forecast none, note line | entity: set, uv_entity: set, name: set');
        expect(report).toContain('[LOOK] Weather and sun entities');
        // The same names in the findings, so two cards can be told apart with nothing said of what they show
        expect(report).toContain('Weather card 1: weather.… isn\'t in Home Assistant');
        expect(report).toContain('Weather card 2: weather.… isn\'t in Home Assistant');
        expect(report).not.toMatch(/weather\.gone|weather\.other|sensor\.my_uv|Snagov/);
    });
});
