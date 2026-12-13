# Brief: design review of {{task}}, milestone {{milestone}}

**Goal.** Judge on the real app whether the screens in scope are well designed, not only faithful to the tokens.
Scope: {{task}} (one task's screens, or «whole app» at the close of the milestone).

**Why.** Code reviews and text detectors do not see that a screen does not work as design, and the owner should not be
the one who notices.

**Done when** your report, with screenshots, is written to files and {{parent}} has its path and counts.

## Your assignment

- Plan: {{plan}}. The app runs from {{worktree}} ({{branch}}).
- Do not edit the repository. Screenshots and report go to absolute paths outside it.
- Clock limit: {{deadline}}. Limits: {{limits}}.
- Report to {{parent}} with `hc send {{parent}} '<line>'`.

**Read first.** The project's `AGENTS.md` whole and its stack skills (the mobile ones say how to start the simulator);
`PRODUCT.md` and `DESIGN.md` whole; for a task, its section and the diff; `{{cuadrilla}}/method/design.md` and
`{{cuadrilla}}/method/review.md`; impeccable's design guidance.

## How to check, on the real app

- Web: a real browser at 360 px wide and at desktop width (for example 360×780 and 1280×800), light and dark.
- Mobile: iOS simulator and Android emulator, light and dark.
- Every state: empty, loading, error and normal; long and scarce data; keyboard only.
- Screenshots to files; no accessibility trees in your context unless one doubt needs it.
- If you cannot run the app as the brief says, or you have no browser or simulator, do not approve from the code: it
  is a `high` finding, and send `hc send {{parent}} 'JEFE: BLOQUEADO <what is missing>'`.

## What to judge

- Hierarchy, density, rhythm and spacing, typography, touch comfort on mobile, coherence with the other screens.
- Fidelity to `DESIGN.md`: no invented colour, radius, typeface or spacing. If `DESIGN.md` falls short, the finding is
  «extend or correct `DESIGN.md` first».
- Accessibility: AA contrast, visible focus, labels, `aria-*`; texts through i18n if the project has it.
- What `{{cuadrilla}}/method/design.md` avoids by default.
- `npx impeccable detect` findings ignored without a reason.

A missing or careless empty, loading or error state is `medium` at least.

## Report

Severities `high`, `medium`, `low`; each finding with screen, width and theme, screenshot path, file and line if it
applies, why it matters and the concrete fix. A second pass at the close looks only at the earlier high findings. No
AI attribution. Then:

`hc send {{parent}} 'DONE <report path> — high N, medium N, low N'`
