import type { Feature, FeatureCollection, Point } from 'geojson';

// The Overture places of places.json (docs/bundle-contract.md, "places.json"): rows, their groups and the text
// the details card shows for them.

/** The five groups of the contract, in order: a row's `group` is the index of its entry. The colors are fixed by the plan. */
export const PLACE_GROUPS: readonly { id: 0 | 1 | 2 | 3 | 4; label: string; color: string }[] = [
  { id: 0, label: 'Food & Drink', color: '#EE6C2B' },
  { id: 1, label: 'Shopping', color: '#2F7BE0' },
  { id: 2, label: 'Arts & Sights', color: '#6A4FD4' },
  { id: 3, label: 'Parks & Recreation', color: '#1FA971' },
  { id: 4, label: 'Everything else', color: '#6E8388' },
];

/** One row of places.json. A row's index in the file is the place's identity in the app. */
export type PlaceRow = [
  lon: number,
  lat: number,
  group: number,
  name: string,
  category: string | null,
  address: string | null,
  phone: string | null,
  website: string | null,
];

/** What the map reports for a place: its row index and where it is, enough to open its card. */
export type PlaceSelection = { i: number; cx: number; cy: number };

/** What a point of the places source carries: the row index `i` and the group `g`. The card text stays in the row. */
export type PlaceProperties = { i: number; g: number };

/** One point per row, or only the rows of `group` (null keeps all). `i` is the index in `rows`, filtered or not. */
export function placeFeatures(
  rows: readonly PlaceRow[],
  group: number | null,
): FeatureCollection<Point, PlaceProperties> {
  const features: Feature<Point, PlaceProperties>[] = [];
  rows.forEach(([lon, lat, g], i) => {
    if (group === null || g === group) {
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { i, g } });
    }
  });
  return { type: 'FeatureCollection', features };
}

/**
 * The rows that sit on the same point, found once for a list of rows: the key is `` `${lon},${lat}` `` and the value the
 * indices of the rows at that point, in ascending order. places.json rounds coordinates to 6 decimals, so equal text
 * is the same point. Overture puts many businesses of one building on one point, and the map draws them on one pixel.
 */
export function placeStacks(rows: readonly PlaceRow[]): Map<string, number[]> {
  const stacks = new Map<string, number[]>();
  rows.forEach(([lon, lat], i) => {
    const key = `${lon},${lat}`;
    const stack = stacks.get(key);
    if (stack) stack.push(i);
    else stacks.set(key, [i]);
  });
  return stacks;
}

/**
 * The indices of the rows at the point of row `index`, in ascending order, keeping only the rows of `group` when it is
 * not null. It holds `index` itself whenever the group of that row is shown; a row whose group is filtered out gets
 * the other rows of the group at its point, without itself (and none for an `index` that is not a row). The array is
 * the caller's own.
 */
export function stackOf(
  stacks: ReadonlyMap<string, readonly number[]>,
  rows: readonly PlaceRow[],
  index: number,
  group: number | null,
): number[] {
  const row = rows[index];
  if (!row) return [];
  const stack = stacks.get(`${row[0]},${row[1]}`) ?? [index];
  return group === null ? [...stack] : stack.filter((i) => rows[i]?.[2] === group);
}

/** `+14156247559` as `(415) 624-7559`. Any other text, such as a number outside the US, comes back as it is. */
export function formatPhone(raw: string): string {
  const match = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(raw);
  return match ? `(${match[1]}) ${match[2]}-${match[3]}` : raw;
}

/** The most digits an international number has (E.164). */
const MAX_PHONE_DIGITS = 15;

/** Where an extension starts: `ext`, `x` or `;`, in any case. */
const EXTENSION = /ext|x|;/i;

/**
 * `tel:` with the leading `+` and the digits of the number, and nothing else; null when it has no digit. The text is cut
 * where an extension starts (`ext`, `x` or `;`), so its digits are not glued onto the number, and at most 15 digits are
 * kept.
 */
export function phoneHref(raw: string): string | null {
  const number = raw.split(EXTENSION)[0] ?? '';
  const digits = number.replace(/\D/g, '').slice(0, MAX_PHONE_DIGITS);
  if (digits === '') return null;
  return `tel:${number.trim().startsWith('+') ? '+' : ''}${digits}`;
}

/** A scheme such as `https:` or `javascript:`; `x.com:8080/a` is an address with a port, not a scheme. */
const SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i;

/** A host with at least two labels, so that plain text such as `none` or `N/A` is not taken for an address. */
const DOTTED_HOST = /^[^.\s]+(?:\.[^.\s]+)+$/;

/** The web address a website field holds, or null when it holds anything else. */
function parseWebsite(raw: string): URL | null {
  const text = raw.trim();
  if (text === '') return null;
  let url: URL;
  try {
    url = new URL(SCHEME.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  // `https://google.com@evil.example` goes to evil.example, which the text does not say.
  if (url.username !== '' || url.password !== '') return null;
  if (!DOTTED_HOST.test(url.hostname.replace(/\.$/, ''))) return null;
  return url;
}

/**
 * The link for a website field: an `http:` or `https:` address, with `https://` added when it has no scheme. Null for
 * any other scheme (`javascript:`, `data:`, `ftp:`), for text that is not an address, and for an empty value. The
 * address comes back as the URL parser writes it, so what was checked is what the link holds.
 */
export function websiteHref(raw: string): string | null {
  return parseWebsite(raw)?.href ?? null;
}

/** The host of a website without a leading `www.`, to show as the link text; the text itself when it is not an address. */
export function websiteLabel(raw: string): string {
  const url = parseWebsite(raw);
  return url ? url.host.replace(/^www\./, '') : raw.trim();
}
