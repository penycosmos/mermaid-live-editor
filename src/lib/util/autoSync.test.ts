import { expect, it } from 'vitest';
import { RenderQueue } from './autoSync';

it('只绘制最新的等待版本，导出时可以立即完成延迟绘制', async () => {
  const queue = new RenderQueue();
  const first = Promise.withResolvers<undefined>();
  const versions: number[] = [];
  queue.schedule(async () => {
    versions.push(1);
    await first.promise;
  });
  await Promise.resolve();
  queue.schedule(async () => {
    versions.push(2);
  });
  queue.schedule(async () => {
    versions.push(3);
  }, 1000);
  const finished = queue.flush();
  first.resolve(undefined);
  await finished;
  expect(versions).toEqual([1, 3]);
});
