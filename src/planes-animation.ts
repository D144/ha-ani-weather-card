// PlanesAnimation - planes flying across the card, driven by Flightradar24 data.
//
// Unlike the weather animations, planes aren't tied to a weather condition.
// The card owns this instance directly instead of going through the
// controller's condition mapping (which stops every animation on each
// condition change), and calls `flyOver()` whenever FlightTracker reports
// new arrivals. Between fly-overs the animation is idle.
//
// It ships in its own bundle, animated-weather-card-planes.js, which only
// cards with a flights sensor (or dev mode) load. Each flight is drawn as
// its aircraft's family (aircraft.ts), from the type code it reports.

import { BaseAnimation, BaseAnimationConfig, AnimationLifecycleState } from './base-animation';
import { AnimatedWeatherCardConfig, GSAPTimeline } from './types';
import { FlightInfo, planFlyover } from './flight-tracker';
import { devLog } from './utils';
import { SKY_LIGHT_MAX_PX } from './sky';
import { FORWARD_PITCH_DEG, aircraftDrawing, aircraftFamily, aircraftLength, planeLengthPx } from './aircraft';

export interface FlyoverOptions {
    /** A night sky: a faint silhouette, and the aircraft's lights. */
    night: boolean;
    /** Show a tag beside the plane. */
    showLabels: boolean;
    /** What the tag says: "flight · aircraft" (default), the route ("Lisbon → Paris"), or the route over the flight */
    labelMode?: 'flight' | 'route' | 'both';
    /** How fast planes cross, as a share of their usual pace (plane_speed): 0.5 takes twice as long */
    speed?: number;
    /** A plane the words would mostly hide flies the open sky under them (planes_under_words): off unless asked */
    underWords?: boolean;
}

/** plane_speed, kept to 0.25 to 2; anything else flies at the usual pace */
export function planeSpeed(v: unknown): number {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(2, Math.max(0.25, n)) : 1;
}

/** The route's two ends: cities when both are known, else airport codes, else none (a flight with no route keeps its number) */
export function routeOf(f: FlightInfo, short = false): string {
    const city = f.originCity && f.destinationCity ? `${f.originCity} → ${f.destinationCity}` : '';
    const code = f.originCode && f.destinationCode ? `${f.originCode} → ${f.destinationCode}` : '';
    return short ? code || city : city || code;
}

/** A city route wider than this share of the card flies as airport codes, so it reaches open sky before the plane leaves */
export const ROUTE_MAX_SHARE = 0.42;

/** Most planes on the card at once; arrivals beyond this are skipped. */
export const MAX_CONCURRENT_PLANES = 3;
/** Gap between planes that arrive in the same update. */
export const PLANE_STAGGER_MS = 2500;

/** How long an A320 looks at the size scale of 1 (other aircraft by their length) */
const PLANE_WIDTH_PX = 56;
/** Clearance between the end of the hero text and a label that shows beside it. */
const LABEL_CLEARANCE_PX = 16;
/** Approximate label line height, for working out which hero lines it would cross. */
const LABEL_HEIGHT_PX = 12;
const LABEL_FADE_SEC = 0.6;
/** The plane steps back while it passes behind the hero text, then comes forward again. */
const PLANE_BEHIND_TEXT_OPACITY = 0.35;
const PLANE_DIM_SEC = 0.5;
/**
 * With planes_under_words, a plane that would spend more than this share of its way across behind the
 * hero text flies the open sky under the text instead. Low traffic on a narrow
 * card crosses the note or the condition nearly edge to edge, dimmed and with
 * no tag, and so is hardly seen; a cruising plane only brushes the temperature,
 * and keeps the top of the sky.
 */
export const LANE_BEHIND_SHARE = 0.45;
/** The lane under the words keeps this far from the text above it and the readings below. */
const UNDER_MARGIN_PX = 8;
/** It needs this much more than the plane's height, or the plane keeps its own way. */
const UNDER_ROOM_PX = 16;
/** Start/end this far past the card edge so the plane and its tag enter fully hidden. */
const OFFSCREEN_MARGIN_PX = 110;
/** Gap between the plane and its tag. */
const LABEL_GAP_PX = 6;
const FADE_SEC = 1.5;
/**
 * Two planes at one height keep this far apart, tags included, for as long as
 * both are over the card. A plane that would come closer flies just above or
 * below instead, in the nearest free lane, so it's seen when it's overhead.
 * Only where the sky has no free lane does it wait at the edge.
 */
const LANE_GAP_PX = 14;
/**
 * Between a plane's lane and the one it takes beside it: a little more than
 * LANE_MARGIN_PX, so the lane it steps into is clear of the one it left.
 */
const LANE_SPACE_PX = 9;
/** How many lanes above or below a plane may take. */
const LANE_STEPS = 8;
/** The band planFlyover keeps planes in, as percent of the card's height: a plane that changes lane stays in it, and the lane under the words keeps their order within it. */
const SKY_BAND_TOP = 3;
const SKY_BAND_BOTTOM = 40;
/**
 * Planes whose ways come within this of each other, up or down, tags
 * included, share a lane. Any nearer and two tags read as one: the space
 * between them is no more than the space between a tag's own two lines, and
 * their shadows meet.
 */
export const LANE_MARGIN_PX = 8;
/** A plane waits no longer than this for its lane at the usual pace (longer at a slower plane_speed, as every crossing is); past it, it isn't flown, as past the most at once. */
export const LANE_HOLD_MAX_SEC = 30;
/** How finely a wait is looked for. */
const LANE_HOLD_STEP_SEC = 0.5;
/** Two crossings are compared this often at most, and no further apart than this many px of either's way. */
const LANE_LOOK_STEP_SEC = 0.25;
const LANE_LOOK_STEP_PX = 3;
/** The card counts this far past its edges, so two planes never share an edge for a moment between two looks. */
const LANE_EDGE_PX = 7;

/** A plane's way across, with its tag: where it's drawn from its left edge, at what height, and how fast. */
interface Lane {
    top: number;
    bottom: number;
    startX: number;
    /** Px per second, negative westbound */
    speed: number;
    /** The plane and its tag, from the plane's left edge */
    width: number;
    durationSec: number;
}

export class PlanesAnimation extends BaseAnimation {
    public readonly animationType = 'planes';
    public readonly layerSelector = '.planes-layer';
    public readonly containerSelector = undefined;

    private timelines = new Map<HTMLElement, GSAPTimeline>();
    /** Each flying plane's way across, for the planes that come after it */
    private lanes = new Map<HTMLElement, Lane>();

    constructor(
        element: HTMLElement,
        config: BaseAnimationConfig,
        cardConfig: AnimatedWeatherCardConfig,
        _realWindSpeed?: number
    ) {
        super(element, config, cardConfig);
    }

    /** Number of planes currently crossing the card. */
    public get activePlaneCount(): number {
        return this.particles.length;
    }

    /**
     * Fly each flight across the card once. Flights arriving together are
     * staggered so they don't overlap at the edge.
     */
    public flyOver(flights: FlightInfo[], options: FlyoverOptions): void {
        flights.forEach((flight, i) => {
            if (i === 0) {
                this.launch(flight, options);
                return;
            }
            this.addTimeout(window.setTimeout(() => this.launch(flight, options), i * PLANE_STAGGER_MS));
        });
    }

    protected async onStart(): Promise<void> {
        // Idle until flyOver() is called.
    }

    protected async onStop(): Promise<void> {
        this.timelines.forEach(tl => tl.kill());
        this.timelines.clear();
        this.lanes.clear();

        const layer = this.element.querySelector(this.layerSelector);
        layer?.querySelectorAll('.plane-gsap').forEach(p => {
            if (window.AnimatedWeatherCardGsap) window.AnimatedWeatherCardGsap.killTweensOf(p);
            p.remove();
        });
    }

    protected async onPause(): Promise<void> {
        this.timelines.forEach(tl => tl.pause());
    }

    protected async onResume(): Promise<void> {
        this.timelines.forEach(tl => tl.resume());
    }

    /**
     * Where open sky starts for a label flying between `top` and `bottom`
     * (layer pixels): just past the right edge of the furthest hero text
     * line that overlaps that band, or 0 if none does.
     */
    private heroClearX(layer: HTMLElement, top: number, bottom: number): number {
        const origin = layer.getBoundingClientRect();
        let clearX = 0;
        this.element.querySelectorAll('.main-weather-info > *').forEach(line => {
            const r = line.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return;
            const lineTop = r.top - origin.top;
            const lineBottom = r.bottom - origin.top;
            if (lineBottom < top || lineTop > bottom) return;
            clearX = Math.max(clearX, r.right - origin.left + LABEL_CLEARANCE_PX);
        });
        return clearX;
    }

    /**
     * How long a plane has to wait at the edge, in seconds, so that it never
     * comes within LANE_GAP_PX of a plane already flying at its height while
     * both are over the card: 0 when its lane is free, Infinity when no wait
     * up to `maxSec` frees it. Each flying plane is where its timeline has
     * it, so a pause holds the answer.
     */
    private laneHold(mine: Lane, layerWidth: number, maxSec: number): number {
        const others = [...this.lanes].filter(([, lane]) =>
            lane.top < mine.bottom + LANE_MARGIN_PX && mine.top < lane.bottom + LANE_MARGIN_PX)
            .map(([plane, lane]) => ({ lane, flown: this.timelines.get(plane)?.time() ?? 0 }));
        if (!others.length) return 0;
        // The part of a plane and its tag that's over the card, or null
        const span = (lane: Lane, sec: number): [number, number] | null => {
            const left = Math.max(-LANE_EDGE_PX, lane.startX + lane.speed * sec);
            const right = Math.min(layerWidth + LANE_EDGE_PX, lane.startX + lane.speed * sec + lane.width);
            return right > left ? [left, right] : null;
        };
        const clear = (wait: number) => others.every(({ lane, flown }) => {
            const until = Math.min(lane.durationSec - flown, wait + mine.durationSec);
            const step = Math.min(LANE_LOOK_STEP_SEC, LANE_LOOK_STEP_PX / Math.max(Math.abs(lane.speed), Math.abs(mine.speed), 1));
            for (let sec = wait; sec <= until; sec += step) {
                const theirs = span(lane, flown + sec);
                const ours = span(mine, sec - wait);
                if (theirs && ours && theirs[0] < ours[1] + LANE_GAP_PX && ours[0] < theirs[1] + LANE_GAP_PX) return false;
            }
            return true;
        });
        for (let wait = 0; wait <= maxSec; wait += LANE_HOLD_STEP_SEC) {
            if (clear(wait)) return wait;
        }
        return Infinity;
    }

    /**
     * How far up or down (px) a plane moves to cross clear of the planes at
     * its height: 0 when its own lane is free, else to the nearest free lane,
     * staying in the sky's band; null when there's none. Between a lane above
     * and one below as near, it takes the side it's already on of the plane
     * in its way, so the higher of two stays the higher.
     */
    private freeLane(mine: Lane, layerWidth: number, minY: number, maxY: number): number | null {
        if (this.laneHold(mine, layerWidth, 0) === 0) return 0;
        const inTheWay = [...this.lanes.values()].filter(lane =>
            lane.top < mine.bottom + LANE_MARGIN_PX && mine.top < lane.bottom + LANE_MARGIN_PX);
        const upFirst = inTheWay.every(lane => mine.top <= lane.top);
        const step = mine.bottom - mine.top + LANE_SPACE_PX;
        for (let n = 1; n <= LANE_STEPS; n++) {
            for (const side of upFirst ? [-1, 1] : [1, -1]) {
                const by = side * n * step;
                if (mine.top + by < minY || mine.top + by > maxY) continue;
                if (this.laneHold({ ...mine, top: mine.top + by, bottom: mine.bottom + by }, layerWidth, 0) === 0) return by;
            }
        }
        return null;
    }

    /**
     * The open sky under the hero text, in layer pixels: from the foot of its
     * lowest line to the top of the next block (the readings, or the
     * forecast), each with a margin. With nothing under the text, it runs to
     * the card's foot.
     */
    private clearLane(layer: HTMLElement): { top: number; bottom: number } {
        const origin = layer.getBoundingClientRect();
        let top = 0;
        this.element.querySelectorAll('.main-weather-info > *').forEach(line => {
            const r = line.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return;
            top = Math.max(top, r.bottom - origin.top);
        });
        let bottom = layer.offsetHeight;
        const info = this.element.querySelector('.weather-info');
        if (info) {
            for (const block of Array.from(info.children)) {
                if (block.classList.contains('main-weather-info')) continue;
                const r = block.getBoundingClientRect();
                if (r.height === 0 || r.top - origin.top <= top) continue;
                bottom = Math.min(bottom, r.top - origin.top);
            }
        }
        return { top: top + UNDER_MARGIN_PX, bottom: bottom - UNDER_MARGIN_PX };
    }

    private launch(flight: FlightInfo, options: FlyoverOptions, waitedSec = 0): boolean {
        // Staggered launches can land after a pause or stop; drop them.
        if (this.state !== AnimationLifecycleState.ACTIVE || !window.AnimatedWeatherCardGsap) return false;
        if (this.particles.length >= MAX_CONCURRENT_PLANES) {
            devLog(this.config.devMode, `Skipping fly-over for ${flight.id}: ${MAX_CONCURRENT_PLANES} planes already on the card`);
            return false;
        }
        const layer = this.element.querySelector(this.layerSelector) as HTMLElement | null;
        if (!layer) return false;

        // Slower or faster crossings: every timing below follows the plan's duration, the fades and the tag's included
        const base = planFlyover(flight);
        const plan = { ...base, durationSec: base.durationSec / planeSpeed(options.speed) };
        const family = aircraftFamily(flight.aircraftCode);
        const drawing = aircraftDrawing(family);
        // The drawing is wider than the aircraft where a propeller or rotor reaches past it
        const planeWidth = planeLengthPx(aircraftLength(flight.aircraftCode, family), plan.scale, PLANE_WIDTH_PX) / drawing.lengthFrac;
        const planeHeight = planeWidth * drawing.aspect;
        const layerWidth = layer.offsetWidth || this.element.offsetWidth || 400;
        const layerHeight = layer.offsetHeight || this.element.offsetHeight || 200;
        // Planes fly the sky, which is no taller than a five-row card's however tall the card is, as the sun's
        // light is placed (sky.ts): a tall card's extra height is its forecast and readings, and a share of all of
        // it would put low traffic behind the note. So a plane's height is a share of the sky's, in px from here on.
        // With planes_under_words it's a share of the whole card, as it once was for every plane: low traffic then
        // has the card's lower sky to fly, and where the words are in its way, the lane under them (below).
        const skyHeight = options.underWords ? layerHeight : Math.min(layerHeight, SKY_LIGHT_MAX_PX);
        let startY = (plan.startYPercent / 100) * skyHeight;
        let endY = (plan.endYPercent / 100) * skyHeight;

        // With planes_under_words: mostly behind the words, the plane would
        // cross dimmed and untagged, so it takes the open sky under them,
        // higher planes still higher, when there's room for it and its tag.
        // Otherwise, and without the option, it keeps its way in the sky and
        // dims behind the text as below.
        const wayTop = Math.min(startY, endY);
        const wayBottom = Math.max(startY, endY) + planeHeight;
        // Where its lane may be moved to, to cross clear of another plane (px, its top): the sky's band, or the lane under the words
        let room: [number, number] | null = null;
        if (options.underWords && this.heroClearX(layer, wayTop, wayBottom) > layerWidth * LANE_BEHIND_SHARE) {
            const lane = this.clearLane(layer);
            if (lane.bottom - lane.top >= planeHeight + UNDER_ROOM_PX) {
                room = [lane.top, lane.bottom - planeHeight];
                const inLane = (percent: number) => {
                    const share = Math.min(1, Math.max(0, (percent - SKY_BAND_TOP) / (SKY_BAND_BOTTOM - SKY_BAND_TOP)));
                    return lane.top + share * (lane.bottom - lane.top - planeHeight);
                };
                startY = inLane(plan.startYPercent);
                endY = inLane(plan.endYPercent);
            }
        }

        const plane = document.createElement('div');
        plane.className = ['plane-gsap', plan.direction === 1 ? 'eastbound' : 'westbound', options.night ? 'night' : '']
            .filter(Boolean).join(' ');
        plane.style.width = `${planeWidth}px`;
        plane.dataset.flightId = flight.id;
        plane.dataset.family = family;

        // At night, its lights where they really are (the near wingtip's
        // colour follows the direction, in CSS)
        const body = document.createElement('div');
        body.className = 'plane-body';
        body.innerHTML = drawing.svg + (options.night
            ? drawing.lights.map(l => `<span class="plane-light ${l.kind}" style="left:${l.left.toFixed(1)}%;top:${l.top.toFixed(1)}%"></span>`).join('')
            : '');
        plane.appendChild(body);

        const labelText = [flight.label, flight.aircraftCode].filter(Boolean).join(' · ');
        const mode = options.labelMode ?? 'flight';
        const route = mode === 'flight' ? '' : routeOf(flight);
        let label: HTMLElement | null = null;
        let routeEl: HTMLElement | null = null;
        if (options.showLabels && (labelText || route)) {
            label = document.createElement('div');
            label.className = 'plane-label';
            if (route) {
                // The route leads; with both, the flight sits under it, quieter. Text only, never markup.
                routeEl = document.createElement('span');
                routeEl.className = 'plane-route';
                routeEl.textContent = route;
                label.appendChild(routeEl);
                if (mode === 'both' && labelText) {
                    const sub = document.createElement('span');
                    sub.className = 'plane-flight';
                    sub.textContent = labelText;
                    label.appendChild(sub);
                }
            } else label.textContent = labelText;
            // Level with the fuselage, which sits below the middle of a drawing with a fin
            label.style.top = `${drawing.midTop.toFixed(1)}%`;
            plane.appendChild(label);
        }

        const leftX = -planeWidth - OFFSCREEN_MARGIN_PX;
        const rightX = layerWidth + OFFSCREEN_MARGIN_PX;
        const startX = plan.direction === 1 ? leftX : rightX;
        const endX = plan.direction === 1 ? rightX : leftX;

        // Flip only the silhouette so the label never reads mirrored. A
        // helicopter flies with its nose down.
        const pitch = (FORWARD_PITCH_DEG[family] ?? 0) * plan.direction;
        window.AnimatedWeatherCardGsap.set(body, { scaleX: plan.direction, rotation: plan.tiltDeg + pitch });
        plane.style.opacity = '0';
        layer.appendChild(plane);
        // A long city route on a narrow card flies as airport codes ("LIS → CDG"), which reach open sky sooner
        if (routeEl && routeEl.offsetWidth > layerWidth * ROUTE_MAX_SHARE) {
            const short = routeOf(flight, true);
            if (short) routeEl.textContent = short;
        }

        // Its way across, tag and all. Another plane at its height may be on
        // it: this one then flies the nearest free lane above or below, and
        // where the sky has none, waits at the edge until it can cross clear.
        const labelWidth = label ? label.offsetWidth || 72 : 0;
        const labelHalf = label ? Math.max(LABEL_HEIGHT_PX, label.offsetHeight) / 2 : 0;
        const ys = [startY, endY];
        const mid = planeHeight * drawing.midTop / 100;
        // Nose up or down, the drawing reaches past its box at either end: a few px for a large plane climbing
        const turn = Math.abs(plan.tiltDeg + pitch) * Math.PI / 180;
        const reach = Math.max(0, (planeWidth / 2) * Math.sin(turn) - (planeHeight / 2) * (1 - Math.cos(turn)));
        const lane: Lane = {
            top: Math.min(...ys) + Math.min(-reach, mid - labelHalf),
            bottom: Math.max(...ys) + Math.max(planeHeight + reach, mid + labelHalf),
            startX,
            speed: (endX - startX) / plan.durationSec,
            width: planeWidth + (label ? LABEL_GAP_PX + labelWidth : 0),
            durationSec: plan.durationSec,
        };
        const [bandTop, bandBottom] = room ?? [(SKY_BAND_TOP / 100) * skyHeight, (SKY_BAND_BOTTOM / 100) * skyHeight];
        const by = this.freeLane(lane, layerWidth, bandTop + (lane.top - Math.min(...ys)), bandBottom - (Math.max(...ys) - lane.top));
        if (by) {
            lane.top += by;
            lane.bottom += by;
            startY += by;
            endY += by;
        }
        const holdMax = LANE_HOLD_MAX_SEC / planeSpeed(options.speed);
        const hold = by === null ? this.laneHold(lane, layerWidth, holdMax) : 0;
        if (hold > 0) {
            plane.remove();
            if (waitedSec + hold > holdMax) {
                devLog(this.config.devMode, `Skipping fly-over for ${flight.id}: its lane stays taken`);
                return false;
            }
            this.addTimeout(window.setTimeout(() => this.launch(flight, options, waitedSec + hold), hold * 1000));
            return false;
        }
        this.addParticle(plane);
        this.lanes.set(plane, lane);
        window.AnimatedWeatherCardGsap.set(plane, {
            x: startX,
            y: startY,
            opacity: 0,
        });

        const fade = Math.min(FADE_SEC, plan.durationSec / 4);
        const tl = window.AnimatedWeatherCardGsap.timeline({
            onComplete: () => {
                this.timelines.delete(plane);
                this.lanes.delete(plane);
                plane.remove();
                this.removeParticle(plane);
            },
        });
        tl.to(plane, { x: endX, y: endY, duration: plan.durationSec, ease: 'none' }, 0)
          .to(plane, { opacity: 1, duration: fade, ease: 'power1.out' }, 0)
          .to(plane, { opacity: 0, duration: fade, ease: 'power1.in' }, plan.durationSec - fade);

        // Behind the hero text the plane dims so it doesn't strike through
        // the numerals, and brightens again in open sky.
        const bodyTop = Math.min(startY, endY);
        const bodyBottom = Math.max(startY, endY) + planeHeight;
        const textEndX = this.heroClearX(layer, bodyTop, bodyBottom);
        if (textEndX > 0) {
            // When the plane's left edge crosses the end of the text
            const clearAt = Math.min(plan.durationSec, Math.max(0, ((textEndX - startX) / (endX - startX)) * plan.durationSec));
            const half = PLANE_DIM_SEC / 2;
            if (plan.direction === 1) {
                window.AnimatedWeatherCardGsap.set(body, { opacity: PLANE_BEHIND_TEXT_OPACITY });
                tl.to(body, { opacity: 1, duration: PLANE_DIM_SEC, ease: 'sine.inOut' }, Math.max(0, clearAt - half));
            } else {
                tl.to(body, { opacity: PLANE_BEHIND_TEXT_OPACITY, duration: PLANE_DIM_SEC, ease: 'sine.inOut' }, Math.max(0, clearAt - half));
            }
        }

        // The plane may pass behind the hero text; its label shouldn't pile
        // onto it. Show the label as soon as the label itself is clear of
        // whichever hero lines sit at its height (measured, so a short "16°"
        // frees the sky early and a long location name keeps it later).
        if (label) {
            // The tag always sits on the open-sky side (right) of the plane:
            // ahead of the nose eastbound, behind the tail westbound.
            const labelLeft = planeWidth + LABEL_GAP_PX;
            const labelMid = [startY, endY].map(y => y + planeHeight * drawing.midTop / 100);
            const clearX = this.heroClearX(
                layer,
                Math.min(...labelMid) - LABEL_HEIGHT_PX / 2,
                Math.max(...labelMid) + LABEL_HEIGHT_PX / 2,
            );
            const planeXWhenClear = clearX - labelLeft;
            const crossAt = Math.min(plan.durationSec, Math.max(0,
                ((planeXWhenClear - startX) / (endX - startX)) * plan.durationSec));
            const labelOpacity = 0.72;
            if (plan.direction === 1) {
                window.AnimatedWeatherCardGsap.set(label, { opacity: 0 });
                tl.to(label, { opacity: labelOpacity, duration: LABEL_FADE_SEC, ease: 'power1.out' }, crossAt);
            } else {
                tl.to(label, { opacity: 0, duration: LABEL_FADE_SEC, ease: 'power1.in' }, Math.max(0, crossAt - LABEL_FADE_SEC));
            }
        }
        this.timelines.set(plane, tl);

        devLog(this.config.devMode, `Plane ${flight.label || flight.id} (${family}) flying ${plan.direction === 1 ? 'east' : 'west'} for ${plan.durationSec.toFixed(1)}s`);
        return true;
    }
}
