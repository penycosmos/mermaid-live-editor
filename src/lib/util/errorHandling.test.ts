import { expect, it } from 'vitest';
import { findMostRelevantLineNumber } from './errorHandling';

it('优先核对报错行及相邻行，必要时在全文寻找最长片段', () => {
  const code = '节点甲\n节点乙\n节点甲\n另一个错误节点';
  expect(findMostRelevantLineNumber('节点甲', code, 3)).toBe(3);
  expect(findMostRelevantLineNumber('节点甲', code, 4)).toBe(3);
  expect(findMostRelevantLineNumber('…错误节点…', code, 1)).toBe(4);
  expect(findMostRelevantLineNumber('', code, 2)).toBe(2);
});
