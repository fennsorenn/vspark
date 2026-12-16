# Looks & themes {#looks}

A **look** is a reusable design for one kind of element — today frames; chat
overlays, widgets and text styles follow. A **theme** is a named set of looks
of your project, with shared values such as an accent colour or a font.

## Picking a look {#picking}

An element that has looks shows a **Look** list in its settings. The looks of
your project's themes come first, in the order of your theme list, then the
built-in ones. **Custom** means the element uses its own code instead of a
look.

An element *follows* its look: change the look, and every element using it
changes too.

## Where a value comes from {#sources}

Every value of a look has a small icon in front of it:

- **Palette** — the value comes from a theme (for example the theme's accent
  colour).
- **Brush** — the value comes from the look itself.
- **Pen** (highlighted) — you set the value on this element. It overrides the
  look and the theme.

Hover the icon to see what the value is bound to. Click a highlighted icon to
remove your own value: the element then follows the look (or the theme)
again.

Values are set on three levels — theme, look, element — and each level
overrides the one before.

## Your own code {#custom}

**Edit code** turns an element into your own code (**Custom**), starting from
its look's code. The code has two parts:

- **CSS** — `:scope` is the element's box. Use the look's values as
  `var(--name)`, for example `:scope { border: 4px solid var(--color); }`.
- **Template** (optional) — HTML in the same syntax as template layers.
  `${vars.title}` shows a value, `${name}` the element's name, and
  `<${Content} />` places the element's content (for a frame on an image: the
  image).

A text value may contain `{name}`, which becomes the element's name — a window
frame titled `{name}` shows "Guest cam" on a layer named Guest cam.
