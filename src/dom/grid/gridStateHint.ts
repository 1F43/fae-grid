/** Provides icon tone for grid state hint using tone and content. */

import { attachHintMessage } from '@fae-suite/ui/hint-message';

export function gridStateHint(doc: Document, tone: string, message: string | Node) {
  const hint = doc.createElement('div');
  const iconTone = tone === 'error' || tone === 'warning' || tone === 'success' ? tone : 'info';
  attachHintMessage(hint, {
    tone: iconTone,
    content: message,
    className: tone === iconTone ? 'app-hint-message--panel' : 'app-hint-message--panel app-hint-message--' + tone,
  });
  hint.removeAttribute('role');
  return hint;
}
