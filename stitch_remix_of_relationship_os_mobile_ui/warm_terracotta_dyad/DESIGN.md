---
name: Warm Terracotta Dyad
colors:
  surface: '#fff8f5'
  surface-dim: '#e0d8d5'
  surface-bright: '#fff8f5'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#faf2ee'
  surface-container: '#f4ece8'
  surface-container-high: '#eee7e3'
  surface-container-highest: '#e9e1dd'
  on-surface: '#1e1b19'
  on-surface-variant: '#59413a'
  inverse-surface: '#33302d'
  inverse-on-surface: '#f7efeb'
  outline: '#8d7168'
  outline-variant: '#e1bfb5'
  surface-tint: '#ac3400'
  primary: '#9b2f00'
  on-primary: '#ffffff'
  primary-container: '#c2410c'
  on-primary-container: '#ffece7'
  inverse-primary: '#ffb59d'
  secondary: '#695d4a'
  on-secondary: '#ffffff'
  secondary-container: '#f2e0c8'
  on-secondary-container: '#6f6350'
  tertiary: '#5a544f'
  on-tertiary: '#ffffff'
  tertiary-container: '#736c67'
  on-tertiary-container: '#f9efe8'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#ffdbd0'
  primary-fixed-dim: '#ffb59d'
  on-primary-fixed: '#390c00'
  on-primary-fixed-variant: '#832600'
  secondary-fixed: '#f2e0c8'
  secondary-fixed-dim: '#d5c4ad'
  on-secondary-fixed: '#231a0c'
  on-secondary-fixed-variant: '#504534'
  tertiary-fixed: '#eae1da'
  tertiary-fixed-dim: '#cec5bf'
  on-tertiary-fixed: '#1f1b17'
  on-tertiary-fixed-variant: '#4b4641'
  background: '#fff8f5'
  on-background: '#1e1b19'
  surface-variant: '#e9e1dd'
  bg-base: '#faf7f2'
  card-surface: '#ffffff'
  border-subtle: '#e7e5e4'
  text-primary: '#1c1917'
  text-muted: '#78716c'
  accent-ink: '#ffffff'
  status-error: '#dc2626'
typography:
  headline-xl:
    fontFamily: Vazirmatn
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 44px
  headline-xl-mobile:
    fontFamily: Vazirmatn
    fontSize: 26px
    fontWeight: '700'
    lineHeight: 36px
  headline-lg:
    fontFamily: Vazirmatn
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 34px
  headline-md:
    fontFamily: Vazirmatn
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 30px
  body-lg:
    fontFamily: Vazirmatn
    fontSize: 18px
    fontWeight: '400'
    lineHeight: 30px
  body-md:
    fontFamily: Vazirmatn
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 26px
  body-sm:
    fontFamily: Vazirmatn
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 22px
  label-lg:
    fontFamily: Vazirmatn
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 22px
  label-md:
    fontFamily: Vazirmatn
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 18px
  label-sm:
    fontFamily: Vazirmatn
    fontSize: 11px
    fontWeight: '600'
    lineHeight: 16px
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1rem
  gutter-desktop: 1.5rem
  margin: 1rem
  margin-desktop: 2rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
  space-2xl: 3rem
---

## Brand & Style

This design system embodies an intimate, serene, and deeply safe digital sanctuary dedicated to human relationship reflection and coaching. The brand personality is grounded, empathetic, and confidential—evoking the calming reassurance of sun-baked terracotta, warm parchment, and unhurried personal journaling. 

The aesthetic is built on **Organic Minimalism & Warm Tactility**:
- **Zero-clutter & Mindful Breathing Space:** High whitespace, generous internal padding, and lack of visual noise or intrusive badges to prevent emotional fatigue.
- **RTL-Native Human Touch:** Centered on natural right-to-left Persian phrasing and numbers, treating privacy as an architectural and visual guarantee rather than just a legal policy.
- **Earthy Warmth over Clinical Tech:** Substituting cold corporate grays and neon accents with organic terracotta clay, warm stone, and soft linen tones, fostering vulnerability, trust, and psychological safety.

## Colors

The palette draws directly from natural earthenware, sun-dried clay, and warm ivory paper to establish an emotional tone of privacy, stillness, and non-judgmental presence.

### Palette Architecture
- **Primary (`#c2410c` - Terracotta):** The decisive voice of connection. Used strictly for intentional primary actions, key call-to-actions, active selector states, and prominent focus highlights.
- **Secondary (`#ffedd5` - Warm Amber/Soft Peach):** The gentle container tone. Used for conversational self-message bubbles, active category pills, and selected rating values to signal comfort without high contrast shock.
- **Tertiary (`#78716c` - Warm Stone/Muted):** Used for metadata, solar calendar timestamps, helper notes, and deactivated structural outlines.
- **Neutral (`#1c1917` - Charcoal Stone):** The principal text color, providing high-contrast clarity against the warm ivory ground without the harshness of pure black.

### Application Guidelines
- Background base (`#faf7f2`) creates an ambient soft canvas; elevated containers and cards must always use pure card-surface (`#ffffff`) with subtle hairline outlines (`#e7e5e4`).
- Error state (`#dc2626`) is reserved strictly for destructive actions and validation gates.
- Contrast ratios must consistently exceed WCAG AA standards, preserving accessibility across high-glare mobile screens.

## Typography

Typography is built exclusively around **Vazirmatn**, optimized natively for Persian layout dynamics and RTL legibility.

### Rules & Localized Conventions
- **Directionality:** All layout containers default to `dir="rtl"`.
- **Numerals:** Numerical figures, time indicators, and scale ratings must render using native Persian figures (`۰۱۲۳۴۵۶۷۸۹`). Latin numerals are prohibited within body contexts, except for technical invite codes (`REL-XXXXXX`).
- **Dates & Clocks:** Dates are rendered via the Solar Hijri calendar using native Persian formatting.
- **Rhythm & Line Height:** Persian script demands taller leading than Latin scripts; body typography maintains generous vertical breathing room (`line-height` at 1.6x to 1.7x font size) to prevent diacritic and glyph clipping.

## Layout & Spacing

The layout operates on a **Centered Single-Column App Container** for personal mobile views (max width 480px) and expands to a structured **Multi-column Grid** (max width 1120px) for desktop analytics and researcher administrative spaces.

### Layout Principles
- **Mobile First PWA:** Outer margins on mobile are compact (`1rem`) to maximize card area, paired with sticky top navigation and bottom action tabs.
- **Desktop & Tablet Panels:** Breakpoint transitions at 768px and 1024px. The admin panel splits into responsive dual-column cards with `1.5rem` gutters.
- **Spatial Rhythm:** Built upon an 8px vertical baseline (`0.5rem` steps) with micro-adjustments for badges and form borders at `4px` (`0.25rem`).

## Elevation & Depth

This design system rejects deep drop shadows and heavy multi-layered z-index stacks in favor of **Tonal Surface Layering & Ghost Hairlines**.

### Elevation Strategy
- **Base Canvas:** The screen ground sits at `#faf7f2`.
- **Surface Elevation (Cards & Panels):** Raised elements sit directly on pure `#ffffff` with a crisp, low-contrast 1px border (`#e7e5e4`).
- **Tactile Floating Layer (Modals & Bottom Tab Bar):** Uses a warm, diffused ambient shadow: `box-shadow: 0 4px 20px -2px rgba(28, 25, 23, 0.05)`, softened by light background blurs (`backdrop-filter: blur(8px)` with semi-transparent background fill).
- **Interactive State Depth:** Focused cards and selected options gain an immediate 1.5px border highlight using the primary terracotta hue (`#c2410c`) rather than drop shadows.

## Shapes

The geometric signature is **Friendly, Organic Softness** calibrated at a standard radius of 16px (1rem).

- **Cards & Dialogs:** Consistent 16px border-radius (`rounded-lg`), delivering an inviting, pillowed feel that removes harsh industrial edges.
- **Pills & Selectors:** Floating status chips, scale buttons, and the dyad switcher capsule use fully rounded pill profiles (`9999px`).
- **Inputs & Textareas:** 12px to 16px radius to harmonize with card frames.

## Components

### Buttons
- **Primary Action:** Solid terracotta (`#c2410c`) background with white typography (`#ffffff`), 16px roundedness, generous vertical padding (`0.875rem`), and full tap width on mobile. No gradients.
- **Secondary & Ghost Actions:** Background `#ffedd5` with `#c2410c` text for secondary prompts, or transparent with `#e7e5e4` outline for neutral actions.
- **Interactive States:** Active state scales subtly (`scale(0.98)`) with slight darkening.

### Scale Rating Buttons (1 to 5)
- Circular buttons (48px diameter) arranged horizontally in RTL order.
- Inactive state: White fill with subtle `#e7e5e4` border and `#78716c` text.
- Active selected state: Terracotta background (`#c2410c`) with white text and a soft outline ring.

### Cards & Form Containers
- Clean white background (`#ffffff`), 1px border (`#e7e5e4`), and 16px border-radius.
- Internal padding of `1.25rem` to `1.5rem`.
- Active question card incorporates subtle terracotta tinting on accents and bold headline typography.

### Chat Bubbles (Dyad Coach)
- **User Bubble:** Right-aligned (originating from user side in RTL), soft warm amber fill (`#ffedd5`), dark charcoal text (`#1c1917`), 16px radius with rounded-br corner smoothed down.
- **Coach Bubble:** Left-aligned, white fill (`#ffffff`), subtle 1px border (`#e7e5e4`), charcoal text, 16px radius with rounded-bl corner smoothed down.

### Chips & Dyad Switcher
- Capsule pill shapes with soft grey or amber backgrounds (`#ffedd5`) and 12px typography.
- Dyad switcher header sits as an interactive pill with a mini chevron indicator.

### Input Fields & Textareas
- Off-white or crisp white backgrounds with 1px border (`#e7e5e4`).
- Focus state transition to `#c2410c` border with an inset focus ring (`outline: 2px solid rgba(194, 65, 12, 0.2)`).
- Invite code input: Centered LTR mono-spaced text style for clear token entry.

### Bottom Navigation Tab Bar
- Pinned to viewport bottom with sticky positioning, frosted white background (`rgba(255, 255, 255, 0.9)`), top border (`#e7e5e4`).
- Equal 4-tab layout with 24px icon targets, label text in Persian, and active state denoted by terracotta color and subtle dot indicators.