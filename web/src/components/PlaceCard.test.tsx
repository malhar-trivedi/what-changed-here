import { fireEvent, render, screen, within } from '@testing-library/react';
import type { PlaceRow } from '../lib/places';
import { PlaceCard } from './PlaceCard';

const full: PlaceRow = [
  -122.4192,
  37.7568,
  0,
  'Foreign Cinema',
  'French Restaurant',
  '2534 Mission St, San Francisco',
  '+14156247559',
  'https://www.foreigncinema.com/menu?x=1',
];

/** A row with some of its fields replaced: [lon, lat, group, name, category, address, phone, website]. */
const rowWith = (changes: Partial<Record<'group' | 'name' | 'category' | 'address' | 'phone' | 'website', number | string | null>>): PlaceRow => {
  const next = [...full] as PlaceRow;
  if ('group' in changes) next[2] = changes.group as number;
  if ('name' in changes) next[3] = changes.name as string;
  if ('category' in changes) next[4] = changes.category as string | null;
  if ('address' in changes) next[5] = changes.address as string | null;
  if ('phone' in changes) next[6] = changes.phone as string | null;
  if ('website' in changes) next[7] = changes.website as string | null;
  return next;
};

const bare = rowWith({ category: null, address: null, phone: null, website: null });

const renderCard = (row: PlaceRow = full, onClose: () => void = () => {}) =>
  render(<PlaceCard row={row} release="2026-11-18.0" onClose={onClose} />);

describe('PlaceCard', () => {
  it('is a complementary region about the place, with the name as its heading', () => {
    renderCard();
    expect(screen.getByRole('complementary', { name: 'Place details' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Foreign Cinema' })).toBeInTheDocument();
  });

  describe('with every field', () => {
    it('shows the group with its color dot, the category, the address, the phone and the website', () => {
      renderCard();
      const card = screen.getByRole('complementary', { name: 'Place details' });
      expect(within(card).getByText('Food & Drink')).toBeInTheDocument();
      expect(card.querySelector('.place-dot')).toHaveAttribute('data-group', '0');
      expect(within(card).getByText('French Restaurant')).toBeInTheDocument();
      expect(within(card).getByText('2534 Mission St, San Francisco')).toBeInTheDocument();
      expect(within(card).getByRole('link', { name: '(415) 624-7559' })).toBeInTheDocument();
      expect(within(card).getByRole('link', { name: 'foreigncinema.com' })).toBeInTheDocument();
    });

    it('shows the full label of the place’s group and the dot of that group', () => {
      renderCard(rowWith({ group: 3 }));
      expect(screen.getByText('Parks & Recreation')).toBeInTheDocument();
      expect(document.querySelector('.place-dot')).toHaveAttribute('data-group', '3');
      expect(screen.queryByText('Food & Drink')).not.toBeInTheDocument();
    });

    it('links the phone as tel: with the plus and the digits, and shows it formatted', () => {
      renderCard();
      const link = screen.getByRole('link', { name: '(415) 624-7559' });
      expect(link).toHaveAttribute('href', 'tel:+14156247559');
      expect(link).not.toHaveAttribute('target');
    });

    it('links the website in a new tab, safely, and shows only its host as the text', () => {
      renderCard();
      const link = screen.getByRole('link', { name: 'foreigncinema.com' });
      expect(link).toHaveAttribute('href', 'https://www.foreigncinema.com/menu?x=1');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    it('names the source of the data and says it is for today, with the release', () => {
      renderCard();
      expect(screen.getByText('From Overture Maps, release 2026-11-18.0. Shown for today, not for the selected year.')).toBeInTheDocument();
    });
  });

  describe('a missing field', () => {
    it('is omitted, with no empty line: a place with a name only has a group, a heading and the source line', () => {
      renderCard(bare);
      const card = screen.getByRole('complementary', { name: 'Place details' });
      expect(within(card).queryByRole('link')).not.toBeInTheDocument();
      expect(card.querySelectorAll('p')).toHaveLength(2);
      for (const paragraph of card.querySelectorAll('p')) expect(paragraph.textContent?.trim()).not.toBe('');
      expect(within(card).getByText('Food & Drink')).toBeInTheDocument();
    });

    it('omits the category but keeps the group', () => {
      renderCard(rowWith({ category: null }));
      expect(screen.queryByText('French Restaurant')).not.toBeInTheDocument();
      expect(screen.getByText('Food & Drink')).toBeInTheDocument();
      expect(screen.getByText('2534 Mission St, San Francisco')).toBeInTheDocument();
    });

    it('omits the address', () => {
      renderCard(rowWith({ address: null }));
      expect(screen.queryByText('2534 Mission St, San Francisco')).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: '(415) 624-7559' })).toBeInTheDocument();
    });

    it('omits the phone', () => {
      renderCard(rowWith({ phone: null }));
      expect(screen.queryByRole('link', { name: /624/ })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'foreigncinema.com' })).toBeInTheDocument();
    });

    it('omits the website', () => {
      renderCard(rowWith({ website: null }));
      expect(screen.queryByRole('link', { name: /foreigncinema/ })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: '(415) 624-7559' })).toBeInTheDocument();
    });

    it('treats blank text as missing', () => {
      renderCard(rowWith({ category: '  ', address: '', phone: ' ', website: '   ' }));
      const card = screen.getByRole('complementary', { name: 'Place details' });
      expect(within(card).queryByRole('link')).not.toBeInTheDocument();
      expect(card.querySelectorAll('p')).toHaveLength(2);
    });
  });

  describe('text from the data', () => {
    it('shows a website that is not a web address as plain text, never as a link', () => {
      renderCard(rowWith({ website: 'javascript:alert(1)' }));
      expect(screen.getByText('javascript:alert(1)')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /alert/ })).not.toBeInTheDocument();
      expect(document.querySelector('a[href^="javascript"]')).toBeNull();
    });

    it.each([['data:text/html,x'], ['ftp://files.example.com'], ['none'], ['N/A']])('shows %s as plain text', (website) => {
      renderCard(rowWith({ website }));
      expect(screen.getByText(website)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: new RegExp(website.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })).not.toBeInTheDocument();
    });

    it('adds https:// to a website with no scheme, and shows its host', () => {
      renderCard(rowWith({ website: 'x.com/a' }));
      const link = screen.getByRole('link', { name: 'x.com' });
      expect(link).toHaveAttribute('href', 'https://x.com/a');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    it('shows a phone with no digits as plain text, and a phone outside the US as it is, linked', () => {
      const { unmount } = renderCard(rowWith({ phone: 'call us' }));
      expect(screen.getByText('call us')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'call us' })).not.toBeInTheDocument();
      unmount();
      renderCard(rowWith({ phone: '+442071234567' }));
      const link = screen.getByRole('link', { name: '+442071234567' });
      expect(link).toHaveAttribute('href', 'tel:+442071234567');
    });

    it('does not glue the digits of an extension into the number it dials', () => {
      renderCard(rowWith({ phone: '+1 415 624 7559 ext 12' }));
      expect(screen.getByRole('link', { name: '+1 415 624 7559 ext 12' })).toHaveAttribute('href', 'tel:+14156247559');
    });

    it('renders HTML in the name, the category and the address as text', () => {
      renderCard(rowWith({ name: '<img src=x onerror=alert(1)> Cafe', category: '<b>Bold</b>', address: '1 "Quote" St <script>x</script>' }));
      expect(screen.getByRole('heading', { name: '<img src=x onerror=alert(1)> Cafe' })).toBeInTheDocument();
      expect(screen.getByText('<b>Bold</b>')).toBeInTheDocument();
      expect(screen.getByText('1 "Quote" St <script>x</script>')).toBeInTheDocument();
      expect(document.querySelector('img, script, b')).toBeNull();
    });

    it('gives every link a rel of noopener noreferrer that opens another page', () => {
      renderCard(rowWith({ website: 'HTTP://X.COM' }));
      for (const link of document.querySelectorAll('a[target="_blank"]')) expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(screen.getByRole('link', { name: 'x.com' })).toHaveAttribute('target', '_blank');
    });
  });

  describe('closing', () => {
    it('calls onClose from the × button', () => {
      const onClose = vi.fn();
      renderCard(full, onClose);
      const button = screen.getByRole('button', { name: 'Close' });
      expect(button).toHaveTextContent('×');
      fireEvent.click(button);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose from Escape, for as long as it is shown', () => {
      const onClose = vi.fn();
      const { unmount } = renderCard(full, onClose);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
      unmount();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('ignores other keys', () => {
      const onClose = vi.fn();
      renderCard(full, onClose);
      fireEvent.keyDown(document, { key: 'Enter' });
      expect(onClose).not.toHaveBeenCalled();
    });
  });
});
