// The seasons' drawings (the seasons bundle): fairy lights along the card's top edge with the snow that settles on
// them, Christmas Eve's star, the sleigh crossing a December night, and the new year's fireworks. A card fetches this
// bundle only while `seasonal` is on and a season is running (seasons.ts), and reaches it through SeasonsHost alone.
//
// Everything sits in the card's decorative animation layer, behind the words, and keeps inside the card. The lights
// hang in the card's own padding, above the first line of text; the sleigh and the fireworks keep to the open sky
// beside the words, never over them. They need a night sky that could show them; the still sky (reduced motion,
// animate: false) keeps the lights, lit and still, and nothing else.

import { cardNow } from './clock';
import { christmasNight, halloweenNight, meteorShower, NEW_YEAR_AFTER_MIN, pastMidnight, seasonalOf, type LightsHost, type LightsOverlay, type Season, type SeasonEffect, type SeasonsHost, type SeasonsOverlay, type ShowerName } from './seasons';
import type { GSAPTimeline } from './types';

/**
 * A bulb's colours: its glass, the paler light inside it, the red, green and blue of its halo, and its heart where
 * that isn't the paler light itself. A coloured bulb's heart is its own colour, never white, or every hue washes out
 */
export type BulbColor = readonly [glass: string, light: string, halo: string, heart?: string];
/**
 * At Halloween the string is lanterns: a deep orange with an amber heart, or with `multi`, two orange to each violet.
 * A palette is a cycle, taken in order
 */
export const LANTERN: readonly BulbColor[] = [['#ff8a2a', '#ffc98a', '255, 138, 42', '#fff3df']];
export const LANTERN_COLORS: readonly BulbColor[] = [LANTERN[0], LANTERN[0], ['#9a6cff', '#cfb9ff', '154, 108, 255', '#c4a8ff']];
/** The lights are one warm white, as a string of fairy lights is */
export const LIGHT_COLOR = '#ffd9a3';
/**
 * With `seasonal_lights_style: multi`, a string of colours instead, in the order a string of them comes: red, amber,
 * green, blue. Soft ones, so the row stays quieter than the temperature; the blue leans to cyan, or it's lost in a
 * night sky
 */
export const LIGHT_COLORS: readonly BulbColor[] = [
    ['#ff8573', '#ffe1da', '255, 133, 115'],
    ['#ffcf7a', '#fff1d6', '255, 207, 122'],
    ['#7fd9a6', '#e0f7ea', '127, 217, 166'],
    ['#7fd0e6', '#dff4fa', '127, 208, 230'],
];
/** A swag of the wire is between these wide, each its own width, and hangs about a fifteenth of that */
export const SWAG_MIN_PX = 52;
export const SWAG_MAX_PX = 84;
const SAG_SHARE = 0.068;
const SAG_MIN_PX = 3;
const SAG_MAX_PX = 5;
/** The wire hangs from just under the card's edge, and starts and ends inside its rounded corners */
const WIRE_Y = 2.5;
const END_INSET_PX = 10;
/** A bulb about every this far along the wire, and its size with its socket */
const BULB_GAP_PX = 21;
const BULB_W = 3.6;
const BULB_H = 6.8;
/** The wind swings the bulbs from this speed, this many degrees for each km/h more, to this at most */
export const SWAY_FROM_KMH = 4;
export const SWAY_DEG_PER_KMH = 1.2;
export const SWAY_MAX_DEG = 18;
/** A lantern is a rounder globe, further from the next, and one in three flickers as a candle does */
const GLOBE_W = 4.6;
const GLOBE_H = 7.4;
const LANTERN_GAP_PX = 26;
const CANDLE_SHARE = 0.35;
/** One bulb in five flickers now and then; the rest burn steadily */
const BLINK_SHARE = 0.2;
/** How far the lights reach down from the card's edge on a phone's card: inside its least padding (16 px) */
export const LIGHTS_REACH_PX = 15;
/** A wide card's string is larger, as its padding is: up to half as large again from 720 px */
export const lightsScale = (width: number) => Math.min(1.5, Math.max(1, width / 480));
/** The same number each time for the same place, so a string is the same each time it's strung */
const seeded = (n: number) => Math.abs((Math.sin(n * 12.9898) * 43758.5453) % 1);

/** While snow really falls, it settles on the lights and in a drift along the card's foot, no taller than this */
export const DRIFT_PX = 6;
/** The conditions that snow */
const SNOW_SKIES = ['snowy', 'snowy-rainy', 'snowy-stormy'];
/** The card's own stars step out this close to the lights' row, and to Christmas Eve's star */
const STARS_CLEAR_PX = 20;

/** Christmas Eve's star is drawn in a 40 px box, and sits this far across the card, above the temperature */
const STAR_BOX = 40;
const STAR_X = 0.53;
const STAR_Y = 0.19;
const starSize = (height: number) => Math.min(68, Math.max(34, height * 0.115 + 6));

/** The sleigh's drawing, and the share of the card's width it takes, within these px */
const SLEIGH_VIEW = { w: 128, h: 30 };
const SLEIGH_SHARE = 0.28;
const SLEIGH_MIN_PX = 96;
const SLEIGH_MAX_PX = 210;
/** How fast it crosses, in px a second at a phone card's size, and the least and most a pass takes */
const SLEIGH_SPEED = 32;
const SLEIGH_SEC: [number, number] = [5, 16];
/** It flies one straight line, a little higher towards the words: this much up for each px across */
const SLEIGH_SLOPE = 0.12;
/** Beside the words it's far away: this small, over this share of the pass, and gone this far short of them */
const SLEIGH_FAR_SCALE = 0.7;
const SLEIGH_FAR_SHARE = 0.45;
const TEXT_CLEARANCE_PX = 16;
/** The open sky it needs beside the words, in its own lengths */
export const SLEIGH_ROOM = 1.05;
/** Past the card's edge at the other end, so it enters and leaves out of sight */
const OFFSCREEN_PX = 24;
/** Seconds between passes: on its own night (or when the season is set by name), through December, and before the first */
const PASS_EVE: [number, number] = [240, 480];
const PASS_SEASON: [number, number] = [1200, 2400];
const FIRST_EVE: [number, number] = [8, 24];
const FIRST_SEASON: [number, number] = [60, 1200];
/** A pass that came due while the card was paused waits this long after it's seen again */
const RESUME_WAIT_MS = 2000;

/** Skies the sleigh and the fireworks could be seen in: not fog, a storm or heavy rain */
const OPEN_SKIES = ['clear-night', 'sunny', 'partly-cloudy', 'cloudy', 'windy', 'snowy', 'light-rain'];
/** Under these the fireworks are dimmer */
const VEILED_SKIES = ['cloudy', 'snowy', 'light-rain'];

/** The fireworks' sky starts this far past the hero's lines, in px on a phone's card, so a burst doesn't crowd the temperature */
const FIREWORKS_CLEAR_PX = 40;
/** On the hour, three volleys of this many shells, the last shell the largest, this many seconds apart, then the dark until the next hour */
const HOUR_VOLLEYS = [2, 2, 3];
const HOUR_BEATS = [3, 2.4];
const GRAND_SIZE = 1.15;
/** The hour's other shells are this share of a full one, so its last is the largest */
const GRAND_LEAD = 0.8;
/** A full shell's radius in px on a phone's card: any in the range, the hour's last at its top */
const SHELL_PX: [number, number] = [34, 52];
/** A shell the sky had no room for is tried again this many seconds later, a few times */
const RETRY_SEC = 0.4;
const RETRIES = 3;
/** The hour's shells are tried longer, so each of them goes up */
const HOUR_RETRIES = 9;
/** A card that comes into view this many minutes into the hour still has the hour's volleys */
const HOUR_WINDOW_MIN = 10;
/** A national day's volleys keep to the hours this soon after sunset; where the card doesn't know the sun's, to the clock's from this hour */
const NATIONAL_DARK_HOURS = 4.5;
const NATIONAL_FROM_HOUR = 20;
/**
 * Midnight's show, seconds between its volleys: the first minute and the last two are the busy ones, with more shells
 * up at once where the sky has the room
 */
const SHOW_BEAT: [number, number] = [2.5, 5];
const SHOW_BUSY_BEAT: [number, number] = [1.5, 2.6];
const SHOW_FINALE_MIN = 2;
/** The busy minutes' most at once, and their shells' share of a full one's size: on a phone's sky, and on one this wide in px or wider */
const SHOW_SHELLS = 4;
const SHOW_SHELLS_WIDE = 5;
const SHOW_SIZE = 0.8;
const SHOW_SIZE_WIDE = 0.7;
const SHOW_WIDE_PX = 320;
/** Midnight's own salvo, a shell for each the sky holds, left to right, this many seconds apart, each this share of a full one */
const SALVO_GAP: [number, number] = [0.2, 0.3];
const SALVO_SIZE: [number, number] = [0.7, 0.85];
/** On a card narrower than this, midnight's salvo is this many shells, none right of the moon's middle */
const SALVO_PHONE_PX = 400;
const SALVO_PHONE = 3;
/**
 * The show's last minute closes with a salvo of gold and white at this second, across the sky at two heights, each this share
 * of a full shell, and then one alone, the largest of the show; no other shell goes up from the second before it, so the sky is its own, and nothing after
 */
const SHOW_CLOSE_SEC = 52;
const SHOW_QUIET_SEC = 49.5;
const SHOW_END_SEC = 56;
const CLOSE_GAP = 0.4;
const CLOSE_SIZE = 0.8;
const CLOSE_SPAN: [number, number] = [0.12, 0.85];
const CLOSE_HEIGHTS = [0.3, 0.62];
const CLOSE_LAST_AT = 0.3;
/** A shell's stars keep this many of the moon's radii from its middle: a shell beside it is smaller, down to this share of itself */
const MOON_CLEAR = 2;
const SHELL_LEAST = 0.6;
/** A shell opens this far in px, on a phone's card, across from the last two; where it can't at its size, it's tried at these shares of it */
const SHELL_APART_PX = 35;
const SHELL_SHRINKS = [1, 0.85, 0.72];
/** No shell is smaller than this in px on a phone's card, unless it's meant to be */
const SHELL_MIN_PX = 18;
/** A shell doesn't open further than this share of its radius into another: it waits for the room */
const SHELL_INTO = 0.25;
/** A sky lower than this in px has a phone's show, however wide: fewer shells at once, each larger */
const LOW_SKY_PX = 110;
/** The confetti shell opens this many of the moon's radii, and its own radius, from the moon's middle, out of its glow: on a phone's card, and wider */
const CONFETTI_MOON = [2, 3];
/** A star's trail starts this far in px from where its shell broke, where they'd all cross and add up to a blot */
const BREAK_CLEAR_PX = 6;
/** A willow's stars are out this far in px above the sky's foot, over this much */
const WILLOW_FOOT_PX = 18;
const WILLOW_FADE_PX = 14;
/** The confetti shell needs this much sky under it, in px, to come down in, and opens no lower than this share of it */
const CONFETTI_MIN_PX = 100;
const CONFETTI_TOP = 0.32;
/** A slip of paper's long side in px at the least (its short side is half), and the last of the sky it fades over */
const FLECK_PX = 3.2;
const FLECK_FOOT_PX = 24;
/** A fleck's fall in px a second on a phone's card, and the side they all drift to */
const FLECK_FALL = 27;
const FLECK_DRIFT: [number, number] = [6, 10];
/** A preview by name: a national day's every fourth volley ends in the confetti shell */
const PREVIEW_CONFETTI_EVERY = 4;

/** Sky lanterns: seconds between them (and before the first with the season set by name), and the most up at once */
const LANTERN_GAP: [number, number] = [5, 14];
const LANTERN_FIRST: [number, number] = [1.5, 4];
const LANTERNS_MAX = 5;
/** One's width in px on a phone's card (it's a third taller), how fast it rises in px a second, and how small it is by the top */
const LANTERN_PX: [number, number] = [8, 13];
const LANTERN_RISE: [number, number] = [8, 13];
const LANTERN_FAR_SCALE = 0.6;
/** Its climb: a third slower by the top, never stalling */
const LANTERN_EASE = (t: number) => t * (1.2 - 0.2 * t);
/** The wind carries it sideways: px for each km/h over its whole rise, and no further than this share of the open sky */
const LANTERN_DRIFT_PER_KMH = 2.2;
const LANTERN_DRIFT_SHARE = 0.35;

/** Fireflies: how many in a phone card's open sky, and the evening has to be this warm, in °C */
const FIREFLIES: [number, number] = [5, 8];
const FIREFLY_WARM_C = 15;
/** Dry skies they'd be out under */
const FIREFLY_SKIES = ['clear-night', 'sunny', 'partly-cloudy', 'cloudy'];

/** The aurora shows among the stars: a clear night, or one with a little cloud */
const AURORA_SKIES = ['clear-night', 'partly-cloudy'];
/**
 * Its curtains: where each stands, how wide and how far down it hangs (so the hem is uneven), as shares of the card
 * and of the aurora's height, placed so no more than three overlap. One
 * adds CURTAIN_LIGHT at its brightest, over open sky; one that stands over the card's words is dimmed to
 * CURTAIN_DIM of that, so three of those at once add AURORA_MAX, which the contrast test holds the quiet text to
 */
const CURTAINS: readonly (readonly [left: number, width: number, height: number])[] = [[-6, 36, 82], [12, 34, 88], [31, 36, 95], [50, 34, 91], [68, 38, 100]];
const CURTAIN_BASE = 0.22;
const CURTAIN_RAYS = 0.3;
export const CURTAIN_LIGHT = 1 - (1 - CURTAIN_BASE) * (1 - CURTAIN_RAYS);
export const CURTAIN_DIM = 0.22;
/** A curtain that starts past the words comes up to its full light over this many px of open sky */
const AURORA_RAMP_PX = 60;
export const AURORA_MAX = 1 - (1 - CURTAIN_LIGHT * CURTAIN_DIM) ** 3;
/** Its green, and the violet at its top, as red, green and blue */
export const AURORA_GREEN = '120, 255, 170';
const AURORA_VIOLET = '150, 110, 255';

/** A shower's shooting stars need stars to shoot among: a clear night, or one with a little cloud */
const METEOR_SKIES = ['clear-night', 'partly-cloudy'];
/** Seconds between them: through the shower's nights, and with the season set by name (and before the first then) */
const METEOR_GAP: [number, number] = [14, 50];
const METEOR_NAMED: [number, number] = [7, 22];
const METEOR_FIRST: [number, number] = [3, 7];
/** Now and then a second one follows the first, this many seconds after */
const METEOR_PAIR_SHARE = 0.2;
const METEOR_PAIR_SEC: [number, number] = [0.5, 1.6];
/** How far one goes, in px on a phone's card, and the least that still reads as one */
const METEOR_PX: [number, number] = [56, 110];
const METEOR_MIN_PX = 46;
/** The shortest still takes this long, in seconds, or it's over before it's seen */
const METEOR_MIN_SEC = 0.22;
/** It burns out this far short of the open sky's foot and its right edge, so they don't all end on one line */
const METEOR_SHORT_PX = 8;
/** No two alike: how bright each gets at its peak, and a second one close behind keeps this far from the first's track */
const METEOR_PEAK: [number, number] = [0.45, 1];
const METEOR_APART_PX = 40;
/** It keeps this many of the moon's radii from its middle, out of its halo, and this far in px from the hero's lines */
const METEOR_MOON = 1.8;
/** A bright one keeps further off, or it lights the moon's corner */
const METEOR_MOON_BRIGHT = 3;
const METEOR_WORDS_PX = 24;

/**
 * A meteor shower, as the card draws it. Each has its own radiant, the one point of the sky its meteors all come
 * from (off the card, above its words, as shares of its size), so every path points back to the same place, and
 * its own character
 */
interface Shower {
    radiant: { x: number; y: number };
    /** A meteor's pace, px a second on a phone's card */
    speed: [number, number];
    /** How much further its meteors go than the Geminids', and the tail as a share of the way */
    reach: number;
    tail: number;
    /** The share that are bright ones, which go further still and leave a faint train, and how long that lingers in seconds */
    bright: number;
    train: number;
}
const SHOWER_OF: Record<ShowerName, Shower> = {
    // The Quadrantids come steeply down from a radiant near the pole, at a middling pace, and few leave a train
    quadrantids: { radiant: { x: 0.34, y: -1.1 }, speed: [290, 430], reach: 1, tail: 0.6, bright: 0.12, train: 0.9 },
    // The Geminids are slow for meteors, and steep from a radiant high overhead
    geminids: { radiant: { x: 0.12, y: -0.55 }, speed: [240, 380], reach: 1, tail: 0.55, bright: 0.16, train: 1.1 },
    // The Perseids are fast, long and shallow, and known for their trains
    perseids: { radiant: { x: -0.4, y: -0.2 }, speed: [340, 520], reach: 1.2, tail: 0.7, bright: 0.3, train: 1.7 },
};

/** The shells' colours (red, green, blue of each): gold, rose, blue and red, saturated enough to read as colour at 1 px */
const SHELL_COLORS: readonly [number, number, number][] = [[255, 190, 92], [255, 120, 150], [150, 205, 255], [255, 96, 80]];
const WILLOW: [number, number, number] = [255, 207, 122];
const WARM_WHITE: [number, number, number] = [255, 250, 240];
/** At most this many shells in the sky at once */
export const MAX_SHELLS = 3;
/** The least open sky the fireworks need beside the words, in px */
const FIREWORKS_MIN_PX = 90;

const between = ([lo, hi]: [number, number]) => lo + Math.random() * (hi - lo);

/** One reindeer in a 24 × 15 box, facing right: its body, neck and head in one shape, its tail and its antlers */
const DEER_BODY = '<path d="M3 9C3 7.2 5 6.4 8 6.6L14 6.8C15.5 6.8 16.6 6.2 17.2 5L18.6 2.4C19 1.6 19.8 1.3 20.6 1.6L23.4 2.8C24 3.1 24 3.9 23.3 4.1L20.8 4.6 19.6 8.4C19 10.4 17.4 11.4 15.4 11.4H7C4.6 11.4 3 10.6 3 9Z"/>'
    + '<path d="M3.6 7.4 1.4 5.8 2.4 8.6Z"/>'
    + '<path fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" d="M19.4 1.8C19 .2 17.8-.9 16.2-1.4M18.4-.2 19.6-1.8M17.3-.9 17.2-2.6"/>';
/** Its legs at full stretch, and gathered under it: a gallop is the two in turn */
const LEGS = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
const LEGS_OUT = `<path class="awc-legs-a" ${LEGS} d="M16.8 10 21 12.2 23.6 11.4M15.2 10.4 19 13.4 21.6 13.2M5.2 10 1.8 12.6-.6 12.2M6.6 10.4 3.8 13.6 1.4 13.8"/>`;
const LEGS_IN = `<path class="awc-legs-b" ${LEGS} d="M16.8 10 17.8 13 15.8 14.8M15.2 10.4 15.2 13.4 13 14.6M5.2 10 7.6 12.8 10.2 14M6.6 10.4 9.6 12.4 12 13.2"/>`;
/** Where each of the three stands in the team, lead last, and how far into its stride it is, in seconds */
const TEAM: readonly [number, number, number][] = [[42, 7, 0.28], [70, 5, 0.14], [98, 6, 0]];
/** The sleigh: the sack, the driver leaning to the reins, the body with its scrolled dash, and the runner */
const SLED = '<path d="M3 12C1.6 8 3.4 5 6.4 5 7 4 7.6 3.4 8.8 3.2L8.4 5.2C10 6.4 10.4 9 10 12Z"/><path d="M10 12.4C10 8 11.6 5.4 14 5.4 16.6 5.4 18.2 7.6 18.6 12.4Z"/><circle cx="15" cy="4.2" r="2"/>'
    + '<path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" d="M15.6 8.4 21.4 9.6"/>'
    + '<path d="M1.6 7.2C1.4 5.6 3.2 5 4 6.2L4.6 11.6H22C25.4 11.6 27.4 9.8 28 6.6 28.4 4.6 30.4 3.6 31.8 4.8 33 6 32.2 7.8 30.8 7.4 30.2 12 27.8 16 22.4 16H7C3.8 16 2.2 14.4 2 11Z"/>'
    + '<path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" d="M1 20.4H26C29.6 20.4 32 18.6 33 15.4M8 16V20.4M22 16V20.4"/>';

/**
 * His hat, in its own colours so he's who he is at any size: red, falling back behind him, with its white band and
 * the white bobble at its tip
 */
const HAT = '<path fill="#e2463c" d="M17.3 2.9C17.4.4 16-1.5 14-1.5 11.9-1.5 10.6-.2 9.9 1.7L11.7 2.5C12.1 1.5 12.6 1 13.2.9L12.9 3.1Z"/>'
    + '<path fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round" d="M13 3.2 17.3 2.8"/><circle fill="#fff" cx="10.3" cy="2.3" r="1.2"/>';

/** The sleigh and its team, facing right. Each animal is its own group, so each gallops on its own beat */
function sleighSvg(): string {
    // Each part keeps its own opacity (.awc-pale), so the hat can be brighter than the silhouette it sits on
    const team = TEAM.map(([x, y, late]) => `<g class="awc-pale" transform="translate(${x} ${y})"><g class="awc-deer" style="--awc-late:-${late}s">${DEER_BODY}${LEGS_OUT}${LEGS_IN}</g></g>`).join('');
    return `<svg class="awc-sleigh-svg" viewBox="0 0 ${SLEIGH_VIEW.w} ${SLEIGH_VIEW.h}" fill="currentColor" aria-hidden="true">`
        + `<g transform="translate(0 8)"><g class="awc-sled"><g class="awc-pale">${SLED}</g><g class="awc-hat">${HAT}</g></g></g>`
        // The reins, sagging from shoulder to shoulder
        + '<g class="awc-pale"><path fill="none" stroke="currentColor" stroke-width="1.1" opacity=".75" d="M21.4 17.6Q36 19.5 50 14.6Q64 16 78 12.6Q92 15 106 13.6"/></g>'
        + team + '</svg>';
}

/** Where the lead reindeer's nose and the runner's tail are on the drawing, as shares of it */
const NOSE = { left: 121.6 / SLEIGH_VIEW.w, top: 9.4 / SLEIGH_VIEW.h };
const TAIL = { left: 1.5 / SLEIGH_VIEW.w, top: 28.4 / SLEIGH_VIEW.h };

/** The witch's drawing: 72 × 34, from 6 above its origin, where her hat's tip is */
const WITCH_VIEW = { w: 72, h: 34 };
const LINE = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';
/** Her cape streaming along her back, lifted and fallen: it flutters between the two */
const CAPE_UP = '<path class="awc-legs-a awc-cape" d="M41 7.6C34 4.6 25 5 17 9.6 21.6 9.8 24 11 25.2 13.4 27.6 11.8 30 11.8 31.8 13.4 33 11.6 34.8 11 36.6 11.6L38 12.4Z"/>';
const CAPE_DOWN = '<path class="awc-legs-b awc-cape" d="M41 7.6C35 6.4 27 8.6 20 14.6 24 13.6 26.6 14.4 28 16.6 29.8 14.6 32 14.2 33.8 15.4 34.6 13.6 36 12.6 37.6 12.6L38.4 12.4Z"/>';

/**
 * A witch on her broom, facing right and leaning into her flight: the stick and its bristles, her cape, her body,
 * arm, leg and boot, her head and nose, and her hat with its bent tip. She swoops as she goes (.awc-swoop), her
 * nose following her way up and down (.awc-pitch)
 */
function witchSvg(): string {
    return `<svg class="awc-sleigh-svg" viewBox="0 -6 ${WITCH_VIEW.w} ${WITCH_VIEW.h}" fill="currentColor" aria-hidden="true"><g class="awc-swoop"><g class="awc-pitch"><g class="awc-pale">`
        + `<path ${LINE} stroke-width="1.3" d="M13 20.4 68 15.6"/><path d="M15.5 18.6 3 14.6C.4 17.4.2 22.4 2.6 26.2L15.8 22.2Z"/>`
        + CAPE_UP + CAPE_DOWN
        + '<path d="M33.6 18.8C33.8 14.6 36.4 10.4 40.6 8L44.6 9.6C45.4 12.8 44.2 16 41.8 18.4Z"/>'
        + `<path ${LINE} stroke-width="1.7" d="M43.4 11.2 49 13.6 52 16.8"/><path ${LINE} stroke-width="2" d="M36.4 18.2 44 19.6 38.4 23.4"/><path d="M39.6 22.4 36.6 26.6 34.8 25.6 37.4 22Z"/>`
        + '<circle cx="45.6" cy="6" r="2.5"/><path d="M47.4 4.6 51 6.4 47.6 7.6Z"/>'
        + `<path ${LINE} stroke-width="1.5" d="M40.6 5.4 50.8 2.6"/><path d="M42.4 4.8C42.4 1 41.4-2.4 38.2-5.6 43-5 47-1.6 48.8 2.8Z"/>`
        + '</g></g></g></svg>';
}

/** What crosses the season's night sky: its drawing, its size on the card, how fast it goes, and what it leaves behind */
interface Flyer {
    svg: () => string;
    view: { w: number; h: number };
    share: number; min: number; max: number;
    /** Its pace, as a share of the sleigh's for its length */
    pace: number;
    /** No wider than this many of the moon it crosses, so its dark shape on the disc still reads as it */
    moons?: number;
    nose?: { left: number; top: number };
    tail: { left: number; top: number };
    /** What it leaves behind: the sparks' colour, how many, how long each lasts in seconds, how far back it's left, how bright it starts */
    dust: { colour: string; count: number; life: number; back: number; light: number; size: [number, number] };
}
const SLEIGH: Flyer = { svg: sleighSvg, view: SLEIGH_VIEW, share: SLEIGH_SHARE, min: SLEIGH_MIN_PX, max: SLEIGH_MAX_PX, pace: 1, nose: NOSE, tail: TAIL, dust: { colour: '#fff3dc', count: 3, life: 1.1, back: 35, light: 0.7, size: [1, 1.8] } };
/** The witch is small and quick, and her broom's bristles shed a few violet sparks */
const WITCH: Flyer = { svg: witchSvg, view: WITCH_VIEW, share: 0.2, min: 64, max: 132, pace: 2.6, moons: 3.3, tail: { left: 2 / WITCH_VIEW.w, top: 26 / WITCH_VIEW.h }, dust: { colour: '#d9c8ff', count: 4, life: 0.7, back: 30, light: 0.9, size: [1, 1.6] } };

/** A bat, 16 × 9, its wings up and down: it flaps between the two */
const BAT = '<svg viewBox="0 0 16 9" fill="currentColor" aria-hidden="true">'
    + '<path class="awc-wing-a" d="M8 3.4C7.4 2.9 6.9 2.9 6.6 1.6L6.2 3C4.8 1.4 2.8.5.4.6 1.6 1.8 1.9 3 1.5 4.3 2.6 3.7 3.6 3.8 4.3 4.7 5 4.2 5.8 4.4 6.3 5.2L8 7.4 9.7 5.2C10.2 4.4 11 4.2 11.7 4.7 12.4 3.8 13.4 3.7 14.5 4.3 14.1 3 14.4 1.8 15.6.6 13.2.5 11.2 1.4 9.8 3L9.4 1.6C9.1 2.9 8.6 2.9 8 3.4Z"/>'
    + '<path class="awc-wing-b" d="M8 2.6C7.4 2.1 6.9 2.1 6.6.8L6.2 2.4C5 2.6 3.6 3.2 2.4 4.6 2 4.1 1.2 4 .5 4.4 1.2 5 1.5 5.7 1.4 6.4 2.6 5.8 3.8 5.6 5 5.9 5.4 5.3 6.2 5.2 6.8 5.7L8 6.8 9.2 5.7C9.8 5.2 10.6 5.3 11 5.9 12.2 5.6 13.4 5.8 14.6 6.4 14.5 5.7 14.8 5 15.5 4.4 14.8 4 14 4.1 13.6 4.6 12.4 3.2 11 2.6 9.8 2.4L9.4.8C9.1 2.1 8.6 2.1 8 2.6Z"/></svg>';
/** A flock is this many, each this wide in px on a phone's card */
const FLOCK: [number, number] = [3, 5];
const BAT_PX: [number, number] = [7, 15];
/** One under this wide is far off: fainter and slower */
const BAT_FAR_PX = 10;
/** A bat roams for this long, in seconds, between coming in and going out */
const BAT_SEC: [number, number] = [2.6, 4.6];
/** It comes in and goes out at about this pace, px a second on a phone's card, and takes this long at least */
const BAT_EDGE_SPEED = 85;
const BAT_EDGE_SEC = 1.2;
/** It never moves faster than this, px a second on a phone's card, whatever its loop, its way in and a jink add up to */
const BAT_TOP_SPEED = 300;
/** Seconds between flocks: at dusk, through the night, and with the season set by name (and before the first then) */
const BATS_DUSK: [number, number] = [60, 150];
const BATS_NIGHT: [number, number] = [240, 480];
const BATS_NAMED: [number, number] = [25, 50];
const BATS_FIRST: [number, number] = [5, 12];
/** No flock sets out this close to the witch's pass */
const BATS_CLEAR_MS = 12000;
/** And the witch waits this long at a time for a flock that's still up */
const BATS_WAIT_MS = 3000;

/**
 * The lights are lit by the sky's phase: the card's own (data-phase), or while the card is dragged through the hours,
 * the phase at the hour under the needle (data-awc-phase, which the slide writes)
 */
const lit = (phase: string) => `.animated-weather-card:is([data-phase="${phase}"]:not([data-awc-phase]), [data-awc-phase="${phase}"])`;
const LIT = { day: lit('day'), dawn: lit('dawn'), dusk: lit('dusk') };

const CSS = `
.awc-seasons, .awc-season-sky, .awc-season-lights { position: absolute; inset: 0; pointer-events: none; }
.awc-seasons { overflow: hidden; overflow: clip; border-radius: var(--ha-card-border-radius, 12px); }
.awc-season-sky { z-index: 6; }
/* The lights hang in front of the clouds, on the card's frame, and still behind the words */
.awc-seasons-front { z-index: 28; }
/* A bedside clock's night shows the time and nothing else */
[data-qn-night] .awc-seasons { display: none; }

/* The lights: a wire in swags, each swag with its bulbs, moving together when the wind gusts */
.awc-swag { position: absolute; top: 0; height: 0; transform-origin: 50% 0; animation: awc-gust-wire var(--awc-gust-sec, 6.5s) ease-in-out infinite; animation-delay: var(--awc-gust-delay, 0s); }
.awc-wire { position: absolute; top: 0; left: 0; display: block; overflow: visible; }
/* A dark wire, and a faint light along its top so it reads on a night sky */
.awc-wire path { fill: none; stroke: #070a12; stroke-opacity: 0.9; stroke-width: 0.9; }
/* The pin each swag hangs from */
.awc-wire circle { fill: #070a12; }
.animated-weather-card.theme-colors .awc-wire circle { fill: var(--secondary-text-color, #777); }
.awc-wire path + path { stroke: #fff; stroke-opacity: 0.14; stroke-width: 0.5; }
${LIT.day} .awc-wire path:first-child { stroke: #121822; stroke-opacity: 0.6; }
.animated-weather-card.theme-colors .awc-wire path:first-child { stroke: var(--secondary-text-color, #777); stroke-opacity: 0.7; }
.animated-weather-card.theme-colors .awc-wire path + path { display: none; }
.awc-bulb {
  position: absolute; width: calc(${BULB_W}px * var(--awc-k, 1)); height: calc(${BULB_H}px * var(--awc-k, 1)); margin-left: calc(${-BULB_W / 2}px * var(--awc-k, 1));
  transform-origin: 50% 0; transform: rotate(var(--awc-tilt, 0deg));
  animation: awc-gust-bulb var(--awc-gs, 6.5s) ease-in-out infinite; animation-delay: calc(var(--awc-gust-delay, 0s) + var(--awc-gd, 0s));
}
/* The socket it screws into, the glass, and the glass lit */
.awc-bulb::before { content: ''; position: absolute; left: 50%; top: 0; width: calc(2.2px * var(--awc-k, 1)); height: calc(2.4px * var(--awc-k, 1)); margin-left: calc(-1.1px * var(--awc-k, 1)); border-radius: 0.5px; background: #0b0f18; }
.awc-glass, .awc-lit { position: absolute; left: 0; right: 0; top: calc(2.2px * var(--awc-k, 1)); bottom: 0; border-radius: 50% 50% 50% 50% / 32% 32% 68% 68%; }
.awc-glass { background: #6b5f50; }
/* By day the glass is clear, and a coloured bulb's shows its colour */
${LIT.day} .awc-glass { background: linear-gradient(105deg, rgba(255, 255, 255, 0.55), rgba(255, 255, 255, 0.2) 60%); }
${LIT.day} .awc-bulb.awc-dyed .awc-glass { background: linear-gradient(105deg, rgba(255, 255, 255, 0.5), rgba(var(--awc-h), 0.45) 60%); }
.awc-lit {
  background: radial-gradient(circle at 50% 62%, var(--awc-w, #fff) 0%, var(--awc-t, #fff1d6) 38%, var(--awc-c, ${LIGHT_COLOR}) 80%);
  animation: awc-glow var(--awc-tw, 7s) ease-in-out infinite alternate; animation-delay: var(--awc-twd, 0s);
}
/* Its light on the sky around it: small, and gone before the first line of text */
.awc-lit::before {
  content: ''; position: absolute; left: 50%; top: 62%; width: calc(16px * var(--awc-k, 1)); height: calc(16px * var(--awc-k, 1)); margin: calc(-8px * var(--awc-k, 1)) 0 0 calc(-8px * var(--awc-k, 1)); border-radius: 50%;
  background: radial-gradient(circle, rgba(var(--awc-h, 255, 217, 163), 0.5) 0%, rgba(var(--awc-h, 255, 217, 163), 0.16) 40%, transparent 70%);
}
.awc-blink .awc-lit { animation: awc-blink var(--awc-tw, 9s) linear infinite; }
/* A lantern: a globe, and where it flickers, a candle's shallow flicker */
.awc-globe { width: calc(${GLOBE_W}px * var(--awc-k, 1) * var(--awc-s, 1)); height: calc(${GLOBE_H}px * var(--awc-k, 1) * var(--awc-s, 1)); margin-left: calc(${-GLOBE_W / 2}px * var(--awc-k, 1) * var(--awc-s, 1)); }
.awc-globe .awc-glass, .awc-globe .awc-lit { border-radius: 50%; }
/* Its cap, which a night sky would lose: a dark one with a little of the lantern's light along its top */
.awc-globe::before { z-index: 1; width: calc(2.6px * var(--awc-k, 1)); height: calc(1.8px * var(--awc-k, 1)); margin-left: calc(-1.3px * var(--awc-k, 1)); background: #1a1410; box-shadow: 0 -0.5px 0 rgba(255, 200, 150, 0.25); }
/* A globe, lit from a little off its middle and darker at its rim */
.awc-globe .awc-lit { background: radial-gradient(circle at 42% 38%, transparent 55%, rgba(60, 20, 0, 0.3) 100%), radial-gradient(circle at 42% 38%, var(--awc-w, #fff) 0%, var(--awc-t, #fff1d6) 30%, var(--awc-c, ${LIGHT_COLOR}) 62%); }
.awc-globe.awc-blink .awc-lit { animation: awc-candle var(--awc-tw, 3s) ease-in-out infinite; }
@keyframes awc-candle { 0%, 100% { opacity: 1; } 30% { opacity: 0.82; } 45% { opacity: 0.95; } 60% { opacity: 0.75; } 80% { opacity: 0.9; } }
/* Against a dusk or a dawn sky's own warm light the halo is fainter, or it turns the blue brown */
${LIT.dusk} .awc-lit::before, ${LIT.dawn} .awc-lit::before {
  background: radial-gradient(circle, rgba(var(--awc-h, 255, 217, 163), 0.32) 0%, rgba(var(--awc-h, 255, 217, 163), 0.1) 40%, transparent 70%);
}
/* By day the string is there, unlit */
${LIT.day} .awc-lit { display: none; }
/* On a theme's light card the light is fainter and the glass has an edge */
.awc-seasons[data-ground="light"] .awc-lit::before { opacity: 0.25; }
.awc-seasons[data-ground="light"] .awc-glass { box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.18); }
.awc-seasons[data-still] .awc-swag, .awc-seasons[data-still] .awc-bulb, .awc-seasons[data-still] .awc-lit,
.awc-season-lights[data-calm] .awc-swag, .awc-season-lights[data-calm] .awc-bulb { animation: none; }
@keyframes awc-glow { from { opacity: 0.9; } to { opacity: 1; } }
/* A flicker is a stutter, never a bulb gone dark */
@keyframes awc-blink { 0%, 70% { opacity: 1; } 72% { opacity: 0.55; } 74% { opacity: 0.9; } 75.5% { opacity: 0.6; } 79%, 100% { opacity: 1; } }
/* A gust: over, back past the middle, and settling, then still until the next. Each bulb swings as far as it does, in
   its own time; the wire's belly leans with them */
@keyframes awc-gust-bulb {
  0%, 100% { transform: rotate(var(--awc-tilt, 0deg)); }
  18% { transform: rotate(calc(var(--awc-tilt, 0deg) + var(--awc-sway, 0deg) * var(--awc-amp, 1))); }
  42% { transform: rotate(calc(var(--awc-tilt, 0deg) + var(--awc-sway, 0deg) * var(--awc-amp, 1) * -0.6)); }
  63% { transform: rotate(calc(var(--awc-tilt, 0deg) + var(--awc-sway, 0deg) * var(--awc-amp, 1) * 0.3)); }
  80% { transform: rotate(calc(var(--awc-tilt, 0deg) + var(--awc-sway, 0deg) * var(--awc-amp, 1) * -0.1)); }
}
@keyframes awc-gust-wire {
  0%, 100% { transform: skewX(0deg); }
  18% { transform: skewX(calc(var(--awc-sway, 0deg) * -0.8)); }
  42% { transform: skewX(calc(var(--awc-sway, 0deg) * 0.48)); }
  63% { transform: skewX(calc(var(--awc-sway, 0deg) * -0.24)); }
  80% { transform: skewX(calc(var(--awc-sway, 0deg) * 0.08)); }
}

/* Settled snow: a drift along the card's foot. It has volume, so
   it grows from the bottom while it snows and sinks as it melts; it never fades in */
.awc-seasons { --awc-snow-hi: #ffffff; --awc-snow-lo: #cdd9ec; --awc-snow-back: rgba(214, 225, 242, 0.55); }
.animated-weather-card[data-phase="night"] .awc-seasons { --awc-snow-hi: #e3ebf8; --awc-snow-lo: #b4c0d4; --awc-snow-back: rgba(180, 192, 212, 0.5); }
.animated-weather-card .awc-seasons[data-ground="dark"] { --awc-snow-hi: rgba(255, 255, 255, 0.78); --awc-snow-lo: rgba(255, 255, 255, 0.6); --awc-snow-back: rgba(255, 255, 255, 0.3); }
.animated-weather-card .awc-seasons[data-ground="light"] { --awc-snow-hi: rgba(110, 130, 160, 0.4); --awc-snow-lo: rgba(110, 130, 160, 0.16); --awc-snow-back: rgba(110, 130, 160, 0.1); }
.awc-snow { transform: scaleY(0); transform-origin: 50% 100%; transition: transform 90s cubic-bezier(0.5, 0, 0.9, 0.4); }
.awc-seasons[data-snowing] .awc-snow { transform: none; transition: transform 130s cubic-bezier(0.2, 0.7, 0.3, 1) 20s; }
.awc-seasons[data-snowing] .awc-drift-back { transition: transform 120s cubic-bezier(0.2, 0.7, 0.3, 1); }
.awc-seasons[data-snowing] .awc-drift-front { transition: transform 140s cubic-bezier(0.2, 0.7, 0.3, 1) 40s; }
.awc-seasons[data-still] .awc-snow { transition: none; }
.awc-drift { position: absolute; left: 0; bottom: 0; display: block; }
.awc-drift-back { fill: var(--awc-snow-back); }
.awc-drift-front path + path { fill: none; stroke: var(--awc-snow-hi); stroke-width: 0.5; stroke-opacity: 0.35; }
.awc-snow-hi { stop-color: var(--awc-snow-hi); }
.awc-snow-lo { stop-color: var(--awc-snow-lo); }

/* The card's own stars step out of the lights' row and away from Christmas Eve's star */
.star-gsap.awc-season-veiled { visibility: hidden; }

/* Christmas Eve's star: a steady point with tapered rays that shimmer, each on its own beat. A cool white, so it's a
   star and not one more of the lights */
.awc-star { position: absolute; width: ${STAR_BOX}px; height: ${STAR_BOX}px; margin: ${-STAR_BOX / 2}px 0 0 ${-STAR_BOX / 2}px; opacity: 0; transition: opacity 4s ease; }
.awc-star[data-on] { opacity: 1; }
.awc-star i { position: absolute; left: 50%; top: 50%; }
.awc-star-glow { width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; background: radial-gradient(circle, rgba(214, 228, 255, 0.45) 0%, rgba(214, 228, 255, 0.12) 35%, transparent 70%); animation: awc-star-glow 11s ease-in-out infinite alternate; }
.awc-star-core { width: 2.6px; height: 2.6px; margin: -1.3px 0 0 -1.3px; border-radius: 50%; background: #eef4ff; }
.awc-star-v, .awc-star-h { clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
.awc-star-v { width: 1.4px; height: 36px; margin: -18px 0 0 -0.7px; background: linear-gradient(transparent, rgba(238, 244, 255, 0.95) 50%, transparent); animation: awc-ray-v 7.3s linear infinite; }
.awc-star-h { width: 22px; height: 1.1px; margin: -0.55px 0 0 -11px; background: linear-gradient(90deg, transparent, rgba(238, 244, 255, 0.95) 50%, transparent); animation: awc-ray-h 7.3s linear infinite; animation-delay: -3.1s; }
.awc-star-d { width: 10px; height: 0.8px; margin: -0.4px 0 0 -5px; background: linear-gradient(90deg, transparent, rgba(238, 244, 255, 0.3) 50%, transparent); transform: rotate(45deg); }
.awc-star-d + .awc-star-d { transform: rotate(-45deg); }
.awc-seasons[data-still] .awc-star i { animation: none; }
@keyframes awc-ray-v { 0%, 100% { transform: scaleY(1); } 23% { transform: scaleY(0.84); } 31% { transform: scaleY(0.97); } 58% { transform: scaleY(0.8); } }
@keyframes awc-ray-h { 0%, 100% { transform: scaleX(1); } 23% { transform: scaleX(0.84); } 31% { transform: scaleX(0.97); } 58% { transform: scaleX(0.8); } }
@keyframes awc-star-glow { from { opacity: 0.75; } to { opacity: 1; } }

/* A sky lantern: paper lit from inside, swaying a little as it rises; its flame flickers */
.awc-skylantern { position: absolute; left: 0; top: 0; opacity: 0; will-change: transform, opacity; }
.awc-skylantern i { position: absolute; display: block; }
.awc-skylantern-sway { left: 0; top: 0; width: 100%; height: 100%; animation: awc-lantern-sway var(--awc-ls, 3.6s) ease-in-out infinite alternate; }
.awc-skylantern-paper { left: 0; top: 0; width: 100%; height: 100%; border-radius: 46% 46% 30% 30% / 58% 58% 22% 22%; box-shadow: inset 0 -1px 0 #8a3414;
  background: radial-gradient(ellipse 70% 55% at 50% 88%, #fff1c4 0%, rgba(255, 214, 130, 0.9) 35%, rgba(255, 214, 130, 0) 75%), linear-gradient(to top, #ffb04a 0%, #f08332 55%, #c9541f 100%); }
.awc-skylantern-glow { left: 50%; top: 62%; width: 320%; height: 240%; margin: -120% 0 0 -160%; border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 170, 80, 0.34) 0%, rgba(255, 170, 80, 0.1) 40%, transparent 70%); animation: awc-lantern-flame var(--awc-lf, 0.7s) linear infinite alternate; }
@keyframes awc-lantern-sway { from { transform: translateX(calc(var(--awc-lx, 1.5px) * -1)) rotate(calc(var(--awc-lr, 3deg) * -1)); } to { transform: translateX(var(--awc-lx, 1.5px)) rotate(var(--awc-lr, 3deg)); } }
@keyframes awc-lantern-flame { 0% { opacity: 0.8; } 22% { opacity: 1; } 47% { opacity: 0.86; } 71% { opacity: 0.97; } 100% { opacity: 0.78; } }
.awc-seasons[data-still] .awc-skylantern i { animation: none; }

/* Fireflies: each drifts about its own place and flashes on its own beat, a quick rise and a slower fall, in a
   firefly's yellow-green, so none reads as one of the stars */
.awc-fireflies { position: absolute; left: 0; top: 0; opacity: 0; transition: opacity 3s ease; }
.awc-fireflies[data-on] { opacity: 1; }
.awc-firefly { position: absolute; width: 0; height: 0; animation: awc-firefly-x var(--awc-dx-s, 9s) ease-in-out infinite alternate; animation-delay: var(--awc-dd, 0s); }
.awc-firefly i { position: absolute; display: block; }
.awc-firefly-y { left: 0; top: 0; animation: awc-firefly-y var(--awc-dy-s, 7s) ease-in-out infinite alternate; animation-delay: var(--awc-dd, 0s); }
.awc-firefly-light { left: 0; top: 0; width: calc(9px * var(--awc-fk, 1)); height: calc(9px * var(--awc-fk, 1)); margin: calc(-4.5px * var(--awc-fk, 1)) 0 0 calc(-4.5px * var(--awc-fk, 1)); border-radius: 50%; opacity: 0;
  background: radial-gradient(circle, #f1ffc4 0%, #b6f23e 14%, rgba(132, 226, 48, 0.45) 30%, rgba(110, 214, 50, 0.14) 56%, transparent 72%);
  animation: var(--awc-fn, awc-firefly-flash-6) var(--awc-fs, 6s) linear infinite; animation-delay: var(--awc-fd, 0s); }
.awc-firefly-z { left: 0; top: 0; animation: awc-firefly-z var(--awc-dz-s, 3.4s) ease-in-out infinite alternate; }
@keyframes awc-firefly-z { from { transform: translate(-3px, 1.5px); } to { transform: translate(3px, -1.5px); } }
@keyframes awc-firefly-x { from { transform: translateX(calc(var(--awc-dx, 14px) * -1)); } to { transform: translateX(var(--awc-dx, 14px)); } }
@keyframes awc-firefly-y { from { transform: translateY(calc(var(--awc-dy, 8px) * -1)); } to { transform: translateY(var(--awc-dy, 8px)); } }
@keyframes awc-firefly-flash-4 { 0%, 82.5% { opacity: 0; transform: translate(0, 0); } 85.5% { opacity: 1; transform: translate(0.6px, -1.6px); } 90.0% { opacity: 1; transform: translate(1.6px, -3.6px); } 100% { opacity: 0; transform: translate(-0.4px, -5px); } }
@keyframes awc-firefly-flash-5 { 0%, 86.0% { opacity: 0; transform: translate(0, 0); } 88.4% { opacity: 1; transform: translate(0.6px, -1.6px); } 92.0% { opacity: 1; transform: translate(1.6px, -3.6px); } 100% { opacity: 0; transform: translate(-0.4px, -5px); } }
@keyframes awc-firefly-flash-6 { 0%, 88.3% { opacity: 0; transform: translate(0, 0); } 90.3% { opacity: 1; transform: translate(0.6px, -1.6px); } 93.3% { opacity: 1; transform: translate(1.6px, -3.6px); } 100% { opacity: 0; transform: translate(-0.4px, -5px); } }
@keyframes awc-firefly-flash-7 { 0%, 90.0% { opacity: 0; transform: translate(0, 0); } 91.7% { opacity: 1; transform: translate(0.6px, -1.6px); } 94.3% { opacity: 1; transform: translate(1.6px, -3.6px); } 100% { opacity: 0; transform: translate(-0.4px, -5px); } }
@keyframes awc-firefly-flash-8 { 0%, 91.2% { opacity: 0; transform: translate(0, 0); } 92.8% { opacity: 1; transform: translate(0.6px, -1.6px); } 95.0% { opacity: 1; transform: translate(1.6px, -3.6px); } 100% { opacity: 0; transform: translate(-0.4px, -5px); } }
@keyframes awc-firefly-flash-9 { 0%, 92.2% { opacity: 0; transform: translate(0, 0); } 93.6% { opacity: 1; transform: translate(0.6px, -1.6px); } 95.6% { opacity: 1; transform: translate(1.6px, -3.6px); } 100% { opacity: 0; transform: translate(-0.4px, -5px); } }

/* The aurora: curtains of green light, brightest along their lower edge, with rays rising to a little violet; they sway and breathe, behind everything in the sky */
.awc-aurora { position: absolute; left: 0; right: 0; top: 0; height: 66%; opacity: 0; transition: opacity 6s ease; overflow: hidden; }
.awc-aurora i { position: absolute; display: block; }
.awc-curtain { top: 0; transition: opacity 3s ease; }
.awc-curtain-light { left: 0; right: 0; top: 0; bottom: 0; will-change: transform, opacity;
  -webkit-mask: linear-gradient(90deg, transparent 0%, rgba(0, 0, 0, 0.6) 14%, #000 28%, #000 72%, rgba(0, 0, 0, 0.6) 86%, transparent 100%);
  mask: linear-gradient(90deg, transparent 0%, rgba(0, 0, 0, 0.6) 14%, #000 28%, #000 72%, rgba(0, 0, 0, 0.6) 86%, transparent 100%);
  animation: awc-aurora-sway var(--awc-as, 23s) ease-in-out infinite alternate, awc-aurora-breathe var(--awc-ab, 9s) ease-in-out infinite alternate; animation-delay: var(--awc-ad, 0s); }
/* Its light, stretching on its own beat: green, brightest along its lower edge, which curves and fades away, a little violet at its top. Its sides are feathered by the curtain's own mask */
.awc-curtain-glow { left: 0; right: 0; top: 0; bottom: 0; overflow: hidden; transform-origin: 50% 0; will-change: transform;
  background: linear-gradient(to bottom, rgba(${AURORA_VIOLET}, 0) 0%, rgba(${AURORA_VIOLET}, ${(CURTAIN_BASE * 0.3).toFixed(3)}) 14%, rgba(${AURORA_GREEN}, ${(CURTAIN_BASE * 0.4).toFixed(3)}) 42%, rgba(${AURORA_GREEN}, ${(CURTAIN_BASE * 0.75).toFixed(3)}) 58%, rgba(${AURORA_GREEN}, ${CURTAIN_BASE}) 72%, rgba(${AURORA_GREEN}, ${(CURTAIN_BASE * 0.7).toFixed(3)}) 86%, rgba(${AURORA_GREEN}, 0) 100%);
  -webkit-mask: radial-gradient(ellipse 58% 100% at 50% 0%, #000 0%, #000 52%, rgba(0, 0, 0, 0.5) 74%, rgba(0, 0, 0, 0.12) 90%, transparent 100%);
  mask: radial-gradient(ellipse 58% 100% at 50% 0%, #000 0%, #000 52%, rgba(0, 0, 0, 0.5) 74%, rgba(0, 0, 0, 0.12) 90%, transparent 100%);
  animation: awc-aurora-stretch var(--awc-ah, 15s) ease-in-out infinite alternate; animation-delay: var(--awc-ad, 0s); }
/* Its rays: two layers of uneven upright streaks, of different widths, drifting opposite ways along the curtain, fading out upward as it does */
.awc-rays { left: -20%; width: 140%; top: 0; height: 90%; will-change: transform; background: repeating-linear-gradient(90deg, rgba(${AURORA_GREEN}, 0) 0, rgba(${AURORA_GREEN}, ${(CURTAIN_RAYS / 2).toFixed(3)}) 11px, rgba(${AURORA_GREEN}, ${(CURTAIN_RAYS / 8).toFixed(3)}) 24px, rgba(${AURORA_GREEN}, ${(CURTAIN_RAYS / 2.6).toFixed(3)}) 36px, rgba(${AURORA_GREEN}, 0) 53px);
  -webkit-mask: linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.45) 40%, #000 75%, transparent 100%);
  mask: linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.45) 40%, #000 75%, transparent 100%);
  animation: awc-aurora-rays var(--awc-ar, 31s) ease-in-out infinite alternate; animation-delay: var(--awc-ad, 0s); }
.awc-rays + .awc-rays { background: repeating-linear-gradient(90deg, rgba(${AURORA_GREEN}, 0) 0, rgba(${AURORA_GREEN}, ${(CURTAIN_RAYS / 2.4).toFixed(3)}) 19px, rgba(${AURORA_GREEN}, 0) 41px, rgba(${AURORA_GREEN}, ${(CURTAIN_RAYS / 2).toFixed(3)}) 63px, rgba(${AURORA_GREEN}, 0) 89px); animation-direction: alternate-reverse; animation-duration: calc(var(--awc-ar, 31s) * 1.3); }
@keyframes awc-aurora-sway { from { transform: translateX(-7%) skewX(-6deg); } to { transform: translateX(7%) skewX(6deg); } }
@keyframes awc-aurora-stretch { from { transform: scaleY(0.88); } to { transform: scaleY(1.08); } }
@keyframes awc-aurora-breathe { from { opacity: 0.5; } to { opacity: 1; } }
@keyframes awc-aurora-rays { from { transform: translateX(-9%); } to { transform: translateX(9%); } }
.awc-seasons[data-still] .awc-aurora i { animation: none; }

/* A shooting star: the bright end of a streak that tapers to nothing behind it, turned about its head; a bright one's train stays a moment */
.awc-meteor { position: absolute; left: 0; top: 0; height: calc(1.6px * var(--awc-mk, 1)); margin-top: calc(-0.8px * var(--awc-mk, 1)); opacity: 0; will-change: transform, opacity; }
.awc-meteor i { position: absolute; display: block; }
.awc-meteor-tail { left: 0; right: 0; top: 0; bottom: 0; clip-path: polygon(0 50%, 93% 0, 100% 50%, 93% 100%);
  background: linear-gradient(90deg, rgba(196, 214, 255, 0) 0%, rgba(196, 214, 255, 0.18) 45%, rgba(230, 238, 255, 0.6) 85%, rgba(255, 251, 238, 0.95) 100%); }
.awc-meteor-head { right: calc(-0.8px * var(--awc-mk, 1)); top: 50%; width: calc(2px * var(--awc-mk, 1)); height: calc(2px * var(--awc-mk, 1)); margin-top: calc(-1px * var(--awc-mk, 1)); border-radius: 50%;
  background: radial-gradient(circle, #fff 0%, rgba(255, 250, 235, 0.55) 35%, transparent 65%); }
.awc-meteor[data-bright] { height: calc(2.4px * var(--awc-mk, 1)); margin-top: calc(-1.2px * var(--awc-mk, 1)); }
.awc-meteor[data-bright] .awc-meteor-head { right: calc(-1.4px * var(--awc-mk, 1)); width: calc(3.5px * var(--awc-mk, 1)); height: calc(3.5px * var(--awc-mk, 1)); margin-top: calc(-1.75px * var(--awc-mk, 1)); }
.awc-meteor-train { position: absolute; left: 0; top: 0; height: 1px; margin-top: -0.5px; opacity: 0; will-change: transform, opacity;
  background: linear-gradient(90deg, rgba(170, 240, 205, 0) 0%, rgba(170, 240, 205, 0.5) 30%, rgba(170, 240, 205, 0.5) 85%, rgba(170, 240, 205, 0) 100%); }

/* The sleigh: pale against the sky, and a dark shape where it crosses the moon */
.awc-sleigh { position: absolute; top: 0; left: 0; color: #c9d3ea; will-change: transform, opacity; }
.awc-sleigh-body { position: relative; line-height: 0; }
.awc-pale { opacity: 0.55; }
.awc-hat { opacity: 0.95; }
.awc-sleigh-svg { display: block; width: 100%; height: auto; overflow: visible; }
.animated-weather-card.theme-colors .awc-sleigh { color: var(--primary-text-color, currentColor); }
/* The moon's own box, with its phase's mask: the dark copy shows only on the lit part */
.awc-moon-clip { position: absolute; overflow: hidden; border-radius: 50%; -webkit-mask: var(--awc-moon-mask, none) center / 100% 100% no-repeat; mask: var(--awc-moon-mask, none) center / 100% 100% no-repeat; }
.awc-moon-clip > div { position: absolute; }
.awc-sleigh-shade { color: #161c30; }
.awc-sleigh-shade .awc-pale { opacity: 0.82; }
/* The gallop: legs out, then gathered, each animal a beat behind the one ahead, and rising and falling as it runs */
.awc-legs-a { animation: awc-stride-a 0.54s steps(1) infinite; animation-delay: var(--awc-late, 0s); }
.awc-legs-b { opacity: 0; animation: awc-stride-b 0.54s steps(1) infinite; animation-delay: var(--awc-late, 0s); }
.awc-deer { animation: awc-bob 0.27s ease-in-out infinite alternate; animation-delay: var(--awc-late, 0s); }
.awc-sled { transform-box: fill-box; transform-origin: 50% 100%; animation: awc-sled 1.3s ease-in-out infinite alternate; }
@keyframes awc-stride-a { 0% { opacity: 1; } 57%, 100% { opacity: 0; } }
@keyframes awc-stride-b { 0% { opacity: 0; } 57%, 100% { opacity: 1; } }
@keyframes awc-bob { from { transform: translateY(-0.8px); } to { transform: translateY(0.8px); } }
@keyframes awc-sled { from { transform: translateY(-0.5px) rotate(-1.2deg); } to { transform: translateY(0.5px) rotate(1.2deg); } }
/* The witch's cape snaps in the wind of her flight, and she swoops: up and down, her nose following a quarter turn behind */
.awc-cape { animation-duration: 0.46s; }
.awc-swoop { animation: awc-swoop 1.2s ease-in-out infinite alternate; }
.awc-pitch { transform-box: fill-box; transform-origin: 50% 60%; animation: awc-pitch 1.2s ease-in-out infinite alternate; animation-delay: -0.6s; }
@keyframes awc-swoop { from { transform: translateY(-5px); } to { transform: translateY(5px); } }
@keyframes awc-pitch { from { transform: rotate(5deg); } to { transform: rotate(-5deg); } }
/* Bats: dark against a dusk sky, pale and faint at night, their wings beating */
.awc-bat, .awc-bat-shade { position: absolute; top: 0; left: 0; color: #c9d3ea; will-change: transform, opacity; }
.awc-bat svg, .awc-bat-shade svg { display: block; width: 100%; height: auto; overflow: visible; opacity: 0.5; }
/* Across the moon a bat is a dark shape on the bright disc */
.awc-bat-shade { color: #161c30; }
.awc-bat-shade svg, .awc-bat-shade[data-far] svg { opacity: 0.9; }
.animated-weather-card[data-phase="dusk"] .awc-bat { color: #15121f; }
.animated-weather-card[data-phase="dusk"] .awc-bat svg { opacity: 0.8; }
.animated-weather-card.theme-colors .awc-bat { color: var(--primary-text-color, currentColor); }
.awc-bat[data-far] svg { opacity: 0.3; }
.animated-weather-card[data-phase="dusk"] .awc-bat[data-far] svg { opacity: 0.65; }
.awc-wing-a { animation: awc-stride-a var(--awc-flap, 0.14s) steps(1) infinite; animation-delay: var(--awc-late, 0s); }
.awc-wing-b { opacity: 0; animation: awc-stride-b var(--awc-flap, 0.14s) steps(1) infinite; animation-delay: var(--awc-late, 0s); }
/* Now and then it glides, wings up */
.awc-glide .awc-wing-a { opacity: 1; animation: none; }
.awc-glide .awc-wing-b { opacity: 0; animation: none; }
/* The lead reindeer's nose, lit as a plane's beacon is */
.awc-nose { position: absolute; width: 2.5px; height: 2.5px; margin: -1.25px 0 0 -1.25px; border-radius: 50%; background: #ff5a4a; box-shadow: 0 0 5px 1.5px rgba(255, 90, 74, 0.6); animation: awc-nose 1.6s ease-in-out infinite alternate; }
@keyframes awc-nose { from { opacity: 0.75; } to { opacity: 1; } }
/* What the runner leaves behind it: a few sparks left in the sky as it goes on, going out */
.awc-dust { position: absolute; width: 1.5px; height: 1.5px; margin: -0.75px 0 0 -0.75px; border-radius: 50%; background: var(--awc-dust, #fff3dc); opacity: 0; animation: awc-dust 1.1s linear infinite; }
@keyframes awc-dust { from { opacity: var(--awc-dust-o, 0.7); transform: none; } to { opacity: 0; transform: translate(var(--awc-back, -35px), 7px); } }

/* The fireworks are drawn on one canvas, over the open sky beside the words */
.awc-fireworks { position: absolute; display: block; }
`;

/** One star of a shell: where it is, how it moves, and how long it burns */
interface Spark {
    x: number; y: number; vx: number; vy: number;
    age: number; life: number;
    rgb: readonly [number, number, number];
    /** Its last places, each x, y and when, newest last, for as many seconds back as it keeps */
    trail: number[];
    keep: number;
    /** How fast it glitters as it dies, in Hz, and where in that it starts */
    flicker: number; phase: number;
    /** A fleck of the confetti shell, a slip of paper: how far it swings aside in px as it comes down, turning with the swing */
    fleck?: number;
    /** A fleck's own share of the fall, and how it lies */
    sink?: number; turn?: number;
}

/** One shell to send up: its share of a full one's size and light, where across the sky (0 to 1), and what kind */
interface ShellPlan {
    size?: number; light?: number; at?: number;
    /** No further across the sky than this share of it */
    most?: number;
    /** At this share of the sky's height */
    up?: number;
    /** A full shell in the show's busy minutes too: the closing salvo's */
    whole?: boolean;
    /** Into another shell if it must: an hour's shell on its last try */
    loose?: boolean;
    /** The hour's last: as large as a shell comes */
    grand?: boolean;
    confetti?: boolean; willow?: boolean;
    rgb?: readonly [number, number, number];
    /** Whatever is up already: the salvos', and the confetti's */
    force?: boolean;
}

/** One shell: rising, then broken into its stars */
interface Shell {
    x: number; from: number; to: number; drift: number;
    age: number; broke: number;
    radius: number; light: number;
    rgb: readonly [number, number, number];
    willow: boolean;
    /** The shell that ends a national day's volleys: it breaks into flecks of every colour, which flutter down */
    confetti?: boolean;
    /** The side its flecks drift to, in px a second */
    wind?: number;
    sparks: Spark[];
}

/** Seconds a shell climbs, and the dark moment before it breaks */
const RISE_SEC = 0.9;
const HUSH_SEC = 0.08;

class Overlay implements SeasonsOverlay {
    private seasons: readonly SeasonEffect[] = [];
    private root?: HTMLElement;
    /** The lights' own root, beside the animation layer, in front of the clouds */
    private front?: HTMLElement;
    private sky?: HTMLElement;
    private lights?: HTMLElement;
    /** What the lights and the drift were made for: the width, and which of them */
    private strung = '';
    private observer?: ResizeObserver;
    /** Watches the card's condition, so snow starts to settle as it starts to fall */
    private watcher?: MutationObserver;
    private star?: HTMLElement;
    private veilTimer?: number;
    private flyTimer?: number;
    private batTimer?: number;
    private flocked = false;
    private volleyTimer?: number;
    private meteorTimer?: number;
    private lanternTimer?: number;
    /** Volleys left of the hour's few */
    private phrase = 0;
    /** The hour whose volleys have been fired, as day × 24 + hour */
    private firedHour = -1;
    /** The volley timer is only waiting for the next minute, with nothing due */
    private watching = false;
    /** Volleys fired, for a preview's every fourth */
    private fired = 0;
    /** Midnight's show is in one of its busy minutes */
    private busy = false;
    /** The show's closing salvo has gone up */
    private closed = false;
    /** Where the last two shells opened, across the sky */
    private lastX: number[] = [];
    /** A lantern has gone up: with the season set by name, the first rises sooner than the rest */
    private risen = false;
    private fireflies?: HTMLElement;
    /** What the fireflies were made for: the open sky they keep to */
    private flies = '';
    private aurora?: HTMLElement;
    /** A shooting star has crossed: with the season set by name, the first comes sooner than the rest */
    private shot = false;
    /** The last one's start, its way and when, so a second close behind doesn't run beside it */
    private lastMeteor?: { x: number; y: number; ux: number; uy: number; at: number };
    private shellTimers = new Set<number>();
    private flown = false;
    private timelines = new Set<GSAPTimeline>();
    /** When the next sleigh is due (performance.now), kept across a pause so a card that's often hidden still gets its pass */
    private sleighDue?: number;
    private canvas?: HTMLCanvasElement;
    /** The canvas's place in the layer, and its scale */
    private box = { x: 0, y: 0, w: 0, h: 0, scale: 1 };
    private shells: Shell[] = [];
    private frame = 0;
    private last = 0;

    constructor(private readonly host: SeasonsHost) {}

    update(seasons: readonly SeasonEffect[]): void {
        this.seasons = [...seasons];
        if (!this.seasons.length) { this.clear(); return; }
        if (!this.mount()) return;
        // The card's stars are drawn a moment after its weather starts
        clearTimeout(this.veilTimer);
        this.veilTimer = window.setTimeout(() => this.veilStars(), 1500);
        this.flag('data-still', this.host.still());
        this.syncLights();
        this.syncSky();
        this.syncSleigh();
        this.syncBats();
        this.syncFireworks();
        this.syncMeteors();
        this.syncLanterns();
        this.syncFireflies();
        this.syncAurora();
    }

    /** The card pauses its own tweens; what waits here is the next pass, the next volley and the fireworks' own clock */
    pause(): void {
        this.stopTimers();
    }

    resume(): void {
        if (this.seasons.length) this.update(this.seasons);
        if (this.shells.length) this.run();
    }

    /** The card has killed every tween on it: what was crossing the sky comes down, and the lights, the snow and the star stay */
    land(): void {
        this.timelines.forEach(tl => tl.kill());
        this.timelines.clear();
        this.sky?.querySelectorAll('.awc-sleigh, .awc-bat, .awc-moon-clip, .awc-meteor, .awc-meteor-train, .awc-skylantern').forEach(el => el.remove());
    }

    destroy(): void {
        this.seasons = [];
        this.clear();
    }

    /**
     * What the season flies or fires, now, for the dev card's button: the sleigh, the witch (or the bats, while she's
     * up), a volley. Under the same sky as ever: a night one that could show it
     */
    show(): void {
        if (this.seasons.includes('christmas')) this.fly(SLEIGH);
        else if (this.seasons.includes('halloween') && !this.fly(WITCH)) this.flyBats();
        if (this.seasons.includes('new_year') || this.seasons.includes('national_day')) this.volley();
        if (this.shower()) this.meteor();
        if (this.seasons.includes('lanterns')) this.lantern();
    }

    /** Say something of both roots, the sky's and the lights' */
    private flag(name: string, on: boolean): void {
        this.root?.toggleAttribute(name, on);
        this.front?.toggleAttribute(name, on);
    }

    /** The card's own element, which carries its condition and layout */
    private card(): HTMLElement | null {
        return this.host.element.querySelector('.animated-weather-card');
    }

    /** The layers, in the card's animation layer: made again when the card has drawn itself anew */
    private mount(): boolean {
        const layer = this.host.element.querySelector('.animation-layer');
        if (!layer) return false;
        if (this.root?.isConnected && this.root.parentElement === layer) return true;
        this.clear();
        const root = document.createElement('div');
        root.className = 'awc-seasons';
        const style = document.createElement('style');
        style.textContent = CSS;
        const sky = document.createElement('div');
        sky.className = 'awc-season-sky';
        const lights = document.createElement('div');
        lights.className = 'awc-season-lights';
        root.append(style, sky);
        layer.appendChild(root);
        const front = document.createElement('div');
        front.className = 'awc-seasons awc-seasons-front';
        front.setAttribute('aria-hidden', 'true');
        front.appendChild(lights);
        (layer.parentElement ?? layer).appendChild(front);
        this.root = root;
        this.front = front;
        this.sky = sky;
        this.lights = lights;
        this.strung = '';
        const again = () => { this.syncLights(); this.syncSky(); this.syncFireflies(); this.syncAurora(); this.veilStars(); };
        if (typeof ResizeObserver !== 'undefined') {
            this.observer = new ResizeObserver(again);
            this.observer.observe(front);
        }
        const card = this.card();
        if (card && typeof MutationObserver !== 'undefined') {
            this.watcher = new MutationObserver(again);
            this.watcher.observe(card, { attributes: true, attributeFilter: ['class'] });
        }
        return true;
    }

    private clear(): void {
        this.stopTimers();
        clearTimeout(this.veilTimer);
        this.observer?.disconnect();
        this.observer = undefined;
        this.watcher?.disconnect();
        this.watcher = undefined;
        this.star = undefined;
        this.timelines.forEach(tl => tl.kill());
        this.timelines.clear();
        this.host.element.querySelectorAll('.awc-season-veiled').forEach(el => el.classList.remove('awc-season-veiled'));
        this.root?.remove();
        this.front?.remove();
        this.root = this.front = this.sky = this.lights = undefined;
        this.canvas = undefined;
        this.shells = [];
        this.strung = '';
        this.flown = false;
        this.flocked = false;
        this.shot = false;
        this.risen = false;
        this.fireflies = this.aurora = undefined;
        this.flies = '';
        this.lastMeteor = undefined;
        this.sleighDue = undefined;
    }

    private stopTimers(): void {
        clearTimeout(this.flyTimer);
        clearTimeout(this.batTimer);
        clearTimeout(this.volleyTimer);
        clearTimeout(this.meteorTimer);
        clearTimeout(this.lanternTimer);
        this.meteorTimer = this.lanternTimer = undefined;
        this.shellTimers.forEach(t => clearTimeout(t));
        this.shellTimers.clear();
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        this.flyTimer = this.batTimer = this.volleyTimer = undefined;
        this.watching = false;
    }

    private compact(): boolean {
        return !!this.host.config()?.compact;
    }

    /** A bedside clock at night, where nothing may move or shine */
    private quiet(): boolean {
        return this.host.element.matches('[data-qn-night]') || !!this.host.element.querySelector('[data-qn-night]');
    }

    /** A night sky that could show something up in it */
    private openNight(): boolean {
        const card = this.card();
        return !!card && this.host.night() && !this.quiet() && OPEN_SKIES.some(c => card.classList.contains(c));
    }

    /** The layer's size, as the sleigh and the fireworks measure the sky */
    private size(): { w: number; h: number } {
        const sky = this.sky;
        return { w: sky?.offsetWidth || this.host.element.offsetWidth || 400, h: sky?.offsetHeight || this.host.element.offsetHeight || 200 };
    }

    // The lights

    /** The lights, and the snow that settles on them and along the card's foot while it really snows */
    private syncLights(): void {
        const lights = this.lights;
        const card = this.card();
        const root = this.root;
        if (!lights || !card || !root) return;
        const config = this.host.config();
        const christmas = this.seasons.includes('christmas') && !this.compact();
        const halloween = this.seasons.includes('halloween') && !this.compact();
        const strung = (christmas || halloween) && config?.seasonal_lights !== false;
        const snow = christmas && config?.seasonal_snow !== false;
        const width = strung || snow ? Math.round(lights.clientWidth || this.host.element.clientWidth) : 0;
        // A gust swings them: nothing in still air, a few degrees in a breeze, well over in a gale
        const sway = Math.min(SWAY_MAX_DEG, Math.max(0, (this.host.wind() - SWAY_FROM_KMH) * SWAY_DEG_PER_KMH));
        lights.style.setProperty('--awc-sway', `${sway.toFixed(1)}deg`);
        // In still air nothing runs, so no layer is kept moving for nothing
        lights.toggleAttribute('data-calm', sway === 0);
        lights.style.setProperty('--awc-k', lightsScale(width).toFixed(2));
        this.flag('data-snowing', snow && SNOW_SKIES.some(c => card.classList.contains(c)));
        // On a theme's own background, the light and the snow are drawn for a light card or a dark one
        const ground = config?.color_palette === 'theme' ? this.ground() : '';
        for (const el of [root, this.front]) {
            if (ground) el?.setAttribute('data-ground', ground);
            else el?.removeAttribute('data-ground');
        }
        // Warm white at Christmas and lantern orange at Halloween, or each season's colours
        const multi = config?.seasonal_lights_style === 'multi';
        const palette = christmas ? (multi ? LIGHT_COLORS : undefined) : multi ? LANTERN_COLORS : LANTERN;
        const made = `${width}|${strung}|${snow}|${palette?.length ?? 0}|${christmas}`;
        if (made === this.strung) return;
        this.strung = made;
        lights.textContent = '';
        if (!width) return;
        lights.innerHTML = (strung ? stringLights(width, palette, !christmas) : '') + (snow ? snowDrift(width) : '');
        this.veilStars();
    }

    /** A theme's card, light or dark, from what its ha-card is filled with */
    private ground(): 'light' | 'dark' {
        const card = this.host.element.querySelector('ha-card') ?? this.host.element;
        return groundOf(card, this.card() ?? card);
    }

    /** The card's own stars step out of the lights' row, and away from Christmas Eve's star */
    private veilStars(): void {
        const lights = this.lights;
        if (!lights) return;
        const origin = lights.getBoundingClientRect();
        const strung = !!lights.querySelector('.awc-bulb');
        const row = STARS_CLEAR_PX * lightsScale(origin.width);
        const eve = this.star?.hasAttribute('data-on') || this.star?.hasAttribute('data-due') ? this.star.getBoundingClientRect() : undefined;
        this.host.element.querySelectorAll('.star-gsap').forEach(star => {
            const r = star.getBoundingClientRect();
            const x = r.left + r.width / 2;
            const y = r.top + r.height / 2;
            const near = !!eve && Math.hypot(x - (eve.left + eve.width / 2), y - (eve.top + eve.height / 2)) < eve.width / 2 + 4;
            star.classList.toggle('awc-season-veiled', (strung && y - origin.top < row) || near);
        });
    }

    // Christmas Eve's star

    /** One bright star in a clear sky on Christmas Eve's night, above the temperature, well clear of the moon */
    private syncSky(): void {
        const sky = this.sky;
        const card = this.card();
        if (!sky || !card) return;
        const config = this.host.config();
        const eve = christmasNight(this.host.date()) || seasonalOf(config?.seasonal) === 'christmas';
        const on = this.seasons.includes('christmas') && eve && config?.seasonal_sky !== false && !this.compact()
            // A theme's plain background has no night sky, and only a clear one shows its stars
            && config?.color_palette !== 'theme' && this.host.night() && !this.quiet() && card.classList.contains('clear-night');
        if (!on) {
            if (this.star?.hasAttribute('data-on')) { this.star.removeAttribute('data-on'); this.veilStars(); }
            this.star?.removeAttribute('data-due');
            return;
        }
        if (!this.star?.isConnected) {
            const star = document.createElement('div');
            star.className = 'awc-star';
            star.innerHTML = '<i class="awc-star-glow"></i><i class="awc-star-d"></i><i class="awc-star-d"></i><i class="awc-star-v"></i><i class="awc-star-h"></i><i class="awc-star-core"></i>';
            sky.appendChild(star);
            this.star = star;
        }
        const { w, h } = this.size();
        const size = starSize(h);
        const half = size / 2;
        const y = Math.max(LIGHTS_REACH_PX * lightsScale(w) + half + 4, h * STAR_Y);
        // Clear of the hero's lines at its height, and a moon and a half from the moon: with no room, no star
        const textEnd = this.textEndX(sky, y - half, y + half);
        const moon = this.moonDisc(sky);
        const x = Math.max(w * STAR_X, textEnd + half);
        const room = moon ? x < moon.x - moon.r * 4 : x < w - size;
        const star = this.star;
        star.style.left = `${x.toFixed(1)}px`;
        star.style.top = `${y.toFixed(1)}px`;
        star.style.transform = `scale(${(size / STAR_BOX).toFixed(3)})`;
        if (!room) { star.removeAttribute('data-on'); star.removeAttribute('data-due'); return; }
        if (star.hasAttribute('data-on') || star.hasAttribute('data-due')) return;
        // Shown a frame after it's placed, so it fades in
        star.setAttribute('data-due', '');
        this.veilStars();
        requestAnimationFrame(() => {
            if (!star.isConnected || !star.hasAttribute('data-due')) return;
            star.removeAttribute('data-due');
            star.setAttribute('data-on', '');
        });
    }

    // The sleigh

    private syncSleigh(): void {
        const flyer = this.seasons.includes('christmas') ? SLEIGH : this.seasons.includes('halloween') ? WITCH : undefined;
        const want = !!flyer && this.host.config()?.seasonal_flyovers !== false && !this.host.still();
        if (!flyer || !want || this.host.paused()) {
            clearTimeout(this.flyTimer);
            this.flyTimer = undefined;
            if (!want) this.sleighDue = undefined;
            return;
        }
        if (this.flyTimer !== undefined) return;
        if (this.sleighDue === undefined) {
            // Its own night, or the season set by name, which is also how it's tried out
            const named = seasonalOf(this.host.config()?.seasonal);
            const often = flyer === SLEIGH ? christmasNight(this.host.date()) || named === 'christmas' : halloweenNight(this.host.date()) || named === 'halloween';
            const wait = this.flown ? (often ? PASS_EVE : PASS_SEASON) : (often ? FIRST_EVE : FIRST_SEASON);
            this.sleighDue = performance.now() + between(wait) * 1000;
        }
        // One that came due while the card was paused flies a moment after it's seen again
        this.flyTimer = window.setTimeout(() => {
            this.flyTimer = undefined;
            // A flock still up has the sky: she waits for it to leave
            if (this.sky?.querySelector('.awc-bat')) {
                this.sleighDue = performance.now() + BATS_WAIT_MS;
                this.syncSleigh();
                return;
            }
            this.sleighDue = undefined;
            this.flown = true;
            this.fly(flyer);
            this.syncSleigh();
        }, Math.max(RESUME_WAIT_MS, this.sleighDue - performance.now()));
    }

    /**
     * One pass along a straight line through the moon, a little higher towards the words. It never crosses them: at
     * that end it's far away, small and faint, so it comes out of the distance or goes off into it
     */
    private fly(flyer: Flyer): boolean {
        const gsap = window.AnimatedWeatherCardGsap;
        const sky = this.sky;
        if (!gsap || !sky || this.host.paused() || this.host.still() || !this.openNight()) return false;
        if (sky.querySelector('.awc-sleigh')) return false;
        const { w, h } = this.size();
        const strip = this.compact();
        const disc = this.moonDisc(sky);
        let width = Math.min(flyer.max, Math.max(flyer.min, w * flyer.share)) * (strip ? 0.7 : 1);
        if (disc && flyer.moons) width = Math.min(width, Math.max(flyer.min * (strip ? 0.7 : 1), disc.r * 2 * flyer.moons));
        const height = width * flyer.view.h / flyer.view.w;
        // 1 flies right, out of the distance; -1 flies left, into it
        const direction = Math.random() < 0.5 ? 1 : -1;

        const draw = (shade: boolean) => {
            const el = document.createElement('div');
            el.className = shade ? 'awc-sleigh awc-sleigh-shade' : 'awc-sleigh';
            el.style.width = `${width}px`;
            const inner = document.createElement('div');
            inner.className = 'awc-sleigh-body';
            inner.innerHTML = flyer.svg() + (shade || !flyer.nose ? '' : `<span class="awc-nose" style="left:${(flyer.nose.left * 100).toFixed(1)}%;top:${(flyer.nose.top * 100).toFixed(1)}%"></span>`);
            el.appendChild(inner);
            return { el, inner };
        };
        const { el: sleigh, inner: body } = draw(false);
        // What the runner leaves behind it, on the side it came from
        for (let i = 0; i < flyer.dust.count; i++) {
            const dust = document.createElement('i');
            dust.className = 'awc-dust';
            const size = between(flyer.dust.size).toFixed(1);
            dust.style.cssText = `left:${((direction === 1 ? flyer.tail.left : 1 - flyer.tail.left) * 100).toFixed(1)}%;top:${(flyer.tail.top * 100).toFixed(1)}%;width:${size}px;height:${size}px;--awc-back:${-direction * flyer.dust.back}px;--awc-dust:${flyer.dust.colour};--awc-dust-o:${flyer.dust.light};animation-duration:${flyer.dust.life}s;animation-delay:${(-Math.random() * flyer.dust.life).toFixed(2)}s`;
            sleigh.appendChild(dust);
        }
        // Across the moon it's a dark shape on the bright disc: a second sleigh, dark, shown only inside the moon
        const shade = disc ? draw(true) : undefined;
        let clip: HTMLElement | undefined;
        if (disc && shade) {
            clip = document.createElement('div');
            clip.className = 'awc-moon-clip';
            clip.style.cssText = `left:${(disc.x - disc.r).toFixed(1)}px;top:${(disc.y - disc.r).toFixed(1)}px;width:${(disc.r * 2).toFixed(1)}px;height:${(disc.r * 2).toFixed(1)}px`;
            // The dark sleigh keeps the layer's own places, inside the moon's box
            const inner = document.createElement('div');
            inner.style.cssText = `left:${(-(disc.x - disc.r)).toFixed(1)}px;top:${(-(disc.y - disc.r)).toFixed(1)}px;width:${w}px;height:${h}px`;
            inner.appendChild(shade.el);
            clip.appendChild(inner);
        }
        const both = shade ? [sleigh, shade.el] : [sleigh];
        const bodies = shade ? [body, shade.inner] : [body];

        // The band it keeps to: under the lights, over the readings; the strip is all one band
        const open = this.openSky(sky, strip ? 2 : LIGHTS_REACH_PX * lightsScale(w) + 3, strip ? h - 2 : h * 0.42, w);
        const top = open.top + height / 2;
        const bottom = open.bottom - height / 2;
        if (bottom < top) return false;
        const through = disc ?? { x: w * 0.78, y: h * 0.2 };
        const slope = strip ? 0.04 : SLEIGH_SLOPE;
        const yAt = (x: number) => Math.min(bottom, Math.max(top, through.y + slope * (x - through.x)));
        // Where the words end in that band: the sleigh's far end, which it never passes
        const textEnd = open.left;
        // With less open sky than its own length, there's no pass to fly
        if (textEnd > 0 && w - textEnd < width * SLEIGH_ROOM) return false;
        const nearX = w + OFFSCREEN_PX;
        const farX = textEnd > 0 ? textEnd + TEXT_CLEARANCE_PX - width * (1 - SLEIGH_FAR_SCALE) / 2 : -width - OFFSCREEN_PX;
        const place = (x: number) => ({ x, y: yAt(x + width / 2) - height / 2 });
        const near = place(nearX);
        const far = place(farX);
        const from = direction === 1 ? far : near;
        const to = direction === 1 ? near : far;
        const sec = Math.min(SLEIGH_SEC[1], Math.max(SLEIGH_SEC[0], Math.abs(nearX - farX) / (SLEIGH_SPEED * flyer.pace * width / 127)));
        const recede = textEnd > 0;
        const farSec = sec * SLEIGH_FAR_SHARE;
        const pitch = Math.atan(slope) * 180 / Math.PI;

        gsap.set(bodies, { scaleX: direction, rotation: pitch });
        gsap.set(both, { x: from.x, y: from.y, opacity: 0, scale: recede && direction === 1 ? SLEIGH_FAR_SCALE : 1 });
        sky.appendChild(sleigh);
        if (clip) sky.appendChild(clip);

        const tl = gsap.timeline({
            onComplete: () => {
                this.timelines.delete(tl);
                sleigh.remove();
                clip?.remove();
            },
        });
        tl.to(both, { x: to.x, y: to.y, duration: sec, ease: 'none' }, 0);
        if (recede && direction === 1) {
            // Out of the distance, beside the words
            tl.to(both, { scale: 1, duration: farSec, ease: 'sine.inOut' }, 0)
              .to(both, { opacity: 1, duration: farSec, ease: 'power1.out' }, 0)
              .to(both, { opacity: 0, duration: 0.8, ease: 'power1.in' }, sec - 0.8);
        } else if (recede) {
            // Off into it
            tl.to(both, { opacity: 1, duration: 0.8, ease: 'power1.out' }, 0)
              .to(both, { scale: SLEIGH_FAR_SCALE, duration: farSec, ease: 'sine.inOut' }, sec - farSec)
              .to(both, { opacity: 0, duration: farSec, ease: 'power1.in' }, sec - farSec);
        } else {
            tl.to(both, { opacity: 1, duration: 0.8, ease: 'power1.out' }, 0)
              .to(both, { opacity: 0, duration: 0.8, ease: 'power1.in' }, sec - 0.8);
        }
        this.timelines.add(tl);
        return true;
    }

    /** The moon's disc in the layer's px, where a night shows one */
    private moonDisc(layer: HTMLElement): { x: number; y: number; r: number } | undefined {
        const moon = this.host.element.querySelector('.moon-gsap');
        const r = moon?.getBoundingClientRect();
        if (!moon || !r || !r.width || getComputedStyle(moon).opacity === '0') return undefined;
        const origin = layer.getBoundingClientRect();
        return { x: r.left - origin.left + r.width / 2, y: r.top - origin.top + r.height / 2, r: r.width / 2 };
    }

    /**
     * The open sky between two heights of the layer. A line that runs most of the way across (a long place name, a
     * note) is a ceiling or a floor, whichever it's nearer; the shorter lines left in between say where the sky starts
     */
    private openSky(layer: HTMLElement, top: number, bottom: number, width: number): { top: number; bottom: number; left: number } {
        const origin = layer.getBoundingClientRect();
        const middle = (top + bottom) / 2;
        const short: DOMRect[] = [];
        this.host.element.querySelectorAll('.main-weather-info > *, .fw-hero > *').forEach(line => {
            const r = line.getBoundingClientRect();
            if (!r.width || !r.height) return;
            if (r.right - origin.left <= width * 0.6) { short.push(r); return; }
            const lineTop = r.top - origin.top;
            const lineBottom = r.bottom - origin.top;
            if ((lineTop + lineBottom) / 2 < middle) top = Math.max(top, lineBottom + 6);
            else bottom = Math.min(bottom, lineTop - 8);
        });
        let left = 0;
        for (const r of short) {
            if (r.bottom - origin.top < top || r.top - origin.top > bottom) continue;
            left = Math.max(left, r.right - origin.left + TEXT_CLEARANCE_PX);
        }
        return { top, bottom, left };
    }

    /** Where open sky starts between two heights of the layer: past the furthest line of the hero text there (the wall's too) */
    private textEndX(layer: HTMLElement, top: number, bottom: number): number {
        const origin = layer.getBoundingClientRect();
        let end = 0;
        this.host.element.querySelectorAll('.main-weather-info > *, .fw-hero > *').forEach(line => {
            const r = line.getBoundingClientRect();
            if (!r.width || !r.height || r.bottom - origin.top < top || r.top - origin.top > bottom) return;
            end = Math.max(end, r.right - origin.left + TEXT_CLEARANCE_PX);
        });
        return end;
    }

    // The bats

    private syncBats(): void {
        const want = this.seasons.includes('halloween') && this.host.config()?.seasonal_flyovers !== false && !this.host.still();
        if (!want || this.host.paused()) {
            clearTimeout(this.batTimer);
            this.batTimer = undefined;
            return;
        }
        if (this.batTimer !== undefined) return;
        // They're out at dusk; through the night, now and then. The season set by name is how they're tried out
        const named = seasonalOf(this.host.config()?.seasonal) === 'halloween';
        const wait = named ? (this.flocked ? BATS_NAMED : BATS_FIRST) : this.card()?.dataset.phase === 'dusk' ? BATS_DUSK : BATS_NIGHT;
        this.batTimer = window.setTimeout(() => {
            this.batTimer = undefined;
            this.flocked = true;
            this.flyBats();
            this.syncBats();
        }, between(wait) * 1000);
    }

    /**
     * A small flock flits in from the card's edge, darts about the open sky beside the words and leaves the way it
     * came: each bat from point to point, in its own time, its wings beating
     */
    private flyBats(): boolean {
        const gsap = window.AnimatedWeatherCardGsap;
        const sky = this.sky;
        const card = this.card();
        if (!gsap || !sky || !card || this.host.paused() || this.host.still() || this.quiet()) return false;
        // A dusk sky or a night one, and one they could be seen in
        if (!(this.host.night() || card.dataset.phase === 'dusk') || !OPEN_SKIES.some(c => card.classList.contains(c))) return false;
        // One flock at a time, and never with the witch: they stay in while she's up or about to be
        if (sky.querySelector('.awc-bat, .awc-sleigh') || (this.sleighDue !== undefined && this.sleighDue - performance.now() < BATS_CLEAR_MS)) return false;
        const { w, h } = this.size();
        const strip = this.compact();
        const k = lightsScale(w);
        const open = this.openSky(sky, strip ? 4 : LIGHTS_REACH_PX * k + 4, strip ? h - 6 : h * 0.5, w);
        const left = Math.max(open.left, w * 0.3);
        const right = w - 12;
        if (right - left < 70 || open.bottom - open.top < 24) return false;
        const count = Math.round(between(FLOCK));
        const box = { left, right, top: open.top, bottom: open.bottom - 6 };
        // Across the moon they're dark shapes: a second flock, dark, shown only inside the moon's lit part
        const disc = this.moonDisc(sky);
        let shades: HTMLElement | undefined;
        if (disc) {
            const clip = document.createElement('div');
            clip.className = 'awc-moon-clip';
            clip.style.cssText = `left:${(disc.x - disc.r).toFixed(1)}px;top:${(disc.y - disc.r).toFixed(1)}px;width:${(disc.r * 2).toFixed(1)}px;height:${(disc.r * 2).toFixed(1)}px`;
            shades = document.createElement('div');
            shades.style.cssText = `left:${(-(disc.x - disc.r)).toFixed(1)}px;top:${(-(disc.y - disc.r)).toFixed(1)}px;width:${w}px;height:${h}px`;
            clip.appendChild(shades);
        }
        for (let i = 0; i < count; i++) this.flyBat(sky, box, w, k, i * between([0.2, 0.6]), shades);
        // Over the pale flock, so a bat on the moon is its dark shape alone
        if (shades?.parentElement) sky.appendChild(shades.parentElement);
        return true;
    }

    /**
     * One bat: it never stops. It loops round a point that drifts, a figure of eight twice as fast up and down as
     * across, jinking aside every second or so, banking into its turns, gliding now and then, and leaves by the
     * card's top or its right edge. A small one is far off: fainter, slower
     */
    private flyBat(sky: HTMLElement, box: { left: number; right: number; top: number; bottom: number }, w: number, k: number, wait: number, shades?: HTMLElement): void {
        const gsap = window.AnimatedWeatherCardGsap;
        const bat = document.createElement('div');
        bat.className = 'awc-bat';
        const size = between(BAT_PX);
        const far = size < BAT_FAR_PX;
        bat.style.width = `${(size * k).toFixed(1)}px`;
        bat.toggleAttribute('data-far', far);
        bat.style.setProperty('--awc-flap', `${between([0.12, 0.16]).toFixed(2)}s`);
        bat.style.setProperty('--awc-late', `${(-Math.random() * 0.16).toFixed(2)}s`);
        bat.innerHTML = BAT;
        bat.style.opacity = '0';
        sky.appendChild(bat);
        // Its dark copy, for the moon
        const shade = shades ? bat.cloneNode(true) as HTMLElement : undefined;
        if (shade && shades) {
            shade.className = 'awc-bat-shade';
            shades.appendChild(shade);
        }

        const spanX = (box.right - box.left) / 2;
        const spanY = (box.bottom - box.top) / 2;
        // Its loop: as wide and as tall as the sky allows, once round every two or three seconds (slower far off)
        const reachX = Math.min(between([32, 56]) * k, spanX * 0.8);
        const reachY = Math.min(between([16, 28]) * k, spanY * 0.8);
        // A wall's loop is larger and takes as much longer, so a bat is no faster there
        const turn = (Math.PI * 2) / (between([1.9, 2.6]) * k / (far ? 0.7 : 1));
        // A figure of eight: up and down in step with across, so it never turns both ways at once and hangs
        const startX = Math.random() * 6.28;
        const startY = 2 * startX + (Math.random() < 0.5 ? 0 : Math.PI) + between([-0.5, 0.5]);
        // The point it loops round: in from the right edge, drifting, and out by the top or the right
        const home = { x: between([box.left + reachX, Math.max(box.left + reachX, box.right - reachX)]), y: between([box.top + reachY, Math.max(box.top + reachY, box.bottom - reachY)]) };
        const drift = { x: between([-15, 15]), y: between([-6, 6]) };
        const entry = { x: w + 30 + reachX, y: home.y };
        const exit = Math.random() < 0.5 ? { x: home.x, y: -30 - reachY } : { x: w + 30 + reachX, y: home.y };
        // As long on its way in and out as the way is far, so it never darts
        const edge = (way: number) => Math.max(BAT_EDGE_SEC, way / (BAT_EDGE_SPEED * k));
        const inSec = edge(entry.x - home.x);
        const outSec = edge(Math.hypot(exit.x - home.x, exit.y - home.y));
        const life = inSec + between(BAT_SEC) + outSec;
        // Its jinks and its glides, at their times
        const jinks: { at: number; x: number; y: number }[] = [];
        for (let t = between([0.6, 1.4]); t < life; t += between([0.6, 1.4])) {
            const a = Math.random() * 6.28;
            const far10 = between([6, 10]) * k;
            jinks.push({ at: t, x: Math.cos(a) * far10, y: Math.sin(a) * far10 });
        }
        const glides: number[] = [];
        for (let t = between([1, 2]); t < life; t += between([1, 2])) glides.push(t);
        const ease = (u: number) => u * u * (3 - 2 * u);
        let lastX = entry.x;
        let lastY = entry.y;
        let lastT = 0;
        let bank = 0;

        const tl = gsap.timeline({
            onUpdate: () => {
                const t = tl.progress() * (wait + life) - wait;
                if (t < 0) return;
                // Where its loop's centre is: coming in, roaming, going out
                const inn = ease(Math.min(1, t / inSec));
                const out = ease(Math.min(1, Math.max(0, (t - (life - outSec)) / outSec)));
                let cx = entry.x + (home.x + drift.x * t - entry.x) * inn;
                let cy = entry.y + (home.y + drift.y * t - entry.y) * inn;
                cx += (exit.x - cx) * out;
                cy += (exit.y - cy) * out;
                // Its loop opens as it arrives and closes as it leaves, so the two paces don't add up
                const loop = inn * (1 - out);
                let x = cx + reachX * loop * Math.sin(turn * t + startX);
                let y = cy + reachY * loop * Math.sin(turn * 2 * t + startY);
                for (const jink of jinks) {
                    const since = t - jink.at;
                    if (since < 0 || since > 0.36) continue;
                    // Aside in a moment, and back
                    const push = since < 0.12 ? 1 - (1 - since / 0.12) ** 2 : 1 - (since - 0.12) / 0.24;
                    x += jink.x * push;
                    y += jink.y * push;
                }
                // Never over the words; above the lights and past the edge only on its way in or out
                x = Math.max(box.left, x);
                if (!out) y = Math.max(box.top, y);
                // It banks into its turns: by how fast it's going across
                const dt = t - lastT;
                if (dt > 0 && lastT > 0) {
                    // No faster than a bat flies
                    const most = BAT_TOP_SPEED * k * dt;
                    const moved = Math.hypot(x - lastX, y - lastY);
                    if (moved > most) {
                        x = lastX + (x - lastX) * most / moved;
                        y = lastY + (y - lastY) * most / moved;
                    }
                }
                if (dt > 0) {
                    const lean = Math.max(-22, Math.min(22, ((x - lastX) / dt) / (reachX * turn || 1) * 22));
                    bank += (lean - bank) * Math.min(1, dt / 0.15);
                }
                lastX = x;
                lastY = y;
                lastT = t;
                bat.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${bank.toFixed(1)}deg)`;
                const gliding = glides.some(g => t >= g && t < g + 0.3);
                bat.classList.toggle('awc-glide', gliding);
                if (shade) {
                    shade.style.transform = bat.style.transform;
                    shade.style.opacity = bat.style.opacity;
                    shade.classList.toggle('awc-glide', gliding);
                }
            },
            onComplete: () => {
                this.timelines.delete(tl);
                bat.remove();
                shade?.remove();
                // The moon's window goes with the last of the flock
                if (shades && !shades.childElementCount) shades.parentElement?.remove();
            },
        });
        // The tweens are its fades; the timeline is its clock, which the card pauses with every other
        tl.to(bat, { opacity: 1, duration: 0.3, ease: 'power1.out' }, wait)
          .to(bat, { opacity: 0, duration: 0.3, ease: 'power1.in' }, wait + life - 0.3);
        this.timelines.add(tl);
    }

    // The meteor showers: the Geminids and the Perseids

    /** The shower that's running: the one whose nights these are, or with the season set by name, the nearer one */
    private shower(): Shower | undefined {
        return this.seasons.includes('meteors') ? SHOWER_OF[meteorShower(this.host.date())] : undefined;
    }

    /** A shooting star now and then, while the shower's nights last and the sky could show one */
    private syncMeteors(): void {
        const config = this.host.config();
        const want = !!this.shower() && config?.seasonal_sky !== false && !this.host.still()
            // A theme's plain background has no night sky to cross, and the strip no room
            && config?.color_palette !== 'theme' && !this.compact();
        if (!want || this.host.paused()) {
            clearTimeout(this.meteorTimer);
            this.meteorTimer = undefined;
            return;
        }
        if (this.meteorTimer !== undefined) return;
        const named = seasonalOf(config?.seasonal) === 'meteors';
        const wait = named ? (this.shot ? METEOR_NAMED : METEOR_FIRST) : METEOR_GAP;
        this.meteorTimer = window.setTimeout(() => {
            this.meteorTimer = undefined;
            if (this.meteor()) {
                this.shot = true;
                if (Math.random() < METEOR_PAIR_SHARE) {
                    const timer = window.setTimeout(() => { this.shellTimers.delete(timer); this.meteor(); }, between(METEOR_PAIR_SEC) * 1000);
                    this.shellTimers.add(timer);
                }
            }
            this.syncMeteors();
        }, between(wait) * 1000);
    }

    /**
     * One shooting star, away from the radiant: its head crosses a short way of the open sky at a steady pace, its
     * tail growing behind it, and it burns out where it stops, the tail catching up as it fades. Never over the
     * words, the lights or the moon. A bright one goes further and leaves a train
     */
    private meteor(): boolean {
        const gsap = window.AnimatedWeatherCardGsap;
        const sky = this.sky;
        const card = this.card();
        const config = this.host.config();
        const shower = this.shower();
        if (!shower || !gsap || !sky || !card || this.host.paused() || this.host.still() || this.quiet()) return false;
        if (config?.seasonal_sky === false || config?.color_palette === 'theme' || this.compact()) return false;
        if (!this.host.night() || !METEOR_SKIES.some(c => card.classList.contains(c))) return false;
        const { w, h } = this.size();
        const k = lightsScale(w);
        const open = this.openSky(sky, LIGHTS_REACH_PX * k + 4, h * 0.5, w);
        const left = Math.max(open.left, w * 0.3) + 6;
        const right = w - 10;
        if (right - left < 60 || open.bottom - open.top < 24) return false;
        const moon = this.moonDisc(sky);
        const from = { x: w * shower.radiant.x, y: h * shower.radiant.y };
        const bright = Math.random() < shower.bright;
        const last = this.lastMeteor && performance.now() - this.lastMeteor.at < 2500 ? this.lastMeteor : undefined;
        let length = between(METEOR_PX) * k * shower.reach * (bright ? 1.35 : 1);
        for (let attempt = 0; attempt < 20; attempt++) {
            // Where no start has room for it, a shorter one
            if (attempt > 9) length = Math.max(METEOR_MIN_PX * k, length * 0.9);
            // It starts in the upper part of the open sky, goes on the way it came, and burns out inside it
            const sx = between([left, right - 24]);
            const sy = between([open.top, open.top + (open.bottom - open.top) * 0.55]);
            const far = Math.hypot(sx - from.x, sy - from.y);
            const ux = (sx - from.x) / far;
            const uy = (sy - from.y) / far;
            const ex = sx + ux * length;
            const ey = sy + uy * length;
            if (ex > right - METEOR_SHORT_PX || ey > open.bottom - METEOR_SHORT_PX) continue;
            // Clear of the lines it passes beside
            if (sx < this.textEndX(sky, sy - 8, ey + 4) + METEOR_WORDS_PX) continue;
            if (moon) {
                // How near its way passes the moon's middle
                const along = Math.max(0, Math.min(length, (moon.x - sx) * ux + (moon.y - sy) * uy));
                if (Math.hypot(sx + ux * along - moon.x, sy + uy * along - moon.y) < moon.r * (bright ? METEOR_MOON_BRIGHT : METEOR_MOON)) continue;
            }
            // And of the track of one that has only just gone
            if (last && Math.abs((sx - last.x) * last.uy - (sy - last.y) * last.ux) < METEOR_APART_PX * k) continue;
            this.lastMeteor = { x: sx, y: sy, ux, uy, at: performance.now() };

            const turn = Math.atan2(uy, ux) * 180 / Math.PI;
            // A pace, not a time: a short one is over sooner
            const sec = Math.max(METEOR_MIN_SEC, length / (between(shower.speed) * k));
            const tail = length * shower.tail;
            // Its magnitude: how bright it gets, and as thick as it's bright
            const peak = bright ? 1 : between(METEOR_PEAK);
            const star = document.createElement('div');
            star.className = 'awc-meteor';
            star.toggleAttribute('data-bright', bright);
            star.style.width = `${tail.toFixed(1)}px`;
            // As thick on a wall as it's long there
            star.style.setProperty('--awc-mk', (k * (0.65 + 0.35 * peak)).toFixed(2));
            star.innerHTML = '<i class="awc-meteor-tail"></i><i class="awc-meteor-head"></i>';
            const streak = star.firstElementChild as HTMLElement;
            const head = star.lastElementChild as HTMLElement;
            sky.appendChild(star);
            let train: HTMLElement | undefined;
            if (bright) {
                train = document.createElement('div');
                train.className = 'awc-meteor-train';
                train.style.width = `${length.toFixed(1)}px`;
                sky.insertBefore(train, star);
                gsap.set(train, { x: sx, y: sy, rotation: turn, transformOrigin: '0% 50%', scaleX: 0, opacity: 0.6 });
            }
            // Turned about its head, which is the tail's far end; the tail alone is stretched, so the head stays round
            gsap.set(star, { x: sx - tail, y: sy, rotation: turn, transformOrigin: '100% 50%', opacity: 0 });
            gsap.set(streak, { scaleX: 0, transformOrigin: '100% 50%' });
            const tl = gsap.timeline({
                onComplete: () => {
                    this.timelines.delete(tl);
                    star.remove();
                    train?.remove();
                },
            });
            // The head keeps one pace to the end. The tail grows with the way flown; the light rises, peaks past
            // the middle and is gone as the head stops, the tail drawing in behind it
            tl.to(star, { x: ex - tail, y: ey, duration: sec, ease: 'none' }, 0)
              .to(star, { opacity: peak * 0.7, duration: 0.04, ease: 'none' }, 0)
              .to(star, { opacity: peak, duration: Math.max(0.01, sec * 0.6 - 0.04), ease: 'none' }, 0.04)
              .to(star, { opacity: 0, duration: sec * 0.3, ease: 'power2.in' }, sec * 0.7)
              .to(streak, { scaleX: 1, duration: sec * 0.55, ease: 'none' }, 0)
              .to(streak, { scaleX: 0.35, duration: sec * 0.3, ease: 'power2.in' }, sec * 0.7);
            if (train) {
                // A bright one flares once before it goes, and its train lingers
                tl.to(head, { scale: 1.5, duration: 0.05, ease: 'power1.out' }, sec * 0.85 - 0.05)
                  .to(head, { scale: 1, duration: 0.05, ease: 'power1.in' }, sec * 0.85)
                  .to(train, { scaleX: 1, duration: sec, ease: 'none' }, 0)
                  .to(train, { opacity: 0, duration: shower.train, ease: 'power1.out' }, sec * 0.6);
            }
            this.timelines.add(tl);
            return true;
        }
        return false;
    }

    // Sky lanterns

    /** A lantern now and then, a few up at once, on the festival's evening under a night sky */
    private syncLanterns(): void {
        const config = this.host.config();
        const want = this.seasons.includes('lanterns') && config?.seasonal_sky !== false && !this.host.still()
            && config?.color_palette !== 'theme' && !this.compact();
        if (!want || this.host.paused()) {
            clearTimeout(this.lanternTimer);
            this.lanternTimer = undefined;
            return;
        }
        if (this.lanternTimer !== undefined) return;
        const first = seasonalOf(config?.seasonal) === 'lanterns' && !this.risen;
        this.lanternTimer = window.setTimeout(() => {
            this.lanternTimer = undefined;
            if (this.lantern()) this.risen = true;
            this.syncLanterns();
        }, between(first ? LANTERN_FIRST : LANTERN_GAP) * 1000);
    }

    /**
     * One sky lantern: it comes up into the open sky from its foot, rises slowly, the wind carrying it aside, and
     * grows small and faint as it climbs, gone before the lights. A small one is further off, and slower
     */
    private lantern(): boolean {
        const gsap = window.AnimatedWeatherCardGsap;
        const sky = this.sky;
        const config = this.host.config();
        if (!gsap || !sky || this.host.paused() || this.host.still() || !this.openNight()) return false;
        if (config?.seasonal_sky === false || config?.color_palette === 'theme' || this.compact()) return false;
        if (sky.querySelectorAll('.awc-skylantern').length >= LANTERNS_MAX) return false;
        const { w, h } = this.size();
        const k = lightsScale(w);
        const readings = this.host.element.querySelector('.weather-attributes, .fw-next')?.getBoundingClientRect();
        const open = this.openSky(sky, LIGHTS_REACH_PX * k + 6, readings?.height ? readings.top - sky.getBoundingClientRect().top - 10 : h * 0.6, w);
        const left = Math.max(open.left, w * 0.3) + 8;
        const right = w - 14;
        const rise = open.bottom - open.top;
        if (right - left < 50 || rise < 40) return false;
        const moon = this.moonDisc(sky);
        // Not while the last one is still near the foot: two level with each other read as a pair
        const y0 = open.bottom - LANTERN_PX[1] * k * 1.34;
        for (const up of sky.querySelectorAll('.awc-skylantern')) if (y0 - Number(gsap.getProperty(up, 'y')) < LANTERN_PX[1] * k * 1.34 * 1.5) return false;
        // The wind's way, and a little of its own
        const blown = Math.max(-1, Math.min(1, this.host.wind() * LANTERN_DRIFT_PER_KMH / ((right - left) * LANTERN_DRIFT_SHARE))) * (right - left) * LANTERN_DRIFT_SHARE;
        for (let attempt = 0; attempt < 10; attempt++) {
            const width = between(LANTERN_PX) * k;
            const drift = blown + between([-10, 10]) * k;
            const x0 = between([left, right - width]);
            const x1 = x0 + drift;
            if (x1 < left || x1 > right - width) continue;
            // Clear of the lines beside its way, and of the moon
            if (Math.min(x0, x1) < this.textEndX(sky, open.top, open.bottom) + 10) continue;
            if (moon && Math.abs((x0 + x1) / 2 + width / 2 - moon.x) < moon.r * 1.8 + Math.abs(drift) / 2) continue;
            // A small one is further off: fainter, and slower
            const near = (width / k - LANTERN_PX[0]) / (LANTERN_PX[1] - LANTERN_PX[0]);
            const sec = rise / (between(LANTERN_RISE) * k * (0.7 + 0.3 * near));
            const el = document.createElement('div');
            el.className = 'awc-skylantern';
            el.style.width = `${width.toFixed(1)}px`;
            el.style.height = `${(width * 1.34).toFixed(1)}px`;
            el.style.setProperty('--awc-ls', `${between([2.8, 4.4]).toFixed(1)}s`);
            el.style.setProperty('--awc-lf', `${between([0.5, 0.9]).toFixed(2)}s`);
            el.style.setProperty('--awc-lx', `${between([1, 3]).toFixed(1)}px`);
            el.style.setProperty('--awc-lr', `${between([2, 5]).toFixed(1)}deg`);
            el.innerHTML = '<i class="awc-skylantern-sway"><i class="awc-skylantern-glow"></i><i class="awc-skylantern-paper"></i></i>';
            sky.appendChild(el);
            gsap.set(el, { x: x0, y: y0, scale: 1, opacity: 0, transformOrigin: '50% 50%' });
            const tl = gsap.timeline({
                onComplete: () => {
                    this.timelines.delete(tl);
                    el.remove();
                },
            });
            // It slows a little as it gets high, as anything far off seems to, and is in and out quickly: half seen, its orange is mud
            tl.to(el, { y: open.top, duration: sec, ease: LANTERN_EASE }, 0)
              .to(el, { x: x1, duration: sec, ease: 'sine.inOut' }, 0)
              .to(el, { scale: LANTERN_FAR_SCALE, duration: sec, ease: 'none' }, 0)
              .to(el, { opacity: 0.55 + 0.4 * near, duration: 0.5, ease: 'power1.out' }, 0)
              .to(el, { opacity: 0, duration: sec * 0.12, ease: 'power2.in' }, sec * 0.88);
            this.timelines.add(tl);
            return true;
        }
        return false;
    }

    // Fireflies

    /** Fireflies in the open sky on a warm evening of midsummer's month: there while it lasts, each on its own beat */
    private syncFireflies(): void {
        const sky = this.sky;
        const card = this.card();
        if (!sky || !card) return;
        const config = this.host.config();
        const named = seasonalOf(config?.seasonal) === 'fireflies';
        const warmth = this.host.celsius?.();
        const want = this.seasons.includes('fireflies') && config?.seasonal_flyovers !== false && !this.host.still() && !this.quiet()
            && config?.color_palette !== 'theme' && !this.compact()
            // From dusk on, under a dry sky, and on a warm evening (by name, whatever the thermometer says)
            && (this.host.night() || card.dataset.phase === 'dusk') && FIREFLY_SKIES.some(c => card.classList.contains(c))
            && (named || warmth === undefined || warmth >= FIREFLY_WARM_C);
        const { w, h } = this.size();
        const k = lightsScale(w);
        const readings = this.host.element.querySelector('.weather-attributes, .fw-next')?.getBoundingClientRect();
        const open = want ? this.openSky(sky, h * 0.22, readings?.height ? readings.top - sky.getBoundingClientRect().top - 12 : h * 0.6, w) : undefined;
        // Across the whole of the sky beside them: only the lines level with them stand in their way
        const low = open ? open.bottom - (open.bottom - open.top) * 0.4 : 0;
        const left = open ? Math.round(Math.max(this.textEndX(sky, low - 14 * k, open.bottom), w * 0.06) + 22 * k) : 0;
        const right = Math.round(w - 22 * k);
        const made = open && right - left > 40 && open.bottom - open.top > 30 ? `${left}|${right}|${Math.round(open.top)}|${Math.round(open.bottom)}` : '';
        if (made === this.flies && (!made || this.fireflies?.isConnected)) return;
        this.flies = made;
        this.fireflies?.remove();
        this.fireflies = undefined;
        if (!made || !open) return;
        const box = document.createElement('div');
        box.className = 'awc-fireflies';
        const count = Math.round(between(FIREFLIES) * (k > 1.3 ? 1.6 : 1));
        let html = '';
        for (let i = 0; i < count; i++) {
            const x = between([left, right]);
            // Low in the open sky, under the stars, where they'd be
            const y = between([low, open.bottom - 8 * k]);
            // Each wanders about its place and flashes on its own beat; a small one is further off
            const size = between([0.6, 1.1]) * k;
            // A short flash whatever its beat, every four to seven seconds, and no two on the same one
            const cycle = 4 + Math.floor(Math.random() * 4);
            const wander = between([7, 13]);
            html += `<i class="awc-firefly" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;--awc-dx:${(between([8, 18]) * k).toFixed(1)}px;--awc-dy:${(between([3, 7]) * k).toFixed(1)}px;`
                + `--awc-dx-s:${wander.toFixed(1)}s;--awc-dy-s:${between([5, 9]).toFixed(1)}s;--awc-dz-s:${(wander / 2.3).toFixed(1)}s;--awc-dd:${(-Math.random() * 12).toFixed(1)}s;`
                + `--awc-fn:awc-firefly-flash-${cycle};--awc-fs:${cycle}s;--awc-fd:${(-((i + Math.random() * 0.6) / count) * cycle).toFixed(1)}s;--awc-fk:${size.toFixed(2)}">`
                + '<i class="awc-firefly-y"><i class="awc-firefly-z"><i class="awc-firefly-light"></i></i></i></i>';
        }
        box.innerHTML = html;
        sky.appendChild(box);
        this.fireflies = box;
        // Shown a frame after they're placed, so they come out of the dusk
        requestAnimationFrame(() => { if (box.isConnected) box.setAttribute('data-on', ''); });
    }

    // The aurora

    /** The aurora, as strong as the card's sensor says, over a night sky that could show it */
    private syncAurora(): void {
        const sky = this.sky;
        const card = this.card();
        if (!sky || !card) return;
        const strength = this.seasons.includes('aurora') ? Math.max(0, Math.min(1, this.host.aurora?.() ?? 0.6)) : 0;
        const on = strength > 0 && this.host.config()?.color_palette !== 'theme' && this.host.night() && !this.quiet()
            && AURORA_SKIES.some(c => card.classList.contains(c));
        if (!on) {
            const gone = this.aurora;
            if (!gone) return;
            this.aurora = undefined;
            gone.style.opacity = '0';
            // It fades out as it faded in
            window.setTimeout(() => gone.remove(), 6200);
            return;
        }
        if (!this.aurora?.isConnected) {
            const aurora = document.createElement('div');
            aurora.className = 'awc-aurora';
            aurora.innerHTML = CURTAINS.map(([left, width, height], i) => `<i class="awc-curtain" style="left:${left}%;width:${width}%;height:${height}%;opacity:${CURTAIN_DIM};--awc-as:${(17 + seeded(i * 7 + 1) * 14).toFixed(1)}s;--awc-ah:${(11 + seeded(i * 13 + 4) * 8).toFixed(1)}s;--awc-ab:${(7 + seeded(i * 5 + 3) * 7).toFixed(1)}s;--awc-ar:${(24 + seeded(i * 11 + 5) * 16).toFixed(1)}s;--awc-ad:${(-seeded(i * 3 + 2) * 20).toFixed(1)}s"><i class="awc-curtain-light"><i class="awc-curtain-glow"><i class="awc-rays"></i><i class="awc-rays"></i></i></i></i>`).join('');
            // Behind everything else in the season's sky
            sky.insertBefore(aurora, sky.firstChild);
            this.aurora = aurora;
            requestAnimationFrame(() => { if (aurora.isConnected && this.aurora === aurora) aurora.style.opacity = aurora.dataset.light ?? '1'; });
        }
        // A curtain over the card's words is dimmed, so the quiet text keeps its contrast; one over open sky is at its full light
        const { w, h } = this.size();
        const words = this.textEndX(sky, 0, h * 0.66);
        this.aurora.querySelectorAll<HTMLElement>('.awc-curtain').forEach((curtain, i) => {
            // Coming up to its full light over the first of the open sky, so no line shows where the words end
            const clear = Math.max(0, Math.min(1, (CURTAINS[i][0] / 100 * w - words) / (AURORA_RAMP_PX * lightsScale(w))));
            curtain.style.opacity = (CURTAIN_DIM + (1 - CURTAIN_DIM) * clear).toFixed(2);
        });
        // As bright as it's strong: faint at the sensor's first word of it
        const light = (0.35 + 0.65 * strength).toFixed(2);
        this.aurora.dataset.light = light;
        if (this.aurora.style.opacity) this.aurora.style.opacity = light;
    }

    // The fireworks

    private syncFireworks(): void {
        const config = this.host.config();
        const want = (this.seasons.includes('new_year') || this.seasons.includes('national_day')) && config?.seasonal_sky !== false && !this.host.still()
            // A theme's plain background has no night sky to light, and the strip no room
            && config?.color_palette !== 'theme' && !this.compact();
        if (!want || this.host.paused()) {
            clearTimeout(this.volleyTimer);
            this.volleyTimer = undefined;
            return;
        }
        // A wait for the next minute is set again, so a clock the dev card moved is read at once
        if (this.volleyTimer !== undefined && !this.watching) return;
        clearTimeout(this.volleyTimer);
        const next = this.next();
        this.watching = !next;
        this.volleyTimer = window.setTimeout(() => {
            this.volleyTimer = undefined;
            next?.fire();
            this.syncFireworks();
            // Nothing due: look again as the next minute starts, so the hour's volleys and midnight's come on time
        }, next ? next.wait * 1000 : 60_050 - (cardNow() % 60_000));
    }

    /**
     * What goes up next and in how many seconds, or nothing while none is due: three volleys as each hour of the
     * evening starts, the new year's show from midnight, a preview by name
     */
    private next(): { wait: number; fire: () => void } | undefined {
        const date = this.host.date();
        const named = seasonalOf(this.host.config()?.seasonal);
        const national = this.seasons.includes('national_day');
        this.busy = false;
        if (named === 'new_year' || named === 'national_day') {
            this.phrase = 0;
            return { wait: between(this.shells.length || this.canvas ? [4, 8] : [1, 2.5]), fire: () => this.volley({ confetti: national && ++this.fired % PREVIEW_CONFETTI_EVERY === 0 }) };
        }
        if (this.seasons.includes('new_year') && pastMidnight(date)) {
            const minute = date.hour * 60 + date.minute;
            if (minute >= NEW_YEAR_AFTER_MIN) return undefined;
            const second = (cardNow() % 60_000) / 1000;
            const struck = this.firedHour !== 0;
            this.firedHour = this.phrase = 0;
            if (struck) this.closed = false;
            this.busy = minute < 1 || minute >= NEW_YEAR_AFTER_MIN - SHOW_FINALE_MIN;
            // Midnight strikes: a salvo goes up with it
            if (struck && minute < 1 && second < 5) return { wait: 0.05, fire: () => this.salvo(false) };
            const beat = struck ? 0.05 : between(this.busy ? SHOW_BUSY_BEAT : SHOW_BEAT);
            // The last minute ends on a closing salvo, and then the dark
            const last = minute === NEW_YEAR_AFTER_MIN - 1;
            const close = last ? SHOW_CLOSE_SEC - second : Infinity;
            if (!last || SHOW_QUIET_SEC - second > beat) return { wait: beat, fire: () => this.volley() };
            if (this.closed || second >= SHOW_END_SEC) return undefined;
            return { wait: Math.max(0.05, close), fire: () => { this.closed = true; this.salvo(true); } };
        }
        const fire = (i: number) => () => {
            this.phrase--;
            const last = this.phrase === 0;
            this.volley({ count: HOUR_VOLLEYS[i], grand: last, confetti: last && national, tries: HOUR_RETRIES, size: GRAND_LEAD });
        };
        if (this.phrase > 0) {
            const i = HOUR_VOLLEYS.length - this.phrase;
            return { wait: HOUR_BEATS[i - 1] + between([-0.2, 0.2]), fire: fire(i) };
        }
        const hour = date.day * 24 + date.hour;
        if (date.minute >= HOUR_WINDOW_MIN || hour === this.firedHour || !this.openNight() || !this.hourDue(date.hour)) return undefined;
        this.firedHour = hour;
        this.phrase = HOUR_VOLLEYS.length;
        return { wait: between([0.2, 0.8]), fire: fire(0) };
    }

    /** New Year's Eve has its volleys on every hour of the dark; a national day on the hours of the first of the night */
    private hourDue(hour: number): boolean {
        if (this.seasons.includes('new_year')) return true;
        const dark = this.host.darkHours?.();
        return dark === undefined ? hour >= NATIONAL_FROM_HOUR : dark <= NATIONAL_DARK_HOURS;
    }

    /** Do something in a while, unless the card pauses or the overlay comes down first */
    private later(seconds: number, run: () => void): void {
        const timer = window.setTimeout(() => { this.shellTimers.delete(timer); run(); }, seconds * 1000);
        this.shellTimers.add(timer);
    }

    /** Send a shell up, and where the sky has no room for it yet, try again in a moment */
    private send(plan: ShellPlan, tries = RETRIES, sure = false): void {
        if (this.launch(plan) || this.host.paused()) return;
        // The hour's shells all go up: the last try takes a place inside another's
        if (tries <= 0) { if (sure) this.launch({ ...plan, loose: true }); return; }
        this.later(RETRY_SEC, () => this.send(plan, tries - 1, sure));
    }

    /**
     * A volley: two or three shells a moment apart (or `count`), one of them far off; in the busy minutes of
     * midnight's show, one more. A `grand` one ends on its largest shell. With `confetti`, the confetti shell goes up
     * after them, alone
     */
    private volley({ count = 2 + Math.floor(Math.random() * 2) + (this.busy ? 1 : 0), grand = false, confetti = false, tries = RETRIES, size = 1 } = {}): void {
        if (this.host.paused() || !this.openNight() || !this.frameSky()) return;
        const far = Math.floor(Math.random() * (grand ? count - 1 : count));
        let wait = 0;
        for (let i = 0; i < count; i++) {
            const plan: ShellPlan = i === far ? { size: 0.6, light: 0.6 } : grand && i === count - 1 ? { size: GRAND_SIZE, grand: true } : { size };
            const sure = tries > RETRIES;
            if (i === 0) { this.send(plan, tries, sure); continue; }
            wait += between([0.35, 0.9]);
            this.later(wait, () => this.send(plan, tries, sure));
        }
        if (confetti && this.box.h >= CONFETTI_MIN_PX) this.later(wait + 0.3, () => this.confettiWhenClear());
    }

    /** The confetti shell waits for the sky to go dark, so it has it to itself as it comes down */
    private confettiWhenClear(looks = 40): void {
        if (this.shells.length) {
            if (looks > 0) this.later(0.25, () => this.confettiWhenClear(looks - 1));
            return;
        }
        // Towards the middle of the sky, where it has room to spread and come down
        this.later(0.6, () => { if (this.frameSky()) this.launch({ confetti: true, force: true, at: between([0.25, 0.5]) }); });
    }

    /**
     * A salvo: a shell for each the sky holds in a busy minute, close together, left to right across the sky.
     * Midnight's is in colours, and on a phone's card three shells that keep left of the moon's middle; the show's
     * closing one is a shell more, gold willows and warm white by turns
     */
    private salvo(closing: boolean): void {
        if (this.host.paused() || !this.openNight() || !this.frameSky()) return;
        const phone = this.size().w < SALVO_PHONE_PX;
        const count = closing ? this.most() + 1 : phone ? SALVO_PHONE : this.most();
        const moon = this.sky ? this.moonDisc(this.sky) : undefined;
        const { w, h, scale } = this.box;
        const middle = moon ? (moon.x - this.box.x) / w : 2;
        const span = phone && moon ? Math.min(1, Math.max(0.5, middle)) : 1;
        // Wider, under a low sky, the places step over the moon's column, where a shell would have no room to open;
        // a tall one has the room under the moon
        const under = moon ? h * 0.68 - (moon.y - this.box.y) : Infinity;
        const gap = moon && !phone && under < moon.r * MOON_CLEAR + 30 * scale ? (moon.r * MOON_CLEAR + 16 * scale) / w : 0;
        const from = Math.max(0, middle - gap);
        const column = Math.max(0, Math.min(1, middle + gap) - from);
        const place = (share: number) => { const across = share * (1 - column); return across > from ? across + column : across; };
        let wait = 0;
        for (let i = 0; i < count; i++) {
            const last = i === count - 1;
            // The closing one: gold willows high and warm white low by turns across the sky, then the largest alone
            const slot = CLOSE_SPAN[0] + (CLOSE_SPAN[1] - CLOSE_SPAN[0]) * i / Math.max(1, count - 2);
            const gold = last || i % 2 === 0;
            const plan: ShellPlan = closing
                ? {
                    size: last ? GRAND_SIZE : CLOSE_SIZE, grand: last, whole: true, force: true, willow: gold, rgb: gold ? WILLOW : WARM_WHITE,
                    at: last ? CLOSE_LAST_AT : phone ? slot : place(slot), up: last ? undefined : CLOSE_HEIGHTS[i % 2],
                }
                : { size: between(SALVO_SIZE), force: true, at: phone ? (i + 0.5) / count * span : place((i + 0.5) / count), most: phone ? span : undefined, willow: false };
            if (i === 0) { this.launch(plan); continue; }
            wait += closing ? CLOSE_GAP : between(SALVO_GAP);
            this.later(wait, () => this.launch(plan));
        }
    }

    /** The moment before the show's closing salvo, when no other shell goes up */
    private hushed(): boolean {
        if (!this.busy) return false;
        const date = this.host.date();
        return pastMidnight(date) && date.hour * 60 + date.minute === NEW_YEAR_AFTER_MIN - 1 && (cardNow() % 60_000) / 1000 >= SHOW_QUIET_SEC;
    }

    /** The most shells up at once: more in midnight's busy minutes, and more again where the sky is wide */
    private most(): number {
        if (!this.busy) return MAX_SHELLS;
        return this.box.w >= SHOW_WIDE_PX && this.box.h >= LOW_SKY_PX ? SHOW_SHELLS_WIDE : SHOW_SHELLS;
    }

    /**
     * The canvas over the open sky: right of the words, under the lights, above the readings. It's placed while no
     * shell is up, so a burst never jumps. False where there's no room for one
     */
    private frameSky(): boolean {
        const sky = this.sky;
        if (!sky) return false;
        if (this.canvas?.isConnected && this.shells.length) return true;
        const { w, h } = this.size();
        const k = lightsScale(w);
        const readings = this.host.element.querySelector('.weather-attributes, .fw-next')?.getBoundingClientRect();
        const open = this.openSky(sky, Math.round(LIGHTS_REACH_PX * k), readings?.height ? readings.top - sky.getBoundingClientRect().top - 12 : h * 0.62, w);
        // Well clear of the temperature, where the sky has the room for it
        const clear = Math.round(Math.max(open.left + FIREWORKS_CLEAR_PX * k, w * 0.3));
        const x = w - 8 - clear >= FIREWORKS_MIN_PX ? clear : Math.round(Math.max(open.left, w * 0.3));
        const box = { x, y: Math.round(open.top), w: Math.round(w - 8 - x), h: Math.round(open.bottom - open.top), scale: Math.min(1.9, Math.max(0.8, Math.min(w, h) / 248)) };
        if (box.w < FIREWORKS_MIN_PX || box.h < FIREWORKS_MIN_PX * 0.7) return false;
        if (!this.canvas?.isConnected) {
            this.canvas = document.createElement('canvas');
            this.canvas.className = 'awc-fireworks';
            this.canvas.setAttribute('aria-hidden', 'true');
            sky.appendChild(this.canvas);
        }
        const canvas = this.canvas;
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        if (box.x !== this.box.x || box.y !== this.box.y || box.w !== this.box.w || box.h !== this.box.h || !canvas.width) {
            canvas.style.cssText = `left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px`;
            canvas.width = Math.round(box.w * ratio);
            canvas.height = Math.round(box.h * ratio);
        }
        this.box = box;
        return true;
    }

    /** Send one shell up, as its plan says */
    private launch({ size = 1, light = 1, at, most = 1, up, grand = false, confetti = false, willow = !confetti && Math.random() < 0.25, rgb, force = false, whole: unshared = false, loose = false }: ShellPlan = {}): boolean {
        const card = this.card();
        const canvas = this.canvas;
        if (!card || !canvas?.isConnected || this.host.paused() || !this.openNight()) return false;
        if (!force && (this.shells.length >= this.most() || this.hushed())) return false;
        const { w, h, scale } = this.box;
        // Midnight's busy minutes have more up at once, each smaller
        const share = this.busy && !unshared ? (this.box.w >= SHOW_WIDE_PX && h >= LOW_SKY_PX ? SHOW_SIZE_WIDE : SHOW_SIZE) : 1;
        const whole = Math.min((grand ? SHELL_PX[1] : between(SHELL_PX)) * scale * size * share, Math.min(w, h) * 0.44 * Math.min(1, size));
        const moon = this.sky ? this.moonDisc(this.sky) : undefined;
        const halo = (moon?.r ?? 0) * MOON_CLEAR;
        // Somewhere in the sky with room to open: off the moon, off the shells already up, and across from where the
        // last two opened. Where there's no such place for it at its size, it's smaller, sooner than it opens where
        // the last did; the hour's last keeps its size, and a salvo's shell its place, give or take. A willow opens high, since it weeps a long way down, and never over the moon, which it would
        // fall onto; the confetti shell high too, with the sky under it to come down in
        let x = 0;
        let to = 0;
        let full = whole;
        let fromMoon = Infinity;
        let best = -1;
        let inside = 0;
        const least = SHELL_MIN_PX * scale;
        for (let step = 0; step < SHELL_SHRINKS.length && best < 3e6; step++) {
            // The hour's last, and the show's, is never smaller for its place
            const r = grand ? whole : Math.max(whole * SHELL_SHRINKS[step], Math.min(whole, least));
            const low = h * (confetti ? CONFETTI_TOP : willow ? 0.42 : 0.68);
            const high = confetti ? Math.min(r * 0.9, low) : r * 0.9;
            for (let tries = 0; tries < 14; tries++) {
                const tx = at !== undefined
                    ? Math.min(w - r * 0.65, most * w, Math.max(r * 0.65, at * w + between([-1, 1]) * (6 + tries * 5)))
                    : between([r * 0.65, Math.max(r * 0.65, w - r * 0.65)]);
                const ty = up !== undefined
                    ? Math.min(Math.max(high, low), Math.max(high, up * h + between([-1, 1]) * (3 + tries * 2)))
                    : between([high, Math.max(high, low)]);
                const moonward = moon ? Math.hypot(tx + this.box.x - moon.x, ty + this.box.y - moon.y) : Infinity;
                // How far it would open into the nearest shell already up, as a share of itself: none, when under 0
                // A willow takes more room than its radius, as it weeps
                const into = Math.max(-1, ...this.shells.map(other => (r + other.radius * (other.willow ? 1.25 : 1) - Math.hypot(tx - other.x, ty - other.to)) / r));
                // The hour's last opens over the others of its volley sooner than it's smaller for them
                const apart = into <= 0 || grand;
                const over = !!moon && willow && Math.abs(tx + this.box.x - moon.x) < r + moon.r * 2 && ty + this.box.y < moon.y + moon.r;
                const offMoon = !over && moonward >= (confetti && moon ? r + moon.r * CONFETTI_MOON[this.size().w < SALVO_PHONE_PX ? 0 : 1] : Math.max(r * SHELL_LEAST, Math.min(r, least)) + halo);
                const across = Math.min(w, ...this.lastX.map(last => Math.abs(tx - last)));
                // Any place far enough across is as good as another: the furthest would be the sky's edges, by turns.
                // The hour's last goes where it can open whole, off the moon's halo
                const far = grand ? moonward >= r + halo : at !== undefined || across >= SHELL_APART_PX * scale;
                // With no room among the shells up, anywhere off the moon that isn't deep in one of them
                const score = !offMoon ? Math.min(moonward, 1e5)
                    : apart ? (far ? 3e6 : 2e6 - step * 1e5 + across) + (into <= 0 ? 5e5 : 0)
                    : 1e6 + (into <= SHELL_INTO ? 2e5 : 0) + (far ? 1e5 : 0) + Math.random() * 100;
                if (score > best) { x = tx; to = ty; full = r; fromMoon = moonward; inside = into; best = score; }
            }
        }
        // With no place but deep in another shell, it waits for the room
        if (!force && !grand && !loose && inside > SHELL_INTO) return false;
        // Beside the moon a shell is smaller, so its stars stop short of the halo
        const radius = Math.max(full * SHELL_LEAST, Math.min(full, least), Math.min(full, fromMoon - halo));
        this.lastX = [...this.lastX.slice(-1), x];
        const veiled = VEILED_SKIES.some(c => card.classList.contains(c));
        this.shells.push({
            x, to, from: Math.min(h - 4, to + between([60, 90]) * scale), drift: between([-3, 3]),
            age: 0, broke: -1, radius, light: light * (veiled ? 0.45 : 0.9),
            rgb: rgb ?? (confetti ? WARM_WHITE : willow ? WILLOW : SHELL_COLORS[Math.floor(Math.random() * SHELL_COLORS.length)]),
            // Its slips drift to the side with more sky
            willow, confetti, wind: between(FLECK_DRIFT) * scale * (x < w / 2 ? 1 : -1), sparks: [],
        });
        canvas.dataset.shells = String(this.shells.length);
        canvas.dataset.sent = String(Number(canvas.dataset.sent ?? 0) + 1);
        if (confetti) canvas.dataset.confetti = String(Number(canvas.dataset.confetti ?? 0) + 1);
        this.run();
        return true;
    }

    /** The shell breaks: its stars fly out in every direction of a sphere, so the disc fills and its rim is denser */
    private open(shell: Shell): void {
        const { scale } = this.box;
        if (shell.confetti) { this.scatter(shell); return; }
        const count = Math.round(44 + (72 - 44) * Math.min(1, Math.max(0, (scale - 1) / 0.9)));
        // Fast out and slowing in the air, to about the shell's radius
        const speed = 1.6 * shell.radius;
        for (let i = 0; i < count; i++) {
            const z = Math.random() * 2 - 1;
            const turn = Math.random() * Math.PI * 2;
            const flat = Math.sqrt(1 - z * z);
            // Three in ten are an inner shell, slower and warm white
            const inner = !shell.willow && Math.random() < 0.3;
            const v = speed * between([0.85, 1]) * (inner ? between([0.45, 0.6]) : 1);
            shell.sparks.push({
                x: shell.x, y: shell.to, vx: Math.cos(turn) * flat * v, vy: Math.sin(turn) * flat * v,
                age: 0, life: shell.willow ? between([2.2, 2.8]) : between([0.9, 1.5]),
                rgb: inner ? WARM_WHITE : shell.rgb,
                trail: [], keep: shell.willow ? 0.45 : 0.28,
                flicker: between([8, 14]), phase: Math.random() * 6.28,
            });
        }
    }

    /**
     * The confetti shell breaks: fewer stars than a shell's, slips of paper in the shells' colours, paler, thrown wide
     * and stopped by the air, which then come down each at its own pace, swinging aside and turning with the swing,
     * so each shows its face and then its edge
     */
    private scatter(shell: Shell): void {
        const { scale } = this.box;
        const count = Math.round(18 + 8 * Math.min(1, Math.max(0, (scale - 1) / 0.9)));
        // The air stops it at about 1.3 of the shell's radius
        const speed = 3.4 * shell.radius;
        const pale = (c: number) => Math.round(c + (255 - c) * 0.3);
        for (let i = 0; i < count; i++) {
            const z = Math.random() * 2 - 1;
            const turn = Math.random() * Math.PI * 2;
            const flat = Math.sqrt(1 - z * z);
            const v = speed * between([0.4, 1]);
            const [r, g, b] = SHELL_COLORS[i % SHELL_COLORS.length];
            shell.sparks.push({
                x: shell.x, y: shell.to, vx: Math.cos(turn) * flat * v, vy: Math.sin(turn) * flat * v,
                age: 0, life: between([2.8, 3.8]),
                rgb: i % 5 === 4 ? WARM_WHITE : [pale(r), pale(g), pale(b)],
                trail: [], keep: 0,
                flicker: between([0.6, 1]), phase: Math.random() * 6.28,
                fleck: between([3, 6]) * scale, sink: between([0.7, 1.4]), turn: Math.random() * 3.14,
            });
        }
    }

    /** Start the fireworks' clock, which runs only while a shell is up and the card is seen */
    private run(): void {
        if (this.frame || this.host.paused()) return;
        this.last = performance.now();
        const tick = (now: number) => {
            this.frame = 0;
            if (this.host.paused() || !this.canvas?.isConnected) return;
            this.step(Math.min(0.05, Math.max(0, (now - this.last) / 1000)));
            this.last = now;
            this.paint();
            if (this.shells.length) this.frame = requestAnimationFrame(tick);
        };
        this.frame = requestAnimationFrame(tick);
    }

    /** Move every shell on by `dt` seconds: the climb, the break, then each star slowing in the air and falling */
    private step(dt: number): void {
        const { scale } = this.box;
        for (const shell of this.shells) {
            shell.age += dt;
            if (shell.broke < 0) {
                if (shell.age >= RISE_SEC + HUSH_SEC) { shell.broke = shell.age; this.open(shell); }
                continue;
            }
            // Confetti is paper: the air stops it almost at once
            const drag = Math.exp(-(shell.confetti ? 2.6 : shell.willow ? 1.2 : 1.6) * dt);
            // A willow weeps; any other shell is out before its stars turn straight down
            const fall = (shell.willow ? 60 : 45) * scale * dt;
            for (const s of shell.sparks) {
                s.age += dt;
                s.vx *= drag;
                if (s.fleck) {
                    // A slip of paper: once the throw is spent it drifts with the others and comes down at its own
                    // pace, sliding aside face-on and dropping as it turns its edge
                    s.vy *= drag;
                    const swing = s.phase + s.age * s.flicker * 6.28;
                    const settled = Math.min(1, s.age / 0.5);
                    s.x += (s.vx + settled * ((shell.wind ?? 0) + s.fleck * s.flicker * 6.28 * Math.cos(swing))) * dt;
                    s.y += (s.vy + settled * FLECK_FALL * scale * (s.sink ?? 1) * (0.75 + 0.5 * Math.abs(Math.cos(swing)))) * dt;
                    continue;
                }
                s.vy = s.vy * drag + fall;
                s.x += s.vx * dt;
                s.y += s.vy * dt;
                // The trail is the last moments, by the clock, so it's as long on any screen
                if (Math.hypot(s.x - shell.x, s.y - shell.to) >= BREAK_CLEAR_PX * scale) s.trail.push(s.x, s.y, s.age);
                while (s.trail.length > 3 && s.age - s.trail[2] > s.keep) s.trail.splice(0, 3);
            }
            shell.sparks = shell.sparks.filter(s => s.age < s.life);
        }
        const live = this.shells.filter(shell => shell.broke < 0 || shell.sparks.length > 0);
        if (live.length !== this.shells.length) {
            this.shells = live;
            if (this.canvas) this.canvas.dataset.shells = String(live.length);
        }
    }

    /** Draw the sky's shells as light: each star a head and the trail behind it, glittering as it dies */
    private paint(): void {
        const canvas = this.canvas;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx || typeof ctx.createRadialGradient !== 'function') return;
        const { w, h, scale } = this.box;
        const ratio = canvas.width / w;
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        const glow = (x: number, y: number, r: number, rgb: readonly number[], alpha: number) => {
            if (alpha <= 0.004 || r <= 0) return;
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(3)})`);
            g.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
            ctx.fillStyle = g;
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
        };
        // A star near the canvas's edge fades, so nothing is cut off
        const edge = (x: number, y: number) => Math.min(1, Math.max(0, Math.min(x, y, w - x, h - y) / 10));
        for (const shell of this.shells) {
            if (shell.broke < 0) {
                // The climb: a small warm head slowing to its height, dimming as it goes, a short tail under it
                const u = Math.min(1, shell.age / RISE_SEC);
                if (shell.age > RISE_SEC) continue;
                const eased = 1 - (1 - u) * (1 - u);
                const x = shell.x + shell.drift * Math.sin(u * 3);
                const y = shell.from + (shell.to - shell.from) * eased;
                const alpha = shell.light * (0.2 + 0.35 * (1 - u)) * Math.min(1, u / 0.15) * edge(x, y);
                const tail = 14 * scale * (1 - u * 0.7);
                const g = ctx.createLinearGradient(x, y, x, y + tail);
                g.addColorStop(0, `rgba(255,241,214,${alpha.toFixed(3)})`);
                g.addColorStop(1, 'rgba(255,241,214,0)');
                ctx.strokeStyle = g;
                ctx.lineWidth = 1.2 * scale;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x, y + tail);
                ctx.stroke();
                continue;
            }
            // The break: a white heart for a moment, and the shell's own colour blooming round it
            const since = shell.age - shell.broke;
            glow(shell.x, shell.to, 6 * scale, [255, 255, 255], 0.3 * shell.light * (1 - since / 0.18));
            // The bloom is no wider than the sky it has, so the canvas's edge never cuts it
            glow(shell.x, shell.to, Math.min(shell.radius * 1.6, shell.x, shell.to, w - shell.x, h - shell.to), shell.rgb, 0.1 * shell.light * (1 - since / 0.5));
            for (const s of shell.sparks) {
                const u = s.age / s.life;
                if (s.fleck) {
                    // A slip seen as it turns: its face, then its edge, with the swing; white-hot as the shell breaks
                    const facing = Math.abs(Math.cos(s.phase + s.age * s.flicker * 6.28));
                    // On a phone's card a slip is a few pixels, so it's larger for its card there and brighter, edge-on too
                    const small = 2.6 * scale < FLECK_PX;
                    const lit = small ? 0.9 * (0.6 + 0.4 * facing) : 0.8 * (0.45 + 0.55 * facing);
                    const foot = Math.min(edge(s.x, s.y), Math.max(0, (h - s.y) / FLECK_FOOT_PX));
                    const alpha = lit * shell.light * foot * (u < 0.66 ? 1 : (1 - u) / 0.34);
                    if (alpha <= 0.01 || typeof ctx.rotate !== 'function') continue;
                    const hot = 1 - Math.min(1, Math.max(0, (s.age - 0.04) / 0.12));
                    const mix = (c: number) => Math.round(c + (255 - c) * hot);
                    ctx.fillStyle = `rgba(${mix(s.rgb[0])},${mix(s.rgb[1])},${mix(s.rgb[2])},${alpha.toFixed(3)})`;
                    ctx.save();
                    ctx.translate(s.x, s.y);
                    ctx.rotate((s.turn ?? 0) + s.age * 0.8);
                    const long = Math.max(FLECK_PX, 2.6 * scale);
                    const short = long / 2 * Math.max(0.12, facing);
                    ctx.fillRect(-long / 2, -short / 2, long, short);
                    ctx.restore();
                    continue;
                }
                // White-hot for an instant, its own colour by 0.2 s
                const hot = 1 - Math.min(1, Math.max(0, (s.age - 0.06) / 0.14));
                const r = Math.round(s.rgb[0] + (255 - s.rgb[0]) * hot);
                const gr = Math.round(s.rgb[1] + (250 - s.rgb[1]) * hot);
                const b = Math.round(s.rgb[2] + (240 - s.rgb[2]) * hot);
                // Full, then a little less, then glitter: it flickers as it goes out
                // A willow's stars are out well above the readings
                const foot = shell.willow ? Math.min(1, Math.max(0, (h - WILLOW_FOOT_PX - s.y) / WILLOW_FADE_PX)) : 1;
                // At the break the stars are all in one place, where their light would add up to a blot
                const born = Math.min(1, Math.max(0, (Math.hypot(s.x - shell.x, s.y - shell.to) - 2 * scale) / (BREAK_CLEAR_PX * scale)));
                const alpha = shell.light * born * foot * edge(s.x, s.y) * (u < 0.55 ? 1 : u < 0.65 ? 1 - (u - 0.55) : 0.9 * (1 - (u - 0.65) / 0.35));
                // Glitter is on or off: a sparkle, not a shimmer
                if (u >= 0.65 && Math.sin(s.phase + s.age * s.flicker * 6.28) <= 0) continue;
                if (alpha <= 0.01) continue;
                // The trail, in three runs: thinner and fainter the further back
                const points = s.trail.length / 3;
                for (let run = 0; run < 3; run++) {
                    const a = Math.floor(points * run / 3);
                    const z = Math.min(points - 1, Math.floor(points * (run + 1) / 3));
                    if (z - a < 1) continue;
                    ctx.lineWidth = (0.5 + 0.45 * run) * scale;
                    ctx.strokeStyle = `rgba(${r},${gr},${b},${(alpha * (run + 1) / 3 * 0.8).toFixed(3)})`;
                    ctx.beginPath();
                    ctx.moveTo(s.trail[a * 3], s.trail[a * 3 + 1]);
                    for (let i = a + 1; i <= z; i++) ctx.lineTo(s.trail[i * 3], s.trail[i * 3 + 1]);
                    ctx.stroke();
                }
                ctx.fillStyle = `rgba(${r},${gr},${b},${alpha.toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(s.x, s.y, 0.6 * scale, 0, 6.2832);
                ctx.fill();
            }
        }
    }
}

/**
 * A string of lights across a width: the wire in swags of their own widths, hung just inside the card's corners, a
 * bulb about every 21 px, each hanging a little off true. With a `palette`, each bulb takes one of its colours, never the same as the one before it where
 * there's more than one
 */
export function stringLights(width: number, palette?: readonly BulbColor[], lantern = false): string {
    const k = lightsScale(width);
    const inset = END_INSET_PX * k;
    const usable = Math.max(SWAG_MIN_PX, width - inset * 2);
    const widths: number[] = [];
    let total = 0;
    for (let i = 0; total < usable - SWAG_MIN_PX * k * 0.5; i++) {
        const w = (SWAG_MIN_PX + seeded(i + 1) * (SWAG_MAX_PX - SWAG_MIN_PX)) * k;
        widths.push(w);
        total += w;
    }
    const fit = usable / total;
    const top = WIRE_Y * k;
    let x = inset;
    let html = '';
    let n = 0;
    // Where in its cycle a coloured string starts
    const first = palette?.length ? Math.floor(seeded(palette.length * 7) * palette.length) : 0;
    const gap = (lantern ? LANTERN_GAP_PX : BULB_GAP_PX) * k;
    widths.forEach(raw => {
        const w = raw * fit;
        const sag = Math.min(SAG_MAX_PX, Math.max(SAG_MIN_PX, (w / k) * SAG_SHARE)) * k;
        // A quadratic through the swag's lowest point: its control hangs twice as far
        const wire = `M0 ${top.toFixed(1)}Q${(w / 2).toFixed(1)} ${(top + sag * 2).toFixed(1)} ${w.toFixed(1)} ${top.toFixed(1)}`;
        const drop = (t: number) => top + 4 * sag * t * (1 - t);
        let inner = `<svg class="awc-wire" width="${w.toFixed(1)}" height="${(top + sag + 2).toFixed(1)}" aria-hidden="true"><path d="${wire}"/><path transform="translate(0 -0.5)" d="${wire}"/><circle cx="0" cy="${top.toFixed(1)}" r="0.9"/><circle cx="${w.toFixed(1)}" cy="${top.toFixed(1)}" r="0.9"/></svg>`;
        const count = Math.max(2, Math.round(w / gap));
        for (let b = 0; b < count; b++) {
            // Lanterns hang less evenly than a string of bulbs, and no two are quite one size
            const bx = (b + 0.5) / count * w + (seeded(n * 3 + 7) - 0.5) * (lantern ? 8 : 4) * k;
            const size = lantern ? `--awc-s:${(0.92 + seeded(n * 23 + 9) * 0.16).toFixed(2)};` : '';
            const tilt = (seeded(n + 11) - 0.5) * 18;
            const blink = seeded(n * 5 + 3) < (lantern ? CANDLE_SHARE : BLINK_SHARE);
            const f = seeded(n * 7 + 5);
            let colour = '';
            if (palette?.length) {
                const [glass, light, halo, heart] = palette[(first + n) % palette.length];
                colour = `--awc-c:${glass};--awc-t:${light};--awc-h:${halo};--awc-w:${heart ?? light};`;
            }
            inner += `<span class="awc-bulb${lantern ? ' awc-globe' : ''}${colour ? ' awc-dyed' : ''}${blink ? ' awc-blink' : ''}" style="left:${bx.toFixed(1)}px;top:${drop(bx / w).toFixed(1)}px;--awc-tilt:${tilt.toFixed(1)}deg;${size}${colour}`
                + `--awc-amp:${(0.7 + seeded(n * 13 + 1) * 0.45).toFixed(2)};--awc-gs:${(5.8 + seeded(n * 17 + 2) * 1.6).toFixed(1)}s;--awc-gd:${((seeded(n * 19 + 4) - 0.5) * 0.5).toFixed(2)}s;`
                + `--awc-tw:${(blink ? (lantern ? 2.5 + f * 2 : 6 + f * 8) : 5 + f * 4).toFixed(1)}s;--awc-twd:${(-f * 9).toFixed(1)}s"><i class="awc-glass"></i><i class="awc-lit"></i></span>`;
            n++;
        }
        // A gust travels along the string: each swag leans a moment after the one before it
        html += `<div class="awc-swag" style="left:${x.toFixed(1)}px;width:${w.toFixed(1)}px;--awc-gust-delay:${(x / width * 1.2 - 6.5).toFixed(2)}s">${inner}</div>`;
        x += w;
    });
    return html;
}

/**
 * A drift along the card's foot, never taller than DRIFT_PX, which is inside the card's padding under its last line
 * of text: a long low swell behind, and in front of it an uneven bank that rises into the card's corners
 */
export function snowDrift(width: number): string {
    const line = (height: (x: number) => number) => {
        let d = '';
        for (let x = 0; x <= width; x += 4) d += `${x ? 'L' : 'M'}${x} ${(DRIFT_PX - height(x)).toFixed(1)}`;
        return d + `L${width} ${(DRIFT_PX - height(width)).toFixed(1)}`;
    };
    const back = line(x => 3 + Math.sin(x / 28 + 1.3));
    // Banked up within 26 px of each corner, so the card's rounding cuts a bank and not a line
    const bank = (x: number) => { const d = Math.min(x, width - x); return d < 26 ? (1 - d / 26) ** 2 : 0; };
    const front = line(x => { const lie = 3.2 + 1.1 * Math.sin(x / 37 + 0.6) + 0.5 * Math.sin(x / 13 + 2.1); return lie + (DRIFT_PX - lie) * bank(x); });
    const svg = (cls: string, body: string) => `<svg class="awc-drift ${cls} awc-snow" width="${width}" height="${DRIFT_PX}" viewBox="0 0 ${width} ${DRIFT_PX}" aria-hidden="true">${body}</svg>`;
    return svg('awc-drift-back', `<path d="${back}V${DRIFT_PX}H0z"/>`)
        + svg('awc-drift-front', '<defs><linearGradient id="awc-drift-shade" x1="0" y1="0" x2="0" y2="1"><stop class="awc-snow-hi" offset="0"/><stop class="awc-snow-lo" offset="1"/></linearGradient></defs>'
            + `<path fill="url(#awc-drift-shade)" d="${front}V${DRIFT_PX}H0z"/><path d="${front}"/>`);
}

export function attachSeasons(host: SeasonsHost): SeasonsOverlay {
    return new Overlay(host);
}

/** A card filled by its theme, light or dark: from its fill, or where it's see-through, from the text that stands on it */
function groundOf(card: Element, words: Element): 'light' | 'dark' {
    const rgb = getComputedStyle(card).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
    const light = (c: number[]) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255 > 0.55;
    if (rgb.length >= 3 && rgb[3] !== 0) return light(rgb) ? 'light' : 'dark';
    const ink = getComputedStyle(words).color.match(/[\d.]+/g)?.map(Number) ?? [];
    return ink.length >= 3 && light(ink) ? 'dark' : 'light';
}

/**
 * The string of lights alone, for a card with no sky layers of its own: the sun tracker. The same wire and bulbs as
 * the weather card's, as wide as the frame, in still air (the tracker has no wind). The lights' CSS reads the sky's
 * phase and the palette from an `.animated-weather-card` above them, so the frame stands in for one.
 */
export function attachLights(host: LightsHost): LightsOverlay {
    const frame = host.frame;
    let season: Season | null = null;
    let strung = '';
    let observer: ResizeObserver | undefined;
    const draw = (): void => {
        if (!season) {
            if (frame.firstChild) frame.textContent = '';
            frame.classList.remove('animated-weather-card', 'theme-colors');
            strung = '';
            return;
        }
        if (!frame.firstChild) {
            frame.innerHTML = '<style></style><div class="awc-seasons awc-seasons-front" aria-hidden="true"><div class="awc-season-lights" data-calm></div></div>';
            frame.querySelector('style')!.textContent = CSS;
            strung = '';
        }
        const root = frame.querySelector('.awc-seasons') as HTMLElement;
        const lights = frame.querySelector('.awc-season-lights') as HTMLElement;
        const theme = host.theme();
        frame.classList.add('animated-weather-card');
        frame.classList.toggle('theme-colors', theme);
        frame.dataset.phase = host.phase();
        root.toggleAttribute('data-still', host.still());
        if (theme) root.setAttribute('data-ground', groundOf(host.card, frame));
        else root.removeAttribute('data-ground');
        const width = Math.round(frame.clientWidth);
        lights.style.setProperty('--awc-sway', '0deg');
        lights.style.setProperty('--awc-k', lightsScale(width).toFixed(2));
        const christmas = season === 'christmas';
        const multi = host.multi();
        const palette = christmas ? (multi ? LIGHT_COLORS : undefined) : multi ? LANTERN_COLORS : LANTERN;
        const made = `${width}|${season}|${multi}`;
        if (made === strung) return;
        strung = made;
        lights.innerHTML = width ? stringLights(width, palette, !christmas) : '';
    };
    if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(draw);
        observer.observe(frame);
    }
    return {
        update(next) { season = next; draw(); },
        destroy() { observer?.disconnect(); season = null; draw(); },
    };
}
