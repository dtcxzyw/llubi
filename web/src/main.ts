import './styles.css';

import {
  createEditor,
  createLlvmHighlighter,
  type EditorController,
} from './editor';
import type {
  BuildInfo,
  CompletionCatalog,
  Diagnostic,
  ExampleEntry,
  LangRefIndex,
  LangRefReference,
  LicenseCatalog,
  RunOptions,
  RunResult,
  TraceEntry,
  WorkerRequest,
  WorkerResponse,
} from './protocol';
import {
  DEFAULT_OPTIONS,
  isCompletionCatalog,
  isExampleCatalog,
  isWorkerResponse,
} from './protocol';
import { HELLO_IR, UB_IR } from './samples';
import {
  SPLIT_STORAGE_KEYS,
  setupOutputSplitter,
  setupSplitter,
} from './split';

const STORAGE_IR = 'llubi.ir';
const STORAGE_OPTIONS = 'llubi.options';
const STORAGE_AUTO_RUN = 'llubi.auto-run';
const STORAGE_THEME = 'llubi.theme';

const runButton = byId<HTMLButtonElement>('run');
const stopButton = byId<HTMLButtonElement>('stop');
const modeAuto = byId<HTMLButtonElement>('mode-auto');
const modeManual = byId<HTMLButtonElement>('mode-manual');
const statusElement = byId<HTMLElement>('status');
const statusLive = byId<HTMLElement>('status-live');
const dialogStatus = byId<HTMLElement>('dialog-status');
const paramsToggle = byId<HTMLButtonElement>('params-toggle');
const paramsPanel = byId<HTMLElement>('params');
const langRefBar = byId<HTMLElement>('langref');
const paramTooltip = byId<HTMLElement>('param-tooltip');
const copyStatus = byId<HTMLElement>('copy-status');
const checkLinesSource = byId<HTMLElement>('check-lines-source');
const skipLink = byId<HTMLAnchorElement>('skip-link');
const paramHelpDescriptions = byId<HTMLElement>('param-help-descriptions');
const licensesToggle = byId<HTMLButtonElement>('licenses-toggle');
const licensesDialog = byId<HTMLDialogElement>('licenses-dialog');
const licensesClose = byId<HTMLButtonElement>('licenses-close');
const licensesBody = byId<HTMLElement>('licenses-body');
const paramsReset = byId<HTMLButtonElement>('params-reset');
const paramsClearStorage = byId<HTMLButtonElement>('params-clear-storage');
const entryInput = byId<HTMLInputElement>('opt-entry');
const entryCombo = byId<HTMLElement>('entry-combo');
const entryToggle = byId<HTMLButtonElement>('entry-toggle');
const entryMenu = byId<HTMLUListElement>('entry-menu');
const examplesToggle = byId<HTMLButtonElement>('examples-toggle');
const examplesPanel = byId<HTMLElement>('examples-panel');
const examplesClose = byId<HTMLButtonElement>('examples-close');
const examplesFilter = byId<HTMLInputElement>('examples-filter');
const examplesBuiltin = byId<HTMLUListElement>('examples-builtin');
const examplesTests = byId<HTMLUListElement>('examples-tests');
const examplesBuiltinTitle = byId<HTMLElement>('examples-builtin-title');
const examplesTestsTitle = byId<HTMLElement>('examples-tests-title');
const examplesEmpty = byId<HTMLElement>('examples-empty');
const examplesError = byId<HTMLElement>('examples-error');
const examplesStatus = byId<HTMLElement>('examples-status');
const outputElement = byId<HTMLElement>('output');
const printOutput = byId<HTMLElement>('print-output');
const otherOutput = byId<HTMLElement>('other-output');
const outputResizer = byId<HTMLElement>('output-resizer');
const outputMeta = byId<HTMLElement>('output-meta');
const runCommandElement = byId<HTMLButtonElement>('run-command');
const runCommandText = byId<HTMLElement>('run-command-text');
const copyRunButton = byId<HTMLButtonElement>('copy-run');
const copyChecksButton = byId<HTMLButtonElement>('copy-checks');
const generateTestButton = byId<HTMLButtonElement>('generate-test');
const reportBugButton = byId<HTMLButtonElement>('report-bug');
const editorMeta = byId<HTMLElement>('editor-meta');
const buildInfoElement = byId<HTMLElement>('build-info');
const themeSelect = byId<HTMLSelectElement>('theme-select');
const splitElement = byId<HTMLElement>('split');
const splitter = byId<HTMLElement>('splitter');
const leftPane = document.querySelector<HTMLElement>('.editor-pane');
const editorStack = document.querySelector<HTMLElement>('.editor-stack');
const EXAMPLES_OVERLAY_REM = 36;

if (!leftPane) throw new Error('editor pane is missing');
if (!editorStack) throw new Error('editor stack is missing');
const editorPane = leftPane;
const editorStackElement = editorStack;

const optionInputs = {
  entryFunction: entryInput,
  fakeArgv0: byId<HTMLInputElement>('opt-argv0'),
  argv: byId<HTMLTextAreaElement>('opt-argv'),
  maxMemMiB: byId<HTMLInputElement>('opt-max-mem'),
  maxSteps: byId<HTMLInputElement>('opt-max-steps'),
  maxStackDepth: byId<HTMLInputElement>('opt-max-stack'),
  vscale: byId<HTMLInputElement>('opt-vscale'),
  seed: byId<HTMLInputElement>('opt-seed'),
  undefBehavior: byId<HTMLSelectElement>('opt-undef'),
  nanBehavior: byId<HTMLSelectElement>('opt-nan'),
  deterministic: byId<HTMLInputElement>('opt-deterministic'),
  fuseFMulAdd: byId<HTMLInputElement>('opt-fuse'),
  disableVerify: byId<HTMLInputElement>('opt-verify'),
};

interface NumericScale {
  input: HTMLInputElement;
  min: number;
  max: number;
  factor: number;
  fallback: number;
  powerOfTwo?: boolean;
}

const MAX_U32 = 4_294_967_295;
const numericScales: NumericScale[] = [
  {
    input: optionInputs.maxMemMiB,
    min: 1,
    max: 2047,
    factor: 2,
    fallback: DEFAULT_OPTIONS.maxMemMiB,
  },
  {
    input: optionInputs.maxSteps,
    min: 0,
    max: MAX_U32,
    factor: 10,
    fallback: DEFAULT_OPTIONS.maxSteps,
  },
  {
    input: optionInputs.maxStackDepth,
    min: 0,
    max: MAX_U32,
    factor: 2,
    fallback: DEFAULT_OPTIONS.maxStackDepth,
  },
  {
    input: optionInputs.vscale,
    min: 1,
    max: MAX_U32,
    factor: 2,
    fallback: DEFAULT_OPTIONS.vscale,
    powerOfTwo: true,
  },
  {
    input: optionInputs.seed,
    min: 0,
    max: MAX_U32,
    factor: 2,
    fallback: DEFAULT_OPTIONS.seed,
  },
];

type ThemeChoice =
  | 'system'
  | 'light'
  | 'dark'
  | 'colorblind'
  | 'high-contrast';

const THEME_CHOICES: ThemeChoice[] = [
  'system',
  'light',
  'dark',
  'colorblind',
  'high-contrast',
];
const systemDarkTheme = window.matchMedia('(prefers-color-scheme: dark)');

let options = loadOptions();
let autoRun = getStorage(STORAGE_AUTO_RUN) !== 'false';
let themeChoice: ThemeChoice = 'system';
let scheduled: number | undefined;
let activeId = 0;
let busy = false;
let runTimeout: number | undefined;
let workerLoadTimeout: number | undefined;
let worker: Worker | null = null;
let definedFunctions: string[] = [];
let entryMatches: string[] = [];
let entryActiveIndex = -1;
let entryMenuOpen = false;
let activeRunOptions: RunOptions | null = null;
let activeRunIR = '';
let inputVersion = 0;
let activeRunVersion = 0;
let lastCheckLines = '';
let lastRunIR = '';
let lastRunOptions: RunOptions = options;
let lastRunResult: RunResult | null = null;
let lastRunCrash: string | null = null;
let currentBuildInfo: BuildInfo | null = null;
let langRefIndex: LangRefIndex | null = null;
let langRefLoaded = false;
let licenseCatalog: LicenseCatalog | null = null;
let licenseCatalogPromise: Promise<LicenseCatalog> | null = null;
let testExamples: ExampleEntry[] = [];
let examplesLoaded = false;
let examplesLoading = false;
const copyFeedbackTimers = new WeakMap<HTMLButtonElement, number>();
let copyStatusTimer: number | undefined;
let lastCopyStatus = '';
let suppressOutputSync = false;
let outputRenderToken = 0;
let outputStale = false;
let pendingOutputFocus: OutputFocus | null = null;
let checkLinesFocusReturn: HTMLButtonElement | null = null;
let refreshToolbarTabStop: () => void = () => {};
let runCommandOverflowObserver: ResizeObserver | null = null;
let pendingIRStorage: number | undefined;
let pendingIRValue = '';
let examplesOverlay = false;
let examplesLoadFailed = false;
let examplesStatusTimer: number | undefined;
let lastExamplesAnnouncement = '';
let paramsClearStatusTimer: number | undefined;
const traceRowsByLine = new Map<number, HTMLElement>();
const printRowsByLine = new Map<number, HTMLElement>();
const exampleTruncationObserver = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const item = entry.target as HTMLElement;
    item.classList.toggle(
      'is-truncated',
      item.scrollWidth > item.clientWidth,
    );
  }
});

const BUILTIN_EXAMPLES: ExampleEntry[] = [
  { name: 'Hello world', ir: HELLO_IR },
  { name: 'UB: free out of bounds', ir: UB_IR },
];

const initialIR = getStorage(STORAGE_IR) ?? HELLO_IR;
let editor: EditorController;
let highlightLlvm: (text: string) => DocumentFragment = (text) => {
  const fragment = document.createDocumentFragment();
  fragment.append(document.createTextNode(text));
  return fragment;
};

void start();

async function start(): Promise<void> {
  setupTheme();
  setupParameterHelp();
  void loadBuildInfo();
  const langRefRequest = loadLangRefIndex();
  const catalog = await loadCompletionCatalog();
  highlightLlvm = createLlvmHighlighter(catalog);
  editor = createEditor(
    byId('editor'),
    initialIR,
    onEditorChange,
    catalog,
    revealTraceForLine,
    onEditorLineSelected,
    () => {
      if (!licensesDialog.open) runNow();
    },
  );

  const examplesOverlayObserver = new ResizeObserver(updateExamplesOverlay);
  examplesOverlayObserver.observe(editorPane);
  updateExamplesOverlay();

  skipLink.addEventListener('click', (event) => {
    event.preventDefault();
    focusEditor();
  });

  setupToolbarKeyboard();
  runCommandOverflowObserver = new ResizeObserver(updateRunCommandOverflow);
  runCommandOverflowObserver.observe(runCommandElement);
  setupSplitter(splitElement, splitter, editorPane);
  setupOutputSplitter(outputElement, outputResizer, printOutput.parentElement!);
  applyOptionsToForm(options);
  applyRunMode(autoRun);
  updateEditorMeta();
  onEditorLineSelected(1);
  renderEmpty();
  updateRunCommand(options, null);
  setCheckLines('');
  if (autoRun) scheduleRun(0);
  else runNow();

  void langRefRequest.then((langref) => {
    langRefIndex = langref;
    langRefLoaded = true;
    const line = editor.view.state.doc.lineAt(
      editor.view.state.selection.main.head,
    ).number;
    updateLangRefForLine(line);
  });

  runButton.addEventListener('click', () => runNow());
  stopButton.addEventListener('click', stopRun);
  modeAuto.addEventListener('click', () => setRunMode(true));
  modeManual.addEventListener('click', () => setRunMode(false));
  paramsToggle.addEventListener('click', () => {
    setParamsOpen(paramsPanel.hidden);
  });
  paramsReset.addEventListener('click', () => {
    options = { ...DEFAULT_OPTIONS };
    applyOptionsToForm(options);
    saveOptions();
    inputVersion += 1;
    outputStale = true;
    setCheckLines('');
    queueMicrotask(() => editor.clearDiagnostics());
    updateRunCommand(options, null);
    scheduleRun(0);
  });
  paramsClearStorage.addEventListener('click', clearSavedData);
  examplesToggle.addEventListener('click', toggleExamplesPanel);
  examplesClose.addEventListener('click', () => closeExamplesPanel(true));
  examplesFilter.addEventListener('input', renderExamples);
  for (const list of [examplesBuiltin, examplesTests]) {
    list.addEventListener('keydown', onExampleListKeydown);
    list.addEventListener('focusin', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
        '.example-item',
      );
      if (button) setExampleListTabStop(list, button);
    });
  }
  document.addEventListener('pointerdown', (event) => {
    if (licensesDialog.open) return;
    if (!examplesPanel.classList.contains('is-open')) return;
    const target = event.target as Node;
    if (examplesPanel.contains(target) || examplesToggle.contains(target))
      return;
    closeExamplesPanel(false);
  });
  document.addEventListener('keydown', (event) => {
    if (licensesDialog.open || event.defaultPrevented) return;
    if (event.key === 'Escape' && examplesPanel.classList.contains('is-open')) {
      event.preventDefault();
      closeExamplesPanel(false);
    }
  });
  document.addEventListener('keydown', (event) => {
    if (licensesDialog.open || event.defaultPrevented) return;
    if (
      event.key === 'Escape' &&
      !paramsPanel.hidden &&
      !entryMenuOpen &&
      (paramsPanel.contains(document.activeElement) ||
        document.activeElement === paramsToggle)
    ) {
      event.preventDefault();
      paramsToggle.focus();
      setParamsOpen(false);
    }
  });
  document.addEventListener('scroll', positionEntryMenu, {
    capture: true,
    passive: true,
  });
  window.addEventListener('resize', positionEntryMenu);
  window.visualViewport?.addEventListener('resize', positionEntryMenu);
  window.visualViewport?.addEventListener('scroll', positionEntryMenu);
  setupCopyCommands();
  generateTestButton.addEventListener('click', () => {
    void copyText(buildFullTest(), generateTestButton);
  });
  reportBugButton.addEventListener('click', openBugReport);
  licensesToggle.addEventListener('click', openLicensesDialog);
  licensesClose.addEventListener('click', () => licensesDialog.close());
  setupDialogLightDismiss(licensesDialog);
  licensesDialog.addEventListener('close', () => {
    licensesToggle.setAttribute('aria-expanded', 'false');
    dialogStatus.textContent = '';
    if (!examplesPanel.classList.contains('is-open')) return;
    if (examplesLoadFailed)
      examplesStatus.textContent = 'Could not load the llubi test catalog.';
    else if (!examplesLoading) {
      examplesStatus.textContent = '';
      lastExamplesAnnouncement = '';
    }
  });

  for (const input of Object.values(optionInputs)) {
    input.addEventListener('input', onOptionsChanged);
  }
  setupNumericScaling();

  entryInput.addEventListener('focus', () => openEntryMenu(''));
  entryInput.addEventListener('click', () => openEntryMenu(''));
  entryInput.addEventListener('input', () => {
    if (entryMenuOpen) renderEntryMenu(entryInput.value);
    else openEntryMenu(entryInput.value);
  });
  entryInput.addEventListener('keydown', onEntryKeydown);
  entryToggle.addEventListener('click', () => {
    if (entryMenuOpen) {
      closeEntryMenu();
    } else {
      openEntryMenu('');
      entryInput.focus();
    }
  });
  document.addEventListener('pointerdown', (event) => {
    if (!entryCombo.contains(event.target as Node)) closeEntryMenu();
  });

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      if (licensesDialog.open || editor.view.hasFocus) return;
      event.preventDefault();
      runNow();
      return;
    }
  });
  window.addEventListener('pagehide', flushIRStorage);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushIRStorage();
  });
}

function setParamsOpen(open: boolean): void {
  paramsPanel.hidden = !open;
  paramsToggle.setAttribute('aria-expanded', String(open));
}

function setRunMode(auto: boolean): void {
  if (auto === autoRun) return;
  autoRun = auto;
  setStorage(STORAGE_AUTO_RUN, String(autoRun));
  applyRunMode(autoRun);
  const hadScheduled = scheduled !== undefined;
  window.clearTimeout(scheduled);
  scheduled = undefined;
  if (autoRun) scheduleRun(0);
  else if (hadScheduled || outputStale) setStatus('modified', 'dirty');
}

function applyRunMode(auto: boolean): void {
  modeAuto.setAttribute('aria-pressed', String(auto));
  modeManual.setAttribute('aria-pressed', String(!auto));
  runButton.hidden = auto;
  refreshToolbarTabStop();
}

function setupToolbarKeyboard(): void {
  const toolbar = document.querySelector<HTMLElement>('.toolbar');
  if (!toolbar) return;
  const buttons = [...toolbar.querySelectorAll<HTMLButtonElement>('button')];
  if ('focusGroup' in HTMLElement.prototype) return;
  for (const button of buttons) button.tabIndex = -1;
  let active: HTMLButtonElement | null = null;
  const visibleButtons = () => buttons.filter((button) => !button.hidden);
  const activate = (button: HTMLButtonElement | null) => {
    const visible = visibleButtons();
    if (visible.length === 0) return;
    const next = button && visible.includes(button) ? button : visible[0];
    for (const item of visible) item.tabIndex = item === next ? 0 : -1;
    active = next;
  };
  refreshToolbarTabStop = () => activate(active);
  activate(visibleButtons()[0] ?? null);
  toolbar.addEventListener('focusin', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      'button',
    );
    if (button && buttons.includes(button)) activate(button);
  });
  toolbar.addEventListener('keydown', (event) => {
    if (
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowRight' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    )
      return;
    const visible = visibleButtons();
    if (visible.length === 0) return;
    const current =
      active && visible.includes(active) ? active : visible[0];
    const rtl = getComputedStyle(toolbar).direction === 'rtl';
    const forward = event.key === 'ArrowRight' ? !rtl : event.key === 'ArrowLeft' ? rtl : null;
    let index = visible.indexOf(current);
    if (forward === true) index = (index + 1) % visible.length;
    else if (forward === false)
      index = (index - 1 + visible.length) % visible.length;
    else if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = visible.length - 1;
    event.preventDefault();
    activate(visible[index]);
    visible[index].focus();
  });
}

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`missing #${id}`);
  return element as T;
}

function getStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function setStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {}
}

function clearSavedData(): void {
  window.clearTimeout(pendingIRStorage);
  pendingIRStorage = undefined;
  pendingIRValue = '';
  for (const key of [
    STORAGE_IR,
    STORAGE_OPTIONS,
    STORAGE_AUTO_RUN,
    STORAGE_THEME,
    ...SPLIT_STORAGE_KEYS,
  ]) {
    removeStorage(key);
  }
  window.clearTimeout(paramsClearStatusTimer);
  const original =
    paramsClearStorage.dataset.originalLabel ??
    (paramsClearStorage.textContent ?? '');
  paramsClearStorage.dataset.originalLabel = original;
  paramsClearStorage.textContent = 'Saved data cleared';
  announceStatus('Saved local data cleared');
  paramsClearStatusTimer = window.setTimeout(() => {
    paramsClearStorage.textContent = original;
    delete paramsClearStorage.dataset.originalLabel;
  }, 1200);
}

function loadThemeChoice(): ThemeChoice {
  const stored = getStorage(STORAGE_THEME);
  if (stored === 'system') {
    removeStorage(STORAGE_THEME);
    return 'system';
  }
  if (THEME_CHOICES.includes(stored as ThemeChoice)) {
    return stored as ThemeChoice;
  }
  return 'system';
}

function systemTheme(): 'dark' | 'light' {
  return systemDarkTheme.matches ? 'dark' : 'light';
}

function updateSystemThemeLabel(): void {
  const effective = systemTheme();
  const option = themeSelect.querySelector<HTMLOptionElement>(
    'option[value="system"]',
  );
  if (option) {
    option.textContent = `System (${effective === 'dark' ? 'Dark' : 'Light'})`;
  }
  themeSelect.title = `Theme; System follows the OS light or dark appearance (currently ${effective}).`;
}

function updateColorSchemeMeta(choice: ThemeChoice, effective: string): void {
  const scheme =
    choice === 'system'
      ? 'light dark'
      : effective === 'light'
        ? 'light'
        : 'dark';
  document
    .querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
    ?.setAttribute('content', scheme);
}

function applyTheme(choice: ThemeChoice): void {
  const effective = choice === 'system' ? systemTheme() : choice;
  themeChoice = choice;
  themeSelect.value = choice;
  updateSystemThemeLabel();
  updateColorSchemeMeta(choice, effective);
  if (choice === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = effective;
}

function persistThemeChoice(choice: ThemeChoice): void {
  if (choice === 'system') removeStorage(STORAGE_THEME);
  else setStorage(STORAGE_THEME, choice);
  applyTheme(choice);
}

function syncSystemTheme(): void {
  updateSystemThemeLabel();
  if (themeChoice === 'system') applyTheme('system');
}

function setupTheme(): void {
  applyTheme(loadThemeChoice());
  themeSelect.addEventListener('change', () => {
    const choice = THEME_CHOICES.includes(themeSelect.value as ThemeChoice)
      ? (themeSelect.value as ThemeChoice)
      : 'system';
    persistThemeChoice(choice);
  });
  systemDarkTheme.addEventListener('change', syncSystemTheme);
  window.setInterval(() => {
    if (!document.hidden) syncSystemTheme();
  }, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncSystemTheme();
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_THEME) return;
    const choice = THEME_CHOICES.includes(event.newValue as ThemeChoice)
      ? (event.newValue as ThemeChoice)
      : 'system';
    applyTheme(choice);
  });
}

let parameterTooltipHideTimer: number | undefined;
let parameterTooltipAnchor: HTMLElement | null = null;
let parameterTooltipControl: HTMLElement | null = null;
let lastPointerX = -1;
let lastPointerY = -1;
let focusPointerX = -1;
let focusPointerY = -1;

function cancelParameterTooltipHide(): void {
  window.clearTimeout(parameterTooltipHideTimer);
  parameterTooltipHideTimer = undefined;
}

function hideParameterTooltip(): void {
  cancelParameterTooltipHide();
  parameterTooltipAnchor = null;
  parameterTooltipControl = null;
  paramTooltip.hidden = true;
}

function scheduleParameterTooltipHide(control: HTMLElement): void {
  cancelParameterTooltipHide();
  parameterTooltipHideTimer = window.setTimeout(() => {
    if (document.activeElement === control) return;
    hideParameterTooltip();
  }, 150);
}

function placeParameterTooltip(
  anchor: HTMLElement,
  control: HTMLElement,
): void {
  const anchorRect = anchor.getBoundingClientRect();
  const controlRect = control.getBoundingClientRect();
  const fieldLeft = Math.min(anchorRect.left, controlRect.left);
  const fieldRight = Math.max(anchorRect.right, controlRect.right);
  const fieldTop = Math.min(anchorRect.top, controlRect.top);
  const fieldBottom = Math.max(anchorRect.bottom, controlRect.bottom);
  const gutter = 8;
  const visualViewport = window.visualViewport;
  const viewportTop = visualViewport?.offsetTop ?? 0;
  const viewportLeft = visualViewport?.offsetLeft ?? 0;
  const viewportWidth = visualViewport?.width ?? window.innerWidth;
  const viewportHeight = visualViewport?.height ?? window.innerHeight;
  const viewportBottom = viewportTop + viewportHeight;
  const viewportRight = viewportLeft + viewportWidth;
  const spaceAbove = fieldTop - viewportTop - gutter - 6;
  const spaceBelow = viewportBottom - gutter - fieldBottom - 6;
  const placeBelow = spaceBelow >= spaceAbove;
  const available = Math.max(
    24,
    Math.min(
      placeBelow ? spaceBelow : spaceAbove,
      viewportHeight - 2 * gutter,
    ),
  );
  paramTooltip.style.maxHeight = `${Math.floor(available)}px`;
  const box = paramTooltip.getBoundingClientRect();
  const maxLeft = Math.max(
    viewportLeft + gutter,
    viewportRight - box.width - gutter,
  );
  const left = Math.min(
    maxLeft,
    Math.max(
      viewportLeft + gutter,
      (fieldLeft + fieldRight) / 2 - box.width / 2,
    ),
  );
  const top = Math.min(
    viewportBottom - box.height - gutter,
    Math.max(
      viewportTop + gutter,
      placeBelow ? fieldBottom + 6 : fieldTop - box.height - 6,
    ),
  );
  paramTooltip.style.left = `${Math.round(left)}px`;
  paramTooltip.style.top = `${Math.round(top)}px`;
}

function showParameterTooltip(
  anchor: HTMLElement,
  control: HTMLElement,
  text: string,
): void {
  if (paramsPanel.hidden) return;
  cancelParameterTooltipHide();
  parameterTooltipAnchor = anchor;
  parameterTooltipControl = control;
  paramTooltip.textContent = text;
  paramTooltip.hidden = false;
  placeParameterTooltip(anchor, control);
  paramTooltip.scrollTop = 0;
}

function isPointInsideElement(
  element: HTMLElement,
  point: { clientX: number; clientY: number },
): boolean {
  const rect = element.getBoundingClientRect();
  return (
    point.clientX >= rect.left &&
    point.clientX <= rect.right &&
    point.clientY >= rect.top &&
    point.clientY <= rect.bottom
  );
}

function setupParameterHelp(): void {
  const helps = paramsPanel.querySelectorAll<HTMLElement>('.param-help[title]');
  helps.forEach((help, index) => {
    const text = help.getAttribute('title') ?? '';
    if (!text) return;
    help.removeAttribute('title');
    help.dataset.help = text;

    const label = help.closest('label');
    const control =
      help instanceof HTMLLabelElement && help.htmlFor
        ? byId<HTMLElement>(help.htmlFor)
        : (label?.control as HTMLElement | null);
    if (!control) return;

    const description = document.createElement('span');
    description.id = `param-help-${index}`;
    description.textContent = text;
    paramHelpDescriptions.append(description);
    const describedBy = control.getAttribute('aria-describedby');
    control.setAttribute(
      'aria-describedby',
      describedBy ? `${describedBy} ${description.id}` : description.id,
    );

    help.addEventListener('pointerenter', (event) => {
      if (control === entryInput && entryMenuOpen) return;
      if (
        !paramTooltip.hidden &&
        isPointInsideElement(paramTooltip, event)
      )
        return;
      if (event.clientX === focusPointerX && event.clientY === focusPointerY)
        return;
      showParameterTooltip(help, control, text);
    });
    help.addEventListener('pointerleave', () =>
      scheduleParameterTooltipHide(control),
    );
    control.addEventListener('focus', () => {
      focusPointerX = lastPointerX;
      focusPointerY = lastPointerY;
      showParameterTooltip(help, control, text);
    });
    control.addEventListener('blur', hideParameterTooltip);
  });

  document.addEventListener('focusin', (event) => {
    if (paramTooltip.hidden) return;
    const target = event.target as Node;
    if (
      (parameterTooltipControl && target === parameterTooltipControl) ||
      (parameterTooltipAnchor && parameterTooltipAnchor.contains(target))
    )
      return;
    hideParameterTooltip();
  });
  document.addEventListener('pointermove', (event) => {
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    if (
      Math.abs(lastPointerX - focusPointerX) > 1 ||
      Math.abs(lastPointerY - focusPointerY) > 1
    ) {
      focusPointerX = -1;
      focusPointerY = -1;
    }
    if (paramTooltip.hidden) return;
    if (
      parameterTooltipControl &&
      document.activeElement === parameterTooltipControl
    )
      return;
    if (
      isPointInsideElement(paramTooltip, event) ||
      (parameterTooltipAnchor &&
        isPointInsideElement(parameterTooltipAnchor, event))
    ) {
      cancelParameterTooltipHide();
      return;
    }
    scheduleParameterTooltipHide(parameterTooltipControl ?? paramsPanel);
  });
  const repositionParameterTooltip = (): void => {
    if (
      paramTooltip.hidden ||
      !parameterTooltipAnchor ||
      !parameterTooltipControl
    )
      return;
    cancelParameterTooltipHide();
    placeParameterTooltip(
      parameterTooltipAnchor,
      parameterTooltipControl,
    );
  };
  document.addEventListener('scroll', repositionParameterTooltip, true);
  document.addEventListener(
    'keydown',
    (event) => {
      if (
        paramTooltip.hidden ||
        paramTooltip.scrollHeight <= paramTooltip.clientHeight ||
        (event.key !== 'PageDown' && event.key !== 'PageUp') ||
        (document.activeElement !== parameterTooltipControl &&
          !paramTooltip.contains(document.activeElement))
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      paramTooltip.scrollTop +=
        event.key === 'PageDown'
          ? paramTooltip.clientHeight
          : -paramTooltip.clientHeight;
    },
    true,
  );
  document.addEventListener(
    'wheel',
    (event) => {
      if (
        paramTooltip.hidden ||
        paramTooltip.scrollHeight <= paramTooltip.clientHeight ||
        !isPointInsideElement(paramTooltip, event)
      )
        return;
      event.preventDefault();
      paramTooltip.scrollTop += event.deltaY;
    },
    { passive: false },
  );
  let tooltipTouchY: number | null = null;
  document.addEventListener(
    'touchstart',
    (event) => {
      const touch = event.touches[0];
      if (
        paramTooltip.hidden ||
        !touch ||
        !isPointInsideElement(paramTooltip, touch)
      )
        return;
      tooltipTouchY = touch.clientY;
    },
    { passive: true },
  );
  document.addEventListener(
    'touchmove',
    (event) => {
      const touch = event.touches[0];
      if (
        paramTooltip.hidden ||
        tooltipTouchY === null ||
        !touch ||
        paramTooltip.scrollHeight <= paramTooltip.clientHeight
      )
        return;
      event.preventDefault();
      paramTooltip.scrollTop += tooltipTouchY - touch.clientY;
      tooltipTouchY = touch.clientY;
    },
    { passive: false },
  );
  document.addEventListener(
    'touchend',
    () => {
      tooltipTouchY = null;
    },
    { passive: true },
  );
  document.addEventListener(
    'touchcancel',
    () => {
      tooltipTouchY = null;
    },
    { passive: true },
  );
  window.addEventListener('resize', hideParameterTooltip);
  document.addEventListener('keydown', (event) => {
    if (
      event.key !== 'Escape' ||
      paramTooltip.hidden ||
      licensesDialog.open ||
      event.defaultPrevented
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    hideParameterTooltip();
  });
}

function sanitizeOptions(value: unknown): RunOptions {
  const stored =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  const storedString = (key: keyof RunOptions, fallback: string): string =>
    typeof stored[key] === 'string' ? (stored[key] as string) : fallback;
  const storedNumber = (
    key: keyof RunOptions,
    min: number,
    max: number,
    fallback: number,
  ): number => {
    const candidate = stored[key];
    if (typeof candidate !== 'number' || !Number.isFinite(candidate))
      return fallback;
    return Math.min(max, Math.max(min, Math.trunc(candidate)));
  };
  const storedBoolean = (key: keyof RunOptions, fallback: boolean): boolean =>
    typeof stored[key] === 'boolean' ? (stored[key] as boolean) : fallback;
  const argv = Array.isArray(stored.argv)
    ? stored.argv.filter((item): item is string => typeof item === 'string')
    : DEFAULT_OPTIONS.argv;
  const undefBehavior: RunOptions['undefBehavior'] =
    stored.undefBehavior === 'zero' ? 'zero' : DEFAULT_OPTIONS.undefBehavior;
  const nanBehaviors: RunOptions['nanBehavior'][] = [
    'nondet',
    'preferred',
    'quieting',
    'unchanged',
    'target-specific',
  ];
  const nanBehavior = nanBehaviors.includes(
    stored.nanBehavior as RunOptions['nanBehavior'],
  )
    ? (stored.nanBehavior as RunOptions['nanBehavior'])
    : DEFAULT_OPTIONS.nanBehavior;
  return {
    entryFunction: storedString(
      'entryFunction',
      DEFAULT_OPTIONS.entryFunction,
    ),
    fakeArgv0: storedString('fakeArgv0', DEFAULT_OPTIONS.fakeArgv0),
    argv,
    maxMemMiB: storedNumber(
      'maxMemMiB',
      1,
      2047,
      DEFAULT_OPTIONS.maxMemMiB,
    ),
    maxSteps: storedNumber(
      'maxSteps',
      0,
      MAX_U32,
      DEFAULT_OPTIONS.maxSteps,
    ),
    maxStackDepth: storedNumber(
      'maxStackDepth',
      0,
      MAX_U32,
      DEFAULT_OPTIONS.maxStackDepth,
    ),
    vscale: storedNumber('vscale', 1, MAX_U32, DEFAULT_OPTIONS.vscale),
    seed: storedNumber('seed', 0, MAX_U32, DEFAULT_OPTIONS.seed),
    deterministic: storedBoolean(
      'deterministic',
      DEFAULT_OPTIONS.deterministic,
    ),
    fuseFMulAdd: storedBoolean('fuseFMulAdd', DEFAULT_OPTIONS.fuseFMulAdd),
    disableVerify: storedBoolean(
      'disableVerify',
      DEFAULT_OPTIONS.disableVerify,
    ),
    verbose: true,
    undefBehavior,
    nanBehavior,
  };
}

function loadOptions(): RunOptions {
  const stored = getStorage(STORAGE_OPTIONS);
  if (!stored) return { ...DEFAULT_OPTIONS };
  try {
    return sanitizeOptions(JSON.parse(stored));
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

function saveOptions(): void {
  setStorage(STORAGE_OPTIONS, JSON.stringify(options));
}

function setupNumericScaling(): void {
  for (const config of numericScales) {
    config.input.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      scaleNumericInput(config, event.key === 'ArrowUp' ? 1 : -1);
    });
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    '.number-button',
  )) {
    button.addEventListener('click', () => {
      const config = numericScales.find(
        (item) => item.input.id === button.dataset.target,
      );
      if (!config) return;
      scaleNumericInput(config, button.dataset.direction === '1' ? 1 : -1);
      config.input.focus();
    });
  }
  updateNumericButtons();
}

function scaledValue(config: NumericScale, direction: 1 | -1): number {
  const current = numberValue(
    config.input,
    config.min,
    config.max,
    config.fallback,
  );
  if (config.powerOfTwo) {
    const maxPower = 2 ** Math.floor(Math.log2(config.max));
    if (direction > 0 && current >= maxPower) return current;
    const next =
      direction > 0
        ? 2 ** (Math.floor(Math.log2(current)) + 1)
        : 2 ** Math.max(0, Math.ceil(Math.log2(current)) - 1);
    return Math.min(maxPower, Math.max(config.min, next));
  }
  const next =
    direction > 0
      ? current === 0
        ? 1
        : current * config.factor
      : Math.floor(current / config.factor);
  return Math.min(config.max, Math.max(config.min, Math.trunc(next)));
}

function scaleNumericInput(config: NumericScale, direction: 1 | -1): void {
  const next = scaledValue(config, direction);
  const value = String(next);
  if (config.input.value === value) return;
  config.input.value = value;
  config.input.dispatchEvent(new Event('input', { bubbles: true }));
}

function updateNumericButtons(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    '.number-button',
  )) {
    const config = numericScales.find(
      (item) => item.input.id === button.dataset.target,
    );
    if (!config) continue;
    const direction = button.dataset.direction === '1' ? 1 : -1;
    button.disabled = scaledValue(config, direction) === numberValue(
      config.input,
      config.min,
      config.max,
      config.fallback,
    );
  }
}

function readOptionsFromForm(): RunOptions {
  return {
    entryFunction: optionInputs.entryFunction.value.trim(),
    fakeArgv0: optionInputs.fakeArgv0.value.trim(),
    argv: optionInputs.argv.value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
    maxMemMiB: numberValue(optionInputs.maxMemMiB, 1, 2047, 64),
    maxSteps: numberValue(optionInputs.maxSteps, 0, 4_294_967_295, 10_000_000),
    maxStackDepth: numberValue(optionInputs.maxStackDepth, 0, 4_294_967_295, 256),
    vscale: numberValue(optionInputs.vscale, 1, 4_294_967_295, 4),
    seed: numberValue(optionInputs.seed, 0, 4_294_967_295, 0),
    deterministic: optionInputs.deterministic.checked,
    fuseFMulAdd: optionInputs.fuseFMulAdd.checked,
    disableVerify: optionInputs.disableVerify.checked,
    verbose: true,
    undefBehavior: optionInputs.undefBehavior.value as RunOptions['undefBehavior'],
    nanBehavior: optionInputs.nanBehavior.value as RunOptions['nanBehavior'],
  };
}

function normalizedNumericValue(config: NumericScale): number {
  const current = numberValue(
    config.input,
    config.min,
    config.max,
    config.fallback,
  );
  if (!config.powerOfTwo) return current;
  const maxPower = 2 ** Math.floor(Math.log2(config.max));
  let normalized = 1;
  while (normalized < current && normalized < maxPower) normalized *= 2;
  return Math.min(maxPower, normalized);
}

function normalizeNumericInputs(): void {
  let changed = false;
  for (const config of numericScales) {
    const value = String(normalizedNumericValue(config));
    if (config.input.value === value) continue;
    config.input.value = value;
    changed = true;
  }
  if (!changed) return;
  updateNumericButtons();
  options = readOptionsFromForm();
  saveOptions();
  updateRunCommand(options, null);
}

function numberValue(
  input: HTMLInputElement,
  min: number,
  max: number,
  fallback: number,
): number {
  if (input.value.trim() === '') return fallback;
  const value = Number(input.value);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function applyOptionsToForm(value: RunOptions): void {
  optionInputs.entryFunction.value = value.entryFunction;
  optionInputs.fakeArgv0.value = value.fakeArgv0;
  optionInputs.argv.value = value.argv.join('\n');
  optionInputs.maxMemMiB.value = String(value.maxMemMiB);
  optionInputs.maxSteps.value = String(value.maxSteps);
  optionInputs.maxStackDepth.value = String(value.maxStackDepth);
  optionInputs.vscale.value = String(value.vscale);
  optionInputs.seed.value = String(value.seed);
  optionInputs.undefBehavior.value = value.undefBehavior;
  optionInputs.nanBehavior.value = value.nanBehavior;
  optionInputs.deterministic.checked = value.deterministic;
  optionInputs.fuseFMulAdd.checked = value.fuseFMulAdd;
  optionInputs.disableVerify.checked = value.disableVerify;
  updateNumericButtons();
}

function onOptionsChanged(): void {
  options = readOptionsFromForm();
  saveOptions();
  inputVersion += 1;
  outputStale = true;
  setCheckLines('');
  queueMicrotask(() => editor.clearDiagnostics());
  updateNumericButtons();
  updateRunCommand(options, null);
  scheduleRun();
}

function onEditorChange(value: string): void {
  scheduleIRStorage(value);
  updateEditorMeta();
  inputVersion += 1;
  outputStale = true;
  pendingOutputFocus = null;
  setCheckLines('');
  queueMicrotask(() => editor.clearDiagnostics());
  if (autoRun) scheduleRun();
  else setStatus('modified', 'dirty');
}

function updateEditorMeta(): void {
  editorMeta.textContent = `${editor.view.state.doc.lines} lines`;
}

function scheduleIRStorage(value: string): void {
  pendingIRValue = value;
  window.clearTimeout(pendingIRStorage);
  pendingIRStorage = window.setTimeout(() => {
    pendingIRStorage = undefined;
    setStorage(STORAGE_IR, pendingIRValue);
  }, 250);
}

function flushIRStorage(): void {
  if (pendingIRStorage === undefined) return;
  window.clearTimeout(pendingIRStorage);
  pendingIRStorage = undefined;
  setStorage(STORAGE_IR, pendingIRValue);
}

function extractDefinedFunctions(ir: string): string[] {
  const names = new Set<string>();
  const re =
    /^\s*define\b[^@\n]*?@(?:"((?:[^"\\]|\\.)*)"|([-a-zA-Z$._0-9]+))\s*\(/gm;
  let match: RegExpExecArray | null;
  while ((match = re.exec(ir))) names.add(match[1] ?? match[2]);
  return [...names].sort();
}

function updateEntryFunctions(ir: string): void {
  definedFunctions = extractDefinedFunctions(ir);
  if (entryMenuOpen) renderEntryMenu(entryInput.value);
}

function openEntryMenu(filter: string): void {
  updateEntryFunctions(editor.getValue());
  hideParameterTooltip();
  entryMenuOpen = true;
  entryInput.setAttribute('aria-expanded', 'true');
  entryToggle.setAttribute('aria-expanded', 'true');
  entryMenu.hidden = false;
  renderEntryMenu(filter);
  positionEntryMenu();
}

function closeEntryMenu(): void {
  if (!entryMenuOpen) return;
  entryMenuOpen = false;
  entryInput.setAttribute('aria-expanded', 'false');
  entryToggle.setAttribute('aria-expanded', 'false');
  entryInput.removeAttribute('aria-activedescendant');
  entryMenu.hidden = true;
  entryActiveIndex = -1;
}

function renderEntryMenu(filter: string): void {
  const query = filter.trim().toLowerCase();
  entryMatches = definedFunctions.filter(
    (name) => !query || name.toLowerCase().includes(query),
  );
  const current = entryInput.value;
  entryActiveIndex = entryMatches.length
    ? Math.max(0, entryMatches.findIndex((name) => name === current))
    : -1;

  if (entryMatches.length === 0) {
    entryInput.removeAttribute('aria-activedescendant');
    entryMenu.replaceChildren(element('li', 'combo-empty', 'No defined functions'));
    return;
  }

  const items = entryMatches.map((name, index) => {
    const item = element('li', 'combo-option', name);
    item.id = `entry-option-${index}`;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(index === entryActiveIndex));
    if (name === current) {
      item.classList.add('is-current');
      item.append(element('span', 'combo-current', 'current'));
    }
    item.addEventListener('mousedown', (event) => event.preventDefault());
    item.addEventListener('click', () => chooseEntryFunction(name));
    return item;
  });
  entryMenu.replaceChildren(...items);
  updateEntryActiveDescendant();
  positionEntryMenu();
  scrollEntryOptionIntoView();
}

function scrollEntryOptionIntoView(): void {
  const active = entryMenu.children[entryActiveIndex] as HTMLElement | undefined;
  if (!active) return;
  const menuRect = entryMenu.getBoundingClientRect();
  const activeRect = active.getBoundingClientRect();
  if (activeRect.top < menuRect.top)
    entryMenu.scrollTop -= menuRect.top - activeRect.top;
  else if (activeRect.bottom > menuRect.bottom)
    entryMenu.scrollTop += activeRect.bottom - menuRect.bottom;
}

function positionEntryMenu(): void {
  if (!entryMenuOpen) return;
  const menuGap = 4;
  const maxHeight = 200;
  const combo = entryCombo.getBoundingClientRect();
  const panel = paramsPanel.getBoundingClientRect();
  const visualViewport = window.visualViewport;
  const viewportTop = visualViewport?.offsetTop ?? 0;
  const viewportBottom = Math.min(
    panel.bottom,
    viewportTop + (visualViewport?.height ?? window.innerHeight),
  );
  if (combo.bottom < viewportTop || combo.top > viewportBottom) {
    closeEntryMenu();
    return;
  }
  const spaceBelow = viewportBottom - combo.bottom - menuGap;
  const spaceAbove = combo.top - Math.max(panel.top, viewportTop) - menuGap;
  const placeAbove = spaceAbove > spaceBelow;
  const available = Math.max(24, Math.min(maxHeight, placeAbove ? spaceAbove : spaceBelow));
  entryMenu.style.maxHeight = `${Math.floor(available)}px`;
  entryMenu.style.top = placeAbove ? 'auto' : `calc(100% + ${menuGap}px)`;
  entryMenu.style.bottom = placeAbove ? `calc(100% + ${menuGap}px)` : 'auto';
}

function updateEntryActiveDescendant(): void {
  const active = entryMenu.children[entryActiveIndex] as HTMLElement | undefined;
  if (active?.id) entryInput.setAttribute('aria-activedescendant', active.id);
  else entryInput.removeAttribute('aria-activedescendant');
}

function setEntryActive(index: number): void {
  if (entryMatches.length === 0) return;
  entryActiveIndex = (index + entryMatches.length) % entryMatches.length;
  [...entryMenu.children].forEach((item, itemIndex) => {
    if (item.getAttribute('role') !== 'option') return;
    item.setAttribute('aria-selected', String(itemIndex === entryActiveIndex));
  });
  updateEntryActiveDescendant();
  scrollEntryOptionIntoView();
}

function onEntryKeydown(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Escape') {
    if (!entryMenuOpen) return;
    event.preventDefault();
    event.stopPropagation();
    closeEntryMenu();
    return;
  }
  if (event.key === 'Tab') {
    closeEntryMenu();
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (!entryMenuOpen) openEntryMenu('');
    event.preventDefault();
    if (entryMatches.length === 0) return;
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    setEntryActive(entryActiveIndex + delta);
    return;
  }
  if (event.key === 'Enter' && entryMenuOpen) {
    if (entryMatches.length === 0) return;
    event.preventDefault();
    chooseEntryFunction(entryMatches[Math.max(0, entryActiveIndex)]);
  }
}

function chooseEntryFunction(name: string): void {
  entryInput.value = name;
  closeEntryMenu();
  onOptionsChanged();
}

function loadExample(example: ExampleEntry): void {
  options = sanitizeOptions({ ...DEFAULT_OPTIONS, ...(example.options ?? {}) });
  options.verbose = true;
  applyOptionsToForm(options);
  saveOptions();
  editor.setValue(example.ir);
  editor.clearDiagnostics();
  inputVersion += 1;
  setCheckLines('');
  updateRunCommand(options, null);
  if (examplesOverlay) {
    closeExamplesPanel(false);
    focusEditor();
  }
  runNow();
}

function toggleExamplesPanel(): void {
  if (examplesPanel.classList.contains('is-open')) closeExamplesPanel(true);
  else openExamplesPanel();
}

function updateExamplesOverlay(): void {
  const rootFontSize =
    Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const overlay =
    editorPane.getBoundingClientRect().width <=
    EXAMPLES_OVERLAY_REM * rootFontSize;
  if (overlay === examplesOverlay) {
    syncExamplesOverlayInert();
    return;
  }
  examplesOverlay = overlay;
  if (
    overlay &&
    examplesPanel.classList.contains('is-open') &&
    editorStackElement.contains(document.activeElement)
  ) {
    examplesFilter.focus();
  }
  syncExamplesOverlayInert();
}

function syncExamplesOverlayInert(): void {
  const open = examplesPanel.classList.contains('is-open');
  editorStackElement.inert = examplesOverlay && open;
}

function openExamplesPanel(): void {
  examplesPanel.classList.add('is-open');
  examplesPanel.setAttribute('aria-hidden', 'false');
  examplesPanel.removeAttribute('inert');
  examplesToggle.setAttribute('aria-expanded', 'true');
  updateExamplesOverlay();
  syncExamplesOverlayInert();
  renderExamples();
  if (examplesLoaded && !examplesLoadFailed) {
    examplesStatus.textContent = '';
    lastExamplesAnnouncement = '';
  }
  void loadExamples();
  examplesFilter.focus();
}

function closeExamplesPanel(restoreFocus: boolean): void {
  if (!examplesPanel.classList.contains('is-open')) return;
  const focusWasInside = examplesPanel.contains(document.activeElement);
  if (restoreFocus || focusWasInside) examplesToggle.focus();
  examplesPanel.classList.remove('is-open');
  examplesPanel.setAttribute('aria-hidden', 'true');
  examplesPanel.setAttribute('inert', '');
  examplesToggle.setAttribute('aria-expanded', 'false');
  syncExamplesOverlayInert();
}

function focusEditor(): void {
  if (
    editorStackElement.inert &&
    examplesPanel.classList.contains('is-open')
  )
    closeExamplesPanel(false);
  editor.view.focus();
}

function renderExamples(): void {
  const query = examplesFilter.value.trim().toLowerCase();
  const matches = (example: ExampleEntry) =>
    !query || example.name.toLowerCase().includes(query);
  const builtins = BUILTIN_EXAMPLES.filter(matches);
  const tests = testExamples.filter(matches);
  const focused = document.activeElement;
  const focusedButton =
    focused instanceof HTMLElement
      ? focused.closest<HTMLButtonElement>('.example-item')
      : null;
  const focusedName = focusedButton?.dataset.exampleName;

  exampleTruncationObserver.disconnect();
  examplesBuiltin.replaceChildren(
    ...builtins.map((example) => createExampleItem(example)),
  );
  examplesTests.replaceChildren(
    ...tests.map((example) => createExampleItem(example)),
  );
  examplesBuiltinTitle.hidden = builtins.length === 0;
  examplesTestsTitle.hidden = tests.length === 0;
  examplesEmpty.hidden =
    examplesLoadFailed || builtins.length + tests.length > 0;
  examplesError.hidden = !examplesLoadFailed;
  for (const list of [examplesBuiltin, examplesTests]) {
    setExampleListTabStop(list);
  }
  if (focusedName) {
    const restored = [examplesBuiltin, examplesTests]
      .map((list) =>
        list.querySelector<HTMLButtonElement>(
          `.example-item[data-example-name="${CSS.escape(focusedName)}"]`,
        ),
      )
      .find((button): button is HTMLButtonElement => button !== null);
    if (restored) {
      const list = restored.closest('ul');
      if (list instanceof HTMLUListElement) setExampleListTabStop(list, restored);
      restored.focus();
    } else if (focusedButton) {
      examplesFilter.focus();
    }
  }
  announceExamplesResult(query, builtins.length + tests.length);
}

function announceExamplesResult(query: string, total: number): void {
  window.clearTimeout(examplesStatusTimer);
  if (!query) {
    if (examplesLoaded && !examplesLoadFailed && !licensesDialog.open)
      examplesStatus.textContent = '';
    return;
  }
  examplesStatusTimer = window.setTimeout(() => {
    if (
      examplesLoadFailed ||
      licensesDialog.open ||
      !examplesPanel.classList.contains('is-open')
    )
      return;
    const message =
      total === 0
        ? 'No matching examples'
        : `${total} example${total === 1 ? '' : 's'} match`;
    examplesStatus.textContent =
      message === lastExamplesAnnouncement ? `${message}\u00A0` : message;
    lastExamplesAnnouncement = examplesStatus.textContent;
  }, 300);
}

function setExampleListTabStop(list: HTMLUListElement, active?: HTMLElement): void {
  const buttons = [
    ...list.querySelectorAll<HTMLButtonElement>('.example-item'),
  ];
  const current =
    active && buttons.includes(active as HTMLButtonElement)
      ? (active as HTMLButtonElement)
      : buttons[0];
  for (const button of buttons) button.tabIndex = button === current ? 0 : -1;
}

function onExampleListKeydown(event: KeyboardEvent): void {
  if (
    event.key !== 'ArrowDown' &&
    event.key !== 'ArrowUp' &&
    event.key !== 'Home' &&
    event.key !== 'End'
  )
    return;
  const list = event.currentTarget as HTMLUListElement;
  const buttons = [
    ...list.querySelectorAll<HTMLButtonElement>('.example-item'),
  ];
  const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (current < 0) return;
  event.preventDefault();
  let next = current;
  if (event.key === 'ArrowDown') next = Math.min(buttons.length - 1, current + 1);
  else if (event.key === 'ArrowUp') next = Math.max(0, current - 1);
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = buttons.length - 1;
  setExampleListTabStop(list, buttons[next]);
  buttons[next]?.focus();
}

function createExampleItem(example: ExampleEntry): HTMLLIElement {
  const item = document.createElement('li');
  const button = element('button', 'example-item');
  button.type = 'button';
  button.tabIndex = -1;
  button.dataset.exampleName = example.name;
  button.title = example.run
    ? `${example.name}\n; RUN: ${example.run}`
    : example.name;
  button.append(element('span', 'example-item-label', example.name));
  button.addEventListener('click', () => loadExample(example));
  exampleTruncationObserver.observe(button);
  item.append(button);
  return item;
}

async function loadExamples(): Promise<void> {
  if (examplesLoaded || examplesLoading) return;
  examplesLoading = true;
  const canAnnounce =
    examplesPanel.classList.contains('is-open') && !licensesDialog.open;
  examplesLoadFailed = false;
  examplesError.hidden = true;
  if (canAnnounce)
    examplesStatus.textContent = 'Loading the llubi test catalog.';
  try {
    const catalog = await fetchJson('examples.json', 10_000);
    if (!isExampleCatalog(catalog)) throw new Error('invalid example catalog');
    testExamples = catalog.examples;
    examplesLoaded = true;
    examplesLoadFailed = false;
    if (examplesPanel.classList.contains('is-open') && !licensesDialog.open) {
      examplesStatus.textContent = '';
      lastExamplesAnnouncement = '';
    }
    examplesTestsTitle.textContent = `llubi tests (${testExamples.length})`;
    if (examplesPanel.classList.contains('is-open')) renderExamples();
  } catch (error) {
    examplesLoadFailed = true;
    console.warn('example catalog is unavailable', error);
    if (examplesPanel.classList.contains('is-open') && !licensesDialog.open)
      examplesStatus.textContent = 'Could not load the llubi test catalog.';
    if (examplesPanel.classList.contains('is-open')) renderExamples();
  } finally {
    examplesLoading = false;
  }
}

function scheduleRun(delay = 500): void {
  if (!autoRun) {
    setStatus('modified', 'dirty');
    return;
  }
  window.clearTimeout(scheduled);
  scheduled = window.setTimeout(runNow, delay);
}

function runNow(): void {
  window.clearTimeout(scheduled);
  scheduled = undefined;
  normalizeNumericInputs();
  outputRenderToken += 1;
  pendingOutputFocus = null;
  const id = ++activeId;
  if (busy) destroyWorker();
  clearRunTimers();
  busy = true;
  setRunning(true);
  outputElement.setAttribute('aria-busy', 'true');
  setStatus('running...', 'running');
  outputMeta.textContent = '';
  setCheckLines('');

  const ir = editor.getValue();
  const request: WorkerRequest = {
    id,
    ir,
    options: readOptionsFromForm(),
  };
  activeRunIR = ir;
  options = request.options;
  activeRunOptions = request.options;
  activeRunVersion = inputVersion;
  updateRunCommand(activeRunOptions, null);
  saveOptions();

  try {
    const current = ensureWorker();
    current.postMessage(request);
  } catch (error) {
    destroyWorker();
    busy = false;
    setRunning(false);
    outputElement.setAttribute('aria-busy', 'false');
    renderFatal(
      `Could not start the interpreter worker: ${
        error instanceof Error ? error.message : String(error)
      }`,
      false,
    );
    setStatus('worker unavailable', 'error');
    return;
  }

  workerLoadTimeout = window.setTimeout(() => {
    if (id !== activeId) return;
    if (discardSupersededRun()) return;
    activeId++;
    destroyWorker();
    busy = false;
    setRunning(false);
    outputElement.setAttribute('aria-busy', 'false');
    renderFatal('The interpreter did not finish loading within 60 seconds.', false);
    setStatus('load timeout', 'error');
  }, 60_000);
}

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
  });
  worker.onmessage = (event: MessageEvent<unknown>) =>
    handleWorkerMessage(event.data);
  worker.onerror = (event) => {
    event.preventDefault();
    if (!busy) {
      destroyWorker();
      return;
    }
    if (discardSupersededRun()) return;
    activeId++;
    destroyWorker();
    busy = false;
    setRunning(false);
    outputElement.setAttribute('aria-busy', 'false');
    renderFatal(event.message || 'The interpreter worker crashed.', false);
    setStatus('worker crashed', 'error');
  };
  return worker;
}

function handleWorkerMessage(message: unknown): void {
  if (
    !message ||
    typeof message !== 'object' ||
    Array.isArray(message)
  ) {
    if (discardSupersededRun()) return;
    destroyWorker();
    busy = false;
    setRunning(false);
    outputElement.setAttribute('aria-busy', 'false');
    renderFatal('The interpreter returned a malformed response.', false);
    setStatus('internal error', 'error');
    return;
  }
  const response = message as Partial<WorkerResponse>;
  if (response.id !== activeId) return;
  if (!isWorkerResponse(response)) {
    if (discardSupersededRun()) return;
    destroyWorker();
    busy = false;
    setRunning(false);
    outputElement.setAttribute('aria-busy', 'false');
    renderFatal('The interpreter returned a malformed response.', false);
    setStatus('internal error', 'error');
    return;
  }
  if (response.started === true) {
    window.clearTimeout(workerLoadTimeout);
    workerLoadTimeout = undefined;
    window.clearTimeout(runTimeout);
    runTimeout = window.setTimeout(() => {
      if (response.id !== activeId) return;
      if (discardSupersededRun()) return;
      activeId++;
      destroyWorker();
      busy = false;
      setRunning(false);
      outputElement.setAttribute('aria-busy', 'false');
      renderFatal('Execution exceeded the 10 second web timeout.', false);
      setStatus('timeout', 'error');
    }, 10_000);
    return;
  }
  clearRunTimers();
  busy = false;
  setRunning(false);
  if (activeRunVersion !== inputVersion) {
    if (response.error) destroyWorker();
    outputElement.setAttribute('aria-busy', 'false');
    setStatus('modified', 'dirty');
    return;
  }
  if (response.error) {
    destroyWorker();
    renderFatal(response.error);
    setStatus('internal error', 'error');
    return;
  }
  if (!response.result) {
    destroyWorker();
    renderFatal('The interpreter returned an empty response.', false);
    setStatus('internal error', 'error');
    return;
  }
  try {
    renderResult(response.result, activeRunOptions ?? options);
  } catch (error) {
    destroyWorker();
    renderFatal(
      `The interpreter returned an unreadable result: ${
        error instanceof Error ? error.message : String(error)
      }`,
      false,
    );
    setStatus('internal error', 'error');
  }
}

function clearRunTimers(): void {
  window.clearTimeout(runTimeout);
  runTimeout = undefined;
  window.clearTimeout(workerLoadTimeout);
  workerLoadTimeout = undefined;
}

function discardSupersededRun(): boolean {
  if (activeRunVersion === inputVersion) return false;
  destroyWorker();
  busy = false;
  setRunning(false);
  outputElement.setAttribute('aria-busy', 'false');
  setStatus('modified', 'dirty');
  return true;
}

function setRunning(running: boolean): void {
  if (!running && document.activeElement === stopButton) focusEditor();
  stopButton.hidden = !running;
  refreshToolbarTabStop();
}

function stopRun(): void {
  if (!busy) return;
  outputRenderToken += 1;
  pendingOutputFocus = null;
  const outputFocus = captureOutputFocus();
  window.clearTimeout(scheduled);
  scheduled = undefined;
  activeId++;
  destroyWorker();
  busy = false;
  setRunning(false);
  outputElement.setAttribute('aria-busy', 'false');
  setCheckLines('');
  editor.clearDiagnostics();
  lastRunIR = '';
  lastRunResult = null;
  lastRunCrash = null;
  outputStale = false;
  updateReportButton();
  outputMeta.textContent = '';
  traceRowsByLine.clear();
  printRowsByLine.clear();
  printOutput.replaceChildren(element('p', 'empty', 'No program output.'));
  otherOutput.replaceChildren(
    element('p', 'empty', 'Execution stopped.'),
  );
  restoreOutputFocus(outputFocus);
  setStatus('stopped', 'warn');
}

function destroyWorker(): void {
  clearRunTimers();
  if (!worker) return;
  worker.onmessage = null;
  worker.onerror = null;
  worker.terminate();
  worker = null;
}

let lastStatusAnnouncement = '';
let lastDialogAnnouncement = '';

function announceStatus(text: string): void {
  if (licensesDialog.open) {
    dialogStatus.textContent =
      text === lastDialogAnnouncement ? `${text}\u00A0` : text;
    lastDialogAnnouncement = dialogStatus.textContent;
    return;
  }
  statusLive.textContent =
    text === lastStatusAnnouncement ? `${text}\u00A0` : text;
  lastStatusAnnouncement = statusLive.textContent;
}

function setStatus(
  text: string,
  kind: 'idle' | 'running' | 'ok' | 'warn' | 'error' | 'dirty',
  announcement = text,
): void {
  const className = `status status-${kind}`;
  if (
    statusElement.textContent !== text ||
    statusElement.className !== className
  ) {
    statusElement.textContent = text;
    statusElement.className = className;
  }
  if (kind !== 'running' && kind !== 'dirty') announceStatus(announcement);
}

function renderEmpty(): void {
  outputRenderToken += 1;
  pendingOutputFocus = null;
  const outputFocus = captureOutputFocus();
  traceRowsByLine.clear();
  printRowsByLine.clear();
  outputStale = false;
  outputMeta.textContent = '';
  outputElement.setAttribute('aria-busy', 'false');
  setCheckLines('');
  updateReportButton();
  printOutput.replaceChildren(
    element('p', 'empty', 'No program output.'),
  );
  otherOutput.replaceChildren(
    element('p', 'empty', 'Edit the IR or press Run. Diagnostics and trace appear here.'),
  );
  restoreOutputFocus(outputFocus);
}

function recordCrash(message: string): void {
  lastRunIR = activeRunIR || editor.getValue();
  lastRunOptions = activeRunOptions ?? options;
  lastRunResult = null;
  lastRunCrash = message;
  updateReportButton();
}

function renderFatal(message: string, crash = true): void {
  outputRenderToken += 1;
  pendingOutputFocus = null;
  const outputFocus = captureOutputFocus();
  traceRowsByLine.clear();
  printRowsByLine.clear();
  outputStale = false;
  outputElement.setAttribute('aria-busy', 'false');
  if (crash) {
    recordCrash(message);
  } else {
    lastRunIR = '';
    lastRunResult = null;
    lastRunCrash = null;
    updateReportButton();
  }
  editor.clearDiagnostics();
  setCheckLines('');
  const box = element('div', 'result result-error');
  box.append(
    element('div', 'result-summary', 'Internal interpreter error'),
    element('p', 'fatal-message', message),
    element(
      'p',
      'empty',
      'The wasm worker was restarted; the next run will use a fresh instance.',
    ),
  );
  printOutput.replaceChildren(element('p', 'empty', 'No program output.'));
  otherOutput.replaceChildren(box);
  outputMeta.textContent = '';
  restoreOutputFocus(outputFocus);
}

function shellQuote(value: string): string {
  if (value === '') return "''";
  if (/^[A-Za-z0-9_./:=+,-]+$/.test(value)) return value;
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

function buildOptionFlags(runOptions: RunOptions): string[] {
  const flags: string[] = [];
  if (runOptions.entryFunction !== DEFAULT_OPTIONS.entryFunction)
    flags.push(`--entry-function=${shellQuote(runOptions.entryFunction)}`);
  if (runOptions.fakeArgv0)
    flags.push(`--fake-argv0=${shellQuote(runOptions.fakeArgv0)}`);
  if (runOptions.deterministic) flags.push('--deterministic');
  flags.push(`--max-mem=${runOptions.maxMemMiB * 1024 * 1024}`);
  flags.push(`--max-steps=${runOptions.maxSteps}`);
  if (runOptions.maxStackDepth !== DEFAULT_OPTIONS.maxStackDepth)
    flags.push(`--max-stack-depth=${runOptions.maxStackDepth}`);
  if (runOptions.vscale !== DEFAULT_OPTIONS.vscale)
    flags.push(`--vscale=${runOptions.vscale}`);
  if (runOptions.seed !== DEFAULT_OPTIONS.seed)
    flags.push(`--seed=${runOptions.seed}`);
  if (runOptions.undefBehavior !== DEFAULT_OPTIONS.undefBehavior)
    flags.push(`--undef-behavior=${runOptions.undefBehavior}`);
  if (runOptions.nanBehavior !== DEFAULT_OPTIONS.nanBehavior)
    flags.push(`--nan-behavior=${runOptions.nanBehavior}`);
  if (!runOptions.fuseFMulAdd) flags.push('--fuse-fmuladd=false');
  if (runOptions.disableVerify) flags.push('--disable-verify');
  return flags;
}

function buildRunCommand(
  runOptions: RunOptions,
  result: RunResult | null,
): string {
  const parts = ['llubi', '--verbose', ...buildOptionFlags(runOptions)];
  if (runOptions.argv.length > 0)
    parts.push('--', ...runOptions.argv.map(shellQuote));

  const needsNot = result !== null && (!result.ok || result.exit.code !== 0);
  return `; RUN: ${needsNot ? 'not ' : ''}${parts.join(' ')} < %s 2>&1 | FileCheck %s`;
}

function updateRunCommand(
  runOptions: RunOptions,
  result: RunResult | null,
): void {
  const command = buildRunCommand(runOptions, result);
  runCommandText.textContent = command;
  updateRunCommandOverflow();
}

function updateRunCommandOverflow(): void {
  runCommandElement.classList.toggle(
    'is-truncated',
    runCommandElement.scrollWidth > runCommandElement.clientWidth,
  );
}

function stdoutLines(value: string): string[] {
  const lines = value.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function stdoutRemainderLines(result: RunResult): string[] {
  const lines = stdoutLines(result.stdout);
  const traceLines = result.trace
    .filter((entry) => entry.kind === 'stdout')
    .map((entry) => entry.text);
  if (traceLines.length === 0) return lines;
  if (traceLines.length >= lines.length) return [];
  return traceLines.every((line, index) => line === lines[index])
    ? lines.slice(traceLines.length)
    : [];
}

function buildOutputLines(
  result: RunResult,
  runOptions: RunOptions,
): string[] {
  const lines: string[] = [];
  for (const entry of result.trace) lines.push(...entry.text.split('\n'));
  lines.push(...stdoutRemainderLines(result));

  if (result.stderr) {
    const stderr = result.stderr
      .replace(/\r\n/g, '\n')
      .replace(/<input>/g, '<stdin>');
    lines.push(...stderr.split('\n'));
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  }

  for (const diagnostic of result.diagnostics) {
    if (diagnostic.phase !== 'runtime') continue;
    if (diagnostic.kind === 'immediate-ub') {
      lines.push(`Immediate UB detected: ${diagnostic.message}`);
    } else if (diagnostic.kind === 'unsupported') {
      lines.push(diagnostic.message);
    } else if (diagnostic.kind === 'error') {
      lines.push(`Error: ${diagnostic.message}`);
    }
  }

  if (result.exit.kind === 'failed') {
    lines.push(
      `error: Execution of function '${runOptions.entryFunction}' failed.`,
    );
  } else if (
    !result.ok &&
    result.diagnostics.some((diagnostic) =>
      /poison return value/i.test(diagnostic.message),
    )
  ) {
    lines.push(
      `error: Execution of function '${runOptions.entryFunction}' resulted in poison return value.`,
    );
  }
  return lines;
}

function buildCheckLines(result: RunResult, runOptions: RunOptions): string {
  if (result.trace.length === 0) return '';
  return buildOutputLines(result, runOptions)
    .map((line, index) => `; ${index === 0 ? 'CHECK' : 'CHECK-NEXT'}: ${line}`)
    .join('\n');
}

function extractAssertion(message: string): string | null {
  const line = message
    .split(/\r?\n/)
    .find((item) => item.includes('Assertion failed:'));
  if (!line) return null;
  const assertion = line
    .slice(line.indexOf('Assertion failed:'))
    .replace(/\)\s*$/, '')
    .trim();
  return assertion || null;
}

function stripAssertionLocation(assertion: string): string {
  return assertion
    .replace(/,\s*at:\s*.*$/i, '')
    .replace(/,\s*file\s+.*?,\s*line\s+\d+.*$/i, '')
    .trim();
}

function buildReportTitle(): string {
  if (lastRunCrash) {
    const assertion = extractAssertion(lastRunCrash);
    return `[llubi] ${
      assertion ? stripAssertionLocation(assertion) : 'Crash: TODO'
    }`;
  }
  const unsupported = lastRunResult?.diagnostics.find(
    (diagnostic) => diagnostic.kind === 'unsupported',
  );
  if (unsupported) return `[llubi] ${unsupported.message}`;
  return '[llubi] Unexpected behavior: TODO';
}

function buildReproducerRunLine(runOptions: RunOptions): string {
  const parts = ['; bin/llubi', ...buildOptionFlags(runOptions), '--verbose', 'input.ll'];
  if (runOptions.argv.length > 0)
    parts.push('--', ...runOptions.argv.map(shellQuote));
  return parts.join(' ');
}

function buildReportBody(): string {
  const outputLines = lastRunResult
    ? buildOutputLines(lastRunResult, lastRunOptions)
    : (lastRunCrash ?? '').split(/\r?\n/).filter(Boolean);
  const lines = [
    'Reproducer:',
    '```llvm',
    buildReproducerRunLine(lastRunOptions),
    stripTestDirectives(lastRunIR),
    '```',
    'llubi output:',
    '```',
    ...outputLines,
    '```',
  ];
  if (lastRunCrash) {
    lines.push('```', 'TODO: stack trace');
    const assertion = extractAssertion(lastRunCrash);
    if (assertion) lines.push(assertion);
    lines.push('```');
  }
  const info = currentBuildInfo
    ? `${currentBuildInfo.llvmVersion} (${
        currentBuildInfo.llvmCommitShort || currentBuildInfo.llvmCommit
      })`
    : 'unknown';
  lines.push(`llvm version: ${info}`);
  return lines.join('\n');
}

function updateReportButton(): void {
  const disabled = !lastRunIR || (!lastRunResult && !lastRunCrash);
  if (disabled && document.activeElement === reportBugButton)
    document.getElementById('other-output-title')?.focus();
  reportBugButton.disabled = disabled;
  reportBugButton.classList.toggle('is-crash', lastRunCrash !== null);
}

function openBugReport(): void {
  if (!lastRunIR || (!lastRunResult && !lastRunCrash)) return;
  const labels = ['tools:llubi'];
  if (lastRunCrash) labels.push('crash-on-valid');
  const params = new URLSearchParams({
    title: buildReportTitle(),
    body: buildReportBody(),
    labels: labels.join(','),
  });
  window.open(
    `https://github.com/llvm/llvm-project/issues/new?${params.toString()}`,
    '_blank',
    'noopener,noreferrer',
  );
}

function setCheckLines(text: string): void {
  lastCheckLines = text;
  const disable = text.length === 0;
  if (disable) {
    const active = document.activeElement;
    if (active === copyChecksButton || active === generateTestButton) {
      const heading = document.getElementById('other-output-title');
      if (heading) {
        if (active instanceof HTMLButtonElement)
          checkLinesFocusReturn = active;
        heading.focus();
      }
    }
  }
  copyChecksButton.disabled = disable;
  generateTestButton.disabled = disable;
  checkLinesSource.textContent = text;
  if (!disable && checkLinesFocusReturn) {
    if (document.activeElement === document.getElementById('other-output-title'))
      checkLinesFocusReturn.focus();
    checkLinesFocusReturn = null;
  }
}

function stripTestDirectives(ir: string): string {
  const lines = ir.split('\n').filter((line) => {
    if (
      /^\s*;\s*NOTE:\s*Assertions have been autogenerated by utils\/update_llubi_test_checks\.py/.test(
        line,
      )
    )
      return false;
    if (/^\s*;\s*RUN:\s*/.test(line)) return false;
    if (
      /^\s*;\s*(?:CHECK|[A-Z][A-Z0-9_-]*)(?:-[A-Z]+)?:/.test(line)
    )
      return false;
    return true;
  });
  return lines.join('\n').trim();
}

function buildFullTest(): string {
  const header =
    '; NOTE: Assertions have been autogenerated by utils/update_llubi_test_checks.py UTC_ARGS: --version 6';
  const run = (runCommandElement.textContent ?? '').trim();
  const ir = stripTestDirectives(editor.getValue());
  return `${header}\n${run}\n\n${ir}\n\n${lastCheckLines}\n`;
}

function announceCopyStatus(message: string): void {
  window.clearTimeout(copyStatusTimer);
  const announced =
    message === lastCopyStatus ? `${message}\u00A0` : message;
  copyStatus.textContent = announced;
  lastCopyStatus = announced;
  copyStatusTimer = window.setTimeout(() => {
    copyStatus.textContent = '';
  }, 1200);
}

interface CommandEventLike extends Event {
  readonly command: string;
  readonly source: Element | null;
}

function copyTargetText(target: HTMLElement): string {
  if (target.matches('input, textarea')) {
    return (target as HTMLInputElement | HTMLTextAreaElement).value.trim();
  }
  return (target.textContent ?? '').trim();
}

function feedbackTarget(source: HTMLButtonElement): HTMLButtonElement {
  return source === runCommandElement ? copyRunButton : source;
}

function setupCopyCommands(): void {
  if ('CommandEvent' in window) {
    document.addEventListener(
      'command' as keyof DocumentEventMap,
      (event) => {
        const { command, source } = event as unknown as CommandEventLike;
        if (command !== '--copy') return;
        const target = event.target;
        if (!(source instanceof HTMLButtonElement)) return;
        if (!(target instanceof HTMLElement)) return;
        if (source.disabled) return;
        const text = copyTargetText(target);
        if (!text) return;
        void copyText(text, feedbackTarget(source));
      },
      true,
    );
    return;
  }

  document.addEventListener('click', (event) => {
    const source = (event.target as Element | null)?.closest<HTMLButtonElement>(
      'button[command="--copy"]',
    );
    if (!source || source.disabled) return;
    const id = source.getAttribute('commandfor');
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    const text = copyTargetText(target);
    if (!text) return;
    void copyText(text, feedbackTarget(source));
  });
}

async function copyText(text: string, button: HTMLButtonElement): Promise<void> {
  if (!text) return;
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    try {
      copied = fallbackCopy(text);
    } catch {
      copied = false;
    }
  }
  announceCopyStatus(copied ? 'Copied to clipboard' : 'Copy failed');
  const originalText =
    button.dataset.copyLabel ?? (button.textContent ?? 'copy').trim();
  const storedAriaLabel = button.dataset.copyAriaLabel;
  const originalAriaLabel =
    storedAriaLabel !== undefined
      ? storedAriaLabel || null
      : button.getAttribute('aria-label');
  button.dataset.copyLabel = originalText;
  button.dataset.copyAriaLabel = originalAriaLabel ?? '';
  const feedback = copied ? 'copied' : 'copy failed';
  const accessibleFeedback = copied ? 'Copied' : 'Copy failed';
  button.setAttribute(
    'aria-label',
    `${accessibleFeedback}: ${originalAriaLabel ?? originalText}`,
  );
  button.textContent = feedback;
  const previous = copyFeedbackTimers.get(button);
  if (previous !== undefined) window.clearTimeout(previous);
  const timer = window.setTimeout(() => {
    button.textContent = originalText;
    if (originalAriaLabel !== null)
      button.setAttribute('aria-label', originalAriaLabel);
    else button.removeAttribute('aria-label');
    button.removeAttribute('data-copy-aria-label');
    copyFeedbackTimers.delete(button);
  }, 1200);
  copyFeedbackTimers.set(button, timer);
}

function fallbackCopy(text: string): boolean {
  const previous = document.activeElement;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.insetBlockStart = '0';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  try {
    return document.execCommand('copy');
  } finally {
    area.remove();
    if (previous instanceof HTMLElement)
      previous.focus({ preventScroll: true });
  }
}

function renderResult(result: RunResult, runOptions: RunOptions): void {
  const token = ++outputRenderToken;
  const outputFocus = captureOutputFocus();
  pendingOutputFocus = null;
  outputStale = false;
  traceRowsByLine.clear();
  printRowsByLine.clear();
  lastRunIR = activeRunIR || editor.getValue();
  lastRunOptions = runOptions;
  lastRunResult = result;
  lastRunCrash = null;
  updateReportButton();
  editor.setDiagnostics(result.diagnostics);
  outputMeta.textContent = `${result.durationMs} ms${
    result.truncated ? ' · truncated' : ''
  }`;
  updateRunCommand(runOptions, result);
  try {
    setCheckLines(buildCheckLines(result, runOptions));
  } catch {
    setCheckLines('');
  }

  const failed = !result.ok || result.exit.kind === 'failed';
  const warning =
    !failed &&
    (result.exit.kind === 'aborted' ||
      result.exit.kind === 'terminated' ||
      (result.exit.kind === 'exited' && result.exit.code !== 0));

  const statusText = `${result.exit.kind} ${result.exit.code}`;
  const diagnostic = failed || warning
    ? result.diagnostics.find((item) => item.severity === 'error') ??
      result.diagnostics[0]
    : undefined;
  const truncatedNote = result.truncated ? '; trace truncated' : '';
  setStatus(
    statusText,
    failed ? 'error' : warning ? 'warn' : 'ok',
    diagnostic
      ? `${statusText}: ${shortMessage(diagnostic.message)}${truncatedNote}`
      : `${statusText}${truncatedNote}`,
  );

  const root = element('div', 'result');
  let traceDone = Promise.resolve();

  if (result.trace.length > 0) {
    const trace = renderTrace(result.trace, token);
    root.append(trace.element);
    traceDone = trace.done;
  }

  if (result.diagnostics.length > 0) {
    const list = element('div', 'diagnostics');
    result.diagnostics.forEach((diagnostic, index) => {
      list.append(renderDiagnostic(diagnostic, index));
    });
    root.append(list);
  }

  if (result.trace.length === 0 && result.diagnostics.length === 0) {
    root.append(element('p', 'empty', 'No interpreter output.'));
  }

  const printDone = renderProgramOutput(result, token);
  otherOutput.replaceChildren(root);
  pendingOutputFocus = outputFocus;
  tryRestorePendingOutputFocus();
  void Promise.all([traceDone, printDone]).then(() => {
    if (token !== outputRenderToken) return;
    const focus = pendingOutputFocus;
    pendingOutputFocus = null;
    if (focus) restoreOutputFocus(focus);
    outputElement.setAttribute('aria-busy', 'false');
  });
}

function shortMessage(message: string): string {
  const line = message.split(/\r?\n/, 1)[0].trim();
  return line.length > 200 ? `${line.slice(0, 197)}…` : line;
}

function yieldToMain(): Promise<void> {
  const scheduler = (
    globalThis as {
      scheduler?: { yield?: () => Promise<void> };
    }
  ).scheduler;
  if (scheduler?.yield) return scheduler.yield();
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function appendInChunks<T>(
  container: HTMLElement,
  items: T[],
  create: (item: T) => Node,
  token: number,
  onDone: () => void,
): Promise<void> {
  let index = 0;
  while (index < items.length) {
    if (token !== outputRenderToken) return;
    const fragment = document.createDocumentFragment();
    const deadline = performance.now() + 50;
    do {
      fragment.append(create(items[index]));
      index += 1;
    } while (index < items.length && performance.now() < deadline);
    container.append(fragment);
    tryRestorePendingOutputFocus();
    if (index < items.length) await yieldToMain();
  }
  if (token !== outputRenderToken) return;
  onDone();
}

function createPrintLine(entry: TraceEntry): HTMLElement {
  const line = element('button', 'print-line', entry.text || ' ');
  line.type = 'button';
  line.tabIndex = -1;
  if (entry.line > 0) {
    line.dataset.line = String(entry.line);
    line.title = `Jump to line ${entry.line}`;
    line.addEventListener('click', () => {
      if (outputStale) return;
      activatePrintRow(line);
      revealOutputLine(entry.line);
    });
  } else {
    line.disabled = true;
  }
  if (entry.line > 0 && !printRowsByLine.has(entry.line))
    printRowsByLine.set(entry.line, line);
  return line;
}

function renderProgramOutput(
  result: RunResult,
  token: number,
): Promise<void> {
  printRowsByLine.clear();
  const entries = result.trace.filter((entry) => entry.kind === 'stdout');
  if (entries.length === 0) {
    printOutput.replaceChildren(
      result.stdout
        ? element('pre', 'output-text', result.stdout)
        : element('p', 'empty', 'No program output.'),
    );
    return Promise.resolve();
  }

  const lines = element('div', 'print-lines');
  printOutput.replaceChildren(lines);
  const remainder = stdoutRemainderLines(result).join('\n');
  const done = appendInChunks(lines, entries, createPrintLine, token, () => {
    if (remainder && token === outputRenderToken)
      lines.append(element('pre', 'output-text', remainder));
    setupPrintRoving(lines);
  });
  return done;
}

function setupPrintRoving(container: HTMLElement): void {
  const buttons = [
    ...container.querySelectorAll<HTMLButtonElement>('.print-line:not(:disabled)'),
  ];
  if (buttons.length === 0) return;
  const setTabStop = (active: HTMLButtonElement) => {
    for (const button of buttons) button.tabIndex = button === active ? 0 : -1;
  };
  const active =
    document.activeElement instanceof HTMLElement
      ? document.activeElement.closest<HTMLButtonElement>('.print-line')
      : null;
  setTabStop(active && container.contains(active) ? active : buttons[0]);
  container.addEventListener('focusin', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      '.print-line',
    );
    if (button && !button.disabled) setTabStop(button);
  });
  container.addEventListener('keydown', (event) => {
    const button = (document.activeElement as HTMLElement | null)?.closest<HTMLButtonElement>(
      '.print-line',
    );
    if (!button || button.disabled) return;
    const index = buttons.indexOf(button);
    if (index < 0) return;
    let next = index;
    if (event.key === 'ArrowDown') next = Math.min(buttons.length - 1, index + 1);
    else if (event.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else return;
    event.preventDefault();
    setTabStop(buttons[next]);
    buttons[next].focus();
  });
}

function setPrintTabStop(active: HTMLElement): void {
  for (const line of printOutput.querySelectorAll<HTMLButtonElement>(
    '.print-line:not(:disabled)',
  )) {
    line.tabIndex = line === active ? 0 : -1;
  }
}

function setTraceTabStop(row: HTMLElement): void {
  const trace = row.closest('.trace');
  if (!trace) return;
  for (const line of trace.querySelectorAll<HTMLButtonElement>('.trace-line')) {
    line.tabIndex = line.closest('.trace-row') === row ? 0 : -1;
  }
  for (const target of trace.querySelectorAll<HTMLButtonElement>('.trace-target')) {
    target.tabIndex = target.closest('.trace-row') === row ? 0 : -1;
  }
}

function activatePrintRow(row: HTMLElement): void {
  for (const active of printOutput.querySelectorAll('.print-line.is-active'))
    active.classList.remove('is-active');
  for (const active of otherOutput.querySelectorAll('.trace-row.is-active'))
    active.classList.remove('is-active');
  row.classList.add('is-active');
  setPrintTabStop(row);
}

function renderTrace(
  entries: TraceEntry[],
  token: number,
): { element: HTMLElement; done: Promise<void> } {
  traceRowsByLine.clear();
  const trace = element('div', 'trace');
  trace.setAttribute('role', 'group');
  trace.setAttribute('aria-label', 'Verbose trace');
  const traceEntries = entries.filter((entry) => entry.kind !== 'stdout');
  const done = appendInChunks(
    trace,
    traceEntries,
    createTraceRow,
    token,
    () => setupTraceRoving(trace),
  );
  return { element: trace, done };
}

function createTraceRow(entry: TraceEntry): HTMLElement {
  const row = element('div', `trace-row trace-${entry.kind ?? 'instruction'}`);
  row.dataset.line = String(entry.line);
  if (entry.targetLine) row.dataset.targetLine = String(entry.targetLine);

  const text = element('button', 'trace-line');
  text.type = 'button';
  text.tabIndex = -1;
  const arrow = entry.text.indexOf(' => ');
  if (arrow >= 0) {
    text.append(highlightLlvm(entry.text.slice(0, arrow)));
    text.append(document.createTextNode(' => '));
    text.append(document.createTextNode(entry.text.slice(arrow + 4)));
  } else {
    text.append(highlightLlvm(entry.text || ' '));
  }
  if (entry.line > 0) {
    text.title = `Jump to line ${entry.line}`;
    text.addEventListener('click', () => {
      if (outputStale) return;
      activateTraceRow(row);
      revealOutputLine(entry.line);
    });
  } else {
    text.disabled = true;
  }
  row.append(text);

  if (entry.targetLine && entry.targetLine > 0) {
    const target = element(
      'button',
      'trace-target',
      entry.kind === 'branch' ? 'label' : 'function',
    ) as HTMLButtonElement;
    target.type = 'button';
    target.tabIndex = -1;
    const targetKind = entry.kind === 'branch' ? 'label' : 'function';
    target.title = `Jump to ${targetKind} ${
      entry.targetName ?? ''
    } on line ${entry.targetLine}`;
    target.setAttribute('aria-label', target.title);
    target.addEventListener('click', () => {
      if (outputStale) return;
      activateTraceRow(row);
      revealOutputLine(entry.targetLine ?? 1);
    });
    row.append(target);
  }
  if (entry.line > 0 && !traceRowsByLine.has(entry.line))
    traceRowsByLine.set(entry.line, row);
  if (
    entry.targetLine &&
    entry.targetLine > 0 &&
    !traceRowsByLine.has(entry.targetLine)
  )
    traceRowsByLine.set(entry.targetLine, row);
  return row;
}

function setupTraceRoving(container: HTMLElement): void {
  const lines = [
    ...container.querySelectorAll<HTMLButtonElement>('.trace-line:not(:disabled)'),
  ];
  if (lines.length === 0) return;
  const targets = [
    ...container.querySelectorAll<HTMLButtonElement>('.trace-target'),
  ];
  const setTabStop = (active: HTMLButtonElement) => {
    const activeRow = active.closest('.trace-row');
    for (const line of lines) line.tabIndex = line === active ? 0 : -1;
    for (const target of targets) {
      target.tabIndex = target.closest('.trace-row') === activeRow ? 0 : -1;
    }
  };
  const activeRow =
    document.activeElement instanceof HTMLElement
      ? document.activeElement.closest<HTMLElement>('.trace-row')
      : null;
  const activeLine =
    activeRow && container.contains(activeRow)
      ? activeRow.querySelector<HTMLButtonElement>('.trace-line:not(:disabled)')
      : null;
  setTabStop(activeLine ?? lines[0]);
  container.addEventListener('focusin', (event) => {
    const element = event.target as HTMLElement;
    const row = element.closest('.trace-row');
    const line = row?.querySelector<HTMLButtonElement>('.trace-line:not(:disabled)');
    if (line) setTabStop(line);
  });
  container.addEventListener('keydown', (event) => {
    const active = document.activeElement as HTMLElement | null;
    if (!active) return;
    if (active.classList.contains('trace-target')) {
      if (event.key !== 'ArrowLeft') return;
      const line = active
        .closest('.trace-row')
        ?.querySelector<HTMLButtonElement>('.trace-line');
      if (!line) return;
      event.preventDefault();
      line.focus();
      return;
    }
    const line = active.closest<HTMLButtonElement>('.trace-line');
    if (!line) return;
    if (event.key === 'ArrowRight') {
      const target = line
        .closest('.trace-row')
        ?.querySelector<HTMLButtonElement>('.trace-target');
      if (!target) return;
      event.preventDefault();
      target.focus();
      return;
    }
    const index = lines.indexOf(line);
    if (index < 0) return;
    let next = index;
    if (event.key === 'ArrowDown') next = Math.min(lines.length - 1, index + 1);
    else if (event.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = lines.length - 1;
    else return;
    event.preventDefault();
    setTabStop(lines[next]);
    lines[next].focus();
  });
}

function activateTraceRow(row: HTMLElement): void {
  for (const active of otherOutput.querySelectorAll('.trace-row.is-active'))
    active.classList.remove('is-active');
  for (const active of printOutput.querySelectorAll('.print-line.is-active'))
    active.classList.remove('is-active');
  row.classList.add('is-active');
  setTraceTabStop(row);
}

function stripIrCommentAndStrings(line: string): string {
  let result = '';
  let inString = false;
  let escaped = false;
  for (const character of line) {
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === ';') break;
    result += character;
  }
  return result;
}

function intrinsicAnchor(name: string, index: LangRefIndex): string | null {
  let candidate = name;
  while (candidate.includes('.')) {
    if (Object.hasOwn(index.intrinsics, candidate))
      return index.intrinsics[candidate];
    candidate = candidate.slice(0, candidate.lastIndexOf('.'));
  }
  return Object.hasOwn(index.intrinsics, candidate)
    ? index.intrinsics[candidate]
    : null;
}

function collectLangRefReferences(
  line: string,
  index: LangRefIndex,
): LangRefReference[] {
  const code = stripIrCommentAndStrings(line);
  const wordPattern = /[A-Za-z_][A-Za-z0-9_.]*/g;
  const instructionAnchors = new Map<string, string>();
  for (const match of code.matchAll(wordPattern)) {
    const position = match.index ?? 0;
    const before = code[position - 1] ?? '';
    if (before === '@' || before === '%' || before === '!' || before === '.')
      continue;
    if (code[position + match[0].length] === ':') continue;
    const anchor = Object.hasOwn(index.instructions, match[0])
      ? index.instructions[match[0]]
      : undefined;
    if (anchor) instructionAnchors.set(match[0], anchor);
  }

  const matches: Array<{ position: number; reference: LangRefReference }> = [];
  const seen = new Set<string>();
  const add = (
    position: number,
    kind: LangRefReference['kind'],
    label: string,
    anchor: string,
  ) => {
    const key = `${kind}:${label}`;
    if (seen.has(key)) return;
    seen.add(key);
    matches.push({ position, reference: { label, kind, anchor } });
  };

  for (const match of code.matchAll(/@llvm\.[A-Za-z0-9_.$]+/g)) {
    const name = match[0].slice(1);
    const anchor = intrinsicAnchor(name, index);
    if (anchor) add(match.index ?? 0, 'intrinsic', `@${name}`, anchor);
  }

  for (const match of code.matchAll(/!([A-Za-z][A-Za-z0-9_.]*)/g)) {
    const name = match[1];
    const anchor = Object.hasOwn(index.metadata, name)
      ? index.metadata[name]
      : undefined;
    if (anchor) add(match.index ?? 0, 'metadata', `!${name}`, anchor);
  }

  for (const match of code.matchAll(wordPattern)) {
    const position = match.index ?? 0;
    const before = code[position - 1] ?? '';
    if (before === '@' || before === '%' || before === '!' || before === '.')
      continue;
    if (code[position + match[0].length] === ':') continue;
    const word = match[0];
    const instruction = Object.hasOwn(index.instructions, word)
      ? index.instructions[word]
      : undefined;
    if (instruction) {
      add(position, 'instruction', word, instruction);
      continue;
    }
    const keyword = Object.hasOwn(index.keywords, word)
      ? index.keywords[word]
      : undefined;
    if (keyword) {
      add(position, 'keyword', word, keyword);
      continue;
    }
    const owners = Object.hasOwn(index.instructionKeywords, word)
      ? index.instructionKeywords[word]
      : undefined;
    const owner = Array.isArray(owners)
      ? owners.find((name) => instructionAnchors.has(name))
      : undefined;
    if (owner) {
      add(position, 'keyword', word, instructionAnchors.get(owner) ?? '');
    }
  }

  matches.sort((left, right) => left.position - right.position);
  return matches.map(({ reference }) => reference);
}

function renderLangRefEmpty(message: string): void {
  langRefBar.replaceChildren(
    element('span', 'langref-label', 'LangRef'),
    element('span', 'langref-empty', message),
  );
  langRefBar.setAttribute('aria-label', `LangRef: ${message}`);
}

function updateLangRefForLine(line: number): void {
  if (!langRefIndex) {
    renderLangRefEmpty(
      langRefLoaded ? 'LangRef is unavailable' : 'Loading documentation…',
    );
    return;
  }
  if (line < 1 || line > editor.view.state.doc.lines) {
    renderLangRefEmpty('No current line');
    return;
  }
  const references = collectLangRefReferences(
    editor.view.state.doc.line(line).text,
    langRefIndex,
  );
  if (references.length === 0) {
    renderLangRefEmpty('No documented LLVM names on this line');
    return;
  }

  const index = langRefIndex;
  const baseUrl = externalHref(index.baseUrl, ['llvm.org', 'www.llvm.org']);
  if (!baseUrl) {
    renderLangRefEmpty('LangRef is unavailable');
    return;
  }
  langRefBar.replaceChildren(
    element('span', 'langref-label', 'LangRef'),
    ...references.map((reference) => {
      const link = document.createElement('a');
      link.className = `langref-link langref-${reference.kind}`;
      link.href = `${baseUrl}#${encodeURIComponent(reference.anchor)}`;
      link.target = '_blank';
      link.rel = 'noreferrer';
      link.textContent = reference.label;
      link.title = `Open ${reference.kind} ${reference.label} in the LLVM LangRef (new tab)`;
      return link;
    }),
  );
  langRefBar.setAttribute('aria-label', `LangRef references for line ${line}`);
}

function findTraceRow(line: number): HTMLElement | null {
  return traceRowsByLine.get(line) ?? null;
}

function findPrintRow(line: number): HTMLElement | null {
  return printRowsByLine.get(line) ?? null;
}

type OutputFocus =
  | { kind: 'trace'; line: number; targetLine?: number }
  | { kind: 'print'; line: number }
  | { kind: 'diagnostic'; index: number }
  | { kind: 'stack'; diagnosticIndex: number; frameIndex: number };

function captureOutputFocus(): OutputFocus | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;

  const stackLink = active.closest<HTMLElement>('.stack-link');
  if (stackLink && otherOutput.contains(stackLink)) {
    const diagnostic = stackLink.closest<HTMLElement>('.diagnostic');
    const diagnosticIndex = Number(diagnostic?.dataset.diagnosticIndex);
    const frameIndex = Number(stackLink.dataset.frameIndex);
    if (
      Number.isInteger(diagnosticIndex) &&
      diagnosticIndex >= 0 &&
      Number.isInteger(frameIndex) &&
      frameIndex >= 0
    )
      return { kind: 'stack', diagnosticIndex, frameIndex };
  }

  const diagnosticButton = active.closest<HTMLElement>('.diagnostic-main');
  if (diagnosticButton && otherOutput.contains(diagnosticButton)) {
    const index = Number(diagnosticButton.dataset.diagnosticIndex);
    if (Number.isInteger(index) && index >= 0)
      return { kind: 'diagnostic', index };
  }

  const printRow = active.closest<HTMLElement>('.print-line');
  if (printRow && printOutput.contains(printRow)) {
    const line = Number(printRow.dataset.line);
    return Number.isInteger(line) && line > 0
      ? { kind: 'print', line }
      : null;
  }

  const target = active.closest<HTMLElement>('.trace-target');
  const lineElement = active.closest<HTMLElement>('.trace-line');
  const row = (target ?? lineElement)?.closest<HTMLElement>('.trace-row');
  if (!row || !otherOutput.contains(row)) return null;
  const line = Number(row.dataset.line);
  const targetLine = Number(row.dataset.targetLine);
  if (target && Number.isInteger(targetLine) && targetLine > 0) {
    return {
      kind: 'trace',
      line: Number.isInteger(line) && line > 0 ? line : targetLine,
      targetLine,
    };
  }
  return Number.isInteger(line) && line > 0 ? { kind: 'trace', line } : null;
}

function findOutputFocusTarget(focus: OutputFocus): HTMLElement | null {
  if (focus.kind === 'print') return findPrintRow(focus.line);
  if (focus.kind === 'diagnostic') {
    return otherOutput.querySelector<HTMLElement>(
      `.diagnostic-main[data-diagnostic-index="${focus.index}"]:not(:disabled)`,
    );
  }
  if (focus.kind === 'stack') {
    return otherOutput.querySelector<HTMLElement>(
      `.diagnostic[data-diagnostic-index="${focus.diagnosticIndex}"] .stack-link[data-frame-index="${focus.frameIndex}"]`,
    );
  }
  if (focus.targetLine !== undefined) {
    const target = otherOutput.querySelector<HTMLElement>(
      `.trace-row[data-target-line="${focus.targetLine}"] .trace-target`,
    );
    if (target) return target;
  }
  const row = findTraceRow(focus.line);
  return (
    row?.querySelector<HTMLButtonElement>('.trace-line:not(:disabled)') ?? null
  );
}

function restoreOutputFocus(focus: OutputFocus | null): void {
  if (!focus) return;
  const active = document.activeElement;
  if (active && active !== document.body && active !== document.documentElement)
    return;
  const target = findOutputFocusTarget(focus);
  if (target) {
    target.focus();
    syncRovingForFocusedTarget(target);
    return;
  }
  const fallback =
    focus.kind === 'print'
      ? document.getElementById('print-output-title')
      : document.getElementById('other-output-title');
  fallback?.focus();
}

function tryRestorePendingOutputFocus(): void {
  if (!pendingOutputFocus) return;
  const active = document.activeElement;
  if (active && active !== document.body && active !== document.documentElement) {
    pendingOutputFocus = null;
    return;
  }
  const target = findOutputFocusTarget(pendingOutputFocus);
  if (!target) return;
  pendingOutputFocus = null;
  target.focus();
  syncRovingForFocusedTarget(target);
}

function syncRovingForFocusedTarget(target: HTMLElement): void {
  const printRow = target.closest<HTMLElement>('.print-line');
  if (printRow) {
    setPrintTabStop(printRow);
    return;
  }
  const row = target.closest<HTMLElement>('.trace-row');
  if (row) setTraceTabStop(row);
}

function clearActiveOutput(): void {
  for (const active of otherOutput.querySelectorAll('.trace-row.is-active'))
    active.classList.remove('is-active');
  for (const active of printOutput.querySelectorAll('.print-line.is-active'))
    active.classList.remove('is-active');
}

function syncOutputForLine(line: number, scroll: boolean): boolean {
  if (outputStale) {
    clearActiveOutput();
    return false;
  }
  const traceRow = findTraceRow(line);
  if (traceRow) {
    activateTraceRow(traceRow);
    if (scroll) traceRow.scrollIntoView({ block: 'nearest' });
    return true;
  }
  const printRow = findPrintRow(line);
  if (printRow) {
    activatePrintRow(printRow);
    if (scroll) printRow.scrollIntoView({ block: 'nearest' });
    return true;
  }
  clearActiveOutput();
  return false;
}

function revealTraceForLine(line: number): boolean {
  return syncOutputForLine(line, true);
}

function onEditorLineSelected(line: number): void {
  updateLangRefForLine(line);
  if (!suppressOutputSync) syncOutputForLine(line, false);
}

function revealOutputLine(line: number): void {
  if (
    editorStackElement.inert &&
    examplesPanel.classList.contains('is-open')
  )
    closeExamplesPanel(false);
  suppressOutputSync = true;
  editor.revealLine(line);
  suppressOutputSync = false;
}

function revealEditorLine(line: number): void {
  if (
    editorStackElement.inert &&
    examplesPanel.classList.contains('is-open')
  )
    closeExamplesPanel(false);
  editor.revealLine(line);
}

function renderDiagnostic(diagnostic: Diagnostic, index: number): HTMLElement {
  const article = element('article', `diagnostic diagnostic-${diagnostic.severity}`);
  article.dataset.diagnosticIndex = String(index);
  const location = diagnostic.line
    ? `${diagnostic.line}${diagnostic.column ? `:${diagnostic.column}` : ''}`
    : '';
  const button = element('button', 'diagnostic-main') as HTMLButtonElement;
  button.type = 'button';
  button.dataset.diagnosticIndex = String(index);
  const header = element('span', 'diagnostic-header');
  const severity = diagnostic.severity === 'warning' ? 'warning' : 'error';
  header.append(
    element('span', `diagnostic-severity diagnostic-severity-${severity}`, severity),
    element('span', 'diagnostic-phase', diagnostic.phase),
    element(
      'span',
      'diagnostic-message',
      diagnostic.message,
    ),
  );
  if (location) header.append(element('span', 'diagnostic-location', `line ${location}`));
  button.append(header);
  const line = Number.isInteger(diagnostic.line)
    ? diagnostic.line
    : diagnostic.frames?.find(
        (frame) => Number.isInteger(frame.line) && (frame.line ?? 0) > 0,
      )?.line;
  if (line && Number.isInteger(line) && line > 0) {
    button.addEventListener('click', () => revealEditorLine(line));
  } else {
    button.disabled = true;
  }
  article.append(button);

  if (diagnostic.frames && diagnostic.frames.length > 0) {
    const frames = element('ol', 'stack');
    frames.setAttribute('role', 'list');
    diagnostic.frames.forEach((frame, frameIndex) => {
      const item = element('li', 'stack-frame');
      if (Number.isInteger(frame.line) && (frame.line ?? 0) > 0) {
        const frameButton = element(
          'button',
          'stack-link',
          `${frame.function || '<unknown>'}:${frame.line}`,
        ) as HTMLButtonElement;
        frameButton.type = 'button';
        frameButton.dataset.frameIndex = String(frameIndex);
        frameButton.addEventListener('click', () =>
          revealEditorLine(frame.line ?? 1),
        );
        item.append(frameButton);
      } else {
        item.append(element('span', 'muted', frame.function || '<unknown>'));
      }
      item.append(element('code', 'stack-instruction', frame.instruction));
      frames.append(item);
    });
    article.append(frames);
  }

  if (diagnostic.detail) {
    article.append(
      element('pre', 'output-text diagnostic-detail-text', diagnostic.detail),
    );
  }
  return article;
}


function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function fetchJson(path: string, timeout = 8000): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(new URL(path, document.baseURI), {
      cache: 'no-cache',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    window.clearTimeout(timer);
  }
}

async function loadCompletionCatalog(): Promise<CompletionCatalog> {
  try {
    const catalog = await fetchJson('completions.json');
    if (!isCompletionCatalog(catalog))
      throw new Error('invalid completion catalog');
    return catalog;
  } catch (error) {
    console.warn('completion catalog is unavailable', error);
    return {
      keywords: [],
      instructions: [],
      types: [],
      attributes: [],
      metadata: [],
      intrinsics: [],
      libcalls: [],
    };
  }
}

function showLicenseMessage(message: string, retry = false): void {
  const hadFocus = licensesBody.contains(document.activeElement);
  const content = element('div', 'licenses-message');
  const status = element('p', 'empty', message);
  status.setAttribute('role', 'status');
  content.append(status);
  if (retry) {
    const button = element('button', 'secondary', 'Try again');
    button.type = 'button';
    button.addEventListener('click', () => {
      licenseCatalogPromise = null;
      showLicenseMessage('Loading third-party licenses…');
      void loadLicenseCatalog();
    });
    content.append(button);
  }
  licensesBody.replaceChildren(content);
  if (hadFocus) licensesClose.focus();
}

function renderLicenseCatalog(catalog: LicenseCatalog): void {
  const fragment = document.createDocumentFragment();
  fragment.append(
    element(
      'p',
      'licenses-intro',
      'The deployed playground includes the components below. Frontend package data is generated at build time from the installed production dependencies.',
    ),
  );

  for (const component of catalog.core) {
    const section = element('section', 'licenses-section');
    section.append(
      element('h3', '', component.title),
      element('p', '', component.description),
      element('p', 'licenses-meta', `License: ${component.license}`),
    );
    const details = document.createElement('details');
    const summary = element('summary', '', `View ${component.license} license text`);
    const licenseText = element('pre', 'license-text', component.text);
    licenseText.tabIndex = 0;
    licenseText.setAttribute('role', 'region');
    licenseText.setAttribute(
      'aria-label',
      `${component.title} license text`,
    );
    details.append(summary, licenseText);
    section.append(details);
    const rawHref = sameOriginHref(component.raw);
    if (rawHref) {
      const raw = document.createElement('a');
      raw.className = 'license-raw';
      raw.href = component.raw;
      raw.target = '_blank';
      raw.rel = 'noreferrer';
      raw.title = 'Open in a new tab';
      raw.setAttribute(
        'aria-label',
        `Open raw license text for ${component.title} in a new tab`,
      );
      raw.textContent = 'Open raw license text';
      section.append(raw);
    }
    fragment.append(section);
  }

  const frontend = element('section', 'licenses-section');
  frontend.append(
    element('h3', '', 'Frontend packages'),
    element(
      'p',
      'licenses-meta',
      `${catalog.frontend.packages.length} production packages from the web bundle.`,
    ),
  );
  const table = element('table', 'licenses-table');
  table.append(
    element('caption', 'sr-only', 'Frontend production packages and versions'),
  );
  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const title of ['Package', 'Version', 'License']) {
    const heading = element('th', '', title);
    heading.scope = 'col';
    headRow.append(heading);
  }
  head.append(headRow);
  const body = document.createElement('tbody');
  for (const pkg of catalog.frontend.packages) {
    const row = document.createElement('tr');
    row.append(
      element('td', '', pkg.name),
      element('td', '', pkg.version),
      element('td', '', pkg.license),
    );
    body.append(row);
  }
  table.append(head, body);
  frontend.append(table);

  for (const group of catalog.frontend.licenseGroups) {
    const details = document.createElement('details');
    const licenseText = element('pre', 'license-text', group.text);
    licenseText.tabIndex = 0;
    licenseText.setAttribute('role', 'region');
    licenseText.setAttribute(
      'aria-label',
      `${group.license} license text for ${group.packages.length} packages`,
    );
    details.append(
      element(
        'summary',
        '',
        `${group.license} license text (${group.packages.length} packages)`,
      ),
      licenseText,
    );
    frontend.append(details);
  }
  fragment.append(frontend);

  const notes = element('section', 'licenses-section');
  notes.append(
    element('h3', '', 'Notes'),
    element(
      'p',
      '',
      "Emscripten's default allocator includes dlmalloc by Doug Lea, released to the public domain under CC0. No attribution is required for dlmalloc.",
    ),
    element(
      'p',
      '',
      "LLVM's license file explains how third-party files inside its source tree identify their own notices; those per-file terms remain applicable.",
    ),
    element(
      'p',
      '',
      'LLVM is a trademark of the LLVM Foundation. This project is an independent playground and is not affiliated with or endorsed by the LLVM Project or the LLVM Foundation.',
    ),
  );
  fragment.append(notes);
  licensesBody.replaceChildren(fragment);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLicenseCatalog(value: unknown): value is LicenseCatalog {
  if (!isPlainRecord(value) || !isPlainRecord(value.frontend)) return false;
  const { core, frontend } = value;
  if (!Array.isArray(core) || !Array.isArray(frontend.packages) || !Array.isArray(frontend.licenseGroups))
    return false;
  if (
    !core.every(
      (item) =>
        isPlainRecord(item) &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.description === 'string' &&
        typeof item.license === 'string' &&
        typeof item.raw === 'string' &&
        typeof item.text === 'string',
    )
  )
    return false;
  if (
    !frontend.packages.every(
      (item) =>
        isPlainRecord(item) &&
        typeof item.name === 'string' &&
        typeof item.version === 'string' &&
        typeof item.license === 'string',
    )
  )
    return false;
  return frontend.licenseGroups.every(
    (item) =>
      isPlainRecord(item) &&
      typeof item.license === 'string' &&
      typeof item.text === 'string' &&
      Array.isArray(item.packages) &&
      item.packages.every(
        (pkg) =>
          isPlainRecord(pkg) &&
          typeof pkg.name === 'string' &&
          typeof pkg.version === 'string',
      ),
  );
}

async function loadLicenseCatalog(): Promise<void> {
  if (licenseCatalog) {
    renderLicenseCatalog(licenseCatalog);
    return;
  }
  if (licenseCatalogPromise) return;
  const request = (async () => {
    const data = await fetchJson('licenses.json', 10_000);
    if (!isLicenseCatalog(data)) throw new Error('invalid license catalog');
    return data;
  })();
  licenseCatalogPromise = request;
  try {
    licenseCatalog = await request;
    renderLicenseCatalog(licenseCatalog);
  } catch (error) {
    licenseCatalogPromise = null;
    console.warn('third-party license catalog is unavailable', error);
    showLicenseMessage('Third-party license data is unavailable.', true);
  }
}

function openLicensesDialog(): void {
  if (licensesDialog.open) return;
  licensesToggle.setAttribute('aria-expanded', 'true');
  licensesDialog.showModal();
  if (licenseCatalog) renderLicenseCatalog(licenseCatalog);
  else {
    showLicenseMessage('Loading third-party licenses…');
    void loadLicenseCatalog();
  }
}

function setupDialogLightDismiss(dialog: HTMLDialogElement): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  let pressedOutside = false;
  const isOutside = (event: PointerEvent): boolean => {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };
  dialog.addEventListener('pointerdown', (event) => {
    pressedOutside = isOutside(event);
  });
  dialog.addEventListener('pointercancel', () => {
    pressedOutside = false;
  });
  dialog.addEventListener('pointerup', (event) => {
    if (pressedOutside && isOutside(event)) dialog.close();
    pressedOutside = false;
  });
}

function isStringMap(value: unknown): value is Record<string, string> {
  return (
    isPlainRecord(value) &&
    Object.values(value).every((item) => typeof item === 'string')
  );
}

function isLangRefIndex(value: unknown): value is LangRefIndex {
  if (!isPlainRecord(value)) return false;
  return (
    typeof value.baseUrl === 'string' &&
    isStringMap(value.instructions) &&
    isStringMap(value.intrinsics) &&
    isStringMap(value.keywords) &&
    isStringMap(value.metadata) &&
    isPlainRecord(value.instructionKeywords) &&
    Object.values(value.instructionKeywords).every(
      (item) =>
        Array.isArray(item) && item.every((name) => typeof name === 'string'),
    ) &&
    externalHref(value.baseUrl, ['llvm.org', 'www.llvm.org']) !== null
  );
}

function isBuildInfo(value: unknown): value is BuildInfo {
  if (!isPlainRecord(value)) return false;
  return (
    typeof value.llvmVersion === 'string' &&
    typeof value.llvmCommit === 'string' &&
    typeof value.llvmCommitShort === 'string' &&
    typeof value.llvmCommitDate === 'string' &&
    typeof value.buildTime === 'string' &&
    typeof value.emscriptenVersion === 'string' &&
    typeof value.wasmBytes === 'number' &&
    Number.isFinite(value.wasmBytes)
  );
}

async function loadLangRefIndex(): Promise<LangRefIndex | null> {
  try {
    const index = await fetchJson('langref.json', 10_000);
    if (!isLangRefIndex(index)) throw new Error('invalid LangRef index');
    return index;
  } catch (error) {
    console.warn('LangRef index is unavailable', error);
    return null;
  }
}

async function loadBuildInfo(): Promise<void> {
  try {
    const info = await fetchJson('build-info.json', 5000);
    if (!isBuildInfo(info)) throw new Error('invalid build info');
    currentBuildInfo = info;
    renderBuildInfo(info);
  } catch {
    buildInfoElement.textContent = 'development build';
  }
}

function externalHref(value: string, hosts: string[]): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !hosts.includes(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

function sameOriginHref(value: string): string | null {
  try {
    const url = new URL(value, document.baseURI);
    return url.origin === window.location.origin ? url.href : null;
  } catch {
    return null;
  }
}

function renderBuildInfo(info: BuildInfo): void {
  buildInfoElement.replaceChildren();
  buildInfoElement.append(
    element('span', 'build-item', `LLVM ${info.llvmVersion}`),
    element('span', 'build-separator', '·'),
  );
  const commitHref = /^[0-9a-f]{40}$/i.test(info.llvmCommit)
    ? `https://github.com/llvm/llvm-project/commit/${info.llvmCommit}`
    : null;
  if (commitHref) {
    const link = document.createElement('a');
    link.className = 'text-link';
    link.href = commitHref;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.title = 'Open this LLVM commit in a new tab';
    link.textContent = info.llvmCommitShort || info.llvmCommit.slice(0, 12);
    buildInfoElement.append(link);
  } else {
    buildInfoElement.append(element('span', 'build-item', 'unknown commit'));
  }
  buildInfoElement.append(
    element('span', 'build-separator', '·'),
    element(
      'span',
      'build-item',
      `built ${info.buildTime.replace('T', ' ').replace('Z', ' UTC')}`,
    ),
  );
  buildInfoElement.title = [
    `LLVM: ${info.llvmVersion}`,
    `Commit: ${info.llvmCommit}`,
    `Commit date: ${info.llvmCommitDate}`,
    `Built: ${info.buildTime}`,
    `Emscripten: ${info.emscriptenVersion}`,
    `Wasm size: ${(info.wasmBytes / (1024 * 1024)).toFixed(1)} MiB`,
  ].join('\n');
}
