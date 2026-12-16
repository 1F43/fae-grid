/** Provides property category, index property schema, and visibility for property groups. */

import type { PropertyGridSchemaItem } from './propertySchema.js';

export const propertyCategory = (property: PropertyGridSchemaItem) => property.category?.trim() || 'General';

export function indexPropertySchema<P extends PropertyGridSchemaItem>(schema: readonly P[], locale: string) {
  return {
    descriptors: new Map(schema.map(property => [property.id, property])),
    dependencies: [...new Set(schema.flatMap(property => property.visibleWhen ? [property.visibleWhen.propertyId] : []))],
    searchText: new Map(schema.map(property => [property.id,
      [property.label, property.id, property.category ?? '', property.description ?? ''].map(text => text.toLocaleLowerCase(locale))])),
  };
}

export function propertyGroups<P extends PropertyGridSchemaItem>(schema: readonly P[], search: string,
  metadata: ReturnType<typeof indexPropertySchema<P>>, visibilityValues: readonly unknown[]) {
  const visibility = new Map(metadata.dependencies.map((id, index) => [id, visibilityValues[index]]));
  const groups = new Map<string, P[]>();
  for (const property of schema) {
    if (property.visible === false || property.visibleWhen && !Object.is(visibility.get(property.visibleWhen.propertyId), property.visibleWhen.equals)) continue;
    if (search && !metadata.searchText.get(property.id)!.some(text => text.includes(search))) continue;
    const category = propertyCategory(property);
    const group = groups.get(category);
    if (group) group.push(property);
    else groups.set(category, [property]);
  }
  return groups;
}
