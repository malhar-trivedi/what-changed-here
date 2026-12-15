import type { Tenant } from '../data/types';
import { TenantRow } from './TenantRow';

type Props = {
  /** The tenants that were not active in `year`, in file order. */
  tenants: readonly Tenant[];
  year: number;
  firstYear: number;
  lastYear: number;
  expanded: boolean;
  onToggle: () => void;
};

/** A text button that reveals the records that were not active in the year, or dates unclear. */
export function OtherRecords({ tenants, year, firstYear, lastYear, expanded, onToggle }: Props) {
  if (tenants.length === 0) return null;
  const showLabel = `Show ${tenants.length} other ${tenants.length === 1 ? 'record' : 'records'}`;
  return (
    <section className="other-records">
      <button type="button" className="other-toggle" aria-expanded={expanded} onClick={onToggle}>
        {expanded ? 'Hide other records' : showLabel}
      </button>
      {expanded && (
        <>
          <h3 className="other-heading">{`Not active in ${year}, or dates unclear`}</h3>
          <ul className="tenant-list" data-testid="other-list">
            {tenants.map((tenant, index) => (
              <TenantRow key={index} tenant={tenant} year={year} firstYear={firstYear} lastYear={lastYear} muted />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
