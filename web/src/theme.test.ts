import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The theme values come from the plan doc's Theme section. CSS cannot be rendered in jsdom, so this
// pins the exact values the plan names; how it looks is checked in the browser.
const css = readFileSync(join(import.meta.dirname, 'styles.css'), 'utf8');

/** The value of a custom property declared in the :root block, whitespace collapsed. */
function rootToken(name: string): string | undefined {
  const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(root);
  return match?.[1]?.replace(/\s+/g, ' ').trim();
}

describe('theme tokens', () => {
  it.each([
    ['--panel-bg', 'rgba(31, 58, 66, 0.95)'],
    ['--ink', '#F2F5F5'],
    ['--muted', '#9DB0B3'],
    ['--accent', '#C9A8FF'],
    ['--line', 'rgba(242, 245, 245, 0.14)'],
    ['--radius-panel', '12px'],
    ['--radius-pill', '999px'],
  ])('%s is %s', (name, value) => {
    expect(rootToken(name)).toBe(value);
  });

  it('puts the display serif before any fallback', () => {
    expect(rootToken('--font-display')).toMatch(/^'Instrument Serif',/);
    expect(rootToken('--font-display')).toMatch(/serif$/);
  });

  it('puts Inter before any fallback for interface text', () => {
    expect(rootToken('--font-ui')).toMatch(/^'Inter Variable',/);
    expect(rootToken('--font-ui')).toMatch(/sans-serif$/);
  });
});

describe('dark panels', () => {
  it('no longer uses the old white panel token or a white background', () => {
    expect(css).not.toMatch(/var\(--panel\)/);
    expect(css).not.toMatch(/background(-color)?:\s*#fff(fff)?\b/i);
  });

  it('blurs what is behind a panel', () => {
    expect(css).toMatch(/backdrop-filter:\s*blur\(6px\)/);
  });

  it('shows a 2 px accent outline on keyboard focus', () => {
    const focus = /:focus-visible\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(focus).toMatch(/outline:\s*2px solid var\(--accent\)/);
  });

  it('keeps the badge colors that the map-independent panel text relies on', () => {
    expect(css).toMatch(/\.badge-new\s*\{[^}]*#17734c/i);
    expect(css).toMatch(/\.badge-closed\s*\{[^}]*#b83a1f/i);
  });
});
