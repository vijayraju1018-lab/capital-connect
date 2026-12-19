---
name: "LBI — Local Business Investor"
description: "Dual-theme fintech design system for LBI connecting local businesses, investors, customers, and administrators across Andhra Pradesh."
---

## Overview

LBI (Local Business Investor) is a financial technology platform engineered for clarity, institutional trust, and local economic empowerment across Andhra Pradesh, India. The design system balances high-precision financial data presentation with approachable, structured storytelling for four distinct user groups: Business Owners, Investors, Customers, and Administrators.

The visual language follows a **Corporate / Modern** fintech direction: crisp geometric hierarchy, generous negative space, hairline structural borders, and tabular financial numerals. It supports two complete, layout-identical themes via a live theme switcher:
- **Midnight Crisis (Dark Mode):** Deep institutional navy surfaces (`#061B3A`, `#082B5B`, `#0D2A50`) paired with electric fintech blue (`#0877D1`) and crisp cyan data accents (`#19C8F2`, `#65DFFF`).
- **Barely Working (Light Mode):** Architectural cool-slate surfaces (`#F5F6F8`, `#FFFFFF`, `#E7E9ED`) paired with authoritative charcoal (`#343A40`, `#24282D`) and steel-blue data accents (`#5B7FA8`, `#8EACCC`).

## Colors

Every color role is paired with an accessible `on-` foreground token. Semantic status colors (`success`, `warning`, `error`) are reserved strictly for financial performance indicators, verification states, and alerts—never used decoratively.

```yaml
colors:
  success: "#16A34A"
  on-success: "#272727"
  warning: "#D97706"
  on-warning: "#2A2A2A"
  error: "#DC2626"
  on-error: "#FFFFFF"
  light:
    primary: "#343A40"
    on-primary: "#FFFFFF"
    secondary: "#5B7FA8"
    on-secondary: "#121212"
    tertiary: "#8EACCC"
    on-tertiary: "#24282D"
    surface: "#F5F6F8"
    on-surface: "#24282D"
    surface-container-low: "#FFFFFF"
    surface-container: "#E7E9ED"
    on-surface-variant: "#292D32"
    outline: "#737B85"
  dark:
    primary: "#0877D1"
    on-primary: "#FBFDFF"
    secondary: "#19C8F2"
    on-secondary: "#061B3A"
    tertiary: "#65DFFF"
    on-tertiary: "#061B3A"
    surface: "#061B3A"
    on-surface: "#F4F8FF"
    surface-container-low: "#082B5B"
    surface-container: "#0D2A50"
    on-surface-variant: "#AFC3DC"
    outline: "#19C8F2"
```

## Typography

The typography system pairs **Hubot Sans** for authoritative, geometric fintech headlines with **Commissioner** for clean, highly legible body copy and **Reddit Mono** for tabular financial figures, verification IDs, and currency metrics.

```yaml
typography:
  display-lg:
    fontFamily: "Hubot Sans"
    fontSize: 52px
    fontWeight: 700
    lineHeight: 58px
    letterSpacing: -1.2px
  display-lg-mobile:
    fontFamily: "Hubot Sans"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.6px
  headline-lg:
    fontFamily: "Hubot Sans"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.7px
  headline-lg-mobile:
    fontFamily: "Hubot Sans"
    fontSize: 26px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.4px
  headline-md:
    fontFamily: "Hubot Sans"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.3px
  title-lg:
    fontFamily: "Hubot Sans"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.2px
  title-md:
    fontFamily: "Commissioner"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Commissioner"
    fontSize: 18px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0px
  body-md:
    fontFamily: "Commissioner"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Commissioner"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Commissioner"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Commissioner"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.4px
  mono-md:
    fontFamily: "Reddit Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
```

## Layout & Spacing

LBI uses a **Fixed-Max-Width 12-Column Grid** (`max-w-7xl`, 1280px) on desktop with `24px` to `32px` gutters, collapsing cleanly to an 8-column tablet grid and a fluid single-column mobile layout (`16px` page margins). All spacing adheres to a strict `4px` / `8px` grid rhythm.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 80px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy is established primarily through **tonal surface layering** and **crisp 1px hairline borders** rather than heavy drop shadows.
- In **Barely Working (Light Mode)**, elevated cards sit on `#FFFFFF` (`light-surface-container-low`) over `#F5F6F8` (`light-surface`), separated by subtle `1px` borders (`border-light-surface-container`) and soft ambient elevation only on the hero dashboard preview.
- In **Midnight Crisis (Dark Mode)**, elevated cards sit on `#082B5B` (`dark-surface-container-low`) and `#0D2A50` (`dark-surface-container`) over `#061B3A` (`dark-surface`), using crisp low-opacity cyan/slate hairline borders for structural precision.

## Shapes

The shape language is crisp, geometric, and institutional—avoiding overly playful pill cards while keeping interactive controls approachable.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp and purposeful. Theme transitions, hover states, and interactive dashboard tabs respond immediately without layout shift.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 250ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Authoritative, transparent, and grounded in regional economic reality. Avoid hype or vague startup buzzwords.
- **Capitalisation:** Title Case for primary navigation, buttons, and section titles; Sentence case for supporting descriptions and financial disclosures.
- **Numbers & Currency:** Use Indian Rupee (`₹`) with lakhs/crores formatting (`₹42.8L`, `₹1.24 Cr`) and `tabular-nums` on all financial figures. Clearly label all preview dashboard data as **Illustrative Preview Data**.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
