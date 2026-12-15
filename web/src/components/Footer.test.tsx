import { render } from '@testing-library/react';
import { Footer } from './Footer';

describe('Footer', () => {
  it('names the registry date and the Overture release', () => {
    const { container } = render(<Footer registryAsOf="2026-12-14" overtureRelease="2026-11-18.0" />);
    expect(container).toHaveTextContent('Registry as of 2026-12-14 · Overture release 2026-11-18.0');
  });
});
