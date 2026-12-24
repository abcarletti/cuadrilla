# Design

**Goal.** Interfaces that are well designed, not only faithful to their tokens, checked on the real app before the
owner sees them.

**Why.** Code reviewers and text detectors do not notice that a screen does not work as design. Per-task reviews see
one screen at a time; consistency only shows across the whole app.

**Done when** every screen created or rebuilt in the milestone passed a design review, and, at the close of a
milestone with UI, the global design review of the whole app has no high or medium finding open.

This file applies only to projects with UI. There, impeccable is a requirement: its guidance is design knowledge, and
`npx impeccable detect <UI folders>` is a detector that belongs in the project check for web UI. A detector finding is
fixed, or ignored with `impeccable ignores` and a reason that the review mentions.

## Documents

- `PRODUCT.md` (what the product is and for whom) always; `DESIGN.md` (the visual world decided) when there is UI.
  Both are read before writing a component.
- If a task needs something `DESIGN.md` does not cover, or what it says can be better, `DESIGN.md` is extended or
  corrected first, consistently with the rest, and the commit says so. A style is never improvised in a component.

## Every UI task

1. Texts through the project's i18n system if it has one; no loose strings in components.
2. Mobile first and accessible: AA contrast, keyboard, visible focus, correct labels and `aria-*`, comfortable touch
   targets.
3. Before calling it done, check it for real:
   - web: a real browser at 360 px wide and at desktop width (for example 360×780 and 1280×800), light and dark;
   - mobile: iOS simulator and Android emulator, light and dark.
   Screenshots go to `.cuadrilla/reports/` of the main worktree. Cover empty, loading and error states, long and scarce data,
   and the keyboard.
4. Tasks of type `diseno` go to an executor with the `design` feature; `executors.mjs pick` enforces it.

## Design review per task

A design reviewer (`briefs/design-review.md`) reviews every task that creates or rebuilds a screen, besides the code
review. A small UI task (no new screen, component or layout: adjustments, removals, texts) gets by default one
independent reviewer for code and design, with the same real check.

## Global design review at the close

In a milestone with UI, after every task is merged and before `close-milestone`, a design reviewer of the highest
available level reviews the whole app, not only what is new (`briefs/design-review.md` with scope «whole app»). Its
high and medium findings are fixed as ordinary tasks. A second pass runs only if the first left high findings, and
looks only at those.

The owner does not see screens halfway through a milestone. If he asks to, tell him first that they are neither
finished nor reviewed.

**Avoided unless `DESIGN.md` decides otherwise:** Inter as the typeface, decorative gradients, gradient text, glow
shadows, everything inside cards, filler icons and texts, animation without purpose, any colour, radius, typeface or
spacing not in `DESIGN.md`.
