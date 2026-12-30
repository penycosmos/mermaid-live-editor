import { expect, test, type Page } from '@playwright/test';
import { defaultState, TID } from '$/constants';
import { deserializeState, serializeState } from '$/util/serde';
import { readFile } from 'node:fs/promises';

const choose = (page: Page, mode: '亮色' | '暗色', name = '柔和彩色') =>
  page.getByRole('button', { name: `${mode}主题：${name}`, exact: true }).click();

const colors = (page: Page, selector = '#view') =>
  page.locator(selector).evaluate((root) => {
    const nodes = [...root.querySelectorAll('.node')];
    const label = root.querySelector('.edgeLabel p');
    return {
      fills: nodes.map((node) => {
        const shape = node.querySelector('.label-container path, .label-container');
        if (!shape) throw new Error('Node shape is missing');
        return getComputedStyle(shape).fill;
      }),
      label: label ? getComputedStyle(label).backgroundColor : '',
      text: label ? getComputedStyle(label).color : ''
    };
  });

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
});

test('未选过主题时可以手动保留默认色，重载后可重新选择主题', async ({ page }) => {
  await page.goto('/edit');
  await page.getByRole('button', { name: '代码编辑', exact: true }).click();
  await page.getByRole('tab', { name: '渲染配置' }).click();
  const theme = () =>
    page.evaluate(() => JSON.parse(JSON.parse(localStorage.codeStore).mermaid).theme);
  await expect.poll(theme).toBe('redux-color');
  await page.getByRole('button', { name: '改用手动配置' }).click();
  await page.getByRole('textbox', { name: 'Editor content', exact: true }).focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText('{"theme":"default"}');
  await expect.poll(theme).toBe('default');
  await page.reload();
  await expect(page.locator('#view svg')).toBeVisible();
  await expect.poll(theme).toBe('default');
  await page.getByRole('button', { name: '代码编辑', exact: true }).click();
  await page.getByRole('button', { name: '选择主题' }).click();
  await choose(page, '亮色', 'One');
  await expect.poll(theme).toBe('base');
});

for (const layout of ['dagre', 'elk']) {
  test(`${layout}: 100 nodes adapt to both modes and retain authored colors`, async ({ page }) => {
    const code =
      'graph TD\n' +
      Array.from({ length: 100 }, (_, i) => `N${i}[Node ${i}]`).join('\n') +
      '\nN0 -->|关系| N1\n Error[错误]:::error\n Success[成功]\nclassDef error fill:#b91c1c,color:#ffffff\nstyle Success fill:#166534,color:#ffffff';
    await page.goto(
      `/edit#${serializeState({ ...defaultState, code, mermaid: JSON.stringify({ layout, themeCSS: '.node {fill:red}' }) })}`
    );
    await expect(page.locator('#view .node')).toHaveCount(102, { timeout: 15_000 });
    await page.getByRole('button', { name: '图表主题', exact: true }).click();
    for (const mode of ['亮色', '暗色'] as const) {
      await choose(page, mode);
      await expect
        .poll(async () => (await colors(page)).text)
        .toBe(mode === '亮色' ? 'rgb(32, 41, 54)' : 'rgb(230, 237, 241)');
      const actual = await colors(page);
      expect(new Set(actual.fills.slice(0, 100)).size).toBe(100);
      expect(actual.fills.slice(100)).toEqual(['rgb(185, 28, 28)', 'rgb(22, 101, 52)']);
      expect(actual.label).toBe('rgba(0, 0, 0, 0)');
    }
    expect(
      await page.evaluate(
        () =>
          JSON.parse(JSON.parse(localStorage.getItem('codeStore') ?? '{}').mermaid ?? '{}').layout
      )
    ).toBe(layout);
    const backup = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('autoHistoryStore') ?? '[]')
    );
    expect(
      backup.some((entry: { state: { mermaid: string } }) =>
        entry.state.mermaid.includes('fill:red')
      )
    ).toBe(true);
  });
}

test('remembers separate choices after reload, new diagram and mobile selection', async ({
  page
}) => {
  await page.goto('/edit');
  await page.getByRole('button', { name: '图表主题', exact: true }).click();
  await choose(page, '暗色', 'One');
  await choose(page, '亮色');
  await expect.poll(async () => (await colors(page)).text).toBe('rgb(32, 41, 54)');
  await page.reload();
  await expect.poll(async () => (await colors(page)).text).toBe('rgb(32, 41, 54)');
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  await page.getByRole('button', { name: '新建图表', exact: true }).click();
  await expect.poll(async () => (await colors(page)).text).toBe('rgb(32, 41, 54)');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '图表主题', exact: true }).click();
  await choose(page, '暗色');
  await page.getByRole('button', { name: '收起侧栏', exact: true }).click();
  await expect.poll(async () => (await colors(page)).text).toBe('rgb(230, 237, 241)');
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('readonly link, exports and both embed formats retain the selected appearance', async ({
  page,
  context
}, testInfo) => {
  const code = `${defaultState.code}\nclass A,C source\nclass D,E delivery`;
  await page.goto(`/edit#${serializeState({ ...defaultState, code })}`);
  await page.getByRole('button', { name: '图表主题', exact: true }).click();
  await choose(page, '暗色');
  await expect.poll(async () => (await colors(page)).text).toBe('rgb(230, 237, 241)');
  const openArrowSelector = 'marker path[d^="M 1 1 L"][d$="L 1 11"]';
  const openArrow = page.locator(`#view ${openArrowSelector}`).first();
  await expect(openArrow).toHaveCSS('fill', 'none');
  const openArrowPath = await openArrow.getAttribute('d');
  const expected = await colors(page);
  expect(expected.fills[0]).toBe(expected.fills[2]);
  expect(expected.fills[3]).toBe(expected.fills[4]);
  expect(expected.fills[0]).not.toBe(expected.fills[3]);
  const originalUrl = page.url();
  await page.getByRole('button', { name: '全屏查看' }).click();
  await expect(page.locator('.workspace-header')).toBeHidden();
  await expect(page).toHaveURL(originalUrl);
  expect(context.pages()).toEqual([page]);
  expect((await colors(page)).fills).toEqual(expected.fills);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  await page.getByRole('button', { name: '本地链接与嵌入', exact: true }).click();
  const shared = new URL(await page.getByRole('dialog').locator('input[type="url"]').inputValue());
  const viewer = await context.newPage();
  await viewer.goto(`/view${shared.hash}`);
  await expect.poll(async () => (await colors(viewer)).fills).toEqual(expected.fills);
  await expect(viewer.locator(`#view ${openArrowSelector}`).first()).toHaveCSS('fill', 'none');
  await viewer.close();

  expect(JSON.parse(deserializeState(shared.hash.slice(1)).mermaid).theme).toBe('redux-dark-color');
  await expect(page.getByRole('combobox', { name: '图表主题', exact: true })).toHaveValue(
    'redux-dark-color'
  );
  for (const format of ['iframe', '网页组件']) {
    await page.getByRole('radio', { name: format, exact: true }).click();
    const snippet = await page.getByTestId(TID.embedSnippet).inputValue();
    const src = snippet.match(
      format === 'iframe' ? /<iframe src="([^"]+)"/ : /<mermaid-embed src="([^"]+)"/
    )?.[1];
    if (!src) throw new Error('Embed URL is missing');
    const target = new URL(src);
    if (format === '网页组件') target.hash = `code:${encodeURIComponent(code)}`;
    const embed = await context.newPage();
    await embed.goto(target.toString());
    await expect
      .poll(async () => (await colors(embed, '#embed-view')).fills)
      .toEqual(expected.fills);
    await expect(embed.locator(`#embed-view ${openArrowSelector}`).first()).toHaveCSS(
      'fill',
      'none'
    );
    await embed.close();
  }
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '导出', exact: true }).click();
  for (const [format, id] of [
    ['svg', TID.downloadSVG],
    ['png', TID.downloadPNG]
  ]) {
    const pending = page.waitForEvent('download');
    await page.getByTestId(id).click();
    const download = await pending;
    const path = testInfo.outputPath(`theme.${format}`);
    await download.saveAs(path);
    const bytes = await readFile(path);
    expect(bytes.length).toBeGreaterThan(1000);
    if (format === 'svg') {
      expect(bytes.toString()).toContain('sibling-index()');
      expect(bytes.toString()).toContain('background: transparent !important');
      expect(bytes.toString()).toContain(`d="${openArrowPath}"`);
      const exported = await context.newPage();
      await exported.setContent(bytes.toString());
      expect((await colors(exported, 'svg')).fills).toEqual(expected.fills);
      await exported.close();
    } else {
      expect(bytes.subarray(1, 4).toString()).toBe('PNG');
      const found = await page.evaluate(
        async ({ png, fills }) => {
          const image = new Image();
          await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve();
            image.onerror = () => reject(new Error('PNG could not be loaded'));
            image.src = `data:image/png;base64,${png}`;
          });
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext('2d');
          if (!context) throw new Error('Canvas is missing');
          context.drawImage(image, 0, 0);
          const pixels = context.getImageData(0, 0, image.width, image.height).data;
          const present = new Set<number>();
          for (let offset = 0; offset < pixels.length; offset += 4)
            present.add((pixels[offset] << 16) | (pixels[offset + 1] << 8) | pixels[offset + 2]);
          // Native SVG shadow filters round painted channels slightly in both preview and export.
          return fills.filter((fill) => {
            const [r, g, b] = (fill.match(/\d+/g) ?? []).map(Number);
            for (let red = r - 2; red <= r + 2; red++)
              for (let green = g - 2; green <= g + 2; green++)
                for (let blue = b - 2; blue <= b + 2; blue++)
                  if (present.has((red << 16) | (green << 8) | blue)) return false;
            return true;
          });
        },
        { png: bytes.toString('base64'), fills: expected.fills }
      );
      expect(found).toEqual([]);
    }
  }
});

for (const [name, code, marker] of [
  ['sequence', 'sequenceDiagram\n Alice->>Bob: ThemeMessage', 'ThemeMessage'],
  ['class', 'classDiagram\n class ThemeClass {\n +String name\n }', 'ThemeClass'],
  ['pie', 'pie title ThemePie\n "A": 1\n "B": 2', 'ThemePie']
]) {
  test(`${name}: uses native diagram colors with matching light and dark text`, async ({
    page
  }) => {
    await page.goto(`/edit#${serializeState({ ...defaultState, code })}`);
    await expect(page.locator('#view')).toContainText(marker, { timeout: 15_000 });
    await page.getByRole('button', { name: '图表主题', exact: true }).click();
    for (const mode of ['亮色', '暗色'] as const) {
      await choose(page, mode);
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              JSON.parse(JSON.parse(localStorage.getItem('codeStore') ?? '{}').mermaid ?? '{}')
                .darkMode
          )
        )
        .toBe(mode === '暗色');
      await expect(page.locator('#view')).toContainText(marker);
      expect(
        await page.evaluate(
          () =>
            JSON.parse(JSON.parse(localStorage.getItem('codeStore') ?? '{}').mermaid ?? '{}')
              .themeCSS
        )
      ).toBeUndefined();
    }
  });
}

test('点击卡片立即换色，跟随系统时选同色系保留跟随，跨色系切换外观', async ({ page }) => {
  await page.goto('/edit');
  const view = page.locator('#view');
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  const toggle = page.getByTestId(TID.themeToggleButton);
  await page.getByRole('button', { name: '图表主题', exact: true }).click();
  await expect(page.getByRole('button', { name: /主题：默认$/ })).toHaveCount(0);

  await choose(page, '亮色', 'Solarized');
  await expect(view).toHaveCSS('background-color', 'rgb(253, 246, 227)');
  await expect(toggle).toHaveAccessibleName(/当前为跟随系统/);
  await choose(page, '暗色', 'Catppuccin');
  await expect(view).toHaveCSS('background-color', 'rgb(30, 30, 46)');
  await expect(toggle).toHaveAccessibleName(/当前为深色主题/);
  await choose(page, '暗色', 'One');
  await expect(view).toHaveCSS('background-color', 'rgb(40, 44, 52)');

  await page.reload();
  await expect(view).toHaveCSS('background-color', 'rgb(40, 44, 52)');
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  await toggle.click();
  await expect(view).toHaveCSS('background-color', 'rgb(253, 246, 227)');
  await toggle.click();
  await expect(toggle).toHaveAccessibleName(/当前为跟随系统/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(view).toHaveCSS('background-color', 'rgb(40, 44, 52)');
});

for (const htmlLabels of [true, false]) {
  test(`手绘预览和导出保留主题排线、空心箭头和居中标签（HTML 标签 ${htmlLabels}）`, async ({
    page
  }) => {
    const code = `flowchart LR
      A["交易源<br/>NORMAL-OUTPUT-FILTER"]:::opSource -->|先处理| B[计算规则]:::opProcess
      B <--> C[结果队列]:::opSink
      style C fill:#137b93,stroke:#de6e28,color:#fff
      linkStyle 0 stroke:#e78292,stroke-width:3px`;
    await page.goto(
      `/edit#${serializeState({ ...defaultState, code, mermaid: JSON.stringify({ htmlLabels }) })}`
    );
    await page.getByRole('button', { name: '图表主题', exact: true }).click();
    await choose(page, '暗色', 'Catppuccin');
    await expect(page.locator('#view')).toHaveCSS('background-color', 'rgb(30, 30, 46)');
    const labels = page.locator('#view svg').locator(htmlLabels ? 'foreignObject' : 'text');
    const nodeLabel = labels.filter({ hasText: '交易源' });
    const expectCenteredLabel = async () => {
      if (!htmlLabels) {
        await expect(nodeLabel).toHaveCSS('text-anchor', 'middle');
        return;
      }
      const offsets = await nodeLabel.locator('p').evaluate((paragraph) => {
        const frame = paragraph.closest('foreignObject')?.getBoundingClientRect();
        if (!frame) throw new Error('缺少标签画幅');
        return [...paragraph.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => {
            const range = document.createRange();
            range.selectNode(node);
            const line = range.getBoundingClientRect();
            return Math.abs(line.x + line.width / 2 - (frame.x + frame.width / 2));
          });
      });
      expect(offsets).toHaveLength(2);
      for (const offset of offsets) expect(offset).toBeLessThan(1);
    };
    await expectCenteredLabel();
    const font = await nodeLabel.evaluate((label) => getComputedStyle(label).fontFamily);
    await page.getByRole('button', { name: '手绘风格', exact: true }).click();

    const sketch = page.locator('#view svg#graph-div');
    const hatchColors = ['rgb(49, 57, 83)', 'rgb(61, 54, 82)', 'rgb(19, 123, 147)'];
    const strokes = ['rgb(205, 214, 244)', 'rgb(231, 130, 146)', 'rgb(222, 110, 40)'];
    for (const color of hatchColors) {
      const hatch = sketch.locator(`path[stroke="${color}"][fill="none"]`).first();
      await expect(hatch).toBeVisible();
      await expect(hatch).toHaveAttribute('stroke-width', '2.8');
      await expect(sketch.locator(`path[fill="${color}"]`)).toHaveCount(0);
    }
    for (const stroke of strokes)
      await expect(sketch.locator(`path[stroke="${stroke}"]`).first()).toBeVisible();
    const arrow = sketch.locator(`path[stroke="${strokes[1]}"][stroke-width="1.4"]`);
    await expect(sketch.locator('path[stroke-width="1.4"]')).toHaveCount(3);
    await expect(arrow).toHaveAttribute('fill', 'none');
    const arrowPath = await arrow.getAttribute('d');
    expect(new Set(arrowPath?.match(/M[^C]+/g))).toHaveProperty('size', 2);
    await expectCenteredLabel();
    await expect(nodeLabel).toHaveCSS('font-family', font);
    await expect(nodeLabel).toHaveCSS(htmlLabels ? 'color' : 'fill', 'rgb(205, 214, 244)');
    const edgeLabel = labels.filter({ hasText: '先处理' });
    for (const label of [nodeLabel, edgeLabel]) {
      const text = htmlLabels ? label.locator('div').first() : label;
      await expect(text).toHaveCSS(
        htmlLabels ? '-webkit-text-stroke-color' : 'stroke',
        'rgb(30, 30, 46)'
      );
    }

    await page.getByRole('button', { name: '展开顶部工具栏' }).click();
    await page.getByRole('button', { name: '导出', exact: true }).click();
    const pending = page.waitForEvent('download');
    await page.getByTestId(TID.downloadSVG).click();
    const path = await (await pending).path();
    if (!path) throw new Error('缺少导出的 SVG');
    const markup = await readFile(path, 'utf8');
    for (const stroke of [...hatchColors, ...strokes])
      expect(markup).toContain(`stroke="${stroke}"`);
    expect(markup).toContain(`d="${arrowPath}"`);
    expect(markup).toContain('交易源');
    expect(markup).toContain('paint-order: stroke');
  });
}

test('三套导入配色的亮暗画布和节点与卡片预览一致', async ({ page }) => {
  await page.goto('/edit');
  await page.getByRole('button', { name: '图表主题', exact: true }).click();
  for (const name of ['Catppuccin', 'One', 'Solarized']) {
    for (const mode of ['亮色', '暗色'] as const) {
      const card = page.getByRole('button', { name: `${mode}主题：${name}`, exact: true });
      const preview = await card.locator('svg.theme-preview').evaluate((svg) => ({
        background: getComputedStyle(svg).backgroundColor,
        fills: [...svg.querySelectorAll('rect')].map((rect) => getComputedStyle(rect).fill)
      }));
      await card.click();
      await expect(page.locator('#view')).toHaveCSS('background-color', preview.background);
      await expect.poll(async () => (await colors(page)).fills.slice(0, 3)).toEqual(preview.fills);
    }
  }
});

for (const [layout, htmlLabels] of [
  ['dagre', true],
  ['elk', false]
] as const) {
  test(`${layout} 按算子分类着色并保留手写配色和自动配色`, async ({ page }) => {
    const code = `flowchart TB
      A[读取交易] --> B[处理交易] --> C[查询行情] --> D[写入结果]
      E[读取配置] --> F[展开消息] --> G[过滤记录]
      H[手写分类色] --> I[手写节点色] --> J[未知分类] --> K[未分类]
      L[自定义类别]:::other
      M[处理]:::process --> N[查询]:::async --> O[写入]:::sink
      P[展开]:::flatMap --> Q[过滤]:::filter
      class A,H,I opSource
      class E source
      class B opProcess
      class C opAsync
      class D opSink
      class F opFlatMap
      class G opFilter
      class H custom
      class J other
      classDef custom fill:#b91c1c
      style I fill:#166534`;
    await page.goto(
      `/edit#${serializeState({ ...defaultState, code, mermaid: JSON.stringify({ layout, htmlLabels }) })}`
    );
    await page.getByRole('button', { name: '图表主题', exact: true }).click();

    const fills = () => colors(page).then((result) => result.fills);
    for (const theme of ['柔和彩色', 'Catppuccin', 'One', 'Solarized']) {
      const sourceColors: string[] = [];
      for (const mode of ['亮色', '暗色']) {
        const card = page.getByRole('button', { name: `${mode}主题：${theme}`, exact: true });
        const background = await card
          .locator('svg.theme-preview')
          .evaluate((svg) => getComputedStyle(svg).backgroundColor);
        await card.click();
        await expect(page.locator('#view')).toHaveCSS('background-color', background);
        const actual = await fills();
        expect(actual[0]).toBe(actual[4]);
        expect(new Set(actual.slice(0, 7)).size).toBe(6);
        expect(actual.slice(7, 9)).toEqual(['rgb(185, 28, 28)', 'rgb(22, 101, 52)']);
        expect(actual[9]).not.toBe(actual[10]);
        expect(actual[11]).toBe(actual[9]);
        expect(actual.slice(12)).toEqual([actual[1], actual[2], actual[3], actual[5], actual[6]]);
        sourceColors.push(actual[0]);
      }
      expect(new Set(sourceColors).size).toBe(2);
    }
  });
}

for (const htmlLabels of [true, false]) {
  test(`示例中的四个连线标签只绘制文字，预览与 SVG 一致（HTML 标签 ${htmlLabels}）`, async ({
    page,
    context
  }) => {
    await page.goto(
      `/edit#${serializeState({ ...defaultState, mermaid: JSON.stringify({ htmlLabels }) })}`
    );
    const check = async (target: Page) => {
      const labels = target.locator('g.edgeLabel').filter({ hasText: /Get money|One|Two|Three/ });
      await expect(labels).toHaveText(['Get money', 'One', 'Two', 'Three']);
      for (const label of await labels.all()) {
        await expect(label).toBeVisible();
        const backgrounds = await label.evaluate((root) =>
          [root, ...root.querySelectorAll('*')].some((element) => {
            const style = getComputedStyle(element);
            return (
              style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
              (element.localName === 'rect' && (style.fill !== 'none' || style.stroke !== 'none'))
            );
          })
        );
        expect(backgrounds).toBe(false);
      }
    };
    await check(page);
    await page.getByRole('button', { name: '展开顶部工具栏' }).click();
    await page.getByRole('button', { name: '导出', exact: true }).click();
    const pending = page.waitForEvent('download');
    await page.getByTestId(TID.downloadSVG).click();
    const path = await (await pending).path();
    if (!path) throw new Error('缺少导出的文件');
    const exported = await context.newPage();
    await exported.setContent(await readFile(path, 'utf8'));
    await check(exported);
    await exported.close();
  });
}
