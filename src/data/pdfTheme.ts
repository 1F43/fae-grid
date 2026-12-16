/** Provides theme values for pdf. */

import { exportPalette } from './exportTheme.js';

export const pdfTheme = {
  text: exportPalette.text,
  muted: '#56647A',
  paper: exportPalette.paper,
  header: exportPalette.header,
  headerText: exportPalette.headerText,
  alternateRow: exportPalette.alternateRow,
  border: exportPalette.border,
  margin: 12,
  padding: 2.5,
  footerHeight: 18,
  lineHeight: 4.5,
  borderWidth: .15,
  titleSize: 16,
  fontSize: 9,
  footerSize: 8,
};
