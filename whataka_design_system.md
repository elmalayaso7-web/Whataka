---
name: "Whataka Purple Android"
description: "WhatsApp-inspired dark purple Android design system for Whataka P2P encrypted messaging, WebRTC calls, and WTK mining."
---

## Overview

Whataka Purple Android blends the familiar, effortless ergonomics of WhatsApp on Android with a deep royal-purple dark mode and warm mango-gold accents. Designed for Spanish-speaking mobile users who value privacy, instant P2P communication, and on-chain WTK rewards, the interface feels crisp, tactile, and trustworthy.

## Colors

The system defaults to **dark mode** (WhatsApp Android dark theme reimagined in deep obsidian-purple). Surfaces step outward from `#15121B` (main chat & list canvas) to `#1D1A24` (app bar & bottom navigation) and `#221E28` / `#2C2833` (cards, message input pill, incoming bubbles). Vibrant royal purple (`#7C3AED`) powers primary actions, FABs, unread badges, and outgoing chat bubbles, while soft lavender (`#D2BBFF`) provides high-contrast icons and active tab highlights. Warm mango gold (`#E5B758`) and WhatsApp-style online green (`#25D366`) are reserved for status, WTK rewards, and active indicators.

```yaml
colors:
  accent-gold: "#E5B758"
  online: "#25D366"
  light:
    primary: "#630ED4"
    on-primary: "#FFFFFF"
    primary-container: "#7C3AED"
    on-primary-container: "#EDE0FF"
    secondary: "#6A4FA0"
    on-secondary: "#FFFFFF"
    secondary-container: "#C4A7FF"
    on-secondary-container: "#523787"
    tertiary: "#7D3D00"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#A15100"
    on-tertiary-container: "#FFE0CD"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#FEF7FF"
    on-background: "#1D1A24"
    surface: "#FEF7FF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F9F1FF"
    surface-container: "#F3EBFA"
    surface-container-high: "#EDE5F4"
    surface-container-highest: "#E8DFEE"
    on-surface: "#1D1A24"
    on-surface-variant: "#4A4455"
    outline: "#7B7487"
    outline-variant: "#CCC3D8"
  dark:
    primary: "#D2BBFF"
    on-primary: "#3F008E"
    primary-container: "#7C3AED"
    on-primary-container: "#EDE0FF"
    secondary: "#D2BBFF"
    on-secondary: "#3B1E6F"
    secondary-container: "#523787"
    on-secondary-container: "#C3A6FF"
    tertiary: "#FFB784"
    on-tertiary: "#4F2500"
    tertiary-container: "#A15100"
    on-tertiary-container: "#FFE0CD"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#15121B"
    on-background: "#E8DFEE"
    surface: "#15121B"
    surface-container-lowest: "#100D16"
    surface-container-low: "#1D1A24"
    surface-container: "#221E28"
    surface-container-high: "#2C2833"
    surface-container-highest: "#37333E"
    on-surface: "#E8DFEE"
    on-surface-variant: "#CCC3D8"
    outline: "#958DA1"
    outline-variant: "#4A4455"
```

## Typography

**Red Hat Text** gives app headers, chat names, and splash branding a clean geometric Android presence. **Radio Canada Big** keeps message bubbles, subtitles, and settings descriptions legible at compact mobile sizes. **Source Code Pro** renders Peer IDs (`wt1…`), Polygon contract addresses, and WTK mining telemetry with `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Red Hat Text"
    fontSize: 36px
    fontWeight: 800
    lineHeight: 42px
    letterSpacing: 1.5px
  display-lg-mobile:
    fontFamily: "Red Hat Text"
    fontSize: 28px
    fontWeight: 800
    lineHeight: 34px
    letterSpacing: 1.2px
  headline-lg:
    fontFamily: "Red Hat Text"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: 0px
  headline-lg-mobile:
    fontFamily: "Red Hat Text"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Red Hat Text"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0.1px
  body-md:
    fontFamily: "Radio Canada Big"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0.1px
  body-sm:
    fontFamily: "Radio Canada Big"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.2px
  label-lg:
    fontFamily: "Red Hat Text"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Red Hat Text"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Mobile-first Android layout (`390px` viewport) built on a strict 4px/8px grid. Top app bars are `56px` tall, bottom navigation bars are `64px` tall with safe-area padding, and list rows use `16px` horizontal padding with `12px` internal gaps.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 16px
```

## Elevation & Depth

Hierarchy relies on tonal surface stepping (`surface` → `surface-container-low` → `surface-container` → `surface-container-high`) and hairline `outline-variant` dividers (`1px`) rather than heavy drop shadows. Only the floating action button (FAB) and modal sheets carry subtle elevation shadows.

## Shapes

WhatsApp Android Material 3 geometry: circular `9999px` avatars and FABs (or `16px` squircle FABs), `24px` pill search and message inputs, `16px` cards and chat bubbles (`4px` tail corner on the active speaker side).

```yaml
rounded:
  sm: 4px
  DEFAULT: 12px
  md: 16px
  lg: 20px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Snappy Android Material transitions: `100ms` tap feedback on list rows and icon buttons, `220ms` decelerating slide for screen transitions (`chat-screen`, `sala-screen`), and `450ms` fade-out on the splash cover. Respects `prefers-reduced-motion`.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

All user-facing copy is in natural **Spanish** (`Whataka`, `Chats`, `Novedades`, `Llamadas`, `Minería`, `Ajustes`, `Manual`, `SOMOS LA PEPA DEL QUESO`). Tone is direct, friendly, and privacy-confident. Action labels use clear verbs (`Activar`, `Firmar y Reclamar WTK`, `Conectar cartera`, `Enviar`). Timestamps use `HH:MM` 24h format with `tabular-nums`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **List** → `@components/list.html` — `list-single`, `list-two-line`, `list-leading-icon`, `list-trailing-action`, `list-interactive`, `list-interactive-2`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
