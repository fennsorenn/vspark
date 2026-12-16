# Designs & Themes {#looks}

Ein **Design** ist eine wiederverwendbare Gestaltung für eine Art von Element –
derzeit Rahmen; Chat-Overlays, Widgets und Textstile folgen. Ein **Theme** ist
eine benannte Sammlung von Designs deines Projekts mit gemeinsamen Werten, etwa
einer Akzentfarbe oder einer Schrift.

## Ein Design wählen {#picking}

Ein Element mit Designs zeigt in seinen Einstellungen eine **Design**-Liste.
Zuerst kommen die Designs aus den Themes deines Projekts, in der Reihenfolge
deiner Theme-Liste, dann die mitgelieferten. **Eigenes** heißt, dass das
Element statt eines Designs seinen eigenen Code verwendet.

Ein Element *folgt* seinem Design: Änderst du das Design, ändern sich alle
Elemente, die es verwenden.

## Woher ein Wert kommt {#sources}

Jeder Wert eines Designs hat ein kleines Symbol davor:

- **Palette** – der Wert kommt aus einem Theme (zum Beispiel die Akzentfarbe
  des Themes).
- **Pinsel** – der Wert kommt aus dem Design selbst.
- **Stift** (hervorgehoben) – du hast den Wert an diesem Element gesetzt. Er
  hat Vorrang vor Design und Theme.

Fahre mit der Maus über das Symbol, um zu sehen, woran der Wert gebunden ist.
Klicke ein hervorgehobenes Symbol, um deinen eigenen Wert zu entfernen: Das
Element folgt dann wieder dem Design (oder dem Theme).

Werte werden auf drei Ebenen gesetzt – Theme, Design, Element –, und jede Ebene
hat Vorrang vor der davor.

## Eigener Code {#custom}

**Code bearbeiten** macht aus einem Element deinen eigenen Code (**Eigenes**),
ausgehend vom Code seines Designs. Der Code hat zwei Teile:

- **CSS** – `:scope` ist der Kasten des Elements. Verwende die Werte des
  Designs als `var(--name)`, zum Beispiel
  `:scope { border: 4px solid var(--color); }`.
- **Template** (optional) – HTML in derselben Syntax wie bei Template-Ebenen.
  `${vars.title}` zeigt einen Wert, `${name}` den Namen des Elements und
  `<${Content} />` setzt den Inhalt des Elements ein (bei einem Rahmen um ein
  Bild: das Bild).

Ein Textwert darf `{name}` enthalten, das zum Namen des Elements wird – ein
Fensterrahmen mit dem Titel `{name}` zeigt „Gast-Kamera“ auf einer Ebene namens
Gast-Kamera.
