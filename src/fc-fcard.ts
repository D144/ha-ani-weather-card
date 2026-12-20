// The forecast card (custom:animated-forecast-card): on the weather entity's
// own sky, the turning line as its lead, the hourly row (an hour to a
// column, an icon every hour, the value on the line), four chips, and the
// days with their range bars on the week's shared scale and a dot for now.
// Regular, wide (from 640 px, the hours and the week side by side) and the
// strip (compact: true), which sits under the compact weather card.
//
// The row browses and stays where it's left, and the card's sky goes to the
// hour under the needle: leave it at 17:00 and real rain falls behind the
// numbers. It comes home on the Now control, Home or Escape on the slider,
// half a minute without a touch, the page hidden, the card scrolled away,
// and a new forecast: one spring, the same as the weather card's.
//
// The days follow its own needle: the day the hour is in stands out and the
// dot rides that day's bar at the hour's temperature. It follows another
// card's needle on the same weather (hour-link.ts): while the weather card
// above it is dragged, its row, sky and days go to that hour with it, and
// dragging this one takes the weather card along. Without hours of its own,
// its days, its sky and its weather follow, as the weather card shows them.

import { convertTemperature } from './units';
import { STRIP_SIZE_MAX, forecastScale } from './text-size';
import type { ForecastExtras, ForecastHost } from './forecast-host';
import { HOUR, Slot, esc, ownControl } from './fc-core';
import { conditionNoun, dayName, timeHtml, week } from './fc-data';
import { fcWords } from './fc-words';
import { Chips, Daily, Hourly, createChips, createDaily, createHourly, hourCols, graphOf } from './fc-row';
import { litTints } from './fc-glyphs';
import { SLIDE, Slide, attachSlide } from './fc-slide';
import { minuteTicker } from './fc-clock';
import { Model, buildModel, feelsNow, iconTints, valueText } from './fc-weather';
import { dropView, openView, prepareView } from './fc-view';
import { relativeLuminance, sampleSkyAt, type SkyCondition } from './sky';
import { CONTAINER, LAYER_NAMES, classOf } from './fc-core';
import { onHour } from './hour-link';
import { cardNow, cardDate } from './clock';

/** The corner light, as the forecast card paints it (fc-css.ts): its contrast is measured against this */
export const FORECAST_GLOW = { rx: 0.30, ry: 0.34, cx: 0.94, cy: -0.12, fade: 0.70 };

export function attachForecastCard(host: ForecastHost): ForecastExtras {
    const el = host.element;
    const root = el.querySelector('.animated-weather-card') as HTMLElement;
    const info = root.querySelector('.weather-info') as HTMLElement;
    const cfg = () => host.config();
    const strip = !!cfg().compact;
    root.dataset.fcCard = '';
    const card = document.createElement('div');
    card.className = 'fc-fcard';
    info.append(card);
    let model: Model | null = null, hourly: Hourly | null = null, chips: Chips | null = null, daily: Daily | null = null, slide: Slide | null = null;
    let sentence: HTMLElement | null = null, lead: HTMLElement | null = null, back: HTMLElement | null = null;
    let metric = cfg().forecast_metric ?? 'temp';
    let key = '', pending = false, arrived = false;
    const wide = () => !strip && root.clientWidth >= 640;

    function writeLead(k: number, slot: Slot | null) {
        if (!sentence || !lead || !model) return;
        const line = model.lineAt(k);
        const hass = host.hass();
        const when = slot ? (model.tl?.unit === 'hour'
            ? (new Date(slot.at).toDateString() === cardDate().toDateString() ? timeHtml(slot.at, hass) : `${esc(dayName(slot.at, hass))} ${timeHtml(slot.at, hass)}`)
            : esc(dayName(slot.at, hass, 'long'))) : '';
        const prefix = when ? `<span class="fc-at">${when}</span>` : '';
        // Full strength holds to 0.75 of the width under the corner light, and the Now control takes its own room
        const room = Math.min(lead.clientWidth - (slot && back ? back.offsetWidth + 12 : 0), root.clientWidth * 0.75 - lead.getBoundingClientRect().left + root.getBoundingClientRect().left);
        // Whole or not at all: the full line, else its short form
        const fits = (html: string) => { sentence!.innerHTML = html; return sentence!.scrollWidth <= room + 0.5; };
        if (!line) { sentence.innerHTML = prefix; return; }
        if (!fits(prefix + line.html)) fits(prefix + line.shortHtml);
    }

    function build() {
        teardown();
        const W = fcWords(host.hass());
        model = buildModel(host, host.current());
        const m = model;
        card.dataset.variant = strip ? 'strip' : wide() ? 'wide' : 'regular';
        const led = !strip && cfg().show_summary !== false;
        // Without the lead the hours keep its room, or they'd sit in the corner's light; with no hours there's nothing to keep it for
        const rowDrawn = !!m.tl && cfg().show_hours !== false && m.hours.length > 0;
        if (strip || led || !rowDrawn) delete card.dataset.nolead; else card.dataset.nolead = '';
        if (!m.tl && host.forecast().settled) {
            card.innerHTML = `<p class="fc-empty">${esc(W.no_forecast)}</p>`;
            return;
        }
        if (!m.tl) return;
        const left = wide() ? Object.assign(document.createElement('div'), { className: 'fc-left' }) : card;
        if (wide()) card.append(left);
        // show_summary: false leaves the lead out, and the Now control with it: the row's capsule names the hour, and
        // the card comes home dragged back, on Escape, or after its idle half minute
        if (led) {
            lead = document.createElement('div');
            lead.className = 'fc-lead';
            lead.innerHTML = `<span class="fc-sentence" aria-live="polite"></span><button type="button" class="awc-now fc-now awc-noclaim" tabindex="-1" aria-label="${esc(W.back)}"><i aria-hidden="true"></i>${esc(W.now)}</button>`;
            left.append(lead);
            sentence = lead.querySelector('.fc-sentence');
            back = lead.querySelector('.fc-now');
            ownControl(back!, () => slide?.home());
        }
        const showHours = cfg().show_hours !== false || strip;
        if (showHours && m.hours.length) {
            const pad = parseFloat(getComputedStyle(card).paddingLeft) || 20;
            const rw = wide() ? Math.max(200, root.clientWidth * 0.5) : (root.clientWidth || 353) - 2 * pad;
            // The strip's first and last labels sit on the compact weather card's text edges
            // The strip is two rows tall: larger hours take the icons' room, and grow no further than it has
            const size = strip ? Math.min(STRIP_SIZE_MAX, forecastScale(host.config().forecast_size)) : forecastScale(host.config().forecast_size);
            const cols = strip ? hourCols(rw - 20, 5, size) + 1 : hourCols(rw, wide() ? 8 : 6, size);
            const pitch = strip ? (rw - 20) / (cols - 1) : rw / cols;
            const tints = iconTints(host, m, { y0: strip ? 0.2 : 0.16, y1: strip ? 0.6 : 0.36, glow: FORECAST_GLOW, reach: cols });
            metric = m.metrics.includes(metric) ? metric : (m.metrics[0] ?? 'temp');
            hourly = createHourly({
                hass: host.hass(), W, lang: m.lang, hours: m.hours, current: host.current(), metric, has: m.has, noun: m.noun,
                pitch, plot: strip ? (size > 1 ? 64 - 14 * (size - 1) : 42) : (wide() ? 60 : 44) * Math.max(1, size), valueHeight: 20 * size,
                glyphs: !(strip && size > 1), glyphSize: 22, tints, unit: m.unit, units: m.units, fahrenheit: m.fahrenheit,
                graph: graphOf(host.config().forecast_graph),
                conditionName: c => conditionNoun(c, host.hass(), s => host.conditionName(s)),
            });
            if (strip) hourly.el.style.marginLeft = `${13 - pitch / 2}px`;
            left.append(hourly.el);
            // show_chips: false leaves the row, and the days, on forecast_metric
            if (!strip && cfg().show_chips !== false) {
                chips = createChips({ W, metrics: m.metrics, value: metric, noun: m.noun, onChange: (k, { keys }) => { metric = k; hourly?.setMetric(k, { animate: !keys }); daily?.setMetric(k, { animate: !keys }); } });
                left.append(chips.el);
            }
        }
        const days = Math.max(0, Math.min(10, cfg().forecast_days ?? 7));
        if (!strip && days) {
            const f = host.forecast();
            const wk = week(f.daily, f.dailyType === 'twice_daily' ? 'twice_daily' : 'daily', cardNow(), host.hass(), { count: days, current: host.current() });
            const theme = cfg().color_palette === 'theme';
            let lum = 0;
            const st = host.hass()?.states[cfg().entity ?? '']?.state ?? 'sunny';
            for (const x of [0.12, 0.5, 0.88]) for (const y of [0.45, 0.7, 0.95]) lum = Math.max(lum, relativeLuminance(sampleSkyAt(classOf(st) as SkyCondition, host.phase(), x, y, FORECAST_GLOW)));
            daily = createDaily({ hass: host.hass(), W, week: wk, current: host.current(), theme, fahrenheit: m.fahrenheit, tints: theme ? null : litTints(45, false, lum), hours: m.hours, currentFeels: feelsNow(host), noun: m.noun, unit: m.unit, units: m.units, lang: m.lang, conditionName: c => conditionNoun(c, host.hass(), s => host.conditionName(s)) });
            card.append(daily.el);
            // The days show what the chips do (not shared between cards)
            if (metric !== 'temp') daily.setMetric(metric, { animate: false });
            daily.draw();
            if (!arrived && host.seen() && !host.still()) daily.arrive();
            arrived = true;
        }
        writeLead(0, null);
        attach();
    }
    // The view is built on the first press, so it opens on the next frame
    const prepare = () => { if (model?.tl) prepareView(host, { metric, slots: 0, chipsLevel: chips?.level() ?? 0, small: root }); };
    info.addEventListener('pointerdown', prepare, { passive: true });
    function attach() {
        if (!model?.tl || !hourly || hourly.empty) return;
        const m = model;
        slide = attachSlide({
            host, root, tl: m.tl!, ruler: hourly, sliderHost: hourly.el, sliderLabel: m.W.hours,
            valueText: s => valueText(m, host, s),
            onSlot: (s, k) => writeLead(s ? k : 0, s),
            onAway: a => { card.classList.toggle('fc-away', a); hourly?.el.classList.toggle('fc-away', a); if (back) back.tabIndex = a ? 0 : -1; },
            onNeedle: (at, t) => daily?.follow(at === null ? null : { at, temperature: t }),
            onHome: () => { if (pending) { pending = false; setTimeout(rebuild, 0); } },
            group: () => (sentence ? [sentence] : []),
            mirror: () => (chips?.sel ? [chips.sel] : []),
        });
    }
    function teardown() {
        slide?.destroy(); slide = null;
        hourly?.destroy(); hourly = null;
        chips?.destroy(); chips = null;
        daily?.destroy(); daily = null;
        card.replaceChildren();
        sentence = lead = back = null;
        model = null;
    }
    function rebuild() { build(); fitted(); }
    /** The days give way, whole, from the end, when the frame is shorter than the card asks for */
    function fitted() {
        const rows = [...card.querySelectorAll<HTMLElement>('.fc-day')];
        rows.forEach(r => { r.hidden = false; });
        for (let i = rows.length - 1; i >= 2 && card.scrollHeight > card.clientHeight + 1; i--) rows[i].hidden = true;
        chips?.fit();
        hourly?.remeasure();
    }
    function keyOf(): string {
        const f = host.forecast();
        return `${f.settled}|${f.hourly?.length}|${f.hourly?.[0]?.datetime}|${f.hourly?.map(e => `${e.temperature}${e.condition}${e.precipitation_probability}`).join()}|${f.daily?.[0]?.datetime}|${f.daily?.map(e => `${e.temperature}${e.templow}${e.condition}`).join()}|${host.current()}|${wide()}`;
    }
    // The hour passing: the row steps one column, the new hour becomes "Now"
    let hour = Math.floor(cardNow() / HOUR);
    const ticker = minuteTicker(() => {
        const h = Math.floor(cardNow() / HOUR);
        if (h === hour) return;
        hour = h;
        if (slide?.active()) { pending = true; slide.home(); return; }
        if (hourly && host.seen() && !host.still()) hourly.step(() => { key = keyOf(); rebuild(); });
        else { key = keyOf(); rebuild(); }
    });
    // Another card's needle on the same weather: an hourly row follows it (the slide does, and its needle takes the days);
    // without one, the days, the sky and the weather follow it, as that card shows them, unless this card shows a day
    // of its own
    const SKY_KEYS = ['top', 'mid', 'bottom', 'glow', 'scrim'];
    let skyLed = false;
    function followSky(s: Record<string, string> | null) {
        const sky = el.querySelector('.animated-weather-card .sky') as HTMLElement | null;
        if (!sky) return;
        if (s) { for (const k of SKY_KEYS) if (s[k]) sky.style.setProperty(`--awc-sky-${k}`, s[k]); skyLed = true; }
        // The card it followed came home on its own spring, so its last sky is this card's: they meet without a jump
        else if (skyLed) { for (const k of SKY_KEYS) sky.style.removeProperty(`--awc-sky-${k}`); skyLed = false; }
    }
    // The weather goes with it: each layer at the strength the other card shows (it has no clouds of its own). A layer
    // this card doesn't run now starts unseen, as the slide pre-warms one, and stops a moment after the needle is home
    const OWN_LAYERS = LAYER_NAMES.filter(n => n !== 'clouds');
    const followed: string[] = [];
    let weatherLed = false, stopTimer = 0;
    const container = (name: string) => root.querySelector(CONTAINER[name]) as HTMLElement | null;
    function stopFollowed() {
        clearTimeout(stopTimer);
        const layers = host.layers();
        for (const name of followed.splice(0)) {
            layers?.stopAnimation(name).catch(() => {});
            const c = container(name);
            if (c) c.style.opacity = '';
        }
    }
    function followWeather(w: Record<string, number> | null | undefined) {
        const layers = host.layers();
        if (w && layers && !host.still()) {
            clearTimeout(stopTimer);
            // Frame by frame: the layers' own 0.6 s fade would trail the needle
            root.classList.add('awc-warm');
            for (const name of OWN_LAYERS) {
                const c = container(name), a = layers.animations[name];
                if (!c || !a) continue;
                const v = Math.max(0, Math.min(1, w[name] ?? 0));
                if (v > 0 && !a.isActive && !followed.includes(name)) {
                    followed.push(name);
                    c.style.opacity = '0';
                    layers.startAnimation(name, { intensity: 1 }).catch(() => {});
                }
                c.style.opacity = v.toFixed(3);
            }
            weatherLed = true;
            return;
        }
        if (!weatherLed) return;
        weatherLed = false;
        // The card it followed came home on its own spring, so its last weather is this card's: letting go doesn't jump,
        // and the layers' fade carries any difference
        root.classList.remove('awc-warm');
        for (const name of OWN_LAYERS) { const c = container(name); if (c) c.style.opacity = followed.includes(name) ? '0' : ''; }
        clearTimeout(stopTimer);
        stopTimer = window.setTimeout(stopFollowed, SLIDE.prewarmStop);
    }
    /** And the hour's amounts (auto mode, this card's too): how much rain, cloud and wind; null brings its own back */
    function followAmounts(amounts: import('./types').EngineAmounts | null | undefined) {
        const layers = host.layers();
        if (layers?.amountsAt && layers.showAmounts && !host.still()) layers.showAmounts(amounts ?? null);
    }
    const unlink = onHour(l => {
        if (l.source === el || l.entity !== cfg().entity || (slide && model?.tl?.unit === 'hour')) return;
        if (l.at === null || slide?.active()) { daily?.follow(null); followSky(null); followWeather(null); followAmounts(null); if (!slide?.active()) delete root.dataset.awcPhase; return; }
        // A card in another unit sends its temperature in its own
        const mine = /F/.test(String(host.hass()?.states[cfg().entity ?? '']?.attributes?.temperature_unit ?? '')) ? '°F' : '°C';
        daily?.follow({ at: l.at, temperature: l.temperature !== null && l.unit ? convertTemperature(l.temperature, l.unit, mine) : l.temperature });
        followSky(cfg().color_palette === 'theme' ? null : l.sky);
        // What's lit by the hour, the season's lights, goes there too
        if (l.phase) root.dataset.awcPhase = l.phase; else delete root.dataset.awcPhase;
        followWeather(l.weather);
        followAmounts(l.weather ? l.amounts : null);
    });
    let roRaf = 0, lastWide = wide();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
        cancelAnimationFrame(roRaf);
        roRaf = requestAnimationFrame(() => { if (wide() !== lastWide && !slide?.active()) { lastWide = wide(); key = keyOf(); rebuild(); } else fitted(); });
    }) : null;
    ro?.observe(root);

    return {
        levels: () => [],
        setLevel() {},
        levelOk: () => true,
        fitted,
        update() {
            const k = keyOf();
            if (k === key) return;
            if (slide?.active()) { pending = true; slide.home(); return; }
            key = k;
            rebuild();
        },
        seen(visible) { if (!visible && slide?.active()) slide.home(true); },
        away: () => !!slide?.active(),
        conditionText: () => null,
        open() {
            if (!model?.tl) { host.moreInfo(); return; }
            openView(host, { model, metric, slots: slide?.slots() ?? 0, chipsLevel: chips?.level() ?? 0, chipsScroll: chips?.scroll() ?? 0, small: root });
        },
        destroy() { unlink(); followWeather(null); followAmounts(null); stopFollowed(); root.classList.remove('awc-warm'); info.removeEventListener('pointerdown', prepare); dropView(el); ticker.stop(); ro?.disconnect(); cancelAnimationFrame(roRaf); teardown(); card.remove(); delete root.dataset.fcCard; },
    };
}
