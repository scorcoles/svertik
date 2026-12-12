import { VARIABLE_EVENT } from '@svertik/ui';
import type { VariableUse } from '@svertik/engine';

/**
 * Goes to a use of a variable picked in its list: the object or effect that reads it (selected, in the Stack tab), or
 * the other document variable whose formula reads it (lit in the Document tab's list; a prop's, in its own list).
 */
export function showUse(use: VariableUse, documentVariable: boolean) {
  if (use.node && !(use.variable && !use.effect && use.param.startsWith('props.'))) {
    window.dispatchEvent(new CustomEvent('sv-select-use', { detail: { id: use.effect ?? use.node } }));
  } else if (use.variable) {
    window.dispatchEvent(new CustomEvent(documentVariable ? VARIABLE_EVENT : 'sv-prop-show', { detail: { name: use.variable } }));
  }
}
