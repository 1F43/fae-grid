/** Installs browser shims and shared setup for the test runner. */

import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => cleanup());

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver = MockResizeObserver as typeof ResizeObserver;
globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => (
  setTimeout(callback, 0) as unknown as number
);
globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
