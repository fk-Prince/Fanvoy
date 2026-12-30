---
name: Fanvoy
description: Find your concert group and plan the trip together
colors:
  pink: "#FF5C9E"
  plum: "#2E0719"
  pale-pink: "#FFE0EC"
  white: "#FFFFFF"
typography:
  display:
    fontFamily: "Outfit"
    fontSize: "32px"
    fontWeight: 800
    lineHeight: 1.1
  title:
    fontFamily: "Outfit"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: "system"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  field: "12px"
  card: "16px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  screen: "20px"
  lg: "32px"
components:
  button-primary:
    backgroundColor: "{colors.pink}"
    textColor: "{colors.plum}"
    rounded: "{rounded.card}"
    height: "52px"
---

# Design System: Fanvoy

## Overview

Bold brand, calm app. Pink and plum make it recognizable, and the screens themselves stay quiet so that people can plan quickly. This is a starting point written before the app exists: update it from the real code after milestone 3.

## Colors

- **Pink:** the main action, the selected state and the meeting point. One leading use per screen.
- **Plum:** text, dark surfaces and text on pink.
- **Pale pink:** soft backgrounds, used sparingly.
- **White:** the main light background.

White text on pink and pink text on white both fail contrast. Use plum for both. Status colors are separate from the brand and always come with words or an icon. Dark mode has its own checked values; it is not an inversion.

## Typography

Outfit is for display and titles. Body text, labels, fields and controls use each platform's own font, which also covers more scripts. Sizes are starting points and must grow with the user's text size setting.

## Layout

A 4-step spacing scale, with more space above a heading than below it. Lines of text never touch: at least 4 between a label and its hint, 8 between lines that stand on their own, 16 above and below the text in a row, and 32 between form fields. Lists with dividers for concerts, groups and settings. Cards only for things that stand apart.

## Elevation & Depth

Flat. Separate areas with space and background tone. Use shadows only where the platform expects them.

## Shapes

Softly rounded, matching the logo. The pick shape is reserved for the logo and for real places on a map.

## Components

Use each platform's own switches, date pickers, menus, sheets and dialogs. Every control has pressed, disabled, loading and error states.

## Do's and Don'ts

- Do let the artist, city and date lead a concert page.
- Do write match reasons as short sentences.
- Don't nest cards or put an icon tile above every heading.
- Don't use gradients, glass effects or glowing shadows as decoration.
- Don't use emoji as icons.
- Don't redraw or recolor the logo.
