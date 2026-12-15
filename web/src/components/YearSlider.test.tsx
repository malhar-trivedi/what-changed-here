import { fireEvent, render, screen } from '@testing-library/react';
import { YearSlider } from './YearSlider';

describe('YearSlider', () => {
  it('is a range input stepping one year between min and max', () => {
    render(<YearSlider year={2020} min={2014} max={2026} onChange={() => {}} />);
    const slider = screen.getByRole('slider', { name: 'Year' });
    expect(slider).toHaveAttribute('type', 'range');
    expect(slider).toHaveAttribute('min', '2014');
    expect(slider).toHaveAttribute('max', '2026');
    expect(slider).toHaveAttribute('step', '1');
    expect(slider).toHaveValue('2020');
  });

  it('respects a different range', () => {
    render(<YearSlider year={2016} min={2014} max={2018} onChange={() => {}} />);
    const slider = screen.getByRole('slider', { name: 'Year' });
    expect(slider).toHaveAttribute('min', '2014');
    expect(slider).toHaveAttribute('max', '2018');
  });

  it('shows the selected year as a large numeral', () => {
    render(<YearSlider year={2021} min={2014} max={2026} onChange={() => {}} />);
    expect(screen.getByTestId('year-numeral')).toHaveTextContent('2021');
  });

  it('calls onChange with the year as a number', () => {
    const onChange = vi.fn();
    render(<YearSlider year={2020} min={2014} max={2026} onChange={onChange} />);
    fireEvent.change(screen.getByRole('slider', { name: 'Year' }), { target: { value: '2018' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(2018);
  });
});
