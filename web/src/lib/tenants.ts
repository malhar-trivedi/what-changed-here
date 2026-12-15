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

/** The first tenant address that is not blank, or null when there is none. */
export function buildingAddress(tenants: readonly Tenant[]): string | null {
  for (const { address } of tenants) {
    const trimmed = address.trim();
    if (trimmed !== '') return trimmed;
  }
  return null;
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
