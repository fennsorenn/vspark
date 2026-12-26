# Licht {#lighting}

Ein Licht-Knoten beleuchtet die Szene. Wähle ein Licht im Szenen-Graphen aus und bearbeite seine Parameter im Bereich **Eigenschaften**. Materialien im Toon-Stil (MToon) ignorieren Szenenlichter weitgehend, während realistische [Materialien](topic:materials#mode) vollständig auf sie reagieren.

## Lichttyp {#type}

Legt das physikalische Verhalten des Lichts fest.

![Lichttypen](/help/diagrams/light-types.svg)

*1 — Point: Licht strahlt von einer Position in alle Richtungen. 2 — Directional: parallele Strahlen aus der Ferne, wie Sonnenlicht. 3 — Spot: ein Lichtkegel, ausgerichtet durch Drehen des Knotens. (Ambient fügt gleichmäßiges Fülllicht aus allen Richtungen hinzu und hat keine Abbildung.)*


- **Point** — strahlt Licht von einem einzelnen Punkt in alle Richtungen aus, wie eine Glühbirne. Die Helligkeit nimmt mit der Entfernung ab. Standard.
- **Directional** — wirft parallele Strahlen aus unendlicher Entfernung, wie Sonnenlicht. Jede Fläche im gleichen Winkel erhält dieselbe Intensität, unabhängig davon, wie weit sie vom Positionsmarker des Lichts entfernt ist. Ausgerichtet wird es durch Drehen des Knotens; ein neues zeigt senkrecht nach unten. Die Position beeinflusst trotzdem die Schattenberechnung, da sie die Schattenkaamera-Platzierung bestimmt.
- **Ambient** — fügt allen Flächen gleichmäßig eine konstante Grundhelligkeit aus allen Richtungen hinzu. Kann keine Schatten werfen. Verwende es, um zu verhindern, dass eine Szene vollständig dunkel wird.
- **Spot** — strahlt einen Lichtkegel von einem Punkt aus, wie ein Bühnenstrahler. Die Ausrichtung wird durch Drehen des Knotens gesteuert.

## Farbe {#color}

Der Farbton des Lichts. Klicke auf das Farbfeld, um den Farbwähler zu öffnen. Standard ist Weiß (`#ffffff`). Ein warmes Orange simuliert Glühlampen; ein kühles Blau-Weiß simuliert bedecktes Tageslicht. Eine Automatisierung kann ein Licht, solange sie läuft, in den Farben deines Themes färben — siehe [Lichter in Theme-Farben](topic:logic#colour-lights).

## Intensität {#intensity}

Die Helligkeit des Lichts. `0` bedeutet aus; `1` ist der Standardwert; Werte über `1` sind gültig und überbelichten nahe Flächen bei realistischen Materialien. Anpassung in Schritten von `0,1`. Für einen neutralen Studio-Look ist ein gerichtetes Hauptlicht bei etwa `1,0` kombiniert mit einem Umgebungslicht bei `0,3–0,5` ein häufiger Ausgangspunkt.

## Schatten {#shadows}

Steuert, ob dieses Licht Schatten berechnet und auf die Szene wirft. Dieser Abschnitt ist für Ambient-Lichter ausgeblendet, da diese keine Richtung haben und keine Schatten erzeugen können.

**Schatten werfen** (Kontrollkästchen) — aktiviert die Schattenberechnung für dieses Licht. Schatten sind standardmäßig deaktiviert. Schatten erscheinen in der Ausgabe nur, wenn auch die aktive Kamera ihre eigene Schatteneinstellung aktiviert hat (siehe Kamera-Eigenschaften). Bei aktivierten Schatten werden drei Unteroptionen angezeigt:

- **Schattenauflösung** — die Auflösung der Schattentextur in Pixeln (quadratisch). Optionen: 512, 1024 (Standard), 2048, 4096. Höhere Werte erzeugen schärfere Schattenkanten auf Kosten von GPU-Speicher. Für die meisten Stream-Anwendungsfälle ist 1024 ausreichend; verwende 2048, wenn Schattenkanten zu grob wirken.
- **Versatz (Bias)** — ein kleiner Tiefenversatz beim Schatten-Lookup, um „Shadow Acne" (dunkle Wellenartefakte auf beleuchteten Flächen) zu reduzieren. Standard ist `-0,0005`. Bei Acne den Wert etwas negativer setzen (z. B. `-0,001`). Bei „Peter-Panning" (Schatten lösen sich von Objekten) den Wert näher an null verschieben.
- **Schattenbereich** (nur Directional-Lichter) — die halbe Ausdehnung des orthografischen Schattenfrustums in Welteinheiten. Standard `10`. Alles innerhalb dieses Quadrats, zentriert auf die Position des Lichts und in seine Richtung ausgerichtet, kann Schatten empfangen. Falls entfernte Objekte keinen Schatten haben, den Wert erhöhen; falls die Schattendetails grob wirken, den Wert verringern.

## Standardlicht und Arbeitslicht {#work-light}

Eine Szene ohne eigene Lichter bekommt ein Standardlicht – ein weiches
Umgebungslicht und ein Licht von oben –, damit sie nie schwarz ist: im Editor,
auf Viewer-Seiten und in Kameraansichten. Sobald die Szene ein Licht hat,
beleuchten nur noch deine Lichter (und die Umgebungsbeleuchtung) sie.

Die Glühbirnen-Schaltfläche unten in der 3D-Ansicht schaltet das
**Arbeitslicht** ein: das Standardlicht zusätzlich zu deinen eigenen Lichtern,
damit du beim Einrichten einer dunklen oder farbigen Szene etwas siehst. Es wirkt
nur in der 3D-Ansicht des Editors – Viewer, Kameraansichten und dein Stream sehen
es nie. Dieser Browser merkt sich die Einstellung.
