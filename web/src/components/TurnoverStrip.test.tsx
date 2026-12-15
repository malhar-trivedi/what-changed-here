import { render, screen, within } from '@testing-library/react';
import { turnoverSummary, type TurnoverRow } from '../lib/turnover';
import { TurnoverStrip } from './TurnoverStrip';

const rows: TurnoverRow[] = [
  { year: 2014, arrivals: 10, departures: 0 },
  { year: 2015, arrivals: 5, departures: 10 },
  { year: 2016, arrivals: 0, departures: 3 },
];

describe('TurnoverStrip', () => {
  it('is one labelled picture naming the years it covers', () => {
    render(<TurnoverStrip rows={rows} year={2015} />);
    expect(screen.getByRole('img', { name: 'Registrations and closures per year, 2014 to 2016' })).toBeInTheDocument();
  });

  it('has one column per year, in order', () => {
    render(<TurnoverStrip rows={rows} year={2015} />);
    const columns = screen.getAllByTestId('turnover-col');
    expect(columns.map((column) => column.getAttribute('data-year'))).toEqual(['2014', '2015', '2016']);
  });

  it('draws arrivals up and departures down, scaled to the busiest year', () => {
    render(<TurnoverStrip rows={rows} year={2015} />);
    const [first, second, third] = screen.getAllByTestId('turnover-col');
    const heights = (column: HTMLElement) => [
      within(column).getByTestId('turnover-arrivals').style.height,
      within(column).getByTestId('turnover-departures').style.height,
    ];
    expect(heights(first as HTMLElement)).toEqual(['22px', '0px']);
    expect(heights(second as HTMLElement)).toEqual(['11px', '22px']);
    expect(heights(third as HTMLElement)).toEqual(['0px', '7px']);
  });

  it('marks only the selected year', () => {
    render(<TurnoverStrip rows={rows} year={2015} />);
    const selected = screen.getAllByTestId('turnover-col').map((column) => column.getAttribute('data-selected'));
    expect(selected).toEqual(['false', 'true', 'false']);
  });

  it('moves the mark when the year changes', () => {
    const { rerender } = render(<TurnoverStrip rows={rows} year={2015} />);
    rerender(<TurnoverStrip rows={rows} year={2016} />);
    const selected = screen.getAllByTestId('turnover-col').map((column) => column.getAttribute('data-selected'));
    expect(selected).toEqual(['false', 'false', 'true']);
  });

  it('says what each column holds when hovered', () => {
    render(<TurnoverStrip rows={rows} year={2015} />);
    expect(screen.getAllByTestId('turnover-col')[1]).toHaveAttribute('title', '2015: 5 registered, 10 closed');
  });

  it('titles every column with the same summary the slider announces', () => {
    render(<TurnoverStrip rows={rows} year={2015} />);
    const titles = screen.getAllByTestId('turnover-col').map((column) => column.getAttribute('title'));
    expect(titles).toEqual(rows.map((row) => turnoverSummary(row)));
  });

  it('places the first column on the first thumb position and the last on the last', () => {
    render(<TurnoverStrip rows={rows} year={2015} />);
    const [first, , third] = screen.getAllByTestId('turnover-col');
    expect((first as HTMLElement).style.getPropertyValue('--at')).toBe('0');
    expect((third as HTMLElement).style.getPropertyValue('--at')).toBe('1');
  });

  it('draws nothing without rows', () => {
    const { container } = render(<TurnoverStrip rows={[]} year={2015} />);
    expect(container).toBeEmptyDOMElement();
  });
});
