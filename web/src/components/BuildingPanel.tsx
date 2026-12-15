import { useMemo } from 'react';
import type { Tenant } from '../data/types';
import { hiddenCount, visibleTenants } from '../lib/storefront';
import { buildingAddress, splitTenantsByYear } from '../lib/tenants';
import { useEscapeKey } from '../lib/useEscapeKey';
import { useResettingToggle } from '../lib/useResettingToggle';
import { OtherRecords } from './OtherRecords';
import { TenantRow } from './TenantRow';

type Props = {
  /** Every tenant of the building, storefront or not; the panel hides the others when `storefrontOnly`. */
  tenants: readonly Tenant[];
  /** The year selected on the slider. */
  year: number;
  /** First and last year of the data. */
  firstYear: number;
  lastYear: number;
  /** Show storefront businesses only. */
  storefrontOnly: boolean;
  /** Turns the storefront filter off, from the note about hidden registrations. */
  onShowAll: () => void;
  onClose: () => void;
};

export function BuildingPanel({ tenants, year, firstYear, lastYear, storefrontOnly, onShowAll, onClose }: Props) {
  const visible = useMemo(() => visibleTenants(tenants, storefrontOnly), [tenants, storefrontOnly]);
  const hidden = storefrontOnly ? hiddenCount(tenants) : 0;
  // A unit-level address should not head the panel while those registrations are hidden, unless nothing else is left.
  const address = buildingAddress(visible) ?? buildingAddress(tenants);
  const { active, others } = useMemo(() => splitTenantsByYear(visible, year), [visible, year]);
  const [expanded, toggleExpanded] = useResettingToggle([tenants, year, storefrontOnly]);
  useEscapeKey(onClose);
  return (
    <aside className="building-panel" aria-label="Building details">
      <header className="building-panel-header">
        <div>
          {address !== null && <h2 className="building-address">{address}</h2>}
          <p className="tenant-count">{`${active.length} active in ${year} · ${visible.length} in all`}</p>
          {hidden > 0 && (
            <p className="hidden-note">
              <span>{`${hidden} non-storefront ${hidden === 1 ? 'registration' : 'registrations'} hidden.`}</span>
              <button type="button" className="hidden-note-button" onClick={onShowAll}>
                Show all
              </button>
            </p>
          )}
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
