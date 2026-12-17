// What the panel of Shape offers (ShapeValues.svelte): the parameters of a shape that can change copy by copy.
import { isNumericExpression, type ParamSchema, type ParamSpec } from '@svertik/engine';

const isNumeric = (spec: ParamSpec | undefined) => spec?.type === 'number' || spec?.type === 'angle';

/** The shape's numeric parameters, with their labels. */
export const shapeValueParams = (schema: ParamSchema): { value: string; label: string }[] =>
  Object.entries(schema).filter(([, spec]) => isNumeric(spec)).map(([value, spec]) => ({ value, label: spec.label ?? value.charAt(0).toUpperCase() + value.slice(1) }));

/** The value a parameter starts at when it is added: the one the object has now (a formula's number), or its default. */
export function shapeValueStart(spec: ParamSpec | undefined, own: unknown): number {
  const now = isNumericExpression(own) ? own.fallback : own;
  if (typeof now === 'number' && Number.isFinite(now)) return now;
  return isNumeric(spec) && typeof spec!.default === 'number' ? spec!.default : 0;
}
