// svertikGL: svertik scenes painted with the GPU. For now the engine evaluates each frame on the CPU and svertikGL
// paints it (fills and strokes as triangles); effects move to the GPU one by one.
export { createGLView, type GLView, type GLViewOptions } from './view';
export { meshesOf, disposeMeshes, fanGeometry, flatten, strokeGeometry, paintOf, type Paint } from './meshes';
export { createPainter, type Painter, type PainterStats } from './painter';
export { localMatrix, project, affine4 } from './place';
export { glModifiers, deferredNoise, permutation } from './deform';
