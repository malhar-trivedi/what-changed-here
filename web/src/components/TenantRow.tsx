import type { Tenant } from '../data/types';
import { tenantDetailLine } from '../lib/tenants';

type Props = {
  tenant: Tenant;
  /** The registry start year is the selected year: shows the New badge. */
  isNew?: boolean;
  /** The registry end year is the selected year: shows the Closed badge. */
  isClosed?: boolean;
  /** A record that is not active in the selected year: muted text. */
  muted?: boolean;
};

/** One tenant: the name with its badges, then the muted `<type> · <years>` line. */
export function TenantRow({ tenant, isNew = false, isClosed = false, muted = false }: Props) {
  return (
    <li className={muted ? 'tenant-row tenant-row-muted' : 'tenant-row'}>
      <div className="tenant-title">
        <span className="tenant-name" data-testid="tenant-name">
          {tenant.name}
        </span>
        {isNew && (
          <span className="badge badge-new" data-testid="badge-new">
            New
          </span>
        )}
        {isClosed && (
          <span className="badge badge-closed" data-testid="badge-closed">
            Closed
          </span>
        )}
      </div>
      <span className="tenant-detail" data-testid="tenant-detail">
        {tenantDetailLine(tenant)}
      </span>
    </li>
  );
}
