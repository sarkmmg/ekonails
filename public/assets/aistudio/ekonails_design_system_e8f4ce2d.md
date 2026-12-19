---
name: "EkoNails — Mobile Assistant Design System"
description: "Warm pearl & muted rose-terracotta mobile-first design system with Georgian script safety and dual light/dark polarity for EkoNails."
---

## Overview

EkoNails (`ეკო`) is a personal scheduling, route-costing, and client management assistant for a mobile pedicure and nail care specialist working on-call across Tbilisi and Georgia. The aesthetic pairs **Warm Minimalism** with **Tactile Utility**: warm pearl surfaces, crisp elevated cards, soft sand hairlines, and muted rose-terracotta accents that feel calm, boutique, and effortlessly legible between appointments.

Every layout is engineered for Georgian script (`ქართული`) safety at a `390x844` Android viewport: generous line heights, `min-w-0` flex containers, clean wrapping, and compact single-line labels that never collide or clip even at larger system font scales.

## Colors

The palette balances warm pearl (`#FAF8F5`) and deep espresso (`#2C221E`) in Light Mode with warm charcoal (`#161311`) and soft bone (`#F5EFEA`) in Dark Mode. Muted rose-terracotta (`#C87D6B` in light, `#D68A77` in dark) anchors primary actions, while semantic status colors—sage green (`ჩაეტევა`), warm amber (`მჭიდროა`), and soft crimson (`ვერ ეტევა`)—communicate schedule fit at a glance.

```yaml
colors:
  analytics-dark-start: "#2C221E"
  analytics-dark-end: "#45332C"
  on-analytics-dark: "#FAF8F5"
  light:
    primary: "#C87D6B"
    on-primary: "#2C221E"
    primary-deep: "#9E5645"
    on-primary-deep: "#FFFFFF"
    primary-container: "#FFEDE9"
    on-primary-container: "#542014"
    surface: "#FAF8F5"
    on-surface: "#2C221E"
    surface-card: "#FFFFFF"
    on-surface-card: "#2C221E"
    surface-variant: "#F3EDE6"
    on-surface-variant: "#66554F"
    outline: "#E9E2DA"
    fits: "#2E6B4B"
    on-fits: "#FFFFFF"
    fits-container: "#EAF5EE"
    on-fits-container: "#1E4A33"
    tight: "#9E5A14"
    on-tight: "#FFFFFF"
    tight-container: "#FDF3E6"
    on-tight-container: "#6B3C0A"
    conflict: "#B33636"
    on-conflict: "#FFFFFF"
    conflict-container: "#FCECEC"
    on-conflict-container: "#781D1D"
  dark:
    primary: "#D68A77"
    on-primary: "#211410"
    primary-deep: "#D68A77"
    on-primary-deep: "#211410"
    primary-container: "#4A261E"
    on-primary-container: "#FFDAD2"
    surface: "#161311"
    on-surface: "#F5EFEA"
    surface-card: "#211C19"
    on-surface-card: "#F5EFEA"
    surface-variant: "#2B2420"
    on-surface-variant: "#C7B8B0"
    outline: "#382F2B"
    fits: "#76C89B"
    on-fits: "#0F2E1E"
    fits-container: "#183325"
    on-fits-container: "#B9EBD0"
    tight: "#F0AE5B"
    on-tight: "#2E1A04"
    tight-container: "#362411"
    on-tight-container: "#FAD5A5"
    conflict: "#F08A8A"
    on-conflict: "#360D0D"
    conflict-container: "#3B1818"
    on-conflict-container: "#F9BDBD"
```

## Typography

**Noto Sans Georgian** serves as the primary typeface across all Georgian and bilingual UI text, chosen for its balanced letterforms and clear legibility at compact mobile sizes. **Inter** supports tabular numeric figures, currency (`₾`), and time ranges.

```yaml
typography:
  headline-lg:
    fontFamily: "Noto Sans Georgian"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-lg-mobile:
    fontFamily: "Noto Sans Georgian"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "Noto Sans Georgian"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 26px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Noto Sans Georgian"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Noto Sans Georgian"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Noto Sans Georgian"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Noto Sans Georgian"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Noto Sans Georgian"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Noto Sans Georgian"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Noto Sans Georgian"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 15px
    letterSpacing: 0.1px
  numeric-lg:
    fontFamily: "Inter"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: -0.3px
  numeric-md:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 700
    lineHeight: 20px
    letterSpacing: -0.1px
```

## Layout & Spacing

A single-column **Fluid Mobile Grid** (`390px` base width) with `16px` horizontal page margins and a strict `4px` / `8px` spacing rhythm. Cards use `16px` internal padding, `12px` vertical stack gaps, and `min-w-0` flex children so Georgian labels wrap gracefully without horizontal overflow.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 28px
  page-margin: 16px
```

## Elevation & Depth

Hierarchy relies on **tonal surface separation** and **1px hairline borders** (`outline`) rather than heavy drop shadows. Primary cards sit on crisp `#FFFFFF` (`#211C19` in dark mode) against the warm pearl (`#FAF8F5`) / charcoal (`#161311`) canvas. Only the elevated center `+` FAB and bottom sheet modals carry a soft, warm ambient shadow.

## Shapes

Softly rounded, approachable geometry: `16px` (`lg`) for primary cards and bottom sheets, `12px` (`md`) for KPI tiles and inputs, `8px` (`DEFAULT`) for nested service chips and action buttons, and `9999px` (`full`) for date pills, status badges, and the center `+` FAB.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Interactions feel immediate and tactile—button presses and theme toggles resolve in `120ms`, while bottom sheets and accordions decelerate smoothly over `220ms`. Nothing loops purely for decoration.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 160ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

Copy is written in clear, natural **Georgian** (`ქართული`) with concise action verbs (`დამატება`, `დაშლა`, `ჩაწერა`, `გადაწევა`). Numbers, prices (`₾`), durations (`წთ`), and distances (`კმ`) always use `tabular-nums` for clean vertical alignment.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
