import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { SearchIndexState } from '../data/useSearchIndex';
import type { SearchRow } from '../lib/search';
import { AddressSearch } from './AddressSearch';

const rows: SearchRow[] = [
  ['2534 Mission St', 'b-2534', 'mission', -122.4192, 37.7568],
  ['2550 Mission St', 'b-2550', 'mission', -122.4195, 37.7561],
  ['3150 18th St', 'b-3150', 'mission', -122.4141, 37.7623],
  ['1 Market St', 'b-1', 'financial-district', -122.3942, 37.7945],
];

const ready = (index: SearchRow[] = rows): SearchIndexState => ({ status: 'ready', index, load: () => {}, retry: () => {} });

function setup(index: SearchIndexState = ready(), selectedId: string | null = null) {
  const onSelect = vi.fn();
  const props = { index, selectedId, onSelect };
  const view = render(<AddressSearch {...props} />);
  const input = screen.getByRole('combobox', { name: 'Search address' });
  const type = (text: string) => fireEvent.change(input, { target: { value: text } });
  const update = (next: Partial<typeof props>) => {
    Object.assign(props, next);
    view.rerender(<AddressSearch {...props} />);
  };
  return {
    onSelect,
    input,
    type,
    rerender: (next: SearchIndexState) => update({ index: next }),
    /** The parent makes another building the selection (a map click, the close button), or none. */
    select: (next: string | null) => update({ selectedId: next }),
  };
}

/** Whether `element` comes after the search box in the document. */
const followsInput = (element: Element) =>
  Boolean(screen.getByRole('combobox').compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);

const optionLabels = () => screen.queryAllByRole('option').map((option) => option.textContent);

describe('AddressSearch', () => {
  describe('the box', () => {
    it('is a combobox labelled Search address, closed, with nothing active', () => {
      const { input } = setup();
      expect(input).toHaveAttribute('aria-expanded', 'false');
      expect(input).toHaveAttribute('aria-autocomplete', 'list');
      expect(input).not.toHaveAttribute('aria-activedescendant');
      expect(input).toHaveValue('');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });

    it('asks the user to type an address through its placeholder', () => {
      const { input } = setup();
      expect(input).toHaveAttribute('placeholder', 'Search address');
    });

    it('does not ask the index to load before the first focus', () => {
      const load = vi.fn();
      setup({ ...ready(), status: 'idle', index: null, load });
      expect(load).not.toHaveBeenCalled();
    });

    it('asks the index to load when focused, once', () => {
      const load = vi.fn();
      const { input } = setup({ status: 'idle', index: null, load, retry: () => {} });
      fireEvent.focus(input);
      expect(load).toHaveBeenCalledTimes(1);
    });

    it.each(['loading', 'ready', 'error'] as const)('does not ask again when the index is already %s', (status) => {
      const load = vi.fn();
      const { input } = setup({ status, index: null, load, retry: () => {} });
      fireEvent.focus(input);
      expect(load).not.toHaveBeenCalled();
    });
  });

  describe('results', () => {
    it('stays closed for fewer than 2 characters', () => {
      const { input, type } = setup();
      type('m');
      expect(input).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });

    it('opens a listbox of matching addresses from 2 characters on', () => {
      const { input, type } = setup();
      type('mis');
      const listbox = screen.getByRole('listbox');
      expect(input).toHaveAttribute('aria-expanded', 'true');
      expect(input).toHaveAttribute('aria-controls', listbox.id);
      expect(listbox.id).not.toBe('');
      expect(optionLabels()).toEqual(['2534 Mission St', '2550 Mission St']);
    });

    it('lists the listbox after the input, so it opens below it', () => {
      const { input, type } = setup();
      type('mis');
      expect(input.compareDocumentPosition(screen.getByRole('listbox')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('shows at most 8 options', () => {
      const many = Array.from({ length: 12 }, (_, n): SearchRow => [`${100 + n} Valencia St`, `v-${n}`, 'mission', -122.42, 37.76]);
      const { type } = setup(ready(many));
      type('valencia');
      expect(screen.getAllByRole('option')).toHaveLength(8);
    });

    it('follows the text as it changes, and closes again below 2 characters', () => {
      const { input, type } = setup();
      type('2');
      type('25');
      expect(optionLabels()).toEqual(['2534 Mission St', '2550 Mission St']);
      type('2534');
      expect(optionLabels()).toEqual(['2534 Mission St']);
      type('2');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(input).toHaveAttribute('aria-expanded', 'false');
    });

    it('gives every option its own id and keeps them out of the tab order', () => {
      const { type } = setup();
      type('mis');
      const options = screen.getAllByRole('option');
      expect(new Set(options.map((option) => option.id)).size).toBe(options.length);
      for (const option of options) {
        expect(option.id).not.toBe('');
        expect(option).not.toHaveAttribute('tabindex');
        expect(option).toHaveAttribute('aria-selected', 'false');
      }
    });

    it('shows one non-selectable row when nothing matches', () => {
      const { input, type, onSelect } = setup();
      type('zzz');
      const listbox = screen.getByRole('listbox');
      const row = within(listbox).getByText('No matching address');
      expect(row).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getAllByRole('option')).toHaveLength(1);
      fireEvent.click(row);
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onSelect).not.toHaveBeenCalled();
      expect(input).not.toHaveAttribute('aria-activedescendant');
    });
  });

  describe('keyboard', () => {
    it('moves the active option with ArrowDown and ArrowUp, through aria-activedescendant', () => {
      const { input, type } = setup();
      type('st');
      const options = screen.getAllByRole('option');
      expect(options).toHaveLength(4);
      expect(input).not.toHaveAttribute('aria-activedescendant');

      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(input).toHaveAttribute('aria-activedescendant', options[0]!.id);
      expect(options[0]).toHaveAttribute('aria-selected', 'true');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(input).toHaveAttribute('aria-activedescendant', options[1]!.id);
      expect(options[0]).toHaveAttribute('aria-selected', 'false');
      expect(options[1]).toHaveAttribute('aria-selected', 'true');
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      expect(input).toHaveAttribute('aria-activedescendant', options[0]!.id);
    });

    it('counts every key press of a fast repeat, even before the box has drawn again', () => {
      const { input, type } = setup();
      type('st');
      const options = screen.getAllByRole('option');
      act(() => {
        fireEvent.keyDown(input, { key: 'ArrowDown' });
        fireEvent.keyDown(input, { key: 'ArrowDown' });
        fireEvent.keyDown(input, { key: 'ArrowDown' });
      });
      expect(input).toHaveAttribute('aria-activedescendant', options[2]!.id);
    });

    it('wraps around at either end, and ArrowUp from nothing goes to the last option', () => {
      const { input, type } = setup();
      type('mis');
      const [first, last] = screen.getAllByRole('option');
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      expect(input).toHaveAttribute('aria-activedescendant', last!.id);
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(input).toHaveAttribute('aria-activedescendant', first!.id);
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      expect(input).toHaveAttribute('aria-activedescendant', last!.id);
    });

    it('stops the arrow keys from moving the text cursor', () => {
      const { input, type } = setup();
      type('mis');
      expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(false);
      expect(fireEvent.keyDown(input, { key: 'ArrowUp' })).toBe(false);
    });

    it('selects the active option with Enter', () => {
      const { input, type, onSelect } = setup();
      type('mis');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith({ id: 'b-2550', nb: 'mission', cx: -122.4195, cy: 37.7561 });
    });

    it('selects the first match with Enter when no option has been moved to', () => {
      const { input, type, onSelect } = setup();
      type('2534 mission');
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onSelect).toHaveBeenCalledWith({ id: 'b-2534', nb: 'mission', cx: -122.4192, cy: 37.7568 });
    });

    it('does nothing on Enter while no list is open', () => {
      const { input, type, onSelect } = setup();
      expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(true);
      type('m');
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onSelect).not.toHaveBeenCalled();
    });

    it('closes the list on Escape and keeps the text', () => {
      const { input, type } = setup();
      type('mis');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(input).toHaveAttribute('aria-expanded', 'false');
      expect(input).not.toHaveAttribute('aria-activedescendant');
      expect(input).toHaveValue('mis');
    });

    it('keeps the Escape that closed the list from reaching the rest of the page, and lets any other through', () => {
      const { input, type } = setup();
      expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(true);
      type('mis');
      expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(false);
      expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(true);
    });

    it('opens the list again on ArrowDown while the text is still there', () => {
      const { input, type } = setup();
      type('mis');
      fireEvent.keyDown(input, { key: 'Escape' });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(screen.getByRole('listbox')).toBeInTheDocument();
      expect(input).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[0]!.id);
    });

    it('opens the list again when the text is edited after Escape', () => {
      const { input, type } = setup();
      type('mis');
      fireEvent.keyDown(input, { key: 'Escape' });
      type('mission');
      expect(screen.getByRole('listbox')).toBeInTheDocument();
      expect(input).toHaveAttribute('aria-expanded', 'true');
    });

    it('forgets the active option when the text changes', () => {
      const { input, type } = setup();
      type('mis');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      type('miss');
      expect(input).not.toHaveAttribute('aria-activedescendant');
    });
  });

  describe('choosing', () => {
    it('selects on click, puts the address in the box and closes the list', () => {
      const { input, type, onSelect } = setup();
      type('mis');
      fireEvent.click(screen.getByRole('option', { name: '2550 Mission St' }));
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith({ id: 'b-2550', nb: 'mission', cx: -122.4195, cy: 37.7561 });
      expect(input).toHaveValue('2550 Mission St');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(input).toHaveAttribute('aria-expanded', 'false');
      expect(input).not.toHaveAttribute('aria-activedescendant');
    });

    it('passes on only the id, the neighborhood and the center, not the label', () => {
      const { type, onSelect } = setup();
      type('market');
      fireEvent.click(screen.getByRole('option', { name: '1 Market St' }));
      expect(onSelect.mock.calls[0]).toEqual([{ id: 'b-1', nb: 'financial-district', cx: -122.3942, cy: 37.7945 }]);
    });

    it('selects the same way with the keyboard, and the box then shows the address', () => {
      const { input, type } = setup();
      type('18');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(input).toHaveValue('3150 18th St');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });

    it('searches again from the address that was put in the box, once it is edited', () => {
      const { input, type } = setup();
      type('mis');
      fireEvent.click(screen.getByRole('option', { name: '2534 Mission St' }));
      type('2534 Mission S');
      expect(screen.getByRole('listbox')).toBeInTheDocument();
      expect(input).toHaveAttribute('aria-expanded', 'true');
    });

    it('keeps the input focused when the pointer goes down on the list, so the click can land', () => {
      const { type } = setup();
      type('mis');
      expect(fireEvent.mouseDown(screen.getByRole('option', { name: '2534 Mission St' }))).toBe(false);
    });
  });

  describe('closing', () => {
    it('closes the list when the box loses focus', () => {
      const { input, type } = setup();
      type('mis');
      fireEvent.blur(input);
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(input).toHaveValue('mis');
    });

    it('does not reopen by itself when focused again; typing or ArrowDown opens it', () => {
      const { input, type } = setup();
      type('mis');
      fireEvent.blur(input);
      fireEvent.focus(input);
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      type('miss');
      expect(screen.getByRole('listbox')).toBeInTheDocument();
    });
  });

  describe('while the index is not ready', () => {
    const notReady = (status: 'idle' | 'loading' | 'error', retry = () => {}): SearchIndexState => ({
      status,
      index: null,
      load: () => {},
      retry,
    });
    const statusRegion = () => screen.getByRole('status');

    it('says Loading addresses… while it loads, in a status message, and offers nothing to select', () => {
      const { input, type, onSelect } = setup(notReady('loading'));
      type('mis');
      expect(statusRegion()).toHaveTextContent('Loading addresses…');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(screen.queryAllByRole('option')).toHaveLength(0);
      fireEvent.click(screen.getByText('Loading addresses…'));
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onSelect).not.toHaveBeenCalled();
    });

    it('also says Loading addresses… before the load has started', () => {
      const { type } = setup(notReady('idle'));
      type('mis');
      expect(statusRegion()).toHaveTextContent('Loading addresses…');
    });

    it('keeps a status region in the page even when it has nothing to say, so a message is announced when it appears', () => {
      const { type } = setup(notReady('loading'));
      expect(statusRegion()).toBeEmptyDOMElement();
      type('m');
      expect(statusRegion()).toBeEmptyDOMElement();
      type('mis');
      expect(statusRegion()).not.toBeEmptyDOMElement();
      type('');
      expect(statusRegion()).toBeEmptyDOMElement();
    });

    it('shows the matches as soon as the index is ready, for the text already typed, and the status goes quiet', () => {
      const { type, rerender } = setup(notReady('loading'));
      type('mis');
      rerender(ready());
      expect(screen.queryByText('Loading addresses…')).not.toBeInTheDocument();
      expect(statusRegion()).toBeEmptyDOMElement();
      expect(optionLabels()).toEqual(['2534 Mission St', '2550 Mission St']);
    });

    it('says Search is unavailable. with a Retry button when the index failed to load', () => {
      const retry = vi.fn();
      const { type } = setup(notReady('error', retry));
      type('mis');
      expect(statusRegion()).toHaveTextContent('Search is unavailable.');
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(retry).toHaveBeenCalledTimes(1);
    });

    it('puts the notice and Retry in the status message, next to the listbox and not in it', () => {
      const { type, rerender } = setup(notReady('error'));
      type('mis');
      const retry = screen.getByRole('button', { name: 'Retry' });
      expect(statusRegion()).toContainElement(retry);
      expect(statusRegion()).toHaveTextContent('Search is unavailable.');
      // No listbox at all for a failure, so no button can sit in one.
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      // The status is a sibling of the input and of where the list goes, inside the one box that handles blur.
      expect(statusRegion().parentElement).toBe(screen.getByRole('combobox').parentElement);
      expect(followsInput(statusRegion())).toBe(true);
      rerender(ready());
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });

    it('does not say the list is expanded while only a status message shows', () => {
      const { input, type } = setup(notReady('loading'));
      type('mis');
      expect(input).toHaveAttribute('aria-expanded', 'false');
      expect(input).not.toHaveAttribute('aria-controls');
      expect(input).not.toHaveAttribute('aria-activedescendant');
    });

    it('reaches Retry by keyboard: it is the next tab stop after the box, and a plain button', () => {
      const { type } = setup(notReady('error'));
      type('mis');
      const retry = screen.getByRole('button', { name: 'Retry' });
      expect(retry).not.toHaveAttribute('tabindex');
      expect(retry).toHaveAttribute('type', 'button');
      const tabStops = Array.from(document.querySelectorAll<HTMLElement>('input, button, [tabindex]'));
      expect(tabStops.indexOf(retry) - tabStops.indexOf(screen.getByRole('combobox'))).toBe(1);
    });

    it('puts the focus back in the box after Retry, so typing goes on', () => {
      const { input, type } = setup(notReady('error'));
      type('mis');
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(input).toHaveFocus();
    });

    it('keeps the status open when focus moves from the box to the Retry button, and closes it when focus leaves both', () => {
      const { input, type } = setup(notReady('error'));
      type('mis');
      const retry = screen.getByRole('button', { name: 'Retry' });
      fireEvent.blur(input, { relatedTarget: retry });
      expect(screen.getByText('Search is unavailable.')).toBeInTheDocument();
      fireEvent.blur(retry, { relatedTarget: document.body });
      expect(screen.queryByText('Search is unavailable.')).not.toBeInTheDocument();
      expect(statusRegion()).toBeEmptyDOMElement();
    });

    it('closes the status message on Escape, like the list, and keeps the text', () => {
      const { input, type } = setup(notReady('error'));
      type('mis');
      expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(false);
      expect(statusRegion()).toBeEmptyDOMElement();
      expect(input).toHaveValue('mis');
    });

    it('follows the index through a failure and a recovery', () => {
      const { input, type, rerender } = setup();
      type('mis');
      rerender(notReady('error'));
      expect(screen.getByText('Search is unavailable.')).toBeInTheDocument();
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(input).toHaveAttribute('aria-expanded', 'false');
      rerender(ready());
      expect(optionLabels()).toEqual(['2534 Mission St', '2550 Mission St']);
      expect(input).toHaveAttribute('aria-expanded', 'true');
    });
  });

  describe('the listbox', () => {
    it('holds options only, whatever the index is doing', () => {
      const { type, rerender } = setup();
      type('mis');
      const listbox = screen.getByRole('listbox');
      expect(Array.from(listbox.children).map((child) => child.getAttribute('role'))).toEqual(['option', 'option']);
      expect(within(listbox).queryByRole('button')).not.toBeInTheDocument();
      type('zzz');
      expect(Array.from(screen.getByRole('listbox').children).map((child) => child.getAttribute('role'))).toEqual(['option']);
      rerender({ status: 'loading', index: null, load: () => {}, retry: () => {} });
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });

    it('keeps No matching address as a disabled option in the list, not in the status', () => {
      const { type } = setup();
      type('zzz');
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'No matching address' })).toHaveAttribute('aria-disabled', 'true');
    });
  });

  describe('when the selection changes elsewhere', () => {
    const choose2550 = (type: (text: string) => void) => {
      type('mis');
      fireEvent.click(screen.getByRole('option', { name: '2550 Mission St' }));
    };

    it('empties the box when the selection moves to another building', () => {
      const { input, type, select } = setup();
      choose2550(type);
      select('b-2550');
      expect(input).toHaveValue('2550 Mission St');
      select('b-3150');
      expect(input).toHaveValue('');
      expect(input).toHaveAttribute('placeholder', 'Search address');
    });

    it('empties the box when the selection is cleared, such as by the close button', () => {
      const { input, type, select } = setup();
      choose2550(type);
      select('b-2550');
      select(null);
      expect(input).toHaveValue('');
    });

    it('keeps the address when the selection catches up with the building that was chosen', () => {
      const { input, type, select } = setup();
      choose2550(type);
      select('b-2550');
      expect(input).toHaveValue('2550 Mission St');
      select('b-2550');
      expect(input).toHaveValue('2550 Mission St');
    });

    it('keeps the address when the building is chosen while it is already the selection', () => {
      const { input, type, select } = setup(ready(), 'b-2550');
      choose2550(type);
      select('b-2550');
      expect(input).toHaveValue('2550 Mission St');
    });

    it('closes the list when it empties the box', () => {
      const { input, type, select } = setup();
      choose2550(type);
      select('b-2550');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(screen.getByRole('listbox')).toBeInTheDocument();
      select('b-3150');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(input).toHaveAttribute('aria-expanded', 'false');
      expect(input).not.toHaveAttribute('aria-activedescendant');
    });

    it('leaves what the user is typing alone: only an address that came from a choice is emptied', () => {
      const { input, type, select } = setup();
      type('mis');
      select('b-3150');
      expect(input).toHaveValue('mis');
      expect(screen.getByRole('listbox')).toBeInTheDocument();
      select(null);
      expect(input).toHaveValue('mis');
    });

    it('treats an address that was edited after the choice as typed text', () => {
      const { input, type, select } = setup();
      choose2550(type);
      select('b-2550');
      type('2550 Mission S');
      select('b-3150');
      expect(input).toHaveValue('2550 Mission S');
    });

    it('stays empty when the earlier building is selected again, and tracks the next choice', () => {
      const { input, type, select } = setup();
      choose2550(type);
      select('b-2550');
      select('b-3150');
      select('b-2550');
      expect(input).toHaveValue('');
      type('18');
      fireEvent.click(screen.getByRole('option', { name: '3150 18th St' }));
      select('b-3150');
      expect(input).toHaveValue('3150 18th St');
      select(null);
      expect(input).toHaveValue('');
    });
  });
});
