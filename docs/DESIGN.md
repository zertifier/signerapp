# SignerApp design rules

Calm, plain product UI: neutrals almost everywhere, one blue accent, Inter for text. The tokens and
classes are in `src/index.css`; the Tailwind theme (`tailwind.config.js`) maps to the same values.
Use the classes first, then the tokens in inline styles. Do not add new colour literals.

## Rules

- **Colour.** Slate neutrals plus one accent (`--accent`, blue-600 `#2563eb` in light mode,
  blue-500 in dark mode). Status colours (success, warning, danger) only to show status: a small
  icon, dot or text, or one `.status-*` box. Never as decoration and never as large filled blocks.
  No gradients (text, buttons, backgrounds, borders), no purple, violet, teal, cyan, pink or indigo,
  no glows, no coloured shadows.
- **Icons.** lucide icons in `var(--text-muted)`; the accent only on the one active thing. No emoji,
  no coloured icon tiles.
- **Type.** Inter for everything (`--font-display` is Inter now). Page title 24px/600, card title
  16px/600, body 14px, secondary 13px muted. Sentence case: no letter-spaced ALL-CAPS labels.
  Monospace (`.mono-id`) only for real identifiers: DIDs, hashes, URLs, JWTs, addresses.
- **Surfaces.** Page `var(--bg)`; cards white (`var(--surface)`), 1px `var(--border)`, radius 12px,
  padding 1.5rem. No coloured card borders or backgrounds except a status box.
- **Buttons.** `.btn-primary` (solid accent, at most one per card or section), `.btn-secondary`
  (neutral outline), `.btn-link` (tertiary text), `.btn-ghost` (toolbar). Disabled = opacity 0.5.
- **Pills.** Only where they carry state. `.pill` is neutral; `.pill-ok/-warn/-err` for status.
  "SOON" stays, neutral.
- **Copy.** Page intro: one short sentence at most. Hint under a control: one short sentence.
  Longer explanations go in `<details class="details">` or a `title` tooltip. Say a thing once.
  Keep legally or functionally required text (Gaia-X T&C statement and link, errors, log lines).
  If a text is translated (English/Catalan), change both.
- **Show less at once.** Advanced or secondary information collapsed by default. The progressive
  unlocking of Credentials (`credentialsStage.js`) and the submit states (`submitReadiness.js`)
  stay as they are.
- **Dark mode** follows the same rules through the same tokens. **Mobile** (375px) must not
  overflow horizontally.
- **Behaviour never changes** with styling: same handlers, ids, `data-*` and `aria-*`, same element
  types.

## Tokens (CSS custom properties, light and dark)

| Token | Use |
| --- | --- |
| `--bg` | page background |
| `--surface` | cards, inputs, menus |
| `--surface-subtle` | quiet inner panels, code blocks, read-only inputs |
| `--surface-hover` | hover row / ghost button hover |
| `--border` | card and divider border (slate-200) |
| `--border-strong` | input and secondary button border (slate-300) |
| `--text` | main text (slate-900) |
| `--text-secondary` | body text that is not the main text (slate-600) |
| `--text-muted` | hints, labels of values, icons (slate-500) |
| `--accent`, `--accent-hover` | primary button, link, the active item |
| `--accent-subtle` | background of the active sidebar item only |
| `--accent-contrast` | text on a solid accent (white) |
| `--focus-ring` | `box-shadow` of focused inputs |
| `--success-text/-bg/-border` | status: done, valid |
| `--warning-text/-bg/-border` | status: needs attention |
| `--danger-text/-bg/-border` | status: error, invalid |
| `--shadow-sm` | cards (barely visible); `--shadow-md` menus and modals only |
| `--radius` (12px), `--radius-sm` (8px) | cards; buttons and inputs |
| `--font-sans`, `--font-mono` | Inter; JetBrains Mono for identifiers |

Legacy names still work and resolve to the same neutrals: `hsl(var(--color-text-primary))`,
`hsl(var(--color-text-secondary))`, `hsl(var(--color-text-muted))`, `hsl(var(--color-primary))`
(the accent), `hsl(var(--color-secondary))` (now a neutral, not cyan), `var(--border-color)`,
`var(--bg-card-subtle)`, `var(--glass-bg)` (plain surface), `var(--color-success-text)`... Prefer the
new names in code you touch.

Tailwind: `font-display` is Inter; `bg-surface`, `border-line`, `text-muted`, `text-accent` follow
the theme; `brand-*` and `zx-primary` are the accent; `shadow-soft/card/glow` are neutral.

## Classes

| Class | Use |
| --- | --- |
| `.card` | the card (`.glass-panel`, `.glow-card` are legacy names for the same look) |
| `.page-title` | the page `<h1>` (24px/600) |
| `.page-intro` | one sentence under the page title |
| `.card-title` | card or section heading (16px/600) |
| `.hint` | one short sentence under a control (13px, muted) |
| `.muted` | muted text colour |
| `.divider` | `<hr>` between sections of a card |
| `.details` | `<details class="details"><summary>Details</summary>…</details>` for long or advanced text |
| `.btn-primary` | the main action of a card (one) |
| `.btn-secondary` | other actions (`.btn-cyan` is a legacy alias) |
| `.btn-link` | tertiary action as a text link |
| `.btn-ghost` | borderless toolbar/icon button |
| `.btn-sm` | smaller size, add to any button class |
| `.form-input`, `.form-select`, `.form-textarea`, `.form-label` | inputs and their label (sentence case) |
| `.pill` | neutral state pill (`.badge`, `.badge-primary` legacy, neutral) |
| `.pill-ok`, `.pill-warn`, `.pill-err` | status pill (`.badge-success/-warning/-danger` legacy) |
| `.dot` + `.dot-ok` / `.dot-warn` / `.dot-err` | 7px status dot before a short label |
| `.status-ok`, `.status-warn`, `.status-err`, `.status-info` | the one coloured box: icon + one or two sentences |
| `.text-ok`, `.text-warn`, `.text-err` | status-coloured text or icon, no box |
| `.mono-id` | an identifier inline (DID, hash, URL, JWT, address) |
| `.mono-display` | legacy identifier chip (neutral now) |
| `.nav-item` (+ `.is-active`, `.nav-icon`) | sidebar entries |
| `.custom-table` | plain table with row dividers |
| `.stage-unlock` | the Credentials card unlock animation (keep) |

`.pulse-glow` and `.text-gradient` still exist but do nothing; remove them when you touch the code.

## Do and don't

| Do | Don't |
| --- | --- |
| `<button className="btn-primary">Sign</button>` | `style={{ background: 'linear-gradient(…)' }}` |
| `<Key size={16} style={{ color: 'var(--text-muted)' }} />` | `<Key style={{ color: '#8b5cf6' }} />`, `🔑` |
| `<h2 className="card-title">Organisation data</h2>` | `ORGANISATION DATA` with `letterSpacing: '0.08em'` |
| `<p className="hint">Use the domain of your certificate.</p>` | three sentences of explanation under every input |
| `<div className="status-warn"><AlertTriangle size={14}/> No certificate loaded</div>` | a red-filled block for a neutral notice |
| `<span className="mono-id">{did}</span>` | monospace for labels, numbers or prose |
| `<span className="pill">Draft</span>` | coloured pills for things that are not state |
| neutral `var(--border)` on every card | a blue/teal card border to make one card "special" |
