import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createVirtualRows } from '../dist/dom/virtualRows.js';
import { RowOffsets } from '../dist/dom/rowOffsets.js';

test('height changes preserve exact row boundaries and the end of the list', () => {
  const heights = Array.from({ length: 73 }, (_, i) => 10 + (i % 7) / 2);
  const offsets = new RowOffsets(heights.map((_, i) => String(i)), key => heights[key]);
  for (const [index, delta] of [[0, 3], [64, -2], [72, 8], [0, -3]]) {
    heights[index] += delta;
    offsets.adjust(index, delta);
    let top = 0;
    for (const [i, height] of heights.entries()) {
      assert.equal(offsets.top(i), top);
      assert.equal(offsets.at(top), i);
      top += height;
      assert.equal(offsets.at(top - 0.25), i);
    }
    assert.equal(offsets.top(heights.length), top);
    assert.equal(offsets.at(top), heights.length);
  }
});

test('resizing one row preserves the anchor without estimating the whole list again', t => {
  const { window } = new JSDOM('<main><section></section></main>');
  const callbacks = new Map();
  window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(element) { callbacks.set(element, this.callback); }
    unobserve(element) { callbacks.delete(element); }
    disconnect() { callbacks.clear(); }
  };
  const viewport = window.document.querySelector('main');
  const content = viewport.firstElementChild;
  Object.defineProperty(viewport, 'clientHeight', { value: 60 });
  const rows = createVirtualRows(viewport, content, () => ({
    element: window.document.createElement('input'), update() {},
  }));
  t.after(() => { rows.dispose(); window.close(); });
  const keys = Array.from({ length: 10000 }, (_, i) => String(i));
  let estimates = 0;
  viewport.scrollTop = 45;
  rows.set(keys, 20, 2, true, false, () => { estimates++; return 20; });
  const editor = content.firstElementChild;
  editor.focus();
  estimates = 0;
  callbacks.get(editor)([{ target: editor, borderBoxSize: [{ blockSize: 30 }] }]);
  assert.ok(estimates < 20);
  assert.equal(viewport.scrollTop, 55);
  assert.equal(rows.topOf('9999'), 199990);
  assert.deepEqual(rows.visibleKeys(), ['2', '3', '4', '5']);
  rows.reveal('9999');
  assert.equal(window.document.activeElement, editor);
  assert.equal(content.firstElementChild, editor);
  editor.blur();
  viewport.dispatchEvent(new window.Event('scroll'));
  assert.equal(editor.isConnected, false);
  rows.set(keys, 24, 2, false);
  assert.equal(rows.topOf('9999'), 239976);
});
