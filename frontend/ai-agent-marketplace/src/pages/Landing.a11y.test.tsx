import { render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { Landing } from './Landing';

vi.mock('@/contexts/StellarContext', () => ({ useStellar: () => ({ config: null }) }));
vi.mock('@/lib/marketplaceClient', () => ({ MarketplaceClient: vi.fn() }));

it('renders landing landmarks and controls without detectable axe violations', async () => {
  const { container } = render(<MemoryRouter><Landing /></MemoryRouter>);
  expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
  // TODO(#299): Verify contrast in a browser once the upstream app builds.
  const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations).toEqual([]);
});
