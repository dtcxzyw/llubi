import { expect, test } from '@playwright/test';

type ThemeName = 'dark' | 'light' | 'colorblind' | 'high-contrast';

const THEMES: ThemeName[] = ['dark', 'light', 'colorblind', 'high-contrast'];
const BACKGROUNDS = ['bg', 'panel', 'panel-2', 'panel-3'];
const FOREGROUNDS = [
  'text',
  'muted',
  'accent',
  'ok',
  'warn',
  'error',
  'syntax-comment',
  'syntax-string',
  'syntax-number',
  'syntax-keyword',
  'syntax-type',
  'syntax-local',
  'syntax-global',
  'syntax-label',
  'syntax-attribute',
  'syntax-meta',
  'syntax-operator',
  'syntax-punctuation',
];

function channel(value: number): number {
  const normalized = value / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const value = hex.replace('#', '');
  return (
    0.2126 * channel(Number.parseInt(value.slice(0, 2), 16)) +
    0.7152 * channel(Number.parseInt(value.slice(2, 4), 16)) +
    0.0722 * channel(Number.parseInt(value.slice(4, 6), 16))
  );
}

function contrast(foreground: string, background: string): number {
  const values = [luminance(foreground), luminance(background)].sort(
    (left, right) => right - left,
  );
  return (values[0] + 0.05) / (values[1] + 0.05);
}

function mix(foreground: string, background: string, alpha: number): string {
  const foregroundValue = foreground.replace('#', '');
  const backgroundValue = background.replace('#', '');
  let result = '#';
  for (const offset of [0, 2, 4]) {
    const value = Math.round(
      Number.parseInt(foregroundValue.slice(offset, offset + 2), 16) * alpha +
        Number.parseInt(backgroundValue.slice(offset, offset + 2), 16) *
          (1 - alpha),
    );
    result += value.toString(16).padStart(2, '0');
  }
  return result;
}

test('meets WCAG AA contrast in every theme', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  const select = page.locator('#theme-select');

  for (const theme of THEMES) {
    await select.selectOption(theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const tokens = await page.evaluate((names) => {
      const style = getComputedStyle(document.documentElement);
      return Object.fromEntries(
        names.map((name) => [
          name,
          style.getPropertyValue(`--${name}`).trim(),
        ]),
      );
    }, [
      ...BACKGROUNDS,
      ...FOREGROUNDS,
      'border-strong',
      'on-accent',
    ]);
    const threshold = theme === 'high-contrast' ? 7 : 4.5;
    const failures: string[] = [];

    for (const foreground of FOREGROUNDS) {
      for (const background of BACKGROUNDS) {
        const ratio = contrast(tokens[foreground], tokens[background]);
        if (ratio < threshold) {
          failures.push(
            `${foreground} on ${background}: ${ratio.toFixed(2)}:1`,
          );
        }
      }
    }
    const onAccent = contrast(tokens['on-accent'], tokens.accent);
    if (onAccent < 4.5) {
      failures.push(`on-accent on accent: ${onAccent.toFixed(2)}:1`);
    }

    for (const background of BACKGROUNDS) {
      const ratio = contrast(tokens['border-strong'], tokens[background]);
      if (ratio < 3) {
        failures.push(
          `border-strong on ${background}: ${ratio.toFixed(2)}:1`,
        );
      }
    }

    const overlays = [
      { name: 'active editor line', value: mix(tokens.accent, tokens.panel, 0.08) },
      { name: 'active output row', value: mix(tokens.accent, tokens['panel-2'], 0.08) },
      { name: 'selection', value: mix(tokens.accent, tokens.panel, 0.12) },
    ];
    for (const overlay of overlays) {
      for (const foreground of FOREGROUNDS.filter(
        (name) => name === 'text' || name.startsWith('syntax-'),
      )) {
        const ratio = contrast(tokens[foreground], overlay.value);
        if (ratio < threshold) {
          failures.push(
            `${foreground} on ${overlay.name}: ${ratio.toFixed(2)}:1`,
          );
        }
      }
    }
    const selectionText = contrast(
      tokens.text,
      mix(tokens.accent, tokens.panel, 0.32),
    );
    if (selectionText < 4.5) {
      failures.push(`selected text: ${selectionText.toFixed(2)}:1`);
    }

    expect(failures, `${theme} contrast failures`).toEqual([]);
  }
});

test('keeps content usable at 200% text size', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });

  await expect(page.locator('#theme-select')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Source' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Licenses' })).toBeVisible();
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);

  const buildInfo = page.locator('#build-info');
  const buildMetrics = await buildInfo.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(buildMetrics.scrollWidth).toBeLessThanOrEqual(
    buildMetrics.clientWidth + 1,
  );

  await page.getByRole('button', { name: 'Parameters' }).click();
  const params = page.locator('#params');
  await expect(params).toBeVisible();
  expect(await params.evaluate((element) => getComputedStyle(element).overflowY)).toBe(
    'auto',
  );
  const paramsMetrics = await params.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(paramsMetrics.scrollWidth).toBeLessThanOrEqual(
    paramsMetrics.clientWidth + 1,
  );

  const plus = page.locator(
    '.number-button[data-target="opt-max-mem"][data-direction="1"]',
  );
  const plusBox = await plus.boundingBox();
  expect(plusBox?.width ?? 0).toBeGreaterThanOrEqual(40);

  await page.locator('#params-reset').scrollIntoViewIfNeeded();
  await expect(page.locator('#params-reset')).toBeVisible();
  await expect(page.locator('#opt-max-steps')).toBeVisible();

  const output = page.locator('#output');
  expect(
    await output.evaluate((element) => getComputedStyle(element).overflowY),
  ).toBe('auto');
  await page
    .locator('.other-section .output-section-header')
    .scrollIntoViewIfNeeded();
  await expect(page.locator('.other-section .output-section-header')).toBeVisible();
});

test('provides a named editor, a level-one heading, and skip navigation', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);

  const editor = page.locator('.cm-content');
  await expect(editor).toHaveAttribute('aria-label', 'LLVM IR editor');
  await expect(
    page.getByRole('heading', { level: 1, name: /llubi playground/i }),
  ).toBeVisible();

  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to LLVM IR editor' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(editor).toBeFocused();
});

test('describes the licenses dialog and exposes separator values', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);

  const dialog = page.getByRole('dialog', { name: 'Third-party licenses' });
  await page.getByRole('button', { name: 'Licenses' }).click();
  await expect(dialog).toHaveAccessibleDescription(
    'Components redistributed by the playground and their license texts.',
  );
  await page.keyboard.press('Escape');

  const splitter = page.locator('#splitter');
  await expect(splitter).toHaveAttribute('aria-valuemin', '20');
  await expect(splitter).toHaveAttribute('aria-valuemax', '80');
  await expect(splitter).toHaveAttribute('aria-valuetext', /editor width/);
  await splitter.focus();
  await page.keyboard.press('Home');
  await expect(splitter).toHaveAttribute('aria-valuenow', '20');
  await page.keyboard.press('End');
  await expect(splitter).toHaveAttribute('aria-valuenow', '80');

  const resizer = page.locator('#output-resizer');
  await expect(resizer).toHaveAttribute('aria-valuemin', '15');
  await expect(resizer).toHaveAttribute('aria-valuemax', '85');
  await expect(resizer).toHaveAttribute('aria-valuetext', /program output height/);
});

test('keeps the full output out of a live region', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await expect(page.locator('#output')).not.toHaveAttribute('aria-live', 'polite');
});

test('uses target-sized standalone links in the header and parameter help', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.getByRole('button', { name: 'Parameters' }).click();

  for (const locator of [
    page.getByRole('link', { name: 'Source' }),
    page.getByRole('button', { name: 'Licenses' }),
    page.locator('a.doc-link.inline'),
  ]) {
    const box = await locator.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  }
});

test('associates every parameter label with its control', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);

  for (const id of [
    'theme-select',
    'opt-argv0',
    'opt-argv',
    'opt-undef',
    'opt-nan',
    'opt-deterministic',
    'opt-fuse',
    'opt-verify',
  ]) {
    const label = page.locator(`label[for="${id}"]`);
    await expect(label).toHaveCount(1);
    expect(
      await label.evaluate((element) => (element as HTMLLabelElement).control?.id),
    ).toBe(id);
  }
});

test('exposes the main panes as headings', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await expect(
    page.getByRole('heading', { level: 2, name: 'LLVM IR' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Output' }),
  ).toBeVisible();
});

test('keeps the parameter tooltip visible while it is hovered', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.getByRole('button', { name: 'Parameters' }).click();

  const help = page
    .locator('.param-help')
    .filter({ hasText: 'Max memory (MiB)' });
  const tooltip = page.locator('#param-tooltip');
  await help.hover();
  await expect(tooltip).toBeVisible();

  const box = await tooltip.boundingBox();
  if (!box) throw new Error('tooltip has no box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
  await expect(tooltip).toBeVisible();

  await page.mouse.move(0, 0);
  await expect(tooltip).toBeHidden();
});

test('dismisses a hover tooltip when focus moves elsewhere', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.getByRole('button', { name: 'Parameters' }).click();

  const tooltip = page.locator('#param-tooltip');
  await page
    .locator('.param-help')
    .filter({ hasText: 'Max steps' })
    .hover();
  await expect(tooltip).toBeVisible();
  await page
    .locator('.number-button[data-target="opt-max-mem"][data-direction="-1"]')
    .focus();
  await expect(tooltip).toBeHidden();
});

test('light-dismisses the licenses dialog from the backdrop', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.getByRole('button', { name: 'Licenses' }).click();
  const dialog = page.getByRole('dialog', { name: 'Third-party licenses' });
  await expect(dialog).toBeVisible();

  await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Licenses' })).toBeFocused();
});

test('gives the execution toolbar one roving tab stop', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  const toolbar = page.getByRole('toolbar', { name: 'Execution controls' });
  await expect(toolbar).toBeVisible();
  const auto = toolbar.getByRole('button', { name: 'Auto' });
  await auto.focus();
  await page.keyboard.press('ArrowRight');
  await expect(
    toolbar.getByRole('button', { name: 'Manual' }),
  ).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#run-command')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(
    toolbar.getByRole('button', { name: 'Copy test command' }),
  ).toBeFocused();
  await page.keyboard.press('End');
  await expect(
    toolbar.getByRole('button', { name: 'Parameters' }),
  ).toBeFocused();
  await page.keyboard.press('Home');
  await expect(auto).toBeFocused();
});

test('keeps panes usable at 200% text on a narrow viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });

  const metrics = await page.evaluate(() => {
    const editor = document.querySelector('.editor-pane')!.getBoundingClientRect();
    const output = document.querySelector('.output-pane')!.getBoundingClientRect();
    const outputBody = document.querySelector('#output')!.getBoundingClientRect();
    return {
      editor: editor.height,
      output: output.height,
      outputBody: outputBody.height,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
  expect(metrics.editor).toBeGreaterThan(0);
  expect(metrics.output).toBeGreaterThan(0);
  expect(metrics.outputBody).toBeGreaterThan(0);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);

  const headerItems = await page.evaluate(() =>
    ['status', 'output-meta', 'copy-checks', 'generate-test', 'report-bug'].map(
      (id) => {
        const rect = document.getElementById(id)!.getBoundingClientRect();
        return { id, left: rect.left, right: rect.right };
      },
    ),
  );
  for (const item of headerItems) {
    expect(item.left, item.id).toBeGreaterThanOrEqual(0);
    expect(item.right, item.id).toBeLessThanOrEqual(391);
  }

  const brand = await page.locator('.brand').boundingBox();
  expect(brand?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((brand?.x ?? 0) + (brand?.width ?? 0)).toBeLessThanOrEqual(391);

  await page.getByRole('button', { name: 'Parameters' }).click();
  const params = await page.locator('#params').evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(params.scrollWidth).toBeLessThanOrEqual(params.clientWidth + 1);

  const maxMemory = page.locator('#opt-max-mem');
  await maxMemory.focus();
  const tooltip = page.locator('#param-tooltip');
  await expect(tooltip).toBeVisible();
  const overlap = await page.evaluate(() => {
    const a = document
      .getElementById('opt-max-mem')!
      .getBoundingClientRect();
    const b = document.getElementById('param-tooltip')!.getBoundingClientRect();
    return !(
      b.right <= a.left ||
      b.left >= a.right ||
      b.bottom <= a.top ||
      b.top >= a.bottom
    );
  });
  expect(overlap).toBe(false);
  const tooltipBox = await tooltip.boundingBox();
  expect((tooltipBox?.y ?? 0) + (tooltipBox?.height ?? 0)).toBeLessThanOrEqual(
    845,
  );
});

test('keeps output visible at 200% text on a short viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });
  await page.getByRole('button', { name: 'Parameters' }).click();

  const metrics = await page.evaluate(() => ({
    output: document.querySelector('#output')!.getBoundingClientRect().height,
    editor: document.querySelector('.editor-body')!.getBoundingClientRect()
      .height,
  }));
  expect(metrics.output).toBeGreaterThan(0);
  expect(metrics.editor).toBeGreaterThan(0);
});

test('enlarges primary controls on touch screens', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.getByRole('button', { name: 'Manual' }).click();

  for (const locator of [
    page.locator('#run'),
    page.locator('#params-toggle'),
    page.locator('#run-command'),
    page.getByRole('button', { name: 'Parameters' }),
    page.locator('#copy-checks'),
    page.locator('.trace-line').first(),
  ]) {
    const box = await locator.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await context.close();
});

test('announces only settled run states', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  const live = page.locator('#status-live');
  await expect(live).toHaveText(/returned 0/);

  await page.getByRole('button', { name: 'Manual' }).click();
  await page.locator('.cm-content').click();
  await page.keyboard.type('; status');
  await expect(page.locator('#status')).toHaveText('modified');
  await expect(live).toHaveText(/returned 0/);
});

test('keeps license content reachable at 200% text on a narrow screen', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 480 },
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });
  await page.getByRole('button', { name: 'Licenses' }).click();
  const dialog = page.getByRole('dialog', { name: 'Third-party licenses' });
  await expect(dialog).toBeVisible();

  const geometry = await page.evaluate(() => {
    const dialog = document.querySelector('#licenses-dialog')!;
    const body = document.querySelector<HTMLElement>('#licenses-body')!;
    const close = document.querySelector<HTMLElement>('#licenses-close')!;
    const dialogRect = dialog.getBoundingClientRect();
    const closeRect = close.getBoundingClientRect();
    body.scrollTop = body.scrollHeight;
    const last = body.lastElementChild?.getBoundingClientRect();
    return {
      dialogBottom: dialogRect.bottom,
      dialogRight: dialogRect.right,
      closeRight: closeRect.right,
      closeBottom: closeRect.bottom,
      bodyBottom: body.getBoundingClientRect().bottom,
      lastBottom: last?.bottom ?? 0,
      bodyClientHeight: body.clientHeight,
      bodyScrollHeight: body.scrollHeight,
    };
  });
  expect(geometry.closeRight).toBeLessThanOrEqual(geometry.dialogRight + 1);
  expect(geometry.closeBottom).toBeLessThanOrEqual(geometry.dialogBottom + 1);
  expect(geometry.bodyBottom).toBeLessThanOrEqual(geometry.dialogBottom + 1);
  expect(geometry.bodyScrollHeight).toBeGreaterThan(geometry.bodyClientHeight);
  expect(geometry.lastBottom).toBeLessThanOrEqual(geometry.dialogBottom + 1);
  await context.close();
});

test('keeps the examples drawer inside a short viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.locator('#examples-toggle').click();
  await expect(page.locator('#examples-panel')).toHaveClass(/is-open/);

  const metrics = await page.evaluate(() => {
    const panel = document
      .querySelector('#examples-panel')!
      .getBoundingClientRect();
    const body = document.querySelector('.examples-body')!;
    return {
      panelBottom: panel.bottom,
      viewport: window.innerHeight,
      bodyScrollHeight: body.scrollHeight,
      bodyClientHeight: body.clientHeight,
      documentScrollHeight: document.documentElement.scrollHeight,
    };
  });
  expect(metrics.panelBottom).toBeLessThanOrEqual(metrics.viewport + 1);
  expect(metrics.documentScrollHeight).toBeLessThanOrEqual(
    metrics.viewport + 1,
  );
  expect(metrics.bodyScrollHeight).toBeGreaterThan(metrics.bodyClientHeight);
});

test('keeps toggles and the active option visible in forced colors', async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);

  const selectedMode = page.locator('#mode-auto');
  expect(
    await selectedMode.evaluate((element) => getComputedStyle(element).outlineStyle),
  ).toBe('solid');

  await page.getByRole('button', { name: 'Parameters' }).click();
  await page.locator('#opt-entry').focus();
  const activeOption = page.locator('#entry-menu [aria-selected="true"]');
  await expect(activeOption).toHaveCount(1);
  expect(
    await activeOption.evaluate(
      (element) => getComputedStyle(element).outlineStyle,
    ),
  ).toBe('solid');
});

test('keeps form controls at 16px or larger to avoid mobile zoom', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.getByRole('button', { name: 'Parameters' }).click();
  await page.locator('#examples-toggle').click();

  for (const id of [
    'theme-select',
    'opt-entry',
    'opt-argv0',
    'opt-argv',
    'opt-max-mem',
    'opt-undef',
    'examples-filter',
  ]) {
    const size = await page
      .locator(`#${id}`)
      .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    expect(size, id).toBeGreaterThanOrEqual(16);
  }
});

test('names and focuses the scrollable output and license regions', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);

  for (const [id, name] of [
    ['print-output', 'Program output'],
    ['other-output', 'Interpreter output'],
  ] as const) {
    const region = page.locator(`#${id}`);
    await expect(region).toHaveAttribute('role', 'region');
    await expect(region).toHaveAttribute('tabindex', '0');
    await expect(region).toHaveAccessibleName(name);
  }

  await page.getByRole('button', { name: 'Licenses' }).click();
  const details = page.locator('#licenses-body details').first();
  await details.locator('summary').click();
  const licenseText = details.locator('.license-text');
  await expect(licenseText).toHaveAttribute('role', 'region');
  await expect(licenseText).toHaveAttribute('tabindex', '0');
  await expect(licenseText).toHaveAccessibleName(/license text$/);
  await licenseText.focus();
  await page.keyboard.press('PageDown');
  await expect
    .poll(() => licenseText.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
});

test('exposes toolbar groups and separators', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  const toolbar = page.getByRole('toolbar', { name: 'Execution controls' });
  for (const name of ['Run mode', 'Execution', 'Test command', 'Options']) {
    await expect(toolbar.getByRole('group', { name })).toBeAttached();
  }
  await expect(toolbar.getByRole('separator')).toHaveCount(3);
});

test('keeps the obscured editor out of the narrow examples overlay', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.locator('#examples-toggle').click();
  await expect(page.locator('#examples-panel')).toHaveClass(/is-open/);
  expect(
    await page
      .locator('.editor-stack')
      .evaluate((element) => (element as HTMLElement).inert),
  ).toBe(true);
  await expect(page.locator('#examples-filter')).toBeFocused();

  for (let index = 0; index < 8; index += 1) {
    await page.keyboard.press('Tab');
    await expect(page.locator('.cm-content')).not.toBeFocused();
  }

  await page.locator('#examples-builtin .example-item').first().focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#examples-toggle')).toBeFocused();
  await expect(page.locator('#examples-panel')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(
    await page
      .locator('.editor-stack')
      .evaluate((element) => (element as HTMLElement).inert),
  ).toBe(false);
});


test('keeps the theme picker named when its label is hidden', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await expect(page.getByRole('combobox', { name: 'Theme' })).toBeVisible();
  await context.close();
});

test('keeps the editor pane header usable at a narrow split', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });
  await page.locator('#splitter').focus();
  await page.keyboard.press('Home');

  const geometry = await page.evaluate(() => {
    const meta = document.getElementById('editor-meta')!.getBoundingClientRect();
    const button = document
      .getElementById('examples-toggle')!
      .getBoundingClientRect();
    const pane = document.querySelector('.editor-pane')!.getBoundingClientRect();
    return {
      overlap: !(
        meta.right <= button.left ||
        meta.left >= button.right ||
        meta.bottom <= button.top ||
        meta.top >= button.bottom
      ),
      buttonRight: button.right,
      paneRight: pane.right,
    };
  });
  expect(geometry.overlap).toBe(false);
  expect(geometry.buttonRight).toBeLessThanOrEqual(geometry.paneRight + 1);

  await page.locator('#examples-toggle').click();
  await expect(page.locator('#examples-panel')).toHaveClass(/is-open/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#examples-panel')).not.toHaveClass(/is-open/);
});

test('uses an overlay examples drawer when the editor pane is narrow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.locator('#splitter').focus();
  await page.keyboard.press('Home');

  const editorWidthBefore = await page
    .locator('#editor')
    .evaluate((element) => element.getBoundingClientRect().width);
  await page.locator('#examples-toggle').click();
  await expect(page.locator('#examples-panel')).toHaveClass(/is-open/);
  const editorWidthAfter = await page
    .locator('#editor')
    .evaluate((element) => element.getBoundingClientRect().width);
  expect(editorWidthAfter).toBeGreaterThan(80);
  expect(Math.abs(editorWidthBefore - editorWidthAfter)).toBeLessThanOrEqual(1);
  expect(
    await page
      .locator('.editor-stack')
      .evaluate((element) => (element as HTMLElement).inert),
  ).toBe(true);
});


test('keeps output usable with touch targets at 200% text', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 480 },
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });
  const metrics = await page.evaluate(() => {
    const pane = document.querySelector('.output-pane')!.getBoundingClientRect();
    const header = document
      .querySelector('.output-pane .pane-header')!
      .getBoundingClientRect();
    const output = document.getElementById('output')!.getBoundingClientRect();
    return {
      paneHeight: pane.height,
      headerHeight: header.height,
      outputHeight: output.height,
    };
  });
  expect(metrics.outputHeight).toBeGreaterThan(160);
  expect(metrics.headerHeight).toBeLessThan(metrics.paneHeight * 0.7);
  await context.close();
});

test('closes the overlay before focusing the editor from the skip link', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.locator('#status')).toHaveClass(/status-ok/);
  await page.locator('#examples-toggle').click();
  await expect(page.locator('#examples-panel')).toHaveClass(/is-open/);
  await page.getByRole('link', { name: 'Skip to LLVM IR editor' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cm-content')).toBeFocused();
  await expect(page.locator('#examples-panel')).not.toHaveClass(/is-open/);
  expect(
    await page
      .locator('.editor-stack')
      .evaluate((element) => (element as HTMLElement).inert),
  ).toBe(false);
});
