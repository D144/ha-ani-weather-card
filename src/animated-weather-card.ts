// GSAP, bundled: the card never fetches code at runtime, and moves without internet access
import { STRIP_SIZE_MAX, TEXT_BASE_PX, forecastScale, textSizeVars } from './text-size';
import { gsap } from 'gsap';
// Import types
import { HomeAssistant, HassEntity, LovelaceCard, AnimatedWeatherCardConfig, TimeOfDayState, AnimatedWeatherCardElement, GSAP, EngineAmounts } from './types';
// Import constants
import {
    DEFAULT_CONFIG,
    CARD_VERSION
} from './constants';
// Import utilities
import {
    getWeatherSettings,
    clearPendingTimeouts,
    killCardGSAPAnimations,
    pauseCardGSAPAnimations,
    resumeCardGSAPAnimations,
    getWeatherClass,
    devLog,
    escapeHtml,
    cardLocalize,
    formatLocalizedNumber,
    engineMode
} from './utils';
// Import the animation controller. Every per-condition animation is now
// served by a modular `*-animation.ts` class via the controller's bridge.
import { WeatherAnimationController } from './animation-controller';
import { shareWeather } from './weather-share';
// Defensive cleanup helpers — fog/snow add elements to the card directly
// (outside the per-type layers), so we wipe them on full teardown to catch
// stragglers from a previously-stopped animation.
import { clearFogLayers, clearSnowAccumulation, removeClouds } from './gsap-effects';
// Plane fly-overs (Flightradar24). Owned by the card, not the controller,
// because planes don't depend on the weather condition. They're a separate
// bundle, loaded only by cards that fly them (see startPlanes).
import type { PlanesAnimation } from './planes-animation';
import { FlightInfo, FlightTracker, readFlights } from './flight-tracker';
// Import time management
import { TimeOfDayManager } from './time-manager';
// Import styles
import { getMainCardStyles } from './styles/card';
import type { NoteWriter, NoteStage } from './note-generator';
// NOTE: the config editor is lazy-loaded via a separate bundle in
// `getConfigElement()`. We deliberately do NOT import it here — that's what
// keeps the runtime bundle (loaded on every dashboard) free of the editor's
// markup, styles, and entity-picker scaffolding.
// Import weather data processing
import { processWeatherData, readNote, noteExpiresAt, WeatherNote, temperatureDecimals, readUv, uvLevel, uvLevels, uvWord, rainLabel, rainSensor, formatRain } from './weather-data';
import { compileReadings, readingEntities, readingsOf, rowReadings, REPLACED_OPTIONS, type Reading } from './readings';
import { readingView, type ReadingView } from './reading-values';
import { localizeString, formatTime, timeHtml, localeKey, clockParts, cardTimeZone } from './localize';
import { ActionsConfig, bindActions, readActions, syncActionTarget } from './actions';
import { loadEditorBundle, loadSiblingBundle } from './bundles';
import { IconName, icon, setIcon } from './icons';
// Sky palettes (condition × time of day) and their animatable properties
import { registerSkyProperties, skyPhaseFromSun, SkyPhase, skyColors, SKY_TEXT, oklchToSrgb, toHex, isWallFrame } from './sky';
import { moonCycle, moonLook } from './moon';
import { PlaceView } from './place';
// Import color utilities
import { generateCustomColorStyles } from './color-utils';
// Register the sun tracker card (bundled into same JS file)
import './sun-tracker-card';
// The forecast and the clock: the page's shared subscriptions here, the drawing in the forecast bundle
import { ForecastFeed, type ForecastUnits } from './forecast-feed';
import { UnitsView, convertTemperature, entityUnits, temperatureChoice, unitsBase, unitsForecast } from './units';
import { forecastTypes, type ForecastEntry } from './forecast-data';
import { autoPicture, hourAt, hourInputs, readEngineInputs } from './engine';
import { applyPreset, presetById, type PresetId } from './presets';
import type { ForecastExtras, ForecastHost, Surface } from './forecast-host';
import { HOUR_EVENT, type HourLink } from './hour-link';
import { clearStarsFromWords, drawNight, showStars, starCount, wordBoxes } from './stars-animation';
import { cardNow, cardDate } from './clock';
import { LIGHT_SEASONS, dateParts, leafSeason, seasonalOf, seasonsOn, type SeasonEffect, type SeasonPlace, type SeasonsOverlay } from './seasons';
import { AnimatedWeatherDevCard, DEV_ENTITY, DEV_EVENT, devBase, devCards, devMarked, devOffset, devSeason, devSee, loadDevWorld, type DevCard, type DevConfig, type DevMotion } from './dev-link';

registerSkyProperties();

/** The wind arrow points where the wind blows to; it's named for where it comes from */
const windArrowLabel = (bearing: number) => `Wind from ${Math.round(bearing)}°`;
const pressureTrendIcon = (trend: 'rising' | 'falling') => trend === 'rising' ? 'mdi:arrow-top-right' : 'mdi:arrow-bottom-right';

/** The sun metric shows the next sunset by day and the next sunrise by night */

/**
 * A written note types itself in, the way a chatbot's answer arrives: this
 * long a character, but never shorter or longer than the bounds, however
 * long the note.
 */
const NOTE_TYPE_MS_PER_CHAR = 18;
const NOTE_TYPE_MIN_MS = 450;
const NOTE_TYPE_MAX_MS = 1600;

/** A weather card for an entity, with the next sunset when Home Assistant has sun.sun */
/** The presets the card picker offers for a weather entity */
const SUGGESTED_PRESETS: readonly PresetId[] = ['standard', 'forecast', 'full', 'strip'];

function weatherCardConfig(entity: string, hass?: HomeAssistant): AnimatedWeatherCardConfig {
    return hass?.states['sun.sun'] ? { entity, sun_entity: 'sun.sun' } : { entity };
}

/** How long the old weather takes to fade out on a condition change (matches .condition-out in card.ts). */
const CONDITION_FADE_OUT_MS = 400;
/** Hero value fade-through: out, swap, then in with a small rise */
const HERO_FADE_OUT_MS = 120;
const HERO_FADE_IN_MS = 220;
/** Room the metrics row needs to spare before a 2×2 grid switches back to one row. */
const METRICS_ROW_SLACK_PX = 24;

// The card's own GSAP, for every animation, here and in the planes bundle.
// Never window.gsap: another card on the dashboard may bring a different
// version, and this one is left alone for it.
window.AnimatedWeatherCardGsap = gsap as unknown as GSAP;

const GSAP_DEFAULT_FPS = 240;
const MIN_MAX_FPS = 10;
const MAX_MAX_FPS = 60;
const cardMaxFps = new Map<HTMLElement, number>();
let fpsOverridden = false;

function normalizeMaxFps(value: unknown): number | undefined {
    if (value === undefined || value === null || value === '') return undefined;
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) && n >= MIN_MAX_FPS && n <= MAX_MAX_FPS ? Math.round(n) : undefined;
}

function syncGsapMaxFps(host: HTMLElement, maxFps?: number): void {
    const fps = normalizeMaxFps(maxFps);
    if (fps !== undefined) cardMaxFps.set(host, fps);
    else cardMaxFps.delete(host);

    if (cardMaxFps.size > 0) {
        let effective = Infinity;
        for (const v of cardMaxFps.values()) {
            if (v < effective) effective = v;
        }
        gsap.ticker.fps(effective);
        fpsOverridden = true;
    } else if (fpsOverridden) {
        gsap.ticker.fps(GSAP_DEFAULT_FPS);
        fpsOverridden = false;
    }

    const cardEl = host.querySelector('.animated-weather-card') as HTMLElement | null;
    if (cardEl) {
        if (fps !== undefined) cardEl.dataset.maxFps = String(fps);
        else delete cardEl.dataset.maxFps;
    }
}


/**
 * The layouts a fixed frame steps down through until nothing overflows,
 * roomiest first (see applySizeState). The compact variant has no "minimal"
 * of its own: its "tight" rules hold for both last steps.
 */
export const HEIGHT_STEPS = ['regular', 'compact', 'short', 'tight', 'minimal'] as const;

/**
 * With a note, it's the first thing to give way. First the spacing
 * tightens to keep the longer note whole (close: regular's sizes with
 * short's gaps), then it shortens to one line, then the temperature
 * shrinks to keep that (snug: short's sizes with the location and the
 * line under the condition kept), then it goes, before anything else
 * does. Then the steps above, without it.
 */
export const NOTE_FIT_STEPS: ReadonlyArray<readonly [string, 'long' | 'line' | 'none']> = [
    ['regular', 'long'],
    ['close', 'long'],
    ['regular', 'line'],
    ['snug', 'line'],
    ...HEIGHT_STEPS.map(height => [height, 'none'] as const),
];

/**
 * A note from an entity (note_entity) is whatever its owner wrote, a weather
 * integration's summary of 200 characters say, and often one text for both
 * lengths. So where neither length fits whole, it's shown cut short at its
 * clamp, with an ellipsis, rather than not at all: the same steps, each
 * tried again cut (the third element) once the whole ones at its size have
 * been, and last on a single line (`one`, data-note-cut), which is what a
 * phone's five rows have room for. The card's own notes are written to fit,
 * and stay whole or nothing.
 */
export const ENTITY_NOTE_FIT_STEPS: ReadonlyArray<readonly [string, 'long' | 'line' | 'none', ('cut' | 'one')?]> = [
    ['regular', 'long'],
    ['close', 'long'],
    ['regular', 'line'],
    ['regular', 'long', 'cut'],
    ['close', 'long', 'cut'],
    ['regular', 'line', 'cut'],
    ['snug', 'line'],
    ['snug', 'line', 'cut'],
    ['snug', 'line', 'one'],
    ...HEIGHT_STEPS.map(height => [height, 'none'] as const),
];

/**
 * Options a card already drawn takes in place, its weather left going: the gestures (syncActionTarget) and the readings
 * with the options they replace (the row is drawn again, redrawRow). A new config that changes anything else draws the
 * card again and starts its weather (setConfig).
 */
const IN_PLACE_OPTIONS: ReadonlySet<string> = new Set([
    'tap_action', 'hold_action', 'double_tap_action',
    'readings', 'uv_levels', 'aqi_levels', 'show_attributes', 'show_attribute_labels', 'show_attribute_icons', ...REPLACED_OPTIONS,
]);

class AnimatedWeatherCard extends HTMLElement implements LovelaceCard, DevCard {
    public config?: AnimatedWeatherCardConfig;
    /** The config as it last came, before the card read it: the same again changes nothing (setConfig) */
    private configGiven?: string;
    private configBefore?: Record<string, unknown>;
    private _hass?: HomeAssistant;
    /** Home Assistant as it arrives; _hass is it as the card reads it: through the dev card's world, and from its place (latitude, longitude, time_zone) */
    private homeHass?: HomeAssistant;
    private placeView = new PlaceView(() => [this.config?.entity]);
    /** The readings, in order (readings.ts) */
    private readingList: Reading[] = [];
    private _initialRender: boolean = true;
    private isInitializing: boolean = false;
    animationController?: WeatherAnimationController;
    private animationInitTimeout?: ReturnType<typeof setTimeout>;
    private pendingTimeouts: any[] = [];
    animationsPaused: boolean = false;
    private currentWeatherClass: string = '';
    wasManuallyPaused: boolean = false;
    private _needsAnimationRestart: boolean = false;
    private currentWindSpeedValue: number = 10; // Store current wind speed for animations
    timeOfDayManager?: TimeOfDayManager; // Day/night cycle manager
    private _animationGeneration: number = 0; // Incremented on each initializeAnimations to invalidate stale deferred starts
    private _lastPressureValue?: number; // The reading the pressure trend is measured from
    private _pressureTrend?: 'rising' | 'falling';
    private visibilityChangeHandler: (() => void) | null = null;
    private windowFocusHandler: (() => void) | null = null;
    private windowBlurHandler: (() => void) | null = null;
    private intersectionObserver?: IntersectionObserver;
    // Why the card can't be seen right now (see updateAutoPause)
    private tabHidden = false;
    private offscreen = false;
    private windowBlurred = false;
    private resizeObserver?: ResizeObserver;
    private conditionChangeTimeout?: ReturnType<typeof setTimeout>;
    /** Text a hero value is fading through to (see fadeThrough) */
    private heroTextPending = new WeakMap<HTMLElement, string>();
    private planes?: PlanesAnimation;
    /** Started and not stopped since: the planes bundle, once loaded, finishes the start */
    private planesWanted = false;
    private flightTracker = new FlightTracker();
    private lastFlightsState?: HassEntity; // Skip hass pushes that didn't touch the flights sensor
    /** planes_on_load: the planes up at the first look, waiting for the overlay to fly and the card to be seen */
    private heldPlanes?: Set<string>;
    /** The dev card flies planes over this card: the overlay runs without a flights sensor, and the first waits for it (flyOver) */
    private devPlanes = false;
    private askedPlanes?: FlightInfo[];
    /** Hides the note when it stops being true (see currentNote) */
    private noteExpiryTimer?: ReturnType<typeof setTimeout>;
    /** Writes the note with the AI Task (show_note), loaded on demand (see mountNoteWriter) */
    private noteWriter?: NoteWriter;
    /** The note it last wrote, or found in the user's storage */
    private writtenNote: WeatherNote | null = null;
    /** A new note is on its way, and where it is: the status holds its place (NoteHost.noteWriting) */
    private noteComing: NoteStage | false = false;
    /** A note typing itself in (see typeIn) */
    private noteTyping?: { text: string; finish(): void };
    /** Which surface this instance is: the weather card, the forecast card, or the view that opens on tap */
    surface: Surface = 'card';
    /** The forecast this card shows, through the page's shared subscriptions */
    private forecastFeed = new ForecastFeed(() => this.extras?.update());
    /** In auto mode, the hour under way (its rain and cloud), through the same subscriptions (syncEngine) */
    private engineHours = new ForecastFeed(() => this.syncEngine());
    /** The next hour's turn, when the engine reads the new hour */
    private engineTimer?: ReturnType<typeof setTimeout>;
    /** The season's lights, sleigh and fireworks (the seasons bundle), while `seasonal` is on and a season runs */
    private seasons?: SeasonsOverlay;
    /** Looks at the calendar each minute while `seasonal` is on */
    private seasonTimer?: ReturnType<typeof setInterval>;
    /** The seasons bundle didn't load (a manual install without it): not asked for again */
    private seasonsMissing = false;
    /** The amounts the card last gave its weather, whose rain kind the next holds on a break */
    private lastPicture: EngineAmounts | null = null;
    /** What the forecast bundle adds: the clock, the forecast, the slide (see mountExtras) */
    private extras?: ForecastExtras;
    /** Without the forecast, another card's needle has moved on this weather, and this card follows it (onNeedle) */
    private following = false;
    /** The frame after a fit, when no star may stay behind a word (applySizeState) */
    private starFrame = 0;
    /**
     * A card from the card picker starts on your own weather: the first
     * weather entity not on the dashboard yet, else one that is, else
     * Met.no's default name (the editor then asks for one). Home Assistant
     * passes the unused entities, then the used ones. With sun.sun, the
     * metric row has the next sunset.
     */
    static getStubConfig(hass?: HomeAssistant, entities: string[] = [], entitiesFallback: string[] = []): AnimatedWeatherCardConfig {
        const ids = [...entities, ...entitiesFallback, ...Object.keys(hass?.states ?? {})];
        return weatherCardConfig(ids.find(id => id.startsWith('weather.')) ?? DEFAULT_CONFIG.entity!, hass);
    }

    /** The gestures' actions, against the weather entity */
    private actionsConfig(): ActionsConfig {
        if (this.surface === 'view') return {};
        if (this.backgroundOnly()) return { tap_action: { action: 'none' } };
        const actions = readActions(this.config, this.config?.entity);
        if (actions.tap_action) return actions;
        // A bedside screen opens nothing bright on a tap; tap_action still sets one
        if (this.config?.layout === 'nightstand' && this.surface === 'card') return { ...actions, tap_action: { action: 'none' } };
        // With the forecast on, a tap opens the forecast's own view
        return this.forecastOn() ? { ...actions, tap_action: { action: 'forecast' } } : actions;
    }

    /** Home Assistant as this card reads it: through the dev card's world when it's on for the card, then from its place */
    private see(hass: HomeAssistant): HomeAssistant {
        // Then in the card's own units (units.ts), last: over the dev card's world and the place's sun
        this.given = this.placeView.see(devSee(hass, this.config as DevConfig | undefined));
        return this.unitsView.see(this.given);
    }
    /** Home Assistant as the card reads it, before its own units: what the forecast's subscription answers in */
    private given?: HomeAssistant;
    private unitsView = new UnitsView();

    /** The forecast in the card's units, where it has its own: the page's subscription is in the entity's */
    private forecastUnits(): ForecastUnits | undefined {
        const to = this.unitsView.units;
        if (!to) return undefined;
        const from = entityUnits(this.config?.entity ? this.given?.states[this.config.entity] : undefined, this.given?.config?.unit_system);
        return { key: `${from.temperature}|${from.wind}>${to.key}`, convert: entries => unitsForecast(entries as never, from, to) as ForecastEntry[] | null };
    }

    /** For the note writer, which listens to the forecast itself: its entries in the card's units */
    forecastIn(entries: ForecastEntry[] | null): ForecastEntry[] | null {
        return this.forecastUnits()?.convert(entries) ?? entries;
    }

    /** The dev card's world changed (dev-link.ts): read Home Assistant again through it, and the time when it moved */
    private devChanged = (): void => {
        this.markDev();
        if (this.homeHass && this.isConnected) this.hass = this.homeHass;
        // The dev card's season, picked or let go
        if (this.isConnected && this.surface !== 'view' && (this.seasonTimer || devSeason(this.config))) this.syncSeasons();
        const offset = devOffset();
        if (offset === this.devClock) return;
        this.devClock = offset;
        this.timeOfDayManager?.updateConfig({});
        if (this.noteVisible) this.extras?.seen(true);
        // Another hour under way
        this.syncEngine();
        // Another day, perhaps another season
        if (this.seasonTimer) this.syncSeasons();
    };
    private devClock = 0;

    /** dev_mode with no dev card on the page: the marker in the corner says the weather is simulated (not on the view) */
    private markDev(): void {
        this.toggleAttribute('data-awc-dev', this.surface !== 'view' && devMarked(this.config as DevConfig | undefined));
    }

    /** What the dev card sees: which card this is, and its options */
    get devKind(): 'weather' | 'forecast' {
        return this.surface === 'forecast' ? 'forecast' : 'weather';
    }

    devConfig(): DevConfig | undefined {
        return this.config as DevConfig | undefined;
    }

    /** The forecast is drawn on this card (show_forecast, or the forecast card) */
    private forecastOn(): boolean {
        return this.surface !== 'card' || !!this.config?.show_forecast || this.config?.layout === 'nightstand';
    }

    /** The sky and the weather alone, with no text (background_only); not the forecast card */
    private backgroundOnly(): boolean {
        return this.surface !== 'forecast' && !!this.config?.background_only;
    }

    /** The forecast bundle has something to draw here */
    private extrasWanted(): boolean {
        if (this.backgroundOnly()) return false;
        return this.forecastOn() || this.following || !!this.config?.show_clock || !!this.config?.show_date || this.heroClock();
    }

    /**
     * Another card dragged through the hours on this weather (hour-link.ts). A weather card without the forecast has no
     * slide of its own to follow it with, so from the first needle it reads the hours and the forecast bundle, which
     * the card that sent it has already loaded, gives it a slide that only follows. Until then, nothing is loaded.
     */
    private onNeedle = (e: Event): void => {
        const l = (e as CustomEvent<HourLink>).detail;
        if (this.following || this.forecastOn() || l?.at == null || l.source === this || l.entity !== this.config?.entity) return;
        this.following = true;
        this.syncForecastFeed();
        if (this.extras) this.extras.update(); else this.mountExtras();
    };

    /**
     * Tell the page which weather this card shows, on which sun (weather-share.ts): a sun tracker with no weather of
     * its own takes its sky. Not the view, a second instance of a card already on the page.
     */
    private shareSky(): void {
        const shows = this.isConnected && this.surface !== 'view';
        shareWeather(this, shows ? this.config?.entity : undefined, this.config?.sun_entity);
    }

    /**
     * The weather moves on this card: always on the weather card and the view, and on the forecast card only with
     * weather_effects, so stacked under the weather card it falls once. Without it, the forecast card is its sky alone.
     */
    private weatherShown(): boolean {
        return this.surface !== 'forecast' || this.config?.weather_effects === true;
    }

    /**
     * The text's sizes (text-size.ts), as scales on the card's own: on the weather card and the forecast card, not the
     * view that opens on tap, the wall or the nightstand, which size their text by their frame
     */
    private applyTextSizes(): void {
        const config = this.config ?? {};
        if (this.backgroundOnly()) return;
        const own = this.surface === 'view' || config.layout === 'nightstand';
        // The forecast card takes the forecast's size alone, and its strip no more than it has room for
        const forecast = config.compact ? Math.min(STRIP_SIZE_MAX, forecastScale(config.forecast_size)) * TEXT_BASE_PX.forecast_size : config.forecast_size;
        const vars = textSizeVars(own ? {} : this.surface === 'forecast' ? { forecast_size: forecast } : config, this.heroClock());
        for (const [name, value] of Object.entries(vars)) {
            if (value === null) this.style.removeProperty(name);
            else this.style.setProperty(name, value);
        }
    }

    /** hero: clock, the time is the big value and the temperature leads the condition's line (not the forecast card's or the nightstand's text, which they draw themselves) */
    private heroClock(): boolean {
        return this.config?.hero === 'clock' && this.surface !== 'forecast' && this.config.layout !== 'nightstand';
    }

    /**
     * A controller for this card's weather. In auto mode it asks the card for each hour's amounts as the slide shows
     * it; in manual it has no way to, so the slide and the cards that follow it leave the amounts alone. A new mode is
     * a new config, which makes a new controller.
     */
    private newController(): WeatherAnimationController {
        const controller = new WeatherAnimationController(this, this.config!, () => this.animationsPaused, this.timeOfDayManager);
        if (engineMode(this.config!) === 'auto') controller.amountsAt = entry => this.hourAmounts(entry);
        return controller;
    }

    /** The weather's class now (utils.ts getWeatherClass): the entity's condition, a clear sky by the sun or the clock */
    private weatherClassNow(): string | undefined {
        const config = this.config;
        const entity = config?.entity ? this._hass?.states[config.entity] : undefined;
        if (!config || !entity) return undefined;
        return getWeatherClass(entity.state.toLowerCase(), config.sunrise_hour, config.sunset_hour, this._hass?.config?.time_zone,
            { clock: !!config.enable_day_night_cycle, night: this.skyIsNight() });
    }

    /** Auto mode drives this card's weather: engine_mode (utils.ts engineMode), wherever the weather moves or a still night shows */
    private engineAuto(): boolean {
        return !!this.config && engineMode(this.config) === 'auto' && this.weatherShown();
    }

    /** Auto mode's amounts now (engine.ts): what the weather says, from the readings' sensors, the entity and the hour under way */
    private enginePicture(): EngineAmounts | null {
        const cls = this.engineAuto() ? this.weatherClassNow() : undefined;
        if (!cls || !this.config) return null;
        const hour = hourAt(this.engineHours.hourly, cardNow());
        return autoPicture(cls, readEngineInputs(this._hass, this.config, hour), this.lastPicture?.rain.kind);
    }

    /** An hour of the forecast as amounts, for the slide (its own class and values); undefined in manual */
    private hourAmounts(entry: ForecastEntry): EngineAmounts | undefined {
        if (!this.engineAuto() || !this.config) return undefined;
        const weather = this.config.entity ? this._hass?.states[this.config.entity] : undefined;
        const cls = getWeatherClass(String(entry.condition ?? '').toLowerCase(), this.config.sunrise_hour, this.config.sunset_hour, this._hass?.config?.time_zone);
        return autoPicture(cls, hourInputs(entry, weather?.attributes, this._hass?.config?.unit_system));
    }

    /**
     * Auto mode: give the weather its amounts from what the weather says now, and read again when the hour turns. Every
     * update calls it; amounts that draw the same do nothing (the bridge). Manual gives null: engine_settings, as always.
     * A still sky moves nothing, but a still night's stars thin under cloud as a moving one's do.
     */
    private syncEngine(): void {
        clearTimeout(this.engineTimer);
        this.engineTimer = undefined;
        const auto = this.syncEngineHours();
        const picture = auto ? this.enginePicture() : null;
        this.lastPicture = picture;
        const reducedMotion = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (this.config?.animate === false || reducedMotion) {
            const field = this.querySelector('.animation-layer .stars-field');
            if (field) showStars(field, picture?.stars ?? 1);
        } else {
            this.animationController?.setAmounts(picture);
        }
        // The hour turns: its rain and cloud are the next hour's (hours start on the hour, UTC, in every time zone)
        if (auto && this.engineHours.hourly?.length) {
            const HOUR = 3_600_000;
            // The feed's answer can call this again from inside syncEngineHours: one timer, whichever arms last
            clearTimeout(this.engineTimer);
            this.engineTimer = setTimeout(() => this.syncEngine(), HOUR - (cardNow() % HOUR) + 1000);
        }
    }

    /** In auto mode, listen to the hours (the page's shared subscription), so the hour under way is in hand when the weather starts */
    private syncEngineHours(): boolean {
        const auto = this.isConnected && this.engineAuto();
        if (auto) this.engineHours.sync(this._hass, this.config?.entity, { hourly: true, daily: false }, this.forecastUnits());
        else this.engineHours.stop();
        return auto;
    }

    /** Listen to this entity's forecast through the page's subscriptions, while the card shows one */
    private syncForecastFeed(): void {
        if (!this.isConnected || !(this.forecastOn() || this.following)) { this.forecastFeed.stop(); return; }
        const hours = this.surface !== 'forecast' || this.config?.show_hours !== false || this.config?.compact;
        this.forecastFeed.sync(this._hass, this.config?.entity, { hourly: hours !== false, daily: true }, this.forecastUnits());
    }

    /**
     * The clock and the forecast are drawn by the forecast bundle
     * (animated-weather-card-forecast.js), fetched the first time a card
     * shows either; until it arrives, the card is today's card.
     */
    private mountExtras(): void {
        this.extras?.destroy();
        this.extras = undefined;
        if (!this.isConnected || !this.extrasWanted() || !this.querySelector('.animated-weather-card .weather-info')) return;
        const views = window.AnimatedWeatherCardForecast;
        if (!views) {
            loadSiblingBundle('animated-weather-card-forecast', () => !!window.AnimatedWeatherCardForecast)
                .then(() => { if (this.isConnected && !this.extras) this.mountExtras(); })
                .catch((err: Error) => console.warn(`Animated Weather Card: ${err.message}`));
            return;
        }
        if (views.version !== 2) return;
        this.extras = views.attach(this.forecastHost());
        this.extras.update();
        this.applySizeState();
    }

    private forecastHost(): ForecastHost {
        return {
            element: this,
            surface: this.surface,
            config: () => this.config!,
            hass: () => this._hass,
            forecast: () => this.forecastFeed,
            // The forecast card without its weather has none for the slide to bring in
            layers: () => this.weatherShown() ? this.animationController as unknown as ReturnType<ForecastHost['layers']> : undefined,
            skyColors,
            phase: () => this.currentSkyPhase(),
            current: () => {
                const id = this.config?.outdoor_sensor_entity || this.config?.entity;
                const v = Number(id ? (this.config?.outdoor_sensor_entity ? this._hass?.states[id]?.state : this._hass?.states[id]?.attributes?.temperature) : NaN);
                return isFinite(v) ? v : undefined;
            },
            temperature: (v: number) => {
                const d = this.config ? temperatureDecimals(this.config) : 0;
                return formatLocalizedNumber(d ? v : Math.round(v), this._hass, d).replace(/^-/, '\u2212');
            },
            conditionName: (state: string) => this._hass?.formatEntityState?.({ entity_id: this.config?.entity ?? '', state, attributes: {}, last_changed: '', last_updated: '' } as HassEntity) ?? state,
            fit: () => this.applySizeState(),
            refresh: () => this._updateDataInPlace(),
            following: () => this.following,
            seen: () => this.noteVisible,
            still: () => this.config?.animate === false || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
            moreInfo: () => this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: this.config?.entity }, bubbles: true, composed: true })),
            readings: () => this.readingList
                .filter(r => (r.type === 'aqi' || r.type === 'sensor') && !!r.entity)
                .map(r => {
                    const v = readingView(this._hass, this.config!, r);
                    return { label: v.label, value: v.value ?? v.text, ...(v.word ? { word: v.word } : {}), ...(v.level ? { level: v.level } : {}) };
                }),
            reading: (kind, value) => {
                if (!this.config) return null;
                // Today's rain and the rain rate, from their sensors, each by its own name
                if (kind === 'rain_today' || kind === 'rain_now') {
                    const r = kind === 'rain_now' ? rainSensor(this._hass, this.config.rain_rate_entity, 'mm/h') : rainSensor(this._hass, this.config.rain_entity, 'mm');
                    // The rate only while it rains
                    if (!r || (kind === 'rain_now' && !(r.value > 0))) return null;
                    return { label: rainLabel(this._hass, kind === 'rain_now'), value: formatRain(r.value, r.unit, this._hass) };
                }
                if (kind !== 'uv') return null;
                const v = value ?? readUv(this._hass, this.config);
                if (v === null || !isFinite(v)) return null;
                const level = uvLevel(v, uvLevels(this.config));
                return {
                    label: localizeString(this._hass, 'uv_index'),
                    value: formatLocalizedNumber(Math.max(0, Math.round(v)), this._hass),
                    word: uvWord(this._hass, level),
                    level,
                };
            },
        };
    }

    /** The forecast's own view (tap_action: forecast, the default with the forecast on) */
    openForecast(): void {
        if (this.extras) this.extras.open();
        else this.mountExtras();
    }

    static get properties() {
        return {
            hass: {},
            config: {}
        };
    }

    setConfig(config: AnimatedWeatherCardConfig): void {
        if (!config.entity && !config.dev_mode) {
            throw new Error('You need to define an entity or enable dev mode');
        }

        // Validate hour bounds — YAML edits can bypass the editor's range
        // restriction and feed bad numbers into time-manager wrap-around math.
        const hourValid = (h: unknown): boolean =>
            h === undefined || (typeof h === 'number' && isFinite(h) && h >= 0 && h <= 23);
        if (!hourValid(config.sunrise_hour)) {
            throw new Error(`sunrise_hour must be a number between 0 and 23 (got ${config.sunrise_hour})`);
        }
        if (!hourValid(config.sunset_hour)) {
            throw new Error(`sunset_hour must be a number between 0 and 23 (got ${config.sunset_hour})`);
        }

        // The same config again changes nothing: some wrapper cards re-send theirs on every update, and starting the
        // weather again each time would be a snap. Home Assistant's own cards hand a new object for a new config.
        const given = JSON.stringify(config);
        if (this.config && given === this.configGiven) return;
        // Only options the card takes in place (the gestures, the readings) changed: it stays drawn and its weather
        // keeps going. Anything else draws it again, below
        const before = this.configBefore;
        const inPlace = !!before && [...new Set([...Object.keys(before), ...Object.keys(config)])]
            .filter(k => JSON.stringify(before[k]) !== JSON.stringify((config as Record<string, unknown>)[k]))
            .every(k => IN_PLACE_OPTIONS.has(k));
        this.configGiven = given;
        this.configBefore = { ...config };

        // Another place: its own sun, under a key from its coordinates, and its time zone. The coordinates win over
        // sun_entity, which can only be your own sun.sun (Home Assistant has one), often set for the sunset reading
        const placeChanged = this.placeView.set(config);
        const placeSunId = this.placeView.place?.sunId;
        if (placeSunId) config = { ...config, sun_entity: placeSunId };
        // The readings as one list (readings.ts): with `readings`, the options it replaces are written from it
        config = compileReadings(config);
        // The nightstand wins over compact, as in the editor's one Layout choice: a bedside clock, never the strip
        if (config.layout === 'nightstand' && config.compact && this.surface === 'card') config = { ...config, compact: false };
        const readings = readingsOf(config);
        const rowChanged = JSON.stringify(readings) !== JSON.stringify(this.readingList)
            || ['show_attributes', 'show_attribute_labels', 'show_attribute_icons'].some(k => (this.config as Record<string, unknown> | undefined)?.[k] !== (config as Record<string, unknown>)[k]);
        this.readingList = readings;
        // dev_mode: the card runs on the dev card's world, its own weather entity when it names none
        const devChanged = !!this.config?.dev_mode !== !!config.dev_mode;
        if (config.dev_mode) {
            if (!config.entity) config = { ...config, entity: DEV_ENTITY };
            loadDevWorld().then(() => this.devChanged()).catch((err: Error) => console.warn(`Animated Weather Card: ${err.message}`));
        }

        const oldAutoPause = this.config?.auto_pause;
        // A different flights sensor has its own flight ids; seed it afresh
        // so switching sensors doesn't fire a fly-over for every plane.
        if (this.config?.flights_entity !== config.flights_entity) {
            this.flightTracker.reset();
            this.lastFlightsState = undefined;
            this.heldPlanes = undefined;
        }
        // Another weather waits for its own needle
        if (this.config?.entity !== config.entity) this.following = false;
        this.config = config;
        if (this.isConnected) syncGsapMaxFps(this, config.max_fps);
        const unitsChanged = this.unitsView.set(config);
        this.markDev();
        this.applyTextSizes();
        // A new list of readings, or how they're shown: the row is drawn again, the weather left as it is
        if (rowChanged) this.redrawRow();
        if ((placeChanged || devChanged || unitsChanged) && this.homeHass) this._hass = this.see(this.homeHass);
        if (this.isConnected) this.tickPlace();
        this.shareSky();

        // New actions reach the gestures as they happen; the target's role follows now
        const info = this.querySelector('.weather-info') as HTMLElement | null;
        if (info) syncActionTarget(info, this.actionsConfig(), 'group');

        // Initialize or update animation controller
        if (this.isConnected && !inPlace) {
            // Initialize time of day manager first so the controller can use it
            this.initializeTimeOfDayManager();

            // Stop the previous controller before replacing it — otherwise its
            // intervals, timeouts, and registered GSAP tweens keep firing forever,
            // which is the root cause of animation pileup across config edits.
            const previousController = this.animationController;
            // Invalidate any deferred animation init from the previous generation
            this._animationGeneration++;
            this.animationController = this.newController();
            if (previousController) {
                previousController.stopAllAnimations().catch((err) =>
                    devLog(this.config?.dev_mode, 'Error stopping previous animation controller:', err)
                );
            }
        }

        // A new tone, entity or AI Task means a different note
        if (this.isConnected) {
            this.noteWriter?.stop();
            this.noteWriter = undefined;
            this.writtenNote = null;
            this.noteComing = false;
            this.mountNoteWriter();
        }

        // The clock and the forecast follow the new options, and the engine its mode
        if (this.isConnected) {
            this.syncForecastFeed();
            this.mountExtras();
            this.syncEngine();
        }

        // auto_pause adds or removes the window focus listeners
        if (this.isConnected && !!config.auto_pause !== !!oldAutoPause) {
            this.removeVisibilityTracking();
            this.setupVisibilityTracking();
        }

        // A card already drawn: Home Assistant hands a card on the dashboard its new config in place (hui-card, when
        // the dashboard changes on another screen), and so do wrapper cards. Draw it again with the new options and
        // start its weather, as a new language does: the controller above is new and has nothing running.
        if (!inPlace && this.isConnected && this._hass && this.querySelector('.animated-weather-card')) {
            this.render();
            this.initializeAnimations();
        }
    }

    connectedCallback(): void {
        // :host styles don't apply in light DOM, so set inline.
        // position: relative → anchor for dev controls
        // height: 100% → respect layout panel height setting
        this.style.position = 'relative';
        this.style.display = 'block';
        this.style.height = '100%';
        syncGsapMaxFps(this, this.config?.max_fps);
        this.shareSky();
        window.addEventListener(HOUR_EVENT, this.onNeedle);
        window.addEventListener(DEV_EVENT, this.devChanged);
        // The view that opens on tap is a second instance of a card already on the page
        if (this.surface !== 'view') devCards().add(this);
        this.tickPlace();

        if (!this.resizeObserver && typeof ResizeObserver !== 'undefined') {
            this.resizeObserver = new ResizeObserver(() => this.applySizeState());
            this.resizeObserver.observe(this);
            // Text metrics change when the web font swaps in
            document.fonts?.ready.then(() => this.applySizeState()).catch(() => {});
        }

        // On reconnect (not the first render), skip the full DOM rebuild
        // to avoid the skeleton flash and animation restart.
        // Reuse the existing controller — it was stopped in disconnectedCallback
        // but still knows the correct config. Creating a new one loses track of
        // DOM elements and causes animation pileup.
        const isReconnect = !this._initialRender && this.querySelector('.animated-weather-card');
        if (isReconnect) {
            // Re-init time manager (it was destroyed in disconnectedCallback)
            if (this.config) {
                this.initializeTimeOfDayManager();
                // Only create controller if we don't have one
                if (!this.animationController) this.animationController = this.newController();
            }
            this.attachEventListeners();
            this.setupVisibilityTracking();
            this.syncForecastFeed();
            this.mountExtras();
            // Sync visible text to current entity state — HA may have pushed
            // updates while we were disconnected and the existing DOM still
            // shows the pre-disconnect values.
            this._updateDataInPlace();
            this.initializeAnimations();
            return;
        }

        // First render — full initialization
        if (this.config) {
            this.initializeTimeOfDayManager();
            this.animationController = this.newController();
        }

        this._initialRender = false;
        this.render();
        this.setupVisibilityTracking();
        // Initialize animations so the loading skeleton is removed.
        this.initializeAnimations();
        // Enable transitions after initial render
        requestAnimationFrame(() => {
            const card = this.querySelector('.animated-weather-card') as HTMLElement;
            if (card) {
                card.classList.remove('no-transitions');
                card.classList.add('transitions-enabled');
            }
        });
    }



    render() {
        if (!this.config || !this.hass) return;
        // A dev_mode card waits for the dev card's world, which brings its weather
        if (this.config.dev_mode && !this.hass.states[this.config.entity ?? '']) return;

        // Kill GSAP tweens on OLD elements BEFORE innerHTML replaces the DOM.
        // After innerHTML, old elements are detached and killTweensOf can't find them.
        killCardGSAPAnimations(this);
        // In-flight planes are about to be detached; drop the overlay so their
        // killed tweens can't hold its concurrency slots. initializeAnimations
        // starts a fresh one.
        this.stopPlanes();

        // Set defaults for new options
        const colorPalette = this.config.color_palette || 'default';

        // Process weather data using extracted function
        let weatherData;
        try {
            weatherData = processWeatherData(this.hass, this.config);
        } catch (error) {
            const message = (error as Error)?.message || 'Error loading weather data';
            this.innerHTML = `
              <ha-card>
                <div class="awc-empty-state" role="status">
                  ${icon('alert', 'awc-empty-icon')}
                  <div class="awc-empty-title">Animated Weather Card</div>
                  <div class="awc-empty-message">${escapeHtml(message)}</div>
                  <div class="awc-empty-hint">Open the card editor to choose a weather entity.</div>
                </div>
                <style>
                  .awc-empty-state {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    gap: 8px;
                    padding: 32px 16px;
                    text-align: center;
                    color: var(--primary-text-color, #333);
                  }
                  .awc-empty-icon {
                    width: 48px;
                    height: 48px;
                    fill: currentColor;
                    color: var(--secondary-text-color, #888);
                  }
                  .awc-empty-title {
                    font-size: 1.1rem;
                    font-weight: 500;
                  }
                  .awc-empty-message {
                    font-size: 0.9rem;
                    color: var(--secondary-text-color, #888);
                  }
                  .awc-empty-hint {
                    font-size: 0.85rem;
                    color: var(--secondary-text-color, #888);
                    opacity: 0.8;
                  }
                </style>
              </ha-card>
            `;
            return;
        }

        const { temperature, weatherCondition, location, windSpeedValue, pressureValue, feelsLike, indoorTemperature, indoorHumidity } = weatherData;

        const pressureTrend = this.updatePressureTrend(pressureValue);

        // Store wind speed value for animations
        this.currentWindSpeedValue = windSpeedValue;

        // Compact: the hero on one line, no metric row
        const compact = !!this.config.compact;
        const backgroundOnly = this.backgroundOnly();
        const hero = this.heroClock();

        // Generate custom color styles using extracted utility function
        const customColorStyles = generateCustomColorStyles(this.config);

        // The readings, in the list's order (readings.ts)
        const metrics = compact || backgroundOnly ? '' : this.rowHtml(pressureTrend);

        const maxFps = normalizeMaxFps(this.config.max_fps);
        this.innerHTML = `
      <ha-card>
        <div class="animated-weather-card no-transitions${this.surface === 'view' ? '' : ' loading'} ${colorPalette === 'theme' ? 'theme-colors' : ''}"${this.config.spill_particles !== false ? ' data-spill' : ''}${maxFps !== undefined ? ` data-max-fps="${maxFps}"` : ''}${compact ? ' data-variant="compact"' : ''} style="${escapeHtml(customColorStyles)}">
          <div class="sky" aria-hidden="true"></div>
          ${backgroundOnly ? '' : `<div class="weather-skeleton" aria-hidden="true">
            <div class="skeleton-line"></div>
            <div class="skeleton-line large"></div>
            <div class="skeleton-line medium"></div>
            <div class="skeleton-line small"></div>
          </div>`}
          <div class="weather-content">
            <!-- Sky-borne animation layer (decorative) -->
            <div class="animation-layer" role="presentation" aria-hidden="true">
              <div class="sun-track"><div class="sun"></div></div>
              <div class="lightning" id="lightning"></div>
              <div class="planes-layer"></div>
            </div>

            ${backgroundOnly ? '' : `<div class="weather-info" role="group" aria-label="Current weather">
              <div class="main-weather-info">
                ${this.locationHtml(compact, location)}
                ${hero
                    // The time, set now so the hero never stands empty while the forecast bundle that keeps it loads; its label says it, not the live region
                    ? `<div class="temperature awc-hero-clock"><span class="awc-clock">${this.heroTime()}</span></div>
                <div class="awc-desc-row awc-lead-row"><span class="awc-temp-lead" aria-live="polite"><span class="temperature-value">${escapeHtml(temperature)}</span>${this.degreeHtml()}</span>${this.otherHtml()}<div class="weather-desc" aria-live="polite">${escapeHtml(weatherCondition)}</div></div>`
                    : `<div class="temperature" aria-live="polite"><span class="temperature-value">${escapeHtml(temperature)}</span>${this.degreeHtml()}</div>
                ${this.otherHtml() ? `<div class="awc-desc-row awc-lead-row">${this.otherHtml()}<div class="weather-desc" aria-live="polite">${escapeHtml(weatherCondition)}</div></div>` : `<div class="weather-desc" aria-live="polite">${escapeHtml(weatherCondition)}</div>`}`}
                ${compact
                    ? `<div class="compact-meta">${this.config.show_clock && !hero ? '<span class="awc-clock"></span>' : ''}${this.config.show_date ? '<span class="awc-date"></span>' : ''}<span class="awc-meta-text">${escapeHtml(this.compactMeta(location, feelsLike))}</span></div>`
                    : `<div class="hero-meta">${this.heroMetaHtml(feelsLike, indoorTemperature, indoorHumidity)}</div>`}
                ${this.noteEnabled() ? this.noteHtml(this.currentNote()) : ''}
              </div>
              ${compact ? '' : metrics}
            </div>`}
          </div>

          <!-- Precipitation and wind containers (decorative) -->
          <div class="animation-container rain-container" aria-hidden="true">
            <div class="rain-layer"></div>
          </div>
          <div class="animation-container snow-container" aria-hidden="true">
            <div class="snow-layer"></div>
          </div>
          <div class="animation-container sleet-container" aria-hidden="true">
            <div class="sleet-layer"></div>
          </div>
          <div class="animation-container wind-container" aria-hidden="true">
            <div class="wind-layer"></div>
          </div>
          <div class="animation-container lightning-container" aria-hidden="true">
            <div class="lightning"></div>
          </div>
          <div class="animation-container clouds-container" aria-hidden="true">
            <div class="clouds-layer"></div>
          </div>
          <div class="animation-container fog-container" aria-hidden="true"></div>
          <div class="animation-container stars-container" aria-hidden="true"></div>
          <div class="animation-container sun-container" aria-hidden="true"></div>
        </div>
      </ha-card>
      
      <style>
        ${getMainCardStyles()}
      </style>
    `;

        // The DOM was replaced: rebind the dev panel and restore sky state.
        this.attachEventListeners();
        this.applySkyPhase();
        this.applySizeState();
        this.applySpill();
        this.syncForecastFeed();
        this.mountExtras();
    }

    /** The location line: the place, led by the clock's slot with show_clock (unless the time is the hero) and the date's with show_date */
    private locationHtml(compact: boolean, location: string | undefined): string {
        if (compact) return '';
        const place = this.config?.show_location !== false && location ? `<span class="awc-place">${escapeHtml(location)}</span>` : '';
        const clock = this.config?.show_clock && !this.heroClock() ? '<span class="awc-clock"></span>' : '';
        const date = this.config?.show_date ? '<span class="awc-date"></span>' : '';
        return place || clock || date ? `<div class="location">${clock}${date}${place}</div>` : '';
    }

    /** The hero's time as the forecast bundle's clock writes it: "07:05", "7:05" and a smaller "AM" */
    private heroTime(): string {
        const { time, period } = clockParts(cardDate(), this._hass);
        return period ? `${escapeHtml(time)}<span class="awc-ampm">${escapeHtml(period)}</span>` : escapeHtml(time.replace(/^(\d)(\D)/, '0$1$2'));
    }

    /**
     * Let spilled weather escape ha-card (or keep it clipped). The card's CSS
     * covers the usual case; the inline style and shadow-root rule cover HA
     * versions and themes where ha-card's :host clips with !important.
     */
    private applySpill(): void {
        const haCard = this.querySelector('ha-card') as HTMLElement | null;
        if (!haCard) return;
        const overflow = this.config?.spill_particles !== false ? 'visible' : 'hidden';
        haCard.style.setProperty('overflow', overflow, 'important');

        const injectShadowStyle = () => {
            const root = haCard.shadowRoot;
            if (!root) return;
            let style = root.querySelector('#awc-overflow') as HTMLStyleElement | null;
            if (!style) {
                style = document.createElement('style');
                style.id = 'awc-overflow';
                root.appendChild(style);
            }
            style.textContent = `:host { overflow: ${overflow} !important; }`;
        };
        injectShadowStyle();
        if (!haCard.shadowRoot && typeof customElements !== 'undefined') {
            customElements.whenDefined('ha-card').then(() => requestAnimationFrame(injectShadowStyle));
        }
    }

    /**
     * Change condition without rebuilding the card: fade the old weather out
     * (CSS, .condition-out), then re-initialize, which swaps the condition
     * class (the sky cross-fades through its registered colors) and starts
     * the new weather, whose layers fade back in.
     */
    private transitionCondition(): void {
        const card = this.querySelector('.animated-weather-card') as HTMLElement | null;
        if (!card || card.classList.contains('loading')) {
            this.initializeAnimations();
            return;
        }
        card.classList.add('condition-out');
        if (this.conditionChangeTimeout) clearTimeout(this.conditionChangeTimeout);
        this.conditionChangeTimeout = setTimeout(() => {
            this.conditionChangeTimeout = undefined;
            if (this.isConnected) this.initializeAnimations();
        }, CONDITION_FADE_OUT_MS);
    }

    /** Secondary hero line: "Feels like 24°  Indoors 22° · 45%". */
    /** Compact's second line: where, and what it feels like ("Lisbon · Feels like 21°"). */
    /**
     * The note sits under the conditions on the full card; the one-line
     * strip has no room. Dev mode shows sample weather, which a real note
     * wouldn't be about. The forecast card hides the card's own text, and the
     * nightstand draws its own lines, so neither shows a note nor asks the AI
     * for one.
     */
    private noteEnabled(): boolean {
        if (this.backgroundOnly()) return false;
        return !!(this.config?.note_entity || this.config?.show_note) && !this.config.compact && this.surface !== 'forecast'
            && this.config.layout !== 'nightstand';
    }

    /**
     * Writing its own note (show_note, no note_entity): the writer is a
     * separate bundle (animated-weather-card-note.js), fetched the first
     * time a card needs it.
     */
    private mountNoteWriter(): void {
        if (!this.noteEnabled() || this.config?.note_entity || !this.isConnected) {
            this.noteWriter?.stop();
            this.noteWriter = undefined;
            return;
        }
        const Writer = window.AnimatedWeatherCardNote;
        if (Writer) {
            this.noteWriter ??= new Writer(this);
            this.noteWriter.start();
            return;
        }
        loadSiblingBundle('animated-weather-card-note', () => !!window.AnimatedWeatherCardNote)
            .then(() => {
                if (this.isConnected) this.mountNoteWriter();
            })
            .catch((err: Error) => console.warn(`Animated Weather Card: ${err.message}`));
    }

    /** Shown on screen: the tab visible and the card in view (NoteHost) */
    get noteVisible(): boolean {
        return !this.tabHidden && !this.offscreen;
    }

    /** The writer's note, or none (NoteHost) */
    showNote(note: WeatherNote | null): void {
        this.writtenNote = note;
        this.updateNote();
    }

    /** A new note is on its way, or not any more (NoteHost) */
    noteWriting(stage: NoteStage | false): void {
        if (this.noteComing === stage) return;
        this.noteComing = stage;
        this.updateNote();
    }

    /**
     * The note to show now, or null: none set, or stale. A note with a
     * `generated_at` is true for `note_max_age` minutes; a timer re-reads
     * it then, so it leaves the card even if nothing else updates.
     */
    private currentNote(): WeatherNote | null {
        clearTimeout(this.noteExpiryTimer);
        this.noteExpiryTimer = undefined;
        if (!this.config) return null;
        const note = this.config.note_entity ? readNote(this._hass, this.config) : this.writtenNote;
        const expires = note ? noteExpiresAt(note, this.config) : null;
        if (!note || expires === null) return note;
        const left = expires - cardNow();
        if (left <= 0) return null;
        // setTimeout's ceiling is ~24.8 days; a later expiry is re-read on the next update
        if (left < 2 ** 31 - 1) this.noteExpiryTimer = setTimeout(() => this.updateNote(), left + 50);
        return note;
    }

    /**
     * Both lengths are in the markup; the height step shows the one that
     * fits (see the note rules in card.ts). Plain text, never HTML.
     */
    private noteHtml(note: WeatherNote | null): string {
        return `<p class="weather-note"${note ? '' : ' hidden'}><span class="note-long">${escapeHtml(note?.note ?? '')}</span><span class="note-short">${escapeHtml(note?.line ?? '')}</span>`
            + '<span class="note-status" aria-hidden="true"><span class="note-dots"><i></i><i></i><i></i></span><span class="note-phrase"></span></span></p>';
    }

    /** A changed note fades through like the hero; one that appears or goes just shows or hides. */
    private updateNote(): void {
        const el = this.querySelector('.weather-note') as HTMLElement | null;
        if (!el) return;
        const long = el.querySelector('.note-long') as HTMLElement | null;
        const short = el.querySelector('.note-short') as HTMLElement | null;

        // While a new one is written: a status in the note's place, saying
        // what's really happening, the size of the note it stands for
        const placeholder = el.dataset.writing !== undefined;
        if (this.noteComing && !this.config?.note_entity) {
            this.noteTyping?.finish();
            const phrase = el.querySelector('.note-phrase') as HTMLElement | null;
            const status = localizeString(this._hass, this.noteComing === 'forecast' ? 'note_reading' : 'note_writing');
            if (!placeholder || el.hidden) {
                if (phrase) phrase.textContent = status;
                el.dataset.writing = '';
                el.setAttribute('aria-busy', 'true');
                el.hidden = false;
                this.applySizeState();
            } else {
                this.fadeThrough(phrase, status);
            }
            return;
        }
        if (placeholder) {
            delete el.dataset.writing;
            el.removeAttribute('aria-busy');
        }

        const note = this.currentNote();
        if (!note) {
            this.noteTyping?.finish();
            if (!el.hidden || placeholder) {
                el.hidden = true;
                this.applySizeState();
            }
            return;
        }
        if (el.hidden || placeholder) {
            this.noteTyping?.finish();
            if (long) long.textContent = note.note;
            if (short) short.textContent = note.line;
            el.hidden = false;
            // Fit with the whole text in place first: typing only uncovers it
            this.applySizeState();
            if (placeholder) this.typeIn(el);
            return;
        }
        // Still typing this note: let it finish. A different one takes over.
        if (this.noteTyping) {
            if (this.noteTyping.text === note.note + note.line) return;
            this.noteTyping.finish();
        }
        // A note that wraps differently can change the layout: fit again once it's in
        const refit = () => this.applySizeState();
        this.fadeThrough(long, note.note, refit);
        this.fadeThrough(short, note.line, refit);
    }

    /**
     * The degree sign, and with temperature_unit set, the unit's letter beside it: a card in a unit of its own says
     * which, since another card on the page may be in the other
     */
    /**
     * temperature_unit: both. The other unit's figure, "70°F", leading the condition's line (after the temperature
     * there, with the time as the big value): beside the big temperature it would run into the sun's light on a
     * narrow card. The strip has it on its quiet line
     */
    private otherHtml(): string {
        if (temperatureChoice(this.config?.temperature_unit) !== 'both' || this.config?.compact) return '';
        return `<span class="awc-temp-lead awc-other">${escapeHtml(this.otherTemperature())}</span>`;
    }

    private degreeHtml(): string {
        const named = temperatureChoice(this.config?.temperature_unit);
        return `<span class="degree">°${named ? `<span class="awc-unit">${this.fahrenheit() ? 'F' : 'C'}</span>` : ''}</span>`;
    }

    /** The card's temperatures are in °F, as it reads them */
    private fahrenheit(): boolean {
        const entity = this.config?.entity ? this._hass?.states[this.config.entity] : undefined;
        return /F/.test(String(entity?.attributes?.temperature_unit ?? this._hass?.config?.unit_system?.temperature ?? ''));
    }

    /** temperature_unit: both. The temperature in the other unit, "70°F" beside a card in °C; nothing otherwise */
    private otherTemperature(): string {
        const hass = this._hass;
        const entity = this.config?.entity ? hass?.states[this.config.entity] : undefined;
        if (!hass || !entity || temperatureChoice(this.config?.temperature_unit) !== 'both') return '';
        const sensor = this.config?.outdoor_sensor_entity ? hass.states[this.config.outdoor_sensor_entity] : undefined;
        const own = sensor ? parseFloat(sensor.state) : NaN;
        const value = isFinite(own) ? own : Number(entity.attributes.temperature);
        if (!isFinite(value) || entity.attributes.temperature == null) return '';
        // From the unit the big value is in: the sensor's own, else the card's
        const from = String((isFinite(own) ? sensor?.attributes?.unit_of_measurement : undefined) ?? (this.fahrenheit() ? '°F' : '°C'));
        const to = /F/.test(from) ? '°C' : '°F';
        const decimals = temperatureDecimals(this.config ?? {});
        const converted = convertTemperature(value, from, to);
        return `${formatLocalizedNumber(decimals ? converted : Math.round(converted), hass, decimals)}${to}`;
    }

    private compactMeta(location: string | undefined, feelsLike: string | null | undefined): string {
        return [
            this.config?.show_location !== false ? location : '',
            this.config?.compact ? this.otherTemperature() : '',
            feelsLike ? `${localizeString(this._hass, 'feels_like')} ${feelsLike}` : '',
        ].filter(Boolean).join(' · ');
    }

    /**
     * What introduces the indoor reading (indoor_style): the word, in the
     * dashboard's language (default), a house-thermometer icon, or both.
     * With the icon alone the word stays for screen readers.
     */
    private indoorLead(): string {
        const style = this.config?.indoor_style;
        const word = escapeHtml(localizeString(this._hass, 'indoors'));
        const mark = icon('indoor', 'indoor-icon');
        if (style === 'icon') return `${mark}<span class="awc-visually-hidden">${word} </span>`;
        const label = `<span class="indoor-label">${word}</span>`;
        return style === 'both' ? mark + label : label;
    }

    private heroMetaHtml(feelsLike: string | null | undefined, indoorTemperature: string, indoorHumidity: string): string {
        const parts: string[] = [];
        if (feelsLike) {
            parts.push(`<span class="feels-like">${escapeHtml(localizeString(this._hass, 'feels_like'))} ${escapeHtml(feelsLike)}</span>`);
        }
        const indoor = [indoorTemperature, indoorHumidity].filter(v => v && v !== '--');
        if (this.config?.show_indoor !== false && indoor.length) {
            parts.push(`<span class="indoor-climate-inline">${this.indoorLead()}${indoor.map(v => escapeHtml(v)).join('<span class="indoor-sep">·</span>')}</span>`);
        }
        return parts.join('');
    }


    /**
     * The big temperature's decimals (temperature_decimals) in a span of their own, `.awc-dec`, which the card's CSS
     * draws smaller. Its text is written from several places as plain text (a new reading, the slide's hour, the
     * view), in both bundles, so the card watches the element and splits the text again after each; the element's
     * text stays the same, so whatever compares it still does
     */
    private watchDecimals(): void {
        this.decimals?.disconnect();
        this.decimals = undefined;
        const value = this.querySelector<HTMLElement>('.temperature > .temperature-value');
        if (!value) return;
        const split = () => {
            const node = value.firstChild;
            if (value.childNodes.length !== 1 || node?.nodeType !== Node.TEXT_NODE) return;
            // A decimal mark as the language writes it, then its digits
            const parts = /^(.*\d)([.,٫]\d+)$/.exec(node.textContent ?? '');
            if (!parts) return;
            const small = document.createElement('span');
            small.className = 'awc-dec';
            small.textContent = parts[2];
            value.replaceChildren(parts[1], small);
        };
        split();
        if (typeof MutationObserver === 'undefined') return;
        this.decimals = new MutationObserver(split);
        this.decimals.observe(value, { childList: true, characterData: true, subtree: true });
    }
    private decimals?: MutationObserver;

    attachEventListeners() {
        this.watchDecimals();
        this.mountNoteWriter();

        // A tap on the weather opens the entity's more-info dialog, as Home
        // Assistant's cards do; tap_action, hold_action and double_tap_action
        // change that.
        const info = this.querySelector('.weather-info') as HTMLElement | null;
        if (info) {
            bindActions(info, this, () => this.actionsConfig(), { forecast: () => this.openForecast() });
            syncActionTarget(info, this.actionsConfig(), 'group');
        }

        // Track this timeout so a fast disconnect/reconnect cycle doesn't queue
        // multiple un-cancellable initializers.
        if (!this.isInitializing) {
            const handle = window.setTimeout(() => this.initializeAnimations(), 100);
            this.pendingTimeouts.push(handle);
        }
    }

    setAnimationsPaused(paused: boolean) {
        this.animationsPaused = paused;
        // Rests the CSS loops too (sun breathing, star twinkles)
        this.toggleAttribute('data-paused', paused);

        if (this.animationsPaused) {
            this.animationController?.pauseAllAnimations();
            void this.planes?.pause();
            this.seasons?.pause();
            // Pause GSAP tweens scoped to this card instance — covers any
            // tween started outside the controller's per-type maps.
            pauseCardGSAPAnimations(this);
        } else {
            // If the DOM was rebuilt while paused (e.g. hass update triggered
            // render()), the existing tweens point at detached nodes and
            // resuming them would be a no-op. Do a full re-init instead.
            if (this._needsAnimationRestart) {
                this._needsAnimationRestart = false;
                this.initializeAnimations();
            } else {
                this.animationController?.resumeAllAnimations();
                void this.planes?.resume();
                resumeCardGSAPAnimations(this);
                this.seasons?.resume();
                this.flyHeldPlanes();
            }
        }
    }

    // Get weather engine settings with defaults
    getWeatherSettings(realWindSpeed?: number) {
        if (!this.config) {
            throw new Error('getWeatherSettings called before setConfig');
        }
        return getWeatherSettings(this.config, realWindSpeed);
    }

    initializeAnimations() {
        // Prevent multiple rapid initializations
        if (this.isInitializing) return;
        this.isInitializing = true;

        // Increment generation — any deferred callback from an older generation is stale
        const generation = ++this._animationGeneration;

        try {
            if (!this.config) return;
            const config = this.config;
            const card = this.querySelector('.animated-weather-card') as HTMLElement;
            if (!card) {
                return;
            }
            this.clearAnimations();

            if (!this.hass || !config.entity) return;
            const entity = this.hass.states[config.entity];
            if (!entity) return;
            const weatherClass = this.weatherClassNow()!;
            const themeClass = (config.color_palette || 'default') === 'theme' ? 'theme-colors' : '';
            // First paint: show the condition without transitions, then enable
            // them two frames later, so the card doesn't fade in from a
            // default sky. Every later change (condition, dusk → night) swaps
            // the class with transitions on, so the sky cross-fades.
            // The view has no skeleton, so no `loading`: its first paint is the render's own no-transitions
            const firstPaint = card.classList.contains('loading') || card.classList.contains('no-transitions');
            const applyCardClass = (...extra: string[]) => {
                card.className = ['animated-weather-card', weatherClass, ...extra, themeClass,
                    firstPaint ? 'no-transitions' : 'transitions-enabled'].filter(Boolean).join(' ');
                if (!firstPaint) return;
                requestAnimationFrame(() => requestAnimationFrame(() => {
                    card.classList.remove('no-transitions');
                    card.classList.add('transitions-enabled');
                }));
            };

            // animate: false and OS-level reduced motion get a still sky: the
            // condition's colors and light, no weather motion. The CSS
            // @media block also hides the animation layers. The forecast card
            // without weather_effects is that sky too, but its slide still
            // moves as it always does (host.still() is untouched).
            const reducedMotion = typeof window !== 'undefined'
                && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            if (config.animate === false || reducedMotion || !this.weatherShown()) {
                // A still clear night keeps its moon and stars, as a still day keeps its sun: the same night, with no
                // twinkle and no fade. Not on the forecast card, which has none of its own
                const night = weatherClass === 'clear-night' && this.surface !== 'forecast';
                applyCardClass(config.animate === false ? 'static' : '', night ? 'individual-stars-active' : '');
                const layer = card.querySelector('.animation-layer');
                if (night && layer) drawNight(layer, starCount(getWeatherSettings(config).cloudCount, card.clientWidth), { moon: true, still: true, words: wordBoxes(card), share: this.enginePicture()?.stars ?? 1 });
                this.currentWeatherClass = weatherClass;
                this.syncSeasons();
                return;
            }

            // Cancel any pending deferred initialization from a previous call
            if (this.animationInitTimeout) {
                clearTimeout(this.animationInitTimeout);
                this.animationInitTimeout = undefined;
            }

            // Defer weather class + animations together to prevent sun flash
            this.animationInitTimeout = setTimeout(() => {
                this.animationInitTimeout = undefined;
                // Guard: skip if card was disconnected, re-initialized, or superseded
                if (!this.isConnected) return;
                if (generation !== this._animationGeneration) return;

                applyCardClass();

                // If paused, update the card appearance but don't start animations.
                // Mark that we need a full re-init on resume since render() rebuilt the DOM.
                if (this.animationsPaused) {
                    this.currentWeatherClass = weatherClass;
                    this._needsAnimationRestart = true;
                    return;
                }

                if (this.animationController) {
                    this.animationController.setWindSpeed(this.currentWindSpeedValue);
                    // The new weather starts at its own amounts
                    this.syncEngine();
                    this.animationController.applyWeatherCondition(weatherClass);
                }
                this.startPlanes();
                this.syncSeasons();
            }, config.dev_mode ? 50 : this.surface === 'view' ? 0 : 200);
        } finally {
            this.isInitializing = false;
        }
    }

    clearAnimations() {
        this.animationController?.stopAllAnimations();
        this.stopPlanes();
        // The lights and the settled snow stay through a new condition; update() follows once the weather has started
        this.seasons?.land();

        // Kill GSAP tweens scoped to this card instance — defensive sweep for
        // tweens started outside the controller's per-type tracking.
        killCardGSAPAnimations(this);

        // Clear deferred initialization timeout
        if (this.animationInitTimeout) {
            clearTimeout(this.animationInitTimeout);
            this.animationInitTimeout = undefined;
        }

        // Clear particle elements
        const layers = this.querySelectorAll('.rain-layer, .snow-layer, .sleet-layer, .wind-layer');
        layers.forEach(layer => {
            layer.innerHTML = '';
        });

        const card = this.querySelector('.animated-weather-card') as HTMLElement;

        // Clear GSAP clouds (their own layer), stars and moon
        const animationLayer = this.querySelector('.animation-layer');
        if (animationLayer) {
            removeClouds(this);
            
            // Clear stars and moon
            const gsapStars = animationLayer.querySelectorAll('.stars-field, .star-gsap, .moon-gsap');
            gsapStars.forEach(star => {
                if (star.parentNode) {
                    star.parentNode.removeChild(star);
                }
            });

            // Clear planes whose tweens were just killed mid-flight
            animationLayer.querySelectorAll('.plane-gsap').forEach(plane => plane.remove());
        }
        
        // Clear fog layers and snow accumulation synchronously
        if (card) {
            clearFogLayers(card);
            clearSnowAccumulation(card);
        }

        // Remove lightning flash class and any pending lightning
        const lightning = this.querySelector('.lightning');
        if (lightning) {
            lightning.classList.remove('flash');
            lightning.innerHTML = '';
        }

        // Clear any pending timeouts that might trigger effects
        clearPendingTimeouts(this.pendingTimeouts);
    }


    set hass(hass: HomeAssistant) {
        hass = unitsBase(hass);
        this.homeHass = devBase(hass);
        hass = this.see(hass);
        const oldHass = this._hass;
        this._hass = hass;

        if (this.config) {
            // Flights are independent of the weather entity, so check them
            // before any of the weather-specific early returns below.
            this.handleFlightUpdates();
            // The aurora follows its sensor
            const aurora = this.config.aurora_entity;
            if (aurora && oldHass && oldHass.states[aurora]?.state !== hass.states[aurora]?.state) this.syncSeasons();
            this.noteWriter?.hassChanged();
            this.syncForecastFeed();
            this.syncEngineHours();
            this.extras?.update();

            if (!oldHass) {
                // First time — full render
                this.render();
                this.initializeAnimations();
                return;
            }

            // A new language or clock format rebuilds the labels (a profile change, rare)
            if (localeKey(oldHass) !== localeKey(hass)) {
                this.render();
                this.initializeAnimations();
                return;
            }

            if (!this.config.entity) return;

            const oldEntity = oldHass.states[this.config.entity];
            const newEntity = hass.states[this.config.entity];

            // Entity appeared or disappeared: rebuild.
            if (!oldEntity || !newEntity) {
                this.render();
                this.initializeAnimations();
                return;
            }

            // The condition changed: the text updates in place, the old
            // weather fades out, and the sky cross-fades to the new one.
            if (oldEntity.state !== newEntity.state) {
                this._updateDataInPlace();
                this.transitionCondition();
                return;
            }

            // Data-only changes: update text values in-place without touching DOM structure or animations
            let dataChanged = false;

            // Compare the attributes as they are: what's shown can carry a
            // decimal (a temperature, inHg), and the update only touches text
            // that changed. A sentinel for missing attributes keeps a real 0
            // (calm wind, 0% humidity) from reading as "unchanged".
            const project = (v: unknown): string => v == null ? '__missing__' : String(v);
            const attrs = ['temperature', 'apparent_temperature', 'humidity', 'wind_speed', 'pressure', 'wind_bearing', 'uv_index', 'friendly_name', 'dew_point', 'visibility', 'cloud_coverage', 'wind_gust_speed'] as const;
            for (const a of attrs) {
                if (project(oldEntity.attributes[a]) !== project(newEntity.attributes[a])) {
                    dataChanged = true;
                    break;
                }
            }

            // A new note, in either length: the entity's state object is
            // replaced whenever its state or an attribute changes
            if (this.config.note_entity && oldHass.states[this.config.note_entity] !== hass.states[this.config.note_entity]) {
                dataChanged = true;
            }

            // The hero's sensors and every entity the readings read, by state and unit
            if (!dataChanged) {
                const sensorEntities = [
                    this.config.outdoor_sensor_entity,
                    this.config.feels_like_entity,
                    this.config.indoor_temperature_entity,
                    this.config.indoor_humidity_entity,
                    this.config.sun_entity,
                    ...readingEntities(this.readingList),
                ];
                for (const entityId of sensorEntities) {
                    if (!entityId) continue;
                    const a = oldHass.states[entityId], b = hass.states[entityId];
                    if (a?.state !== b?.state || a?.attributes?.unit_of_measurement !== b?.attributes?.unit_of_measurement) {
                        dataChanged = true;
                        break;
                    }
                }
            }

            if (dataChanged) {
                this._updateDataInPlace();
            } else {
                // The sky follows the sun even when no weather value changed.
                const sunId = this.config.sun_entity || 'sun.sun';
                if (oldHass.states[sunId] !== hass.states[sunId]) this.applySkyPhase();
            }
        }
    }

    /** Update only the text values in existing DOM elements — no innerHTML rebuild, no animation restart */
    private _updateDataInPlace(): void {
        if (!this.config || !this._hass) return;

        let weatherData;
        try {
            weatherData = processWeatherData(this._hass, this.config);
        } catch (_) {
            return; // Don't blow up the card for a data-only update
        }

        const { temperature, weatherCondition, windSpeedValue, pressureValue, feelsLike, indoorTemperature, indoorHumidity } = weatherData;
        this.currentWindSpeedValue = windSpeedValue;
        // While the card shows another hour, the hour's text stays; it's read again when the card comes home
        const away = !!this.extras?.away();
        const entityState = this.config.entity ? this._hass?.states[this.config.entity]?.state : undefined;
        const condition = (entityState && this.extras?.conditionText(entityState)) || weatherCondition;

        // The temperature and condition fade through to a new value; the
        // metric values just swap, so the quiet tier stays quiet.
        const setText = (el: Element | null, value: string) => {
            if (el && el.textContent !== value) el.textContent = value;
        };
        setText(this.querySelector('.awc-other'), this.otherTemperature());

        if (!away) {
            this.fadeThrough(this.querySelector('.temperature-value'), temperature);
            this.fadeThrough(this.querySelector('.weather-desc'), condition);
        }
        // The readings, each in place (their arrows survive), unless the card shows another hour
        const trend = this.updatePressureTrend(pressureValue);
        if (!away) this.updateRow(trend);

        const compactMeta = this.querySelector('.compact-meta .awc-meta-text');
        if (compactMeta) setText(compactMeta, this.compactMeta(weatherData.location, feelsLike));
        // A renamed entity, or a name set later, reaches the location line too
        setText(this.querySelector('.location .awc-place'), weatherData.location);

        // The line under the condition: the forecast's turning line leads it, the rest follows
        const heroMeta = this.querySelector('.hero-meta');
        if (heroMeta) {
            const html = this.heroMetaHtml(feelsLike, indoorTemperature, indoorHumidity);
            const line = heroMeta.querySelector('.awc-line');
            const rest = Array.from(heroMeta.children).filter(c => c !== line).map(c => c.outerHTML).join('');
            if (rest !== html) {
                heroMeta.innerHTML = html;
                if (line) heroMeta.prepend(line);
            }
        }

        this.updateNote();

        this.applySkyPhase();
        this.applySizeState();

        // Update wind speed for animation controller
        if (this.animationController) {
            this.animationController.setWindSpeed(windSpeedValue);
        }
        // And how much rain, cloud, fog and wind there is, in auto mode
        this.syncEngine();
    }

    /** One reading as the row draws it: its icon and label (as the card shows them), its value, and its arrow */
    private rowItem(r: Reading, i: number, v: ReadingView, trend: 'rising' | 'falling' | null): string {
        const showIcons = this.config?.show_attribute_icons !== false;
        const showLabels = this.config?.show_attribute_labels !== false;
        const label = (showIcons || showLabels)
            ? `<div class="attribute-label">${showIcons ? icon(v.icon, 'attribute-icon') : ''}${showLabels ? `<span>${escapeHtml(v.label)}</span>` : ''}</div>`
            : '';
        const arrow = r.type === 'wind' && typeof v.bearing === 'number'
            ? `<ha-icon class="wind-bearing-arrow" icon="mdi:navigation" style="transform: rotate(${v.bearing + 180}deg);" aria-label="${windArrowLabel(v.bearing)}"></ha-icon>`
            : r.type === 'pressure' && trend
                ? `<ha-icon class="pressure-trend ${trend}" icon="${pressureTrendIcon(trend)}" aria-label="Pressure ${trend}"></ha-icon>`
                : '';
        const level = v.level ? ` data-level="${escapeHtml(v.level)}"` : '';
        return `<div class="attribute" data-kind="${r.type}" data-i="${i}"${level}>${label}<div class="attribute-value"><span class="attribute-text">${v.html}</span>${arrow}</div></div>`;
    }

    /** The rows the card's row shows now: the list's, less the sun's while there's no sun to tell of */
    private shownReadings(): Array<{ r: Reading; i: number; v: ReadingView }> {
        if (!this.config) return [];
        return rowReadings(this.readingList)
            .map(({ r, i }) => ({ r, i, v: readingView(this._hass, this.config!, r) }))
            // The sun's row waits for a time to tell
            .filter(({ r, v }) => r.type !== 'sun' || v.html.replace(/<[^>]*>/g, '') !== '--');
    }

    /** The readings' row, or none with show_attributes off or on the compact strip, whose one line has no room */
    private rowHtml(trend: 'rising' | 'falling' | null): string {
        if (!this.config || this.config.show_attributes === false) return '';
        const showLabels = this.config.show_attribute_labels !== false;
        return `
              <div class="weather-attributes${showLabels ? '' : ' values-only'}">${this.shownReadings().map(({ r, i, v }) => this.rowItem(r, i, v, trend)).join('')}</div>`;
    }

    /** A new list, or new labels or icons: the row alone is drawn again, and the weather goes on */
    private redrawRow(): void {
        const info = this.querySelector('.animated-weather-card .weather-info');
        if (!info || this.config?.compact || this.backgroundOnly()) return;
        const old = info.querySelector(':scope > .weather-attributes');
        const html = this.rowHtml(this._pressureTrend ?? null).trim();
        if (old && html) {
            // Only the readings: the slide's rail and slider may live in the row where the hours have given way
            const fresh = document.createRange().createContextualFragment(html).firstElementChild as HTMLElement;
            old.querySelectorAll(':scope > .attribute').forEach(e => e.remove());
            old.prepend(...Array.from(fresh.querySelectorAll(':scope > .attribute')));
            old.classList.toggle('values-only', fresh.classList.contains('values-only'));
        } else if (old) {
            old.remove();
        } else if (html) {
            const sec = info.querySelector(':scope > .fc-section');
            if (sec) sec.insertAdjacentHTML('beforebegin', html); else info.insertAdjacentHTML('beforeend', html);
        }
        this.applySizeState();
    }

    /** Each row in place: its value, its label and icon (the sun's turn at sunrise and sunset), its level, its arrow */
    private updateRow(trend: 'rising' | 'falling' | null): void {
        const row = this.querySelector('.weather-attributes');
        if (!row || !this.config) return;
        const shown = this.shownReadings();
        // A row that came or went (the sun's, once it has a time): drawn again
        const ids = [...row.querySelectorAll<HTMLElement>(':scope > .attribute')].map(e => e.dataset.i).join();
        if (ids !== shown.map(s => String(s.i)).join()) { this.redrawRow(); return; }
        for (const { r, i, v } of shown) {
            const el = row.querySelector<HTMLElement>(`:scope > .attribute[data-i="${i}"]`);
            if (!el) continue;
            const text = el.querySelector('.attribute-text');
            if (text && text.innerHTML !== v.html) text.innerHTML = v.html;
            const label = el.querySelector('.attribute-label > span');
            if (label && label.textContent !== v.label) label.textContent = v.label;
            setIcon(el.querySelector('.attribute-icon'), v.icon);
            if (v.level) el.dataset.level = v.level; else delete el.dataset.level;
            if (r.type === 'wind') this.syncValueIcon(el, 'wind-bearing-arrow', typeof v.bearing === 'number' ? {
                icon: 'mdi:navigation', transform: `rotate(${v.bearing + 180}deg)`, label: windArrowLabel(v.bearing),
            } : null);
            if (r.type === 'pressure') this.syncValueIcon(el, 'pressure-trend', trend ? {
                icon: pressureTrendIcon(trend), label: `Pressure ${trend}`, className: trend,
            } : null);
        }
    }

    /**
     * Rising or falling pressure, against the last reading that moved it by
     * 0.5 or more: small steps add up, and the arrow stays until the
     * pressure moves again rather than vanishing on unrelated updates.
     */
    private updatePressureTrend(value: number | null | undefined): 'rising' | 'falling' | null {
        if (typeof value !== 'number') return this._pressureTrend ?? null;
        if (typeof this._lastPressureValue !== 'number') {
            this._lastPressureValue = value;
        } else if (Math.abs(value - this._lastPressureValue) >= 0.5) {
            this._pressureTrend = value > this._lastPressureValue ? 'rising' : 'falling';
            this._lastPressureValue = value;
        }
        return this._pressureTrend ?? null;
    }

    /**
     * Keep a metric's arrow (wind direction, pressure trend) in step with the
     * data: turn or retitle it in place, add it, or remove it.
     */
    private syncValueIcon(row: Element, cls: string,
                          want: { icon: string; label: string; transform?: string; className?: string } | null): void {
        const value = row.querySelector('.attribute-value');
        if (!value) return;
        let icon = value.querySelector(`.${cls}`) as HTMLElement | null;
        if (!want) {
            icon?.remove();
            return;
        }
        if (!icon) {
            icon = document.createElement('ha-icon');
            value.appendChild(icon);
        }
        icon.className = [cls, want.className].filter(Boolean).join(' ');
        if (icon.getAttribute('icon') !== want.icon) icon.setAttribute('icon', want.icon);
        icon.setAttribute('aria-label', want.label);
        icon.style.transform = want.transform ?? '';
    }

    /**
     * A hero value fades through to its new text: out quickly, swap, then in
     * with a small rise. Updates that arrive mid-fade land on the latest value.
     */
    /**
     * A written note types itself in, the way a chatbot's answer arrives.
     * The whole text stays laid out from the first frame, the part still to
     * come transparent rather than missing, so the lines break where they
     * will end up and the fit, already made, never moves. Screen readers get
     * all of it at once. With reduced motion, or animate: false, it's simply
     * there.
     */
    private typeIn(el: HTMLElement): void {
        this.noteTyping?.finish();
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || this.config?.animate === false) return;
        const spans = Array.from(el.querySelectorAll<HTMLElement>('.note-long, .note-short')).map(span => {
            const text = span.textContent ?? '';
            const typed = document.createElement('span');
            typed.className = 'note-typed';
            const rest = document.createElement('span');
            rest.className = 'note-untyped';
            rest.textContent = text;
            span.replaceChildren(typed, rest);
            return { span, text, typed, rest };
        });
        const longest = Math.max(0, ...spans.map(s => s.text.length));
        const duration = Math.min(NOTE_TYPE_MAX_MS, Math.max(NOTE_TYPE_MIN_MS, longest * NOTE_TYPE_MS_PER_CHAR));
        const frame = window.requestAnimationFrame?.bind(window) ?? ((step: FrameRequestCallback) => window.setTimeout(() => step(Date.now()), 16));
        const cancel = window.cancelAnimationFrame?.bind(window) ?? window.clearTimeout.bind(window);
        const start = Date.now();
        let handle = 0;
        const typing = {
            text: spans.map(s => s.text).join(''),
            finish: () => {
                cancel(handle);
                for (const s of spans) s.span.textContent = s.text;
                if (this.noteTyping === typing) this.noteTyping = undefined;
            },
        };
        const step = () => {
            const progress = Math.min(1, (Date.now() - start) / duration);
            for (const s of spans) {
                const shown = Math.round(progress * s.text.length);
                s.typed.textContent = s.text.slice(0, shown);
                s.rest.textContent = s.text.slice(shown);
            }
            if (progress < 1) handle = frame(step);
            else typing.finish();
        };
        this.noteTyping = typing;
        handle = frame(step);
    }

    private fadeThrough(el: HTMLElement | null, value: string, onSwap?: () => void): void {
        if (!el) return;
        const pending = this.heroTextPending.get(el);
        if ((pending ?? el.textContent) === value) return;
        const reducedMotion = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (typeof el.animate !== 'function' || reducedMotion) {
            el.textContent = value;
            onSwap?.();
            return;
        }
        this.heroTextPending.set(el, value);
        if (pending !== undefined) return; // the running fade picks it up

        const settle = () => {
            const latest = this.heroTextPending.get(el);
            this.heroTextPending.delete(el);
            if (latest !== undefined) el.textContent = latest;
            onSwap?.();
        };
        const out = el.animate([{ opacity: 1 }, { opacity: 0 }],
            { duration: HERO_FADE_OUT_MS, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'forwards' });
        out.onfinish = () => {
            settle();
            el.animate([{ opacity: 0, transform: 'translateY(0.12em)' }, { opacity: 1, transform: 'none' }],
                { duration: HERO_FADE_IN_MS, easing: 'cubic-bezier(0.25, 1, 0.5, 1)' });
            out.cancel();
        };
        // Cancelled from outside (a re-render): still show the newest value
        out.oncancel = settle;
    }

    get hass(): HomeAssistant | undefined {
        return this._hass;
    }

    /**
     * Start the plane overlay when a flights sensor is configured, or the dev
     * card has flown a plane over the card. Called at the end of initializeAnimations,
     * which already returns early for `animate: false` and reduced motion.
     * The overlay is a separate bundle (animated-weather-card-planes.js),
     * fetched the first time a card needs it; arrivals before then are
     * skipped, as they are while paused.
     */
    private startPlanes(): void {
        if (!this.config || this.planes) return;
        if (!this.config.flights_entity && !this.devPlanes) return;
        this.planesWanted = true;

        const Planes = window.AnimatedWeatherCardPlanes;
        if (!Planes) {
            loadSiblingBundle('animated-weather-card-planes', () => !!window.AnimatedWeatherCardPlanes)
                .then(() => {
                    if (this.planesWanted && this.isConnected) this.startPlanes();
                })
                .catch((err: Error) => console.warn(`Animated Weather Card: ${err.message}`));
            return;
        }
        const planes = new Planes(this, { intensity: 1, scale: 1, devMode: !!this.config.dev_mode }, this.config);
        this.planes = planes;
        planes.start()
            .then(() => {
                if (this.animationsPaused) void planes.pause();
                else if (this.planes === planes) {
                    this.flyHeldPlanes();
                    const asked = this.askedPlanes;
                    this.askedPlanes = undefined;
                    if (asked) this.flyPlanes(asked);
                }
            })
            .catch((err) => {
                console.error('Failed to start plane fly-overs:', err);
                if (this.planes === planes) this.planes = undefined;
            });
    }

    /**
     * The season's effects, on the weather card: with `seasonal` on, the calendar where the card is says which
     * season runs, and the seasons bundle (animated-weather-card-seasons.js) is fetched the first time one does.
     * The forecast card strings the season's lights and nothing else (LIGHT_SEASONS, seasonConfig); the view has none.
     * Called when the weather starts, each minute after, and when the dev card moves the clock.
     */
    private syncSeasons(): void {
        this.syncLeaves();
        const mode = this.surface === 'view' ? 'off' : seasonalOf(this.seasonConfig()?.seasonal);
        // The aurora is its sensor's to turn on, with or without the seasons
        const watched = this.surface === 'card' && (!!this.config?.aurora_entity || devSeason(this.config) === 'aurora');
        if ((mode === 'off' && !watched) || !this.isConnected) { this.stopSeasons(); return; }
        this.seasonTimer ??= setInterval(() => this.syncSeasons(), 60_000);
        const date = this.seasonDate();
        const place = this.seasonPlace();
        const on: SeasonEffect[] = seasonsOn(mode, date, place).filter(s => this.surface === 'card' || LIGHT_SEASONS.includes(s));
        if (watched && this.auroraStrength() > 0) on.push('aurora');
        if (!on.length) { this.seasons?.update([]); return; }
        const views = window.AnimatedWeatherCardSeasons;
        if (!views) {
            if (this.seasonsMissing) return;
            loadSiblingBundle('animated-weather-card-seasons', () => !!window.AnimatedWeatherCardSeasons)
                .then(() => { if (this.seasonTimer) this.syncSeasons(); })
                .catch((err: Error) => {
                    this.seasonsMissing = true;
                    console.warn(`Animated Weather Card: ${err.message}`);
                });
            return;
        }
        this.seasons ??= views.attach({
            element: this,
            config: () => this.seasonConfig(),
            date: () => this.seasonDate(),
            night: () => this.isNightForPlanes(),
            still: () => this.config?.animate === false || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
            paused: () => this.animationsPaused,
            wind: () => this.currentWindSpeedValue,
            celsius: () => this.seasonCelsius(),
            aurora: () => this.auroraStrength(),
            darkHours: () => this.seasonDarkHours(),
        });
        this.seasons.update(on);
    }

    /**
     * The wind's leaves follow the year, on every card, as the leaves outside do: amber in autumn, blossom in spring,
     * by the hemisphere. The wind reads it at each leaf (data-leaves), so nothing restarts
     */
    private syncLeaves(): void {
        const card = this.querySelector<HTMLElement>('.animated-weather-card');
        if (!card) return;
        const leaves = leafSeason(this.seasonDate(), this.seasonPlace().south);
        if (leaves) card.dataset.leaves = leaves;
        else delete card.dataset.leaves;
    }

    /**
     * Where the card is, for the seasons that depend on it. A card for another place has that place's hemisphere,
     * and no country unless its own `country` says which: coordinates don't name one
     */
    private seasonPlace(): SeasonPlace {
        const latitude = this._hass?.config?.latitude;
        const away = this.config?.latitude !== undefined && this.config?.longitude !== undefined;
        const own = typeof this.config?.country === 'string' ? this.config.country.trim() : '';
        return { south: typeof latitude === 'number' && latitude < 0, country: own || (away ? undefined : this._hass?.config?.country) };
    }

    /** Hours since the sun set, while it's down: from the day/night cycle's sunset hour, else the sun entity's next setting, a day before it */
    private seasonDarkHours(): number | undefined {
        if (this.timeOfDayManager?.isEnabled()) {
            const date = this.seasonDate();
            return (date.hour + date.minute / 60 - (this.config?.sunset_hour || 20) + 24) % 24;
        }
        const sun = this._hass?.states[this.config?.sun_entity || 'sun.sun'];
        const next = Date.parse(sun?.attributes?.next_setting);
        if (sun?.state !== 'below_horizon' || !Number.isFinite(next)) return undefined;
        return 24 - (next - cardNow()) / 3_600_000;
    }

    /** The weather entity's temperature in °C, where it reports one */
    private seasonCelsius(): number | undefined {
        const entity = this.config?.entity ? this._hass?.states[this.config.entity] : undefined;
        const value = Number(entity?.attributes?.temperature);
        if (!entity || entity.attributes?.temperature == null || !Number.isFinite(value)) return undefined;
        const unit = String(entity.attributes.temperature_unit ?? this._hass?.config?.unit_system?.temperature ?? '');
        return unit.includes('F') ? (value - 32) * 5 / 9 : value;
    }

    /**
     * How strong the aurora is, 0 to 1, from aurora_entity: the Aurora integration's binary sensor while it's on, or
     * its percentage (nothing under 5%, full from 50%). The dev card's Aurora shows one whatever the sensor says
     */
    private auroraStrength(): number {
        if (devSeason(this.config) === 'aurora') return 0.7;
        const id = this.config?.aurora_entity;
        const state = id ? this._hass?.states[id]?.state : undefined;
        if (state === undefined) return 0;
        if (state === 'on') return 0.6;
        const percent = Number(state);
        if (state === '' || !Number.isFinite(percent) || percent < 5) return 0;
        return Math.min(1, 0.2 + (percent - 5) / 45 * 0.8);
    }

    /** The card's options as its season reads them: with the dev card's season in place of the card's own, where it shows one */
    private seasonConfig(): AnimatedWeatherCardConfig | undefined {
        const season = seasonalOf(devSeason(this.config));
        const config = season === 'off' || !this.config ? this.config : { ...this.config, seasonal: season };
        // The forecast card has the lights alone: no snow along its foot, and nothing in its sky
        return config && this.surface === 'forecast' ? { ...config, seasonal_snow: false, seasonal_flyovers: false, seasonal_sky: false } : config;
    }

    /** The dev card's button: what the season flies or fires, now */
    flySeason(): void {
        // The forecast card has the lights alone: nothing of its season flies
        if (this.surface === 'card') this.seasons?.show?.();
    }

    /** The calendar where the card is: the place's time zone, else Home Assistant's as the profile has it, else the device's */
    private seasonDate() {
        return dateParts(cardNow(), cardTimeZone(this._hass));
    }

    private stopSeasons(): void {
        clearInterval(this.seasonTimer);
        this.seasonTimer = undefined;
        this.seasons?.destroy();
        this.seasons = undefined;
    }

    private stopPlanes(): void {
        this.planesWanted = false;
        const planes = this.planes;
        if (!planes) return;
        this.planes = undefined;
        planes.destroy().catch((err) => devLog(this.config?.dev_mode, 'Error stopping plane fly-overs:', err));
    }

    /** Diff the flights sensor and fly any newly arrived planes across the card. */
    private handleFlightUpdates(): void {
        if (!this.config?.flights_entity) return;
        // HA replaces a state object only when that entity changes.
        const state = this._hass?.states[this.config.flights_entity];
        if (state && state === this.lastFlightsState) return;
        this.lastFlightsState = state;
        const first = !this.flightTracker.seeded;
        // The view that opens on tap is built ahead, hidden: the card itself flew the planes that were up, so the view
        // doesn't fly them again when it opens
        const onLoad = !!this.config.planes_on_load && this.surface !== 'view';
        const arrivals = this.flightTracker.update(readFlights(this._hass, this.config.flights_entity), onLoad);
        if (!arrivals.length) return;
        // The first look comes with the first update, before the planes bundle has loaded and often before the card
        // is seen: planes_on_load's planes wait for both, where a later arrival is simply missed
        if (first && (!this.planes || this.animationsPaused)) this.heldPlanes = new Set(arrivals.map(f => f.id));
        else this.flyPlanes(arrivals);
    }

    /** Fly the planes held from the first look that are still up, as they report now */
    private flyHeldPlanes(): void {
        const held = this.heldPlanes;
        if (!held || !this.planes || this.animationsPaused) return;
        this.heldPlanes = undefined;
        const up = (readFlights(this._hass, this.config?.flights_entity) ?? []).filter(f => !f.onGround && held.has(f.id));
        if (up.length) this.flyPlanes(up);
    }

    /**
     * The dev card flies planes over this card, its flights sensor or not: the overlay starts for them if it isn't
     * running. Not while paused, nor on a still sky, which flies nothing.
     */
    flyOver(flights: FlightInfo[]): void {
        const still = this.config?.animate === false || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !this.weatherShown();
        if (this.animationsPaused || still) return;
        if (this.planes) { this.flyPlanes(flights); return; }
        this.devPlanes = true;
        this.askedPlanes = flights;
        this.startPlanes();
    }

    /** Arrivals while paused (or before the overlay starts) are skipped, not queued. */
    flyPlanes(flights: FlightInfo[]): void {
        if (!this.planes || this.animationsPaused) return;
        // Lights need a night sky: on a theme's plain background they'd vanish
        // or glare, so there the plane stays a silhouette in the theme's colour
        this.planes.flyOver(flights, {
            night: this.config?.color_palette !== 'theme' && this.isNightForPlanes(),
            showLabels: this.config?.show_flight_labels !== false,
            labelMode: this.config?.flight_label,
            speed: this.config?.plane_speed,
            underWords: this.config?.planes_under_words === true,
        });
    }

    private isNightForPlanes(): boolean {
        const card = this.querySelector('.animated-weather-card');
        if (card?.classList.contains('clear-night')) return true;
        if (this.timeOfDayManager?.isEnabled()) {
            return this.timeOfDayManager.getCurrentState().isNighttime;
        }
        const sun = this._hass?.states[this.config?.sun_entity || 'sun.sun'];
        return sun?.state === 'below_horizon';
    }

    /**
     * For the dev card: whether this card's weather moves, and when it doesn't, the one reason that holds it, the
     * card's own choices first (a still sky), then what pauses it. Not the view that opens on tap, which is no card
     * on the dashboard.
     */
    devMotion(): DevMotion | undefined {
        if (this.surface === 'view') return undefined;
        if (this.config?.animate === false) return 'off';
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 'reduced';
        if (!this.weatherShown()) return 'sky';
        if (this.wasManuallyPaused) return 'paused';
        if (this.tabHidden) return 'hidden';
        if (this.offscreen) return 'offscreen';
        if (this.config?.auto_pause && this.windowBlurred) return 'background';
        return 'moving';
    }

    /**
     * Pause while nobody can see the card: the tab is hidden, the card is
     * scrolled off-screen, or (with auto_pause) the browser window is in
     * the background. A manual pause from the dev card always wins.
     */
    private updateAutoPause(): void {
        // Back in view: a stale note can be rewritten now
        if (this.noteVisible) this.noteWriter?.wake();
        // A card that can't be seen comes home from another hour, and reads the time again when it's back
        this.extras?.seen(this.noteVisible);
        if (this.wasManuallyPaused) return;
        const unseen = this.tabHidden || this.offscreen || (!!this.config?.auto_pause && this.windowBlurred);
        if (unseen !== this.animationsPaused) this.setAnimationsPaused(unseen);
    }

    setupVisibilityTracking(): void {
        // Don't set up if already active or if the card isn't connected to the
        // DOM. setConfig can fire on inactive instances (e.g. while the editor
        // is open) and there's no disconnectedCallback later to remove the
        // document/window-scoped listeners we'd register here.
        if (this.visibilityChangeHandler) return;
        if (!this.isConnected) return;

        this.tabHidden = document.hidden;
        this.visibilityChangeHandler = () => {
            this.tabHidden = document.hidden;
            this.updateAutoPause();
        };
        document.addEventListener('visibilitychange', this.visibilityChangeHandler);

        // Off-screen cards (below the fold, another dashboard column) pause
        // too. The margin resumes them just before they scroll into view.
        if (typeof IntersectionObserver !== 'undefined') {
            this.intersectionObserver = new IntersectionObserver(entries => {
                this.offscreen = !entries[entries.length - 1].isIntersecting;
                this.updateAutoPause();
            }, { rootMargin: '100px' });
            this.intersectionObserver.observe(this);
        }

        // auto_pause: also pause while the browser window is in the background
        if (this.config?.auto_pause) {
            this.windowFocusHandler = () => {
                this.windowBlurred = false;
                this.updateAutoPause();
            };
            this.windowBlurHandler = () => {
                this.windowBlurred = true;
                this.updateAutoPause();
            };
            window.addEventListener('focus', this.windowFocusHandler);
            window.addEventListener('blur', this.windowBlurHandler);
        }

        this.updateAutoPause();
    }

    removeVisibilityTracking(): void {
        // Remove all visibility and focus event listeners
        if (this.visibilityChangeHandler) {
            document.removeEventListener('visibilitychange', this.visibilityChangeHandler);
            this.visibilityChangeHandler = null;
        }
        this.intersectionObserver?.disconnect();
        this.intersectionObserver = undefined;
        if (this.windowFocusHandler) {
            window.removeEventListener('focus', this.windowFocusHandler);
            this.windowFocusHandler = null;
        }
        if (this.windowBlurHandler) {
            window.removeEventListener('blur', this.windowBlurHandler);
            this.windowBlurHandler = null;
        }
        this.tabHidden = false;
        this.offscreen = false;
        this.windowBlurred = false;
    }

    /** A computed sun moves with no update from Home Assistant: the card reads it again each minute */
    private tickPlace(): void {
        this.placeView.tick(() => { if (this.homeHass && this.isConnected) this.hass = this.homeHass; });
    }

    disconnectedCallback(): void {
        syncGsapMaxFps(this, undefined);
        this.placeView.stop();
        shareWeather(this);
        window.removeEventListener(HOUR_EVENT, this.onNeedle);
        window.removeEventListener(DEV_EVENT, this.devChanged);
        devCards().delete(this);
        cancelAnimationFrame(this.starFrame);
        if (this.conditionChangeTimeout) clearTimeout(this.conditionChangeTimeout);
        this.conditionChangeTimeout = undefined;
        clearTimeout(this.noteExpiryTimer);
        this.noteExpiryTimer = undefined;
        this.noteWriter?.stop();
        this.noteTyping?.finish();
        this.extras?.destroy();
        this.extras = undefined;
        this.forecastFeed.stop();
        this.engineHours.stop();
        clearTimeout(this.engineTimer);
        this.engineTimer = undefined;
        this.stopSeasons();
        this.clearAnimations();
        this.resizeObserver?.disconnect();
        this.resizeObserver = undefined;
        this.removeVisibilityTracking();

        // Cleanup time of day manager
        if (this.timeOfDayManager) {
            this.timeOfDayManager.destroy();
            this.timeOfDayManager = undefined;
        }

        // Clear any pending timeouts
        clearPendingTimeouts(this.pendingTimeouts);
    }

    /**
     * Initialize time of day manager with current config
     */
    private initializeTimeOfDayManager(): void {
        if (this.timeOfDayManager) {
            this.timeOfDayManager.destroy();
        }

        this.timeOfDayManager = new TimeOfDayManager({
            enableDayNightCycle: this.config?.enable_day_night_cycle || false,
            sunriseHour: this.config?.sunrise_hour || 6,
            sunsetHour: this.config?.sunset_hour || 20,
            useBrowserTime: true
        });

        // Make timeOfDayManager accessible to animation controller via AnimatedWeatherCardElement interface
        (this as unknown as AnimatedWeatherCardElement).timeOfDayManager = this.timeOfDayManager;

        // Listen for time state changes to update animations
        this.timeOfDayManager.addListener((state: TimeOfDayState) => {
            this.onTimeOfDayChanged(state);
        });

        // Apply initial background
        if (this.config?.enable_day_night_cycle) {
            const currentState = this.timeOfDayManager.getCurrentState();
            this.updateDayNightBackground(currentState);
        }
    }

    /**
     * Handle time of day changes
     */
    private onTimeOfDayChanged(state: TimeOfDayState): void {
        if (this.config?.enable_day_night_cycle) {
            devLog(this.config?.dev_mode, `Time of day changed to: ${state.timePhase}`);
            this.updateDayNightBackground(state);
        }
    }

    /**
     * Repaint the sky for a time-of-day change. The palette itself lives in
     * CSS (see sky.ts); the card only switches data-phase.
     */
    private updateDayNightBackground(_state: TimeOfDayState): void {
        this.applySkyPhase();
    }

    /** Which sky to paint: dawn, day, dusk or night. */
    private currentSkyPhase(): SkyPhase {
        // The day/night cycle owns the phase when on.
        if (this.timeOfDayManager?.isEnabled()) {
            return this.timeOfDayManager.getCurrentState().timePhase as SkyPhase;
        }
        // Otherwise follow the real sun when Home Assistant knows where it is.
        const sun = this._hass?.states[this.config?.sun_entity || 'sun.sun'];
        if (!sun) return 'day';
        const elevation = sun.attributes?.elevation;
        return skyPhaseFromSun(typeof elevation === 'number' ? elevation : Number(elevation),
            !!sun.attributes?.rising, sun.state !== 'below_horizon');
    }

    /**
     * Whether the sky shows night, for a condition that only says "clear":
     * by the day/night cycle when it's on, else by the sun. Unknown without
     * either, so the clock's default hours decide.
     */
    private skyIsNight(): boolean | undefined {
        const cycle = !!this.timeOfDayManager?.isEnabled();
        if (!cycle && !this._hass?.states[this.config?.sun_entity || 'sun.sun']) return undefined;
        return this.currentSkyPhase() === 'night';
    }

    applySkyPhase(): void {
        const card = this.querySelector('.animated-weather-card') as HTMLElement | null;
        if (!card) return;
        const phase = this.currentSkyPhase();
        if (card.dataset.phase !== phase) card.dataset.phase = phase;
        this.applyMoon(card);
    }

    /**
     * The night's moon in its real phase (moon.ts): from the date, within the phase moon_entity names. Its look is two
     * custom properties on the sky's layer, which the moon's CSS reads, so every moon the card draws (moving, still,
     * the slide's, the view's) is the same moon; the card's own style keeps to the colours. It's set with the sky,
     * which follows the sun entity's updates
     */
    private applyMoon(card: HTMLElement): void {
        const layer = card.querySelector('.animation-layer') as HTMLElement | null;
        if (!layer) return;
        const id = this.config?.moon_entity;
        const cycle = moonCycle(cardDate(), id ? this._hass?.states[id]?.state : undefined);
        const southern = (this.latitude() ?? 0) < 0;
        const key = `${cycle.toFixed(3)}${southern ? 's' : 'n'}`;
        if (layer.dataset.moon === key) return;
        layer.dataset.moon = key;
        const look = moonLook(cycle, southern);
        layer.style.setProperty('--awc-moon-mask', look.mask);
        layer.style.setProperty('--awc-moon-halo', look.halo);
    }

    /** Where the card's sky is, north or south: Home Assistant's latitude */
    private latitude(): number | undefined {
        const lat = Number(this._hass?.config?.latitude);
        return this._hass?.config?.latitude !== undefined && isFinite(lat) ? lat : undefined;
    }

    /**
     * Fit the content to the frame.
     *
     * Width: the metrics sit in one row only if they actually fit. Labels
     * come from Home Assistant's translations ("Air pressure", German
     * "Luftdruck"…), so this is measured rather than set by a breakpoint.
     *
     * Height: in masonry the card grows to its content and stays "regular";
     * in a fixed frame (sections view rows, small tiles) it steps down until
     * nothing overflows: "compact" drops the secondary hero line, "short"
     * also shrinks the temperature, "tight" also drops the location, and
     * "minimal" drops the metric label text too and shrinks the temperature
     * again. Each step gives up the least that could make the next frame
     * fit: a phone's sections row (353 × 248) lands on "tight", the labels
     * kept. A note gives way first (NOTE_FIT_STEPS, data-note): a phone's
     * five rows land on "snug", with the line under the condition and the
     * note's one-line version. Runs after every render, every in-place data update
     * (new values can be longer), on resize and when web fonts finish
     * loading.
     */
    private applySizeState(): void {
        const card = this.querySelector('.animated-weather-card') as HTMLElement | null;
        const info = card?.querySelector('.weather-info') as HTMLElement | null;
        if (!card || !info) return;
        // A frame the forecast bundle makes the wall has the wall's sky from the first paint, its sun, moon and light
        // on the whole card, so they don't move when that bundle arrives and the wall attaches (its own data-fw)
        card.toggleAttribute('data-wall-frame', this.surface === 'card' && !!this.config?.show_forecast && this.config?.layout !== 'nightstand' && isWallFrame(card));
        // Once the words have settled where this fit puts them, no star stays behind one
        cancelAnimationFrame(this.starFrame);
        this.starFrame = requestAnimationFrame(() => clearStarsFromWords(card));
        const hero = card.querySelector('.main-weather-info') as HTMLElement | null;
        const metrics = card.querySelector('.weather-attributes') as HTMLElement | null;

        card.dataset.height = 'regular';
        // The steps size a big time (hero: clock) by CSS; the forecast bundle fits it again once they're done
        (card.querySelector('.awc-hero-clock') as HTMLElement | null)?.style.removeProperty('font-size');
        if (metrics) {
            // Measure the row at its natural width. Switch to the grid as soon
            // as it doesn't fit, but only back to a row with room to spare, so
            // one longer value can't flip the layout back and forth.
            const previous = card.dataset.metrics;
            card.dataset.metrics = 'row';
            const items = Array.from(metrics.children) as HTMLElement[];
            const gap = parseFloat(getComputedStyle(metrics).columnGap) || 0;
            const needed = items.reduce((w, el) => w + el.getBoundingClientRect().width, 0) + gap * Math.max(0, items.length - 1);
            const slack = metrics.clientWidth - needed;
            const toGrid = slack < -0.5 || (previous === 'grid' && slack < METRICS_ROW_SLACK_PX);
            card.dataset.metrics = toGrid ? 'grid' : 'row';
        }

        // The regular hero is a column that the frame can cut off at the
        // bottom; the compact one is a single row of ellipsized text, where
        // the strip itself overflowing matters (the numerals' glyphs overhang
        // their line box, which isn't clipping), and so does the condition
        // being cut short: a narrow strip shrinks the temperature to keep it.
        const compact = card.dataset.variant === 'compact';
        const condition = compact ? card.querySelector('.weather-desc') as HTMLElement | null : null;
        const note = card.querySelector('.weather-note') as HTMLElement | null;
        // A note is shown whole or not at all: one its clamp cuts short doesn't fit,
        // but for an entity's on the steps that show it cut (ENTITY_NOTE_FIT_STEPS)
        let cut = false;
        const overflows = () => info.scrollHeight > info.clientHeight + 1
            || (!compact && !!hero && hero.scrollHeight > hero.clientHeight + 1)
            || (!!condition && condition.scrollWidth > condition.clientWidth + 1)
            || (!cut && !!note && !note.hidden && note.scrollHeight > note.clientHeight + 1);
        const noted = !!note && !note.hidden;
        const steps: ReadonlyArray<readonly [string, string | undefined, ('cut' | 'one')?]> = !noted ? HEIGHT_STEPS.map(h => [h, undefined] as const)
            : this.config?.note_entity ? ENTITY_NOTE_FIT_STEPS : NOTE_FIT_STEPS;
        const apply = ([height, length, short]: readonly [string, string | undefined, ('cut' | 'one')?]) => {
            card.dataset.height = height;
            if (length) card.dataset.note = length;
            else delete card.dataset.note;
            cut = !!short;
            if (short === 'one') card.dataset.noteCut = short;
            else delete card.dataset.noteCut;
        };
        // The forecast's levels (chips, icons, the row, the turning line's line) give way before the
        // card's own steps: before its last level no step goes past compact, so the temperature never pays
        const extras = this.extras;
        const levels = extras?.levels() ?? [];
        if (!extras || !levels.length) {
            for (const step of steps) {
                apply(step);
                if (!overflows()) break;
            }
            extras?.fitted();
            return;
        }
        const fitLevels = (list: typeof steps): boolean => {
            for (let i = 0; i < levels.length; i++) {
                extras.setLevel(levels[i]);
                const last = i === levels.length - 1;
                for (const step of list) {
                    if (!last && !['regular', 'close', 'compact'].includes(step[0])) break;
                    apply(step);
                    if (!overflows() && (last || extras.levelOk(overflows))) return true;
                }
            }
            return false;
        };
        fitLevels(steps);
        // A note that fits at no level (one too long to show whole) has taken every level down with it, to the last,
        // and then gone itself: the forecast is fitted again without it, so it's the note alone that gives way
        if (noted && card.dataset.note === 'none') fitLevels(steps.filter(step => step[1] === 'none'));
        extras.fitted();
    }

    /**
     * Sections view: full section width, four rows (~248px), never shorter
     * than three. A note asks for a fifth row: on a phone that's room for
     * its one-line version.
     */
    getGridOptions() {
        if (this.config?.compact) return { columns: 12, rows: 2, min_columns: 6, min_rows: 1 };
        return { columns: 12, rows: this.gridRows(), min_columns: 6, min_rows: 3 };
    }

    /**
     * The rows each option asks for, so everything turned on shows on a
     * phone: four, a note one more; the forecast eight with an hourly
     * forecast (the row, its icons and its chips), five without one (the
     * turning line and the rail), and the days a row for every two (32 px each); the nightstand six. The clock asks
     * for none.
     */
    gridRows(): number {
        const note = this.noteEnabled() ? 1 : 0;
        if (this.config?.layout === 'nightstand') return 6;
        if (this.config?.show_forecast) {
            const hourly = forecastTypes(this.config.entity ? this._hass?.states[this.config.entity] : undefined).includes('hourly');
            return (hourly ? 8 : 5) + this.dayRows() + note;
        }
        return 4 + note;
    }

    /** show_days: the rows the days ask for, 32 px each and 12 px above them, in 64 px rows */
    private dayRows(): number {
        if (!this.config?.show_days || this.config.compact) return 0;
        const days = Math.max(0, Math.min(10, Math.round(Number(this.config.forecast_days ?? 7)) || 0));
        return days ? Math.ceil((days * 32 + 12) / 64) : 0;
    }

    getCardSize(): number {
        // Compute from config so HA's grid sizes the card to the actual content.
        // Base: temperature + condition. Add rows for indoor block and attribute
        // strip when shown.
        if (this.config?.compact) return 2;
        let size = 3;
        if (this.config?.show_indoor !== false) size += 1;
        if (this.config?.show_attributes !== false) size += 1;
        if (this.noteEnabled()) size += 1;
        if (this.config?.show_forecast) size += 3 + this.dayRows();
        return size;
    }

    /**
     * Lazy-load the config editor bundle on first invocation. HA calls this
     * once when the user opens the visual editor, so we pay the network cost
     * only when actually needed.
     */
    static async getConfigElement(): Promise<HTMLElement> {
        if (!customElements.get('animated-weather-card-editor')) await loadEditorBundle('animated-weather-card-editor');
        return document.createElement('animated-weather-card-editor');
    }
}

customElements.define('animated-weather-card', AnimatedWeatherCard);

/**
 * The forecast card: the weather card's own sky and weather, showing the
 * next hours and days instead of now. It shares the entity's sky, and the
 * hour its row is left at is the hour its sky shows, rain included. The
 * drawing is in the forecast bundle, like the weather card's forecast.
 */
class AnimatedForecastCard extends AnimatedWeatherCard {
    constructor() {
        super();
        this.surface = 'forecast';
    }

    setConfig(config: AnimatedWeatherCardConfig): void {
        if (!config.entity && !config.dev_mode) throw new Error('Please define a weather entity (entity: weather.home)');
        super.setConfig(config);
    }

    /**
     * Sections view: seven rows for the hours and the week, a row more for every two days past seven (32 px each
     * under the 200 px of the lead, the hours and the chips), five with three days or fewer; without the hours, the
     * lead and the days; the strip two
     */
    gridRows(): number {
        if (this.config?.compact) return 2;
        const hourly = this.config?.show_hours !== false && forecastTypes(this.config?.entity ? this.hass?.states[this.config.entity] : undefined).includes('hourly');
        const days = Math.max(0, Math.min(10, this.config?.forecast_days ?? 7));
        if (!hourly) return Math.max(3, Math.ceil((58 + days * 32 + 20) / 64));
        return days <= 3 ? 5 : Math.max(7, Math.ceil((208 + days * 32) / 64));
    }

    getCardSize(): number {
        return this.config?.compact ? 2 : this.gridRows();
    }

    static getStubConfig(hass?: HomeAssistant, entities: string[] = [], entitiesFallback: string[] = []): AnimatedWeatherCardConfig {
        const ids = [...entities, ...entitiesFallback, ...Object.keys(hass?.states ?? {})];
        return weatherCardConfig(ids.find(id => id.startsWith('weather.')) ?? DEFAULT_CONFIG.entity!, hass);
    }

    static async getConfigElement(): Promise<HTMLElement> {
        if (!customElements.get('animated-forecast-card-editor')) await loadEditorBundle('animated-forecast-card-editor');
        return document.createElement('animated-forecast-card-editor');
    }
}

customElements.define('animated-forecast-card', AnimatedForecastCard);
// The dev card: YAML only, never in the card picker (dev-link.ts)
customElements.define('animated-weather-dev-card', AnimatedWeatherDevCard);

window.customCards = window.customCards || [];
window.customCards.push({
    type: 'animated-weather-card',
    name: 'Animated Weather Card',
    description: 'The weather as a moving sky that follows the sun, with the temperature, feels like, wind, humidity, pressure and sunset',
    // The card picker shows it moving, on the stub's weather
    preview: true,
    documentationURL: 'https://github.com/alexsto1an/ha-ani-weather-card',
    // Home Assistant 2026.6 and later suggest it for a weather entity, under Community: four of its presets
    // (presets.ts), each a live preview, so not all seven; the editor and the demo have the rest
    getEntitySuggestion: (hass, entityId) => entityId.startsWith('weather.')
        ? SUGGESTED_PRESETS.map(id => ({
            label: presetById(id)!.label,
            config: applyPreset({ type: 'custom:animated-weather-card' as const, ...weatherCardConfig(entityId, hass) }, id),
        }))
        : null,
});
window.customCards.push({
    type: 'animated-forecast-card',
    name: 'Animated Forecast',
    description: 'The next hours and days of a weather entity, in its own sky: drag through the hours and the sky goes there',
    preview: true,
    documentationURL: 'https://github.com/alexsto1an/ha-ani-weather-card#the-forecast-card',
    getEntitySuggestion: (hass, entityId) => entityId.startsWith('weather.') ? [
        { label: 'Forecast', config: { type: 'custom:animated-forecast-card', ...weatherCardConfig(entityId, hass) } },
        { label: 'Forecast strip', config: { type: 'custom:animated-forecast-card', ...weatherCardConfig(entityId, hass), compact: true } },
    ] : null,
});

// The banner, once per page, in the card's own colours: its name on a clear
// day's sky, its version in the sun's warm light
window.AnimatedWeatherCardVersion = CARD_VERSION;
if (!window.animatedWeatherCardBannerShown) {
    window.animatedWeatherCardBannerShown = true;

    const sky = skyColors('sunny', 'day');
    const pill = ['display: inline-block', 'line-height: 12px', 'font-size: 12px', 'font-weight: 600', 'padding: 4px 8px', 'margin: 5px 0'];
    console.groupCollapsed(
        `%c ⛅ Animated Weather Card %cv${CARD_VERSION} `,
        [`background: linear-gradient(90deg, ${sky.top}, ${sky.mid} 55%, ${sky.bottom})`, `color: ${toHex(oklchToSrgb(SKY_TEXT))}`,
            'border-radius: 4px 0 0 4px', ...pill].join(';'),
        ['background: linear-gradient(90deg, #ffd67a, #ffb547)', `color: ${sky.top}`, 'border-radius: 0 4px 4px 0', ...pill].join(';'),
    );
    console.log('%c Readme: %c https://github.com/alexsto1an/ha-ani-weather-card ', 'font-weight: bold', 'font-weight: normal');
    console.groupEnd();
}
