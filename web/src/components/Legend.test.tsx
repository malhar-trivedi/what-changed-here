import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { UNCHANGED_OPACITY } from '../lib/mapStyle';
import { Legend } from './Legend';

function setWidth(width: number) {
  vi.stubGlobal('innerWidth', width);
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const toggle = () => screen.queryByRole('button', { name: 'Legend' });
/** The storefront switch's props with the filter off, so the tests that are not about it see no caption. */
const storefront = { storefrontOnly: false, onStorefrontOnlyChange: () => {} };
/** Whether `a` comes before `b` in the document. */
const isBefore = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('Legend on a wide screen', () => {
  beforeEach(() => {
    vi.stubGlobal('innerWidth', 1280);
  });

  it('shows the heading for the selected year', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    rerender(<Legend year={2017} area="mission" selectedId={null} {...storefront} />);
    expect(screen.getByRole('heading', { name: 'Changes in 2017' })).toBeInTheDocument();
  });

  it('lists the four meanings in order', () => {
    render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Business registered here',
      'Business closed here',
      'Both registered and closed',
      'No change',
    ]);
  });

  it('gives each meaning a swatch in the color the map uses', () => {
    render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    const swatches = screen.getAllByRole('listitem').map((row) => within(row).getByTestId('legend-swatch'));
    expect(swatches[0]).toHaveStyle({ backgroundColor: '#2BB3A3' });
    expect(swatches[1]).toHaveStyle({ backgroundColor: '#E8663D' });
    expect(swatches[2]).toHaveStyle({ backgroundColor: '#E0A030' });
    expect(swatches[3]).toHaveStyle({ backgroundColor: '#6E8388' });
  });

  it('shows each swatch at the opacity the map draws that color, so "No change" looks faded', () => {
    render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    const swatches = screen.getAllByTestId('legend-swatch');
    expect(swatches.map((swatch) => swatch.style.opacity)).toEqual(['1', '1', '1', String(UNCHANGED_OPACITY)]);
  });

  it('makes each row a chip, carrying both the row and the chip class', () => {
    render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row).toHaveClass('legend-row', 'legend-chip');
      expect(within(row).getByTestId('legend-swatch')).toHaveClass('legend-swatch');
    }
  });

  it('says which area the data covers, from the bundle', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    expect(screen.getByText('Data covers the Mission so far.')).toBeInTheDocument();
    rerender(<Legend year={2020} area="sunset" selectedId={null} {...storefront} />);
    expect(screen.getByText('Data covers the Sunset so far.')).toBeInTheDocument();
    rerender(<Legend year={2020} area="san-francisco" selectedId={null} {...storefront} />);
    expect(screen.getByText('Data covers all of San Francisco.')).toBeInTheDocument();
    expect(screen.queryByText(/so far/)).not.toBeInTheDocument();
  });

  describe('storefront switch', () => {
    const getSwitch = () => screen.getByRole('switch', { name: 'Storefront businesses only' });

    it('sits in the card, below the rows and above the coverage note', () => {
      render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
      const card = screen.getByRole('region', { name: 'Legend' });
      expect(card).toContainElement(getSwitch());
      expect(isBefore(screen.getAllByRole('listitem')[3] as HTMLElement, getSwitch())).toBe(true);
      expect(isBefore(getSwitch(), screen.getByText('Data covers the Mission so far.'))).toBe(true);
    });

    it('is on or off as the props say, and reports a click', () => {
      const onStorefrontOnlyChange = vi.fn();
      const { rerender } = render(
        <Legend year={2020} area="mission" selectedId={null} storefrontOnly onStorefrontOnlyChange={onStorefrontOnlyChange} />,
      );
      expect(getSwitch()).toHaveAttribute('aria-checked', 'true');
      fireEvent.click(getSwitch());
      expect(onStorefrontOnlyChange).toHaveBeenCalledWith(false);

      rerender(
        <Legend
          year={2020}
          area="mission"
          selectedId={null}
          storefrontOnly={false}
          onStorefrontOnlyChange={onStorefrontOnlyChange}
        />,
      );
      expect(getSwitch()).toHaveAttribute('aria-checked', 'false');
      fireEvent.click(getSwitch());
      expect(onStorefrontOnlyChange).toHaveBeenLastCalledWith(true);
    });

    it('keeps the heading text and adds a muted caption under it while the switch is on', () => {
      const { rerender } = render(
        <Legend year={2020} area="mission" selectedId={null} storefrontOnly onStorefrontOnlyChange={() => {}} />,
      );
      expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
      const caption = screen.getByText('Storefront businesses only', { selector: '.legend-caption' });
      expect(isBefore(screen.getByRole('heading', { name: 'Changes in 2020' }), caption)).toBe(true);
      expect(isBefore(caption, screen.getAllByRole('listitem')[0] as HTMLElement)).toBe(true);

      rerender(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
      expect(document.querySelector('.legend-caption')).toBeNull();
      expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    });

    it('hides the caption from screen readers, because the switch below says the same words', () => {
      render(
        <Legend year={2020} area="mission" selectedId={null} storefrontOnly onStorefrontOnlyChange={() => {}} />,
      );
      const caption = screen.getByText('Storefront businesses only', { selector: '.legend-caption' });
      expect(caption).toHaveAttribute('aria-hidden', 'true');
      expect(screen.getByRole('switch', { name: 'Storefront businesses only' })).toBeInTheDocument();
    });
  });

  it('has no toggle button, the card is always open', () => {
    render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    expect(toggle()).not.toBeInTheDocument();
  });

  it('keeps the card visible when another building is selected', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    rerender(<Legend year={2020} area="mission" selectedId="b1" {...storefront} />);
    rerender(<Legend year={2020} area="mission" selectedId="b2" {...storefront} />);
    expect(screen.getByRole('region', { name: 'Legend' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    expect(toggle()).not.toBeInTheDocument();
  });
});

describe('Legend on a phone', () => {
  beforeEach(() => {
    vi.stubGlobal('innerWidth', 390);
  });

  it('starts collapsed to a Legend button', () => {
    render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByText('No change')).not.toBeInTheDocument();
  });

  it('expands and collapses from the button', () => {
    render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    fireEvent.click(toggle() as HTMLElement);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    expect(screen.getByText('Data covers the Mission so far.')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);

    fireEvent.click(toggle() as HTMLElement);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('has the storefront switch in the open card', () => {
    render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    fireEvent.click(toggle() as HTMLElement);
    expect(screen.getByRole('switch', { name: 'Storefront businesses only' })).toBeInTheDocument();
  });

  it('keeps the year in the heading while expanded', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    fireEvent.click(toggle() as HTMLElement);
    rerender(<Legend year={2023} area="mission" selectedId={null} {...storefront} />);
    expect(screen.getByRole('heading', { name: 'Changes in 2023' })).toBeInTheDocument();
  });

  it('collapses again when a building is selected while the card is open', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    fireEvent.click(toggle() as HTMLElement);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();

    rerender(<Legend year={2020} area="mission" selectedId="b1" {...storefront} />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('collapses when the selection moves from one building to another, and opens again from the button', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId="b1" {...storefront} />);
    fireEvent.click(toggle() as HTMLElement);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();

    rerender(<Legend year={2020} area="mission" selectedId="b2" {...storefront} />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();

    fireEvent.click(toggle() as HTMLElement);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
  });

  it('collapses when the selection is cleared', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId="b1" {...storefront} />);
    fireEvent.click(toggle() as HTMLElement);
    rerender(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('stays open when the selected building stays the same', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId="b1" {...storefront} />);
    fireEvent.click(toggle() as HTMLElement);
    rerender(<Legend year={2020} area="mission" selectedId="b1" {...storefront} />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
  });

  it('opens up fully when the window grows to 640 px, and folds again when it shrinks', () => {
    render(<Legend year={2020} area="mission" selectedId={null} {...storefront} />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    setWidth(640);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    expect(toggle()).not.toBeInTheDocument();
    setWidth(639);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(toggle()).toBeInTheDocument();
  });
});
