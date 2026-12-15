import type { Tenant } from '../data/types';
import { buildingAddress, tenantYearsText } from '../lib/tenants';

type Props = {
  tenants: readonly Tenant[];
  onClose: () => void;
};

export function BuildingPanel({ tenants, onClose }: Props) {
  const address = buildingAddress(tenants);
  return (
    <aside className="building-panel" aria-label="Building details">
      <header className="building-panel-header">
        <div>
          {address !== null && <h2 className="building-address">{address}</h2>}
          <p className="tenant-count">{`${tenants.length} ${tenants.length === 1 ? 'tenant' : 'tenants'}`}</p>
        </div>
        <button type="button" className="close-button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      <ul className="tenant-list">
        {tenants.map((tenant, index) => (
          <li key={index} className="tenant-row">
            <span className="tenant-name" data-testid="tenant-name">
              {tenant.name}
            </span>
            <span className="tenant-years">{tenantYearsText(tenant)}</span>
            {tenant.category !== null && (
              <span className="tenant-category" data-testid="tenant-category">
                {tenant.category}
              </span>
            )}
          </li>
        ))}
      </ul>
    </aside>
  );
}
