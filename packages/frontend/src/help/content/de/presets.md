# Vorlagen {#presets}

Mit Vorlagen kannst du einen Knoten oder eine Compose-Ebene — zusammen mit
all ihren Einstellungen — als wiederverwendbaren Baustein speichern. Einmal
gespeichert, kannst du dasselbe Setup mit einem einzigen Klick in jede Szene
einfügen, ohne alles von Grund auf neu konfigurieren zu müssen.

## Was ist eine Vorlage? {#what}

Eine Vorlage ist eine Momentaufnahme eines Szene-Knotens (z. B. eines Avatars,
einer Kamera oder eines Lichts) oder einer Compose-Ebene, einschließlich ihrer
Komponenten, Animationen und Eigenschaftswerte. Stell dir eine Vorlage als
Muster vor, das du in verschiedenen Projekten wiederverwenden kannst.

vspark enthält eine Reihe von **integrierten Vorlagen** für gängige Setups. Du
kannst auch eigene Vorlagen aus allem erstellen, was du bereits in einer Szene
eingerichtet hast.

## Eine Vorlage speichern {#saving}

1. Wähle im Szene-Graphen den Knoten oder die Compose-Ebene aus, die du
   speichern möchtest.
2. Öffne das Panel **Vorlagenbibliothek** und klicke auf **Speichern**.
3. Gib der Vorlage einen Namen und optional eine Beschreibung.
4. Wenn die Vorlage auf Asset-Dateien verweist (VRM-Modelle, Audioclips,
   Bilder), aktiviere **Assets einbetten**, um sie in die Vorlage zu bündeln —
   so funktioniert sie auch, wenn sie mit anderen Projekten geteilt wird. Lasse
   die Option deaktiviert, um die Dateigröße klein zu halten, wenn du die
   Vorlage nur im selben Projekt verwendest.
5. Klicke auf **Speichern** zur Bestätigung.

Die Vorlage erscheint nun im Bereich **Projekt** der Bibliothek.

Du kannst auch auf **Kopieren** klicken, um die aktuelle Auswahl als
einmalige Übertragung in die Zwischenablage zu kopieren, ohne eine benannte
Vorlage zu speichern.

## Eine Vorlage zum Projekt hinzufügen {#using}

Um eine Vorlage in die Szene einzufügen, klicke auf **Einsetzen** in der
entsprechenden Kachel der Bibliothek. Der Knopf bleibt ausgegraut, bis eine
passende Szene geöffnet ist (eine 3D-Szene für Szene-Knoten-Vorlagen, eine
Compose-Szene für Compose-Vorlagen). vspark platziert sie:

- als neuen Knoten unterhalb des aktuell gewählten Knotens, wenn es sich um
  eine **Szene-Knoten**-Vorlage handelt.
- als neue Ebene unterhalb der aktuell gewählten Ebene, wenn es sich um eine
  **Compose**-Vorlage handelt.

Integrierte Vorlagen funktionieren genauso — klicke einfach auf **Einsetzen**.

Mit **Aus Datei einfügen…** holst du außerdem den Inhalt einer `.json`-Datei,
die aus einem anderen vspark-Projekt exportiert wurde, und mit **Einfügen**
eine in die Zwischenablage kopierte Vorlage. Beides setzt die Objekte direkt
in die aktuelle Szene; eine Kachel in der Bibliothek entsteht dabei nicht —
um sie zu behalten, wähle das Eingefügte aus und klicke auf **Speichern**.

## Vorlagen in Themes {#themes}

**Theme** an einer Vorlage kopiert sie in ein Theme. Die Vorlagen eines
Themes stehen oben in der Bibliothek unter dem Namen des Themes und reisen
mit der Theme-Datei (siehe **Designs & Themes** → *Vorlagen in einem Theme*).
Ziehe eine Vorlage auf einen anderen Abschnitt, um sie zu verschieben; halte
**Strg** (**⌘** auf dem Mac), um sie zu kopieren (siehe **Designs & Themes**
→ *Dateien in einem Theme*).

## Mehrere Vorlagen auswählen {#select-several}

Klicke auf eine Kachel, um sie auszuwählen, mit **Strg**-Klick (**⌘** auf dem
Mac) fügst du eine hinzu oder entfernst sie, mit **Umschalt**-Klick wählst du
einen Bereich. **Strg+A** wählt alle aus, **Esc** hebt die Auswahl auf.

Ein Rechtsklick auf eine ausgewählte Kachel bietet Aktionen für alle:

- **… Vorlagen einsetzen** fügt jede ausgewählte Vorlage ein, eine nach der
  anderen.
- **Exportieren** lädt jede als eigene `.json`-Datei herunter.
- **Zu Theme hinzufügen** kopiert die ausgewählten Projekt-Vorlagen in ein
  Theme.
- **Verschieben nach** / **Kopieren nach** verschieben oder kopieren sie in
  ein Theme oder das Projekt. Ziehst du eine der ausgewählten Kacheln,
  wandern alle mit.
- **Löschen** (oder die **Entf**-Taste) fragt einmal nach und löscht dann
  alle. Vorlagen in einem Theme kommen mit Rückgängig zurück, im Projekt
  gespeicherte nicht. Integrierte Vorlagen lassen sich nicht löschen und
  bleiben außen vor.
