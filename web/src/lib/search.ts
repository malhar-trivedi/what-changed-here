/** One row of search.json: the building's address, its id and neighborhood, and the center to fly to. */
export type SearchRow = [label: string, id: string, nb: string, cx: number, cy: number];

/** The shortest query that is searched; one letter would match half the city. */
export const MIN_QUERY_LENGTH = 2;

/** How many rows a search returns unless asked for another number. */
const DEFAULT_LIMIT = 8;

/** Street words and the abbreviations the registry uses for them. */
const STREET_WORDS: ReadonlyArray<readonly [word: string, abbreviation: string]> = [
  ['street', 'st'],
  ['avenue', 'ave'],
  ['boulevard', 'blvd'],
  ['road', 'rd'],
  ['drive', 'dr'],
  ['place', 'pl'],
  ['court', 'ct'],
  ['lane', 'ln'],
];

/** Each street word and each abbreviation, to the other one of its pair. */
const OTHER_SPELLING = new Map<string, string>(STREET_WORDS.flatMap(([word, abbreviation]) => [
  [word, abbreviation],
  [abbreviation, word],
]));

/** The words of a text: lower case, with every run of characters other than letters and digits as the gap. */
const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');

/**
 * Whether a typed word begins the word of a label. A street word of the label also answers to its other spelling,
 * so `street` finds `St` and `st` finds `Street`. The typed word is never rewritten: `street` must not turn into
 * the prefix `st` and find Stevenson, and a half-typed `stre` must keep finding `St`.
 */
function beginsWord(typed: string, labelWord: string): boolean {
  if (labelWord.startsWith(typed)) return true;
  return OTHER_SPELLING.get(labelWord)?.startsWith(typed) ?? false;
}

/** A matching row with what the order needs. */
type Hit = { row: SearchRow; startsLabel: boolean; sortKey: string };

/** Hits that start the label first, then by label ignoring case, then by building id. */
function compareHits(a: Hit, b: Hit): number {
  if (a.startsLabel !== b.startsLabel) return a.startsLabel ? -1 : 1;
  if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? -1 : 1;
  const [, idA] = a.row;
  const [, idB] = b.row;
  if (idA === idB) return 0;
  return idA < idB ? -1 : 1;
}

/**
 * The buildings whose address matches what was typed, best first, at most `limit`. A row matches when every typed
 * word begins some word of its label, ignoring case and punctuation (`2534 mis` finds `2534 Mission St`). A label
 * that begins with the typed words comes first; then labels in alphabetical order, then building ids. A query of
 * fewer than 2 characters (after trimming) finds nothing.
 */
export function searchAddresses(index: readonly SearchRow[], query: string, limit: number = DEFAULT_LIMIT): SearchRow[] {
  const trimmed = query.trim();
  if (trimmed.length < MIN_QUERY_LENGTH || limit <= 0) return [];
  const typedWords = wordsOf(trimmed);
  if (typedWords.length === 0) return [];

  // Kept in order and never longer than `limit`, so a query that matches half the city does not sort all of it.
  const best: Hit[] = [];
  for (const row of index) {
    const [label] = row;
    const labelWords = wordsOf(label);
    if (!typedWords.every((typed) => labelWords.some((labelWord) => beginsWord(typed, labelWord)))) continue;
    const hit: Hit = {
      row,
      startsLabel: typedWords.every((typed, position) => {
        const labelWord = labelWords[position];
        return labelWord !== undefined && beginsWord(typed, labelWord);
      }),
      sortKey: label.toLowerCase(),
    };
    let position = best.length;
    while (position > 0 && compareHits(hit, best[position - 1]!) < 0) position -= 1;
    if (position >= limit) continue;
    best.splice(position, 0, hit);
    if (best.length > limit) best.pop();
  }
  return best.map(({ row }) => row);
}
