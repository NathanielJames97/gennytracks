import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import Overview from './Overview';

function setup(filters = {}) {
  const election = { id: '2024', year: 2024, label: '2024', date: '2024-07-04' };
  const seats = [{ region: 'East Midlands' }];
  const results = { total: 1, votes: 600, turnout: .6, electorate: 1000,
    parties: [{ party: 'Labour', seats: 1, votes: 300, share: .5, colour: '#e4003b' }] };
  const update = vi.fn();
  render(<Overview {...{ election, seats, results, update }} elections={[election]} onHighlight={vi.fn()}
    state={{ filters: {}, ...filters }} />);
  return update;
}

test('keyboard selection distinguishes a party’s ballot appearances from seats won', async () => {
  const update = setup();
  const winner = screen.getByRole('button', { name: /Labour/ });
  winner.focus();
  await userEvent.keyboard('{Enter}');
  expect(update).toHaveBeenCalledWith({ party: 'Labour' });
  fireEvent.click(screen.getByRole('button', { name: 'Votes' }));
  const onBallot = screen.getByRole('button', { name: /Labour/ });
  expect(onBallot).toHaveTextContent('300');
  fireEvent.click(onBallot);
  expect(update).toHaveBeenLastCalledWith({ filters: { support: 'Labour', minShare: '', maxShare: '' } });
});

test('keyboard region selection and clearing leave the independent party filter alone', async () => {
  const update = setup({ party: 'Labour', region: 'East Midlands' });
  fireEvent.click(screen.getByRole('button', { name: 'Regions' }));
  const region = screen.getByRole('button', { name: /East Midlands/ });
  expect(region).toHaveAttribute('aria-pressed', 'true');
  region.focus();
  await userEvent.keyboard('{Enter}');
  expect(update).toHaveBeenCalledWith({ region: '' });
  fireEvent.click(screen.getByRole('button', { name: 'Clear region filter' }));
  expect(update).toHaveBeenCalledTimes(2);
  expect(update).toHaveBeenLastCalledWith({ region: '' });
  fireEvent.click(screen.getByRole('button', { name: 'Clear party filter' }));
  expect(update).toHaveBeenLastCalledWith({ party: '' });
});
