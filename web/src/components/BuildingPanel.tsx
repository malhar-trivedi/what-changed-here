import { useMemo } from 'react';
import type { Tenant } from '../data/types';
import { buildingAddress, splitTenantsByYear } from '../lib/tenants';
import { useEscapeKey } from '../lib/useEscapeKey';
import { useResettingToggle } from '../lib/useResettingToggle';
import { OtherRecords } from './OtherRecords';
import { TenantRow } from './TenantRow';

type Props = {
  tenants: readonly Tenant[];
  /** The year selected on the slider. */
  year: number;
  /** First and last year of the data. */
  firstYear: number;
  lastYear: number;
  onClose: () => void;
};

export function BuildingPanel({ tenants, year, firstYear, lastYear, onClose }: Props) {
  const address = buildingAddress(tenants);
  const { active, others } = useMemo(() => splitTenantsByYear(tenants, year), [tenants, year]);
  const [expanded, toggleExpanded] = useResettingToggle([tenants, year]);
  useEscapeKey(onClose);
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
          <div className="tenant-empty">
            <p className="tenant-empty-title">{`Nothing registered here in ${year}.`}</p>
            <p className="tenant-empty-hint">Drag the slider to try another year.</p>
          </div>
        ) : (
          <ul className="tenant-list" data-testid="active-list">
            {active.map(({ tenant, isNew, isClosed }, index) => (
              <TenantRow
                key={index}
                tenant={tenant}
                year={year}
                firstYear={firstYear}
                lastYear={lastYear}
                isNew={isNew}
                isClosed={isClosed}
              />
            ))}
          </ul>
        )}
        <OtherRecords
          tenants={others}
          year={year}
          firstYear={firstYear}
          lastYear={lastYear}
          expanded={expanded}
          onToggle={toggleExpanded}
        />
      </div>
    </aside>
  );
}
