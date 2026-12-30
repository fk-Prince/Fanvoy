---
name: Fanvoy admin
description: A calm desk for the few people who decide about reports
colors:
  pink: "#FF5C9E"
  plum: "#2E0719"
  blush: "#FFE0EC"
  white: "#FFFFFF"
  data: "#F0478B"
  panel: "#FAF3F6"
  soft: "#6B4457"
  line: "#EADBE2"
  outline: "#9A7386"
  good: "#17653A"
  warn: "#7A4A00"
  stop: "#B3142B"
  ground-dark: "#1C040F"
typography:
  title:
    fontFamily: "Outfit"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  heading:
    fontFamily: "Outfit"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.3
  lead:
    fontFamily: "system-ui"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.53
  body:
    fontFamily: "system-ui"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.53
  small:
    fontFamily: "system-ui"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.38
rounded:
  field: "0.625rem"
  box: "0.875rem"
  full: "999px"
components:
  button-main:
    backgroundColor: "{colors.pink}"
    textColor: "{colors.plum}"
    rounded: "{rounded.field}"
    height: "2.75rem"
    padding: "0 1.25rem"
  button-stop:
    backgroundColor: "{colors.stop}"
    textColor: "{colors.white}"
    rounded: "{rounded.field}"
    height: "2.75rem"
    padding: "0 1.25rem"
  nav-item-current:
    backgroundColor: "{colors.blush}"
    textColor: "{colors.plum}"
    rounded: "{rounded.field}"
---

# Design System: Fanvoy admin

Written from the built pages. The values live in `app/assets/css/main.css`; the light ones are above, each has a dark one there.

## Overview

A task list, not a wall of numbers. A page opens with what waits for a person, then shows how things are. A plum rail holds the navigation, the page beside it is white with thin lines. The person reading may be tired and what they read may be ugly, so the page stays quiet and says plainly what each button does.

## Colors

- **Plum** is the rail, the text and the login panel. **Blush** marks where you are in the rail.
- **Pink** fills one button on a page, the one most people came for. Charts use **data**, a little darker, so that bars are clear on white.
- Never white text on pink, never pink text on white.
- **Green, amber and red** only for states, always with an icon and a word. Red fills only a button that takes something away.
- Dark has its own values, checked for contrast. It is not an inversion. The rail stays plum.

## Typography

Outfit for the page title and section headings, and for nothing else. Everything people read or press uses the font of their system, which has more scripts for names from everywhere. Five sizes and one for figures. Numbers in columns use `tabular-nums`. Nothing in capitals, no small label above a title.

Three sizes stand outside the scale on purpose: text in fields is 1rem (iPhones zoom in on anything smaller), the dates and top values of the chart are 0.75rem, and loading blocks have a 0.375rem corner because they stand for lines of text.

## Elevation

Flat. Lines separate rows, space separates sections (3.5rem, and 2rem below a page title). Only dialogs and short messages float, with one shadow; in the dark a thin line shows their edge.

## Components

- **Rows, not cards.** Lists and tables are rows between lines. The link covers the whole row. On a narrow screen a table row becomes a block with its labels.
- **Buttons:** `main` (one on a page), `plain`, `quiet` (in rows, underlined), `stop`. They keep their place while busy and say what is happening.
- **Status words:** a soft round label with an icon and a word from the server's own words.
- **Decision dialog:** the question with the name, what will happen, the reason, then the button with the same word as the question. For a suspension it says that nothing has happened until now. On a phone it rises from the bottom.
- **Thirty days:** measures under each other on one line of days. Pointing at a day, or the arrow keys, marks it in every row and reads it at the right. The same numbers are there as a table.
- **States:** quiet blocks while loading, a sentence with "Try again" on an error, and an empty text that says what it means.

## Do's and Don'ts

- Do put what needs a person first, and the oldest wait in words.
- Do show a time as "3 days ago" when it is about waiting, and as a date when it is about a record.
- Do give things vertical space before cutting words.
- Don't nest boxes, add tiles of big numbers, color for decoration, or gradients.
- Don't change, crop or redraw the logo files.
- Don't move things for show. Colors change in 150 ms, and motion stops when the system asks for it.
