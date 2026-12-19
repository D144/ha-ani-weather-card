import { WebGLFrozen } from './frozen-webgl';
import { mountWebGLParticles } from './precipitation-webgl';
import { WebGLRain } from './rain-webgl';
import type { FrozenOptions } from './frozen-webgl';
import type { RainOptions } from './rain-webgl';
import type { RainKind } from './types';
import { sayVersion } from './bundles';

sayVersion('animated-weather-card-webgl');

const webgl = {
    rain(card: HTMLElement, layer: Element, options: RainOptions, color: string, kind: RainKind, count: number, fallback: () => void) {
        return mountWebGLParticles(card, layer, 'rain', options.spill,
            (surface, batch) => new WebGLRain(surface, batch, options),
            renderer => renderer.resizePopulation(kind, count, true), fallback, color);
    },
    frozen(card: HTMLElement, layer: Element, options: FrozenOptions, count: number, fallback: () => void) {
        return mountWebGLParticles(card, layer, options.kind, options.spill,
            (surface, batch) => new WebGLFrozen(surface, batch, options),
            renderer => renderer.resizePopulation(count, true, true), fallback,
            options.kind === 'sleet' ? '#e8f4fd' : undefined);
    },
};

declare global {
    interface Window {
        AnimatedWeatherCardWebGL?: typeof webgl;
    }
}

window.AnimatedWeatherCardWebGL = webgl;
