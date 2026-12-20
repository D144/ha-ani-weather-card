/**
 * Animated Sun Tracker Card
 *
 * The sun's path through the day as one continuous curve (above the horizon
 * by day, dipping below it at night) with the sun's current position, the
 * next sunrise or sunset as the headline, and the day's facts in a quiet
 * grid below. The card's sky follows the sun's real elevation, in the same
 * palette as the weather card.
 *
 * Its sky's weather is its weather_entity's, or without one, the first
 * weather card's on its sun (weather-share.ts), so under a weather card it
 * reads as one piece either way.
 *
 * It follows a weather card's needle on the same sun (hour-link.ts): while
 * one is dragged through the hours, the sun goes to that time on its path,
 * and on the same weather the sky is the weather card's own. When the card
 * comes home, so does the tracker.
 * It only listens here: the forecast bundle, which draws the needle, moves
 * it (fc-tracker.ts).
 */

import { SunData } from './weather-data';
import { localizeString, localeKey, formatTime, formatDuration, formatDaylightChange, daysToLastMonth, hourOfDay, zoneOffset, cardTimeZone, timeHtml as splitTimeHtml } from './localize';
import { HomeAssistant } from './types';
import { escapeHtml, getWeatherClass, lookup } from './utils';
import { ActionConfig, ActionsConfig, bindActions, readActions, syncActionTarget } from './actions';
import { loadEditorBundle, loadSiblingBundle } from './bundles';
import { IconName, icon } from './icons';
import { dateParts, lightSeason, seasonalOf, type LightsOverlay } from './seasons';

import { HOUR_EVENT, HourLink } from './hour-link';
import { onSharedWeather, weatherOnSun } from './weather-share';
import { DEV_EVENT, devBase, devCards, devMarked, devOffset, devSee, devSeason, loadDevWorld, type DevCard, type DevConfig, type DevMotion } from './dev-link';
import { DEV_MARKER } from './styles/card';
import { PlaceView } from './place';
import { COMPACT_PATH, PathGeometry, REGULAR_PATH, VH, VW, hourFrac, pathElevation, xFor, yFor } from './sun-path';

export { pathElevation };
import {
    skyColors, skyPhaseFromSun, oklchToSrgb, toHex, registerSkyProperties, SKY_CONDITIONS,
    type SkyCondition, type SkyPhase,
    SKY_TEXT, SKY_TEXT_SECONDARY_ALPHA, SKY_GLOW, skyGlowGradient,
    SKY_COLOR_PROPERTIES, SKY_DISSOLVE_SEC, SKY_DISSOLVE_EASE,
} from './sky';
import { cardDate, cardNow } from './clock';
import { daylightChange, sunEvent } from './solar';

export interface SunTrackerConfig {
    sun_entity?: string;
    /** Always on the dev card's world (dev-link.ts): no sun entity needed */
    dev_mode?: boolean;
    moon_entity?: string;
    /** Match the sky to this weather entity's condition; without it, the first weather card's on the same sun */
    weather_entity?: string;
    /** One line: the next sunrise or sunset beside the sun's path */
    compact?: boolean;
    show_header?: boolean;
    show_details?: boolean;
    /** Under Daylight, how much it changed: since yesterday (the default), last week or last month, or not at all */
    daylight_delta?: 'day' | 'week' | 'month' | 'none';
    title?: string;
    color_palette?: 'default' | 'theme';
    /** Off, nothing moves: the sun's halo rests and the path isn't drawn in */
    animate?: boolean;
    /** The season's lights along the top edge: off (the default), auto (the calendar's), or christmas or halloween whatever the date */
    seasonal?: 'off' | 'auto' | 'christmas' | 'halloween' | boolean;
    /** The lights' colours: warm white, or lantern orange (the default), or each bulb its own */
    seasonal_lights_style?: 'warm' | 'multi';
    /** Which way the sun crosses the chart: auto runs right to left south of the equator (Home Assistant's latitude) */
    direction?: 'auto' | 'left_to_right' | 'right_to_left';
    /** Another place: its coordinates give the tracker its sun, computed, without sun_entity */
    latitude?: number;
    longitude?: number;
    /** Another place's time zone: the tracker's times are in it */
    time_zone?: string;
    /** What a tap does (default: the sun entity's more-info dialog) */
    tap_action?: ActionConfig;
    /** What a hold does (default: nothing) */
    hold_action?: ActionConfig;
    /** What a double tap does (default: nothing) */
    double_tap_action?: ActionConfig;
    type?: string;
}

interface MoonData {
    phase: string;       // e.g. "waning_gibbous"
    phaseName: string;   // e.g. "Waning Gibbous"
    icon: IconName;      // e.g. "moon-waning-gibbous"
}

// ── Moon helpers ──
const MOON_PHASE_NAMES: Record<string, string> = {
    new_moon:         'New Moon',
    waxing_crescent:  'Waxing Crescent',
    first_quarter:    'First Quarter',
    waxing_gibbous:   'Waxing Gibbous',
    full_moon:        'Full Moon',
    waning_gibbous:   'Waning Gibbous',
    last_quarter:     'Last Quarter',
    waning_crescent:  'Waning Crescent',
};

/** The icon for each of Home Assistant's eight moon phases (icons.ts) */
const MOON_PHASE_ICONS: Record<string, IconName> = {
    new_moon: 'moon-new', waxing_crescent: 'moon-waxing-crescent', first_quarter: 'moon-first-quarter', waxing_gibbous: 'moon-waxing-gibbous',
    full_moon: 'moon-full', waning_gibbous: 'moon-waning-gibbous', last_quarter: 'moon-last-quarter', waning_crescent: 'moon-waning-crescent',
};

/**
 * The icon for a moon phase. The moon entity can be any sensor, so a state
 * that isn't one of the eight phases gets the plain moon, never an icon
 * picked by it.
 */
function moonPhaseToIcon(phase: string): IconName {
    return lookup(MOON_PHASE_ICONS, phase) ?? 'last-light';
}

/**
 * A tracker for a sun entity, with the moon when Home Assistant has a sensor
 * in one of the eight phases (the Moon integration's, or any other).
 * Without Home Assistant to look in, the Moon integration's usual name.
 */
function trackerConfig(sunEntity: string, hass?: HomeAssistant): SunTrackerConfig {
    const isMoon = (id: string) => id.startsWith('sensor.') && lookup(MOON_PHASE_NAMES, hass!.states[id]?.state) !== undefined;
    const moon = !hass ? 'sensor.moon_phase'
        : isMoon('sensor.moon_phase') ? 'sensor.moon_phase'
        : Object.keys(hass.states).find(isMoon);
    return moon ? { sun_entity: sunEntity, moon_entity: moon } : { sun_entity: sunEntity };
}

/** A detail column is wide enough for "Waxing Gibbous" on one line. */
const DETAIL_MIN_WIDTH = 124;
const DETAIL_GAP = 16;

/**
 * How many columns the details take at a width: as many as fit, never fewer
 * than two, then evened out over the rows that needs, so six details on a
 * wide card read 3 + 3 or one row of six, never 5 + 1.
 */
export function detailColumns(count: number, width: number): number {
    if (count < 1) return 1;
    const fit = Math.max(2, Math.floor((width + DETAIL_GAP) / (DETAIL_MIN_WIDTH + DETAIL_GAP)));
    const rows = Math.ceil(count / fit);
    return Math.ceil(count / rows);
}


/**
 * Today's daylight against yesterday's, last week's or last month's ("+2m 14s since yesterday"), from the sun's path
 * at Home Assistant's coordinates (the place's, for another place): today is the card's own date, by its local noon,
 * so the figure holds all day and turns at midnight. The figure and the words either side of it apart, so the card
 * can show the figure alone where the words don't fit. Nothing without coordinates or through a polar day or night.
 */
export function daylightDelta(hass: HomeAssistant | undefined, mode: SunTrackerConfig['daylight_delta'], now: Date): { before: string; figure: string; after: string } | null {
    if (mode === 'none') return null;
    const latitude = hass?.config?.latitude, longitude = hass?.config?.longitude;
    if (typeof latitude !== 'number' || typeof longitude !== 'number' || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    const kind = mode === 'week' || mode === 'month' ? mode : 'day';
    const back = kind === 'week' ? 7 : kind === 'month' ? daysToLastMonth(now, hass) : 1;
    const noon = now.getTime() + (12 - hourOfDay(now, hass)) * 3_600_000;
    const seconds = daylightChange(latitude, longitude, noon, back);
    if (seconds === null) return null;
    const mark = '\u0000';
    const [before = '', after = ''] = localizeString(hass, kind === 'week' ? 'daylight_week' : kind === 'month' ? 'daylight_month' : 'daylight_day', { delta: mark }).split(mark);
    return { before, figure: formatDaylightChange(seconds, hass), after };
}

/**
 * How much earlier (negative) or later the next sunrise or sunset is than the same one yesterday, last week or last
 * month, in seconds of clock time: the two crossings where the sun's path finds them, a whole number of days apart,
 * and the clock's change between them (a week across a clock change is about an hour). The day is the one whose
 * crossing is nearest the sun entity's event, so a sunset after midnight is the day before's. Nothing without
 * coordinates, where either day hasn't that crossing, or where it rounds to no change.
 */
export function sunShift(hass: HomeAssistant | undefined, mode: SunTrackerConfig['daylight_delta'], which: 'rise' | 'set', eventIso: string | null): number | null {
    if (mode === 'none' || !eventIso) return null;
    const latitude = hass?.config?.latitude, longitude = hass?.config?.longitude;
    if (typeof latitude !== 'number' || typeof longitude !== 'number' || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    const at = Date.parse(eventIso);
    if (!Number.isFinite(at)) return null;
    const back = mode === 'week' ? 7 : mode === 'month' ? daysToLastMonth(new Date(at), hass) : 1;
    const event = sunEvent(latitude, longitude, at, which, back);
    if (!event) return null;
    const ms = event.now - event.then - back * 86_400_000 + zoneOffset(event.now, hass) - zoneOffset(event.then, hass);
    const seconds = Math.round(ms / 1000);
    return seconds === 0 ? null : seconds;
}

/** The daylight's change in words: "+2m 14s since yesterday" */
export function daylightDeltaText(hass: HomeAssistant | undefined, mode: SunTrackerConfig['daylight_delta'], now: Date): string {
    const d = daylightDelta(hass, mode, now);
    return d ? d.before + d.figure + d.after : '';
}

function sunPath(riseHour: number, setHour: number, g: PathGeometry, rtl: boolean): string {
    const points: string[] = [];
    for (let i = 0; i <= 240; i++) {
        const h = i / 10;
        points.push(`${xFor(h, rtl).toFixed(1)},${yFor(pathElevation(h, riseHour, setHour), g).toFixed(1)}`);
    }
    return 'M' + points.join(' L');
}

/**
 * Convert an ISO datetime to a fractional hour-of-day in local time.
 * The 24h sun curve and twilight bands are indexed by hour-of-day, so
 * the date component is intentionally discarded — `next_rising` may be
 * tomorrow's ISO if today's sunrise has already passed, and the
 * hour-of-day is what the chart needs in either case.
 * Returns 0 for null / unparseable inputs so the chart degrades to a
 * flat line instead of throwing.
 */
function isoToHours(iso: string | null, hass?: HomeAssistant): number {
    if (!iso) return 0;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return 0;
    // In the time zone the times are shown in, so the dot sits where the headline says
    return hourOfDay(d, hass);
}

/** "7:12 PM" → "7:12" + a smaller "PM", so the numerals carry the weight. */
const timeHtml = (formatted: string): string => splitTimeHtml(formatted, 'st-ampm');

/** The sun's light changes from this far up its path down to the horizon (1 is solar noon) */
const LOW_FROM = 0.35;
/** A twilight glows more while the sun is within this of its crossing, above or below */
const NEAR_WITHIN = 0.25;
/** Drawing the path in: this long, and longer the further the sun has come, to a most; its light comes up from this share on */
const DRAW_IN_MS = 420;
const DRAW_IN_MS_PER_HOUR = 55;
const DRAW_IN_MAX_MS = 1100;
const HALO_ARRIVES = 0.55;
/** The sun and the moon on one point of the path: the sun's light behind its disc, plain and warm */
const DOT_HTML = '<div class="st-dot"><span class="st-sun"><i class="st-halo"><i class="st-halo-out"></i><i class="st-halo-in"></i><i class="st-halo-warm"></i></i><i class="st-core"></i><i class="st-core st-core-warm"></i></span><span class="st-moon"></span></div>';

// Sky colors cross-fade between phases (registered <color> properties)
registerSkyProperties();

const SKY_TEXT_HEX = toHex(oklchToSrgb(SKY_TEXT));

// ── Styles ──
const STYLES = `
    :host([data-awc-dev]) .st-card::after {
        content: 'Simulated';
        position: absolute;
        top: 8px;
        right: 8px;
        z-index: 5;
        padding: 0 8px;
        border-radius: 9px;
        font-size: 11px;
        line-height: 18px;
        font-weight: 600;
        letter-spacing: 0.01em;
        color: ${DEV_MARKER.text};
        background: ${DEV_MARKER.fill};
        pointer-events: none;
    }
    /* The compact strip's next event sits in its top right: the marker takes the bottom corner */
    :host([data-awc-dev]) .st-card.compact::after { top: auto; bottom: 8px; }
    :host {
        display: block;
        height: 100%;
        --st-font: -apple-system, BlinkMacSystemFont, "SF Pro Text", var(--ha-font-family-body, Roboto), "Segoe UI", system-ui, sans-serif;
        --st-font-display: -apple-system, BlinkMacSystemFont, "SF Pro Display", var(--ha-font-family-body, Roboto), "Segoe UI", system-ui, sans-serif;
    }

    ha-card {
        height: 100%;
        overflow: hidden;
    }
    ha-card.sky {
        background: none;
        border-color: transparent;
    }

    .st-card {
        position: relative;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 220px;
        padding: 20px;
        gap: 14px;
        container: st / inline-size;
        font-family: var(--st-font);
        -webkit-font-smoothing: antialiased;
        -moz-osx-font-smoothing: grayscale;
        color: var(--st-text);
        --st-text: var(--primary-text-color);
        --st-secondary: var(--secondary-text-color);
        --st-secondary-opacity: 1;
        /* Theme palette: the headline time and the day's arc in the theme's
           primary color, with a faint tint of it under the arc (an amber
           fill turns muddy on dark themes), icons in its icon color, and no
           twilight glows */
        --st-path: var(--primary-color);
        --st-path-night: var(--secondary-text-color);
        --st-horizon: var(--divider-color, rgba(0, 0, 0, 0.12));
        --st-icon: var(--state-icon-color, var(--primary-color));
        --st-hero: var(--primary-color, var(--primary-text-color));
        --st-day-fill: var(--primary-color);
        --st-day-fill-opacity: 0.08;
        --st-twilight: var(--state-sun-above_horizon-color, #ffb300);
        --st-twilight-opacity: 0;
        --st-twilight-near: 0;
        --st-ahead-opacity: 0.4;
        --st-ahead-fill: 0.45;
    }

    /* Colorized: the card's sky follows the sun */
    .st-card.sky {
        --st-text: ${SKY_TEXT_HEX};
        --st-secondary: ${SKY_TEXT_HEX};
        --st-secondary-opacity: ${SKY_TEXT_SECONDARY_ALPHA};
        --st-path: rgba(255, 232, 180, 0.95);
        --st-path-night: rgba(214, 224, 255, 0.4);
        --st-horizon: rgba(255, 255, 255, 0.3);
        --st-day-fill: #ffd98a;
        --st-day-fill-opacity: 0.22;
        --st-twilight: #ffb98a;
        --st-twilight-opacity: 0.38;
        --st-twilight-near: 0.2;
        background:
            ${skyGlowGradient(SKY_GLOW, 'var(--awc-sky-glow)')},
            linear-gradient(180deg, transparent 40%, var(--awc-sky-scrim) 100%),
            linear-gradient(180deg, var(--awc-sky-top) 0%, var(--awc-sky-mid) 55%, var(--awc-sky-bottom) 100%);
        text-shadow: 0 1px 12px rgba(6, 12, 28, 0.22);
        /* Same registered colors and curve as the weather card's sky */
        transition: ${SKY_COLOR_PROPERTIES.map(name => `${name} ${SKY_DISSOLVE_SEC}s ${SKY_DISSOLVE_EASE}`).join(', ')};
    }
    .st-card.following { transition: none; }

    /* The season's lights (seasonal): over the card's own box, behind its words */
    .st-lights { position: absolute; inset: 0; z-index: 0; pointer-events: none; }
    .st-card.compact > .st-lights { display: none; }

    /* ── Headline: the next sunrise or sunset ── */
    .st-hero {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        flex-shrink: 0;
        min-width: 0;
    }
    .st-title {
        font-size: 15px;
        font-weight: 600;
        line-height: 20px;
        letter-spacing: -0.01em;
        margin-bottom: 6px;
        opacity: 0.94;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .st-eyebrow,
    .st-metric-label {
        display: flex;
        align-items: center;
        gap: 5px;
        font-size: 11px;
        font-weight: 600;
        line-height: 14px;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        white-space: nowrap;
        color: var(--st-secondary);
        opacity: var(--st-secondary-opacity);
    }
    /* Long labels (German "Sonnenhöchststand") end in an ellipsis rather
       than running into the next column; the full word is in the title */
    .st-metric-label { min-width: 0; }
    .st-metric-label > span {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    /* The tracker's icons (icons.ts): inline SVG, sized like ha-icon and in the text's colour */
    .st-eyebrow .awc-icon,
    .st-metric-label .awc-icon {
        --mdc-icon-size: 13px;
        display: inline-block;
        width: var(--mdc-icon-size);
        height: var(--mdc-icon-size);
        fill: currentColor;
        /* Optical: centred on the capitals of the uppercase label */
        margin-top: -0.5px;
        flex-shrink: 0;
    }
    .st-time {
        margin: 6px 0 0 -0.04em;
        font-family: var(--st-font-display);
        font-size: 52px;
        font-weight: 250;
        line-height: 0.95;
        letter-spacing: -0.035em;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }
    .st-ampm {
        font-size: 0.42em;
        font-weight: 500;
        letter-spacing: 0.02em;
        margin-left: 0.32em;
    }
    .st-countdown {
        margin-top: 6px;
        font-size: 15px;
        line-height: 20px;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        color: var(--st-secondary);
        opacity: var(--st-secondary-opacity);
    }
    /* How much earlier or later the sunrise or sunset is, after the countdown: in words, or the signed figure where
       they don't fit, or nothing (_fit). What it's compared with is its tooltip, and screen readers hear it all.
       Never cut short, never on a second line */
    .st-shift-sign { display: none; }
    .st-shift[data-form="sign"] .st-shift-sign { display: inline; }
    .st-shift-period,
    .st-shift[data-form="sign"] .st-shift-words {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
    }
    .st-shift[hidden] { display: none; }

    /* ── Sun path ── */
    .st-chart {
        position: relative;
        flex: 1 1 auto;
        min-height: 64px;
        /* The path stretches to the chart, so cap its height: the arc keeps
           the same gentle shape in a tall frame instead of becoming a peak */
        max-height: 96px;
        margin: auto -20px;
    }
    .st-chart svg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        overflow: visible;
    }
    .st-path-day,
    .st-path-night {
        fill: none;
        stroke-width: 2.25;
        stroke-linecap: round;
        stroke-linejoin: round;
        vector-effect: non-scaling-stroke;
    }
    .st-path-day { stroke: var(--st-path); }
    /* The day's path is lit as far as the sun has come (.st-lit, clipped at the sun); the way ahead is quieter */
    .st-ahead { opacity: var(--st-ahead-opacity); }
    .st-path-night { stroke: var(--st-path-night); stroke-dasharray: 2 5; }
    .st-day-fill { fill: var(--st-day-fill); opacity: var(--st-day-fill-opacity); }
    .st-day-fill.st-ahead { opacity: calc(var(--st-day-fill-opacity) * var(--st-ahead-fill)); }
    /* Each twilight glows a little more while the sun is near its crossing */
    .st-twilight { opacity: calc(var(--st-twilight-opacity) + var(--st-twilight-near) * var(--st-near, 0)); }
    .st-horizon {
        stroke: var(--st-horizon);
        stroke-width: 1;
        vector-effect: non-scaling-stroke;
    }
    .st-now-line {
        stroke: var(--st-horizon);
        stroke-width: 1;
        stroke-dasharray: 2 4;
        vector-effect: non-scaling-stroke;
    }

    /* The sun (or the moon, when it's below the horizon) at this moment: a point on the path, kept across renders,
       holding both, which cross at the horizon. --st-low is how near the horizon the sun is, 0 high to 1 on it */
    .st-dot {
        position: absolute;
        width: 0;
        height: 0;
    }
    .st-sun,
    .st-moon {
        position: absolute;
        left: 0;
        top: 0;
        border-radius: 50%;
        transition: opacity 0.45s ease;
    }
    .st-card.following .st-sun,
    .st-card.following .st-moon { transition: none; }
    .st-sun {
        width: 14px;
        height: 14px;
        margin: -7px 0 0 -7px;
    }
    .st-sun i {
        position: absolute;
        inset: 0;
        border-radius: 50%;
    }
    /* Its light: two halos breathing on the weather card's sun's two periods, as bright at their height as the
       still sun's. Shadows on boxes the sun's size, so nothing past the card's edge counts as overflow in the fit.
       Low in the sky the light is quieter, wider than it's tall, and warmer */
    .st-halo {
        opacity: calc(1 - 0.3 * var(--st-low, 0));
        transform: scale(calc(1 + 0.4 * var(--st-low, 0)), calc(1 - 0.2 * var(--st-low, 0)));
        transition: opacity 0.35s ease-out;
    }
    .st-dot.arriving .st-halo { opacity: 0; transition: none; }
    .st-halo-in {
        box-shadow: 0 0 10px 3px rgba(255, 200, 110, 0.55);
        animation: stHaloIn 7s ease-in-out infinite alternate;
    }
    .st-halo-out {
        box-shadow: 0 0 30px 10px rgba(255, 200, 110, 0.22);
        animation: stHaloOut 9s ease-in-out infinite alternate;
    }
    .st-halo-warm {
        box-shadow: 0 0 14px 4px rgba(255, 138, 76, 0.5);
        opacity: var(--st-low, 0);
    }
    @keyframes stHaloIn {
        from { opacity: 0.72; transform: scale(0.94); }
        to { opacity: 1; transform: scale(1.06); }
    }
    @keyframes stHaloOut {
        from { opacity: 0.5; transform: scale(0.86); }
        to { opacity: 1; transform: scale(1.14); }
    }
    .st-core { background: radial-gradient(circle at 50% 50%, #fffaf0 0%, #ffe3a3 55%, #ffb547 100%); }
    .st-core-warm {
        background: radial-gradient(circle at 50% 50%, #fff3e0 0%, #ffc98a 55%, #ff9d5c 100%);
        opacity: var(--st-low, 0);
    }
    .st-moon {
        width: 10px;
        height: 10px;
        margin: -5px 0 0 -5px;
        background: radial-gradient(circle at 40% 40%, #ffffff 0%, #dfe6f5 70%, #b9c3d8 100%);
        opacity: 0;
    }
    .st-moon::before {
        content: '';
        position: absolute;
        inset: 0;
        border-radius: 50%;
        box-shadow: 0 0 10px 2px rgba(200, 214, 255, 0.35);
        animation: stMoonHalo 13s ease-in-out infinite alternate;
    }
    @keyframes stMoonHalo {
        from { opacity: 0.55; }
        to { opacity: 1; }
    }
    .st-dot.below .st-sun { opacity: 0; }
    .st-dot.below .st-moon { opacity: 1; }
    /* Theme palette: a flat sun in Home Assistant's sun color, like the
       weather card's, in a disc of the same colour that breathes. Below the
       horizon it takes the night path's color: HA's indigo for a set sun is
       too faint on dark themes. */
    .st-card:not(.sky) .st-halo { opacity: 1; transform: none; }
    .st-card:not(.sky) .st-halo-in,
    .st-card:not(.sky) .st-halo-warm,
    .st-card:not(.sky) .st-core-warm { display: none; }
    .st-card:not(.sky) .st-halo-out {
        inset: -6px;
        box-shadow: none;
        background: var(--state-sun-above_horizon-color, #ffc107);
        animation-name: stHaloFlat;
    }
    .st-card:not(.sky) .st-dot.below .st-halo-out { display: none; }
    @keyframes stHaloFlat {
        from { opacity: 0.12; }
        to { opacity: 0.26; }
    }
    .st-card:not(.sky) .st-core {
        background: var(--state-sun-above_horizon-color, #ffc107);
    }
    .st-card:not(.sky) .st-moon {
        background: var(--st-path-night);
    }
    .st-card:not(.sky) .st-moon::before { display: none; }
    /* Still (animate: false, reduced motion): the halos rest at their height. Out of sight: the loops rest */
    .st-card.still *,
    .st-card.still *::before { animation: none !important; transition: none !important; }
    :host([data-paused]) .st-card *,
    :host([data-paused]) .st-card *::before { animation-play-state: paused !important; }
    @media (prefers-reduced-motion: reduce) {
        .st-card *,
        .st-card *::before { animation: none !important; transition: none !important; }
    }
    .st-card:not(.sky) .st-eyebrow .awc-icon,
    .st-card:not(.sky) .st-metric-label .awc-icon {
        color: var(--st-icon);
    }
    /* The headline time is the tracker's hero, like the weather card's temperature */
    .st-card:not(.sky) .st-time {
        color: var(--st-hero);
    }

    /* ── Facts ── */
    .st-metrics {
        position: relative;
        display: grid;
        /* The column count comes from _fit (detailColumns) */
        grid-template-columns: repeat(var(--st-cols, 2), minmax(0, 1fr));
        gap: 14px 16px;
        padding-top: 14px;
        flex-shrink: 0;
    }
    .st-metrics::before {
        content: '';
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 1px;
        background: currentColor;
        opacity: 0.2;
    }
    .st-card:not(.sky) .st-metrics::before {
        background: var(--divider-color, rgba(0, 0, 0, 0.12));
        opacity: 1;
    }
    .st-metric {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
    }
    .st-metric-value {
        font-size: 16px;
        font-weight: 500;
        line-height: 21px;
        letter-spacing: -0.012em;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .st-metric-value .st-ampm { font-size: 0.7em; margin-left: 0.24em; }
    /* Moon phase names are long; let them wrap rather than truncate */
    .st-metric-value.wrap {
        white-space: normal;
        text-wrap: balance;
    }
    /* How much the daylight changed, quiet after its value on the same line, so the details take no more room. Its
       words show where the column has room for them; where it doesn't, the figure stands alone and the words stay for
       screen readers; where even that doesn't fit, it's left out (_fit). Never cut short. */
    .st-delta {
        margin-left: 0.5em;
        font-size: 13px;
        /* Its own smaller line box, so the value's line keeps its height */
        line-height: 1;
        font-weight: 400;
        letter-spacing: 0;
        color: var(--st-secondary);
        opacity: var(--st-secondary-opacity);
    }
    .st-delta[data-words="off"] .st-delta-words {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
    }
    .st-delta[hidden] { display: none; }

    /* Fit to the frame, stepped down until nothing overflows (see _fit) */
    .st-card[data-fit="compact"] .st-metric[data-kind="first-light"],
    .st-card[data-fit="compact"] .st-metric[data-kind="last-light"],
    .st-card[data-fit="short"] .st-metric[data-kind="first-light"],
    .st-card[data-fit="short"] .st-metric[data-kind="last-light"],
    .st-card[data-fit="short"] .st-countdown,
    .st-card[data-fit="tight"] .st-countdown,
    .st-card[data-fit="tight"] .st-metrics { display: none; }
    .st-card[data-fit="short"] .st-time,
    .st-card[data-fit="tight"] .st-time { font-size: 40px; }
    .st-card[data-fit="short"],
    .st-card[data-fit="tight"] { gap: 10px; }
    .st-card[data-fit="short"] .st-chart,
    .st-card[data-fit="tight"] .st-chart { min-height: 44px; }

    @container st (max-width: 299px) {
        .st-time { font-size: 44px; }
        .st-metric-value { font-size: 16px; }
    }
    @container st (min-width: 460px) {
        .st-time { font-size: 60px; }
        .st-metric-value { font-size: 18px; line-height: 24px; }
    }

    /* ── Compact: the next sunrise or sunset beside the sun's day ──
       One line, built to sit under a weather card: same left edge and
       label style, the time a quiet step down from the temperature. */
    .st-card.compact {
        flex-direction: row;
        align-items: center;
        gap: 20px;
        min-height: 0;
        padding: 16px 20px;
    }
    /* Under a weather card the real sun is just above, so no second light
       source: the sky's gradient and scrim only */
    .st-card.sky.compact {
        /* From the sky's mid tone down: under a weather card it reads as
           the lower sky, not a brighter strip below a darker card */
        background:
            linear-gradient(180deg, transparent 40%, var(--awc-sky-scrim) 100%),
            linear-gradient(180deg, var(--awc-sky-mid) 0%, var(--awc-sky-bottom) 100%);
        --st-twilight-opacity: 0.3;
    }
    .st-card.compact .st-hero { flex: 0 0 auto; }
    .st-card.compact .st-time { font-size: 34px; margin-top: 5px; }
    .st-card.compact .st-countdown { margin-top: 5px; font-size: 13px; line-height: 18px; }
    .st-card.compact .st-chart {
        flex: 1 1 auto;
        align-self: stretch;
        max-height: none;
        /* Full height of the card, out to its right edge */
        margin: -16px -20px -16px 0;
        /* The path fades in beside the headline instead of starting at a hard edge */
        -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 36px);
        mask-image: linear-gradient(90deg, transparent 0, #000 36px);
    }
    .st-card.compact[data-fit] .st-chart { min-height: 0; }
    /* The other event, small, in the open sky at the top-right */
    .st-chart-note {
        position: absolute;
        top: 14px;
        right: 20px;
        font-size: 11px;
        font-weight: 600;
        line-height: 14px;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        white-space: nowrap;
        color: var(--st-secondary);
        opacity: var(--st-secondary-opacity);
    }
    .st-chart-note .st-chart-note-time {
        margin-left: 4px;
        font-weight: 500;
        letter-spacing: 0;
        text-transform: none;
        font-variant-numeric: tabular-nums;
    }
    .st-chart-note .st-ampm { font-size: 1em; margin-left: 0.2em; font-weight: 500; }
    @container st (max-width: 419px) {
        .st-chart-note { display: none; }
    }
    /* Short frames (a one-row section): the countdown goes, then the label */
    .st-card.compact[data-fit="short"],
    .st-card.compact[data-fit="tight"] { gap: 16px; }
    .st-card.compact[data-fit="short"] .st-time,
    .st-card.compact[data-fit="tight"] .st-time { font-size: 28px; }
    .st-card.compact[data-fit="tight"] .st-eyebrow { display: none; }
    .st-card.compact[data-fit="tight"] { padding-block: 12px; }
    .st-card.compact[data-fit="tight"] .st-chart { margin-block: -12px; }
    .st-card.compact[data-fit="tight"] .st-time { margin-top: 0; }

    .st-no-data {
        position: relative;
        margin: auto;
        text-align: center;
        font-size: 14px;
        line-height: 20px;
        color: var(--st-secondary);
        opacity: var(--st-secondary-opacity);
    }
`;

class AnimatedSunTrackerCard extends HTMLElement implements DevCard {
    private config: SunTrackerConfig = {};
    private _hass?: HomeAssistant;
    /** Home Assistant as it arrives; _hass is it as the tracker reads it: through the dev card's world, and from its place */
    private _homeHass?: HomeAssistant;
    private _place = new PlaceView(() => [this.config ? this._weatherId() : undefined]);
    private _shadow: ShadowRoot;
    private _clock?: ReturnType<typeof setInterval>;
    private _resizeObserver?: ResizeObserver;
    /** Sunrise and sunset as last drawn, so a followed time can be placed on the path */
    private _path: { riseH: number; setH: number; rtl: boolean } | null = null;
    /** A weather card's needle this tracker follows, and the way to stop listening */
    private _link: HourLink | null = null;
    private _onHour = (e: Event) => this._follow((e as CustomEvent<HourLink>).detail);
    /** The weather the sky was last drawn for, and the way to stop hearing the page's weather cards */
    private _drawnWeather: string | undefined;
    private _unshare?: () => void;
    /** The path is drawn in once, the first time the card is seen by day; the frame of a sweep under way */
    private _drawnIn = false;
    private _sweep = 0;
    /** Its loops rest while the card is off screen, the tab is hidden, or the dev card pauses every card */
    private _seen = true;
    private _intersection?: IntersectionObserver;
    private _onVisibility = () => this._syncPause();
    wasManuallyPaused = false;

    readonly devKind = 'tracker' as const;
    /** The dev card's world changed: read Home Assistant again through it, and draw the now line again when the time moved */
    private _onDev = () => {
        this.toggleAttribute('data-awc-dev', devMarked(this.config as DevConfig));
        if (this._homeHass && this.isConnected) this.hass = this._homeHass;
        const offset = devOffset();
        if (offset !== this._devClock) { this._devClock = offset; this._render(); }
        // The dev card's season, picked or let go
        else this._syncLights();
    };
    private _devClock = 0;

    constructor() {
        super();
        this._shadow = this.attachShadow({ mode: 'open' });
    }

    devConfig(): DevConfig {
        return this.config as DevConfig;
    }

    /** The dev card's Pause all */
    setAnimationsPaused(paused: boolean): void {
        this.wasManuallyPaused = paused;
        this._syncPause();
    }

    /** For the dev card: whether the sun's light moves, and when it doesn't, why */
    devMotion(): DevMotion {
        if (this.config.animate === false) return 'off';
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 'reduced';
        if (this.wasManuallyPaused) return 'paused';
        if (document.hidden) return 'hidden';
        return this._seen ? 'moving' : 'offscreen';
    }

    private _syncPause(): void {
        this.toggleAttribute('data-paused', this.wasManuallyPaused || !this._seen || document.hidden);
    }

    private _lights?: LightsOverlay;
    private _lightsMissing = false;
    /** The sky's phase as last drawn, for the lights */
    private _phase = 'day';

    /**
     * The season's lights along the top edge, with `seasonal`: the weather card's string, alone (the lights' part of
     * the seasons bundle, fetched the first time a season with lights runs). Christmas and Halloween have one; the
     * calendar is the tracker's place's, and the dev card's season shows here too. None on the compact tracker.
     * Called with every render, so each minute.
     */
    private _syncLights(): void {
        const frame = this._shadow.querySelector('.st-lights') as HTMLElement | null;
        const dev = seasonalOf(devSeason(this.config as DevConfig));
        const latitude = this._hass?.config?.latitude;
        const season = !frame || this.config.compact || !this.isConnected ? null
            : lightSeason(dev === 'off' ? this.config.seasonal : dev, dateParts(cardNow(), cardTimeZone(this._hass)),
                { south: typeof latitude === 'number' && latitude < 0 });
        if (!season || !frame) { this._lights?.update(null); return; }
        const views = window.AnimatedWeatherCardSeasons;
        if (!views?.lights) {
            if (this._lightsMissing) return;
            this._lightsMissing = true;
            loadSiblingBundle('animated-weather-card-seasons', () => !!window.AnimatedWeatherCardSeasons)
                .then(() => { if (window.AnimatedWeatherCardSeasons?.lights) { this._lightsMissing = false; this._syncLights(); } })
                .catch((err: Error) => console.warn(`Animated Weather Card: ${err.message}`));
            return;
        }
        this._lights ??= views.lights({
            frame,
            card: frame.closest('ha-card') ?? frame,
            multi: () => this.config.seasonal_lights_style === 'multi',
            phase: () => this._phase,
            theme: () => this.config.color_palette === 'theme',
            still: () => this._still(),
        });
        this._lights.update(season);
    }

    /** Nothing moves: reduced motion, or animate: false */
    private _still(): boolean {
        return this.config.animate === false || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    }

    /**
     * The sun at an hour, on the chart as drawn: the day's path lit as far as that hour (the clip's edge), how near
     * the horizon the sun is (--st-low, which shapes its light) and how near each crossing (the twilights' glow).
     * The render places now; a followed needle, its hour, each frame.
     */
    private _sunAt(hour: number, litTo = hour): void {
        const card = this._shadow.querySelector('.st-card') as HTMLElement | null;
        if (!card || !this._path) return;
        const { riseH, setH, rtl } = this._path;
        const x = xFor(litTo, rtl);
        const lit = card.querySelector('.st-lit-clip rect');
        if (lit) {
            lit.setAttribute('x', (rtl ? x : 0).toFixed(1));
            lit.setAttribute('width', (rtl ? VW - x : x).toFixed(1));
        }
        const elevation = pathElevation(hour, riseH, setH);
        const dot = card.querySelector('.st-dot') as HTMLElement | null;
        dot?.style.setProperty('--st-low', Math.min(1, Math.max(0, 1 - elevation / LOW_FROM)).toFixed(3));
        const near = Math.min(1, Math.max(0, 1 - Math.abs(elevation) / NEAR_WITHIN));
        const rising = Math.abs(hour - riseH) <= Math.abs(hour - setH);
        (card.querySelector('.st-twilight-rise') as SVGElement | null)?.style.setProperty('--st-near', (rising ? near : 0).toFixed(3));
        (card.querySelector('.st-twilight-set') as SVGElement | null)?.style.setProperty('--st-near', (rising ? 0 : near).toFixed(3));
    }

    /**
     * The first time the card is seen by day, the lit path draws itself from sunrise to the sun, whose light comes
     * up as it arrives. Once: never on the minute's render, and not while a needle is followed or nothing moves.
     */
    private _drawIn(): void {
        if (this._drawnIn || !this._seen || !this._path || this._link) return;
        const card = this._shadow.querySelector('.st-card') as HTMLElement | null;
        const dot = card?.querySelector('.st-dot') as HTMLElement | null;
        if (!card || !dot || !card.clientWidth) return;
        this._drawnIn = true;
        const now = hourOfDay(cardDate(), this._hass);
        const { riseH, setH } = this._path;
        if (this._still() || now <= riseH || now >= setH || typeof requestAnimationFrame !== 'function') return;
        const start = performance.now();
        const duration = Math.min(DRAW_IN_MAX_MS, DRAW_IN_MS + DRAW_IN_MS_PER_HOUR * (now - riseH));
        dot.classList.add('arriving');
        const frame = (t: number) => {
            const p = Math.min(1, Math.max(0, (t - start) / duration));
            // Out fast, settling on the sun
            const eased = 1 - Math.pow(1 - p, 4);
            this._sunAt(now, riseH + (now - riseH) * eased);
            if (p >= HALO_ARRIVES) dot.classList.remove('arriving');
            this._sweep = p < 1 ? requestAnimationFrame(frame) : 0;
        };
        this._sunAt(now, riseH);
        this._sweep = requestAnimationFrame(frame);
    }

    /** A sweep under way stops where the path is drawn for now */
    private _endDrawIn(): void {
        if (!this._sweep) return;
        cancelAnimationFrame(this._sweep);
        this._sweep = 0;
        this._shadow.querySelector('.st-dot')?.classList.remove('arriving');
    }

    /** Home Assistant as the tracker reads it: through the dev card's world when it's on for it, then from its place */
    private _see(hass: HomeAssistant): HomeAssistant {
        return this._place.see(devSee(hass, this.config as DevConfig));
    }

    setConfig(config: SunTrackerConfig): void {
        const placeChanged = this._place.set(config);
        const placeSun = this._place.place?.sunId;
        if (!config.sun_entity && !placeSun && !config.dev_mode) {
            throw new Error('Please define a sun_entity (e.g. sun.sun), or the latitude and longitude of a place');
        }
        const devChanged = !!this.config.dev_mode !== !!config.dev_mode;
        // Another place's sun is computed, under a key from its coordinates; they win over sun_entity, your own sun.
        // dev_mode runs on the dev card's world, whose sun is sun.sun
        this.config = { ...config, sun_entity: placeSun || config.sun_entity || 'sun.sun' };
        // dev_mode with no dev card on the page: the marker says the sky is simulated
        this.toggleAttribute('data-awc-dev', devMarked(this.config as DevConfig));
        if (config.dev_mode) loadDevWorld().then(this._onDev).catch((err: Error) => console.warn(`Animated Weather Card: ${err.message}`));
        if ((placeChanged || devChanged) && this._homeHass) this._hass = this._see(this._homeHass);
        this._render();
    }

    set hass(hass: HomeAssistant) {
        this._homeHass = devBase(hass);
        hass = this._see(hass);
        const sunId = this.config.sun_entity || '';
        const moonId = this.config.moon_entity || '';
        const oldSun = this._hass?.states[sunId];
        const newSun = hass.states[sunId];
        const oldMoonPhase = this._hass?.states[moonId]?.state;
        const newMoonPhase = hass.states[moonId]?.state;
        const localeChanged = localeKey(this._hass) !== localeKey(hass);
        const weatherId = this._weatherId() || '';
        const weatherChanged = weatherId && this._hass?.states[weatherId]?.state !== hass.states[weatherId]?.state;
        this._hass = hass;

        const oldElev = oldSun?.attributes?.elevation;
        const newElev = newSun?.attributes?.elevation;
        const sunChanged = !oldSun || oldSun.state !== newSun?.state
            || oldSun.attributes?.next_rising !== newSun?.attributes?.next_rising
            || oldSun.attributes?.next_setting !== newSun?.attributes?.next_setting
            || Math.abs((oldElev || 0) - (newElev || 0)) >= 0.5;
        const moonChanged = moonId && oldMoonPhase !== newMoonPhase;
        if (sunChanged || moonChanged || localeChanged || weatherChanged) {
            this._render();
        }
    }

    connectedCallback(): void {
        // The "now" dot and the countdown move with the clock, not with HA.
        // A computed sun moves with the clock too: the tracker looks again through its place
        if (!this._clock) this._clock = setInterval(() => {
            if (this._homeHass && this._place.place) this._hass = this._see(this._homeHass);
            this._render();
        }, 60_000);
        // The same listener twice is one
        window.addEventListener(HOUR_EVENT, this._onHour);
        window.addEventListener(DEV_EVENT, this._onDev);
        devCards().add(this);
        // A weather card on its sun arrives, leaves or changes its weather: the sky follows when it's this one's
        if (!this._unshare) this._unshare = onSharedWeather(() => { if (this._weatherId() !== this._drawnWeather) this._render(); });
        if (!this._resizeObserver && typeof ResizeObserver !== 'undefined') {
            this._resizeObserver = new ResizeObserver(() => { this._fit(); this._drawIn(); });
            this._resizeObserver.observe(this);
        }
        if (!this._intersection && typeof IntersectionObserver !== 'undefined') {
            this._seen = false;
            this._intersection = new IntersectionObserver(entries => {
                this._seen = entries[entries.length - 1].isIntersecting;
                this._syncPause();
                this._drawIn();
            });
            this._intersection.observe(this);
        }
        document.addEventListener('visibilitychange', this._onVisibility);
        this._syncPause();
        // Drawn before it was on the page, or back on it: the lights are strung only on a connected card
        this._syncLights();
    }

    disconnectedCallback(): void {
        if (this._clock) clearInterval(this._clock);
        this._clock = undefined;
        window.removeEventListener(HOUR_EVENT, this._onHour);
        window.removeEventListener(DEV_EVENT, this._onDev);
        devCards().delete(this);
        this._unshare?.();
        this._unshare = undefined;
        this._link = null;
        this._resizeObserver?.disconnect();
        this._resizeObserver = undefined;
        this._intersection?.disconnect();
        this._intersection = undefined;
        this._seen = true;
        document.removeEventListener('visibilitychange', this._onVisibility);
        this._endDrawIn();
        this._lights?.update(null);
    }

    /**
     * Fit the content to the frame. In masonry the card grows to its content
     * and stays "regular"; in a fixed-height frame (sections view) it steps
     * down until nothing overflows: "compact" drops first and last light,
     * "short" also drops the countdown and tightens the headline, "tight"
     * keeps only the headline and the sun path. At each step the details
     * take the columns their count and width call for.
     */
    private _fit(): void {
        const card = this._shadow.querySelector('.st-card') as HTMLElement | null;
        if (!card) return;
        const metrics = card.querySelector('.st-metrics') as HTMLElement | null;
        const delta = card.querySelector('.st-delta') as HTMLElement | null;
        for (const state of ['regular', 'compact', 'short', 'tight']) {
            card.dataset.fit = state;
            // First, as the compact tracker's chart moves with its headline's width
            this._fitShift(card);
            if (metrics) {
                // Each fit shows a different number of details, so the columns follow it
                const shown = Array.from(metrics.children).filter(el => getComputedStyle(el).display !== 'none').length;
                metrics.style.setProperty('--st-cols', String(detailColumns(shown, metrics.clientWidth)));
            }
            // The daylight's change on its line: with its words, else the figure alone, else not at all, never cut short
            if (delta?.parentElement) {
                const line = delta.parentElement;
                const over = () => line.scrollWidth > line.clientWidth + 0.5;
                delta.hidden = false;
                delete delta.dataset.words;
                if (over()) delta.dataset.words = 'off';
                if (over()) delta.hidden = true;
            }
            if (card.scrollHeight <= card.clientHeight + 1) return;
        }
    }

    /**
     * The shift's markup: "1m 6s earlier" on the line, "−1m 6s" where that doesn't fit, and what it's compared with
     * ("than yesterday") as its tooltip and for screen readers, who hear the whole phrase in either form.
     */
    private _shiftHtml(shift: number, hass: HomeAssistant | undefined): string {
        const mode = this.config.daylight_delta;
        const words = localizeString(hass, shift < 0 ? 'shift_earlier' : 'shift_later', { delta: formatDaylightChange(shift, hass, false) });
        const mark = '\u0000';
        const full = localizeString(hass, mode === 'week' ? 'shift_week' : mode === 'month' ? 'shift_month' : 'shift_day', { shift: mark });
        const [before = '', after = ''] = full.split(mark);
        const period = (text: string) => (text ? `<span class="st-shift-period">${escapeHtml(text)}</span>` : '');
        return `<span class="st-shift" title="${escapeHtml(before + words + after)}"><span class="st-shift-sep" aria-hidden="true"> · </span>`
            + `${period(before)}<span class="st-shift-words">${escapeHtml(words)}</span>${period(after)}`
            + `<span class="st-shift-sign" aria-hidden="true">${escapeHtml(formatDaylightChange(shift, hass))}</span></span>`;
    }

    /**
     * The sunrise's or sunset's shift after the countdown, in the longest form that fits on its one line: its words,
     * else the signed figure, else nothing. On the regular tracker the line has the card's width; on the compact one
     * the headline is as wide as its words, so the shift may widen it only a little (8% of the card, 40 px at most),
     * or the sun's path beside it would be squeezed.
     */
    private _fitShift(card: HTMLElement): void {
        const shift = card.querySelector('.st-shift') as HTMLElement | null;
        const line = shift?.parentElement;
        if (!shift || !line) return;
        shift.hidden = false;
        if (getComputedStyle(line).display === 'none') return;
        let room = line.clientWidth;
        if (card.classList.contains('compact')) {
            shift.hidden = true;
            const hero = card.querySelector('.st-hero') as HTMLElement | null;
            room = (hero?.getBoundingClientRect().width ?? line.clientWidth) + Math.min(40, 0.08 * card.clientWidth);
            shift.hidden = false;
        }
        for (const form of ['words', 'sign']) {
            shift.dataset.form = form;
            if (line.scrollWidth <= room + 0.5) return;
        }
        shift.hidden = true;
    }

    /** The gestures' actions, against the sun entity: a tap opens its more-info dialog unless told otherwise */
    private _actions(): ActionsConfig {
        // A computed sun has no entity in Home Assistant to open: a tap does what tap_action says, else nothing
        const sun = this.config.sun_entity === this._place.place?.sunId ? undefined : this.config.sun_entity;
        return readActions(this.config as Record<string, unknown>, sun);
    }

    getCardSize(): number { return this.config.compact ? 2 : 6; }

    /**
     * Sections view: full section width. Six rows (~376px) fit everything;
     * compact needs two (it trims down to one).
     */
    getGridOptions() {
        return this.config.compact
            ? { columns: 12, rows: 2, min_columns: 6, min_rows: 1 }
            : { columns: 12, rows: 6, min_columns: 6, min_rows: 3 };
    }

    /** The weather whose sky this tracker shows: its own weather_entity, else the first weather card's on its sun */
    private _weatherId(): string | undefined {
        return this.config.weather_entity || weatherOnSun(this.config.sun_entity);
    }

    /**
     * The sky's condition: that weather's, so the tracker shares the sky of
     * the weather card it sits with; with none on the page, a clear sky.
     */
    private _skyCondition(phase: SkyPhase): SkyCondition {
        const id = this._weatherId();
        const state = id ? this._hass?.states[id]?.state : undefined;
        if (state && state !== 'unavailable' && state !== 'unknown') {
            const weatherClass = getWeatherClass(state, undefined, undefined, this._hass?.config?.time_zone,
                { night: phase === 'night' });
            if ((SKY_CONDITIONS as readonly string[]).includes(weatherClass)) return weatherClass as SkyCondition;
        }
        return phase === 'night' ? 'clear-night' : 'sunny';
    }

    /** The editor comes in the editor bundle, loaded the first time it's needed */
    static async getConfigElement(): Promise<HTMLElement> {
        if (!customElements.get('animated-sun-tracker-editor')) await loadEditorBundle('animated-sun-tracker-editor');
        return document.createElement('animated-sun-tracker-editor');
    }

    /**
     * A card from the card picker starts on your own sun, and your moon
     * sensor when you have one. Home Assistant passes the unused entities,
     * then the used ones.
     */
    static getStubConfig(hass?: HomeAssistant, entities: string[] = [], entitiesFallback: string[] = []): SunTrackerConfig {
        const ids = [...entities, ...entitiesFallback, ...Object.keys(hass?.states ?? {})];
        return trackerConfig(ids.find(id => id.startsWith('sun.')) ?? 'sun.sun', hass);
    }

    private _getSunData(): (SunData & { rising: boolean }) | null {
        if (!this._hass || !this.config.sun_entity) return null;
        const e = this._hass.states[this.config.sun_entity];
        if (!e) return null;
        return {
            sunrise: e.attributes.next_rising || null,
            sunset: e.attributes.next_setting || null,
            dawn: e.attributes.next_dawn || null,
            dusk: e.attributes.next_dusk || null,
            noon: e.attributes.next_noon || null,
            elevation: typeof e.attributes.elevation === 'number' ? e.attributes.elevation : null,
            aboveHorizon: e.state === 'above_horizon',
            rising: !!e.attributes.rising,
        };
    }

    private _getMoonData(): MoonData | null {
        if (!this._hass || !this.config.moon_entity) return null;
        const e = this._hass.states[this.config.moon_entity];
        if (!e) return null;
        const phase = e.state;
        // Home Assistant's own translation of the phase, in the user's language
        let localized: string | undefined;
        try { localized = this._hass.formatEntityState?.(e); } catch { /* older HA */ }
        return {
            phase,
            phaseName: (localized && localized !== phase ? localized : undefined)
                || lookup(MOON_PHASE_NAMES, phase) || phase.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
            icon: moonPhaseToIcon(phase)
        };
    }

    private _render(): void {
        this._drawnWeather = this._weatherId();
        const sun = this._getSunData();
        const moon = this._getMoonData();
        const colorized = this.config.color_palette !== 'theme';

        if (!sun || !sun.sunrise || !sun.sunset) {
            this._path = null;
            this._mount('<div class="st-no-data">No sun data yet.<br>Choose a sun entity, usually sun.sun.</div>', null);
            return;
        }

        const now = cardDate();
        const nowHour = hourOfDay(now, this._hass);
        const riseH = isoToHours(sun.sunrise, this._hass);
        const setH = isoToHours(sun.sunset, this._hass);
        const dawnH = sun.dawn ? isoToHours(sun.dawn, this._hass) : Math.max(0, riseH - 0.5);
        const duskH = sun.dusk ? isoToHours(sun.dusk, this._hass) : Math.min(24, setH + 0.5);
        const dayLength = setH - riseH;

        // Headline: whichever of sunrise / sunset comes next
        const nextIsSunset = sun.aboveHorizon;
        const nextIso = nextIsSunset ? sun.sunset : sun.sunrise;
        const untilMs = new Date(nextIso).getTime() - now.getTime();
        const hass = this._hass;
        const t = (key: Parameters<typeof localizeString>[1]) => escapeHtml(localizeString(hass, key));
        const time = (iso: string | null) => timeHtml(formatTime(iso, hass));
        const countdown = untilMs > 0
            ? localizeString(hass, 'in_duration', { duration: formatDuration(untilMs / 3600000, hass) })
            : '';
        // After it, how much earlier or later that sunrise or sunset is: in words where there's room, else the signed
        // figure (the words kept for screen readers), else nothing (_fit)
        const shift = countdown && this.config.show_header !== false ? sunShift(hass, this.config.daylight_delta, nextIsSunset ? 'set' : 'rise', nextIso) : null;
        const shiftHtml = shift === null ? '' : this._shiftHtml(shift, hass);

        // Sky for the current phase
        const phase = skyPhaseFromSun(sun.elevation, sun.rising, sun.aboveHorizon);
        this._phase = phase;
        const sky = skyColors(this._skyCondition(phase), phase);
        const skyVars: Record<string, string> | null = colorized ? {
            '--awc-sky-top': sky.top, '--awc-sky-mid': sky.mid, '--awc-sky-bottom': sky.bottom,
            '--awc-sky-glow': sky.glow, '--awc-sky-scrim': sky.scrim,
        } : null;

        // Sun path
        const geo = this.config.compact ? COMPACT_PATH : REGULAR_PATH;
        // South of the equator the sun crosses from right to left, unless the card says which way
        const dir = this.config.direction;
        const rtl = dir === 'right_to_left' || (dir !== 'left_to_right' && (this._hass?.config?.latitude ?? 0) < 0);
        this._path = { riseH, setH, rtl };
        const path = sunPath(riseH, setH, geo, rtl);
        const dayFill = `${path} L${xFor(24, rtl)},${geo.horizon} L${xFor(0, rtl)},${geo.horizon} Z`;
        const nowElevation = pathElevation(nowHour, riseH, setH);
        const dotLeft = hourFrac(nowHour, rtl) * 100;
        const dotTop = (yFor(nowElevation, geo) / VH) * 100;
        // Twilight as a warm glow on the horizon where the sun crosses it,
        // as wide as the twilight itself (dawn → sunrise, sunset → dusk).
        const twilight = (sunHour: number, twilightHours: number, which: 'rise' | 'set') => {
            const rx = Math.max(70, (Math.abs(twilightHours) / 24) * VW * 2.4);
            return `<ellipse cx="${xFor(sunHour, rtl).toFixed(1)}" cy="${geo.horizon}" rx="${rx.toFixed(1)}" ry="${geo.twilightRy}" fill="url(#twilight)" class="st-twilight st-twilight-${which}"/>`;
        };

        const compact = !!this.config.compact;
        const showHeader = this.config.show_header !== false;
        const heroHtml = showHeader ? `
            <div class="st-hero">
                ${this.config.title && !compact ? `<div class="st-title">${escapeHtml(this.config.title)}</div>` : ''}
                <div class="st-eyebrow">
                    ${icon(nextIsSunset ? 'sunset' : 'sunrise', 'st-glyph')}
                    <span>${t(nextIsSunset ? 'sunset' : 'sunrise')}</span>
                </div>
                <div class="st-time">${time(nextIso)}</div>
                ${countdown ? `<div class="st-countdown">${escapeHtml(countdown)}${shiftHtml}</div>` : ''}
            </div>` : (this.config.title && !compact ? `<div class="st-hero"><div class="st-title">${escapeHtml(this.config.title)}</div></div>` : '');

        const metric = (kind: string, iconName: IconName, label: string, valueHtml: string, wrap = false) => `
                <div class="st-metric" data-kind="${escapeHtml(kind)}">
                    <div class="st-metric-label">${icon(iconName, 'st-glyph')}<span title="${escapeHtml(label)}">${escapeHtml(label)}</span></div>
                    <div class="st-metric-value${wrap ? ' wrap' : ''}">${valueHtml}</div>
                </div>`;
        const showDetails = !compact && this.config.show_details !== false;
        // The daylight's change, quiet on its line: its words where they fit, the figure alone where they don't (_fit)
        const d = showDetails ? daylightDelta(hass, this.config.daylight_delta, now) : null;
        const words = (text: string) => (text.trim() ? `<span class="st-delta-words">${escapeHtml(text)}</span>` : '');
        const deltaHtml = d ? `<span class="st-delta" title="${escapeHtml(d.before + d.figure + d.after)}">${words(d.before)}<span class="st-delta-figure">${escapeHtml(d.figure)}</span>${words(d.after)}</span>` : '';
        // Compact: the other event, small, in the chart's open sky
        const noteHtml = compact && showHeader ? `
                        <div class="st-chart-note">${t(nextIsSunset ? 'sunrise' : 'sunset')}<span class="st-chart-note-time">${time(nextIsSunset ? sun.sunrise : sun.sunset)}</span></div>` : '';
        const detailsHtml = showDetails ? `
            <div class="st-metrics">
                ${nextIsSunset
                    ? metric('sunrise', 'sunrise', t('sunrise'), time(sun.sunrise))
                    : metric('sunset', 'sunset', t('sunset'), time(sun.sunset))}
                ${metric('noon', 'noon', t('solar_noon'), time(sun.noon))}
                ${metric('daylight', 'daylight', t('daylight'), escapeHtml(formatDuration(dayLength, hass)) + deltaHtml)}
                ${metric('first-light', 'first-light', t('first_light'), time(sun.dawn))}
                ${metric('last-light', 'last-light', t('last_light'), time(sun.dusk))}
                ${moon ? metric('moon', moon.icon, t('moon'), escapeHtml(moon.phaseName), true) : ''}
            </div>` : '';

        // Chart description for screen readers; HA translates the sun's state
        const sunEntity = this.config.sun_entity ? hass?.states[this.config.sun_entity] : undefined;
        let sunState = '';
        try { sunState = (sunEntity && hass?.formatEntityState?.(sunEntity)) || ''; } catch { /* older HA */ }
        const summary = [
            `${localizeString(hass, 'sunrise')} ${formatTime(sun.sunrise, hass)}`,
            `${localizeString(hass, 'sunset')} ${formatTime(sun.sunset, hass)}`,
            sunState,
        ].filter(Boolean).join(' · ');

        this._mount({
            hero: heroHtml,
            label: summary,
            svg: `
                        <svg viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="none" aria-hidden="true">
                            <defs>
                                <radialGradient id="twilight">
                                    <stop offset="0" style="stop-color: var(--st-twilight); stop-opacity: 1"/>
                                    <stop offset="1" style="stop-color: var(--st-twilight); stop-opacity: 0"/>
                                </radialGradient>
                                <clipPath id="above"><rect x="0" y="0" width="${VW}" height="${geo.horizon}"/></clipPath>
                                <clipPath id="below"><rect x="0" y="${geo.horizon}" width="${VW}" height="${VH - geo.horizon}"/></clipPath>
                                <clipPath id="lit" class="st-lit-clip"><rect x="0" y="0" width="0" height="${geo.horizon}"/></clipPath>
                            </defs>
                            ${twilight(riseH, riseH - dawnH, 'rise')}
                            ${twilight(setH, duskH - setH, 'set')}
                            <path d="${dayFill}" class="st-day-fill st-ahead" clip-path="url(#above)"/>
                            <path d="${dayFill}" class="st-day-fill st-lit" clip-path="url(#lit)"/>
                            <line x1="0" y1="${geo.horizon}" x2="${VW}" y2="${geo.horizon}" class="st-horizon"/>
                            <line x1="${xFor(nowHour, rtl).toFixed(1)}" y1="0" x2="${xFor(nowHour, rtl).toFixed(1)}" y2="${VH}" class="st-now-line"/>
                            <path d="${path}" class="st-path-night" clip-path="url(#below)"/>
                            <path d="${path}" class="st-path-day st-ahead" clip-path="url(#above)"/>
                            <path d="${path}" class="st-path-day st-lit" clip-path="url(#lit)"/>
                        </svg>`,
            dot: { left: dotLeft, top: dotTop, below: nowElevation < 0 },
            note: noteHtml,
            details: detailsHtml,
        }, skyVars);
        this._sunAt(nowHour);
        // Following a needle, the minute's render keeps its hour
        if (this._link) this._follow();
        else this._drawIn();
    }

    /**
     * Show new content in the card. The card element itself is kept across
     * renders, so a change of sky colors cross-fades instead of snapping on
     * the minute's re-render, and so is its chart with the sun on it, so the
     * sun's light never starts again: the headline and the details are
     * replaced, the path is drawn again and the sun is moved.
     */
    private _mount(content: string | { hero: string; label: string; svg: string; dot: { left: number; top: number; below: boolean }; note: string; details: string }, skyVars: Record<string, string> | null): void {
        let card = this._shadow.querySelector('.st-card') as HTMLElement | null;
        if (!card) {
            this._shadow.innerHTML = `<style>${STYLES}</style><ha-card><div class="st-card"><div class="st-lights" aria-hidden="true"></div></div></ha-card>`;
            card = this._shadow.querySelector('.st-card') as HTMLElement;
            // The card is kept across renders, so its gestures are bound once
            bindActions(card.parentElement as HTMLElement, this, () => this._actions());
        }
        syncActionTarget(card.parentElement as HTMLElement, this._actions());
        const sky = !!skyVars;
        card.classList.toggle('sky', sky);
        card.classList.toggle('compact', !!this.config.compact);
        card.classList.toggle('still', this._still());
        card.parentElement?.classList.toggle('sky', sky);
        for (const name of SKY_COLOR_PROPERTIES) {
            if (skyVars) card.style.setProperty(name, skyVars[name]);
            else card.style.removeProperty(name);
        }
        // A new path: a sweep on the old one ends
        this._endDrawIn();
        let chart = typeof content === 'string' ? null : card.querySelector('.st-chart') as HTMLElement | null;
        // The lights' frame stays too, first in the card, so the words are drawn over it
        for (const child of Array.from(card.children)) if (child !== chart && !child.classList.contains('st-lights')) child.remove();
        if (typeof content === 'string') {
            card.insertAdjacentHTML('beforeend', content);
        } else {
            if (!chart) {
                card.insertAdjacentHTML('beforeend', `<div class="st-chart" role="img">${DOT_HTML}</div>`);
                chart = card.querySelector('.st-chart') as HTMLElement;
            }
            chart.setAttribute('aria-label', content.label);
            chart.querySelector('svg')?.remove();
            chart.querySelector('.st-chart-note')?.remove();
            chart.insertAdjacentHTML('afterbegin', content.svg);
            chart.insertAdjacentHTML('beforeend', content.note);
            const dot = chart.querySelector('.st-dot') as HTMLElement;
            dot.style.left = `${content.dot.left.toFixed(2)}%`;
            dot.style.top = `${content.dot.top.toFixed(2)}%`;
            dot.classList.toggle('below', content.dot.below);
            chart.insertAdjacentHTML('beforebegin', content.hero);
            chart.insertAdjacentHTML('afterend', content.details);
        }
        this._fit();
        this._syncLights();
    }

    /**
     * A weather card's needle moved, or came home; without one, the minute's render keeps the needle's hour. The
     * forecast bundle, which drew the needle, puts the sun and the now line there, and the card's sky, under
     * .following, which turns the sky's 3.2 s dissolve off.
     */
    private _follow(link?: HourLink): void {
        if (link) {
            if (!link.source) return;
            if (link.sun !== this.config.sun_entity || (link.at === null && !this._link)) return;
            this._link = link.at === null ? null : link;
            // Now again: the sky dissolves back as it always does
            // The season's lights are lit by the needle's hour, as the card's that sent it
            const lights = this._shadow.querySelector('.st-lights') as HTMLElement | null;
            if (lights) { if (link.at !== null && link.phase) lights.dataset.awcPhase = link.phase; else delete lights.dataset.awcPhase; }
            if (!this._link) { this._shadow.querySelector('.st-card')?.classList.remove('following'); this._render(); return; }
        }
        const card = this._shadow.querySelector('.st-card') as HTMLElement | null;
        if (card && this._path && this._link && this._link.at !== null) {
            // The needle's hour: no drawing in, and the path lit as far as the sun there
            this._drawnIn = true;
            this._endDrawIn();
            window.AnimatedWeatherCardForecast?.followTracker?.({ card, hass: this._hass, weather: this._weatherId(), ...this._path, compact: !!this.config.compact }, this._link);
            this._sunAt(hourOfDay(new Date(this._link.at), this._hass));
        }
    }
}

// ── Registration ──
customElements.define('animated-sun-tracker-card', AnimatedSunTrackerCard);

window.customCards = window.customCards || [];
window.customCards.push({
    type: 'animated-sun-tracker-card',
    name: 'Animated Sun Tracker',
    description: 'The sun\'s path through the day with the next sunrise or sunset, first and last light, solar noon, daylight and moon phase',
    // The card picker shows it, on the stub's sun
    preview: true,
    documentationURL: 'https://github.com/alexsto1an/ha-ani-weather-card',
    // Home Assistant 2026.6 and later suggest it for the sun entity, under Community
    getEntitySuggestion: (hass, entityId) => entityId.startsWith('sun.') ? [
        { label: 'Regular', config: { type: 'custom:animated-sun-tracker-card', ...trackerConfig(entityId, hass) } },
        { label: 'Compact', config: { type: 'custom:animated-sun-tracker-card', ...trackerConfig(entityId, hass), compact: true } },
    ] : null,
});
