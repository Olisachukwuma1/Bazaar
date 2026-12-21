import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { WindowedList } from './WindowedList';

it('limits 240 cards to 24 and keeps the next window keyboard accessible', async () => {
  const user = userEvent.setup();
  render(
    <WindowedList items={Array.from({ length: 240 }, (_, i) => i + 1)} label="Agents"
      renderItem={id => <a key={id} href={`/agent/${id}`}>Agent {id}</a>} />,
  );
  expect(screen.getAllByRole('link')).toHaveLength(24);
  await user.tab();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('status')).toHaveFocus();
  expect(screen.getByRole('status')).toHaveTextContent('25–48 of 240');
  expect(screen.getByRole('link', { name: 'Agent 25' })).toBeVisible();
  expect(screen.queryByRole('link', { name: /^Agent 1$/ })).toBeNull();
});
