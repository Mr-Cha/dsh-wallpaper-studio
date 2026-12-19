import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const CLIENT_URL = new URL('../client.js', import.meta.url);

/** Load the hand-written ModuleLoader wrapper with a tiny React stub. */
async function loadClient() {
  const source = await readFile(CLIENT_URL, 'utf8');
  let definition;
  const React = {
    Fragment: 'Fragment',
    createElement(type, props, ...children) {
      return {
        type,
        props: props || {},
        children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false),
      };
    },
    useCallback(fn) { return fn; },
    useEffect() {},
    useMemo(fn) { return fn(); },
    useRef(initial) { return { current: initial }; },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}]; },
  };
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(next) { definition = next; } } },
  });
  assert.ok(definition, 'client.js should register its ModuleLoader module');
  const module = definition.factory((name) => {
    assert.equal(name, 'react');
    return React;
  });
  return { React, module };
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  visit(node);
  for (const child of node.children || []) walk(child, visit);
}

function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object') return (node.children || []).map(textOf).join('');
  return '';
}

function nodes(node, predicate) {
  const matches = [];
  walk(node, (item) => { if (predicate(item)) matches.push(item); });
  return matches;
}

const state = (dim) => ({
  wallpaper: {
    filename: 'wl-test.jpg',
    kind: 'upload',
    source: 'local',
    updatedAt: '2026-12-19T08:00:00.000Z',
  },
  fit: 'cover',
  dim,
});

test('brightness conversion keeps stored darkness while exposing 100% as the original image', async () => {
  const { module } = await loadClient();
  const { brightnessFromDim, dimFromBrightness, MIN_BRIGHTNESS, MAX_BRIGHTNESS, MAX_DIM } = module.__test;

  assert.equal(MIN_BRIGHTNESS, 20);
  assert.equal(MAX_BRIGHTNESS, 100);
  assert.equal(MAX_DIM, 80);
  assert.equal(brightnessFromDim(0), 100);
  assert.equal(brightnessFromDim(80), 20);
  assert.equal(brightnessFromDim(33), 67);
  assert.equal(brightnessFromDim(33.6), 66);
  assert.equal(brightnessFromDim(999), 20);
  assert.equal(brightnessFromDim(-5), 100);
  assert.equal(brightnessFromDim('invalid'), 100);

  assert.equal(dimFromBrightness(100), 0);
  assert.equal(dimFromBrightness(20), 80);
  assert.equal(dimFromBrightness(67), 33);
  assert.equal(dimFromBrightness(66.6), 33);
  assert.equal(dimFromBrightness(0), 80);
  assert.equal(dimFromBrightness(120), 0);
  assert.equal(dimFromBrightness('invalid'), 0);

  for (let dim = 0; dim <= 80; dim += 1) {
    assert.equal(dimFromBrightness(brightnessFromDim(dim)), dim);
  }
});

test('display settings expose a 20–100 brightness slider derived from saved dim', async () => {
  const { module } = await loadClient();
  const { DisplayCard, shared } = module.__test;

  for (const [dim, brightness] of [[0, 100], [33, 67], [80, 20]]) {
    shared.state = state(dim);
    const tree = DisplayCard();
    const slider = nodes(tree, (node) => node.type === 'input' && node.props.type === 'range')[0];
    assert.ok(slider, 'the brightness slider should render');
    assert.equal(slider.props.id, 'dshw-brightness');
    assert.equal(slider.props.min, 20);
    assert.equal(slider.props.max, 100);
    assert.equal(slider.props.step, 1);
    assert.equal(slider.props.value, brightness);
    assert.equal(slider.props['aria-valuetext'], `${brightness}%`);
    const label = nodes(tree, (node) => node.type === 'label' && node.props.htmlFor === 'dshw-brightness')[0];
    assert.equal(textOf(label), '壁纸亮度');
    assert.match(textOf(tree), new RegExp(`${brightness}%`));
    assert.match(textOf(tree), /100% 显示原图/);
    assert.equal(textOf(tree).includes('暗色遮罩'), false);
  }
});

test('preview omits the dark layer at 100% brightness and reports brightness for saved settings', async () => {
  const { module } = await loadClient();
  const { Preview } = module.__test;
  const render = (dim) => Preview({ state: state(dim), resetBusy: false, onReset() {}, resetError: '' });

  const original = render(0);
  assert.equal(nodes(original, (node) => node.props?.className === 'dshw-preview-dim').length, 0);
  const originalCaption = nodes(original, (node) => node.props?.className === 'dshw-preview-caption')[0];
  assert.match(textOf(originalCaption), /亮度 100% · 原图/);

  const darkened = render(33);
  const darkLayer = nodes(darkened, (node) => node.props?.className === 'dshw-preview-dim')[0];
  assert.ok(darkLayer);
  assert.equal(darkLayer.props.style.background, 'rgba(4, 7, 14, 0.33)');
  const caption = nodes(darkened, (node) => node.props?.className === 'dshw-preview-caption')[0];
  assert.match(textOf(caption), /亮度 67%/);
  assert.equal(textOf(caption).includes('遮罩'), false);
});

test('moving the brightness slider previews immediately before settings are applied', async () => {
  const { module } = await loadClient();
  const { DisplayCard, Preview, shared } = module.__test;
  shared.state = state(0);
  shared.preview = null;

  const settings = DisplayCard();
  const slider = nodes(settings, (node) => node.type === 'input' && node.props.type === 'range')[0];
  slider.props.onChange({ target: { value: '40' } });
  assert.equal(shared.preview.fit, 'cover');
  assert.equal(shared.preview.brightness, 40);

  const tree = Preview({ state: shared.state, resetBusy: false, onReset() {}, resetError: '' });
  const darkLayer = nodes(tree, (node) => node.props?.className === 'dshw-preview-dim')[0];
  assert.ok(darkLayer, 'the draft brightness should add a preview dark layer');
  assert.equal(darkLayer.props.style.background, 'rgba(4, 7, 14, 0.6)');
  const caption = nodes(tree, (node) => node.props?.className === 'dshw-preview-caption')[0];
  assert.match(textOf(caption), /亮度 40%/);

  slider.props.onChange({ target: { value: '100' } });
  const restored = Preview({ state: shared.state, resetBusy: false, onReset() {}, resetError: '' });
  assert.equal(nodes(restored, (node) => node.props?.className === 'dshw-preview-dim').length, 0);
  assert.match(textOf(nodes(restored, (node) => node.props?.className === 'dshw-preview-caption')[0]), /亮度 100% · 原图/);
  shared.preview = null;
});

test('surface strength rises smoothly from full brightness to the darkest setting', async () => {
  const { module } = await loadClient();
  const { surfaceStrength } = module.__test;

  assert.equal(surfaceStrength(0), 0);
  assert.equal(surfaceStrength(20), 0.25);
  assert.equal(surfaceStrength(40), 0.5);
  assert.equal(surfaceStrength(60), 0.75);
  assert.equal(surfaceStrength(80), 1);
  assert.equal(surfaceStrength(999), 1);
  assert.equal(surfaceStrength(-10), 0);
  assert.equal(surfaceStrength('invalid'), 0);
});

test('DSH base surfaces never stack back up when the brightness slider is lowered', async () => {
  const { module } = await loadClient();
  const { CSS } = module.__test;

  const shellBlock = CSS.slice(CSS.indexOf('html[data-dsh-wallpaper="on"] body {'), CSS.indexOf('html[data-dsh-wallpaper="on"] body[data-ds-dark-theme]'));
  const darkStart = CSS.indexOf('html[data-dsh-wallpaper="on"] body[data-ds-dark-theme] {');
  const darkBlock = CSS.slice(darkStart, CSS.indexOf('\n}', darkStart) + 2);

  for (const block of [shellBlock, darkBlock]) {
    for (const token of ['--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-specific-sidebar-fill']) {
      const declaration = block.split('\n').find((line) => line.includes(`${token}:`));
      assert.ok(declaration, `${token} should be overridden`);
      assert.match(declaration, /transparent !important/, `${token} should not add another full-surface scrim at any brightness`);
    }
    assert.doesNotMatch(block, /var\(--dshw-glass-factor/, 'brightness must not make native multi-layer token scrims stack up again');
    // Popup and control layers stay readable; they are not painted across the full shell.
    for (const token of ['--dsw-alias-bg-layer-2', '--dsw-alias-bg-layer-3', '--dsw-alias-bg-overlay']) {
      const declaration = block.split('\n').find((line) => line.includes(`${token}:`));
      assert.match(declaration, /rgba\(\d+, \d+, \d+, 0\.\d+\) !important/);
    }
  }
});

test('wallpaper stays sharp behind native panes and studio surfaces', async () => {
  const { module } = await loadClient();
  const { CSS } = module.__test;
  const frame = 'html[data-dsh-wallpaper="on"] div:has(> [data-shell-bottom]):has(> [data-shell-overlay])';
  const rule = (selector) => {
    const start = CSS.indexOf(`${selector} {`);
    assert.notEqual(start, -1, `missing rule for ${selector}`);
    return CSS.slice(start, CSS.indexOf('}', start) + 1);
  };

  assert.match(rule(frame), /background: transparent !important/);
  const sidebar = rule(`${frame} > div:has(+ div + [data-rightbar-col])`);
  const center = rule(`${frame} > div:has(+ [data-rightbar-col])`);
  const right = rule(`${frame} > [data-rightbar-col]`);
  for (const pane of [sidebar, center, right]) {
    assert.match(pane, /background: rgba\([^)]*calc\(0\.\d+ \+ 0\.\d+ \* var\(--dshw-glass-factor, 0\)\)\) !important/);
    const [, base, lift] = pane.match(/calc\((0\.\d+) \+ (0\.\d+) \* var\(--dshw-glass-factor, 0\)\)/);
    assert.ok(Number(lift) > 0, 'pane tint must thicken as the global brightness darkening rises');
    assert.ok(Number(base) + Number(lift) >= 0.799, 'the darkest setting must keep a light backing for dark text without relying on blur');
    assert.doesNotMatch(pane, /backdrop-filter|filter:|blur\(|brightness\(|saturate\(/, 'text backing must be a plain tint and must not blur or filter the wallpaper behind it');
    assert.doesNotMatch(pane, /1 - var\(--dshw-glass-factor/, 'pane backing must not disappear when its brightness boost is removed');
  }
  // The studio's own overlays sit on top of the wallpaper too, so none of them may
  // blur their backdrop. Their fill alone keeps labels readable.
  for (const selector of ['.dshw-card', '.dshw-preview-chip', '.dshw-placeholder-content', '.dshw-btn--glass']) {
    assert.doesNotMatch(rule(selector), /backdrop-filter|filter:\s*blur\(/, `${selector} must not blur the wallpaper beneath it`);
  }
  assert.doesNotMatch(CSS, /backdrop-filter\s*:/i, 'no wallpaper surface should ask the compositor to blur its backdrop');
});

test('native panes keep readable backplates and crisp boundaries without blurring the wallpaper', async () => {
  const { module } = await loadClient();
  const { CSS } = module.__test;
  const frame = 'html[data-dsh-wallpaper="on"] div:has(> [data-shell-bottom]):has(> [data-shell-overlay])';
  const dark = 'html[data-dsh-wallpaper="on"] body[data-ds-dark-theme] div:has(> [data-shell-bottom]):has(> [data-shell-overlay])';
  const rules = (selector) => {
    const found = [];
    let from = 0;
    while (true) {
      const start = CSS.indexOf(`${selector} {`, from);
      if (start === -1) break;
      found.push(CSS.slice(start, CSS.indexOf('}', start) + 1));
      from = start + selector.length + 2;
    }
    return found;
  };

  for (const [kind, suffix] of [
    ['sidebar', ' > div:has(+ div + [data-rightbar-col])'],
    ['chat', ' > div:has(+ [data-rightbar-col])'],
    ['right', ' > [data-rightbar-col]'],
  ]) {
    const light = rules(`${frame}${suffix}`);
    const night = rules(`${dark}${suffix}`);
    assert.equal(light.length, 1, `${kind} should have one light backplate rule`);
    assert.equal(night.length, 1, `${kind} should have one dark backplate rule`);
    const [, base, lift] = light[0].match(/calc\((0\.\d+) \+ (0\.\d+) \* var\(--dshw-glass-factor, 0\)\)/);
    assert.ok(Number(base) >= 0.4, `${kind} needs a clearly visible solid tint at full brightness`);
    assert.ok(Number(base) <= 0.72 && Number(base) + Number(lift) <= 0.9, `${kind} must stay translucent instead of hiding the wallpaper`);
    for (const rule of [light[0], night[0]]) {
      assert.match(rule, /box-shadow: inset -?1px 0 0 rgba\([^)]+\)/, `${kind} needs a crisp vertical pane boundary`);
      assert.doesNotMatch(rule, /backdrop-filter|filter:|blur\(|brightness\(|saturate\(/, 'pane clarity must never come from blurring the wallpaper');
    }
  }

  const shellBlock = CSS.slice(CSS.indexOf('html[data-dsh-wallpaper="on"] body {'), CSS.indexOf('html[data-dsh-wallpaper="on"] body[data-ds-dark-theme]'));
  const darkStart = CSS.indexOf('html[data-dsh-wallpaper="on"] body[data-ds-dark-theme] {');
  const darkBlock = CSS.slice(darkStart, CSS.indexOf('\n}', darkStart) + 2);
  for (const [theme, block] of [['light', shellBlock], ['dark', darkBlock]]) {
    for (const token of ['--dsw-alias-label-primary', '--dsw-alias-label-secondary', '--dsw-alias-label-tertiary', '--dsw-alias-label-caption', '--dsw-alias-border-l2', '--dsw-alias-border-l3', '--dsw-alias-border-l4']) {
      assert.ok(block.split('\n').some((line) => line.includes(`${token}:`) && line.includes('!important')), `${theme} wallpaper mode should strengthen ${token}`);
    }
    for (const token of ['--dsw-specific-bubble', '--dsw-specific-input-major', '--dsw-specific-selector', '--dsw-alias-interactive-bg-hover']) {
      assert.match(block, new RegExp(`${token}: rgba\\([^)]*0\\.\\d+\\) !important`), `${theme} wallpaper mode should give ${token} a solid readable tint`);
    }
  }
});

test('the chat composer gets a readable card, stronger controls, and a visible focus boundary', async () => {
  const { module } = await loadClient();
  const { CSS } = module.__test;
  const lightSelector = 'html[data-dsh-wallpaper="on"] [data-composer-card]';
  const lightFocus = 'html[data-dsh-wallpaper="on"] [data-composer-card]:focus-within';
  const darkSelector = 'html[data-dsh-wallpaper="on"] body[data-ds-dark-theme] [data-composer-card]';
  const block = (selector) => {
    const start = CSS.indexOf(`${selector} {`);
    assert.notEqual(start, -1, `missing rule for ${selector}`);
    return CSS.slice(start, CSS.indexOf('}', start) + 1);
  };
  const checkCard = (text) => {
    assert.match(text, /background: rgba\([^)]*0\.9\d*\) !important/);
    assert.match(text, /border(?:-color)?: (?:1px solid )?rgba\([^)]+0\.[2-6]\d*\) !important/);
    assert.match(text, /box-shadow: [^;]*inset 0 1px 0 rgba\([^)]+\) !important/);
    assert.doesNotMatch(text, /backdrop-filter|filter:/);
  };
  checkCard(block(lightSelector));
  checkCard(block(darkSelector));
  const focusRule = block(lightFocus);
  assert.match(focusRule, /border-color: rgba\([^)]+0\.[5-9]\d*\) !important/);
  assert.match(focusRule, /box-shadow: 0 0 0 2px rgba\([^)]+\)/);
  assert.doesNotMatch(focusRule, /backdrop-filter|filter:/);
});

test('the wallpaper workbench keeps its own readable cards when shell scrims fade to zero', async () => {
  const { module } = await loadClient();
  const { CSS } = module.__test;
  const pageBlock = CSS.slice(CSS.indexOf('.dshw-page {'), CSS.indexOf('.dshw-page[data-dsh-wallpaper-page]'));
  const surface = pageBlock.split('\n').find((line) => line.includes('--dshw-surface:'));
  const field = pageBlock.split('\n').find((line) => line.includes('--dshw-field:'));
  assert.ok(surface && field);
  assert.doesNotMatch(surface, /var\(--dsw-alias-bg-layer/, 'workbench cards must not become transparent when DSH layer tokens are overridden');
  assert.doesNotMatch(field, /var\(--dsw-alias-bg-layer/, 'workbench inputs need their own readable fill');
  assert.match(surface, /rgba\(255, 255, 255, 0\.[789]\d*\)/);
});
