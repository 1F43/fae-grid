/** Provides theme values for export. */

const paper = '#FFFFFF';

export const exportPalette = {
  text: '#202B3C',
  paper,
  header: '#253047',
  headerText: paper,
  alternateRow: '#F4F6FA',
  border: '#DCE3EC',
};

export const spreadsheetTheme = Object.freeze({
  fontFamily: 'Arial',
  fontSize: 11,
  rowHeight: 24,
  headerHeight: 30,
  lineHeight: 15,
  palette: exportPalette,
});
