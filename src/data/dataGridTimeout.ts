/** Caps request timeout delays at the largest value supported by a JavaScript timer. */

const MAXIMUM_TIMER_DELAY = 2_147_483_647;

/** Keep long deadlines from overflowing the browser's signed 32-bit timer delay. */
export function dataGridTimeout(callback: () => void, milliseconds: number): () => void {
  const deadline = Date.now() + milliseconds;
  const check = () => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) callback();
    else timer = setTimeout(check, Math.min(remaining, MAXIMUM_TIMER_DELAY));
  };
  let timer = setTimeout(check, Math.min(Math.max(0, milliseconds), MAXIMUM_TIMER_DELAY));
  return () => clearTimeout(timer);
}
