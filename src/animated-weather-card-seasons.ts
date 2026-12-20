// Entry point for the lazy-loaded seasons bundle.
//
// The main bundle carries only the calendar (seasons.ts). A weather card with `seasonal` on injects a <script> for
// this bundle the first time a season runs; loading it hands the drawings to the card through a window global (the
// two bundles don't share a module scope).

import { attachLights, attachSeasons } from './seasons-overlay';
import { sayVersion } from './bundles';

sayVersion('animated-weather-card-seasons');

window.AnimatedWeatherCardSeasons = { attach: attachSeasons, lights: attachLights };
