import { fireEvent, render, screen, within } from '@testing-library/react';
import { BuildingPanel } from './BuildingPanel';
import type { Tenant } from '../data/types';

const tenant = (overrides: Partial<Tenant>): Tenant => ({
  name: 'Example',
  address: '',
  start: null,
  end: null,
  status: 'open',
  category: null,
  type: null,
  place: null,
  ...overrides,
});

/** Open and registered since 2010: active in every year from 2011, with no badge. */
const steady = (name: string, overrides: Partial<Tenant> = {}) => tenant({ name, start: 2010, ...overrides });
/** Not active in 2020: it starts later. */
const later = (name: string, overrides: Partial<Tenant> = {}) => tenant({ name, start: 2024, ...overrides });

/** The storefront filter is off in the panel's older tests, so every tenant shows. */
const noFilter = { storefrontOnly: false, onShowAll: () => {} };
/** The businesses of the building have loaded. */
const ready = { status: 'ready' as const, onRetry: () => {} };

const renderPanel = (tenants: Tenant[], year = 2020, onClose: () => void = () => {}) =>
  render(<BuildingPanel tenants={tenants} year={year} firstYear={2014} lastYear={2026} onClose={onClose} {...noFilter} {...ready} />);

const rows = () => screen.getAllByRole('listitem');
const activeRows = () => within(screen.getByTestId('active-list')).getAllByRole('listitem');
const nameOf = (row: HTMLElement) => within(row).getByTestId('tenant-name').textContent;
const activeNames = () => activeRows().map((row) => nameOf(row));
const toggle = () => screen.getByRole('button', { name: /other record/ });

describe('BuildingPanel', () => {
  it('shows the address of the first tenant that has one', () => {
    renderPanel([tenant({ name: 'A', address: '' }), tenant({ name: 'B', address: '2534 MISSION ST San Francisco CA 94110' })]);
    expect(screen.getByRole('heading', { name: '2534 MISSION ST San Francisco CA 94110' })).toBeInTheDocument();
  });

  it('omits the address when no tenant has one', () => {
    renderPanel([tenant({ address: '' })]);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('calls onClose from the close button', () => {
    const onClose = vi.fn();
    renderPanel([tenant({})], 2020, onClose);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('here since badge and years track', () => {
    it('shows Here since on a survivor in the active list', () => {
      renderPanel([tenant({ name: 'Old Timer', start: 1981 }), tenant({ name: 'Newer', start: 2016 })]);
      const [oldTimer, newer] = activeRows() as [HTMLElement, HTMLElement];
      expect(within(oldTimer).getByTestId('badge-here-since')).toHaveTextContent('Here since 1981');
      expect(within(newer).queryByTestId('badge-here-since')).not.toBeInTheDocument();
    });

    it('draws a years track on every row, active or not', () => {
      renderPanel([steady('A'), later('B')]);
      fireEvent.click(toggle());
      expect(screen.getAllByTestId('years-track')).toHaveLength(2);
    });

    it('moves the year mark with the selected year', () => {
      const { rerender } = renderPanel([steady('A')], 2020);
      expect(screen.getByTestId('years-mark')).toHaveStyle({ left: '50%' });
      rerender(<BuildingPanel tenants={[steady('A')]} year={2014} firstYear={2014} lastYear={2026} onClose={() => {}} {...noFilter} {...ready} />);
      expect(screen.getByTestId('years-mark')).toHaveStyle({ left: '3.85%' });
    });
  });

  describe('closing', () => {
    it('closes on Escape', () => {
      const onClose = vi.fn();
      renderPanel([tenant({})], 2020, onClose);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('does not close on other keys', () => {
      const onClose = vi.fn();
      renderPanel([tenant({})], 2020, onClose);
      fireEvent.keyDown(document, { key: 'a' });
      expect(onClose).not.toHaveBeenCalled();
    });

    it('stops listening for Escape once it is gone', () => {
      const onClose = vi.fn();
      const { unmount } = renderPanel([tenant({})], 2020, onClose);
      unmount();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe('empty state', () => {
    it('keeps the exact message and adds a hint to try another year', () => {
      renderPanel([later('A')], 2020);
      expect(screen.getByText('Nothing registered here in 2020.')).toBeInTheDocument();
      expect(screen.getByText('Drag the slider to try another year.')).toBeInTheDocument();
    });

    it('shows neither line while someone was registered', () => {
      renderPanel([steady('A')]);
      expect(screen.queryByText(/Nothing registered here/)).not.toBeInTheDocument();
      expect(screen.queryByText('Drag the slider to try another year.')).not.toBeInTheDocument();
    });
  });

  describe('count line', () => {
    it('says how many tenants were active in the year and how many there are in all', () => {
      renderPanel([steady('A'), steady('B'), later('C')]);
      expect(screen.getByText('2 active in 2020 · 3 in all')).toHaveClass('tenant-count');
    });

    it('uses the selected year', () => {
      renderPanel([steady('A'), later('B')], 2025);
      expect(screen.getByText('2 active in 2025 · 2 in all')).toBeInTheDocument();
    });

    it('replaces the old tenants line', () => {
      renderPanel([steady('A'), steady('B'), steady('C')]);
      expect(screen.queryByText('3 tenants')).not.toBeInTheDocument();
      expect(screen.getByText('3 active in 2020 · 3 in all')).toBeInTheDocument();
    });

    it('counts a badged tenant as active', () => {
      renderPanel([tenant({ name: 'A', start: 2020 }), later('B')]);
      expect(screen.getByText('1 active in 2020 · 2 in all')).toBeInTheDocument();
    });
  });

  describe('main list', () => {
    it('lists only the tenants active in the year', () => {
      renderPanel([steady('Here'), later('Future'), tenant({ name: 'Gone', status: 'closed', start: 2012, end: 2015 })]);
      expect(activeNames()).toEqual(['Here']);
    });

    it('keeps the order of the file when no row is badged', () => {
      renderPanel([steady('Zeta'), steady('Alpha'), steady('Mid')]);
      expect(activeNames()).toEqual(['Zeta', 'Alpha', 'Mid']);
    });

    it('puts badged rows first, then the rest, each part in file order', () => {
      renderPanel([
        steady('Steady 1'),
        tenant({ name: 'New 1', start: 2020 }),
        steady('Steady 2'),
        tenant({ name: 'Closed 1', status: 'closed', start: 2012, end: 2020 }),
        steady('Steady 3'),
        tenant({ name: 'New 2', start: 2020 }),
      ]);
      expect(activeNames()).toEqual(['New 1', 'Closed 1', 'New 2', 'Steady 1', 'Steady 2', 'Steady 3']);
    });

    it('shows the name, then one muted line with the type and the years', () => {
      renderPanel([
        tenant({ name: 'Foreign Cinema', start: 1998, status: 'open', type: 'Restaurant' }),
        tenant({ name: 'Old Shop', start: 2014, end: 2022, status: 'closed', type: 'Retail trade' }),
      ]);
      const [first, second] = activeRows() as [HTMLElement, HTMLElement];
      expect(within(first).getByTestId('tenant-name')).toHaveTextContent(/^Foreign Cinema$/);
      expect(within(first).getByTestId('tenant-detail')).toHaveTextContent(/^Restaurant · registered since 1998$/);
      expect(within(second).getByTestId('tenant-name')).toHaveTextContent(/^Old Shop$/);
      expect(within(second).getByTestId('tenant-detail')).toHaveTextContent(/^Retail trade · 2014 to 2022$/);
    });

    it('puts the name above the detail line', () => {
      renderPanel([tenant({ name: 'A', type: 'Cafe', start: 2015 })]);
      const row = rows()[0] as HTMLElement;
      const name = within(row).getByTestId('tenant-name');
      const detail = within(row).getByTestId('tenant-detail');
      expect(name.compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('shows just the years when the type is null', () => {
      renderPanel([tenant({ name: 'Anon', start: 2010, status: 'open', type: null })]);
      expect(within(rows()[0] as HTMLElement).getByTestId('tenant-detail')).toHaveTextContent(
        /^registered since 2010$/,
      );
    });

    it('shows the type, not the raw category', () => {
      renderPanel([tenant({ name: 'Foreign Cinema', start: 1998, category: 'restaurant', type: 'Dining' })]);
      const row = rows()[0] as HTMLElement;
      expect(row).toHaveTextContent('Dining · registered since 1998');
      expect(row).not.toHaveTextContent('restaurant');
      expect(within(row).queryByTestId('tenant-category')).not.toBeInTheDocument();
    });
  });

  describe('badges', () => {
    it('shows New after the name, on the same line, in a tenant that starts in the year', () => {
      renderPanel([tenant({ name: 'Newcomer', start: 2020 })]);
      const row = rows()[0] as HTMLElement;
      const badge = within(row).getByTestId('badge-new');
      expect(badge).toHaveTextContent(/^New$/);
      expect(badge).toHaveClass('badge', 'badge-new');
      expect(badge.tagName).toBe('SPAN');
      const name = within(row).getByTestId('tenant-name');
      expect(name).toHaveTextContent(/^Newcomer$/);
      expect(name.parentElement).toBe(badge.parentElement);
      expect(name.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(row).queryByTestId('badge-closed')).not.toBeInTheDocument();
    });

    it('shows Closed after the name in a tenant that ends in the year', () => {
      renderPanel([tenant({ name: 'Leaver', status: 'closed', start: 2012, end: 2020 })]);
      const row = rows()[0] as HTMLElement;
      const badge = within(row).getByTestId('badge-closed');
      expect(badge).toHaveTextContent(/^Closed$/);
      expect(badge).toHaveClass('badge', 'badge-closed');
      expect(badge.tagName).toBe('SPAN');
      expect(within(row).getByTestId('tenant-name').compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(row).queryByTestId('badge-new')).not.toBeInTheDocument();
    });

    it('shows both badges, New first, when the tenant starts and ends in the year', () => {
      renderPanel([tenant({ name: 'Pop-up', status: 'closed', start: 2020, end: 2020 })]);
      const row = rows()[0] as HTMLElement;
      const added = within(row).getByTestId('badge-new');
      const closed = within(row).getByTestId('badge-closed');
      expect(added.compareDocumentPosition(closed) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(added.parentElement).toBe(closed.parentElement);
    });

    it('shows no badge on tenants that were simply there', () => {
      renderPanel([steady('Steady')]);
      expect(screen.queryByTestId('badge-new')).not.toBeInTheDocument();
      expect(screen.queryByTestId('badge-closed')).not.toBeInTheDocument();
    });

    it('shows a tenant with an unknown start only in its end year, with Closed', () => {
      const tenants = [tenant({ name: 'No start', status: 'closed', start: null, end: 2019 })];
      const { rerender } = renderPanel(tenants, 2019);
      expect(activeNames()).toEqual(['No start']);
      expect(within(activeRows()[0] as HTMLElement).getByTestId('badge-closed')).toBeInTheDocument();
      rerender(<BuildingPanel tenants={tenants} year={2018} firstYear={2014} lastYear={2026} onClose={() => {}} {...noFilter} {...ready} />);
      expect(screen.getByText('Nothing registered here in 2018.')).toBeInTheDocument();
    });

    it('leaves administratively closed tenants out of the main list, with no badge', () => {
      renderPanel([tenant({ name: 'Admin', status: 'closed_unknown', start: 2020 })]);
      expect(screen.queryByTestId('active-list')).not.toBeInTheDocument();
      expect(screen.queryByTestId('badge-new')).not.toBeInTheDocument();
      expect(screen.getByText('0 active in 2020 · 1 in all')).toBeInTheDocument();
    });
  });

  describe('nothing active', () => {
    it('says so in place of the main list', () => {
      renderPanel([later('Future')]);
      expect(screen.getByText('Nothing registered here in 2020.')).toBeInTheDocument();
      expect(screen.queryByTestId('active-list')).not.toBeInTheDocument();
      expect(screen.getByText('0 active in 2020 · 1 in all')).toBeInTheDocument();
    });

    it('does not say so when someone was active', () => {
      renderPanel([steady('Here')]);
      expect(screen.queryByText(/Nothing registered here/)).not.toBeInTheDocument();
    });

    it('still offers the other records', () => {
      renderPanel([later('Future')]);
      expect(toggle()).toHaveTextContent('Show 1 other record');
    });

    it('shows the line, and no button, for a building with no tenants at all', () => {
      renderPanel([]);
      expect(screen.getByText('Nothing registered here in 2020.')).toBeInTheDocument();
      expect(screen.getByText('0 active in 2020 · 0 in all')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /other record/ })).not.toBeInTheDocument();
    });
  });

  describe('other records', () => {
    const tenants = [
      later('Future'),
      steady('Here'),
      tenant({ name: 'Gone', status: 'closed', start: 2012, end: 2015 }),
      tenant({ name: 'Admin', status: 'closed_unknown', start: 2011 }),
    ];

    it('offers no button when every tenant is active', () => {
      renderPanel([steady('A'), steady('B')]);
      expect(screen.queryByRole('button', { name: /other record/ })).not.toBeInTheDocument();
    });

    it('is collapsed by default, with a button that counts the records', () => {
      renderPanel(tenants);
      const button = toggle();
      expect(button).toHaveTextContent(/^Show 3 other records$/);
      expect(button).toHaveAttribute('type', 'button');
      expect(button).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByTestId('other-list')).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /Not active in/ })).not.toBeInTheDocument();
      expect(rows()).toHaveLength(1);
    });

    it('uses the singular for one record', () => {
      renderPanel([steady('Here'), later('Future')]);
      expect(toggle()).toHaveTextContent(/^Show 1 other record$/);
    });

    it('expands to a headed group in file order, with no badges, and says Hide', () => {
      renderPanel(tenants);
      fireEvent.click(toggle());
      const button = screen.getByRole('button', { name: 'Hide other records' });
      expect(button).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('heading', { name: 'Not active in 2020, or dates unclear' })).toBeInTheDocument();
      const group = within(screen.getByTestId('other-list'));
      expect(group.getAllByRole('listitem').map((row) => nameOf(row))).toEqual(['Future', 'Gone', 'Admin']);
      expect(group.queryByTestId('badge-new')).not.toBeInTheDocument();
      expect(group.queryByTestId('badge-closed')).not.toBeInTheDocument();
      expect(within(group.getAllByRole('listitem')[0] as HTMLElement).getByTestId('tenant-detail')).toHaveTextContent(
        /^registered since 2024$/,
      );
      expect(group.getAllByRole('listitem')[0]).toHaveClass('tenant-row-muted');
    });

    it('puts the group below the main list and keeps the main list as it was', () => {
      renderPanel(tenants);
      fireEvent.click(toggle());
      const main = screen.getByTestId('active-list');
      const group = screen.getByTestId('other-list');
      expect(main.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(activeNames()).toEqual(['Here']);
    });

    it('collapses again on the second click', () => {
      renderPanel(tenants);
      fireEvent.click(toggle());
      fireEvent.click(screen.getByRole('button', { name: 'Hide other records' }));
      expect(screen.queryByTestId('other-list')).not.toBeInTheDocument();
      expect(toggle()).toHaveTextContent(/^Show 3 other records$/);
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    });

    it('says Hide other records even for a single record', () => {
      renderPanel([steady('Here'), later('Future')]);
      fireEvent.click(toggle());
      expect(screen.getByRole('button', { name: 'Hide other records' })).toBeInTheDocument();
    });

    it('collapses when the year changes, with the new year in the label and heading', () => {
      const { rerender } = renderPanel(tenants, 2020);
      fireEvent.click(toggle());
      expect(screen.getByTestId('other-list')).toBeInTheDocument();

      rerender(<BuildingPanel tenants={tenants} year={2016} firstYear={2014} lastYear={2026} onClose={() => {}} {...noFilter} {...ready} />);
      expect(screen.queryByTestId('other-list')).not.toBeInTheDocument();
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
      expect(toggle()).toHaveTextContent(/^Show 3 other records$/);

      fireEvent.click(toggle());
      expect(screen.getByRole('heading', { name: 'Not active in 2016, or dates unclear' })).toBeInTheDocument();
    });

    it('collapses when the building changes', () => {
      const { rerender } = renderPanel(tenants, 2020);
      fireEvent.click(toggle());
      expect(screen.getByTestId('other-list')).toBeInTheDocument();

      rerender(<BuildingPanel tenants={[steady('Elsewhere'), later('Not yet')]} year={2020} firstYear={2014} lastYear={2026} onClose={() => {}} {...noFilter} {...ready} />);
      expect(screen.queryByTestId('other-list')).not.toBeInTheDocument();
      expect(toggle()).toHaveTextContent(/^Show 1 other record$/);
    });

    it('stays expanded when the same building and year render again', () => {
      const { rerender } = renderPanel(tenants, 2020);
      fireEvent.click(toggle());
      rerender(<BuildingPanel tenants={tenants} year={2020} firstYear={2014} lastYear={2026} onClose={() => {}} {...noFilter} {...ready} />);
      expect(screen.getByTestId('other-list')).toBeInTheDocument();
    });
  });

  describe('storefront filter', () => {
    const landlord = (name: string, overrides: Partial<Tenant> = {}) => steady(name, { storefront: false, ...overrides });
    const renderFiltered = (tenants: Tenant[], props: { onShowAll?: () => void; year?: number } = {}) =>
      render(
        <BuildingPanel
          tenants={tenants}
          year={props.year ?? 2020}
          firstYear={2014}
          lastYear={2026}
          storefrontOnly
          onShowAll={props.onShowAll ?? (() => {})}
          onClose={() => {}}
          {...ready}
        />,
      );
    const hiddenNote = () => screen.queryByText(/non-storefront registrations? hidden\./);

    it('lists only the storefronts and counts only them in the header', () => {
      renderFiltered([steady('Cafe'), landlord('Holdings LLC'), steady('Gym'), later('Future Shop')]);
      expect(activeNames()).toEqual(['Cafe', 'Gym']);
      expect(screen.getByText('2 active in 2020 · 3 in all')).toHaveClass('tenant-count');
    });

    it('treats a tenant without the storefront field as a storefront', () => {
      renderFiltered([steady('Old data')]);
      expect(activeNames()).toEqual(['Old data']);
      expect(hiddenNote()).not.toBeInTheDocument();
    });

    it('says how many registrations are hidden, with a Show all button that asks to switch the filter off', () => {
      const onShowAll = vi.fn();
      renderFiltered([steady('Cafe'), landlord('Holdings LLC'), landlord('1801 Mission Partners')], { onShowAll });
      const note = screen.getByText('2 non-storefront registrations hidden.');
      expect(note.parentElement).toHaveClass('hidden-note');
      const button = within(note.parentElement as HTMLElement).getByRole('button', { name: 'Show all' });
      expect(button).toHaveAttribute('type', 'button');
      expect(onShowAll).not.toHaveBeenCalled();
      fireEvent.click(button);
      expect(onShowAll).toHaveBeenCalledTimes(1);
    });

    it('says registration, not registrations, for one', () => {
      renderFiltered([steady('Cafe'), landlord('Holdings LLC')]);
      expect(screen.getByText('1 non-storefront registration hidden.')).toBeInTheDocument();
    });

    it('has no note and no Show all when nothing is hidden', () => {
      renderFiltered([steady('Cafe'), steady('Gym')]);
      expect(hiddenNote()).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeInTheDocument();
    });

    it('still offers Show all for a building of non-storefronts only', () => {
      renderFiltered([landlord('Holdings LLC'), landlord('Unit 4')]);
      expect(screen.getByText('No storefront business registered here in 2020.')).toBeInTheDocument();
      expect(screen.getByText('0 active in 2020 · 0 in all')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Show all' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /other record/ })).not.toBeInTheDocument();
    });

    describe('empty state', () => {
      const hint = 'Drag the slider to try another year.';

      it('says no storefront business when the only registrations active in the year are hidden', () => {
        renderFiltered([landlord('Holdings LLC'), later('Future Shop')]);
        expect(screen.getByText('No storefront business registered here in 2020.')).toBeInTheDocument();
        expect(screen.queryByText('Nothing registered here in 2020.')).not.toBeInTheDocument();
        expect(screen.getByText(hint)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Show all' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Show 1 other record' })).toBeInTheDocument();
      });

      it('follows the selected year', () => {
        const tenants = [landlord('Holdings LLC', { start: 2010, end: 2016, status: 'closed' })];
        const { rerender } = render(
          <BuildingPanel tenants={tenants} year={2015} firstYear={2014} lastYear={2026} storefrontOnly onShowAll={() => {}} onClose={() => {}} {...ready} />,
        );
        expect(screen.getByText('No storefront business registered here in 2015.')).toBeInTheDocument();
        rerender(
          <BuildingPanel tenants={tenants} year={2020} firstYear={2014} lastYear={2026} storefrontOnly onShowAll={() => {}} onClose={() => {}} {...ready} />,
        );
        expect(screen.getByText('Nothing registered here in 2020.')).toBeInTheDocument();
      });

      it('keeps the old text when nothing is active in the year, hidden or not', () => {
        renderFiltered([later('Future Shop'), landlord('Past Holdings', { start: 2010, end: 2015, status: 'closed' })]);
        expect(screen.getByText('Nothing registered here in 2020.')).toBeInTheDocument();
        expect(screen.queryByText(/No storefront business/)).not.toBeInTheDocument();
        expect(screen.getByText(hint)).toBeInTheDocument();
      });

      it('keeps the old text when the hidden registrations are administratively closed', () => {
        renderFiltered([landlord('Holdings LLC', { status: 'closed_unknown' })]);
        expect(screen.getByText('Nothing registered here in 2020.')).toBeInTheDocument();
      });

      it('keeps the old text for a building with no tenants', () => {
        renderFiltered([]);
        expect(screen.getByText('Nothing registered here in 2020.')).toBeInTheDocument();
      });

      it('keeps the old text when the filter is off', () => {
        renderPanel([later('Future Shop'), landlord('Past Holdings', { start: 2010, end: 2015, status: 'closed' })]);
        expect(screen.getByText('Nothing registered here in 2020.')).toBeInTheDocument();
        expect(screen.queryByText(/No storefront business/)).not.toBeInTheDocument();
        expect(screen.getByText(hint)).toBeInTheDocument();
      });

      it('shows neither line while a storefront business is active', () => {
        renderFiltered([steady('Cafe'), landlord('Holdings LLC')]);
        expect(screen.queryByText(/registered here in/)).not.toBeInTheDocument();
      });
    });

    describe('keyboard focus on Show all', () => {
      const tenantsWithHidden = [steady('Cafe', { address: '1 A ST' }), landlord('Holdings LLC')];

      it('moves to the address heading before the filter is switched off, so the focus outlives the button', () => {
        let focusedWhenAsked: Element | null = null;
        const onShowAll = vi.fn(() => {
          focusedWhenAsked = document.activeElement;
        });
        renderFiltered(tenantsWithHidden, { onShowAll });
        const button = screen.getByRole('button', { name: 'Show all' });
        button.focus();
        expect(button).toHaveFocus();
        fireEvent.click(button);
        const heading = screen.getByRole('heading', { name: '1 A ST' });
        expect(onShowAll).toHaveBeenCalledTimes(1);
        expect(focusedWhenAsked).toBe(heading);
        expect(heading).toHaveFocus();
      });

      it('makes the heading focusable from code but not a tab stop', () => {
        renderFiltered(tenantsWithHidden);
        expect(screen.getByRole('heading', { name: '1 A ST' })).toHaveAttribute('tabindex', '-1');
        expect(screen.getByText('1 active in 2020 · 1 in all')).not.toHaveAttribute('tabindex');
      });

      it('moves to the count line when no tenant has an address', () => {
        const onShowAll = vi.fn();
        renderFiltered([steady('Cafe'), landlord('Holdings LLC')], { onShowAll });
        expect(screen.queryByRole('heading')).not.toBeInTheDocument();
        const button = screen.getByRole('button', { name: 'Show all' });
        button.focus();
        fireEvent.click(button);
        const count = screen.getByText('1 active in 2020 · 1 in all');
        expect(count).toHaveAttribute('tabindex', '-1');
        expect(count).toHaveFocus();
        expect(onShowAll).toHaveBeenCalledTimes(1);
      });
    });

    it('leaves the hidden tenants out of the other records too', () => {
      renderFiltered([steady('Cafe'), later('Future Shop'), landlord('Past Holdings', { start: 2010, end: 2015, status: 'closed' })]);
      expect(screen.getByRole('button', { name: 'Show 1 other record' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Show 1 other record' }));
      expect(within(screen.getByTestId('other-list')).getAllByRole('listitem').map((row) => nameOf(row))).toEqual(['Future Shop']);
    });

    it('heads the panel with the same address whether the filter is on or off', () => {
      const tenants = [
        landlord('Holdings LLC', { address: '3150 18th St' }),
        steady('Cafe', { address: '3150 18th St 435' }),
        steady('Gym', { address: '3150 18th St Ste 200 San Francisco CA 94110' }),
      ];
      const { unmount } = renderFiltered(tenants);
      expect(screen.getByRole('heading', { name: '3150 18th St' })).toBeInTheDocument();
      unmount();
      renderPanel(tenants);
      expect(screen.getByRole('heading', { name: '3150 18th St' })).toBeInTheDocument();
    });

    it('heads the panel with an address of a hidden tenant when no storefront address is better', () => {
      const unit = '2534 MISSION ST #4 San Francisco CA 94110';
      const { unmount } = renderFiltered([landlord('Unit 4', { address: unit }), steady('Cafe', { address: '' })]);
      expect(screen.getByRole('heading', { name: unit })).toBeInTheDocument();
      unmount();
      renderPanel([landlord('Unit 4', { address: unit }), steady('Cafe', { address: '' })]);
      expect(screen.getByRole('heading', { name: unit })).toBeInTheDocument();
    });

    it('shows every tenant, and no note, when the filter is off', () => {
      renderPanel([steady('Cafe'), landlord('Holdings LLC')]);
      expect(activeNames()).toEqual(['Cafe', 'Holdings LLC']);
      expect(screen.getByText('2 active in 2020 · 2 in all')).toBeInTheDocument();
      expect(hiddenNote()).not.toBeInTheDocument();
    });

    it('collapses the open other records when the filter changes', () => {
      const tenants = [steady('Cafe'), later('Future Shop'), landlord('Holdings LLC')];
      const panel = (storefrontOnly: boolean) => (
        <BuildingPanel
          tenants={tenants}
          year={2020}
          firstYear={2014}
          lastYear={2026}
          storefrontOnly={storefrontOnly}
          onShowAll={() => {}}
          onClose={() => {}}
          {...ready}
        />
      );
      const { rerender } = render(panel(true));
      fireEvent.click(screen.getByRole('button', { name: 'Show 1 other record' }));
      expect(screen.getByTestId('other-list')).toBeInTheDocument();

      rerender(panel(false));
      expect(screen.queryByTestId('other-list')).not.toBeInTheDocument();
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
      expect(toggle()).toHaveTextContent('Show 1 other record');
    });

    it('shows the place status note on a tenant Overture lists as permanently closed', () => {
      renderFiltered([steady('Ghost Cafe', { place: 'p1', place_status: 'permanently_closed' })]);
      expect(screen.getByText('Overture lists this place as permanently closed.')).toBeInTheDocument();
    });
  });

  describe('every tenant stays reachable', () => {
    it('renders all of a large building across the two lists, with no cap', () => {
      const tenants = Array.from({ length: 559 }, (_, i) =>
        i % 2 === 0 ? steady(`Active ${i}`) : later(`Other ${i}`),
      );
      renderPanel(tenants);
      expect(activeRows()).toHaveLength(280);
      expect(screen.getByText('280 active in 2020 · 559 in all')).toBeInTheDocument();
      expect(toggle()).toHaveTextContent('Show 279 other records');
      fireEvent.click(toggle());
      expect(within(screen.getByTestId('other-list')).getAllByRole('listitem')).toHaveLength(279);
      expect(rows()).toHaveLength(559);
    });

    it('lists each tenant exactly once', () => {
      const tenants = [
        steady('A'),
        later('B'),
        tenant({ name: 'C', start: 2020 }),
        tenant({ name: 'D', status: 'closed_unknown', start: null }),
        tenant({ name: 'E', status: 'closed', start: null, end: 2020 }),
        tenant({ name: 'F', start: null }),
      ];
      renderPanel(tenants);
      fireEvent.click(toggle());
      expect(rows().map((row) => nameOf(row)).sort()).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    });
  });
  describe('while the businesses of the neighborhood load or fail to load', () => {
    const renderState = (status: 'loading' | 'error', props: { onRetry?: () => void; onClose?: () => void } = {}) =>
      render(
        <BuildingPanel
          tenants={[]}
          year={2020}
          firstYear={2014}
          lastYear={2026}
          status={status}
          onRetry={props.onRetry ?? (() => {})}
          onClose={props.onClose ?? (() => {})}
          {...noFilter}
        />,
      );

    it('says Loading businesses… in a status region while they load, and lists no one', () => {
      renderState('loading');
      expect(screen.getByRole('status')).toHaveTextContent('Loading businesses…');
      expect(screen.queryByRole('list')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });

    it('does not claim there is nothing here while they load', () => {
      renderState('loading');
      const panel = screen.getByRole('complementary', { name: 'Building details' });
      expect(panel).not.toHaveTextContent('Nothing registered here');
      expect(panel).not.toHaveTextContent('0 active');
      expect(panel).not.toHaveTextContent('in all');
    });

    it('says Could not load the businesses for this neighborhood. with a Retry button after a failure', () => {
      renderState('error');
      expect(screen.getByText('Could not load the businesses for this neighborhood.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.queryByRole('list')).not.toBeInTheDocument();
    });

    it('does not claim there is nothing here after a failure', () => {
      renderState('error');
      const panel = screen.getByRole('complementary', { name: 'Building details' });
      expect(panel).not.toHaveTextContent('Nothing registered here');
      expect(panel).not.toHaveTextContent('0 active');
    });

    it('calls onRetry from the Retry button', () => {
      const onRetry = vi.fn();
      renderState('error', { onRetry });
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('can still be closed, with the button or with Escape', () => {
      const onClose = vi.fn();
      renderState('loading', { onClose });
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(2);
    });

    it('shows no loading or error text once the businesses are there', () => {
      renderPanel([tenant({ start: 2010 })]);
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.queryByText('Loading businesses…')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });

    it('shows the businesses when the status turns ready, in the same panel', () => {
      const tenants = [tenant({ name: 'Arrived', address: '1 A ST San Francisco CA 94110', start: 2010 })];
      const { rerender } = renderState('loading');
      rerender(
        <BuildingPanel tenants={tenants} year={2020} firstYear={2014} lastYear={2026} {...noFilter} {...ready} onClose={() => {}} />,
      );
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: '1 A ST San Francisco CA 94110' })).toBeInTheDocument();
      expect(screen.getByTestId('tenant-name')).toHaveTextContent('Arrived');
    });
  });
});
