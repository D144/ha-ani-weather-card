// Loading the card's other bundles: the editors, the note writer, the planes and the dev panel

import { CARD_VERSION } from './constants';

const bundleLoads = new Map<string, Promise<void>>();

/** How each of the other bundles' loads stands, by file name, for the dev card's checks: a failed one is otherwise a line in the console */
function note(name: string, state: 'loading' | 'ready' | 'failed'): void {
    (window.AnimatedWeatherCardFiles ??= {})[name] = state;
}

/**
 * Each of the other bundles says its version as it runs, by its file name, for the dev card's checks: an old copy
 * beside a new card, from a cache or an earlier install, otherwise draws as it always did and says nothing.
 */
export function sayVersion(name: string): void {
    (window.AnimatedWeatherCardFileVersions ??= {})[name] = CARD_VERSION;
}

/** The main bundle's address in a stack trace: the scheme to the file, with its query where the engine gives it (WebKit doesn't), without the line and column */
const MAIN_IN_STACK = /(?:https?|file):\/\/[^\s()'"@]+?\/animated-weather-card(?:\.min)?\.js(?:\?[^\s()'":#]*)?(?=[\s:)#]|$)/;

/**
 * The main bundle's own address, from the script running it (a classic script's) or else from a stack trace taken
 * as it runs: Home Assistant adds a dashboard resource as a module script, which has no currentScript, and an IIFE
 * bundle has no import.meta. Only an address of the main bundle counts, so another bundle that carries this file
 * finds none. Undefined where neither says.
 */
export function ownAddress(current: string | undefined, stack: string | undefined): string | undefined {
    if (current && /\/animated-weather-card(?:\.min)?\.js(?:[?#]|$)/.test(current)) return current;
    return stack?.match(MAIN_IN_STACK)?.[0];
}

/**
 * The address to load the other bundles beside: the main bundle's <script> on the page at its own address, by its
 * path where the stack trace left out the query, so its cache buster comes along. With no own address, or none of
 * the page's <script>s at it (a redirect), the first <script> of its name, as before; with none of those, its own.
 */
export function mainAddress(own: string | undefined, scripts: readonly string[]): string | undefined {
    const path = (url: string) => url.split(/[?#]/)[0];
    const mine = own ? scripts.find(src => src === own) ?? scripts.find(src => path(src) === path(own)) : undefined;
    return mine ?? scripts.find(src => /animated-weather-card(?:\.min)?\.js/.test(src)) ?? own;
}

function ownAddressNow(): string | undefined {
    try {
        return ownAddress((document.currentScript as HTMLScriptElement | null)?.src, new Error().stack);
    } catch {
        return undefined;
    }
}

/**
 * Where the main bundle running this was loaded from, read as it runs. With the card added twice, from a manual
 * install and the Marketplace say, either copy may run first and register the cards, and that one's other bundles
 * are the ones beside it.
 */
const OWN = /* @__PURE__ */ ownAddressNow();

/**
 * Load another of this card's bundles from the folder the main bundle was
 * loaded from, once. isReady says whether it registered what it brings.
 */
export function loadSiblingBundle(name: string, isReady: () => boolean): Promise<void> {
    const pending = bundleLoads.get(name);
    if (pending) return pending;
    const load = new Promise<void>((resolve, reject) => {
        // The main bundle's <script> tag, so we can resolve the other bundle's URL relative to it (keeping its ?v=
        // cache buster). Falls back to a same-dir relative URL if there's none.
        const scripts = Array.from(document.querySelectorAll('script[src]')) as HTMLScriptElement[];
        const main = mainAddress(OWN, scripts.map(s => s.src));
        const url = main
            ? main.replace(/animated-weather-card(\.min)?\.js/, `${name}$1.js`)
            : `${name}.js`;

        const script = document.createElement('script');
        script.src = url;
        script.type = 'module';
        script.async = true;
        // Every bundle registers itself synchronously when it runs
        script.onload = () => isReady() ? resolve() : reject(new Error(`${url} loaded but registered nothing`));
        script.onerror = () => reject(new Error(`Failed to load ${url}`));
        document.head.appendChild(script);
    });
    note(name, 'loading');
    // A failed load can be retried later (e.g. after a network blip)
    load.then(() => note(name, 'ready'), () => { note(name, 'failed'); bundleLoads.delete(name); });
    bundleLoads.set(name, load);
    return load;
}

/**
 * The editors' bundle, with both cards' visual editors. Each card waits only
 * for its own, so an older editor bundle beside a newer card still opens
 * the weather card's.
 */
export function loadEditorBundle(editor: string): Promise<void> {
    return loadSiblingBundle('animated-weather-card-editor', () => !!customElements.get(editor));
}
