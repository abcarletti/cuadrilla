---
name: stack-expo-rn
description: Checks for Expo and React Native mobile apps. Use it when the project's AGENTS.md declares cuadrilla:stack-expo-rn under "Cuadrilla stack" (or «Stack de cuadrilla»), or when working on an Expo or React Native app inside a project that uses cuadrilla.
---

# Expo / React Native stack

The architecture doctrine (native navigation, `@expo/ui`, NativeWind and CVA, feature vs shared) lives in the user
skill **`arquitectura-rn`**: it is invoked when starting the app, creating a screen or a component and is not duplicated
here. If it is not installed, the lead is told and the doctrine is not improvised. This skill adds only the check and
the control that cuadrilla demands. Interface design (`impeccable`, `DESIGN.md`) is in
`method/design.md` of the `cuadrilla` skill.

## Simulator check (required in every UI task)
iOS simulator **and** Android emulator, in light **and** dark, with screenshots to a file (never accessibility trees
in the context). Screenshots to an absolute path outside the repo (the session's scratchpad), as `method/design.md` asks.

```
xcrun simctl ui booted appearance dark        # or light
xcrun simctl io booted screenshot /absolute/path/scratchpad/ios-dark.png
adb shell "cmd uimode night yes"              # or no
adb exec-out screencap -p > /absolute/path/scratchpad/android-dark.png
```

- Four screenshots per new or redone screen: iOS and Android x light and dark, and one more for each empty,
  loading and error state.
- Also test with large system text and with a screen reader when the screen has its own controls.
- If the simulator does not start (it happens after updating Xcode or Expo), it is diagnosed and noted in `pendientes.md`;
  the check is not considered done with only the tests.

## Real traps of @expo/ui
- A conditional child inside a `Host` (or a native form container) is mounted **inside a fixed container**, never as
  a sibling that appears: on Android, Fabric takes out and puts back the siblings behind it and Compose
  recomposes them from scratch (icon flicker, lost state).
- A React Native view inside a native form goes in the slot the component offers for hosted views, not loose inside
  a `ScrollView` (it can collapse to zero height).
- What looks right on one OS can fail on the other: every screen is checked on both before the merge.

## Deprecated APIs
- `@typescript-eslint/no-deprecated` active (with project `parserOptions`) and in the check; also for the Expo,
  React Native and expo-router APIs. If the SDK only offers the deprecated version, a comment explains it.

## Dependencies
- Native library versions are pinned by the Expo SDK: they are added with `npx expo install <package>`, never with a
  blind `npm install`, and `npx expo install --check` must come out clean.
- A clean `npx expo-doctor` before closing a milestone.
- Dead code and unused dependencies: `npx knip` in the check. Each new native library requires measuring
  the footprint first (binary size, native modules, whether it needs a new development build).
- Development tools in `devDependencies`.

## Tests
- Components and hooks with the project's testing library, by visible behavior (roles, texts through i18n).
- Pure logic (calculations, formatting, state) in packages or modules with no React Native dependency, tested with
  the project's runner; what is native is verified in the simulator.
- Mobile e2e (Maestro, Detox...) only if the project declares it; it runs when closing a milestone.

## Before calling it done
Single check green, a clean `npx expo install --check` and the screenshots above reviewed; the rest (i18n, independent
design review) is in `method/design.md`.
