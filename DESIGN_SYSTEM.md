# Faultline — Design System

## Identity

**Geological survey meets engineering instrument.** Faultline reads an
architecture like terrain: contour rings are blast radius, the crack is the
path failure travels, flat ground is safety. The brand mark is a fault crack
inside a survey tile. The voice is plain, dry and confident — "Chaos
engineering, minus the chaos." No hype, no fake statistics, no testimonials.

Three creative directions were explored before choosing:

1. **Survey / topographic** (chosen) — paper, ink, vermilion, contour lines,
   editorial serif. Distinctive, print-like, impossible to confuse with a
   generic SaaS template.
2. **Mission control** — dark consoles, phosphor green, telemetry grids.
   Rejected: every observability tool already lives there.
3. **Blueprint** — cyanotype blue, drafting lines. Rejected: beautiful but
   cold, and blue-on-dark is the default the brief banned.

## Colour (solid only — no gradients, no glow, no glass)

| Token | Value | Role |
|---|---|---|
| `--paper` | `#f3efe6` | Landing background, light surfaces |
| `--paper-2` | `#eae4d6` | Hover / secondary paper |
| `--ink` | `#17150f` | Text, workspace background |
| `--ink-2 / --ink-3` | `#23201a / #2e2a22` | Workspace panels |
| `--signal` | `#e8490f` | Vermilion: failure, primary action, the crack |
| `--moss` | `#33523f` | Safety, survey green, contour card |
| `--ochre` | `#c99327` | Degraded, caution, metadata |
| `--line / --line-dark` | `#d8d0bf / #3a362c` | Hairlines on paper / ink |

State language is consistent everywhere: **healthy** = quiet ink/paper,
**degraded** = ochre, **down** = vermilion. The same three colours mean the
same thing on the landing demo, the canvas, the replay and the risk bars.

## Typography

- **Fraunces** (serif, optical sizing) — display headlines, scores, numbers
  that deserve ceremony. Italic vermilion for the one word that matters.
- **Archivo** — interface and body text.
- **IBM Plex Mono** — eyebrows, labels, metadata, anything measured.
  Uppercase, letterspaced, small.

Hierarchy is editorial: huge serif statements, mono annotations, generous
negative space, hairline rules, numbered sections (01 / 02 / 03) instead of
card grids.

## Layout

- Landing: asymmetric hero (copy left, living cascade panel right), marquee
  rule, numbered step rows, split survey section, template index table,
  ink CTA band. No centred hero, no three-column feature grid, no bento.
- Workspace: three columns — surveyed systems | canvas | simulate/inspect/
  history — collapsing to a single column under 940 px with the canvas kept
  fully usable (SVG scales, touch drag works).
- Radius: 10–18 px on panels, pills only for buttons/chips. Borders do the
  separation work; shadows appear once (the demo panel) and earn it.

## Iconography

Bespoke geometric glyphs per component kind, drawn as SVG strokes: client =
ring with core, gateway = diamond, service = square, database = cylinder,
cache = bolt, queue = stacked bars, external = hexagon. No emoji icons, no
icon-font defaults. Criticality is five vermilion pips; headroom is a small
bar that turns ochre then vermilion as spare capacity vanishes.

## Motion language

Motion explains the product; it never decorates it.

1. **Signature — the living cascade (landing).** A database dies and failure
   walks backwards through dependents wave by wave, with expanding shock
   rings, a falling resilience score and a caption per wave. Loops.
2. **Signature — the scrubbable replay (workspace).** After a run, the median
   cascade replays on your own topology: play/pause, drag the wave scrubber,
   read the event log with probabilities and reasons.
3. Supporting: staggered headline line-rises, scroll reveals, animated
   dependency dashes showing traffic direction, score-dial arc sweep,
   risk-bar growth, marquee, hover translations. Easing is one curve
   (`cubic-bezier(.22,1,.36,1)`) everywhere.
4. `prefers-reduced-motion` disables animation and reveals; the demo jumps
   to its final state. Focus is always visible (vermilion outline).

## Accessibility

Semantic landmarks, labelled controls, keyboard-selectable canvas nodes
(Enter/Space), aria-live captions and toasts, roles on tabs/switches,
contrast-checked text pairs, 40 px+ touch targets on primary actions,
no horizontal scrolling at 375 px.

## Anti-slop checklist (enforced)

No purple/blue palette, no gradients or gradient text, no glassmorphism, no
glowing blobs, no nested cards, no fake testimonials or invented customer
stats (the hero numbers are product facts: 500 runs, 7 kinds, 0 incidents
caused), no placeholder copy, no dead buttons — every control in the
workspace does the thing its label says.
