// svertikGL: svertik scenes painted with the GPU. For now the engine evaluates each frame on the CPU and svertikGL
// paints it (fills and strokes as triangles); effects move to the GPU one by one.
export { createGLView, type GLView, type GLViewOptions } from './view';
export { meshesOf, disposeMeshes, fanGeometry, flatten, strokeGeometry, paintOf, type Paint } from './meshes';
export { createPainter, type Painter, type PainterStats } from './painter';
export { localMatrix, project, affine4 } from './place';
export { deferredNoise, permutation } from './deform';
export { glModifiers } from './modifiers';
export { deferredEach, copyOf, eachBatchOf, type EachBatch, type EachCopy } from './each';
export { deferredEvent } from './event';
export { createFormulas, evaluateFormula, formulaNode, type Formula, type Formulas, type FormulaNodes, type Columns, type ElementField, type Op } from './formula';
export { wireGeometry, type WireOptions } from './wire';
