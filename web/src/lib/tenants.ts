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
