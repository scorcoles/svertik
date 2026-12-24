export * from './geometry';
export * from './paths';
export { outlineFromAlpha } from './outline-image';
export { interaction } from './interaction';
export * from './outline-samples';
export { rasterize } from './modifiers/flow';
export { SAND_MASK } from './modifiers/sand';
export { importSVG, parsePathData } from './import';
export { toSVG, toPathData, renderInto, gradientDefs, type ToSVGOptions } from './render';
export { fillCrosses, overlappingFills, mergeOverlaps } from './overlaps';
export { objectsAt, type Places } from './hit-test';
export { mountCanvas, type Renderer, type ExternalPainter, type Mounted } from './canvas';
export * from './modifier';
export { NO_ADJUST, composeAdjust, adjustMarkup, adjustCurve, adjustPixel, type ImageAdjust } from './adjust';
export * from './units';
export { createEngine, type Engine, type EngineOptions, type StackInput, type ModifierInstance } from './engine';
export * from './document';
export { SOLID_BENDERS, spaceBefore, unfitIn3d } from './in3d';
export { bakeNode, objectToPaths, outlineNode } from './pack';
export { attachSources, detachBakes, detachSources, missingSources, resolveSources } from './sources';
export { toLottie, type LottieExport } from './lottie';
export { toAnimatedSVG, type AnimatedSVGExport } from './animsvg';
export { analyzeMotion, type MotionAnalysis, type MotionLayer } from './motion';
export { bakeCheck, bakeSimulation, BakeError, type Bake, type BakeOptions } from './bake';
export * from './matrix';
export * from './shapes';
export { packModel, unpackModel, type Model3D, type ModelPart } from './model3d';
export { readGlb, GlbError, type GlbLeft, type GlbModel, type GlbOptions, type GlbProblem } from './glb';
export { objectValues, readsObjects, renameReferences, renameVariable, sceneNames, systemName, variableUses, type SceneNames, type VariableUse } from './object-names';
export { resizeOffset, resizeShapeParams, shapeResizes } from './resize';
export * from './fonts';
export * from './animation';
export * from './expression';
export * from './light';
export * from './interactions';
export { validateScene, type SceneReport } from './validate';
export * from './modifiers';
export { rng, noise2D, layeredNoise2D, noiseLayers, NOISE_LAYER_SHIFT } from './random';
export { startStackProfile, stopStackProfile, type StackCost } from './stack-profile';
export { wireColors, wireBodyKinds, updateWirePatterns, highlightWireRange, wireSelectionPalette, wirePalette, wireCSS, installWire, type WireOptions } from './wire';
export { effectGuides, drawGuides, type EffectGuide } from './guides';
export { brightnessAt, onPicturesRead, picturePixels, readPicture, setPictureReader, type Pixels } from './brightness';
export { parseColor, toHex, rgbToHsl, hslToRgb, mixColor, rgbToOklab, oklchToRgb } from './color';
export * from './palettes';
export * from './palette-files';
export { effectDescriptions, shapeDescriptions } from './descriptions';
export { initKernels, kernels, type Kernels, type MetaballInput, type MetaballShape } from './kernels';

export { compositionParams, compositionTime } from './composition';

export { mouseParams, createMouseInstances, type MouseEventKind } from './mouse';

export * from './manual-path';
export { parsePatch, withCharacter, SOUND_MATERIALS, SOUND_PRESETS, PATCH_INSTRUMENTS, PATCH_EFFECTS, type SoundPatch } from './tone-patch';
export { createImpactAudio, renderImpactAudio, type ImpactAudio } from './impact-audio';
export { spotAmount, spotsOf, MAX_SPOTS } from './area-field';
export { blurLevels } from './modifiers/filters';
export { edgesOf as outlineEdges, fieldValues } from './inflate-field';
export { glitchHash, glitchMoment, rgbJump, rgbShift } from './glitch-signal';

// The view of Extrude's solids (the editor's Depth handle follows it).
export { solidView, turned, projected, type Face } from './modifiers/extrude';
export { transformGeo } from './document';
export { LIGHT_DEFAULTS } from './scene';
export { FIELD_CELLS, type SolidField, type SolidWall } from './solidfield';
export { bendsMove, LAYER_SHIFT, MOST_CUTS, NOISE_GAIN, type SolidBend } from './solidbend';
export { bakedOf, settled } from './solidmesh';
export { movedSolids } from './solidmove';
export { asFaces, inverseRows, isOneSolid, keepingWhole, MOST_LAMPS, noteSolidFaces, solidBatchOf, solidsApart, takeSolidFaces, type Lamp, type SolidBatch } from './solidshape';
export { solidOutlines } from './modifiers/gravity-collisions';
export { gravityPull } from './modifiers/gravity';
export { coreOf, FALL_SOLIDS, gravityRoom, gravityRoomInSpace, type FallSpec, type FallWorld } from './modifiers/gravity3d';

// Marble on a solid: its surface laid out flat, its faces showing what runs on it (svertikGL's marble.ts).
export { colouredSolids, solidsOf } from './solidpaint';
export { flatModels } from './solidflat';
export { discsOf, MOST_DISCS, type Discs } from './discs';
export { solidSheet, pouredSolid, type Sheet } from './liquid3d';
export { marbleFill } from './modifiers/marble';
