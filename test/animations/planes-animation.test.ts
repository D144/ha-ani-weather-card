import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PlanesAnimation, MAX_CONCURRENT_PLANES, PLANE_STAGGER_MS, LANE_HOLD_MAX_SEC, LANE_MARGIN_PX, FlyoverOptions, planeSpeed } from '../../src/planes-animation';
import type { FlightInfo } from '../../src/flight-tracker';
import { aircraftDrawing, type AircraftFamily } from '../../src/aircraft';

function makeCardElement(): HTMLElement {
    const host = document.createElement('div');
    host.innerHTML = `
        <div class="animated-weather-card">
            <div class="animation-layer">
                <div class="sun"></div>
                <div class="planes-layer"></div>
            </div>
        </div>
    `;
    document.body.appendChild(host);
    return host;
}

function flight(id: string, overrides: Partial<FlightInfo> = {}): FlightInfo {
    return {
        id,
        label: 'BA117',
        aircraftCode: 'B77W',
        originCity: 'London', originCode: 'LHR', destinationCity: 'New York', destinationCode: 'JFK',
        altitudeFt: 30000,
        groundSpeedKt: 450,
        heading: 90,
        verticalSpeed: 0,
        onGround: false,
        ...overrides,
    };
}

const DAY: FlyoverOptions = { night: false, showLabels: true };

type GsapMock = {
    set: ReturnType<typeof vi.fn>;
    timeline: ReturnType<typeof vi.fn>;
};
const gsap = (): GsapMock => (window as unknown as { AnimatedWeatherCardGsap: GsapMock }).AnimatedWeatherCardGsap;

/** Long enough for a plane held at the edge by one at its height to set out. */
function settle(): void {
    vi.advanceTimersByTime(LANE_HOLD_MAX_SEC * 1000);
}

/** Finish the n-th plane's timeline as if GSAP completed it. */
function completeTimeline(n: number): void {
    const vars = gsap().timeline.mock.calls[n][0] as { onComplete: () => void };
    vars.onComplete();
}

describe('PlanesAnimation', () => {
    let element: HTMLElement;
    let planes: PlanesAnimation;
    const planeEls = () => element.querySelectorAll('.planes-layer .plane-gsap');

    beforeEach(async () => {
        vi.useFakeTimers();
        element = makeCardElement();
        planes = new PlanesAnimation(element, { intensity: 1, scale: 1 }, { entity: 'weather.home' });
        await planes.start();
    });

    afterEach(async () => {
        await planes.destroy();
        element.remove();
        vi.useRealTimers();
    });

    it('does nothing before start', async () => {
        const idle = new PlanesAnimation(element, { intensity: 1, scale: 1 }, { entity: 'weather.home' });
        idle.flyOver([flight('a')], DAY);
        expect(planeEls()).toHaveLength(0);
        await idle.destroy();
    });

    it('adds a plane with a "flight · aircraft" label', () => {
        planes.flyOver([flight('a')], DAY);
        expect(planeEls()).toHaveLength(1);
        expect(element.querySelector('.plane-label')?.textContent).toBe('BA117 · B77W');
        expect(planes.activePlaneCount).toBe(1);
    });

    it('omits the label when labels are off or there is nothing to show', () => {
        planes.flyOver([flight('a')], { night: false, showLabels: false });
        planes.flyOver([flight('b', { label: '', aircraftCode: '' })], DAY);
        vi.advanceTimersByTime(PLANE_STAGGER_MS);
        expect(planeEls()).toHaveLength(2);
        expect(element.querySelector('.plane-label')).toBeNull();
    });

    it('tags a plane with its route, with its flight under it, or keeps the number when it has no route', () => {
        const ROUTE: FlyoverOptions = { ...DAY, labelMode: 'route' };
        planes.flyOver([flight('a')], ROUTE);
        expect(element.querySelector('.plane-label')?.textContent).toBe('London → New York');
        planes.flyOver([flight('b')], { ...DAY, labelMode: 'both' });
        settle();
        const both = element.querySelectorAll('.plane-label')[1];
        expect([...both.children].map(c => [c.className, c.textContent])).toEqual([['plane-route', 'London → New York'], ['plane-flight', 'BA117 · B77W']]);
        // Codes when the cities aren't known; the number when there's no route at all, as for a light aircraft
        planes.flyOver([flight('c', { originCity: '', destinationCity: '' })], ROUTE);
        settle();
        expect(element.querySelectorAll('.plane-label')[2].textContent).toBe('LHR → JFK');
        completeTimeline(0); completeTimeline(1); completeTimeline(2);
        planes.flyOver([flight('d', { label: 'N123AB', aircraftCode: 'C172', originCity: '', originCode: '', destinationCity: 'Lisbon', destinationCode: 'LIS' })], ROUTE);
        expect(element.querySelector('.plane-label')?.textContent).toBe('N123AB · C172');
    });

    it('flies a long city route as airport codes, so it reaches open sky before the plane leaves', () => {
        // jsdom lays nothing out: a 400 px card, and a route that would take more than its share
        const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
            return this.classList.contains('plane-route') ? 220 : 400;
        });
        planes.flyOver([flight('a', { originCity: 'Frankfurt am Main', originCode: 'FRA', destinationCity: 'Rio de Janeiro', destinationCode: 'GIG' })], { ...DAY, labelMode: 'route' });
        expect(element.querySelector('.plane-label')?.textContent).toBe('FRA → GIG');
        width.mockRestore();
    });

    it('flies slower or faster by plane_speed, every timing with it, and keeps the speed to 0.25 to 2', () => {
        const crossing = (n: number) => {
            const tl = gsap().timeline.mock.results[n].value as { to: ReturnType<typeof vi.fn> };
            return (tl.to.mock.calls[0][1] as { duration: number }).duration;
        };
        planes.flyOver([flight('a')], DAY);
        planes.flyOver([flight('b')], { ...DAY, speed: 0.5 });
        settle();
        expect(crossing(1)).toBeCloseTo(crossing(0) * 2, 5);
        expect([planeSpeed(0.25), planeSpeed(0.1), planeSpeed(5), planeSpeed('0.5'), planeSpeed('fast'), planeSpeed(undefined), planeSpeed(-1)]).toEqual([0.25, 0.25, 2, 0.5, 1, 1, 1]);
    });

    it('renders label text literally, never as HTML', () => {
        planes.flyOver([flight('a', { label: '<img src=x onerror=alert(1)>', aircraftCode: '' })], DAY);
        expect(element.querySelector('.plane-label img')).toBeNull();
        expect(element.querySelector('.plane-label')?.textContent).toBe('<img src=x onerror=alert(1)>');
        planes.flyOver([flight('b', { originCity: '<b>x</b>', destinationCity: '<script>' })], { ...DAY, labelMode: 'both' });
        settle();
        expect(element.querySelector('.plane-label b, .plane-label script')).toBeNull();
        expect(element.querySelectorAll('.plane-label')[1].querySelector('.plane-route')?.textContent).toBe('<b>x</b> → <script>');
    });

    it('hides an eastbound label until the plane clears the hero text, and fades a westbound one before it', () => {
        planes.flyOver([flight('east', { heading: 90, label: 'EAST1' }), flight('west', { heading: 270, label: 'WEST2' })], DAY);
        settle();
        const [eastLabel, westLabel] = [...element.querySelectorAll('.plane-label')];
        expect(gsap().set).toHaveBeenCalledWith(eastLabel, { opacity: 0 });
        expect(gsap().set).not.toHaveBeenCalledWith(westLabel, { opacity: 0 });
        const tlFor = (n: number) => gsap().timeline.mock.results[n].value as { to: ReturnType<typeof vi.fn> };
        expect(tlFor(0).to).toHaveBeenCalledWith(eastLabel, expect.objectContaining({ opacity: 0.72 }), expect.any(Number));
        expect(tlFor(1).to).toHaveBeenCalledWith(westLabel, expect.objectContaining({ opacity: 0 }), expect.any(Number));
    });

    describe('the open sky under the words', () => {
        // jsdom lays nothing out: a narrow card as measured on a wall display
        // (404 × 566), its place, temperature and a two-line note, and the
        // readings under them. `noteRight` and `readingsTop` change its shape.
        function layOut(noteRight: number, readingsTop: number): () => void {
            const info = document.createElement('div');
            info.className = 'weather-info';
            info.innerHTML = `
                <div class="main-weather-info">
                    <div class="location"></div><div class="temperature"></div><p class="weather-note"></p>
                </div>
                <div class="weather-attributes"></div>`;
            element.querySelector('.animated-weather-card')!.appendChild(info);
            const box = (top: number, bottom: number, left: number, right: number) =>
                ({ top, bottom, left, right, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
            const rects = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
                if (this.classList.contains('location')) return box(20, 40, 20, 60);
                if (this.classList.contains('temperature')) return box(44, 116, 16, 128);
                if (this.classList.contains('weather-note')) return box(156, 196, 20, noteRight);
                if (this.classList.contains('weather-attributes')) return box(readingsTop, 385, 20, 384);
                return box(0, 566, 0, 404);
            });
            // The card, and a plane's tag on it
            const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
                return this.classList.contains('plane-label') ? 90 : 404;
            });
            const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
                return this.classList.contains('plane-label') ? 12 : 566;
            });
            return () => { rects.mockRestore(); width.mockRestore(); height.mockRestore(); };
        }
        // planes_under_words: off unless asked
        const UNDER: FlyoverOptions = { ...DAY, underWords: true };
        // A departure climbing out at 4,700 ft, east, and an overflight at cruise
        const low = (id: string) => flight(id, { aircraftCode: 'A20N', altitudeFt: 4675, groundSpeedKt: 260, heading: 159, verticalSpeed: 2752 });
        const cruise = (id: string) => flight(id, { aircraftCode: 'B739', altitudeFt: 36000, groundSpeedKt: 460, heading: 60 });
        const startY = (id: string) => {
            const plane = element.querySelector(`.plane-gsap[data-flight-id="${id}"]`);
            const call = gsap().set.mock.calls.find(c => c[0] === plane);
            return (call![1] as { y: number }).y;
        };
        const dimmed = (id: string) => {
            const body = element.querySelector(`.plane-gsap[data-flight-id="${id}"] .plane-body`);
            return gsap().set.mock.calls.some(c => c[0] === body && (c[1] as { opacity?: number }).opacity === 0.35);
        };

        it('flies a plane that would cross the note in the open sky under it, at full strength', () => {
            const restore = layOut(384, 291);
            planes.flyOver([low('low')], UNDER);
            const y = startY('low');
            // Under the note (196 + 8) and above the readings (291 − 8)
            expect(y).toBeGreaterThanOrEqual(204);
            expect(y).toBeLessThan(283);
            expect(dimmed('low')).toBe(false);
            // Its tag shows as it comes onto the card, not once past the words
            const label = element.querySelector('.plane-gsap[data-flight-id="low"] .plane-label');
            const tl = gsap().timeline.mock.results[0].value as { to: ReturnType<typeof vi.fn> };
            const crossing = (tl.to.mock.calls[0][1] as { duration: number }).duration;
            const show = tl.to.mock.calls.find(c => c[0] === label);
            expect(show![2]).toBeLessThan(crossing * 0.2);
            restore();
        });

        it('keeps every plane in the sky without the option: a low one beside the temperature, dimmed behind it', () => {
            const restore = layOut(384, 291);
            planes.flyOver([low('low')], DAY);
            // Above the note (156), level with the temperature (44 to 116), which it passes behind
            expect(startY('low')).toBeGreaterThan(44);
            expect(startY('low')).toBeLessThan(116);
            expect(dimmed('low')).toBe(true);
            restore();
        });

        it('flies a five-row card\'s sky on a taller card, so low traffic isn\'t behind what the card adds under it', () => {
            // 566 px tall: a share of all of it would put this plane 173 px down, in the note
            const restore = layOut(384, 291);
            planes.flyOver([low('low')], DAY);
            planes.flyOver([cruise('high')], DAY);
            const share = (altitudeFt: number) => (34 - 28 * altitudeFt / 38000) / 100;
            expect(startY('low')).toBeCloseTo(share(4675) * 312, 5);
            expect(startY('high')).toBeCloseTo(share(36000) * 312, 5);
            restore();
            completeTimeline(0); completeTimeline(1);
            element.querySelector('.weather-info')?.remove();
            // A card no taller than that keeps the share of its own height (here jsdom's 200 px)
            planes.flyOver([low('short')], DAY);
            expect(startY('short')).toBeCloseTo(share(4675) * 200, 5);
        });

        it('keeps a cruising plane high, where it only brushes the temperature', () => {
            const restore = layOut(384, 291);
            planes.flyOver([cruise('high')], UNDER);
            expect(startY('high')).toBeLessThan(60);
            restore();
        });

        it('keeps higher planes higher in the lane', () => {
            const restore = layOut(384, 291);
            planes.flyOver([low('a'), flight('b', { aircraftCode: 'A20N', altitudeFt: 9000, groundSpeedKt: 300, heading: 100 })], UNDER);
            // The lane has room for one climbing plane's way at a time: the second waits for it
            settle();
            expect(startY('b')).toBeGreaterThanOrEqual(204);
            expect(startY('b')).toBeLessThan(startY('a'));
            restore();
        });

        it('leaves a plane its way, dimmed behind the words, where the words cover less of it or no lane fits', () => {
            // A short note: the text ends early, so the plane crosses most of the card in open sky
            let restore = layOut(150, 291);
            planes.flyOver([low('short')], UNDER);
            expect(startY('short')).toBeLessThan(200);
            expect(dimmed('short')).toBe(true);
            restore();
            completeTimeline(0);
            element.querySelector('.weather-info')?.remove();
            // The readings right under the note: no room for the plane and its tag
            restore = layOut(384, 215);
            planes.flyOver([low('tight')], UNDER);
            expect(startY('tight')).toBeLessThan(200);
            expect(dimmed('tight')).toBe(true);
            restore();
        });
    });

    it('marks planes flown at night, and shows their lights only then', () => {
        planes.flyOver([flight('a')], DAY);
        expect(element.querySelectorAll('.plane-light')).toHaveLength(0);
        planes.flyOver([flight('b')], { night: true, showLabels: true });
        settle();
        const night = planeEls()[1];
        expect(night.classList.contains('night')).toBe(true);
        const kinds = [...night.querySelectorAll('.plane-light')].map(l => l.classList[1]).sort();
        expect(kinds).toEqual(['beacon', 'nav', 'strobe', 'tail']);
    });

    it('draws each flight as its aircraft, at its size', () => {
        const at = (code: string) => {
            planes.flyOver([flight(code, { aircraftCode: code })], DAY);
            const el = element.querySelector(`.plane-gsap[data-flight-id="${code}"]`) as HTMLElement;
            const seen = { family: el.dataset.family, width: parseFloat(el.style.width) };
            // Land it, so the next one has a slot (three fly at once)
            completeTimeline(gsap().timeline.mock.calls.length - 1);
            return seen;
        };
        const a320 = at('A20N'), jumbo = at('B748'), crj = at('CRJ9'), citation = at('C68A'), heli = at('EC35');
        expect([a320.family, jumbo.family, crj.family, citation.family, heli.family]).toEqual(['narrow', 'quad', 'rear', 'rear', 'heli']);
        expect(jumbo.width).toBeGreaterThan(a320.width * 1.3);
        // A business jet flies the CRJ's shape at its own, shorter length
        expect(citation.width).toBeLessThan(crj.width);
    });

    it('flies a helicopter nose down, the way it moves', () => {
        planes.flyOver([flight('h', { aircraftCode: 'EC35', heading: 90, verticalSpeed: 0 })], DAY);
        planes.flyOver([flight('w', { aircraftCode: 'EC35', heading: 270, verticalSpeed: 0 })], DAY);
        settle();
        const [east, west] = [...element.querySelectorAll('.plane-body')];
        expect(gsap().set).toHaveBeenCalledWith(east, expect.objectContaining({ scaleX: 1, rotation: 4 }));
        expect(gsap().set).toHaveBeenCalledWith(west, expect.objectContaining({ scaleX: -1, rotation: -4 }));
    });

    it('puts the label level with the fuselage', () => {
        planes.flyOver([flight('a')], DAY);
        const top = parseFloat((element.querySelector('.plane-label') as HTMLElement).style.top);
        expect(top).toBeGreaterThan(50);
        expect(top).toBeLessThan(90);
    });

    it('mirrors only the silhouette for westbound planes', () => {
        planes.flyOver([flight('a', { heading: 270 })], DAY);
        const body = element.querySelector('.plane-body');
        expect(gsap().set).toHaveBeenCalledWith(body, expect.objectContaining({ scaleX: -1 }));
    });

    it('staggers planes that arrive together', () => {
        planes.flyOver([flight('a'), flight('b', { altitudeFt: 5000 })], DAY);
        expect(planeEls()).toHaveLength(1);
        vi.advanceTimersByTime(PLANE_STAGGER_MS);
        expect(planeEls()).toHaveLength(2);
    });

    describe('planes at one height', () => {
        const CARD = 400, TAG = 90;
        // jsdom lays nothing out: a 400 px card of the height each test sets, and tags 90 px wide, a line (12 px) for each span
        let height = 270;
        let width: ReturnType<typeof vi.spyOn>, tall: ReturnType<typeof vi.spyOn>;
        beforeEach(() => {
            height = 270;
            width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
                return this.classList.contains('plane-label') ? TAG : CARD;
            });
            tall = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
                return this.classList.contains('plane-label') ? 12 * Math.max(1, this.children.length) : height;
            });
        });
        afterEach(() => { width.mockRestore(); tall.mockRestore(); });

        // Light aircraft low and slow, as over a small airfield: the slowest crossing there is
        const light = (id: string, overrides: Partial<FlightInfo> = {}) =>
            flight(id, { label: 'N4637U', aircraftCode: 'C206', altitudeFt: 3000, groundSpeedKt: 130, ...overrides });

        /** Run the clock, noting when and where each plane sets out; then where each is, tag included, at any moment. */
        function watch(seconds: number, also: Record<number, () => void> = {}) {
            type Seen = { at: number; y: number; endY: number; startX: number; endX: number; duration: number; width: number; plane: number; height: number; mid: number; tag: number };
            const out = new Map<string, Seen>();
            for (let ms = 0; ms <= seconds * 1000; ms += 250) {
                also[ms]?.();
                planeEls().forEach(el => {
                    const plane = el as HTMLElement;
                    const id = plane.dataset.flightId!;
                    if (out.has(id)) return;
                    const start = gsap().set.mock.calls.find(c => c[0] === plane)![1] as { x: number; y: number };
                    const tl = [...gsap().timeline.mock.results].map(r => r.value as { to: ReturnType<typeof vi.fn> })
                        .find(t => t.to.mock.calls[0]?.[0] === plane)!;
                    const to = tl.to.mock.calls[0][1] as { x: number; y: number; duration: number };
                    const drawing = aircraftDrawing(plane.dataset.family as AircraftFamily);
                    const w = parseFloat(plane.style.width);
                    const label = plane.querySelector('.plane-label') as HTMLElement | null;
                    out.set(id, {
                        at: ms / 1000, y: start.y, endY: to.y, startX: start.x, endX: to.x, duration: to.duration, width: w + 6 + TAG,
                        plane: w, height: w * drawing.aspect, mid: w * drawing.aspect * drawing.midTop / 100, tag: label ? label.offsetHeight : 0,
                    });
                });
                vi.advanceTimersByTime(250);
            }
            const span = (id: string, sec: number): [number, number] | null => {
                const p = out.get(id)!;
                const flown = sec - p.at;
                if (flown < 0 || flown > p.duration) return null;
                const x = p.startX + (p.endX - p.startX) * (flown / p.duration);
                const left = Math.max(0, x), right = Math.min(CARD, x + p.width);
                return right > left ? [left, right] : null;
            };
            /** What's drawn of a plane over the card at a moment, its body and its tag, as [left, top, right, bottom] */
            const drawn = (id: string, sec: number): number[][] => {
                const p = out.get(id)!;
                const flown = sec - p.at;
                if (flown < 0 || flown > p.duration) return [];
                const x = p.startX + (p.endX - p.startX) * (flown / p.duration);
                const y = p.y + (p.endY - p.y) * (flown / p.duration);
                const boxes = [[x, y, x + p.plane, y + p.height]];
                if (p.tag) boxes.push([x + p.plane + 6, y + p.mid - p.tag / 2, x + p.plane + 6 + TAG, y + p.mid + p.tag / 2]);
                return boxes.map(([l, t, r, b]) => [Math.max(0, l), t, Math.min(CARD, r), b]).filter(([l, , r]) => r > l);
            };
            /** The least gap between two planes while both are over the card (Infinity if they never are) */
            const apart = (a: string, b: string) => {
                let least = Infinity;
                for (let sec = 0; sec <= seconds; sec += 0.05) {
                    const one = span(a, sec), two = span(b, sec);
                    if (one && two) least = Math.min(least, Math.max(one[0] - two[1], two[0] - one[1]));
                }
                return least;
            };
            /** The least space up or down between what's drawn of two planes, bodies and tags, wherever one is over or under the other on the card (Infinity if neither ever is) */
            const clearance = (a: string, b: string) => {
                let least = Infinity;
                for (let sec = 0; sec <= seconds; sec += 0.05) {
                    for (const p of drawn(a, sec)) for (const q of drawn(b, sec)) {
                        if (Math.min(p[2], q[2]) <= Math.max(p[0], q[0])) continue;
                        least = Math.min(least, Math.max(q[1] - p[3], p[1] - q[3]));
                    }
                }
                return least;
            };
            /** How far apart two planes fly, top to top: a tag is 12 px tall */
            const lanes = (a: string, b: string) => Math.abs(out.get(a)!.y - out.get(b)!.y);
            return { out, apart, clearance, lanes };
        }
        const inBand = (y: number) => y >= 0.03 * height && y <= 0.4 * height;

        describe('with sky to spare', () => {
            it('flies three that arrive together as they arrive, each in a lane of its own', () => {
                planes.flyOver([light('a'), light('b'), light('c', { groundSpeedKt: 180 })], DAY);
                const { out, lanes, clearance } = watch(40);
                expect([...out.values()].map(p => p.at)).toEqual([0, PLANE_STAGGER_MS / 1000, 2 * PLANE_STAGGER_MS / 1000]);
                expect(lanes('a', 'b')).toBeGreaterThan(12);
                expect(lanes('b', 'c')).toBeGreaterThan(12);
                expect(lanes('a', 'c')).toBeGreaterThan(12);
                expect([...out.values()].every(p => inBand(p.y))).toBe(true);
                // Tags in lanes side by side keep well apart: no nearer than a tag's own lines are, they'd read as one
                expect(clearance('a', 'b')).toBeGreaterThanOrEqual(LANE_MARGIN_PX);
                expect(clearance('b', 'c')).toBeGreaterThanOrEqual(LANE_MARGIN_PX);
                expect(clearance('a', 'c')).toBeGreaterThanOrEqual(LANE_MARGIN_PX);
            });

            it('keeps two-line tags apart on a phone\'s card, three planes at one height flying at once', () => {
                // A section row on a phone, and the route over the flight on every tag (24 px tall)
                height = 248;
                const BOTH: FlyoverOptions = { ...DAY, labelMode: 'both' };
                const routed = (id: string, overrides: Partial<FlightInfo> = {}) => light(id, { originCity: 'Lisbon', destinationCity: 'Porto', altitudeFt: 2500, groundSpeedKt: 110, ...overrides });
                planes.flyOver([routed('a'), routed('b', { aircraftCode: 'C208' }), routed('c')], BOTH);
                const { out, clearance } = watch(40);
                expect(element.querySelectorAll('.plane-flight')).toHaveLength(3);
                expect([...out.values()].map(p => p.at)).toEqual([0, PLANE_STAGGER_MS / 1000, 2 * PLANE_STAGGER_MS / 1000]);
                expect([...out.values()].every(p => inBand(p.y))).toBe(true);
                expect(clearance('a', 'b')).toBeGreaterThanOrEqual(LANE_MARGIN_PX);
                expect(clearance('b', 'c')).toBeGreaterThanOrEqual(LANE_MARGIN_PX);
                expect(clearance('a', 'c')).toBeGreaterThanOrEqual(LANE_MARGIN_PX);
            });

            it('moves a plane whose own height would put its tag just over another\'s', () => {
                // About 16 px higher than the first: its tag would sit a few px over the first one's
                planes.flyOver([light('low', { altitudeFt: 2000 })], DAY);
                const { out, clearance } = watch(40, { 1500: () => planes.flyOver([light('high', { altitudeFt: 10000 })], DAY) });
                expect(out.get('high')!.at).toBe(1.5);
                expect(clearance('low', 'high')).toBeGreaterThanOrEqual(LANE_MARGIN_PX);
                // Still the higher of the two
                expect(out.get('high')!.y).toBeLessThan(out.get('low')!.y);
            });

            it('flies a plane that arrives while another is crossing at once, in the next lane', () => {
                planes.flyOver([light('a')], DAY);
                const { out, lanes } = watch(40, { 1500: () => planes.flyOver([light('b')], DAY) });
                expect(out.get('b')!.at).toBe(1.5);
                expect(lanes('a', 'b')).toBeGreaterThan(12);
                // The next lane, not one far off
                expect(lanes('a', 'b')).toBeLessThan(30);
            });

            it('flies a plane coming the other way at once, in the next lane', () => {
                planes.flyOver([light('a')], DAY);
                const { out, lanes } = watch(40, { 3000: () => planes.flyOver([light('w', { heading: 270 })], DAY) });
                expect(out.get('w')!.at).toBe(3);
                expect(lanes('a', 'w')).toBeGreaterThan(12);
            });

            it('keeps the higher of two the higher', () => {
                planes.flyOver([light('a')], DAY);
                planes.flyOver([light('over', { altitudeFt: 3400 })], DAY);
                planes.flyOver([light('under', { altitudeFt: 2600 })], DAY);
                const { out } = watch(1);
                expect(out.get('over')!.y).toBeLessThan(out.get('a')!.y - 12);
                expect(out.get('under')!.y).toBeGreaterThan(out.get('a')!.y + 12);
            });

            it('leaves a plane its own lane once the one ahead is far enough along', () => {
                planes.flyOver([light('a')], DAY);
                const { out, lanes } = watch(40, { 12000: () => planes.flyOver([light('b')], DAY) });
                expect(out.get('b')!.at).toBe(12);
                expect(lanes('a', 'b')).toBe(0);
            });

            it('flies planes at different heights together, each at its own', () => {
                planes.flyOver([light('low')], DAY);
                planes.flyOver([flight('high', { altitudeFt: 36000 })], DAY);
                const { out } = watch(1);
                expect(out.get('low')!.y).toBeCloseTo(height * (34 - 28 * 3000 / 38000) / 100, 5);
                expect(out.get('high')!.y).toBeCloseTo(height * (34 - 28 * 36000 / 38000) / 100, 5);
            });
        });

        // A strip too low for a second lane: the plane waits at the edge instead
        describe('with no lane to spare', () => {
            beforeEach(() => { height = 40; });

            it('keeps three that arrive together clear of each other, tags included', () => {
                planes.flyOver([light('a'), light('b'), light('c', { groundSpeedKt: 180 })], DAY);
                const { out, apart, lanes } = watch(90);
                expect([...out.keys()]).toEqual(['a', 'b', 'c']);
                expect(lanes('a', 'b')).toBe(0);
                // The fixed gap between arrivals isn't enough for a slow plane and its tag
                expect(out.get('b')!.at).toBeGreaterThan(PLANE_STAGGER_MS / 1000);
                expect(apart('a', 'b')).toBeGreaterThan(10);
                expect(apart('b', 'c')).toBeGreaterThan(10);
                expect(apart('a', 'c')).toBeGreaterThan(10);
            });

            it('holds a plane that arrives while another is on its way across', () => {
                planes.flyOver([light('a')], DAY);
                const { out, apart } = watch(60, { 1500: () => planes.flyOver([light('b')], DAY) });
                expect(out.get('b')!.at).toBeGreaterThan(1.5);
                expect(apart('a', 'b')).toBeGreaterThan(10);
            });

            it('holds a faster plane until it can no longer catch the one ahead over the card', () => {
                planes.flyOver([light('a')], DAY);
                const { out, apart } = watch(60, { 6000: () => planes.flyOver([light('fast', { aircraftCode: 'C208', groundSpeedKt: 300 })], DAY) });
                expect(out.get('fast')!.at).toBeGreaterThan(6);
                expect(apart('a', 'fast')).toBeGreaterThan(10);
            });

            it('holds a plane coming the other way until they no longer meet over the card', () => {
                planes.flyOver([light('a')], DAY);
                const { out, apart } = watch(60, { 3000: () => planes.flyOver([light('w', { heading: 270 })], DAY) });
                expect(out.has('w')).toBe(true);
                expect(apart('a', 'w')).toBeGreaterThan(10);
            });

            it('does not fly a plane whose lane stays taken past the limit', () => {
                // One coming the other way, while planes keep setting out ahead of it
                planes.flyOver([light('a')], DAY);
                planes.flyOver([light('w', { heading: 270 })], DAY);
                const { out } = watch(200, {
                    8000: () => planes.flyOver([light('b')], DAY),
                    16000: () => planes.flyOver([light('c')], DAY),
                });
                expect([...out.keys()]).toEqual(['a', 'b', 'c']);
            });

            it('waits longer at a slower plane_speed, as every crossing is longer', () => {
                const SLOW: FlyoverOptions = { ...DAY, speed: 0.5 };
                planes.flyOver([light('a')], SLOW);
                const { out, apart } = watch(140, { 3000: () => planes.flyOver([light('w', { heading: 270 })], SLOW) });
                expect(out.get('w')!.at).toBeGreaterThan(LANE_HOLD_MAX_SEC);
                expect(apart('a', 'w')).toBeGreaterThan(10);
            });

            it('frees the lane when the plane on it has crossed', () => {
                planes.flyOver([light('a')], DAY);
                completeTimeline(0);
                planes.flyOver([light('b')], DAY);
                expect(planeEls()).toHaveLength(1);
                expect((planeEls()[0] as HTMLElement).dataset.flightId).toBe('b');
            });
        });
    });

    describe('busy skies', () => {
        // Random traffic, the same each run: every height, speed, heading and climb, one to three at a time, as a
        // flights sensor reports them. jsdom lays nothing out: tags are 6.2 px a letter and 12 px a line.
        let seed = 1;
        const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
        const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
        const CODES = ['A20N', 'B738', 'B77W', 'B748', 'CRJ9', 'AT76', 'C172', 'C208', 'EC35', 'E190', 'A359'];
        const CITIES = ['London', 'Paris', 'New York', 'Lisbon', 'Frankfurt am Main', 'Rio de Janeiro', 'Tokyo'];
        const traffic = (id: string): FlightInfo => {
            const from = pick(CITIES), to = pick(CITIES);
            return flight(id, {
                label: `XX${Math.floor(rand() * 9000)}`, aircraftCode: pick(CODES),
                originCity: from, originCode: from.slice(0, 3).toUpperCase(), destinationCity: to, destinationCode: to.slice(0, 3).toUpperCase(),
                altitudeFt: Math.round(1000 + rand() * 39000), groundSpeedKt: Math.round(100 + rand() * 450),
                heading: Math.round(rand() * 360), verticalSpeed: Math.round((rand() - 0.5) * 4000),
            });
        };

        /**
         * Fly random traffic for a few minutes on a card of this size, landing each plane when its crossing ends,
         * and give the least space between what's drawn of any two planes at once: up or down where one is over
         * the other, and across where they share a height.
         */
        function fly(W: number, H: number, options: FlyoverOptions, runs: number) {
            const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
                if (this.classList.contains('plane-route')) return Math.round((this.textContent ?? '').length * 6.2);
                if (this.classList.contains('plane-label')) {
                    const lines = this.children.length ? [...this.children].map(c => c.textContent ?? '') : [this.textContent ?? ''];
                    return Math.round(Math.max(...lines.map(l => l.length)) * 6.2);
                }
                return W;
            });
            const tall = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
                return this.classList.contains('plane-label') ? 12 * Math.max(1, this.children.length) : H;
            });
            let across = Infinity, upDown = Infinity, flown = 0;
            type Way = { at: number; x0: number; y0: number; x1: number; y1: number; duration: number; plane: number; height: number; mid: number; tag: number; tagH: number; land: () => void };
            // One clock for every run: a plane still up when the next run starts keeps its place
            const ways = new Map<Element, Way>();
            let clock = 0;
            for (let run = 0; run < runs; run++) {
                seed = 7919 * (run + 1) + W + H;
                const arrivals: Array<[number, FlightInfo[]]> = [];
                for (let t = 0, n = 0; t < 150; t += 2 + rand() * 12) arrivals.push([clock + t, Array.from({ length: 1 + Math.floor(rand() * 3) }, () => traffic(`r${run}-${n++}`))]);
                for (const end = clock + 200; clock <= end; clock = Math.round((clock + 0.1) * 10) / 10) {
                    const t = clock;
                    while (arrivals.length && arrivals[0][0] <= t) planes.flyOver(arrivals.shift()![1], options);
                    planeEls().forEach(el => {
                        if (ways.has(el)) return;
                        const plane = el as HTMLElement;
                        const start = gsap().set.mock.calls.find(c => c[0] === plane)![1] as { x: number; y: number };
                        const tl = [...gsap().timeline.mock.results].map(r => r.value as { to: ReturnType<typeof vi.fn>; vars: { onComplete: () => void }; time: () => number })
                            .find(line => line.to.mock.calls[0]?.[0] === plane)!;
                        const to = tl.to.mock.calls[0][1] as { x: number; y: number; duration: number };
                        const drawing = aircraftDrawing(plane.dataset.family as AircraftFamily);
                        const w = parseFloat(plane.style.width);
                        const label = plane.querySelector('.plane-label') as HTMLElement | null;
                        ways.set(el, {
                            // When it set out, by its own timeline
                            at: t - tl.time(), x0: start.x, y0: start.y, x1: to.x, y1: to.y, duration: to.duration,
                            plane: w, height: w * drawing.aspect, mid: w * drawing.aspect * drawing.midTop / 100,
                            tag: label ? label.offsetWidth : 0, tagH: label ? label.offsetHeight : 0, land: tl.vars.onComplete,
                        });
                        flown++;
                    });
                    // What's drawn over the card of each plane up now: its body and its tag, as [left, top, right, bottom]
                    const now: number[][][] = [];
                    ways.forEach((way, el) => {
                        const f = (t - way.at) / way.duration;
                        if (f > 1) { ways.delete(el); way.land(); return; }
                        const x = way.x0 + (way.x1 - way.x0) * f, y = way.y0 + (way.y1 - way.y0) * f;
                        const boxes = [[x, y, x + way.plane, y + way.height]];
                        if (way.tag) boxes.push([x + way.plane + 6, y + way.mid - way.tagH / 2, x + way.plane + 6 + way.tag, y + way.mid + way.tagH / 2]);
                        now.push(boxes.map(([l, top, r, b]) => [Math.max(0, l), top, Math.min(W, r), b]).filter(([l, , r]) => r > l));
                    });
                    for (let i = 0; i < now.length; i++) for (let j = i + 1; j < now.length; j++) {
                        for (const p of now[i]) for (const q of now[j]) {
                            const gapX = Math.max(q[0] - p[2], p[0] - q[2]);
                            const gapY = Math.max(q[1] - p[3], p[1] - q[3]);
                            if (gapX < 0) upDown = Math.min(upDown, gapY);
                            if (gapY < LANE_MARGIN_PX) across = Math.min(across, gapX);
                        }
                    }
                    vi.advanceTimersByTime(100);
                }
            }
            width.mockRestore(); tall.mockRestore();
            return { across, upDown, flown };
        }

        const cards: Array<[string, number, number]> = [['a phone\'s', 353, 248], ['a tall', 404, 566], ['a wide', 800, 400], ['the strip\'s', 353, 120]];
        for (const [name, W, H] of cards) {
            it(`never draws two planes on top of each other, nor tags within ${LANE_MARGIN_PX} px, on ${name} card`, () => {
                for (const options of [DAY, { ...DAY, labelMode: 'both' as const }, { ...DAY, labelMode: 'route' as const, speed: 0.5 }]) {
                    const { across, upDown, flown } = fly(W, H, options, 3);
                    expect(flown).toBeGreaterThan(20);
                    // One over the other: the clearance; at one height: apart across (the lanes keep 14 px, looked at every 3 px)
                    expect(upDown).toBeGreaterThanOrEqual(LANE_MARGIN_PX - 1e-6);
                    expect(across).toBeGreaterThan(10);
                }
            });
        }
    });

    it(`caps the card at ${MAX_CONCURRENT_PLANES} planes at once`, () => {
        // Each at its own height, so none waits for another
        planes.flyOver(['a', 'b', 'c', 'd', 'e'].map((id, i) => flight(id, { altitudeFt: 2000 + i * 9000 })), DAY);
        vi.advanceTimersByTime(PLANE_STAGGER_MS * 5);
        expect(planeEls()).toHaveLength(MAX_CONCURRENT_PLANES);
    });

    it('removes a plane when its pass completes', () => {
        planes.flyOver([flight('a')], DAY);
        completeTimeline(0);
        expect(planeEls()).toHaveLength(0);
        expect(planes.activePlaneCount).toBe(0);
    });

    it('pauses and resumes in-flight timelines, and skips launches while paused', async () => {
        planes.flyOver([flight('a'), flight('b')], DAY);
        const tl = gsap().timeline.mock.results[0].value as { pause: ReturnType<typeof vi.fn>; resume: ReturnType<typeof vi.fn> };

        await planes.pause();
        expect(tl.pause).toHaveBeenCalled();
        vi.advanceTimersByTime(PLANE_STAGGER_MS);
        expect(planeEls()).toHaveLength(1);

        await planes.resume();
        expect(tl.resume).toHaveBeenCalled();
    });

    it('clears planes and pending launches on destroy', async () => {
        planes.flyOver([flight('a'), flight('b')], DAY);
        await planes.destroy();
        expect(planeEls()).toHaveLength(0);
        vi.advanceTimersByTime(PLANE_STAGGER_MS);
        expect(planeEls()).toHaveLength(0);
    });
});
