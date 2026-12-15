import { expect, it } from 'vitest';
import { changedLabel } from './flowchartLabel';

const source = 'flowchart TD\n  A_1["原文<br/>第二行"]:::item\n  A_1 --> B';

it('只定位同一节点的普通文字，不解析其他 Mermaid 语法', () => {
  expect(changedLabel(source, source.replace('原文', '译文'))).toEqual({
    id: 'A_1',
    previous: ['原文', '第二行'],
    replacement: ['译文', '第二行'],
    statement: '  A_1["译文<br/>第二行"]:::item'
  });
});

it.each([
  source,
  source.replace('A_1', 'A_2'),
  source.replace(':::item', ':::other'),
  source.replace('原文', 'fa:fa-car'),
  source.replace('原文', '<b>文字</b>'),
  source.replace('原文', 'a &amp; b'),
  source.replace('原文', '`markdown`'),
  source.replace('原文', ' 文字 '),
  source.replace('原文', '新<br>增'),
  source.replace('原文<br/>', '译文<br>'),
  source.replace('原文', '译"文'),
  source.replace('  A_1["原文', ' A_1["译文'),
  source.replace('原文', '新').replace('TD', 'LR'),
  source + '\nB --> C'
])('语法、样式或结构改变时回到完整绘制 %#', (next) => {
  expect(changedLabel(source, next)).toBeUndefined();
});

it('同名节点有多处声明、超长文本都不能复用', () => {
  const duplicate = source + '\n  B --> A_1["原文<br/>第二行"]';
  expect(changedLabel(duplicate, duplicate.replace('原文', '译文'))).toBeUndefined();
  expect(changedLabel(source, source.replace('原文', 'a'.repeat(50_000)))).toBeUndefined();
});
