import { mapSubPaths } from '../geometry';
import { manualPathParts, simplifySubPath } from '../manual-path';
import { defineModifier } from '../modifier';

/**
 * Redraws every path with fewer points: smooth curves that stay within Tolerance px of the drawing, with a
 * corner wherever it turns more than Corner angle. For a hand-drawn stroke, an imported SVG with too many
 * points, a traced outline. On a Path, its Apply writes the result into the Path's own points.
 */
export const simplify = defineModifier({
  type: 'simplify',
  label: 'Simplify',
  kind: 'deformer',
  params: {
    tolerance: { type: 'number', default: 2, min: 0, max: 100, step: 0.1, unit: 'px', label: 'Tolerance', sliderCurve: 'quadratic', random: [0.5, 12] },
    corner: { type: 'number', default: 70, min: 0, max: 180, step: 1, unit: '°', label: 'Corner angle', ramp: false },
  },
  apply(geo, p) {
    if (p.tolerance <= 0) return geo;
    return mapSubPaths(geo, (sp) => {
      const contour = simplifySubPath(sp, p.tolerance, p.corner);
      return (contour && manualPathParts([contour])[0]) ?? sp;
    });
  },
});
