import { fireEvent, render, screen } from '@testing-library/react';
import { YearSlider } from './YearSlider';

const baseProps = {
  year: 2020,
  min: 2014,
  max: 2026,
  playing: false,
  onChange: () => {},
  onTogglePlay: () => {},
};

describe('YearSlider', () => {
  it('is a range input stepping one year between min and max', () => {
    render(<YearSlider {...baseProps} />);
    const slider = screen.getByRole('slider', { name: 'Year' });
    expect(slider).toHaveAttribute('type', 'range');
    expect(slider).toHaveAttribute('min', '2014');
    expect(slider).toHaveAttribute('max', '2026');
    expect(slider).toHaveAttribute('step', '1');
    expect(slider).toHaveValue('2020');
  });

  it('respects a different range', () => {
    render(<YearSlider {...baseProps} year={2016} max={2018} />);
    const slider = screen.getByRole('slider', { name: 'Year' });
    expect(slider).toHaveAttribute('min', '2014');
    expect(slider).toHaveAttribute('max', '2018');
  });

  it('shows the selected year as a large numeral', () => {
    render(<YearSlider {...baseProps} year={2021} />);
    expect(screen.getByTestId('year-numeral')).toHaveTextContent('2021');
  });

  it('does not announce every year the numeral passes through', () => {
    render(<YearSlider {...baseProps} />);
    expect(screen.getByTestId('year-numeral')).toHaveAttribute('aria-live', 'off');
  });

  it('calls onChange with the year as a number', () => {
    const onChange = vi.fn();
    render(<YearSlider {...baseProps} onChange={onChange} />);
    fireEvent.change(screen.getByRole('slider', { name: 'Year' }), { target: { value: '2018' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(2018);
  });
});

describe('YearSlider value text', () => {
  it('gives the range the text a screen reader should say for the year', () => {
    render(<YearSlider {...baseProps} valueText="2020: 777 registered, 1101 closed" />);
    expect(screen.getByRole('slider', { name: 'Year' })).toHaveAttribute(
      'aria-valuetext',
      '2020: 777 registered, 1101 closed',
    );
  });

  it('follows the text when it changes', () => {
    const { rerender } = render(<YearSlider {...baseProps} valueText="2020: 777 registered, 1101 closed" />);
    rerender(<YearSlider {...baseProps} year={2021} valueText="2021: 5 registered, 6 closed" />);
    expect(screen.getByRole('slider', { name: 'Year' })).toHaveAttribute('aria-valuetext', '2021: 5 registered, 6 closed');
  });

  it('leaves the attribute off without it, so the plain year is read', () => {
    render(<YearSlider {...baseProps} />);
    expect(screen.getByRole('slider', { name: 'Year' })).not.toHaveAttribute('aria-valuetext');
  });
});

describe('YearSlider strip slot', () => {
  it('puts what it is given in the same column as the range, so the two line up', () => {
    render(<YearSlider {...baseProps} strip={<div data-testid="strip" />} />);
    const slider = screen.getByRole('slider', { name: 'Year' });
    expect(screen.getByTestId('strip').parentElement).toBe(slider.parentElement);
  });

  it('works without one', () => {
    render(<YearSlider {...baseProps} />);
    expect(screen.getByRole('slider', { name: 'Year' })).toBeInTheDocument();
  });
});

describe('YearSlider play button', () => {
  it('reads Play while paused', () => {
    render(<YearSlider {...baseProps} />);
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
  });

  it('reads Pause while playing', () => {
    render(<YearSlider {...baseProps} playing />);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play' })).not.toBeInTheDocument();
  });

  it('asks to toggle playback when pressed', () => {
    const onTogglePlay = vi.fn();
    render(<YearSlider {...baseProps} onTogglePlay={onTogglePlay} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(onTogglePlay).toHaveBeenCalledTimes(1);
  });

  it('is a plain button that never submits or changes the year', () => {
    const onChange = vi.fn();
    render(<YearSlider {...baseProps} onChange={onChange} />);
    const button = screen.getByRole('button', { name: 'Play' });
    expect(button).toHaveAttribute('type', 'button');
    fireEvent.click(button);
    expect(onChange).not.toHaveBeenCalled();
  });
});
