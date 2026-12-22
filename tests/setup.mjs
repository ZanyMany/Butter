import { createRequire } from 'node:module';
globalThis.THREE = createRequire(import.meta.url)('../vendor/three.min.js');
