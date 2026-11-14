const STORAGE_KEY = 'llubi.split-percent';
const OUTPUT_STORAGE_KEY = 'llubi.output-split-percent';
const MIN_PERCENT = 20;
const MAX_PERCENT = 80;
const SPLITTER_WIDTH = 7;

export const SPLIT_STORAGE_KEYS = [STORAGE_KEY, OUTPUT_STORAGE_KEY];

export function setupSplitter(
  container: HTMLElement,
  splitter: HTMLElement,
  leftPane: HTMLElement,
): void {
  let percent = readPercent(STORAGE_KEY, 50);
  percent = clamp(percent);

  const apply = (value: number) => {
    percent = clamp(value);
    leftPane.style.flex = `0 0 calc(${percent}% - ${SPLITTER_WIDTH / 2}px)`;
    splitter.setAttribute('aria-valuenow', String(Math.round(percent)));
    splitter.setAttribute('aria-valuetext', `${Math.round(percent)}% editor width`);
  };
  apply(percent);

  let dragging = false;
  let dragRtl = false;
  const onPointerMove = (event: PointerEvent) => {
    if (!dragging) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const offset = dragRtl
      ? rect.right - event.clientX
      : event.clientX - rect.left;
    apply((offset / rect.width) * 100);
  };
  const finishDrag = (event: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    try {
      splitter.releasePointerCapture?.(event.pointerId);
    } catch {}
    document.body.classList.remove('resizing');
    writeStorage(STORAGE_KEY, percent);
  };

  splitter.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    dragging = true;
    dragRtl = getComputedStyle(container).direction === 'rtl';
    splitter.setPointerCapture(event.pointerId);
    document.body.classList.add('resizing');
    event.preventDefault();
  });
  splitter.addEventListener('pointermove', onPointerMove);
  splitter.addEventListener('pointerup', finishDrag);
  splitter.addEventListener('pointercancel', finishDrag);
  splitter.addEventListener('lostpointercapture', finishDrag);
  window.addEventListener('blur', () => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('resizing');
    writeStorage(STORAGE_KEY, percent);
  });

  splitter.addEventListener('dblclick', () => {
    apply(50);
    writeStorage(STORAGE_KEY, 50);
  });

  splitter.addEventListener('keydown', (event) => {
    if (
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowRight' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    )
      return;
    event.preventDefault();
    const rtl = getComputedStyle(container).direction === 'rtl';
    const forward =
      event.key === 'ArrowRight' ? !rtl : event.key === 'ArrowLeft' ? rtl : null;
    if (event.key === 'Home') apply(MIN_PERCENT);
    else if (event.key === 'End') apply(MAX_PERCENT);
    else apply(percent + (forward ? 2 : -2));
    writeStorage(STORAGE_KEY, percent);
  });
}

export function setupOutputSplitter(
  container: HTMLElement,
  splitter: HTMLElement,
  topPane: HTMLElement,
): void {
  const defaultPercent = 100 / 6;
  const minPercent = 15;
  const maxPercent = 85;
  let percent = readPercent(OUTPUT_STORAGE_KEY, defaultPercent);

  const apply = (value: number) => {
    percent = Math.min(maxPercent, Math.max(minPercent, value));
    topPane.style.flex = `0 0 calc(${percent}% - ${SPLITTER_WIDTH / 2}px)`;
    splitter.setAttribute('aria-valuenow', String(Math.round(percent)));
    splitter.setAttribute(
      'aria-valuetext',
      `${Math.round(percent)}% program output height`,
    );
  };
  apply(percent);

  let dragging = false;
  const finishDrag = (event: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    try {
      splitter.releasePointerCapture?.(event.pointerId);
    } catch {}
    document.body.classList.remove('resizing-output');
    writeStorage(OUTPUT_STORAGE_KEY, percent);
  };

  splitter.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    dragging = true;
    splitter.setPointerCapture(event.pointerId);
    document.body.classList.add('resizing-output');
    event.preventDefault();
  });
  splitter.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    const rect = container.getBoundingClientRect();
    if (rect.height <= 0) return;
    apply(((event.clientY - rect.top) / rect.height) * 100);
  });
  splitter.addEventListener('pointerup', finishDrag);
  splitter.addEventListener('pointercancel', finishDrag);
  splitter.addEventListener('lostpointercapture', finishDrag);
  window.addEventListener('blur', () => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('resizing-output');
    writeStorage(OUTPUT_STORAGE_KEY, percent);
  });
  splitter.addEventListener('dblclick', () => {
    apply(defaultPercent);
    writeStorage(OUTPUT_STORAGE_KEY, defaultPercent);
  });
  splitter.addEventListener('keydown', (event) => {
    if (
      event.key !== 'ArrowUp' &&
      event.key !== 'ArrowDown' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    )
      return;
    event.preventDefault();
    if (event.key === 'Home') apply(minPercent);
    else if (event.key === 'End') apply(maxPercent);
    else apply(percent + (event.key === 'ArrowDown' ? 2 : -2));
    writeStorage(OUTPUT_STORAGE_KEY, percent);
  });
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readPercent(key: string, fallback: number): number {
  const stored = readStorage(key);
  if (stored === null || stored.trim() === '') return fallback;
  const value = Number(stored);
  return Number.isFinite(value) ? value : fallback;
}

function writeStorage(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {}
}

function clamp(value: number): number {
  return Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, value));
}
