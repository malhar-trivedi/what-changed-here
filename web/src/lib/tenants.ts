import type { Tenant } from '../data/types';

/** One line describing when a tenant was registered at the building. */
export function tenantYearsText(tenant: Tenant): string {
  const { status, start, end } = tenant;
  switch (status) {
    case 'open':
      return start === null ? 'registered, year unknown' : `registered since ${start}`;
    case 'closed':
      return `${start ?? 'start unknown'} to ${end ?? 'end unknown'}`;
    case 'closed_unknown':
      return start === null ? 'registered, year unknown' : `registered ${start}, closed, date unknown`;
  }
}

/** The muted line under a tenant name: `<type> · <years text>`, or just the years text when there is no type. */
export function tenantDetailLine(tenant: Tenant): string {
  const years = tenantYearsText(tenant);
  return tenant.type === null ? years : `${tenant.type} · ${years}`;
}

/** `#` or one of these as a whole word: the address names a unit inside the building, not the building. */
const UNIT_MARKER = /#|\b(?:apt|unit|ste|suite|fl|floor|rm|room)\b/i;

/**
 * The one address that heads a building: among the tenants' non-blank addresses, the shortest one without a unit
 * marker, or the shortest of all when every address has one. Of equal length the first wins. Null when no tenant
 * has an address. Pass every tenant of the building, so the heading does not change with the storefront filter.
 */
export function buildingAddress(tenants: readonly Tenant[]): string | null {
  const addresses = tenants.map(({ address }) => address.trim()).filter((address) => address !== '');
  const shortest = (list: readonly string[]): string | null =>
    list.reduce<string | null>((best, address) => (best === null || address.length < best.length ? address : best), null);
  return shortest(addresses.filter((address) => !UNIT_MARKER.test(address))) ?? shortest(addresses);
}

/** How a tenant relates to one selected year. */
export type TenantActivity = {
  /** Registered at the building in that year: arrived, left, or in place the whole year. */
  active: boolean;
  /** The registry start year is that year. */
  isNew: boolean;
  /** The registry end year is that year. */
  isClosed: boolean;
};

/**
 * Whether a tenant was active in `year`, with the New and Closed flags. The flags use the same
 * `start === year` and `end === year` rules as the building year codes on the map, and
 * administratively closed rows (dates unclear) are never active and never flagged.
 */
export function tenantActivity(tenant: Tenant, year: number): TenantActivity {
  if (tenant.status === 'closed_unknown') return { active: false, isNew: false, isClosed: false };
  const { start, end } = tenant;
  const isNew = start === year;
  const isClosed = end !== null && end === year;
  const inPlace = start !== null && start < year && (end === null || end > year);
  return { active: isNew || isClosed || inPlace, isNew, isClosed };
}

export type ActiveTenant = { tenant: Tenant; isNew: boolean; isClosed: boolean };

/**
 * Splits a building's tenants for `year`: those active that year, rows with a New or Closed flag
 * first and the rest after, and everyone else. Each part keeps the order of the input.
 */
export function splitTenantsByYear(
  tenants: readonly Tenant[],
  year: number,
): { active: ActiveTenant[]; others: Tenant[] } {
  const flagged: ActiveTenant[] = [];
  const steady: ActiveTenant[] = [];
  const others: Tenant[] = [];
  for (const tenant of tenants) {
    const { active, isNew, isClosed } = tenantActivity(tenant, year);
    if (!active) others.push(tenant);
    else if (isNew || isClosed) flagged.push({ tenant, isNew, isClosed });
    else steady.push({ tenant, isNew, isClosed });
  }
  return { active: [...flagged, ...steady], others };
}

/**
 * A business that was already here when the data starts: open, and registered before `firstYear`.
 * Its registration date is real but older than the data can say anything else about.
 */
export function isSurvivor(tenant: Tenant, firstYear: number): boolean {
  return tenant.status === 'open' && tenant.start !== null && tenant.start < firstYear;
}

/** The years a tenant's bar covers, clipped to the years the app shows. */
export type TenantSpan = {
  from: number;
  to: number;
  /** Registered before the first year the app shows, so the bar's left end is cut off. */
  clippedStart: boolean;
  /** Still open, so the bar runs on to the last year. */
  openEnd: boolean;
};

/**
 * The years a tenant was registered, for the bar under its row. Null when the dates cannot draw a bar:
 * administratively closed rows, a missing start, a closed row with no end, an end before the start,
 * or a span that lies wholly outside the years shown.
 */
export function tenantSpan(tenant: Tenant, firstYear: number, lastYear: number): TenantSpan | null {
  const { status, start, end } = tenant;
  if (status === 'closed_unknown' || start === null) return null;
  const openEnd = status === 'open';
  if (!openEnd && end === null) return null;
  if (end !== null && end < start) return null;
  const to = openEnd || end === null ? lastYear : Math.min(end, lastYear);
  const from = Math.max(start, firstYear);
  if (from > to) return null;
  return { from, to, clippedStart: start < firstYear, openEnd };
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Position and width of a span as percentages of the years strip, one equal cell per year. */
export function spanPercent(
  span: Pick<TenantSpan, 'from' | 'to'>,
  firstYear: number,
  lastYear: number,
): { left: number; width: number } {
  const cells = lastYear - firstYear + 1;
  return {
    left: round2(((span.from - firstYear) / cells) * 100),
    width: round2(((span.to - span.from + 1) / cells) * 100),
  };
}

/** Where the selected year's mark sits on the years strip: the middle of that year's cell. */
export function yearMarkPercent(year: number, firstYear: number, lastYear: number): number {
  return round2(((year - firstYear + 0.5) / (lastYear - firstYear + 1)) * 100);
}
