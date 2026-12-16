/** Renders data grid cell presentation in React and forwards grid adaptive date time events to the caller. */

import React, { type ReactNode } from 'react';
import { Tooltip } from '@fae-suite/ui/tooltip/react';
import {cellText} from '../../data/cellText.js';
import type { DataGridCellContext, DataGridColumn, DataGridInlineEditor } from './DataGrid.types.js';

export { formatEditorValue as formatDataGridEditorValue } from '../../dom/inlineEditor.js';

function presentationText(content: ReactNode): string | undefined {
  if (typeof content === 'string' || typeof content === 'number' || typeof content === 'bigint') return String(content);
  if (Array.isArray(content)) return content.map(presentationText).join('');
  if (React.isValidElement<{ children?: ReactNode }>(content)) return presentationText(content.props.children);
  return undefined;
}

/** The same value presentation is used by table cells and local/remote filter choices. */
export function getDataGridCellPresentation<T>(
  column: DataGridColumn<T>,
  value: unknown,
  customContent: ReactNode,
  locale: string,
  numberFormatter: Intl.NumberFormat,
  dateTimeVariant?: 'full' | 'compact',
): { content: ReactNode; text: string } {
  const {full,compact}=cellText(column.dataType,value,locale,numberFormatter,column.adaptiveDateTime);
  if (column.dataType === 'datetime' && column.adaptiveDateTime !== false) {
    if(compact!==undefined){
      // Match the table's existing adaptive behavior for primitive/custom cell content.
      const fullContent = customContent == null || typeof customContent === 'string' || typeof customContent === 'number'
        ? full : customContent;
      if (dateTimeVariant) {
        const content = dateTimeVariant === 'compact' ? compact : fullContent;
        return { content, text: presentationText(content) ?? full };
      }
      return {
        text: presentationText(fullContent) ?? full,
        content: <Tooltip content={full}>
          <div className="data-grid-adaptive-date-time">
            <div className="is-full">{fullContent}</div>
            <div className="is-compact">{compact}</div>
          </div>
        </Tooltip>,
      };
    }
    const content = customContent ?? String(value ?? '');
    return { content, text: presentationText(content) ?? String(value ?? '') };
  }
  const content=column.cell?customContent:full;
  return { content, text: presentationText(content) ?? String(value ?? '') };
}
