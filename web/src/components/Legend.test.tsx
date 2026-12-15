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

describe('Legend on a wide screen', () => {
  beforeEach(() => {
    vi.stubGlobal('innerWidth', 1280);
  });

  it('shows the heading for the selected year', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId={null} />);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    rerender(<Legend year={2017} area="mission" selectedId={null} />);
    expect(screen.getByRole('heading', { name: 'Changes in 2017' })).toBeInTheDocument();
  });

  it('lists the four meanings in order', () => {
    render(<Legend year={2020} area="mission" selectedId={null} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Business registered here',
      'Business closed here',
      'Both registered and closed',
      'No change',
    ]);
  });

  it('gives each meaning a swatch in the color the map uses', () => {
    render(<Legend year={2020} area="mission" selectedId={null} />);
    const swatches = screen.getAllByRole('listitem').map((row) => within(row).getByTestId('legend-swatch'));
    expect(swatches[0]).toHaveStyle({ backgroundColor: '#2BB3A3' });
    expect(swatches[1]).toHaveStyle({ backgroundColor: '#E8663D' });
    expect(swatches[2]).toHaveStyle({ backgroundColor: '#E0A030' });
    expect(swatches[3]).toHaveStyle({ backgroundColor: '#6E8388' });
  });

  it('shows each swatch at the opacity the map draws that color, so "No change" looks faded', () => {
    render(<Legend year={2020} area="mission" selectedId={null} />);
    const swatches = screen.getAllByTestId('legend-swatch');
    expect(swatches.map((swatch) => swatch.style.opacity)).toEqual(['1', '1', '1', String(UNCHANGED_OPACITY)]);
  });

  it('makes each row a chip, carrying both the row and the chip class', () => {
    render(<Legend year={2020} area="mission" selectedId={null} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row).toHaveClass('legend-row', 'legend-chip');
      expect(within(row).getByTestId('legend-swatch')).toHaveClass('legend-swatch');
    }
  });

  it('says which area the data covers, from the bundle', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId={null} />);
    expect(screen.getByText('Data covers the Mission so far.')).toBeInTheDocument();
    rerender(<Legend year={2020} area="sunset" selectedId={null} />);
    expect(screen.getByText('Data covers the Sunset so far.')).toBeInTheDocument();
  });

  it('has no toggle button, the card is always open', () => {
    render(<Legend year={2020} area="mission" selectedId={null} />);
    expect(toggle()).not.toBeInTheDocument();
  });

  it('keeps the card visible when another building is selected', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId={null} />);
    rerender(<Legend year={2020} area="mission" selectedId="b1" />);
    rerender(<Legend year={2020} area="mission" selectedId="b2" />);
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
    render(<Legend year={2020} area="mission" selectedId={null} />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByText('No change')).not.toBeInTheDocument();
  });

  it('expands and collapses from the button', () => {
    render(<Legend year={2020} area="mission" selectedId={null} />);
    fireEvent.click(toggle() as HTMLElement);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    expect(screen.getByText('Data covers the Mission so far.')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);

    fireEvent.click(toggle() as HTMLElement);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('keeps the year in the heading while expanded', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId={null} />);
    fireEvent.click(toggle() as HTMLElement);
    rerender(<Legend year={2023} area="mission" selectedId={null} />);
    expect(screen.getByRole('heading', { name: 'Changes in 2023' })).toBeInTheDocument();
  });

  it('collapses again when a building is selected while the card is open', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId={null} />);
    fireEvent.click(toggle() as HTMLElement);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();

    rerender(<Legend year={2020} area="mission" selectedId="b1" />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('collapses when the selection moves from one building to another, and opens again from the button', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId="b1" />);
    fireEvent.click(toggle() as HTMLElement);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();

    rerender(<Legend year={2020} area="mission" selectedId="b2" />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();

    fireEvent.click(toggle() as HTMLElement);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
  });

  it('collapses when the selection is cleared', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId="b1" />);
    fireEvent.click(toggle() as HTMLElement);
    rerender(<Legend year={2020} area="mission" selectedId={null} />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('stays open when the selected building stays the same', () => {
    const { rerender } = render(<Legend year={2020} area="mission" selectedId="b1" />);
    fireEvent.click(toggle() as HTMLElement);
    rerender(<Legend year={2020} area="mission" selectedId="b1" />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
  });

  it('opens up fully when the window grows to 640 px, and folds again when it shrinks', () => {
    render(<Legend year={2020} area="mission" selectedId={null} />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    setWidth(640);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    expect(toggle()).not.toBeInTheDocument();
    setWidth(639);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(toggle()).toBeInTheDocument();
  });
});
