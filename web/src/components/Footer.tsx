type Props = {
  registryAsOf: string;
  overtureRelease: string;
};

// The dates sit in spans so a narrow screen never breaks them across lines.
export function Footer({ registryAsOf, overtureRelease }: Props) {
  return (
    <p className="footer">
      {'Registry as of '}
      <span className="no-wrap">{registryAsOf}</span>
      {' · Overture release '}
      <span className="no-wrap">{overtureRelease}</span>
    </p>
  );
}
