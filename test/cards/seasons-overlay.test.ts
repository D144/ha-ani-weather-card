import { describe, it, expect, afterEach, vi } from 'vitest';
import { attachLights, attachSeasons, AURORA_MAX, LANTERN, LANTERN_COLORS, LIGHT_COLORS, lightsScale, snowDrift, stringLights, DRIFT_PX, LIGHTS_REACH_PX, LIGHT_COLOR, MAX_SHELLS, SWAG_MAX_PX, SWAG_MIN_PX } from '../../src/seasons-overlay';
import type { LightsHost, SeasonEffect, SeasonsHost, SeasonsOverlay } from '../../src/seasons';

let paused = false;
/** The test host's clock, which a test can move, and how long its sun has been down */
let clock = { hour: 21, minute: 0 };
let dark: number | undefined;
function host(config: object = {}, { night = true, still = false, sky = 'clear-night', phase = 'night', month = 12, day = 10, celsius = 20 as number | undefined, aurora = 0.6, hour = 21, minute = 0, darkHours = undefined as number | undefined } = {}) {
    clock = { hour, minute };
    dark = darkHours;
    paused = false;
    const element = document.createElement('div');
    element.innerHTML = `<div class="animated-weather-card ${sky}" data-phase="${phase}"><div class="animation-layer"></div><div class="main-weather-info"><div>Home</div></div></div>`;
    Object.defineProperty(element, 'clientWidth', { value: 353 });
    document.body.appendChild(element);
    const h: SeasonsHost = {
        element, config: () => config as never, date: () => ({ month: clock.hour < 12 && month === 12 && day === 31 ? 1 : month, day: clock.hour < 12 && month === 12 && day === 31 ? 1 : day, ...clock }),
        night: () => night, still: () => still, paused: () => paused, wind: () => 12, celsius: () => celsius, aurora: () => aurora, darkHours: () => dark,
    };
    return h;
}

describe('the seasons\' drawings', () => {
    let overlay: SeasonsOverlay | undefined;
    let el: HTMLElement | undefined;
    const start = (config: object, seasons: SeasonEffect[], options = {}) => {
        const h = host(config, options);
        el = h.element;
        overlay = attachSeasons(h);
        overlay.update(seasons);
        return h.element;
    };

    afterEach(() => {
        overlay?.destroy();
        el?.remove();
        overlay = el = undefined;
        vi.useRealTimers();
    });

    it('strings the lights in swags of their own widths, a bulb about every 21 px, inside the card\'s padding', () => {
        const html = stringLights(353);
        const widths = [...html.matchAll(/class="awc-swag" style="left:[\d.]+px;width:([\d.]+)px/g)].map(m => Number(m[1]));
        expect(widths.length).toBeGreaterThanOrEqual(4);
        // No two swags alike, each within its range (fitted to the card), all inside the rounded corners
        expect(new Set(widths).size).toBe(widths.length);
        for (const w of widths) { expect(w).toBeGreaterThan(SWAG_MIN_PX * 0.8); expect(w).toBeLessThan(SWAG_MAX_PX * 1.25); }
        expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(353 - 20, 0);
        const bulbs = html.match(/class="awc-bulb/g)!.length;
        expect(bulbs).toBeGreaterThanOrEqual(13);
        expect(bulbs).toBeLessThanOrEqual(19);
        // Most burn steadily; a few flicker
        const blinking = (html.match(/awc-blink/g) ?? []).length;
        expect(blinking).toBeGreaterThan(0);
        expect(blinking).toBeLessThan(bulbs / 2);
        // The card's least padding is 16 px, where its first line of text starts: a bulb's foot is above it
        expect(LIGHTS_REACH_PX).toBeLessThan(16);
        for (const m of html.matchAll(/class="awc-bulb[^"]*" style="left:[\d.]+px;top:([\d.]+)px/g)) expect(Number(m[1]) + 6.8).toBeLessThanOrEqual(LIGHTS_REACH_PX);
        // The same string each time it's strung, so a resize doesn't reshuffle it
        expect(stringLights(353)).toBe(html);
        // A wall's string is larger, as its padding is
        expect(lightsScale(353)).toBe(1);
        expect(lightsScale(730)).toBe(1.5);
    });

    it('lights them one warm white, with no other colour on the card', () => {
        const element = start({ seasonal: 'christmas' }, ['christmas']);
        const css = element.querySelector('style')!.textContent!;
        expect(css).toContain(LIGHT_COLOR);
        for (const old of ['#ff6a5c', '#62d98c', '#6cb6ff']) expect(css).not.toContain(old);
        // Unlit by day, and still on a still card
        expect(css).toContain('.animated-weather-card:is([data-phase="day"]:not([data-awc-phase]), [data-awc-phase="day"]) .awc-lit { display: none; }');
        // By the hour a card is dragged to, before the card's own: no rule is left on the card's phase alone
        expect(css).not.toMatch(/\[data-phase="[a-z]+"\] \.awc-(lit|glass|wire|bulb)/);
        expect(css).toMatch(/\.awc-seasons\[data-still\] \.awc-swag, [^{]*\{ animation: none; \}/);
    });

    it('strings colours instead with seasonal_lights_style: multi, no two neighbours alike, and warm white otherwise', () => {
        const warm = stringLights(353);
        expect(warm).not.toContain('--awc-c:');
        const html = stringLights(353, LIGHT_COLORS);
        const picked = [...html.matchAll(/--awc-c:(#[0-9a-f]{6});--awc-t:(#[0-9a-f]{6});--awc-h:([\d, ]+);/g)];
        expect(picked).toHaveLength(html.match(/class="awc-bulb/g)!.length);
        const known = LIGHT_COLORS.map(c => c[0]);
        for (const [, glass] of picked) expect(known).toContain(glass);
        expect(new Set(picked.map(m => m[1])).size).toBe(LIGHT_COLORS.length);
        for (let i = 1; i < picked.length; i++) expect(picked[i][1], `bulb ${i}`).not.toBe(picked[i - 1][1]);
        // The same wire and the same bulbs in the same places: only their colour differs
        expect(html.replace(/--awc-c:[^"]*?--awc-w:#[0-9a-f]{6};/g, '').replace(/ awc-dyed/g, '')).toBe(warm);
        // In the order a string of them comes, and each with a heart of its own colour, never white
        const order = LIGHT_COLORS.map(c => c[0]);
        const at = order.indexOf(picked[0][1]);
        picked.forEach((m, i) => expect(m[1], `bulb ${i}`).toBe(order[(at + i) % order.length]));
        expect(html).not.toContain('--awc-w:#fff;');
        // The card asks for them by the option, and strings them again when it changes
        const element = start({ seasonal: 'christmas', seasonal_lights_style: 'multi' }, ['christmas']);
        expect(element.querySelector<HTMLElement>('.awc-bulb')!.style.getPropertyValue('--awc-c')).not.toBe('');
        overlay!.destroy();
        expect(start({ seasonal: 'christmas' }, ['christmas']).querySelector<HTMLElement>('.awc-bulb')!.style.getPropertyValue('--awc-c')).toBe('');
    });

    it('hangs them in the card\'s decorative layer at Christmas, and takes them down when the season ends', () => {
        const element = start({ seasonal: 'auto' }, ['christmas']);
        expect(element.querySelector('.animation-layer > .awc-seasons')).not.toBeNull();
        // The lights have a layer of their own beside it, in front of the clouds, and as decorative
        const front = element.querySelector('.animation-layer + .awc-seasons-front, .animation-layer ~ .awc-seasons-front')!;
        expect(front).not.toBeNull();
        expect(front.getAttribute('aria-hidden')).toBe('true');
        expect(front.querySelectorAll('.awc-bulb').length).toBeGreaterThan(0);
        overlay!.update([]);
        expect(element.querySelector('.awc-seasons')).toBeNull();
    });

    it('has no lights with seasonal_lights off, on the compact strip, or for the new year alone', () => {
        expect(start({ seasonal_lights: false }, ['christmas']).querySelectorAll('.awc-bulb')).toHaveLength(0);
        overlay!.destroy();
        expect(start({ compact: true }, ['christmas']).querySelectorAll('.awc-bulb')).toHaveLength(0);
        overlay!.destroy();
        expect(start({}, ['new_year']).querySelectorAll('.awc-bulb')).toHaveLength(0);
    });

    it('keeps the lights still on a still card, and flies nothing over it', () => {
        vi.useFakeTimers();
        const element = start({ seasonal: 'christmas' }, ['christmas', 'new_year'], { still: true });
        expect(element.querySelector('.awc-seasons')!.hasAttribute('data-still')).toBe(true);
        expect(element.querySelectorAll('.awc-bulb').length).toBeGreaterThan(0);
        vi.advanceTimersByTime(60 * 60_000);
        expect(element.querySelector('.awc-sleigh')).toBeNull();
        expect(element.querySelector('.awc-fireworks')).toBeNull();
    });

    it('flies the sleigh over a night sky soon after a season set by name starts, one at a time', () => {
        vi.useFakeTimers();
        const element = start({ seasonal: 'christmas' }, ['christmas']);
        vi.advanceTimersByTime(25_000);
        expect(element.querySelectorAll('.awc-sleigh')).toHaveLength(1);
        expect(element.querySelector('.awc-sleigh .awc-nose')).not.toBeNull();
        // The drawing is the bundle's own markup, with no text from anywhere else
        expect(element.querySelector('.awc-sleigh svg')!.getAttribute('aria-hidden')).toBe('true');
    });

    it('keeps the sleigh and the fireworks to a night sky that could show them', () => {
        vi.useFakeTimers();
        const cases: [object, object][] = [
            [{}, { night: false }], [{}, { sky: 'foggy' }], [{}, { sky: 'stormy' }], [{}, { sky: 'pouring' }],
            [{ seasonal_flyovers: false, seasonal_sky: false }, {}],
        ];
        for (const [config, options] of cases) {
            const element = start({ seasonal: 'christmas', ...config }, ['christmas', 'new_year'], options);
            vi.advanceTimersByTime(30_000);
            expect(element.querySelector('.awc-sleigh'), JSON.stringify(options)).toBeNull();
            expect(element.querySelector('.awc-fireworks'), JSON.stringify(options)).toBeNull();
            overlay!.destroy();
            element.remove();
        }
    });

    it('sends shells up over the new year\'s night sky on one canvas, a few at a time, but not on a theme\'s background or the strip', () => {
        vi.useFakeTimers();
        const element = start({ seasonal: 'new_year' }, ['new_year']);
        vi.advanceTimersByTime(2_600);
        const canvas = element.querySelector<HTMLCanvasElement>('canvas.awc-fireworks')!;
        expect(canvas).not.toBeNull();
        expect(canvas.getAttribute('aria-hidden')).toBe('true');
        // The canvas keeps to the open sky: right of the words, under the lights, above the readings
        expect(parseFloat(canvas.style.left)).toBeGreaterThanOrEqual(100);
        expect(parseFloat(canvas.style.top)).toBeGreaterThanOrEqual(LIGHTS_REACH_PX);
        let most = 0;
        let dark = 0;
        for (let t = 0; t < 600; t++) {
            vi.advanceTimersByTime(100);
            const up = Number(canvas.dataset.shells);
            most = Math.max(most, up);
            // Every star burns out, and the sky is dark again between volleys
            if (most > 0 && up === 0) dark++;
        }
        expect(most).toBeGreaterThan(0);
        expect(most).toBeLessThanOrEqual(MAX_SHELLS);
        expect(dark).toBeGreaterThan(0);
        expect(element.querySelectorAll('canvas')).toHaveLength(1);
        overlay!.destroy();
        for (const config of [{ color_palette: 'theme' }, { compact: true }]) {
            const other = start({ seasonal: 'new_year', ...config }, ['new_year']);
            vi.advanceTimersByTime(8_000);
            expect(other.querySelector('.awc-fireworks')).toBeNull();
            overlay!.destroy();
            other.remove();
        }
    });

    it('draws the sleigh as a team that gallops, each animal its own group on its own beat', () => {
        vi.useFakeTimers();
        const element = start({ seasonal: 'christmas' }, ['christmas']);
        vi.advanceTimersByTime(25_000);
        const sleigh = element.querySelector('.awc-sleigh')!;
        expect(sleigh.querySelectorAll('.awc-deer')).toHaveLength(3);
        expect(sleigh.querySelectorAll('.awc-legs-a')).toHaveLength(3);
        expect(sleigh.querySelectorAll('.awc-legs-b')).toHaveLength(3);
        expect(new Set([...sleigh.querySelectorAll<SVGElement>('.awc-deer')].map(d => d.style.getPropertyValue('--awc-late'))).size).toBe(3);
        expect(sleigh.querySelector('use')).toBeNull();
        // The driver wears his hat, red with a white band and bobble, brighter than the silhouette under it
        const hat = sleigh.querySelector('.awc-sled .awc-hat')!;
        expect(hat.querySelector('path')!.getAttribute('fill')).toBe('#e2463c');
        expect(hat.querySelector('circle')!.getAttribute('fill')).toBe('#fff');
        const css = element.querySelector('style')!.textContent!;
        expect(css).toContain('.awc-pale { opacity: 0.55; }');
        expect(css).toContain('.awc-hat { opacity: 0.95; }');
        // Nothing in the drawing is a hairline at a phone's size
        for (const m of sleigh.innerHTML.matchAll(/stroke-width="([\d.]+)"/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(1.1);
    });

    it('shows nothing on a bedside clock at night', () => {
        vi.useFakeTimers();
        const h = host({ seasonal: 'christmas' });
        el = h.element;
        h.element.querySelector('.animated-weather-card')!.setAttribute('data-qn-night', '');
        overlay = attachSeasons(h);
        overlay.update(['christmas', 'new_year']);
        vi.advanceTimersByTime(30_000);
        expect(h.element.querySelector('.awc-sleigh')).toBeNull();
        expect(h.element.querySelector('.awc-fireworks')).toBeNull();
        expect(h.element.querySelector('style')!.textContent).toContain('[data-qn-night] .awc-seasons { display: none; }');
    });

    it('settles snow along the card\'s foot, and none on the string, while it snows, and lets it melt when it stops', async () => {
        const element = start({ seasonal: 'christmas' }, ['christmas'], { sky: 'snowy' });
        const root = element.querySelector('.awc-seasons')!;
        expect(root.hasAttribute('data-snowing')).toBe(true);
        expect(element.querySelector('.awc-swag .awc-snow')).toBeNull();
        expect(element.querySelectorAll('svg.awc-drift.awc-snow')).toHaveLength(2);
        // It has volume: it grows from the bottom, and never fades in
        const css = element.querySelector('style')!.textContent!;
        expect(css).toContain('.awc-snow { transform: scaleY(0); transform-origin: 50% 100%;');
        expect(css).not.toMatch(/\.awc-snow \{[^}]*opacity/);
        // The snow stops: the card changes its condition in place, and the overlay follows without being told
        const card = element.querySelector('.animated-weather-card')!;
        card.classList.replace('snowy', 'cloudy');
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(root.hasAttribute('data-snowing')).toBe(false);
        // What settled is still drawn, so it can fade
        expect(element.querySelector('svg.awc-drift')).not.toBeNull();
        card.classList.replace('cloudy', 'snowy-rainy');
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(root.hasAttribute('data-snowing')).toBe(true);
    });

    it('keeps the drift inside the card\'s padding, banked into the corners, the same each time', () => {
        // Under the last line of text there are at least 16 px
        expect(DRIFT_PX).toBeLessThan(16);
        const drift = snowDrift(353);
        expect(drift.match(/height="6"/g)).toHaveLength(2);
        const front = drift.slice(drift.indexOf('awc-drift-front')).match(/ d="(M[^"V]+)V/)![1];
        const tops = [...front.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])]);
        for (const [, y] of tops) { expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(DRIFT_PX); }
        // Full height at each corner, lower along the foot
        expect(tops[0][1]).toBe(0);
        expect(tops.at(-1)![1]).toBeLessThan(0.5);
        expect(Math.max(...tops.map(t => t[1]))).toBeGreaterThan(1.5);
        expect(snowDrift(353)).toBe(drift);
    });

    it('settles no snow with seasonal_snow off, on the strip, or under a sky that doesn\'t snow; sleet doesn\'t settle', () => {
        expect(start({ seasonal_snow: false }, ['christmas'], { sky: 'snowy' }).querySelector('.awc-snow')).toBeNull();
        overlay!.destroy();
        expect(start({ compact: true }, ['christmas'], { sky: 'snowy' }).querySelector('.awc-snow')).toBeNull();
        overlay!.destroy();
        for (const sky of ['clear-night', 'rainy', 'sleety']) {
            const element = start({}, ['christmas'], { sky });
            expect(element.querySelector('.awc-seasons')!.hasAttribute('data-snowing'), sky).toBe(false);
            overlay!.destroy();
            element.remove();
        }
        // Without the lights, the drift alone
        const element = start({ seasonal_lights: false }, ['christmas'], { sky: 'snowy' });
        expect(element.querySelector('.awc-wire')).toBeNull();
        expect(element.querySelector('svg.awc-drift')).not.toBeNull();
    });

    it('lights one bright star in a clear night sky on Christmas Eve, and on no other night of the season', () => {
        vi.useFakeTimers();
        const eve = (date: object, config: object = {}, options: object = {}) => {
            const h = host({ seasonal: 'auto', ...config }, options);
            h.date = () => ({ month: 12, day: 24, hour: 22, minute: 0, ...date });
            el = h.element;
            overlay = attachSeasons(h);
            overlay.update(['christmas']);
            vi.advanceTimersByTime(50);
            const on = !!h.element.querySelector('.awc-star[data-on]');
            overlay.destroy();
            h.element.remove();
            return on;
        };
        expect(eve({})).toBe(true);
        expect(eve({ day: 25, hour: 3 })).toBe(true);
        expect(eve({ day: 23 })).toBe(false);
        expect(eve({ day: 25, hour: 7 })).toBe(false);
        // A season set by name shows it on any clear night, to try it out
        expect(eve({ day: 10 }, { seasonal: 'christmas' })).toBe(true);
        // Only a clear night sky has stars to outshine
        expect(eve({}, {}, { sky: 'cloudy' })).toBe(false);
        expect(eve({}, {}, { night: false })).toBe(false);
        expect(eve({}, { color_palette: 'theme' })).toBe(false);
        expect(eve({}, { compact: true })).toBe(false);
        expect(eve({}, { seasonal_sky: false })).toBe(false);
    });

    it('strings lanterns at Halloween: orange, or orange, violet and green, and no snow settles on them', () => {
        const element = start({ seasonal: 'halloween' }, ['halloween'], { sky: 'snowy' });
        const bulbs = [...element.querySelectorAll<HTMLElement>('.awc-bulb')];
        expect(bulbs.length).toBeGreaterThan(10);
        for (const bulb of bulbs) expect(bulb.style.getPropertyValue('--awc-c')).toBe(LANTERN[0][0]);
        expect(element.querySelector('.awc-snow')).toBeNull();
        expect(element.querySelector('.awc-seasons')!.hasAttribute('data-snowing')).toBe(false);
        overlay!.destroy();
        const many = start({ seasonal: 'halloween', seasonal_lights_style: 'multi' }, ['halloween']);
        const colours = new Set([...many.querySelectorAll<HTMLElement>('.awc-bulb')].map(b => b.style.getPropertyValue('--awc-c')));
        expect([...colours].sort()).toEqual([...new Set(LANTERN_COLORS.map(c => c[0]))].sort());
        // Two orange to each violet, and no green
        const all = [...many.querySelectorAll<HTMLElement>('.awc-bulb')].map(b => b.style.getPropertyValue('--awc-c'));
        expect(all.filter(c => c === LANTERN[0][0]).length).toBeGreaterThan(all.length / 2);
        // Lanterns are globes, further apart than the Christmas bulbs, and some flicker as candles do
        expect(many.querySelectorAll('.awc-bulb.awc-globe')).toHaveLength(all.length);
        expect(many.querySelectorAll('.awc-globe.awc-blink').length).toBeGreaterThan(1);
        expect(all.length).toBeLessThan(stringLights(400).match(/class="awc-bulb/g)!.length);
        // No two lanterns quite one size, and the violet's heart is violet
        expect(new Set([...many.querySelectorAll<HTMLElement>('.awc-globe')].map(g => g.style.getPropertyValue('--awc-s'))).size).toBeGreaterThan(3);
        expect(LANTERN_COLORS[2][3]).toBe('#c4a8ff');
        // No star and no fireworks at Halloween
        expect(many.querySelector('.awc-star')).toBeNull();
    });

    it('flies a witch on her broom at Halloween, where the sleigh flies at Christmas', () => {
        vi.useFakeTimers();
        const element = start({ seasonal: 'halloween' }, ['halloween']);
        // The stand-in for GSAP never finishes a flight, so a flock that went first is taken out of the sky by hand
        for (let t = 0; t < 80 && !element.querySelector('.awc-sleigh'); t++) {
            vi.advanceTimersByTime(500);
            element.querySelectorAll('.awc-bat').forEach(bat => bat.remove());
        }
        const witch = element.querySelector('.awc-sleigh')!;
        expect(witch).not.toBeNull();
        expect(witch.querySelector('svg')!.getAttribute('viewBox')).toBe('0 -6 72 34');
        // Her cape flutters between two shapes; she has no reindeer, no red nose and no hat of Santa's
        expect(witch.querySelectorAll('.awc-cape')).toHaveLength(2);
        expect(witch.querySelector('.awc-deer, .awc-nose, .awc-hat')).toBeNull();
        expect(witch.querySelector<HTMLElement>('.awc-dust')!.style.getPropertyValue('--awc-dust')).toBe('#d9c8ff');
        for (const m of witch.innerHTML.matchAll(/stroke-width="([\d.]+)"/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(1.1);
    });

    it('never has the witch and the bats in the sky together', () => {
        vi.useFakeTimers();
        const element = start({ seasonal: 'halloween' }, ['halloween']);
        for (let t = 0; t < 1200; t++) {
            vi.advanceTimersByTime(500);
            expect(!!element.querySelector('.awc-bat') && !!element.querySelector('.awc-sleigh'), `at ${t / 2}s`).toBe(false);
        }
    });

    it('sends a small flock of bats about the open sky at dusk and at night, and none by day or on a still card', () => {
        vi.useFakeTimers();
        for (const options of [{ phase: 'dusk', night: false }, { phase: 'night', night: true }]) {
            const element = start({ seasonal: 'halloween' }, ['halloween'], options);
            // The first flock comes within seconds, unless the witch is about to fly: then they wait for the next
            let bats = element.querySelectorAll('.awc-bat');
            for (let t = 0; t < 240 && !bats.length; t++) {
                vi.advanceTimersByTime(500);
                // The stand-in for GSAP never finishes a pass, so the witch is taken out of the sky by hand
                element.querySelector('.awc-sleigh')?.remove();
                bats = element.querySelectorAll('.awc-bat');
            }
            expect(bats.length, options.phase).toBeGreaterThanOrEqual(3);
            expect(bats.length).toBeLessThanOrEqual(5);
            // Each beats its wings, on its own beat
            expect(bats[0].querySelector('.awc-wing-a')).not.toBeNull();
            expect(bats[0].querySelector('.awc-wing-b')).not.toBeNull();
            // One flock at a time
            vi.advanceTimersByTime(60_000);
            expect(element.querySelectorAll('.awc-bat').length).toBeLessThanOrEqual(5);
            overlay!.destroy();
            element.remove();
        }
        for (const [config, options] of [[{}, { phase: 'day', night: false }], [{}, { still: true }], [{ seasonal_flyovers: false }, {}], [{}, { sky: 'foggy' }]] as [object, object][]) {
            const element = start({ seasonal: 'halloween', ...config }, ['halloween'], options);
            vi.advanceTimersByTime(60_000);
            expect(element.querySelector('.awc-bat'), JSON.stringify(options)).toBeNull();
            expect(element.querySelector('.awc-sleigh'), JSON.stringify(options)).toBeNull();
            overlay!.destroy();
            element.remove();
        }
    });

    it('flies or fires its season at once when asked, as the dev card\'s button does', () => {
        vi.useFakeTimers();
        const sleigh = start({ seasonal: 'christmas' }, ['christmas']);
        overlay!.show!();
        expect(sleigh.querySelectorAll('.awc-sleigh')).toHaveLength(1);
        overlay!.destroy();
        sleigh.remove();
        const witch = start({ seasonal: 'halloween' }, ['halloween']);
        overlay!.show!();
        expect(witch.querySelector('.awc-sleigh .awc-cape')).not.toBeNull();
        // Again while she's up: the bats can't share her sky, so nothing more
        overlay!.show!();
        expect(witch.querySelectorAll('.awc-sleigh')).toHaveLength(1);
        expect(witch.querySelector('.awc-bat')).toBeNull();
        overlay!.destroy();
        witch.remove();
        const sky = start({ seasonal: 'new_year' }, ['new_year']);
        overlay!.show!();
        expect(Number(sky.querySelector<HTMLCanvasElement>('.awc-fireworks')!.dataset.shells)).toBeGreaterThan(0);
        overlay!.destroy();
        sky.remove();
        // Under a sky that couldn't show it, nothing
        const day = start({ seasonal: 'christmas' }, ['christmas'], { night: false });
        overlay!.show!();
        expect(day.querySelector('.awc-sleigh')).toBeNull();
    });

    it('takes down what was crossing the sky when the card restarts its weather, and keeps the lights and the snow', () => {
        vi.useFakeTimers();
        const card = start({ seasonal: 'christmas' }, ['christmas'], { sky: 'snowy' });
        overlay!.show!();
        expect(card.querySelector('.awc-sleigh')).not.toBeNull();
        const lights = card.querySelector('.awc-seasons-front');
        const drift = card.querySelector('.awc-drift-back');
        overlay!.land();
        expect(card.querySelector('.awc-sleigh, .awc-moon-clip')).toBeNull();
        overlay!.update(['christmas']);
        expect(card.querySelector('.awc-seasons-front')).toBe(lights);
        expect(card.querySelector('.awc-drift-back')).toBe(drift);
        expect(drift).not.toBeNull();
    });

    it('sends a shooting star now and then for the meteor showers, the Geminids or the Perseids by the date, across a clear or partly cloudy night alone', () => {
        vi.useFakeTimers();
        for (const [month, sky] of [[12, 'clear-night'], [12, 'partly-cloudy'], [8, 'clear-night'], [1, 'clear-night']] as const) {
            const element = start({ seasonal: 'meteors' }, ['meteors'], { sky, month });
            // No lights of its own, and nothing before the first
            expect(element.querySelector('.awc-bulb')).toBeNull();
            expect(element.querySelector('.awc-meteor')).toBeNull();
            // By name the first comes within seconds
            vi.advanceTimersByTime(7500);
            const star = element.querySelector<HTMLElement>('.awc-meteor');
            expect(star, sky).not.toBeNull();
            // In the sky's own layer, behind the clouds and the words
            expect(star!.closest('.awc-season-sky')).not.toBeNull();
            expect(parseFloat(star!.style.width)).toBeGreaterThan(10);
            // The card restarting its weather takes it down
            overlay!.land();
            expect(element.querySelector('.awc-meteor, .awc-meteor-train')).toBeNull();
            overlay!.destroy();
            element.remove();
        }
        for (const [config, options] of [[{}, { night: false, phase: 'day', sky: 'sunny' }], [{}, { still: true }], [{ seasonal_sky: false }, {}], [{ color_palette: 'theme' }, {}], [{ compact: true }, {}], [{}, { sky: 'cloudy' }], [{}, { sky: 'foggy' }]] as [object, object][]) {
            const element = start({ seasonal: 'meteors', ...config }, ['meteors'], options);
            vi.advanceTimersByTime(120_000);
            overlay!.show!();
            expect(element.querySelector('.awc-meteor'), JSON.stringify([config, options])).toBeNull();
            overlay!.destroy();
            element.remove();
        }
        // The dev card's button sends one at once
        const now = start({ seasonal: 'meteors' }, ['meteors']);
        overlay!.show!();
        expect(now.querySelectorAll('.awc-meteor')).toHaveLength(1);
    });

    /** Watch the fireworks for a while: the shells sent up, counted as each new one appears */
    let watched: HTMLElement | undefined;
    let before = 0;
    /** A sky tall enough for a show: jsdom's own is a low one */
    const tall = (element: HTMLElement) => { Object.defineProperty(element.querySelector('.awc-season-sky')!, 'offsetHeight', { value: 320 }); return element; };
    const watch = (element: HTMLElement, seconds: number) => {
        // Shells sent before this look at the card aren't new ones
        if (watched !== element) { watched = element; before = 0; }
        let most = 0;
        const canvas = () => element.querySelector<HTMLCanvasElement>('.awc-fireworks');
        for (let t = 0; t < seconds * 10; t++) {
            vi.advanceTimersByTime(100);
            most = Math.max(most, Number(canvas()?.dataset.shells ?? 0));
        }
        const total = Number(canvas()?.dataset.sent ?? 0);
        const sent = total - before;
        before = total;
        return { sent, most };
    };

    it('fires a few volleys as each hour of New Year\'s Eve\'s dark starts, and none between', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 11, 31, 20, 59, 30));
        const element = start({ seasonal: 'auto' }, ['christmas', 'new_year'], { day: 31, hour: 20, minute: 59 });
        expect(watch(element, 25).sent).toBe(0);
        // The hour turns, and the overlay sees it without the card's word
        clock = { hour: 21, minute: 0 };
        const hour = watch(element, 40);
        expect(hour.sent).toBeGreaterThanOrEqual(3);
        expect(hour.most).toBeLessThanOrEqual(MAX_SHELLS);
        // Then the dark, until the next hour
        clock = { hour: 21, minute: 1 };
        expect(watch(element, 120).sent).toBe(0);
        clock = { hour: 21, minute: 30 };
        expect(watch(element, 120).sent).toBe(0);
        clock = { hour: 22, minute: 0 };
        expect(watch(element, 70).sent).toBeGreaterThanOrEqual(3);
        // The new year's volleys have no confetti
        expect(element.querySelector<HTMLCanvasElement>('.awc-fireworks')!.dataset.confetti).toBeUndefined();
    });

    it('gives a card seen a few minutes into the hour its volleys, and not one seen later', () => {
        vi.useFakeTimers();
        const late = start({ seasonal: 'auto' }, ['new_year'], { day: 31, hour: 21, minute: 7 });
        expect(watch(late, 30).sent).toBeGreaterThanOrEqual(3);
        overlay!.destroy();
        late.remove();
        const later = start({ seasonal: 'auto' }, ['new_year'], { day: 31, hour: 21, minute: 20 });
        expect(watch(later, 30).sent).toBe(0);
        overlay!.destroy();
        later.remove();
        // Not before the sky is dark
        const day = start({ seasonal: 'auto' }, ['new_year'], { day: 31, hour: 18, minute: 0, night: false, phase: 'dusk' });
        expect(watch(day, 30).sent).toBe(0);
    });

    it('starts the new year\'s show as midnight strikes, and ends it a quarter of an hour on', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 50));
        const element = start({ seasonal: 'auto' }, ['christmas', 'new_year'], { day: 31, hour: 23, minute: 59 });
        expect(watch(element, 9).sent).toBe(0);
        clock = { hour: 0, minute: 0 };
        // Within two seconds of the minute's turn
        expect(watch(element, 2).sent).toBeGreaterThan(0);
        // A show: far more than an hour's few
        expect(watch(element, 50).sent).toBeGreaterThan(12);
        clock = { hour: 0, minute: 7 };
        expect(watch(element, 60).sent).toBeGreaterThan(8);
        clock = { hour: 0, minute: 15 };
        watch(element, 12);
        expect(watch(element, 120).sent).toBe(0);
    });

    it('opens the new year on a salvo across the sky, and closes its quarter of an hour on one, with nothing after', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 58));
        const element = tall(start({ seasonal: 'auto' }, ['christmas', 'new_year'], { day: 31, hour: 23, minute: 59 }));
        watch(element, 1.5);
        clock = { hour: 0, minute: 0 };
        // More at once than any other minute has: a shell for each the sky holds
        const opening = watch(element, 2.5);
        expect(opening.sent).toBeGreaterThan(MAX_SHELLS);
        overlay!.destroy();
        element.remove();
        // The last minute: the closing salvo at 52 s, and the dark from 56 s
        vi.setSystemTime(new Date(2027, 0, 1, 0, 14, 49));
        const last = tall(start({ seasonal: 'auto' }, ['new_year'], { day: 31, hour: 0, minute: 14 }));
        watch(last, 3);
        expect(watch(last, 3.5).sent).toBeGreaterThan(MAX_SHELLS);
        watch(last, 0.6);
        expect(watch(last, 3).sent).toBe(0);
        clock = { hour: 0, minute: 15 };
        expect(watch(last, 20).sent).toBe(0);
    });

    it('sends nothing up in the moment before the closing salvo, and opens a phone\'s new year on three shells', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2027, 0, 1, 0, 14, 49, 600));
        const last = tall(start({ seasonal: 'auto' }, ['new_year'], { day: 31, hour: 0, minute: 14 }));
        expect(watch(last, 2.2).sent).toBe(0);
        expect(watch(last, 3.5).sent).toBeGreaterThan(MAX_SHELLS);
        overlay!.destroy();
        last.remove();
        // Under a low sky the closing salvo is a phone's five shells
        vi.setSystemTime(new Date(2027, 0, 1, 0, 14, 49, 600));
        const low = start({ seasonal: 'auto' }, ['new_year'], { day: 31, hour: 0, minute: 14 });
        watch(low, 2.2);
        expect(watch(low, 3.5).sent).toBe(5);
        overlay!.destroy();
        low.remove();
        vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 58));
        const phone = tall(start({ seasonal: 'auto' }, ['new_year'], { day: 31, hour: 23, minute: 59 }));
        Object.defineProperty(phone.querySelector('.awc-season-sky')!, 'offsetWidth', { value: 353 });
        watch(phone, 1.5);
        clock = { hour: 0, minute: 0 };
        // The salvo alone, before the minute's first volley
        expect(watch(phone, 1.2).sent).toBe(3);
    });

    it('keeps a national day\'s volleys to the hours of the first of the night, and ends each with one confetti shell', () => {
        vi.useFakeTimers();
        // An hour after sunset: the hour's volleys
        const element = start({ seasonal: 'auto' }, ['national_day'], { month: 7, day: 14, hour: 23, minute: 0, darkHours: 1.2 });
        const first = watch(element, 40);
        expect(first.sent).toBeGreaterThanOrEqual(5);
        // The confetti shell goes up whatever is still in the sky: a willow may be
        expect(first.most).toBeLessThanOrEqual(MAX_SHELLS + 1);
        expect(element.querySelector<HTMLCanvasElement>('.awc-fireworks')!.dataset.confetti).toBe('1');
        overlay!.destroy();
        element.remove();
        // Long after sunset there are none
        const late = start({ seasonal: 'auto' }, ['national_day'], { month: 12, day: 1, hour: 23, minute: 0, darkHours: 6.4 });
        expect(watch(late, 40).sent).toBe(0);
        overlay!.destroy();
        late.remove();
        // Where the card doesn't know its sun, the clock's hours from eight
        const early = start({ seasonal: 'auto' }, ['national_day'], { month: 12, day: 1, hour: 19, minute: 0 });
        expect(watch(early, 40).sent).toBe(0);
        overlay!.destroy();
        early.remove();
        const eight = start({ seasonal: 'auto' }, ['national_day'], { month: 12, day: 1, hour: 20, minute: 0 });
        expect(watch(eight, 40).sent).toBeGreaterThan(0);
    });

    it('fires a display on a national day, well apart, where the new year\'s fireworks are', () => {
        vi.useFakeTimers();
        const sky = start({ seasonal: 'auto' }, ['national_day']);
        overlay!.show!();
        expect(Number(sky.querySelector<HTMLCanvasElement>('.awc-fireworks')!.dataset.shells)).toBeGreaterThan(0);
        overlay!.destroy();
        sky.remove();
        // None with the sky's own switch off, by day or on the theme palette
        for (const [config, options] of [[{ seasonal_sky: false }, {}], [{}, { night: false, phase: 'day', sky: 'sunny' }], [{ color_palette: 'theme' }, {}]] as [object, object][]) {
            const element = start({ seasonal: 'national_day', ...config }, ['national_day'], options);
            vi.advanceTimersByTime(60_000);
            expect(Number(element.querySelector<HTMLCanvasElement>('.awc-fireworks')?.dataset.shells ?? 0), JSON.stringify([config, options])).toBe(0);
            overlay!.destroy();
            element.remove();
        }
    });

    it('sends up sky lanterns one after another under a night sky, a few at once, and takes them down with the weather', () => {
        vi.useFakeTimers();
        const element = start({ seasonal: 'lanterns' }, ['lanterns']);
        expect(element.querySelector('.awc-skylantern')).toBeNull();
        vi.advanceTimersByTime(4500);
        expect(element.querySelectorAll('.awc-skylantern').length).toBeGreaterThanOrEqual(1);
        // The stand-in for GSAP never lands one, so the sky fills to its most and no further
        vi.advanceTimersByTime(300_000);
        expect(element.querySelectorAll('.awc-skylantern')).toHaveLength(5);
        expect(element.querySelector('.awc-skylantern .awc-skylantern-paper')).not.toBeNull();
        overlay!.land();
        expect(element.querySelector('.awc-skylantern')).toBeNull();
        overlay!.destroy();
        element.remove();
        for (const [config, options] of [[{ seasonal_sky: false }, {}], [{}, { night: false, phase: 'day', sky: 'sunny' }], [{}, { still: true }], [{}, { sky: 'foggy' }], [{ compact: true }, {}]] as [object, object][]) {
            const none = start({ seasonal: 'lanterns', ...config }, ['lanterns'], options);
            vi.advanceTimersByTime(60_000);
            overlay!.show!();
            expect(none.querySelector('.awc-skylantern'), JSON.stringify([config, options])).toBeNull();
            overlay!.destroy();
            none.remove();
        }
    });

    it('brings out fireflies from dusk on a warm, dry evening, and by name whatever the thermometer says', () => {
        const flies = (config: object, options: object) => {
            const element = start({ seasonal: 'auto', ...config }, ['fireflies'], options);
            const count = element.querySelectorAll('.awc-firefly').length;
            overlay!.destroy();
            element.remove();
            return count;
        };
        expect(flies({}, { phase: 'dusk', night: false, sky: 'sunny' })).toBeGreaterThanOrEqual(5);
        expect(flies({}, {})).toBeGreaterThanOrEqual(5);
        expect(flies({}, {})).toBeLessThanOrEqual(8);
        // A cool evening has none, unless the season is set by name; nor a wet one, nor the day
        expect(flies({}, { celsius: 9 })).toBe(0);
        expect(flies({ seasonal: 'fireflies' }, { celsius: 9 })).toBeGreaterThanOrEqual(5);
        expect(flies({}, { celsius: undefined })).toBeGreaterThanOrEqual(5);
        expect(flies({}, { sky: 'rainy' })).toBe(0);
        expect(flies({}, { phase: 'day', night: false, sky: 'sunny' })).toBe(0);
        expect(flies({ seasonal_flyovers: false }, {})).toBe(0);
        expect(flies({}, { still: true })).toBe(0);
        expect(flies({ color_palette: 'theme' }, {})).toBe(0);
    });

    it('hangs the aurora behind everything in a clear or partly cloudy night sky, as bright as it\'s strong', () => {
        const element = start({}, ['aurora'], { aurora: 1 });
        const aurora = element.querySelector<HTMLElement>('.awc-aurora')!;
        expect(aurora).not.toBeNull();
        expect(aurora.parentElement!.firstElementChild).toBe(aurora);
        expect(aurora.querySelectorAll('.awc-curtain')).toHaveLength(5);
        // Over the card's words every curtain is dimmed
        for (const curtain of aurora.querySelectorAll<HTMLElement>('.awc-curtain')) expect(Number(curtain.style.opacity)).toBeLessThanOrEqual(1);
        expect(aurora.dataset.light).toBe('1.00');
        overlay!.destroy();
        element.remove();
        const faint = start({}, ['aurora'], { aurora: 0.2 });
        expect(faint.querySelector<HTMLElement>('.awc-aurora')!.dataset.light).toBe('0.48');
        overlay!.destroy();
        faint.remove();
        // No more light than the card's quiet text can take
        expect(AURORA_MAX).toBeLessThan(0.28);
        for (const [config, options] of [[{}, { aurora: 0 }], [{}, { night: false, phase: 'day', sky: 'sunny' }], [{}, { sky: 'cloudy' }], [{ color_palette: 'theme' }, {}]] as [object, object][]) {
            const none = start(config, ['aurora'], options);
            expect(none.querySelector('.awc-aurora'), JSON.stringify([config, options])).toBeNull();
            overlay!.destroy();
            none.remove();
        }
    });

    it('holds its timers while the card is paused, and picks up again after', () => {
        vi.useFakeTimers();
        const element = start({ seasonal: 'christmas' }, ['christmas']);
        paused = true;
        overlay!.pause();
        vi.advanceTimersByTime(60_000);
        expect(element.querySelector('.awc-sleigh')).toBeNull();
        // The card draws itself again while paused and hands the same seasons over: still nothing
        overlay!.update(['christmas']);
        vi.advanceTimersByTime(60_000);
        expect(element.querySelector('.awc-sleigh')).toBeNull();
        // Seen again, with no resume() (the card's restart path): the pass that came due flies a moment later
        paused = false;
        overlay!.update(['christmas']);
        vi.advanceTimersByTime(2_500);
        expect(element.querySelector('.awc-sleigh')).not.toBeNull();
    });
});

describe('the lights alone, for a card with no sky layers', () => {
    let frame: HTMLElement;
    const state = { multi: false, phase: 'night', theme: false, still: false };
    const start = () => {
        Object.assign(state, { multi: false, phase: 'night', theme: false, still: false });
        const card = document.createElement('div');
        card.style.backgroundColor = 'rgb(255, 255, 255)';
        frame = document.createElement('div');
        frame.className = 'st-lights';
        Object.defineProperty(frame, 'clientWidth', { value: 353 });
        card.appendChild(frame);
        document.body.appendChild(card);
        const host: LightsHost = { frame, card, multi: () => state.multi, phase: () => state.phase, theme: () => state.theme, still: () => state.still };
        return attachLights(host);
    };
    afterEach(() => frame?.parentElement?.remove());
    /** Markup as the page hands it back once it's in an element */
    const asDrawn = (html: string) => { const el = document.createElement('div'); el.innerHTML = html; return el.innerHTML; };

    it('strings the weather card\'s own lights in the frame, with their CSS, and nothing of the sky', () => {
        const lights = start();
        expect(frame.childElementCount).toBe(0);
        lights.update('christmas');
        expect(frame.querySelector('.awc-season-lights')!.innerHTML).toBe(asDrawn(stringLights(353)));
        expect(frame.querySelector('style')!.textContent).toContain('.awc-bulb');
        expect(frame.querySelector('.awc-season-sky, .awc-snow')).toBeNull();
        expect(frame.querySelector('.awc-seasons')!.getAttribute('aria-hidden')).toBe('true');
        // The lights' CSS reads the sky's phase and the palette from a card above them: the frame stands in
        expect(frame.classList.contains('animated-weather-card')).toBe(true);
        expect(frame.classList.contains('st-lights')).toBe(true);
        expect(frame.dataset.phase).toBe('night');
        // Still air: the tracker has no wind
        expect(frame.querySelector('.awc-season-lights')!.hasAttribute('data-calm')).toBe(true);
        lights.destroy();
    });

    it('follows the season, the colours, the phase, the palette and a still card', () => {
        const lights = start();
        lights.update('halloween');
        expect(frame.querySelector('.awc-season-lights')!.innerHTML).toBe(asDrawn(stringLights(353, LANTERN, true)));
        state.multi = true;
        lights.update('halloween');
        expect(frame.querySelector('.awc-season-lights')!.innerHTML).toBe(asDrawn(stringLights(353, LANTERN_COLORS, true)));
        lights.update('christmas');
        expect(frame.querySelector('.awc-season-lights')!.innerHTML).toBe(asDrawn(stringLights(353, LIGHT_COLORS)));
        Object.assign(state, { phase: 'day', theme: true, still: true });
        lights.update('christmas');
        expect(frame.dataset.phase).toBe('day');
        expect(frame.classList.contains('theme-colors')).toBe(true);
        const root = frame.querySelector('.awc-seasons')!;
        expect(root.hasAttribute('data-still')).toBe(true);
        expect(root.getAttribute('data-ground')).toBe('light');
        lights.destroy();
    });

    it('takes them down, and leaves the frame as it found it', () => {
        const lights = start();
        lights.update('christmas');
        lights.update(null);
        expect(frame.childElementCount).toBe(0);
        expect(frame.className).toBe('st-lights');
        lights.update('christmas');
        expect(frame.querySelectorAll('.awc-bulb').length).toBeGreaterThan(8);
        lights.destroy();
        expect(frame.childElementCount).toBe(0);
    });
});
