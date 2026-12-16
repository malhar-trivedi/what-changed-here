import { fireEvent, render, screen } from '@testing-library/react';
import { StorefrontToggle } from './StorefrontToggle';

const getSwitch = () => screen.getByRole('switch', { name: 'Storefront businesses only' });

describe('StorefrontToggle', () => {
  it('is a switch labelled Storefront businesses only', () => {
    render(<StorefrontToggle checked onChange={() => {}} />);
    expect(getSwitch()).toHaveAttribute('type', 'button');
  });

  it('reports whether it is on through aria-checked', () => {
    const { rerender } = render(<StorefrontToggle checked onChange={() => {}} />);
    expect(getSwitch()).toHaveAttribute('aria-checked', 'true');
    rerender(<StorefrontToggle checked={false} onChange={() => {}} />);
    expect(getSwitch()).toHaveAttribute('aria-checked', 'false');
  });

  it('asks for the opposite value when clicked, and changes nothing by itself', () => {
    const onChange = vi.fn();
    const { rerender } = render(<StorefrontToggle checked onChange={onChange} />);
    fireEvent.click(getSwitch());
    expect(onChange).toHaveBeenLastCalledWith(false);
    expect(getSwitch()).toHaveAttribute('aria-checked', 'true');

    rerender(<StorefrontToggle checked={false} onChange={onChange} />);
    fireEvent.click(getSwitch());
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('says what it hides, and the switch is described by it', () => {
    render(<StorefrontToggle checked onChange={() => {}} />);
    const hint = screen.getByText('Hides landlords, unit-level and building-name registrations.');
    expect(hint).toBeInTheDocument();
    expect(getSwitch()).toHaveAccessibleDescription('Hides landlords, unit-level and building-name registrations.');
  });
});
