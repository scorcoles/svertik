// For the apps' Vite configs: three.js from its sources rather than its prebuilt bundles, so that what svertikGL
// doesn't use (the WebGL2 fallback, the lit materials) is left out of the download (~50 KB gzip less). Every import
// goes to the same copy: three's classes are compared by identity.
import { fileURLToPath } from 'node:url';

const THREE = fileURLToPath(new URL('./node_modules/three/src/', import.meta.url));

export const threeFromSources = [
  { find: /^three$/, replacement: `${THREE}Three.Core.js` },
  { find: /^three\/webgpu$/, replacement: `${THREE}Three.WebGPU.js` },
  { find: /^three\/tsl$/, replacement: `${THREE}Three.TSL.js` },
  { find: /^three\/src\//, replacement: THREE },
];
