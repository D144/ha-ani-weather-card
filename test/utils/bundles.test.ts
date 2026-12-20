import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CARD_VERSION } from '../../src/constants';
import { mainAddress, ownAddress } from '../../src/bundles';

// Where each installer serves the card's folder, and its cache buster
const INSTALLS = [
    ['the Marketplace', 'https://ha.local/local/community/ha-ani-weather-card/animated-weather-card.js?v=4f1c2a-1.2.0'],
    ['HACS', 'https://ha.local/hacsfiles/ha-ani-weather-card/animated-weather-card.js?hacstag=123'],
    ['a manual install', 'https://ha.local/local/animated-weather-card.js?v=1'],
];

describe('loading the other bundles', () => {
    afterEach(() => {
        document.head.querySelectorAll('script[data-test-main], script[src*="animated-weather-card-note"]').forEach(s => s.remove());
        delete (document as { currentScript?: unknown }).currentScript;
    });

    it.each(INSTALLS)('finds them beside the main bundle, with its cache buster, from %s', async (_installer, mainSrc) => {
        // A fresh module, so no earlier load is remembered
        vi.resetModules();
        const { loadSiblingBundle } = await import('../../src/bundles');
        const main = document.createElement('script');
        main.dataset.testMain = '';
        main.src = mainSrc;
        document.head.appendChild(main);

        void loadSiblingBundle('animated-weather-card-note', () => true);
        const script = document.head.querySelector<HTMLScriptElement>('script[src*="animated-weather-card-note"]')!;
        expect(script.src).toBe(mainSrc.replace('animated-weather-card.js', 'animated-weather-card-note.js'));
    });

    it('finds them beside the copy that runs, with the card added twice', async () => {
        // A manual install's copy first on the page, and the Marketplace's running the cards
        const [, manual] = INSTALLS[2];
        const [, marketplace] = INSTALLS[0];
        const first = document.createElement('script');
        first.dataset.testMain = '';
        first.src = manual;
        document.head.appendChild(first);
        const running = document.createElement('script');
        running.dataset.testMain = '';
        running.src = marketplace;
        document.head.appendChild(running);
        // As the browser has it while a classic script runs
        Object.defineProperty(document, 'currentScript', { configurable: true, get: () => running });
        vi.resetModules();
        const { loadSiblingBundle } = await import('../../src/bundles');
        delete (document as { currentScript?: unknown }).currentScript;

        void loadSiblingBundle('animated-weather-card-note', () => true);
        const script = document.head.querySelector<HTMLScriptElement>('script[src*="animated-weather-card-note"]')!;
        expect(script.src).toBe(marketplace.replace('animated-weather-card.js', 'animated-weather-card-note.js'));
    });
});

describe('the main bundle\'s own address', () => {
    const MAIN = 'https://ha.local/local/community/ha-ani-weather-card/animated-weather-card.js?v=4f1c2a-1.2.0';

    it('is the running script\'s, when it is a classic script', () => {
        expect(ownAddress(MAIN, undefined)).toBe(MAIN);
        // Another bundle that carries the loader isn't the main one
        expect(ownAddress('https://ha.local/local/animated-weather-card-dev.js?v=1', undefined)).toBeUndefined();
    });

    it('is read from a stack trace in each engine, without the line and column', () => {
        // Chrome, Safari and Firefox, as each writes the frame
        expect(ownAddress(undefined, `Error\n    at ${MAIN}:1:2345\n    at ${MAIN}:1:99`)).toBe(MAIN);
        expect(ownAddress(undefined, `module code@${MAIN}:1:2345`)).toBe(MAIN);
        expect(ownAddress(undefined, `@${MAIN}:1:2345\n`)).toBe(MAIN);
        expect(ownAddress(undefined, `Error\n    at Object.<anonymous> (${MAIN}:1:2345)`)).toBe(MAIN);
        // A port, no query, the minified name
        expect(ownAddress(undefined, '@http://192.168.1.5:8123/local/animated-weather-card.js?v=1:1:5')).toBe('http://192.168.1.5:8123/local/animated-weather-card.js?v=1');
        expect(ownAddress(undefined, '@https://ha.local/local/animated-weather-card.js:1:5')).toBe('https://ha.local/local/animated-weather-card.js');
        expect(ownAddress(undefined, '@https://ha.local/local/animated-weather-card.min.js?v=2:1:5')).toBe('https://ha.local/local/animated-weather-card.min.js?v=2');
    });

    it('takes its cache buster from its <script>, where the stack trace leaves it out', () => {
        const manual = 'https://ha.local/local/animated-weather-card.js?v=1';
        // WebKit's stack trace has no query
        const own = ownAddress(undefined, `@${MAIN.split('?')[0]}:1:93\nmodule code@${MAIN.split('?')[0]}:1:107`);
        expect(own).toBe(MAIN.split('?')[0]);
        expect(mainAddress(own, [manual, MAIN])).toBe(MAIN);
        // Chrome's has it, and the same file under another cache buster is the second choice
        expect(mainAddress(MAIN, [manual, `${MAIN.split('?')[0]}?v=old`, MAIN])).toBe(MAIN);
        // With no <script> at its own address (a redirect), the first of its name, as before; with none, its own
        expect(mainAddress(MAIN.split('?')[0], [manual])).toBe(manual);
        expect(mainAddress(MAIN, ['https://ha.local/frontend_latest/app.js'])).toBe(MAIN);
        // Where it can't be told, the first <script> of its name, as before
        expect(mainAddress(undefined, ['https://ha.local/frontend_latest/app.js', manual, MAIN])).toBe(manual);
        expect(mainAddress(undefined, [])).toBeUndefined();
    });

    it('is none from another bundle, or with nothing to read', () => {
        expect(ownAddress(undefined, '@https://ha.local/local/community/ha-ani-weather-card/animated-weather-card-dev.js?v=1:1:5')).toBeUndefined();
        expect(ownAddress(undefined, 'Error\n    at https://ha.local/frontend_latest/app.js:1:5')).toBeUndefined();
        expect(ownAddress(undefined, undefined)).toBeUndefined();
        expect(ownAddress(undefined, '')).toBeUndefined();
    });
});

describe('the other bundles\' versions', () => {
    const ENTRIES = readdirSync(join(process.cwd(), 'src')).filter(f => /^animated-weather-card-.+\.ts$/.test(f)).map(f => f.replace(/\.ts$/, ''));

    it('are said by every one of them as it runs, under its file name', () => {
        expect(ENTRIES).toHaveLength(7);
        for (const name of ENTRIES) expect(readFileSync(join(process.cwd(), `src/${name}.ts`), 'utf8')).toContain(`sayVersion('${name}');`);
        // And each is one the build writes
        const build = readFileSync(join(process.cwd(), 'esbuild.config.js'), 'utf8');
        for (const name of ENTRIES) expect(build).toContain(`outfile: '${name}.js'`);
    });

    it('is the card\'s own version, once the bundle has run', async () => {
        delete window.AnimatedWeatherCardFileVersions;
        await import('../../src/animated-weather-card-planes');
        expect(window.AnimatedWeatherCardFileVersions).toEqual({ 'animated-weather-card-planes': CARD_VERSION });
    });

    it('is in each built bundle, so a rebuild follows a new version', () => {
        for (const name of ENTRIES) {
            const built = readFileSync(join(process.cwd(), `${name}.js`), 'utf8');
            expect(built.includes('AnimatedWeatherCardFileVersions'), name).toBe(true);
            expect(built.includes(`"${CARD_VERSION}"`), name).toBe(true);
        }
    });
});
