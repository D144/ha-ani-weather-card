import { describe, it, expect, vi, afterEach } from 'vitest';
import '../../src/sun-tracker-card';
import type { LightsHost } from '../../src/seasons';
import { sendHour } from '../../src/hour-link';

type Tracker = HTMLElement & { setConfig(config: object): void; hass: unknown };
type Views = { AnimatedWeatherCardSeasons?: unknown };

const hass = (elevation = 30, latitude = 52) => ({
    states: {
        'sun.sun': {
            entity_id: 'sun.sun',
            state: elevation >= 0 ? 'above_horizon' : 'below_horizon',
            attributes: {
                elevation, rising: false,
                next_rising: '2026-12-11T07:41:00Z', next_setting: '2026-12-10T15:42:00Z',
                next_dawn: '2026-12-11T07:02:00Z', next_dusk: '2026-12-10T16:21:00Z', next_noon: '2026-12-11T11:41:00Z',
            },
        },
    },
    config: { time_zone: 'UTC', latitude },
    locale: { language: 'en', time_zone: 'server' },
    localize: () => '',
    language: 'en',
});

/** The lights' part of the seasons bundle, as the tracker uses it */
class FakeLights {
    static made: FakeLights[] = [];
    updates: (string | null)[] = [];
    constructor(readonly host: LightsHost) { FakeLights.made.push(this); }
    update(season: string | null) { this.updates.push(season); }
    destroy() {}
}

describe('the sun tracker\'s seasonal lights', () => {
    afterEach(() => {
        vi.useRealTimers();
        document.body.innerHTML = '';
        document.head.querySelectorAll('script[src*="animated-weather-card-seasons"]').forEach(s => s.remove());
        delete (window as unknown as Views).AnimatedWeatherCardSeasons;
    });

    function mount(config: object = {}, at = '2026-12-10T11:00:00Z', { bundle = true, elevation = 30, latitude = 52 } = {}): Tracker {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(at));
        FakeLights.made = [];
        if (bundle) (window as unknown as Views).AnimatedWeatherCardSeasons = { attach: () => { throw new Error('the tracker has the lights alone'); }, lights: (host: LightsHost) => new FakeLights(host) };
        const tracker = document.createElement('animated-sun-tracker-card') as Tracker;
        tracker.setConfig({ sun_entity: 'sun.sun', ...config });
        document.body.appendChild(tracker);
        tracker.hass = hass(elevation, latitude);
        return tracker;
    }
    const frame = (tracker: Tracker) => tracker.shadowRoot!.querySelector('.st-card > .st-lights') as HTMLElement;
    const last = () => FakeLights.made[0]?.updates.at(-1);

    it('has none unless asked, and asks for no bundle', () => {
        mount({});
        expect(FakeLights.made).toHaveLength(0);
        mount({ seasonal: 'off' }, undefined, { bundle: false });
        expect(document.querySelector('script[src*="animated-weather-card-seasons"]')).toBeNull();
    });

    it('strings a season\'s lights in a frame of its own, first in the card, kept across renders', () => {
        const tracker = mount({ seasonal: 'christmas', title: 'Sun' });
        expect(FakeLights.made).toHaveLength(1);
        expect(last()).toBe('christmas');
        const host = FakeLights.made[0].host;
        expect(host.frame).toBe(frame(tracker));
        expect(tracker.shadowRoot!.querySelector('.st-card')!.firstElementChild).toBe(host.frame);
        expect(host.card.localName).toBe('ha-card');
        expect([host.multi(), host.theme(), host.still(), host.phase()]).toEqual([false, false, false, 'day']);
        tracker.hass = hass(-20);
        expect(frame(tracker)).toBe(host.frame);
        expect(FakeLights.made).toHaveLength(1);
        expect(host.phase()).toBe('night');
    });

    it('strings them on a tracker drawn before it was on the page, and again when it comes back', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-10T11:00:00Z'));
        FakeLights.made = [];
        (window as unknown as Views).AnimatedWeatherCardSeasons = { lights: (host: LightsHost) => new FakeLights(host) };
        const tracker = document.createElement('animated-sun-tracker-card') as Tracker;
        tracker.setConfig({ sun_entity: 'sun.sun', seasonal: 'auto' });
        tracker.hass = hass();
        expect(FakeLights.made).toHaveLength(0);
        document.body.appendChild(tracker);
        expect(last()).toBe('christmas');
        tracker.remove();
        expect(last()).toBeNull();
        document.body.appendChild(tracker);
        expect(FakeLights.made).toHaveLength(1);
        expect(last()).toBe('christmas');
    });

    it('follows the calendar with auto: Christmas and Halloween, and no other day', () => {
        mount({ seasonal: 'auto' }, '2026-12-10T11:00:00Z');
        expect(last()).toBe('christmas');
        mount({ seasonal: 'auto' }, '2026-10-30T11:00:00Z');
        expect(last()).toBe('halloween');
        mount({ seasonal: 'auto' }, '2026-07-10T11:00:00Z');
        expect(FakeLights.made).toHaveLength(0);
        // New Year's Eve is still Christmas's string; a season with no lights, by name, is none
        mount({ seasonal: 'auto' }, '2026-12-31T23:30:00Z');
        expect(last()).toBe('christmas');
        mount({ seasonal: 'new_year' });
        expect(FakeLights.made).toHaveLength(0);
    });

    it('takes its colours and its palette from the config, and stays still with animate: false', () => {
        mount({ seasonal: 'halloween', seasonal_lights_style: 'multi', color_palette: 'theme', animate: false });
        const host = FakeLights.made[0].host;
        expect(last()).toBe('halloween');
        expect([host.multi(), host.theme(), host.still()]).toEqual([true, true, true]);
    });

    it('lights them by the hour another card is dragged to, and by its own again when that card is home', () => {
        const tracker = mount({ seasonal: 'christmas' });
        const other = document.createElement('div');
        const at = new Date('2026-12-10T20:00:00Z').getTime();
        sendHour({ source: other, entity: 'weather.home', sun: 'sun.sun', at, temperature: null, sky: null, phase: 'night' });
        expect(frame(tracker).dataset.awcPhase).toBe('night');
        sendHour({ source: other, entity: 'weather.home', sun: 'sun.elsewhere', at, temperature: null, sky: null, phase: 'day' });
        expect(frame(tracker).dataset.awcPhase).toBe('night');
        sendHour({ source: other, entity: 'weather.home', sun: 'sun.sun', at: null, temperature: null, sky: null });
        expect(frame(tracker).hasAttribute('data-awc-phase')).toBe(false);
    });

    it('has none on the compact tracker, and takes them down when the season is turned off', () => {
        mount({ seasonal: 'christmas', compact: true });
        expect(FakeLights.made).toHaveLength(0);
        const tracker = mount({ seasonal: 'christmas' });
        expect(last()).toBe('christmas');
        tracker.setConfig({ sun_entity: 'sun.sun' });
        expect(last()).toBeNull();
        tracker.setConfig({ sun_entity: 'sun.sun', seasonal: 'christmas' });
        expect(last()).toBe('christmas');
        tracker.remove();
        expect(last()).toBeNull();
    });

    it('fetches the seasons bundle once, the first time a season with lights runs', () => {
        const tracker = mount({ seasonal: 'christmas' }, undefined, { bundle: false });
        const scripts = () => document.querySelectorAll('script[src*="animated-weather-card-seasons"]');
        expect(scripts()).toHaveLength(1);
        tracker.hass = hass(-20);
        tracker.hass = hass(20);
        expect(scripts()).toHaveLength(1);
    });

    it('leaves an older seasons bundle, which has no lights of its own, alone', () => {
        (window as unknown as Views).AnimatedWeatherCardSeasons = { attach: () => { throw new Error('not the tracker\'s'); } };
        const tracker = mount({ seasonal: 'christmas' }, undefined, { bundle: false });
        (window as unknown as Views).AnimatedWeatherCardSeasons = { attach: () => { throw new Error('not the tracker\'s'); } };
        expect(() => { tracker.hass = hass(-20); }).not.toThrow();
        expect(frame(tracker).childElementCount).toBe(0);
    });
});
