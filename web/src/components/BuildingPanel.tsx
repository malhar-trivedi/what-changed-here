import { useMemo, useRef } from 'react';
import type { Tenant } from '../data/types';
import { hiddenCount, visibleTenants } from '../lib/storefront';
import { buildingAddress, splitTenantsByYear } from '../lib/tenants';
import { useEscapeKey } from '../lib/useEscapeKey';
import { useResettingToggle } from '../lib/useResettingToggle';
import { OtherRecords } from './OtherRecords';
import { TenantRow } from './TenantRow';

type Props = {
  /**
   * Whether the businesses of the building's neighborhood have arrived. Until `ready` the panel says that they load,
   * or that they could not, and shows no tenants (so it never claims a building is empty before it knows).
   */
  status: 'loading' | 'error' | 'ready';
  /** Asks again for the businesses after an `error`. */
  onRetry: () => void;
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

export function BuildingPanel({
  status,
  onRetry,
  tenants,
  year,
  firstYear,
  lastYear,
  storefrontOnly,
  onShowAll,
  onClose,
}: Props) {
  const visible = useMemo(() => visibleTenants(tenants, storefrontOnly), [tenants, storefrontOnly]);
  const hidden = storefrontOnly ? hiddenCount(tenants) : 0;
  // The heading comes from every tenant, so it does not change when the filter does.
  const address = buildingAddress(tenants);
  const { active, others } = useMemo(() => splitTenantsByYear(visible, year), [visible, year]);
  // With the filter on, an empty list may only mean that everyone registered in the year is hidden.
  const onlyHiddenActive = useMemo(
    () => storefrontOnly && active.length === 0 && splitTenantsByYear(tenants, year).active.length > 0,
    [tenants, year, storefrontOnly, active],
  );
  const [expanded, toggleExpanded] = useResettingToggle([tenants, year, storefrontOnly]);
  // Show all removes its own button, so keyboard focus moves to the heading (or the count line) first.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const countRef = useRef<HTMLParagraphElement>(null);
  const handleShowAll = () => {
    (headingRef.current ?? countRef.current)?.focus();
    onShowAll();
  };
  useEscapeKey(onClose);
  return (
    <aside className="building-panel" aria-label="Building details">
      <header className="building-panel-header">
        <div>
          {status === 'ready' && address !== null && (
            <h2 ref={headingRef} className="building-address" tabIndex={-1}>
              {address}
            </h2>
          )}
          {status === 'ready' && (
            <p ref={countRef} className="tenant-count" tabIndex={address === null ? -1 : undefined}>
              {`${active.length} active in ${year} · ${visible.length} in all`}
            </p>
          )}
          {hidden > 0 && (
            <p className="hidden-note">
              <span>{`${hidden} non-storefront ${hidden === 1 ? 'registration' : 'registrations'} hidden.`}</span>
              <button type="button" className="hidden-note-button" onClick={handleShowAll}>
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
        {status === 'loading' && (
          <div className="tenant-empty">
            <p className="tenant-empty-title" role="status">
              Loading businesses…
            </p>
          </div>
        )}
        {status === 'error' && (
          <div className="tenant-empty">
            <p className="tenant-empty-title" role="alert">
              Could not load the businesses for this neighborhood.
            </p>
            <button type="button" className="reload-button" onClick={onRetry}>
              Retry
            </button>
          </div>
        )}
        {status === 'ready' && (
          <>
            {active.length === 0 ? (
              <div className="tenant-empty">
                <p className="tenant-empty-title">
                  {onlyHiddenActive
                    ? `No storefront business registered here in ${year}.`
                    : `Nothing registered here in ${year}.`}
                </p>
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
          </>
        )}
      </div>
    </aside>
  );
}
