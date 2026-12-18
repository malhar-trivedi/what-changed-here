import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useEscapeKey } from '../lib/useEscapeKey';
import { Credits } from './Credits';

const LINE = '© Overture Maps Foundation · © OpenStreetMap contributors · DataSF';

const renderCredits = () => render(<Credits registryAsOf="2026-12-14" overtureRelease="2026-11-18.0" />);

const aboutButton = () => screen.getByRole('button', { name: 'About this data' });
const openCard = () => {
  fireEvent.click(aboutButton());
  return screen.getByRole('region', { name: 'About this data' });
};

const press = (key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  document.dispatchEvent(event);
  return event;
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Credits', () => {
  describe('the line that is always there', () => {
    it('says the three sources, in this order, with nothing else', () => {
      renderCredits();
      const line = screen.getByRole('link', { name: '© Overture Maps Foundation' }).closest('p');
      expect(line).not.toBeNull();
      expect(line?.textContent).toBe(LINE);
    });

    it.each([
      ['© Overture Maps Foundation', 'https://overturemaps.org'],
      ['© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'],
      [
        'DataSF',
        'https://data.sfgov.org/Economy-and-Community/Registered-Business-Locations-San-Francisco/g8m3-pdis',
      ],
    ])('links %s to its page, in a new tab that cannot reach back', (name, href) => {
      renderCredits();
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('href', href);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    it('shows no card to start with: the button is folded and points at nothing', () => {
      renderCredits();
      expect(aboutButton()).toHaveAttribute('aria-expanded', 'false');
      expect(aboutButton()).not.toHaveAttribute('aria-controls');
      expect(screen.queryByRole('region', { name: 'About this data' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Download the bridge file (CSV)' })).not.toBeInTheDocument();
    });

    it('is not a complementary region, which the building panel and the place card own', () => {
      renderCredits();
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });
  });

  describe('the About this data card', () => {
    it('opens on the button, which says it is expanded and points at the card', () => {
      renderCredits();
      const card = openCard();
      expect(aboutButton()).toHaveAttribute('aria-expanded', 'true');
      expect(card.id).not.toBe('');
      expect(aboutButton()).toHaveAttribute('aria-controls', card.id);
    });

    it('says what each source gave, in this order, with the dates of the data', () => {
      renderCredits();
      const card = openCard();
      expect([...card.querySelectorAll('p')].map((paragraph) => paragraph.textContent)).toEqual([
        'Business registrations: DataSF, Registered Business Locations (public domain), as of 2026-12-14.',
        'Buildings, places and addresses: Overture Maps Foundation, release 2026-11-18.0. Overture includes OpenStreetMap data, © OpenStreetMap contributors, available under the ODbL.',
        'Basemap: OpenFreeMap, © OpenMapTiles, © OpenStreetMap contributors.',
        "Registration dates are registrations, not openings. The dots show Overture's current places and ignore the year.",
        'Download the bridge file (CSV)',
        'It links each registry business id to the Overture building and place ids.',
      ]);
    });

    it('fills the dates from its props', () => {
      render(<Credits registryAsOf="2027-01-02" overtureRelease="2027-03-04.5" />);
      const card = openCard();
      expect(card).toHaveTextContent('as of 2027-01-02.');
      expect(card).toHaveTextContent('release 2027-03-04.5.');
    });

    it('offers the bridge file as a download from under the base path of the site', () => {
      renderCredits();
      const link = within(openCard()).getByRole('link', { name: 'Download the bridge file (CSV)' });
      expect(link).toHaveAttribute('href', `${import.meta.env.BASE_URL}data/bridge.csv`);
      expect(link).toHaveAttribute('download');
    });

    it('follows the configured base url, since the site is served under a sub-path', () => {
      vi.stubEnv('BASE_URL', '/atlas/');
      renderCredits();
      const link = within(openCard()).getByRole('link', { name: 'Download the bridge file (CSV)' });
      expect(link).toHaveAttribute('href', '/atlas/data/bridge.csv');
    });

    it('closes on the button again', () => {
      renderCredits();
      openCard();
      fireEvent.click(aboutButton());
      expect(screen.queryByRole('region', { name: 'About this data' })).not.toBeInTheDocument();
      expect(aboutButton()).toHaveAttribute('aria-expanded', 'false');
      expect(aboutButton()).not.toHaveAttribute('aria-controls');
    });

    it('closes on Escape and gives the focus back to the button', () => {
      renderCredits();
      const card = openCard();
      const download = within(card).getByRole('link', { name: 'Download the bridge file (CSV)' });
      download.focus();
      expect(download).toHaveFocus();
      act(() => {
        press('Escape');
      });
      expect(screen.queryByRole('region', { name: 'About this data' })).not.toBeInTheDocument();
      expect(aboutButton()).toHaveAttribute('aria-expanded', 'false');
      expect(aboutButton()).toHaveFocus();
    });

    it('ignores other keys', () => {
      renderCredits();
      openCard();
      act(() => {
        press('Enter');
        press('a');
      });
      expect(screen.getByRole('region', { name: 'About this data' })).toBeInTheDocument();
    });

    it('leaves the focus alone on Escape while it is folded', () => {
      render(
        <>
          <button type="button">elsewhere</button>
          <Credits registryAsOf="2026-12-14" overtureRelease="2026-11-18.0" />
        </>,
      );
      screen.getByRole('button', { name: 'elsewhere' }).focus();
      act(() => {
        press('Escape');
      });
      expect(screen.getByRole('button', { name: 'elsewhere' })).toHaveFocus();
    });

    it('closes on a press outside, and keeps the focus where the press put it', () => {
      render(
        <>
          <button type="button">elsewhere</button>
          <Credits registryAsOf="2026-12-14" overtureRelease="2026-11-18.0" />
        </>,
      );
      openCard();
      const elsewhere = screen.getByRole('button', { name: 'elsewhere' });
      elsewhere.focus();
      fireEvent.pointerDown(elsewhere);
      expect(screen.queryByRole('region', { name: 'About this data' })).not.toBeInTheDocument();
      expect(aboutButton()).toHaveAttribute('aria-expanded', 'false');
      expect(elsewhere).toHaveFocus();
    });

    it('closes on a press on the bare page, such as the map', () => {
      renderCredits();
      openCard();
      fireEvent.pointerDown(document.body);
      expect(screen.queryByRole('region', { name: 'About this data' })).not.toBeInTheDocument();
    });

    it('stays open for a press inside the card and on the line, so a link can be followed', () => {
      renderCredits();
      const card = openCard();
      fireEvent.pointerDown(within(card).getByRole('link', { name: 'Download the bridge file (CSV)' }));
      fireEvent.pointerDown(card);
      fireEvent.pointerDown(screen.getByRole('link', { name: 'DataSF' }));
      expect(screen.getByRole('region', { name: 'About this data' })).toBeInTheDocument();
    });

    it('takes the Escape that closes it, so a panel that closes on Escape stays open until the next one', () => {
      const elsewhere = vi.fn();
      function Panel() {
        useEscapeKey(elsewhere);
        return null;
      }
      render(
        <>
          <Panel />
          <Credits registryAsOf="2026-12-14" overtureRelease="2026-11-18.0" />
        </>,
      );
      openCard();
      let event!: KeyboardEvent;
      act(() => {
        event = press('Escape');
      });
      expect(event.defaultPrevented).toBe(true);
      expect(elsewhere).not.toHaveBeenCalled();
      act(() => {
        event = press('Escape');
      });
      expect(event.defaultPrevented).toBe(false);
      expect(elsewhere).toHaveBeenCalledTimes(1);
    });
  });
});
