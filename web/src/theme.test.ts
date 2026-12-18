import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLACE_GROUPS } from './lib/places';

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

describe('top left column', () => {
  // The address search, the neighborhood picker and the hint share one column under the title chip. CSS cannot be
  // laid out in jsdom, so this pins the numbers the layout was worked out with; how it looks is checked in a browser.
  const blocksOf = (query: string): string =>
    [...css.matchAll(new RegExp(`@media \\(${query}\\) \\{([\\s\\S]*?)\\n\\}`, 'g'))].map((match) => match[1] ?? '').join('\n');
  const desktop = blocksOf('min-width: 640px');
  const phone = blocksOf('max-width: 639px');
  /** The declarations of the first rule in `source` whose selector is exactly `selector`. */
  const declarations = (source: string, selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/, /g, ',\\s*');
    return new RegExp(`(?:^|[\\s}])${escaped}\\s*\\{([^}]*)\\}`).exec(source)?.[1] ?? '';
  };

  it('is 280 px wide and sits under the title chip, as a column, on wide screens', () => {
    const column = declarations(desktop, '.top-left');
    expect(column).toMatch(/position:\s*absolute/);
    expect(column).toMatch(/top:\s*56px/);
    expect(column).toMatch(/left:\s*12px/);
    expect(column).toMatch(/width:\s*280px/);
    expect(column).toMatch(/display:\s*flex/);
    expect(column).toMatch(/flex-direction:\s*column/);
  });

  it('stacks above the legend, so the open list covers it rather than hiding behind it', () => {
    expect(declarations(desktop, '.top-left')).toMatch(/z-index:\s*3/);
    expect(declarations(css, '.legend')).toMatch(/z-index:\s*1/);
  });

  it('leaves the empty parts of the column to the map, and takes the pointer only where there is a control', () => {
    expect(declarations(desktop, '.top-left')).toMatch(/pointer-events:\s*none/);
    expect(declarations(desktop, '.address-search, .neighborhood-picker')).toMatch(/pointer-events:\s*auto/);
  });

  it('puts the hint in the flow of the column, below the picker', () => {
    expect(declarations(desktop, '.top-left .map-hint')).toMatch(/position:\s*static/);
  });

  it('adds nothing to the phone blocks', () => {
    expect(phone.length).toBeGreaterThan(0);
    expect(phone).not.toMatch(/top-left|address-|neighborhood-/);
  });

  it('gives the search box and the picker 44 px high pills in the theme colors', () => {
    for (const selector of ['.address-input', '.neighborhood-select']) {
      const rule = declarations(css, selector);
      expect(rule, selector).toMatch(/min-height:\s*44px/);
      expect(rule, selector).toMatch(/border-radius:\s*var\(--radius-pill\)/);
      expect(rule, selector).toMatch(/width:\s*100%/);
    }
    // The box takes its text color from the shared surface rule (tested below); the select sets its own.
    expect(declarations(css, '.neighborhood-select')).toMatch(/color:\s*var\(--ink\)/);
  });

  it('draws the select itself, so it is a pill and not the system control', () => {
    const rule = declarations(css, '.neighborhood-select');
    expect(rule).toMatch(/appearance:\s*none/);
    expect(rule).toMatch(/color-scheme:\s*dark/);
  });

  it('is a dark floating surface, like the panels: the box, the list and the picker', () => {
    const group = /(\.app-title,[^{]*)\{/.exec(css)?.[1] ?? '';
    for (const selector of ['.address-input', '.address-list', '.address-status', '.neighborhood-picker']) expect(group).toContain(selector);
  });

  it('opens the list below the box, over what is under it', () => {
    expect(declarations(css, '.address-search')).toMatch(/position:\s*relative/);
    const list = declarations(css, '.address-list');
    expect(list).toMatch(/max-height:/);
    expect(list).toMatch(/overflow-y:\s*auto/);
    // The list and the status message under the box open the same way: below it, over what is under it, and opaque
    // because they open over the picker.
    const opens = declarations(css, '.address-list, .address-status');
    expect(opens).toMatch(/position:\s*absolute/);
    expect(opens).toMatch(/top:\s*calc\(100% \+ \d+px\)/);
    expect(opens).toMatch(/z-index:\s*1/);
    expect(opens).toMatch(/background:\s*var\(--panel-solid\)/);
  });

  it('hides the status message while it has nothing to say, so the empty region takes no room', () => {
    expect(declarations(css, '.address-status:empty')).toMatch(/display:\s*none/);
  });

  it('keeps the message paragraphs of the status flush: they are paragraphs, not list rows', () => {
    expect(declarations(css, '.address-status .address-notice')).toMatch(/margin:\s*0/);
  });

  it('keeps the open list above the hint, which is a flex item with a z-index of its own', () => {
    // A flex item's z-index counts even when it is not positioned, so the hint (z-index 1) would paint over the list.
    const box = declarations(css, '.address-search');
    const boxLevel = Number(/z-index:\s*(\d+)/.exec(box)?.[1]);
    const hintLevel = Number(/z-index:\s*(\d+)/.exec(declarations(css, '.map-hint'))?.[1]);
    expect(boxLevel).toBeGreaterThan(hintLevel);
  });

  it('marks the active option with more than a shade, in the accent color', () => {
    expect(declarations(css, ".address-option[aria-selected='true']")).toMatch(/var\(--accent\)/);
  });

  it('mutes the summary line, which sits on the picker’s dark surface', () => {
    const rule = declarations(css, '.neighborhood-summary');
    expect(rule).toMatch(/color:\s*var\(--muted\)/);
    expect(rule).toMatch(/font-size:\s*12px/);
  });

  it('gives the Retry button a 44 px hit area in the accent color', () => {
    const rule = declarations(css, '.address-retry-button');
    expect(rule).toMatch(/min-height:\s*44px/);
    expect(rule).toMatch(/color:\s*var\(--accent\)/);
  });
});

describe('buildings map error notice', () => {
  // Shown by MapView when the buildings tiles fail. CSS cannot be laid out in jsdom, so this pins the numbers the
  // placement was worked out with: top centre, clear of the top left column, the building panel and the legend.
  const declarations = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[\\s}])${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  };
  const px = (rule: string, property: string): number => Number(new RegExp(`${property}:\\s*(\\d+)px`).exec(rule)?.[1]);
  const notice = declarations('.map-error');
  const button = declarations('.map-error-reload');
  /** The top of the building panel and of the top left column: the notice must end above it. */
  const panelTop = Number(/\.building-panel\s*\{[^}]*?\btop:\s*(\d+)px/.exec(css)?.[1]);

  it('floats at the top centre of the map', () => {
    expect(notice).toMatch(/position:\s*absolute/);
    expect(notice).toMatch(/left:\s*50%/);
    expect(notice).toMatch(/transform:\s*translateX\(-50%\)/);
    expect(notice).toMatch(/z-index:\s*\d+/);
  });

  it('is a dark floating surface like the other panels, from the shared rule', () => {
    const group = /(\.app-title,[^{]*)\{/.exec(css)?.[1] ?? '';
    expect(group).toContain('.map-error');
    expect(notice).not.toMatch(/background/);
  });

  it('clears the top left column at 1100 px wide: its left edge is right of the column’s right edge', () => {
    const column = /@media \(min-width: 640px\) \{\s*\.top-left\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    const columnRight = px(column, 'left') + px(column, 'width');
    expect(columnRight).toBe(292);
    const maxWidth = px(notice, 'max-width');
    expect(maxWidth).toBeGreaterThan(0);
    expect(1100 / 2 - maxWidth / 2).toBeGreaterThan(columnRight);
  });

  it('ends above the top of the building panel and the top left column, which start at 56 px', () => {
    expect(panelTop).toBe(56);
    const height = px(notice, 'top') + 2 * px(notice, 'padding') + px(button, 'min-height');
    expect(px(notice, 'padding')).toBeGreaterThan(0);
    expect(height).toBeLessThanOrEqual(panelTop);
  });

  it('keeps its text and its button on one line, so its height is the one worked out', () => {
    expect(declarations('.map-error p')).toMatch(/white-space:\s*nowrap/);
    expect(notice).toMatch(/display:\s*flex/);
    expect(notice).toMatch(/align-items:\s*center/);
  });

  it('gives the Reload button the accent color of the other buttons', () => {
    expect(button).toMatch(/color:\s*var\(--accent\)/);
    expect(button).toMatch(/border:\s*1\.5px solid var\(--accent\)/);
    expect(button).toMatch(/border-radius:\s*var\(--radius-pill\)/);
  });

  it('adds nothing to the phone blocks', () => {
    const phoneBlocks = [...css.matchAll(/@media \(max-width: 639px\) \{([\s\S]*?)\n\}/g)].map((match) => match[1] ?? '');
    expect(phoneBlocks.length).toBeGreaterThan(0);
    for (const block of phoneBlocks) expect(block).not.toMatch(/map-error/);
  });
});

describe('place chips and the place card', () => {
  // The chips (top right) and the card (the slot of the building panel) are laid out for wide screens only; CSS cannot be
  // laid out in jsdom, so this pins the numbers the placement was worked out with, and how it looks is checked in a browser.
  const blocksOf = (query: string): string =>
    [...css.matchAll(new RegExp(`@media \\(${query}\\) \\{([\\s\\S]*?)\\n\\}`, 'g'))].map((match) => match[1] ?? '').join('\n');
  const desktop = blocksOf('min-width: 640px');
  const phone = blocksOf('max-width: 639px');
  /** The declarations of the first rule in `source` whose selector is exactly `selector`. */
  const declarations = (source: string, selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/, /g, ',\\s*');
    return new RegExp(`(?:^|[\\s}])${escaped}\\s*\\{([^}]*)\\}`).exec(source)?.[1] ?? '';
  };
  const px = (rule: string, property: string): number => Number(new RegExp(`(?:^|[\\s;])${property}:\\s*(\\d+)px`).exec(rule)?.[1]);

  describe('the colors of the groups', () => {
    it.each(PLACE_GROUPS.map(({ id, label, color }) => [id, label, color] as const))('--place-%i, %s, is %s as the map draws it', (id, _label, color) => {
      expect(rootToken(`--place-${id}`)?.toUpperCase()).toBe(color.toUpperCase());
    });

    it.each(PLACE_GROUPS.map(({ id }) => [id] as const))('colors the dot of group %i from its token, and from nothing else', (id) => {
      const rule = declarations(css, `.place-dot[data-group='${id}']`);
      expect(rule).toMatch(new RegExp(`background:\\s*var\\(--place-${id}\\)`));
      expect(rule).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    });

    it('has the five groups and no other', () => {
      expect([...css.matchAll(/--place-(\d+):/g)].map((match) => Number(match[1]))).toEqual([0, 1, 2, 3, 4]);
    });
  });

  describe('the chip bar', () => {
    const bar = declarations(desktop, '.place-chips');
    const chip = declarations(css, '.place-chip');

    it('is one row at the top right of the map, left of the attribution control that sits in the corner', () => {
      expect(bar).toMatch(/position:\s*absolute/);
      expect(px(bar, 'top')).toBe(8);
      expect(px(bar, 'right')).toBe(48);
      expect(declarations(css, '.place-chips')).toMatch(/display:\s*flex/);
      expect(declarations(css, '.place-chips')).toMatch(/align-items:\s*center/);
    });

    it('keeps each chip on one line and never wraps the row, so the row stays one row', () => {
      expect(chip).toMatch(/white-space:\s*nowrap/);
      expect(declarations(css, '.place-chips')).toMatch(/flex-wrap:\s*nowrap/);
      expect(declarations(css, '.place-chips-status')).toMatch(/white-space:\s*nowrap/);
    });

    it('ends above the top of the building panel and of the top left column, which start at 56 px', () => {
      const panelTop = Number(/\.building-panel\s*\{[^}]*?\btop:\s*(\d+)px/.exec(css)?.[1]);
      expect(panelTop).toBe(56);
      expect(px(chip, 'min-height')).toBeGreaterThan(0);
      expect(px(bar, 'top') + px(chip, 'min-height')).toBeLessThanOrEqual(panelTop);
    });

    it('stays under the map controls (z-index 2 in MapLibre), so the attribution is readable when it is opened over the row', () => {
      const level = (rule: string) => Number(/z-index:\s*(\d+)/.exec(rule)?.[1]);
      expect(level(declarations(css, '.place-chips'))).toBe(1);
      expect(level(declarations(desktop, '.top-left'))).toBeGreaterThan(level(declarations(css, '.place-chips')));
    });

    it('is a row of dark pills like the other chips, from the shared surface rule', () => {
      const group = /(\.app-title,[^{]*)\{/.exec(css)?.[1] ?? '';
      for (const selector of ['.place-chip', '.place-chips-status']) expect(group).toContain(selector);
      expect(chip).toMatch(/border-radius:\s*var\(--radius-pill\)/);
      expect(chip).not.toMatch(/background/);
    });

    it('marks the pressed chip with more than a shade, in the accent color', () => {
      const rule = declarations(css, ".place-chip[aria-pressed='true']");
      expect(rule).toMatch(/color:\s*var\(--accent\)/);
      expect(rule).toMatch(/border-color:\s*var\(--accent\)/);
    });

    it('gives the dots a ring of the ink color, like the white ring of the dots on the map', () => {
      expect(declarations(css, '.place-dot')).toMatch(/box-shadow:\s*0 0 0 1\.5px var\(--ink\)/);
    });

    it('hides the status note while it has nothing to say, so the empty note takes no room in the row', () => {
      expect(declarations(css, '.place-chips-status:empty')).toMatch(/display:\s*none/);
    });

    it('gives the Retry button a hit area at least 24 px tall, in the accent color', () => {
      const rule = declarations(css, '.place-chips-retry');
      expect(px(rule, 'min-height')).toBeGreaterThanOrEqual(24);
      expect(rule).toMatch(/color:\s*var\(--accent\)/);
    });
  });

  describe('the card', () => {
    const card = declarations(desktop, '.place-card');
    const panel = declarations(desktop, '.building-panel');

    it('sits in the slot of the building panel: the same top, right edge and width', () => {
      expect(card).toMatch(/position:\s*fixed/);
      expect(px(card, 'top')).toBe(px(panel, 'top'));
      expect(card).toMatch(/right:\s*var\(--gutter\)/);
      expect(panel).toMatch(/right:\s*var\(--gutter\)/);
      expect(px(card, 'width')).toBe(360);
      expect(px(card, 'width')).toBe(px(panel, 'width'));
    });

    it('never reaches the slider panel: it ends where the building panel ends, or higher', () => {
      expect(panel).toMatch(/bottom:\s*calc\(var\(--gutter\) \+ var\(--bar-h\) \+ 8px\)/);
      expect(card).toMatch(/max-height:\s*calc\(100vh - 56px - var\(--gutter\) - var\(--bar-h\) - 8px\)/);
    });

    it('is a dark floating surface with the radius of the panels, from the shared rule', () => {
      const group = /(\.app-title,[^{]*)\{/.exec(css)?.[1] ?? '';
      expect(group).toContain('.place-card');
      expect(declarations(css, '.place-card')).toMatch(/border-radius:\s*var\(--radius-panel\)/);
    });

    it('lets a long body scroll instead of growing past the slot', () => {
      expect(declarations(css, '.place-card-body')).toMatch(/overflow-y:\s*auto/);
    });

    it('breaks a long word of the data instead of running out of the card', () => {
      expect(declarations(css, '.place-card')).toMatch(/overflow-wrap:\s*anywhere/);
    });

    it('mutes the line about the source of the data', () => {
      expect(declarations(css, '.place-card-source')).toMatch(/color:\s*var\(--muted\)/);
    });
  });

  describe('the stepper through the places at one spot', () => {
    const stepper = declarations(css, '.place-card-stepper');
    const step = declarations(css, '.place-card-step');
    const stack = declarations(css, '.place-card-stack');

    it('is a row under the header that never shrinks and does not scroll away with the body: the buttons and the count side by side', () => {
      expect(stepper).toMatch(/flex:\s*none/);
      expect(stepper).toMatch(/display:\s*flex/);
      expect(stepper).toMatch(/align-items:\s*center/);
      expect(stepper).toMatch(/justify-content:\s*space-between/);
      expect(stepper).toMatch(/border-bottom:\s*1px solid var\(--line\)/);
    });

    it('sits before the scrolling body in the stylesheet, as it does in the card', () => {
      expect(css.indexOf('.place-card-stepper {')).toBeGreaterThan(css.indexOf('.place-card-header {'));
      expect(css.indexOf('.place-card-stepper {')).toBeLessThan(css.indexOf('.place-card-body {'));
    });

    it('gives each button a hit area of at least 24 px, in the ink color, with the hover of the close button', () => {
      expect(px(step, 'width')).toBeGreaterThanOrEqual(24);
      expect(px(step, 'height')).toBeGreaterThanOrEqual(24);
      expect(step).toMatch(/color:\s*var\(--ink\)/);
      expect(step).toMatch(/cursor:\s*pointer/);
      expect(declarations(css, '.place-card-step:hover')).toMatch(/background:\s*var\(--line\)/);
    });

    it('mutes the count and keeps it on one line', () => {
      expect(stack).toMatch(/color:\s*var\(--muted\)/);
      expect(stack).toMatch(/white-space:\s*nowrap/);
    });

    it('takes its colors from the theme tokens and has none of its own', () => {
      for (const rule of [stepper, step, stack, declarations(css, '.place-card-step:hover')]) expect(rule).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    });
  });

  it('adds nothing to the phone blocks', () => {
    expect(phone.length).toBeGreaterThan(0);
    expect(phone).not.toMatch(/place-/);
  });
});

describe('credits', () => {
  // The credits chip (bottom right) and its card open upward from it. CSS cannot be laid out in jsdom, so this pins the
  // numbers the placement was worked out with (the chip must stay right of the slider panel at 1100 px wide, and clear of
  // everything else), and how it looks is checked in a browser.
  const blocksOf = (query: string): string =>
    [...css.matchAll(new RegExp(`@media \\(${query}\\) \\{([\\s\\S]*?)\\n\\}`, 'g'))].map((match) => match[1] ?? '').join('\n');
  const phone = blocksOf('max-width: 639px');
  /** The declarations of the first rule in the stylesheet whose selector is exactly `selector`. */
  const declarations = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/, /g, ',\\s*');
    return new RegExp(`(?:^|[\\s}])${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  };
  const px = (rule: string, property: string): number => Number(new RegExp(`(?:^|[\\s;])${property}:\\s*(\\d+)px`).exec(rule)?.[1]);
  const credits = declarations('.credits');
  const chip = declarations('.credits-chip');
  const card = declarations('.credits-card');
  const rules = ['.credits', '.credits-chip', '.credits-line', '.credits-link', '.credits-toggle', '.credits-card', '.credits-download', '.credits-note'];

  it('is fixed at the bottom right corner of the screen, 8 px from both edges', () => {
    expect(credits).toMatch(/position:\s*fixed/);
    expect(px(credits, 'right')).toBe(8);
    expect(px(credits, 'bottom')).toBe(8);
  });

  it('opens its card upward from the chip, the card above it at the right edge', () => {
    expect(credits).toMatch(/display:\s*flex/);
    expect(credits).toMatch(/flex-direction:\s*column-reverse/);
    expect(credits).toMatch(/align-items:\s*flex-end/);
  });

  it('stacks over the building panel and the place card (inside the bottom stack, z-index 2), so the open card reads on top of them', () => {
    const level = (rule: string) => Number(/z-index:\s*(\d+)/.exec(rule)?.[1]);
    expect(level(declarations('.bottom-stack'))).toBe(2);
    expect(level(credits)).toBeGreaterThan(level(declarations('.bottom-stack')));
  });

  it('keeps the chip right of the slider panel from 1100 px wide: its widest ends one gap from the panel', () => {
    // The panel is `min(560px, ...)` wide and centered, so it ends 280 px right of the middle of the screen.
    const panelHalf = Number(/min\((\d+)px/.exec(declarations('.bottom-stack'))?.[1]) / 2;
    expect(panelHalf).toBe(280);
    const widest = /max-width:\s*max\((\d+)px,\s*calc\(50vw - (\d+)px\)\)/.exec(chip);
    expect(widest).not.toBeNull();
    const offset = Number(widest?.[2]);
    // At 1100 px: the left edge of the chip, 1100 - right - (50vw - offset) wide, is right of the panel's right edge.
    const left = 1100 - px(credits, 'right') - (1100 / 2 - offset);
    expect(left).toBeGreaterThanOrEqual(1100 / 2 + panelHalf + 8);
  });

  it('makes the card at most 360 px wide, the width of the panels, and no wider than the chip, so it stays right of the slider panel too', () => {
    const widest = /max-width:\s*(max\([^;]*\));/.exec(chip)?.[1];
    expect(widest).toBeDefined();
    expect(card).toContain(`width: min(360px, ${widest})`);
    expect(card).toMatch(/max-width:\s*calc\(100vw - \d+px\)/);
  });

  it('is a dark floating surface like the panels, from the shared rule, with their radius', () => {
    const group = /(\.app-title,[^{]*)\{/.exec(css)?.[1] ?? '';
    for (const selector of ['.credits-chip', '.credits-card']) {
      expect(group).toContain(selector);
      expect(declarations(selector)).not.toMatch(/background/);
      expect(declarations(selector)).toMatch(/border-radius:\s*var\(--radius-panel\)/);
    }
  });

  it('lets a card that is taller than the screen scroll instead of running off the top', () => {
    expect(card).toMatch(/max-height:\s*calc\(100vh - \d+px\)/);
    expect(card).toMatch(/overflow-y:\s*auto/);
  });

  it('makes the links and the button readable on the dark surface: the ink color, and the accent for the button', () => {
    expect(declarations('.credits-link')).toMatch(/color:\s*inherit/);
    expect(declarations('.credits-link')).toMatch(/text-decoration:\s*underline/);
    expect(declarations('.credits-toggle')).toMatch(/color:\s*var\(--accent\)/);
    expect(declarations('.credits-note')).toMatch(/color:\s*var\(--muted\)/);
  });

  it('keeps each source on one line, so a wrapped line never parts the © from its name', () => {
    expect(declarations('.credits-link')).toMatch(/white-space:\s*nowrap/);
  });

  it('gives the button a hit area at least 24 px tall', () => {
    expect(px(declarations('.credits-toggle'), 'min-height')).toBeGreaterThanOrEqual(24);
  });

  it('takes its colors from the theme tokens and has none of its own', () => {
    for (const selector of rules) {
      const rule = declarations(selector);
      expect(rule, selector).not.toBe('');
      expect(rule, selector).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    }
  });

  it('adds nothing to the phone blocks', () => {
    expect(phone.length).toBeGreaterThan(0);
    expect(phone).not.toMatch(/credits/);
  });
});
