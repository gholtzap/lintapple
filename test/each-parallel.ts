/**
 * Runs a callback for each item, with a limited number at the same time.
 * Use it for cases that mostly wait. Each case needs its own page.
 */
export async function eachParallel<T>(items: readonly T[], limit: number, callback: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const results = await Promise.allSettled(Array.from({ length: limit }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await callback(item);
  }));
  for (const result of results) if (result.status === 'rejected') throw result.reason;
}
