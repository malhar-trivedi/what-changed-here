import { useId } from 'react';

type Props = {
  /** Whether only storefront businesses are shown. */
  checked: boolean;
  onChange: (checked: boolean) => void;
};

/** The switch that hides landlords, unit-level and building-name registrations, with a line saying what it hides. */
export function StorefrontToggle({ checked, onChange }: Props) {
  const hintId = useId();
  return (
    <div className="storefront-toggle">
      <button
        type="button"
        role="switch"
        className="storefront-switch"
        aria-checked={checked}
        aria-describedby={hintId}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-track" aria-hidden="true">
          <span className="switch-thumb" />
        </span>
        Storefront businesses only
      </button>
      <p id={hintId} className="storefront-hint">
        Hides landlords, unit-level and building-name registrations.
      </p>
    </div>
  );
}
