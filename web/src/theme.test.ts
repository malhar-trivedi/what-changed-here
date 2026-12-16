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

describe('storefront switch', () => {
  /** The declarations of the first rule whose selector is exactly `selector`. */
  const rule = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[}/])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  };

  it('has a 44 px tall hit area', () => {
    expect(rule('.storefront-switch')).toMatch(/min-height:\s*44px/);
  });

  it('balances the lines of its label, so a wrapped label does not leave one word alone', () => {
    expect(rule('.storefront-switch')).toMatch(/text-wrap:\s*balance/);
    expect(rule('.storefront-switch')).toMatch(/min-height:\s*44px/);
  });

  it('is the accent color when on, from the theme tokens', () => {
    expect(rule(".storefront-switch[aria-checked='true'] .switch-track")).toMatch(/background:\s*var\(--accent\)/);
  });

  it('adds no rules for phones: every phone block leaves it alone', () => {
    const phoneBlocks = [...css.matchAll(/@media \(max-width: 639px\) \{([\s\S]*?)\n\}/g)].map((match) => match[1] ?? '');
    expect(phoneBlocks.length).toBeGreaterThan(0);
    for (const block of phoneBlocks) expect(block).not.toMatch(/storefront|switch-|hidden-note|tenant-note|legend-caption/);
  });
});

describe('page shell', () => {
  const html = readFileSync(join(import.meta.dirname, '..', 'index.html'), 'utf8');

  it('does not ask for edge-to-edge rendering, because nothing pads the safe areas yet', () => {
    const viewport = /<meta name="viewport"[^>]*>/.exec(html)?.[0] ?? '';
    expect(viewport).toContain('width=device-width');
    expect(viewport).not.toContain('viewport-fit=cover');
  });

  it('colors the browser chrome like the panels', () => {
    expect(html).toMatch(/<meta name="theme-color" content="#1F3A42"/);
  });
});

describe('first-load hint on phones', () => {
  // On phones the hint rides above the bottom panel. Its offset must clear the whole panel: the gutter
  // under it plus its height. A fallback value on --bar-h would hide a missing definition.
  const bottoms = [...css.matchAll(/\.map-hint\s*\{[^}]*?bottom:\s*([^;]+);/g)].map((match) => match[1] ?? '');

  it('has a bottom offset', () => {
    expect(bottoms).toHaveLength(1);
  });

  it('clears the gutter and the bottom panel height, with room to spare', () => {
    const [bottom = ''] = bottoms;
    expect(bottom).toContain('var(--gutter)');
    expect(bottom).toContain('var(--bar-h)');
    expect(bottom).not.toContain('var(--bar-h,');
    const spare = /\+\s*(\d+)px/.exec(bottom)?.[1];
    expect(Number(spare)).toBeGreaterThanOrEqual(24);
  });
});

describe('hidden-registrations note', () => {
  const button = /\.hidden-note-button\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';

  it('gives the Show all button a hit area at least 24 px tall, with vertical padding', () => {
    const padding = /padding:\s*(\d+)px\s+0\s*;/.exec(button);
    expect(padding).not.toBeNull();
    expect(Number(padding?.[1])).toBeGreaterThanOrEqual(5);
    expect(button).toMatch(/min-height:\s*24px/);
  });

  it('keeps the text styling of the button', () => {
    expect(button).toMatch(/font:\s*inherit;/);
    expect(button).toMatch(/font-weight:\s*600;/);
    expect(button).toMatch(/color:\s*var\(--accent\);/);
    expect(button).toMatch(/text-decoration:\s*underline;/);
  });
});
