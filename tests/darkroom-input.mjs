// With the site served locally: node tests/darkroom-input.mjs <path-to-Chrome> [site-url]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

const [, , chrome, url = 'http://127.0.0.1:8765/'] = process.argv;
assert(chrome, 'Pass the path to Chrome as the first argument');
const profile = await mkdtemp(join(tmpdir(), 'darkroom-test-'));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' });
let socket;
try {
  let port;
  for (let i = 0; i < 80 && !port; i++) {
    try { [port] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; await delay(100); }
  }
  assert(port, 'Chrome did not start');
  const [tab] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await once(socket, 'open');
  let seq = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message);
  });
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, ({ result, error }) => {
      pending.delete(id);
      if (error) reject(Error(`${method}: ${error.message}`));
      else resolve(result);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const res = await cdp('Runtime.evaluate', { expression, returnByValue: true });
    return res.result.value;
  };
  await cdp('Page.enable');
  await cdp('Page.bringToFront');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.darkroomTest = { frames: 0, firstTime: null, time: null, reaction: 0, scroll: 0, width: 0, height: 0, gpuPasses: 0, passesPerFrame: 0, startupPasses: 0 };
    const names = new WeakMap();
    for (const Type of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const p = Type.prototype;
      const lookup = p.getUniformLocation, write = p.uniform1f;
      const draw = p.drawArrays;
      p.drawArrays = function(...args) {
        if (this.canvas.id === 'darkroom-canvas') window.darkroomTest.gpuPasses++;
        return draw.apply(this, args);
      };
      p.getUniformLocation = function(program, name) {
        const location = lookup.call(this, program, name);
        if (location && this.canvas.id === 'darkroom-canvas') names.set(location, name);
        return location;
      };
      p.uniform1f = function(location, value) {
        const name = names.get(location), stats = window.darkroomTest;
        if (name === 'u_scroll') {
          stats.width = this.drawingBufferWidth;
          stats.height = this.drawingBufferHeight;
          if (stats.frames === 0) stats.startupPasses = stats.gpuPasses;
          else stats.passesPerFrame = stats.gpuPasses - stats.lastPassCount;
          stats.lastPassCount = stats.gpuPasses;
          stats.frames++;
        }
        if (name === 'u_time') { stats.firstTime ??= value; stats.time = value; }
        if (name === 'u_ptrActive') stats.reaction = Math.max(stats.reaction, Math.abs(value));
        if (name === 'u_scrollVel' || name === 'u_scroll') stats.scroll = Math.max(stats.scroll, Math.abs(value));
        return write.call(this, location, value);
      };
    }
  ` });
  const waitFrames = async (target) => {
    for (let i = 0; i < 150; i++) {
      const stats = await evaluate('window.darkroomTest');
      if (stats?.frames >= target) return stats;
      await delay(100);
    }
    assert.fail(`Darkroom did not draw ${target} frames`);
  };
  const waitFor = async (expression, message) => {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(expression)) return;
      await delay(100);
    }
    assert.fail(message);
  };
  for (const mobile of [false, true]) {
    await cdp('Emulation.setDeviceMetricsOverride', { mobile, width: mobile ? 390 : 960, height: mobile ? 844 : 720, deviceScaleFactor: mobile ? 3 : 1 });
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 1 });
    const target = new URL(url);
    target.searchParams.set('darkroom-test', mobile ? 'mobile' : 'desktop');
    await cdp('Page.navigate', { url: target.href });
    const ready = `location.href === ${JSON.stringify(target.href)} && document.readyState !== 'loading'`;
    for (let i = 0; i < 150 && !(await evaluate(ready)); i++) await delay(100);
    assert(await evaluate(ready), 'Test page did not navigate');
    assert.equal(await evaluate(`matchMedia('(pointer: coarse)').matches`), mobile);
    await waitFor("!!document.getElementById('darkroom-video') || darkroomTest.frames > 0", 'Background did not start');
    assert.equal(await evaluate(`document.scrollingElement.scrollWidth === document.scrollingElement.clientWidth`), true, 'Horizontal page overflow');
    if (mobile) {
      assert(await evaluate(`(() => {
        const video = document.getElementById('darkroom-video');
        return video instanceof HTMLVideoElement && video.muted && video.playsInline && video.loop && !video.controls && getComputedStyle(video).pointerEvents === 'none';
      })()`), 'Mobile needs a non-interactive muted inline video that loops');
      await waitFor("document.getElementById('darkroom-video').currentTime > 0.1", 'Mobile video did not autoplay');
      assert.equal(await evaluate('darkroomTest.frames'), 0, 'Mobile must not run the fluid GPU simulation');
      await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 730 }] });
      for (const y of [682, 610, 520, 430]) await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y }] });
      await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await waitFor('window.scrollY > 0', 'Mobile must still scroll');
      const videoTime = "document.getElementById('darkroom-video')";
      await evaluate(`${videoTime}.currentTime = ${videoTime}.duration - 0.25`);
      await waitFor(`${videoTime}.currentTime > 1 && !${videoTime}.seeking`, 'Mobile video did not seek near the end');
      await waitFor(`${videoTime}.currentTime < 1 && !${videoTime}.paused`, 'Mobile video did not wrap and keep playing');
      console.log('Mobile: MP4 autoplays inline and loops; swiping scrolls the page; no WebGL simulation.');
      continue;
    }
    assert.equal(await evaluate("!!document.getElementById('darkroom-video')"), false, 'Desktop must not load a background video');
    for (const x of [160, 340, 620]) await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 280 });
    await evaluate("window.scrollTo({ top: 210, behavior: 'instant' })");
    const before = await evaluate('darkroomTest.frames');
    const stats = await waitFrames(before + 6);
    assert(stats.time > stats.firstTime, 'Ambient fluid animation must keep advancing');
    assert(await evaluate('window.scrollY > 0'), 'Page must still scroll');
    console.log(`Render budget: ${stats.width}×${stats.height}, ${stats.passesPerFrame} GPU passes/frame, ${stats.startupPasses} before first frame.`);
    assert(stats.reaction > 0, 'Desktop fluid must react to mouse');
    assert(stats.scroll > 0, 'Desktop fluid must react to scroll');
    console.log(`Desktop: WebGL drew ${stats.frames} frames; pointer and scroll response intact.`);
  }
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const reduceTarget = new URL(url);
  reduceTarget.searchParams.set('darkroom-test', 'reduced-motion');
  await cdp('Page.navigate', { url: reduceTarget.href });
  await waitFor(`location.href === ${JSON.stringify(reduceTarget.href)} && !!document.getElementById('darkroom-video')`, 'Mobile reduced-motion background did not load');
  assert(await evaluate(`(() => {
    const video = document.getElementById('darkroom-video');
    return !!video.poster && !video.getAttribute('src') && !video.autoplay && darkroomTest.frames === 0;
  })()`), 'Reduced motion must use only a static poster');
  console.log('Mobile reduced motion: static poster only.');
} finally {
  socket?.close();
  if (browser.exitCode === null) {
    const done = once(browser, 'exit');
    browser.kill();
    await done;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
}
