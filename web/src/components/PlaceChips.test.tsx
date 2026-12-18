import { fireEvent, render, screen, within } from '@testing-library/react';
import { PLACE_GROUPS } from '../lib/places';
import { PlaceChips } from './PlaceChips';

type Props = Parameters<typeof PlaceChips>[0];

const base: Props = {
  groups: PLACE_GROUPS,
  activeGroup: null,
  onGroupChange: () => {},
  visible: true,
  onVisibleChange: () => {},
  status: 'ready',
  onRetry: () => {},
};

const renderChips = (props: Partial<Props> = {}) => render(<PlaceChips {...base} {...props} />);

const toggle = () => screen.getByRole('button', { name: 'Places' });
const chip = (name: string) => screen.getByRole('button', { name });
const pressedNames = () =>
  screen
    .getAllByRole('button')
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.textContent);

describe('PlaceChips', () => {
  it('shows the Places toggle, then All, then the five groups in order, each a button', () => {
    renderChips();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Places',
      'All',
      'Food & Drink',
      'Shopping',
      'Arts & Sights',
      'Parks & Recreation',
      'Everything else',
    ]);
  });

  it('labels the row as one group of controls', () => {
    renderChips();
    expect(screen.getByRole('group', { name: 'Places on the map' })).toBeInTheDocument();
  });

  it('marks each group chip with its group id, for its color dot', () => {
    renderChips();
    PLACE_GROUPS.forEach(({ id, label }) => {
      const dot = chip(label).querySelector('.place-dot');
      expect(dot).toHaveAttribute('data-group', String(id));
      expect(dot).toHaveAttribute('aria-hidden', 'true');
    });
    expect(chip('All').querySelector('.place-dot')).toBeNull();
  });

  describe('which chip is active', () => {
    it('is All when no group is chosen', () => {
      renderChips({ activeGroup: null });
      expect(chip('All')).toHaveAttribute('aria-pressed', 'true');
      expect(pressedNames()).toEqual(['Places', 'All']);
    });

    it.each(PLACE_GROUPS.map(({ id, label }) => [id, label] as const))('is only %i, %s, when it is chosen', (id, label) => {
      renderChips({ activeGroup: id });
      expect(chip(label)).toHaveAttribute('aria-pressed', 'true');
      expect(chip('All')).toHaveAttribute('aria-pressed', 'false');
      expect(pressedNames()).toEqual(['Places', label]);
    });
  });

  describe('choosing', () => {
    it('reports the id of the group chip that is clicked', () => {
      const onGroupChange = vi.fn();
      renderChips({ onGroupChange });
      fireEvent.click(chip('Shopping'));
      expect(onGroupChange).toHaveBeenCalledTimes(1);
      expect(onGroupChange).toHaveBeenCalledWith(1);
      fireEvent.click(chip('Everything else'));
      expect(onGroupChange).toHaveBeenLastCalledWith(4);
    });

    it('reports group 0 as 0 and not as All', () => {
      const onGroupChange = vi.fn();
      renderChips({ activeGroup: 2, onGroupChange });
      fireEvent.click(chip('Food & Drink'));
      expect(onGroupChange).toHaveBeenCalledWith(0);
    });

    it('reports null for All', () => {
      const onGroupChange = vi.fn();
      renderChips({ activeGroup: 3, onGroupChange });
      fireEvent.click(chip('All'));
      expect(onGroupChange).toHaveBeenCalledWith(null);
    });

    it('follows its props: it keeps no choice of its own', () => {
      const { rerender } = renderChips({ activeGroup: 1 });
      fireEvent.click(chip('Arts & Sights'));
      expect(chip('Shopping')).toHaveAttribute('aria-pressed', 'true');
      rerender(<PlaceChips {...base} activeGroup={2} />);
      expect(chip('Arts & Sights')).toHaveAttribute('aria-pressed', 'true');
      expect(chip('Shopping')).toHaveAttribute('aria-pressed', 'false');
    });
  });

  describe('the Places toggle', () => {
    it('is pressed while the places are shown', () => {
      renderChips({ visible: true });
      expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    });

    it('asks to switch them off when it is pressed, and on when it is not', () => {
      const onVisibleChange = vi.fn();
      const { rerender } = renderChips({ onVisibleChange });
      fireEvent.click(toggle());
      expect(onVisibleChange).toHaveBeenLastCalledWith(false);
      rerender(<PlaceChips {...base} visible={false} onVisibleChange={onVisibleChange} />);
      expect(toggle()).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(toggle());
      expect(onVisibleChange).toHaveBeenLastCalledWith(true);
    });

    it('has a small dot icon that is not read out', () => {
      renderChips();
      expect(toggle().querySelector('.place-toggle-icon')).toHaveAttribute('aria-hidden', 'true');
    });

    it('hides every other chip when the places are off, and keeps the toggle', () => {
      renderChips({ visible: false });
      expect(screen.getAllByRole('button')).toEqual([toggle()]);
      expect(screen.queryByText('All')).not.toBeInTheDocument();
    });

    it('hides the loading and the error notes when the places are off', () => {
      const { rerender } = renderChips({ visible: false, status: 'loading' });
      expect(screen.queryByText('Loading places…')).not.toBeInTheDocument();
      rerender(<PlaceChips {...base} visible={false} status="error" />);
      expect(screen.queryByText('Places are unavailable.')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });
  });

  describe('while the places load or fail', () => {
    it('says nothing when they are ready, and keeps the status region for the next change', () => {
      renderChips({ status: 'ready' });
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });

    it('says that they load, right after the toggle, and offers no group yet: there is nothing to choose from', () => {
      renderChips({ status: 'loading' });
      expect(within(screen.getByRole('status')).getByText('Loading places…')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
      expect(screen.getAllByRole('button')).toEqual([toggle()]);
      const row = screen.getByRole('group', { name: 'Places on the map' });
      expect(row.firstElementChild).toBe(toggle());
      expect(row.children[1]).toBe(screen.getByRole('status'));
    });

    it('says that they are unavailable, with a Retry button inside the status region, and offers no group', () => {
      renderChips({ status: 'error' });
      const status = screen.getByRole('status');
      expect(status).toHaveTextContent('Places are unavailable.');
      expect(within(status).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expect(screen.queryByText('Loading places…')).not.toBeInTheDocument();
      expect(screen.getAllByRole('button')).toEqual([toggle(), within(status).getByRole('button', { name: 'Retry' })]);
    });

    it('asks again from Retry', () => {
      const onRetry = vi.fn();
      renderChips({ status: 'error', onRetry });
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('uses a status region, not an alert: the map keeps working', () => {
      renderChips({ status: 'error' });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('clears the note and shows the groups when the places arrive', () => {
      const { rerender } = renderChips({ status: 'loading' });
      rerender(<PlaceChips {...base} status="ready" />);
      expect(screen.queryByText('Loading places…')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      expect(screen.getAllByRole('button')).toHaveLength(7);
    });

    it('keeps the chosen group while the places load again', () => {
      const { rerender } = renderChips({ status: 'ready', activeGroup: 2 });
      rerender(<PlaceChips {...base} status="error" activeGroup={2} />);
      rerender(<PlaceChips {...base} status="ready" activeGroup={2} />);
      expect(chip('Arts & Sights')).toHaveAttribute('aria-pressed', 'true');
    });
  });

  describe('with no groups', () => {
    it('shows the toggle and All, and no error', () => {
      renderChips({ groups: [] });
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Places', 'All']);
      expect(screen.queryByText('Places are unavailable.')).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });
  });
});
