# Brand guide

## The idea

A red blood cell with a bridge across it. The bridge is cut out of the cell, so both sides are held together by it. The symbol has no cross, no drop and no heart, so it cannot be confused with the protected Red Cross and Red Crescent emblems.

## Files

| Use | File in `svg/` and `png/` |
|---|---|
| First choice | `logo-horizontal-color` |
| Narrow spaces | `logo-compact-color` |
| Centred, for example a cover | `logo-vertical-color` |
| Icon, avatar | `symbol-color` |
| Below 40 pixels | `symbol-small.svg`: thicker lines, one post |
| Dark background | the same name with `on-dark` |
| One colour, stamps, fax | the same name with `black` or `white` |

`icons/` has the Windows icon (16 to 256 pixels) and the favicon. `social/` has the picture for shared links.

## Rules

- Leave free space around the logo: at least a quarter of the symbol's height.
- Smallest size: 16 pixels for the symbol, 120 pixels wide for the horizontal logo.
- Do not rotate, stretch, outline, shade or recolour it. Do not put it on a busy picture without the dark layer.

## Colours

| Name | Value | Use |
|---|---|---|
| Cell red | `#d93045` | Symbol, the main button, emergencies |
| Night blue | `#0e1f33` | Dark areas, navigation |
| Ink | `#0d1c2f` | Text, wordmark |
| Mist | `#e9edf2` | Page background |
| White | `#ffffff` | Surfaces |

Status colours in the program: green `#239b70`, amber `#e0a32c`, blue `#3d86c9`. Always with a word next to them.

## Type

**Archivo** in three widths: wide for headlines and the wordmark, normal for reading, narrow for blood groups. **Noto Sans Arabic** for Urdu. Both are free (SIL Open Font License) and come with the program. Numbers in tables use figures of equal width.

## Changing the files

Everything comes from `source/build.py`. Change it and run `python3 brand-assets/source/build.py`.
