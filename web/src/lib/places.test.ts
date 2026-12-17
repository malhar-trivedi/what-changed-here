import {
  PLACE_GROUPS,
  formatPhone,
  phoneHref,
  placeFeatures,
  websiteHref,
  websiteLabel,
  type PlaceRow,
} from './places';

const row = (lon: number, lat: number, group: number, name: string): PlaceRow => [
  lon,
  lat,
  group,
  name,
  null,
  null,
  null,
  null,
];

describe('PLACE_GROUPS', () => {
  it('lists the five groups of the contract in order, with their colors', () => {
    expect(PLACE_GROUPS).toEqual([
      { id: 0, label: 'Food & Drink', color: '#EE6C2B' },
      { id: 1, label: 'Shopping', color: '#2F7BE0' },
      { id: 2, label: 'Arts & Sights', color: '#6A4FD4' },
      { id: 3, label: 'Parks & Recreation', color: '#1FA971' },
      { id: 4, label: 'Everything else', color: '#6E8388' },
    ]);
  });

  it('has the id of each group at its own position, so a row can index the table by its group', () => {
    PLACE_GROUPS.forEach((group, index) => expect(group.id).toBe(index));
  });
});

describe('placeFeatures', () => {
  const rows: PlaceRow[] = [
    row(-122.42, 37.76, 0, 'Cafe'),
    row(-122.41, 37.77, 1, 'Shop'),
    row(-122.4, 37.75, 0, 'Bar'),
    row(-122.39, 37.74, 3, 'Park'),
  ];

  it('makes one point per row, with the row index and the group as its only properties', () => {
    expect(placeFeatures(rows, null)).toEqual({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-122.42, 37.76] }, properties: { i: 0, g: 0 } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-122.41, 37.77] }, properties: { i: 1, g: 1 } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-122.4, 37.75] }, properties: { i: 2, g: 0 } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-122.39, 37.74] }, properties: { i: 3, g: 3 } },
      ],
    });
  });

  it('keeps only the rows of one group, each with its index in the whole list', () => {
    const food = placeFeatures(rows, 0);
    expect(food.features.map(({ properties }) => properties)).toEqual([
      { i: 0, g: 0 },
      { i: 2, g: 0 },
    ]);
    expect(placeFeatures(rows, 3).features.map(({ properties }) => properties.i)).toEqual([3]);
  });

  it('has no features for a group with no places, or for a group that does not exist', () => {
    expect(placeFeatures(rows, 2).features).toEqual([]);
    expect(placeFeatures(rows, 9).features).toEqual([]);
  });

  it('has no features for no rows', () => {
    expect(placeFeatures([], null)).toEqual({ type: 'FeatureCollection', features: [] });
    expect(placeFeatures([], 1)).toEqual({ type: 'FeatureCollection', features: [] });
  });

  it('carries no text of the place: the card reads it from the row', () => {
    const full: PlaceRow = [-122.4, 37.7, 0, 'Name', 'Cafe', '1 A St, San Francisco', '+14150000000', 'x.com'];
    const [feature] = placeFeatures([full], null).features;
    expect(Object.keys(feature?.properties ?? {}).sort()).toEqual(['g', 'i']);
  });
});

describe('formatPhone', () => {
  it('writes a US number in E.164 as (415) 624-7559', () => {
    expect(formatPhone('+14156247559')).toBe('(415) 624-7559');
  });

  it.each([
    ['a non-US number', '+442071234567'],
    ['a number with no plus', '4156247559'],
    ['a US number that is too short', '+1415624755'],
    ['a US number that is too long', '+141562475590'],
    ['text', 'call us'],
    ['an empty string', ''],
    ['a number already formatted', '(415) 624-7559'],
    ['a number with an extension', '+1 415 624 7559 ext 12'],
    ['a number with digits glued on by an extension', '+14156247559;ext=12'],
  ])('returns %s as it is', (_what, raw) => {
    expect(formatPhone(raw)).toBe(raw);
  });
});

describe('phoneHref', () => {
  it('is tel: with the leading plus and the digits', () => {
    expect(phoneHref('+14156247559')).toBe('tel:+14156247559');
    expect(phoneHref('+44 20 7123 4567')).toBe('tel:+442071234567');
  });

  it('keeps only the digits of a number with no plus', () => {
    expect(phoneHref('(415) 624-7559')).toBe('tel:4156247559');
  });

  it('keeps nothing but a plus and digits, whatever else the text holds', () => {
    expect(phoneHref('415"><script>alert(1)</script>')).toBe('tel:4151');
    expect(phoneHref('tel:+1415 ext. 9')).toBe('tel:1415');
  });

  it.each([
    ['ext', '+1 415 624 7559 ext 12'],
    ['EXT.', '+1 415 624 7559 EXT. 12'],
    ['x', '+14156247559 x12'],
    ['X', '+14156247559X12'],
    ['a semicolon', '+14156247559;12'],
    ['a semicolon with ext=', '+14156247559;ext=12'],
  ])('does not glue extension digits into the number: it cuts the text at %s', (_what, raw) => {
    expect(phoneHref(raw)).toBe('tel:+14156247559');
  });

  it('is null when nothing but an extension has digits', () => {
    expect(phoneHref('ext 12')).toBeNull();
    expect(phoneHref('x12')).toBeNull();
  });

  it('keeps at most 15 digits, the longest an international number can be', () => {
    expect(phoneHref('+1234567890123456789')).toBe('tel:+123456789012345');
    expect(phoneHref('+123456789012345')).toBe('tel:+123456789012345');
  });

  it('is null when there are no digits', () => {
    expect(phoneHref('')).toBeNull();
    expect(phoneHref('+')).toBeNull();
    expect(phoneHref('call us')).toBeNull();
  });
});

describe('websiteHref', () => {
  it('keeps an https address', () => {
    expect(websiteHref('https://x.com')).toBe('https://x.com/');
    expect(websiteHref('https://www.x.com/menu?a=1#top')).toBe('https://www.x.com/menu?a=1#top');
  });

  it('adds https:// when there is no scheme', () => {
    expect(websiteHref('x.com/a')).toBe('https://x.com/a');
    expect(websiteHref('www.x.com')).toBe('https://www.x.com/');
  });

  it('adds https:// to an address with a port, which is not a scheme', () => {
    expect(websiteHref('x.com:8080/a')).toBe('https://x.com:8080/a');
  });

  it('accepts a scheme in any case, and http', () => {
    expect(websiteHref('HTTP://X.COM')).toBe('http://x.com/');
    expect(websiteHref('http://x.com')).toBe('http://x.com/');
  });

  it('ignores the spaces around an address', () => {
    expect(websiteHref('  x.com  ')).toBe('https://x.com/');
  });

  it.each([
    ['javascript:alert(1)'],
    ['JaVaScRiPt:alert(1)'],
    ['java\nscript:alert(1)'],
    ['data:text/html,x'],
    ['ftp://x'],
    ['file:///etc/passwd'],
    ['mailto:a@x.com'],
    ['vbscript:x'],
  ])('is null for the scheme of %j, which is not a web address', (raw) => {
    expect(websiteHref(raw)).toBeNull();
  });

  it.each([[''], ['   '], ['not a url'], ['none'], ['N/A'], ['https://'], ['http://x y.com']])(
    'is null for %j, which is not an address',
    (raw) => {
      expect(websiteHref(raw)).toBeNull();
    },
  );

  it('is null for an address that carries a user name or a password, which hides where it goes', () => {
    expect(websiteHref('https://google.com@evil.example')).toBeNull();
    expect(websiteHref('https://user:pass@x.com')).toBeNull();
  });
});

describe('websiteLabel', () => {
  it('is the host without www.', () => {
    expect(websiteLabel('https://www.example.com/menu')).toBe('example.com');
    expect(websiteLabel('x.com/a')).toBe('x.com');
    expect(websiteLabel('HTTP://WWW.X.COM')).toBe('x.com');
  });

  it('keeps a port and any subdomain other than a leading www', () => {
    expect(websiteLabel('https://shop.x.com:8080/a')).toBe('shop.x.com:8080');
    expect(websiteLabel('https://sub.www.x.com')).toBe('sub.www.x.com');
  });

  it('is the text itself, trimmed, when it is not a web address', () => {
    expect(websiteLabel('  not a url ')).toBe('not a url');
    expect(websiteLabel('javascript:alert(1)')).toBe('javascript:alert(1)');
  });
});
