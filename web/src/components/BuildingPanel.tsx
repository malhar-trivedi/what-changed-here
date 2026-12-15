import { useMemo } from 'react';
import type { Tenant } from '../data/types';
import { buildingAddress, splitTenantsByYear } from '../lib/tenants';
import { useResettingToggle } from '../lib/useResettingToggle';
import { OtherRecords } from './OtherRecords';
import { TenantRow } from './TenantRow';

type Props = {
  tenants: readonly Tenant[];
  /** The year selected on the slider. */
  year: number;
  onClose: () => void;
};

export function BuildingPanel({ tenants, year, onClose }: Props) {
  const address = buildingAddress(tenants);
  const { active, others } = useMemo(() => splitTenantsByYear(tenants, year), [tenants, year]);
  const [expanded, toggleExpanded] = useResettingToggle([tenants, year]);
  return (
    <aside className="building-panel" aria-label="Building details">
      <header className="building-panel-header">
        <div>
          {address !== null && <h2 className="building-address">{address}</h2>}
          <p className="tenant-count">{`${active.length} active in ${year} · ${tenants.length} in all`}</p>
        </div>
        <button type="button" className="close-button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="building-panel-body">
        {active.length === 0 ? (
          <p className="tenant-empty">{`Nothing registered here in ${year}.`}</p>
        ) : (
          <ul className="tenant-list" data-testid="active-list">
            {active.map(({ tenant, isNew, isClosed }, index) => (
              <TenantRow key={index} tenant={tenant} isNew={isNew} isClosed={isClosed} />
            ))}
          </ul>
        )}
        <OtherRecords tenants={others} year={year} expanded={expanded} onToggle={toggleExpanded} />
      </div>
    </aside>
  );
}
