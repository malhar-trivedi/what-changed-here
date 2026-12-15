import { act, fireEvent, render, screen, within } from '@testing-library/react';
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
    const { rerender } = render(<Legend year={2020} area="mission" />);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    rerender(<Legend year={2017} area="mission" />);
    expect(screen.getByRole('heading', { name: 'Changes in 2017' })).toBeInTheDocument();
  });

  it('lists the four meanings in order', () => {
    render(<Legend year={2020} area="mission" />);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Business registered here',
      'Business closed here',
      'Both registered and closed',
      'No change',
    ]);
  });

  it('gives each meaning a swatch in the color the map uses', () => {
    render(<Legend year={2020} area="mission" />);
    const swatches = screen.getAllByRole('listitem').map((row) => within(row).getByTestId('legend-swatch'));
    expect(swatches[0]).toHaveStyle({ backgroundColor: '#2BB3A3' });
    expect(swatches[1]).toHaveStyle({ backgroundColor: '#E8663D' });
    expect(swatches[2]).toHaveStyle({ backgroundColor: '#E0A030' });
    expect(swatches[3]).toHaveStyle({ backgroundColor: '#6E8388' });
  });

  it('says which area the data covers, from the bundle', () => {
    const { rerender } = render(<Legend year={2020} area="mission" />);
    expect(screen.getByText('Data covers the Mission so far.')).toBeInTheDocument();
    rerender(<Legend year={2020} area="sunset" />);
    expect(screen.getByText('Data covers the Sunset so far.')).toBeInTheDocument();
  });

  it('has no toggle button, the card is always open', () => {
    render(<Legend year={2020} area="mission" />);
    expect(toggle()).not.toBeInTheDocument();
  });
});

describe('Legend on a phone', () => {
  beforeEach(() => {
    vi.stubGlobal('innerWidth', 390);
  });

  it('starts collapsed to a Legend button', () => {
    render(<Legend year={2020} area="mission" />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByText('No change')).not.toBeInTheDocument();
  });

  it('expands and collapses from the button', () => {
    render(<Legend year={2020} area="mission" />);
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
    const { rerender } = render(<Legend year={2020} area="mission" />);
    fireEvent.click(toggle() as HTMLElement);
    rerender(<Legend year={2023} area="mission" />);
    expect(screen.getByRole('heading', { name: 'Changes in 2023' })).toBeInTheDocument();
  });

  it('opens up fully when the window grows to 640 px, and folds again when it shrinks', () => {
    render(<Legend year={2020} area="mission" />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    setWidth(640);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    expect(toggle()).not.toBeInTheDocument();
    setWidth(639);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(toggle()).toBeInTheDocument();
  });
});
