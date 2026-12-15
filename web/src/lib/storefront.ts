import type { Tenant } from '../data/types';
import { storefrontYearProperty, yearProperty } from './years';

/** Whether a registration looks like a real storefront. A tenant without the field (older data) counts as one. */
export function isStorefront(tenant: Tenant): boolean {
  return tenant.storefront !== false;
}

/** The tenants to show: everyone when the filter is off, only the storefronts when it is on, in the same order. */
export function visibleTenants(tenants: readonly Tenant[], storefrontOnly: boolean): readonly Tenant[] {
  return storefrontOnly ? tenants.filter(isStorefront) : tenants;
}

/** How many of the tenants the storefront filter would hide. */
export function hiddenCount(tenants: readonly Tenant[]): number {
  return tenants.filter((tenant) => !isStorefront(tenant)).length;
}

/** Name of the building property the map reads the year code from: `s<year>` for storefronts only, else `y<year>`. */
export function yearCodeProperty(year: number, storefrontOnly: boolean): `s${number}` | `y${number}` {
  return storefrontOnly ? storefrontYearProperty(year) : yearProperty(year);
}

/**
 * Whether to note that Overture lists the tenant's place as permanently closed while the registry still has the
 * business open. A registration that is already closed has nothing to warn about.
 */
export function placeWarning(tenant: Tenant): boolean {
  return tenant.status === 'open' && tenant.place_status === 'permanently_closed';
}
