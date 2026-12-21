import { render } from '@testing-library/react';
import axe from 'axe-core';
import { expect, it } from 'vitest';
import { Button } from './Button';

it('renders a labeled button with no detectable axe violations', async () => {
  const { container } = render(<Button>Browse agents</Button>);
  const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations).toEqual([]);
});
