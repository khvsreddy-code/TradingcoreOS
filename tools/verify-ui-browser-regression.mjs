#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';

const baseUrl = new URL(String(process.env.TCO_BROWSER_BASE_URL || '').trim());
const stateFile = String(process.env.TCO_BROWSER_STATE_FILE || '').trim();
const outputDir = resolve(String(process.env.TCO_UI_OUTPUT_DIR || 'artifacts/ui-regression').trim());
const baselineDir = resolve(String(process.env.TCO_UI_BASELINE_DIR || 'visual-baselines/ui').trim());
const requireBaselines = process.env.TCO_UI_REQUIRE_BASELINES === 'true';
const maxMismatchPercent = Number(process.env.TCO_UI_MAX_MISMATCH_PERCENT || 1.5);
const commit = String(process.env.GITHUB_SHA || process.env.TCO_COMMIT_SHA || 'local').trim();

if (!baseUrl.protocol || !baseUrl.pathname.replace(/\/$/, '').endsWith('/live')) {
  throw new Error('TCO_BROWSER_BASE_URL must be an absolute URL ending in /live.');
}
if (!stateFile) throw new Error('TCO_BROWSER_STATE_FILE is required for authenticated UI evidence.');
if (!Number.isFinite(maxMismatchPercent) || maxMismatchPercent < 0 || maxMismatchPercent > 100) {
  throw new Error('TCO_UI_MAX_MISMATCH_PERCENT must be between 0 and 100.');
}
mkdirSync(outputDir, { recursive: true });

let authenticatedContext = true;
function globalArgs() { return stateFile && authenticatedContext ? ['--state', stateFile] : []; }
function run(args, allowFailure = false) {
  const result = spawnSync('agent-browser', [...globalArgs(), ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  if (result.error) throw result.error;
  const stdout = String(result.stdout || '').trim();
  const stderr = String(result.stderr || '').trim();
  if (!allowFailure && result.status !== 0) {
    throw new Error('agent-browser ' + args.join(' ') + ' failed: ' + (stderr || stdout || 'unknown error'));
  }
  return { output: [stdout, stderr].filter(Boolean).join('\n'), status: result.status, stderr };
}
function evalJson(expression) {
  const result = run(['eval', 'JSON.stringify((' + expression + '))']);
  try { return JSON.parse(result.output); }
  catch { throw new Error('Browser evaluation did not return JSON: ' + result.output.slice(0, 500)); }
}
function assert(condition, message) { if (!condition) throw new Error(message); }

const captures = [];
const baselineChecks = [];
const visualFailures = [];
async function capture(name, route, width, height, authenticated = true, beforeScreenshot) {
  authenticatedContext = authenticated;
  run(['close'], true);
  run(['set', 'viewport', String(width), String(height), '1']);
  const url = new URL(route, baseUrl.origin);
  run(['open', url.toString()]);
  run(['wait', '--load', 'domcontentloaded']);
  run(['wait', '--fn', '!!document.body && document.body.innerText.trim().length > 0']);
  await new Promise(resolvePromise => setTimeout(resolvePromise, 900));

  const page = evalJson(`(() => {
    const body = document.body.innerText || '';
    const rect = document.documentElement.getBoundingClientRect();
    const loginVisible = Array.from(document.querySelectorAll('input[type="password"]')).some(input => {
      const rect = input.getBoundingClientRect();
      const style = getComputedStyle(input);
      return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    }) && /sign\\s*in|log\\s*in|authentication required/i.test(body);
    const authStorageKeys = Object.keys(localStorage || {}).filter(key => /supabase|auth/i.test(key));
    const scripts = performance.getEntriesByType('resource').map(entry => entry.name).filter(src => /\\.m?js(?:[?#]|$)/i.test(src));
    return {
      title: document.title,
      url: location.href,
      bodyLength: body.trim().length,
      loginVisible,
      authStorageKeys: authStorageKeys.length,
      viewport: {width: innerWidth, height: innerHeight, devicePixelRatio},
      document: {width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight},
      rootFontSize: getComputedStyle(document.documentElement).fontSize,
      scripts,
      errorOverlay: !!document.querySelector('[data-nextjs-dialog], .vite-error-overlay, #webpack-dev-server-client-overlay'),
      routeError: body.includes('Workspace route error'),
      workspace: !!document.querySelector('.vela-workspace'),
      monaco: !!document.querySelector('.monaco-editor'),
      editorFallback: !!document.querySelector('[aria-label="CoreSpirit source editor"]')
    };
  })()`);

  assert(page.bodyLength > 0, name + ': blank page.');
  assert(!page.errorOverlay && !page.routeError, name + ': route error overlay detected.');
  if (authenticated) {
    assert(!page.loginVisible && page.authStorageKeys > 0, name + ': authenticated CI session did not hydrate.');
  }
  if (width <= 420) {
    assert(page.document.width <= width + 2, name + ': horizontal document overflow at the mobile viewport (' + page.document.width + 'px > ' + width + 'px).');
  }

  if (name === 'terminal-1-desktop') {
    const compilerScripts = page.scripts.filter(src => /core.?spirit.*compiler|compiler.*core.?spirit/i.test(src));
    assert(compilerScripts.length === 0, 'Initial chart route loaded CoreSpirit compiler scripts before the authoring surface opened: ' + compilerScripts.join(', '));
  }

  if (beforeScreenshot) await beforeScreenshot(page);
  const fileName = name + '--' + width + 'x' + height + '.png';
  const outputPath = join(outputDir, fileName);
  run(['screenshot', outputPath]);
  const captureRecord = {
    name, route: url.pathname + url.search, file: fileName, authenticated,
    commit, capturedAt: new Date().toISOString(),
    viewport: page.viewport, document: page.document,
    userAgent: evalJson('navigator.userAgent'),
    compilerScriptsLoaded: page.scripts.filter(src => /core.?spirit.*compiler|compiler.*core.?spirit/i.test(src)),
    pageTitle: page.title,
  };
  captures.push(captureRecord);

  const baselinePath = join(baselineDir, fileName);
  if (existsSync(baselinePath)) {
    const diffPath = join(outputDir, name + '--' + width + 'x' + height + '.diff.png');
    const diff = run(['diff', 'screenshot', '--baseline', baselinePath, '--output', diffPath], true);
    const match = diff.output.match(/([0-9]+(?:\\.[0-9]+)?)%\\s+pixels?\\s+differ/i);
    const mismatchPercent = match ? Number(match[1]) : null;
    assert(mismatchPercent !== null, 'Could not parse screenshot diff output for ' + fileName + ': ' + diff.output);
    const passed = mismatchPercent <= maxMismatchPercent;
    baselineChecks.push({name, file: fileName, baseline: baselinePath, diff: diffPath, mismatchPercent, maxMismatchPercent, passed});
    if (!passed) visualFailures.push(name + ': screenshot mismatch ' + mismatchPercent + '% exceeds ' + maxMismatchPercent + '%; review the diff artifact and approve an updated baseline if intended.');
  } else {
    baselineChecks.push({name, file: fileName, baseline: baselinePath, missing: true, passed: !requireBaselines});
    if (requireBaselines) visualFailures.push(name + ': reviewed visual baseline is missing at ' + baselinePath + '. Review the capture artifact and commit the approved PNG.');
  }
  return page;
}

try {
  const publicLanding = [
    {name:'landing-desktop', route:'/', width:1440, height:1000, auth:false},
    {name:'landing-mobile', route:'/', width:390, height:844, auth:false},
  ];
  for (const item of publicLanding) await capture(item.name, item.route, item.width, item.height, item.auth);

  const authenticatedViews = [
    {name:'workspace-desktop', route:'/dashboard', width:1440, height:1000},
    {name:'workspace-mobile', route:'/dashboard', width:390, height:844},
    {name:'terminal-1-desktop', route:'/live?velaLayout=1', width:1440, height:1000},
    {name:'terminal-1-mobile', route:'/live?velaLayout=1', width:390, height:844},
    {name:'terminal-4-desktop', route:'/live?velaLayout=4', width:1440, height:1000},
    {name:'terminal-8-desktop', route:'/live?velaLayout=8', width:1440, height:1000},
    {name:'corespirit-editor-desktop', route:'/corespirit', width:1440, height:1000},
    {name:'corespirit-editor-mobile', route:'/corespirit', width:390, height:844},
    {name:'corespirit-docs-desktop', route:'/corespirit/docs', width:1440, height:1000},
  ];
  for (const item of authenticatedViews) await capture(item.name, item.route, item.width, item.height, true);

  await capture('corespirit-studio-dock', '/live?velaLayout=1', 1440, 1000, true, async () => {
    const initial = evalJson(`(() => ({
      scripts: performance.getEntriesByType('resource').map(entry => entry.name).filter(src => /\\.m?js(?:[?#]|$)/i.test(src)),
      button: !!document.querySelector('[aria-label="Open CoreSpirit Studio"]')
    }))()`);
    assert(initial.button, 'Chart toolbar does not expose the shared CoreSpirit Studio entry point.');
    run(['click', '[aria-label="Open CoreSpirit Studio"]']);
    run(['wait', '--fn', 'document.body.innerText.includes("CORE SCRIPT") || !!document.querySelector(".monaco-editor")']);
    const editor = evalJson(`(() => ({
      open: document.body.innerText.includes('CORE SCRIPT') || !!document.querySelector('.monaco-editor'),
      compilerScripts: Array.from(document.scripts).map(script => script.src).filter(src => /core.?spirit.*compiler|compiler.*core.?spirit/i.test(src)),
      runButton: document.querySelector('button[title^="Compile & Run"]'),
      focused: document.activeElement !== document.body
    }))()`);
    assert(editor.open, 'CoreSpirit Studio did not open from the chart toolbar.');
    run(['press', 'Tab']);
    const keyboard = evalJson(`(() => {
      const active = document.activeElement;
      const rect = active?.getBoundingClientRect();
      const visible = !!active && !!rect && rect.width > 0 && rect.height > 0 &&
        getComputedStyle(active).visibility !== 'hidden' && getComputedStyle(active).display !== 'none';
      const rgb = value => (value.match(/[\\d.]+/g) || []).slice(0,3).map(Number);
      const luminance = color => {
        const channels = rgb(color).map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4));
        return channels[0]*0.2126 + channels[1]*0.7152 + channels[2]*0.0722;
      };
      const button = document.querySelector('button[title^="Compile & Run"]');
      const styles = button ? getComputedStyle(button) : null;
      const fg = styles ? luminance(styles.color) : 0;
      const bg = styles ? luminance(styles.backgroundColor) : 1;
      return {activeTag: active?.tagName || '', visible, focusMoved: active !== document.body, contrast: (Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05)};
    })()`);
    assert(keyboard.visible && keyboard.focusMoved, 'Keyboard focus did not move to a visible control in CoreSpirit Studio.');
    if (editor.runButton) assert(keyboard.contrast >= 4.5, 'CoreSpirit Run button text contrast is below 4.5:1 (' + keyboard.contrast.toFixed(2) + ':1).');
  });

  const result = {
    ok: true,
    generatedAt: new Date().toISOString(),
    commit,
    environment: {
      baseOrigin: baseUrl.origin,
      browser: captures[0]?.userAgent || null,
      baselineDirectory: baselineDir,
      baselineMode: requireBaselines ? 'required' : 'compare-when-approved-baseline-exists',
      maxMismatchPercent,
    },
    captures,
    baselineChecks,
    browserMeasurementSources: [
      'verify-core-spirit-smc-browser.mjs: plot commit, output preservation, pan/zoom, resize, multipane, drawing identity, first-plot and worker latency, memory',
      'verify-chart-matrix.mjs: 1/4/8-cell live feed frame pacing, worker pipeline and heap telemetry',
    ],
  };
  writeFileSync(join(outputDir, 'manifest.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  if (visualFailures.length) throw new Error('UI visual baseline checks failed after all route captures:\n- ' + visualFailures.join('\n- '));
} finally {
  run(['close'], true);
}
