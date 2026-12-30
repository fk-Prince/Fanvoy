# Design

Use this with `design-quality.md`, which covers Impeccable and how to avoid a generic look.

Friendly, bold and calm to use. The brand color is loud, so keep layouts simple and let one pink element lead each screen.

## Colors

| Name | Value | Use |
|---|---|---|
| Pink | #FF5C9E | main button, selected state, highlights |
| Plum | #2E0719 | text, dark surfaces, text on pink |
| Pale pink | #FFE0EC | soft backgrounds and tags |
| White | #FFFFFF | main background, text on plum |

- Put plum text on pink. White text on pink is too hard to read.
- Do not use pink for text on white or pale pink. Use plum.
- Choose separate colors for success, warning and error, always with an icon or words.
- Support light and dark mode. In dark mode, use plum or a darker shade as the background and pink for highlights.
- Text needs a contrast of at least 4.5 to 1.

## Type

- Outfit for large titles (800) and section titles (600)
- Each platform's own font for body text, labels, fields and buttons, so the app feels native and covers more scripts
- Body text is at least 16, small labels at least 12
- Outfit does not cover every script. Fall back to the system font for names and languages it lacks.

## Layout

- Spacing in steps of 4; screen margins of 20
- Rounded corners: 12 for fields, 16 for buttons and cards, fully round for tags
- Lists with dividers for things people scan; cards only for things that stand apart
- One main button per screen, within thumb reach
- Use familiar platform behavior for menus, date pickers, sharing and going back

## Logo and icons

The symbol is a guitar pick that is also a map pin.

| File in `assets/` | Use |
|---|---|
| `app-icon-1024.png` | iOS icon and general app icon; keep the square corners |
| `play-store-512.png` | Google Play listing |
| `adaptive-foreground-1024.png` | Android adaptive icon, front layer |
| `adaptive-background-1024.png` | Android adaptive icon, back layer |
| `adaptive-monochrome-1024.png` | Android themed icon |
| `favicon.ico` | web |
| `logo-dark.svg` | full logo on light or pink backgrounds |
| `logo-white.png` | full logo on dark backgrounds |
| `symbol-pink.svg`, `symbol-dark.svg`, `symbol-white.svg` | symbol alone, and the splash screen |

Do not stretch, recolor, tilt or add effects to the logo. For the splash screen, put the pink symbol on plum.

## Words

- Short, clear and warm. It is about groups, not dating, so avoid flirty wording.
- Avoid slang and jokes that only work in one country.
- Say what happened and what to do next: "Couldn't send your request. Check your connection and try again."
- Proposed tagline, not final: "Find your group. Plan the trip. See the show."
