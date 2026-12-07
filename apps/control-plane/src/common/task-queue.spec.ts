import { TaskQueue } from './task-queue';

const tick = () => new Promise((r) => setImmediate(r));

describe('TaskQueue', () => {
  it('respects the concurrency limit', async () => {
    const q = new TaskQueue('t', 2);
    let running = 0;
    let peak = 0;
    const job = () => async () => {
      running++;
      peak = Math.max(peak, running);
      await tick();
      running--;
    };
    for (let i = 0; i < 6; i++) q.enqueue(`k${i}`, job());
    await q.drain();
    expect(peak).toBe(2);
  });

  it('ignores a key that is already waiting', async () => {
    const q = new TaskQueue('t', 1);
    const run = jest.fn(async (): Promise<void> => { await tick(); });
    q.enqueue('a', run);
    q.enqueue('b', run);
    q.enqueue('b', run); // b is still waiting behind a
    await q.drain();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('lets a running job re-queue itself (retry)', async () => {
    const q = new TaskQueue('t', 1);
    let calls = 0;
    const run = async () => {
      calls++;
      if (calls === 1) q.enqueue('a', run);
    };
    q.enqueue('a', run);
    await q.drain();
    expect(calls).toBe(2);
  });

  it('runs delayed jobs later and stop() cancels them', async () => {
    jest.useFakeTimers();
    const q = new TaskQueue('t', 1);
    const run = jest.fn(async () => undefined);
    q.enqueue('late', run, 1000);
    expect(run).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(1);
    q.enqueue('never', run, 1000);
    await q.stop();
    jest.advanceTimersByTime(2000);
    expect(run).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
});
