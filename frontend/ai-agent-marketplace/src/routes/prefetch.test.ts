import { expect, it, vi } from 'vitest';
import { loadPrimaryRoute, prefetchPrimaryRoute } from './prefetch';

const { loaded } = vi.hoisted(() => ({ loaded: vi.fn() }));
vi.mock('../pages/Marketplace', () => {
  loaded();
  return { Marketplace: () => null };
});

it('shares the prefetched chunk with navigation', async () => {
  expect(loaded).not.toHaveBeenCalled();
  prefetchPrimaryRoute('/marketplace');
  const navigation = loadPrimaryRoute('/marketplace');
  expect(loadPrimaryRoute('/marketplace')).toBe(navigation);
  await navigation;
  expect(loaded).toHaveBeenCalledTimes(1);
});
