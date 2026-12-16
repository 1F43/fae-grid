/** Provides grid group, group grid rows, and roots for grouping. */

export type GridGroup<T, Label> = {
    id: string;
    label: Label;
    depth: number;
    rows: T[];
    directRows: T[];
    children: GridGroup<T, Label>[];
  };

export function groupGridRows<T, Label>(rows: readonly T[], getPath: (row: T) => readonly { id: string; label: Label }[]) {
  const roots: GridGroup<T, Label>[] = [];
  const groupsById = new Map<string, GridGroup<T, Label>>();
  const ungrouped: T[] = [];
  rows.forEach((row) => {
    const path = getPath(row).filter((segment) => Boolean(segment.id));
    if (!path.length) {
      ungrouped.push(row);
      return;
    }
    let parentId = '';
    let parent: GridGroup<T, Label> | null = null;
    for (const [depth, segment] of path.entries()) {
      const id = `${parentId}/${encodeURIComponent(segment.id)}`;
      let group = groupsById.get(id);
      if (!group) {
        group = { id, label: segment.label, depth, rows: [], directRows: [], children: [] };
        groupsById.set(id, group);
        if (parent) parent.children.push(group);
        else roots.push(group);
      }
      group.rows.push(row);
      parent = group;
      parentId = id;
    }
    parent?.directRows.push(row);
  });

  return { roots, ungrouped, groupsById };
}
