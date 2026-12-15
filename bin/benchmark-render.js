// 对已启动的生产预览运行。每组单独预热，额外录制一轮 trace，避免跟踪开销影响分位数。
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const url = process.env.BENCH_URL ?? 'http://127.0.0.1:3000';
const out = process.argv[2] ?? '.cache/render';
const scenarios = (process.env.SCENARIOS ?? 'label,resize,inflight,gestures').split(',');
const rounds = Number(process.env.ROUNDS ?? 30);
const warmup = 3;
const code = await readFile(
  new URL('../tests/fixtures/largeFlowchart.mmd', import.meta.url),
  'utf8'
);
const viewport = { width: 1920, height: 1080 };
const target = 'AI 操作日志 Kafka 接入';
const line = code.split('\n').findIndex((value) => value.includes(target));
const row = code.split('\n')[line];
const keys = 'abcdefghijklmnopqrstuvwxyz0123456789';
if (line < 0 || !Number.isInteger(rounds) || rounds < 1) throw new Error('请检查测试图和轮次');

function stats(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (p) => +sorted[Math.ceil(p * sorted.length) - 1].toFixed(2);
  return { p50: at(0.5), p95: at(0.95), max: at(1) };
}

async function trace(client, name, action) {
  await client.send('Tracing.start', {
    categories: 'devtools.timeline,blink.user_timing,v8,disabled-by-default-v8.cpu_profiler',
    transferMode: 'ReturnAsStream'
  });
  await action();
  const done = new Promise((resolve) => client.once('Tracing.tracingComplete', resolve));
  await client.send('Tracing.end');
  const { stream } = await done;
  let json = '';
  for (;;) {
    const data = await client.send('IO.read', { handle: stream });
    json += data.data;
    if (data.eof) break;
  }
  await client.send('IO.close', { handle: stream });
  await writeFile(`${out}/${name}.json.gz`, gzipSync(json));
}

async function load(browser, rough) {
  const page = await browser.newPage({ viewport });
  await page.addInitScript(
    (state) => {
      localStorage.setItem('codeStore', JSON.stringify(state));
      window.longTasks = [];
      new PerformanceObserver((list) => window.longTasks.push(...list.getEntries())).observe({
        type: 'longtask'
      });
    },
    { code, rough, grid: true, panZoom: true, mermaid: '{}', updateDiagram: true }
  );
  await page.goto(new URL('/edit', url).href);
  await page.waitForSelector('#container > svg .svg-pan-zoom_viewport');
  const toggle = page.getByRole('button', { name: '代码编辑', exact: true });
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
  await page
    .locator('.monaco-editor')
    .first()
    .click({ position: { x: 170, y: 70 } });
  await page.waitForTimeout(400);
  const client = await page.context().newCDPSession(page);
  await client.send('Performance.enable');
  return { page, client };
}

// 页面和 Worker 分属不同的 V8 堆，分别强制 GC 后相加。
async function retainedHeap(browser, client) {
  await client.send('HeapProfiler.collectGarbage');
  const main = (await client.send('Runtime.getHeapUsage')).usedSize / 2 ** 20;
  const cdp = await browser.newBrowserCDPSession();
  const { targetInfos } = await cdp.send('Target.getTargets');
  let workers = 0;
  for (const { targetId } of targetInfos.filter((info) => info.type === 'worker')) {
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: false });
    const send = async (id, method) => {
      const result = new Promise((resolve, reject) => {
        const receive = (event) => {
          const message = JSON.parse(event.message);
          if (event.sessionId !== sessionId || message.id !== id) return;
          cdp.off('Target.receivedMessageFromTarget', receive);
          if (message.error) reject(new Error(message.error.message));
          else resolve(message.result);
        };
        cdp.on('Target.receivedMessageFromTarget', receive);
      });
      await cdp.send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify({ id, method })
      });
      return result;
    };
    await send(1, 'HeapProfiler.collectGarbage');
    workers += (await send(2, 'Runtime.getHeapUsage')).usedSize / 2 ** 20;
    await cdp.send('Target.detachFromTarget', { sessionId });
  }
  await cdp.detach();
  return { main, workers, total: main + workers };
}

async function edits(browser, mode, scenario) {
  const resize = scenario !== 'label';
  const inflight = scenario === 'inflight';
  const { page, client } = await load(browser, mode === 'rough');
  const name = mode + '-' + scenario;
  const prefix = resize ? 'Operation-Log-Source' : 'FlinkKafkaConsumer';
  const mac = await page.evaluate(() => navigator.platform.includes('Mac'));
  await page.keyboard.press(mac ? 'Meta+ArrowUp' : 'Control+Home');
  for (let i = 0; i < line; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press(mac ? 'Meta+ArrowRight' : 'End');
  for (let i = row.indexOf(prefix) + prefix.length; i < row.length; i++)
    await page.keyboard.press('ArrowLeft');

  let suffix = '';
  const sample = async (index) => {
    if (!resize && index) await page.keyboard.press('Shift+ArrowLeft');
    const key = keys[index % keys.length];
    if (inflight) suffix += '0';
    suffix = resize ? suffix + key : key;
    const token = prefix + suffix;
    const metrics = async () =>
      Object.fromEntries(
        (await client.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value])
      );
    const before = await metrics();
    await page.evaluate(
      ({ token, inflight }) => {
        window.layouts = [];
        let begin;
        window.layoutReady = new Promise((resolve) => {
          window.__mermaidProfiler = {
            begin(name) {
              if (name !== 'layoutCore') return;
              begin = performance.now();
              performance.mark('elk-start');
              resolve();
            },
            end() {
              if (begin === undefined) return;
              performance.mark('elk-end');
              window.layouts.push({ begin, end: performance.now() });
              begin = undefined;
            }
          };
        });
        window.longTasks = [];
        window.measured = new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('未显示最新标签 ' + token)), 15000);
          let first = inflight;
          function onKey(ev) {
            if (first) {
              first = false;
              return;
            }
            window.removeEventListener('keydown', onKey, true);
            performance.mark('edit');
            const start = ev.timeStamp;
            let input, preview;
            const editor = document.querySelector('.monaco-editor .view-lines');
            const observer = new MutationObserver(() => {
              if (!editor.textContent.includes(token)) return;
              observer.disconnect();
              // Monaco 在帧回调中更新可见行。取下一帧作为内容已上屏的保守估计。
              requestAnimationFrame(() => {
                input = performance.now() - start;
                performance.mark('editor-painted');
              });
            });
            observer.observe(editor, { childList: true, characterData: true, subtree: true });
            function check() {
              const svg = document.querySelector('#container > svg');
              if (
                preview === undefined &&
                svg?.querySelector('.svg-pan-zoom_viewport[transform]') &&
                Array.from(svg.querySelectorAll('foreignObject span.nodeLabel p')).some(
                  (p) =>
                    p.textContent.includes('AI 操作日志 Kafka 接入') &&
                    (p.firstChild?.textContent === token ||
                      p.lastChild?.textContent?.endsWith(token))
                )
              ) {
                preview = null;
                requestAnimationFrame(() => {
                  preview = performance.now() - start;
                  performance.mark('preview-painted');
                });
              }
              if (input && preview) {
                clearTimeout(timer);
                resolve({ input, preview, start });
              } else requestAnimationFrame(check);
            }
            requestAnimationFrame(check);
          }
          window.addEventListener('keydown', onKey, true);
        });
      },
      { token, inflight }
    );
    if (inflight) {
      // 第一键触发完整排版，用浏览器进程外的定时器在 ELK 计算期间再发一键。
      await page.keyboard.press('0');
      await page.evaluate(() => Promise.race([window.layoutReady, window.measured]));
      await page.waitForTimeout(12);
    }
    await page.keyboard.press(key);
    const { input, preview, start } = await page.evaluate(() => window.measured);
    const after = await metrics();
    const { tasks, layouts } = await page.evaluate(
      (start) => ({
        tasks: window.longTasks
          .filter((t) => t.startTime + t.duration > start)
          .map((t) => t.duration),
        layouts: window.layouts
      }),
      start
    );
    const elk = layouts.at(-1);
    if (resize && !elk) throw new Error('缺少 ELK 排版计时');
    const stages = resize
      ? {
          beforeElk: elk.begin - start,
          elk: elk.end - elk.begin,
          afterElk: preview - (elk.end - start)
        }
      : {};
    if (inflight) stages.duringLayout = Number(start >= layouts[0].begin && start < layouts[0].end);
    return {
      input,
      preview,
      ...stages,
      elkCalls: layouts.length,
      tasks,
      longMs: tasks.reduce((a, b) => a + b, 0),
      layouts: after.LayoutCount - before.LayoutCount,
      layoutMs: (after.LayoutDuration - before.LayoutDuration) * 1000,
      mainMs: (after.TaskDuration - before.TaskDuration) * 1000,
      heapMiB: after.JSHeapUsedSize / 2 ** 20
    };
  };
  const samples = [];
  for (let i = 0; i < rounds + warmup; i++) {
    const data = await sample(i);
    if (i >= warmup) samples.push(data);
  }
  const retainedMiB = await retainedHeap(browser, client);
  const summary = Object.fromEntries(
    Object.keys(samples[0])
      .filter((k) => k !== 'tasks')
      .map((key) => [key, stats(samples.map((s) => s[key]))])
  );
  console.log(name, summary, { retainedMiB });
  await writeFile(
    `${out}/${name}.json`,
    JSON.stringify({ summary, retainedMiB, samples }, null, 2)
  );
  await trace(client, name, () => sample(rounds + warmup));
  await page.close();
}

async function gestures(browser, mode) {
  const { page, client } = await load(browser, mode === 'rough');
  const box = await page.locator('#container').boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const sample = async (i) => {
    const sign = i % 2 ? -1 : 1;
    await page.mouse.move(x, y);
    await page.mouse.down();
    const measure = async (action) => {
      await page.evaluate(() => {
        window.frames = [];
        window.changes = 0;
        const svg = document.querySelector('#container > svg');
        const viewport = svg.querySelector('.svg-pan-zoom_viewport');
        let last, previous;
        function tick(t) {
          if (last !== undefined) window.frames.push(t - last);
          const current = svg.style.transform || viewport.getAttribute('transform');
          if (previous && previous !== current) window.changes++;
          previous = current;
          last = t;
          window.frame = requestAnimationFrame(tick);
        }
        return new Promise((resolve) =>
          requestAnimationFrame((t) => {
            tick(t);
            resolve();
          })
        );
      });
      await action();
      return page.evaluate(async () => {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        cancelAnimationFrame(window.frame);
        if (!window.changes) throw new Error('画布没有移动');
        return { intervals: window.frames, changes: window.changes };
      });
    };
    const drag = await measure(() => page.mouse.move(x + sign * 120, y + sign * 80, { steps: 24 }));
    await page.mouse.up();
    await page.mouse.move(x, y);
    const wheel = await measure(() =>
      page.evaluate(async (sign) => {
        const canvas = document.querySelector('#container');
        const rect = canvas.getBoundingClientRect();
        for (let i = 0; i < 24; i++) {
          await new Promise(requestAnimationFrame);
          for (let j = 0; j < 2; j++)
            canvas.dispatchEvent(
              new WheelEvent('wheel', {
                bubbles: true,
                cancelable: true,
                deltaY: -sign * 8,
                clientX: rect.x + rect.width / 2,
                clientY: rect.y + rect.height / 2
              })
            );
        }
      }, sign)
    );
    await page.waitForTimeout(260);
    return { drag, wheel };
  };
  const samples = [];
  for (let i = 0; i < rounds + warmup; i++) {
    const result = await sample(i);
    if (i >= warmup) samples.push(result);
  }
  const summary = Object.fromEntries(
    ['drag', 'wheel'].map((k) => [
      k,
      {
        intervals: stats(samples.flatMap((s) => s[k].intervals)),
        changes: stats(samples.map((s) => s[k].changes))
      }
    ])
  );
  console.log(mode, summary);
  await writeFile(`${out}/${mode}-gestures.json`, JSON.stringify({ summary, samples }, null, 2));
  await trace(client, mode + '-gestures', () => sample(rounds + warmup));
  await page.close();
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
try {
  const meta = {
    chromium: browser.version(),
    viewport,
    rounds,
    warmup,
    platform: process.platform,
    arch: process.arch
  };
  await writeFile(`${out}/environment.json`, JSON.stringify(meta, null, 2));
  for (const mode of ['normal', 'rough']) {
    for (const scenario of scenarios) {
      if (scenario === 'gestures') await gestures(browser, mode);
      else await edits(browser, mode, scenario);
    }
  }
} finally {
  await browser.close();
}
