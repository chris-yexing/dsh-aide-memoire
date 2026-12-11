# Third-party notices

This project embeds the SVG path data of the following icons. The MIT license
below applies to those icon assets; the rest of this project is licensed under
the MIT license in [../LICENSE](../LICENSE).

## Phosphor Icons

- Icons used: `book-bookmark` in two weights — regular (inlined as
  `ICON_OUTLINE`, shown while the panel is unselected) and fill (inlined as
  `ICON_SOLID`, shown while `aria-current="page"` marks the panel selected).
- Source: <https://github.com/phosphor-icons/core> (`@phosphor-icons/core` 2.1.1)
- License: MIT
- Local modifications: on the regular weight, the eight corner arcs have their
  radius changed from 8 to 16 on the 256-unit grid (no coordinate is moved), and
  the viewBox is cropped to `8.5 8.5 239 239` so the glyph fills the 16px sidebar
  slot. The fill weight is upstream verbatim (it shares the same viewBox crop,
  which is a render-time setting, not path data). Path data is otherwise
  unmodified.

```
MIT License

Copyright (c) 2023 Phosphor Icons

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
