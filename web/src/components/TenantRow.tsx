import type { Tenant } from '../data/types';
import { placeWarning } from '../lib/storefront';
import { isSurvivor, tenantDetailLine, tenantSpan } from '../lib/tenants';
import { YearsTrack } from './YearsTrack';

type Props = {
  tenant: Tenant;
  /** The year selected on the slider. */
  year: number;
  /** First and last year of the data, for the "here since" rule and the years track. */
  firstYear: number;
  lastYear: number;
  /** The registry start year is the selected year: shows the New badge. */
  isNew?: boolean;
  /** The registry end year is the selected year: shows the Closed badge. */
  isClosed?: boolean;
  /** A record that is not active in the selected year: muted text. */
  muted?: boolean;
};

/**
 * One tenant: the name with its badges, the muted `<type> · <years>` line, a note when Overture lists the place as
 * permanently closed, and the years track.
 */
export function TenantRow({ tenant, year, firstYear, lastYear, isNew = false, isClosed = false, muted = false }: Props) {
  const span = tenantSpan(tenant, firstYear, lastYear);
  return (
    <li className={muted ? 'tenant-row tenant-row-muted' : 'tenant-row'}>
      <div className="tenant-title">
        <span className="tenant-name" data-testid="tenant-name">
          {tenant.name}
        </span>
        {!muted && isSurvivor(tenant, firstYear) && (
          <span className="badge badge-here-since" data-testid="badge-here-since">
            {`Here since ${tenant.start}`}
          </span>
        )}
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
      {placeWarning(tenant) && (
        <span className="tenant-note" data-testid="tenant-note">
          Overture lists this place as permanently closed.
        </span>
      )}
      {span && <YearsTrack span={span} year={year} firstYear={firstYear} lastYear={lastYear} />}
    </li>
  );
}
