# Stage 1 Visual Design System & Rendering Specification

> Status: **Finalized** (incorporating all Phase 1 coordinator cross-audit rulings)
> Baseline: `v0.1.0-baseline` (`7ce5330`)
> Companion Doc: [`docs/architecture/01-foundation-plan.md`](../architecture/01-foundation-plan.md)

## 1. Visual DNA (Non-Negotiable Preservation)

The refactor preserves the exact high-contrast arcade identity of **小球对决 · ORB DUEL**:
- **Arena Canvas**: Pure black (`#000000`) void maximizing combat readability.
- **Arena Frame**: Crisp white (`#FFFFFF`) solid border (`clamp(4px, 0.5vw, 7px)`) with **`0px` border-radius**.
- **Primary Accent**: Arcade gold (`#FFDB39`) for title subhead, CTA (`#play` / `.primary`), active toggles, and victory callouts.
- **Procedural Vector Craft**: All 25 fighter emblems, portraits, weapons, and arena VFX remain 100% procedural Canvas/SVG geometry with zero external bitmap or font dependencies.

---

## 2. Unified CSS Architecture & Design Tokens

Split the monolithic/duplicated `styles/game.css` + `styles/picker.css` into 7 clean, single-responsibility stylesheets loaded in order:

```text
styles/
├── tokens.css    # Root CSS custom properties (surfaces, borders, inks, semantics, motion)
├── base.css      # Reset, typography (tabular-nums), focus-visible, button/input primitives
├── arena.css     # Main viewport shell, header, one-line HUD (2–8 equal-width cards), stage, footer
├── picker.css    # Full-screen role select: roster, bio/demo showcase, bottom seat row, breakpoints
├── rules.css     # Rules/help dialog layout & role reference cards
├── settings.css  # Settings dialog: arena size, sound, motion
└── title.css     # Title screen: backdrop and illustration canvases, menu
```

### 2.1 Core Token Taxonomy (`styles/tokens.css`)

| Category | Tokens | Values |
| --- | --- | --- |
| **5 Surfaces** | `--bg-arena`, `--bg-chrome`, `--bg-panel`, `--bg-elevated`, `--bg-interactive` | `#000000`, `#101114`, `#15161a`, `#1a1b20`, `#29292b` |
| **4 Borders** | `--border-arena`, `--border-subtle`, `--border-default`, `--border-strong` | `#ffffff`, `#272727`, `#353535`, `#777777` |
| **4 Inks** | `--ink-primary`, `--ink-secondary`, `--ink-muted`, `--ink-inverse` | `#f5f6fa`, `#cccccc`, `#999ca9`, `#090909` |
| **Semantic Status** | `--accent-gold`, `--accent-gold-hover`, `--status-danger`, `--status-heal`, `--status-shield` | `#ffdb39`, `#ffea80`, `#ff384d`, `#63ed91`, `#56caff` |

### 2.2 Typography, Accessibility & CSS Cleanup Rules
1. **Anti-Jitter Numerics**: Apply `font-variant-numeric: tabular-nums` to HUD timer (`time`), HP values (`.line b`, `.line em`), and numeric telemetry (`.stat`) so ticking values never cause horizontal reflow.
2. **Keyboard Focus Visibility**: Define consistent `:focus-visible { outline: 2px solid var(--accent-gold); outline-offset: 2px; }` on all interactive buttons, inputs, cards, and dialog close controls.
3. **Touch-Safe Hover Gating**: Wrap pointer hover transforms/highlights (e.g., `#cards button:hover .art`, `button:hover`) inside `@media (hover: hover) and (pointer: fine)` to eliminate sticky hover states on touchscreens.
4. **Reduced Motion**: Respect `@media (prefers-reduced-motion: reduce)` for CSS transitions and synchronize default screen-shake/haptics state with the user's reduced-motion preference.
5. **Dead & Duplicate CSS Removal**:
   - Consolidate the duplicate `@media (min-width: 681px) and (max-height: 800px)` and `.preview-tools` / `#skill-demo` blocks currently repeated at the bottom of `styles/picker.css`.
   - Remove unused legacy `dialog select` rules from `styles/game.css`.

---

## 3. Palette & WCAG Contrast Derivation (`src/client/design/palette.js`)

All color contrast math and theme derivation MUST live strictly in `src/client/design/palette.js` — **never** polluting pure data in `src/config/catalog.js`.

1. **Auto-Contrast Orb HP Ink**:
   - Compute WCAG 2.1 relative luminance for each role's base orb fill color.
   - Bright orbs (e.g., `#ffffff`, `#ffe435`, `#d7f4ff`, `#fff0ca`, `#ffe29e`, `#b1ffef`, `#b2ff31`) render dark ink (`#111216`) inside the orb; darker orbs render crisp `#ffffff` ink, plus a subtle dark outline stroke where needed to maintain readability over busy ground VFX.
2. **Dark-Surface Accessible Role Text Colors**:
   - Derive `textColor` per role guaranteed to meet WCAG AA (`>= 4.5:1`) against `--bg-panel` (`#15161a`) and `--bg-arena` (`#000000`) — e.g., lifting low-luminance fills such as Builder (`#3971ff`) and Sword (`#ff3449`) for HUD names, picker headers, and card labels while keeping the in-arena orb fill 100% faithful to baseline.

---

## 4. Unified 8-Layer Canvas Rendering Pipeline

Every arena and skill-demo frame renders strictly through 8 deterministic Z-ordered passes in `src/client/render/`, resolving the baseline expansion Z-order inversion where `fields()` drew walls and summons beneath or over balls inconsistently:

| Layer | Name | Contents |
| --- | --- | --- |
| **L0** | Background & Camera | Clear pure `#000000` canvas; apply **in-canvas** shake translation (`ctx.translate(ox, oy)`) instead of mutating DOM `canvas.style.transform` |
| **L1** | Ground Zones & Fields | Wind wakes, rock faults, heart traps, fire trails, honey pools, gravity wells, portals, garden seeds/thorns, tide bands, time-mark anchors |
| **L2** | Trails & Motion Lines | Orb velocity trails (reset cleanly on `trail_reset` events) and directional gust lines |
| **L3** | Solid Entities & Fighters | Destructible Builder walls, Mirror decoys, Split sub-orbs, Hive bees, and all alive fighter balls |
| **L4** | Projectiles & Melee | Sword slashes, Vampire bite arcs, Magnet discs, Frost lances, Portal beams, falling boulders, airborne Brew bottles, Dice coins/bombs, Ghost wisps, blasts |
| **L5** | Status, Tethers & Rings | Shield rings, Freeze/Stasis shells, Charm links, Puppet tethers, Spark/Plague halos, Rage undying aura |
| **L6** | Floating Text & Particles | Dark-outlined floating damage/heal/status labels and pooled VFX particles |
| **L7** | Match Overlays | Pre-match skewed `VS` watermark, pause dim scrim (`#000a`), victory/draw banner |

### 4.1 Canvas Performance Standards
1. **Glow Sprite Caching**: Replace per-frame `ctx.shadowBlur` calls on hot paths with pre-rendered offscreen glow sprites cached by `(color, radiusBucket)`.
2. **Cached Gradients**: Pre-compute reusable radial/linear gradients instead of allocating per particle or per tick.
3. **DPR Cap**: Cap backing-store scale at `Math.min(window.devicePixelRatio || 1, 2)` to avoid 3x mobile GPU fill-rate stalls while remaining razor-sharp.
4. **Lazy Portrait Cache**: Generate and cache picker SVG/Canvas portraits on demand per `roleKey` rather than rebuilding all 25 portraits on every modal open.
5. **O(1) Directional Angle**: Compute nearest-target facing angle only for roles whose visual emblem or weapon actually requires directional orientation.

---

## 5. Stage 1 Visual Restraint Rule

> **Mandatory Constraint**: During Stage 1 and Stage 2, the default rendered game MUST look visually faithful to `v0.1.0-baseline`.

The following non-original visual enhancements may be **wired structurally as optional event-driven hooks** (gated behind `visualFlags` defaulting to `false`), but **MUST remain disabled by default** until the owner explicitly approves visual upgrades:
1. Universal 60ms hit flash (`visualFlags.hitFlash = false`)
2. Shield-break counter-pulse beam using `shield_break.targetX/targetY` (`visualFlags.shieldBreakBeam = false`)
3. Mirror swap afterimage (`visualFlags.mirrorAfterimage = false`)
4. Invulnerable deflect sparks on `invulnerable_deflect` (`visualFlags.invulnerableSparks = false`)
5. Animated Puppet tether tension shake driven by `link.tensionRatio` (`visualFlags.puppetTensionShake = false`)
6. Duplicate-seat ball corner badges (`visualFlags.duplicateSeatBadge = false`)

---

## 6. Five Ergonomic & Layout Fixes + 5-Viewport QA Matrix

### 6.1 Required Layout & Ergonomic Fixes
1. **In-Canvas Camera Shake**: Moving shake into Canvas `L0` prevents `#arena` from clipping its white border against `#stage { overflow: hidden }` or triggering compositor jitter.
2. **Tabular-Nums HUD Stability**: Locks timer and HP readout widths across `2`–`8` fighter HUD layouts.
3. **Consolidated Picker Breakpoints**: Removes conflicting `@media (min-width: 681px) and (max-height: 800px)` `#skill-demo` width rules (`390px` vs `360px`) so the preview canvas and controls align consistently.
4. **Touch & Keyboard Accessibility**: Adds `:focus-visible` rings, gates hover effects to fine pointers, and ensures `Escape` / close controls work cleanly across `#options` and `#rules`.
5. **Compact & Landscape Mobile Safe Fit**: Ensures header, squad HUD, arena, and footer fit without clipping or unintended page scroll on short viewports (`<= 760px` desktop and `844×390` mobile landscape).

### 6.2 Mandatory 5-Viewport Browser QA Matrix
Every visual or layout PR in Stage 2 must be verified across all 5 viewports:

| Viewport | Profile | Key Checks |
| --- | --- | --- |
| `1440×900` | Desktop Wide | 2–8 equal-width HUD cards, arena fills the page, ability radar, crisp `0px` arena border |
| `1280×720` | Laptop Standard | Picker modal fits within `95dvh` without clipping bio/demo showcase |
| `900×760` | Compact Desktop | Intermediate breakpoint transition; no button wrapping or header overflow |
| `390×844` | Mobile Portrait | Touch-safe cards, 2/4-column seats, readable squad HUD, no horizontal scroll |
| `844×390` | Mobile Landscape | Ultra-compact header/HUD/footer bar (`max-height: 520px`); playable arena area preserved |
