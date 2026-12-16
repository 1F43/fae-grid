/** Renders grid menu actions and supplies the attributes needed by the popup. */

import type { ContextMenuItem } from '@fae-suite/ui/overlays';
import type { GridCommand } from '../../data/menu.js';
import { commandPaths, menuEntries } from '../../dom/menuCommands.js';
export function reactMenuItems(
  commands: readonly GridCommand[],
  custom: ContextMenuItem[] = [],
): ContextMenuItem[] {
  const items: ContextMenuItem[] = menuEntries(commands, (name) => (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={commandPaths[name]} />
    </svg>
  ));
  if (custom.length) items.push({ separator: true }, ...custom);
  return items;
}
