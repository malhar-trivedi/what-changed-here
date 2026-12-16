import { searchAddresses, type SearchRow } from './search';

/** A search row; the neighborhood and the center do not matter to matching. */
const row = (label: string, id: string): SearchRow => [label, id, 'mission', -122.41, 37.76];

const labelsOf = (rows: readonly SearchRow[]) => rows.map(([label]) => label);

describe('searchAddresses', () => {
  describe('matching', () => {
    const index = [
      row('2534 Mission St', 'a'),
      row('3150 18th St', 'b'),
      row('1 Valencia St', 'c'),
    ];

    it('finds an address by the start of each of its words', () => {
      expect(labelsOf(searchAddresses(index, '2534 mis'))).toEqual(['2534 Mission St']);
      expect(labelsOf(searchAddresses(index, '18th st'))).toEqual(['3150 18th St']);
    });

    it('needs every query word to start some word of the label', () => {
      expect(searchAddresses(index, '2534 val')).toEqual([]);
    });

    it('matches words anywhere in the label, in any order', () => {
      expect(labelsOf(searchAddresses(index, 'mission 2534'))).toEqual(['2534 Mission St']);
      expect(labelsOf(searchAddresses(index, 'st 3150'))).toEqual(['3150 18th St']);
    });

    it('does not match the middle of a word', () => {
      expect(searchAddresses(index, 'ssion')).toEqual([]);
      expect(searchAddresses(index, '534')).toEqual([]);
    });

    it('ignores case in the query and in the label', () => {
      expect(labelsOf(searchAddresses(index, '2534 MISSION'))).toEqual(['2534 Mission St']);
      expect(labelsOf(searchAddresses([row('2534 MISSION ST San Francisco CA 94110', 'a')], '2534 mission st san'))).toEqual([
        '2534 MISSION ST San Francisco CA 94110',
      ]);
    });

    it('ignores punctuation and extra spaces, in the query and in the label', () => {
      expect(labelsOf(searchAddresses(index, '  2534,   mission-st. '))).toEqual(['2534 Mission St']);
      const punctuated = [row("100 O'Farrell St, #4", 'p'), row('77 Brannan St. (rear)', 'q')];
      expect(labelsOf(searchAddresses(punctuated, "o'farrell"))).toEqual(["100 O'Farrell St, #4"]);
      expect(labelsOf(searchAddresses(punctuated, 'o farrell 100'))).toEqual(["100 O'Farrell St, #4"]);
      expect(labelsOf(searchAddresses(punctuated, 'brannan rear'))).toEqual(['77 Brannan St. (rear)']);
    });

    it('finds no row when nothing matches', () => {
      expect(searchAddresses(index, 'zzz')).toEqual([]);
      expect(searchAddresses([], 'mission')).toEqual([]);
    });

    it('returns the rows themselves, with their id, neighborhood and center', () => {
      const rows: SearchRow[] = [['2534 Mission St', 'b-1', 'mission', -122.4192, 37.7568]];
      expect(searchAddresses(rows, 'mission')[0]).toBe(rows[0]);
    });
  });

  describe('street words', () => {
    // Registry addresses abbreviate (ST, AVE) but people type either, so each pair matches both ways.
    it.each([
      ['street', 'st'],
      ['avenue', 'ave'],
      ['boulevard', 'blvd'],
      ['road', 'rd'],
      ['drive', 'dr'],
      ['place', 'pl'],
      ['court', 'ct'],
      ['lane', 'ln'],
    ])('treats %s and %s alike', (long, short) => {
      const abbreviated = [row(`10 Grove ${short.toUpperCase()}`, 'a')];
      const spelledOut = [row(`10 Grove ${long[0]!.toUpperCase()}${long.slice(1)}`, 'b')];
      const other = row('10 Grove Alley', 'c');
      // A query with the long word finds the abbreviation, and the other way round.
      expect(labelsOf(searchAddresses([...abbreviated, other], `grove ${long}`))).toEqual([`10 Grove ${short.toUpperCase()}`]);
      expect(labelsOf(searchAddresses([...spelledOut, other], `grove ${short}`))).toEqual([
        `10 Grove ${long[0]!.toUpperCase()}${long.slice(1)}`,
      ]);
      expect(labelsOf(searchAddresses([...abbreviated, ...spelledOut], `grove ${long}`))).toHaveLength(2);
      expect(labelsOf(searchAddresses([...abbreviated, ...spelledOut], `grove ${short}`))).toHaveLength(2);
    });

    it('keeps finding the address while the long word is typed letter by letter', () => {
      const index = [row('2534 Mission St', 'a')];
      for (const typed of ['2534 mission s', '2534 mission st', '2534 mission str', '2534 mission stre', '2534 mission street']) {
        expect(labelsOf(searchAddresses(index, typed))).toEqual(['2534 Mission St']);
      }
      expect(searchAddresses(index, '2534 mission streets')).toEqual([]);
    });

    it('does not turn a long word into every abbreviation that starts the same', () => {
      // "street" is the street word, not the prefix "st" of Stevenson.
      expect(searchAddresses([row('10 Stevenson Way', 'a')], 'street')).toEqual([]);
      expect(searchAddresses([row('10 Dragon Way', 'a')], 'drive')).toEqual([]);
    });

    it('does not rewrite words that merely contain one', () => {
      expect(searchAddresses([row('5 Stonestown Galleria', 'a')], 'stonestreet')).toEqual([]);
      expect(labelsOf(searchAddresses([row('5 Laneway Alley', 'a')], 'laneway'))).toEqual(['5 Laneway Alley']);
    });

    it('lets the long and the short word both start an abbreviated word', () => {
      expect(labelsOf(searchAddresses([row('1 Market Pl', 'a')], 'market pl'))).toEqual(['1 Market Pl']);
      expect(labelsOf(searchAddresses([row('1 Market Pl', 'a')], 'market pla'))).toEqual(['1 Market Pl']);
      expect(labelsOf(searchAddresses([row('1 Market Place', 'a')], 'market pl'))).toEqual(['1 Market Place']);
    });
  });

  describe('short queries', () => {
    const index = [row('2534 Mission St', 'a'), row('1 A St', 'b')];

    it('returns nothing for an empty or blank query', () => {
      expect(searchAddresses(index, '')).toEqual([]);
      expect(searchAddresses(index, '   ')).toEqual([]);
      expect(searchAddresses(index, '\t\n')).toEqual([]);
    });

    it('returns nothing for a query shorter than 2 characters, after trimming', () => {
      expect(searchAddresses(index, 'm')).toEqual([]);
      expect(searchAddresses(index, ' 2 ')).toEqual([]);
      expect(searchAddresses(index, '  a')).toEqual([]);
    });

    it('answers from 2 characters on', () => {
      expect(labelsOf(searchAddresses(index, 'mi'))).toEqual(['2534 Mission St']);
      expect(labelsOf(searchAddresses(index, ' 25 '))).toEqual(['2534 Mission St']);
    });

    it('returns nothing for a query that is only punctuation', () => {
      expect(searchAddresses(index, '--')).toEqual([]);
      expect(searchAddresses(index, ', .')).toEqual([]);
    });
  });

  describe('order and limit', () => {
    it('puts labels that start with the query first, then orders by label ignoring case, then by id', () => {
      const index = [
        row('900 Mission St', 'g'),
        row('MISSION BAY BLVD N', 'f'),
        row('12 Mission Rock St', 'e'),
        row('mission ave', 'd'),
        row('2534 Mission St', 'c'),
        row('Mission St', 'b'),
        row('18 Mission Alley', 'a'),
      ];
      expect(labelsOf(searchAddresses(index, 'mission'))).toEqual([
        'mission ave',
        'MISSION BAY BLVD N',
        'Mission St',
        '12 Mission Rock St',
        '18 Mission Alley',
        '2534 Mission St',
        '900 Mission St',
      ]);
    });

    it('says a label starts with the query when its first words start with the query words, in order', () => {
      const index = [row('Market St 100', 'a'), row('100 Market St', 'b'), row('100 Mark Ave', 'c')];
      // "100 mark": the labels that begin with 100 and then a word starting with mark come first.
      expect(labelsOf(searchAddresses(index, '100 mark'))).toEqual(['100 Mark Ave', '100 Market St', 'Market St 100']);
      // "market": the first and the second contain it, only the first begins with it.
      expect(labelsOf(searchAddresses(index, 'market'))).toEqual(['Market St 100', '100 Market St']);
    });

    it('counts a street word spelled the other way as the start of the label too', () => {
      const index = [row('3 Grove St', 'a'), row('Grove St Annex', 'b'), row('Grove Ave', 'c')];
      expect(labelsOf(searchAddresses(index, 'grove street'))).toEqual(['Grove St Annex', '3 Grove St']);
    });

    it('lists two buildings with the same label, both, in id order', () => {
      const index = [row('1 A St', 'z-2'), row('1 A St', 'a-1'), row('1 A St', 'm-9')];
      expect(searchAddresses(index, '1 a st').map(([, id]) => id)).toEqual(['a-1', 'm-9', 'z-2']);
    });

    it('does not depend on the order of the index', () => {
      const rows = [row('2 B St', 'b'), row('1 B St', 'a'), row('B St', 'c'), row('3 B St', 'd')];
      const expected = labelsOf(searchAddresses(rows, 'b st'));
      expect(expected).toEqual(['B St', '1 B St', '2 B St', '3 B St']);
      expect(labelsOf(searchAddresses([...rows].reverse(), 'b st'))).toEqual(expected);
    });

    it('returns at most 8 rows by default, the first 8 in order', () => {
      const index = Array.from({ length: 20 }, (_, n) => row(`${100 + n} Valencia St`, `id-${String(n).padStart(2, '0')}`));
      const found = searchAddresses([...index].reverse(), 'valencia');
      expect(found).toHaveLength(8);
      expect(labelsOf(found)).toEqual(labelsOf(index.slice(0, 8)));
    });

    it('takes the limit as an argument', () => {
      const index = Array.from({ length: 20 }, (_, n) => row(`${100 + n} Valencia St`, `id-${n}`));
      expect(searchAddresses(index, 'valencia', 3)).toHaveLength(3);
      expect(searchAddresses(index, 'valencia', 50)).toHaveLength(20);
      expect(searchAddresses(index, 'valencia', 0)).toEqual([]);
    });

    it('keeps the best rows when there are far more matches than the limit', () => {
      // 5000 matches arriving in the worst order for a naive "keep the first few" scan.
      const index = Array.from({ length: 5000 }, (_, n) => row(`${5000 - n} Valencia St`, `id-${n}`));
      index.push(row('Valencia St', 'zzz'));
      const found = searchAddresses(index, 'valencia', 3);
      expect(labelsOf(found)).toEqual(['Valencia St', '1 Valencia St', '10 Valencia St']);
    });
  });
});
