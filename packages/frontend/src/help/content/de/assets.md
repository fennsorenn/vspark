# Assets {#assets}

Der **Assets**-Bereich am unteren Rand des Editors ist dein Ausgangspunkt,
um eigene Dateien in vspark einzubinden. Einmal hochgeladen, überall nutzbar:
Dieselbe Datei kann mehreren Objekten in deiner Szene zugewiesen werden,
ohne erneut hochgeladen zu werden.

## Was sind Assets? {#what}

Assets sind Dateien, die du einem Projekt hinzufügst, damit vspark sie
verwenden kann. Sie bleiben im Projekt gespeichert und stehen dir in allen
Sitzungen zur Verfügung. Folgende Dateitypen werden unterstützt:

- **3D-Modelle / VRM** — dein Avatar oder andere 3D-Objekte (`.vrm`, `.glb`, `.gltf`).
- **Animationen** — Bewegungsdaten, die auf einen Avatar oder ein Modell angewendet werden (`.fbx`, `.bvh`).
- **Bilder** — Standbilder als Texturen, Overlays oder Szenenhintergrund (`.png`, `.jpg`, `.webp`, `.gif` und mehr).
- **Videos** — Videoclips in der Szene oder in der Compose-Ansicht (`.mp4`, `.webm`, `.mov` und mehr).
- **Audio** — Sounddateien, die als Teil der Szene abgespielt werden (`.mp3`, `.wav`, `.ogg` und mehr).

Dateien können auch einem Theme gehören: Dann stehen sie im eigenen
Abschnitt des Themes und reisen mit seiner Theme-Datei. Ziehe eine Datei auf
einen Abschnitt, um sie zu verschieben (siehe **Designs & Themes** →
*Dateien in einem Theme*).

## Dateien hochladen {#uploading}

Es gibt zwei Wege, Dateien in den Assets-Bereich zu laden:

1. **Drag-and-Drop** — ziehe eine oder mehrere Dateien aus deinem
   Dateimanager und lasse sie irgendwo auf dem Assets-Bereich fallen. vspark
   erkennt den Dateityp automatisch und wechselt nach dem Hochladen zum
   richtigen Reiter.
2. **Hochladen…** — die Schaltfläche am rechten Ende der Reiterleiste, auf
   jedem Reiter. Es öffnet sich ein Datei-Dialog, in dem du eine oder mehrere
   Dateien jeder Art wählen kannst (Modelle, Animationen, Bilder, Videos,
   Audio); vspark erkennt den Typ jeder Datei und wechselt nach dem Hochladen
   zum richtigen Reiter. Eine `.zip` mit einem Live2D-Modell wird entpackt und
   als dieses Modell hochgeladen.

Das **▾** neben **Hochladen…** öffnet ein Menü:

- **Dateien…** — derselbe Dialog wie **Hochladen…**.
- **Live2D hochladen** — wählt einen Live2D-Modell**ordner** (siehe
  [Live2D](topic:live2d#uploading)).
- **Live2D-Zip** — wählt ein gezipptes Live2D-Modell; vspark entpackt es für
  dich.

Während des Hochladens zeigt die Schaltfläche **Wird hochgeladen…** — bei
mehreren Dateien zeigt **Lade 2 von 5 hoch…**, wie weit der Stapel ist. Einen
Prozentwert pro Datei gibt es nicht; ein großes Modell oder Video kann also
eine Weile bei einer Datei bleiben. Schlägt das Hochladen einer Datei fehl,
nennt eine Meldung die Datei und den Grund; über **Details** in der Meldung
siehst du die technische Ursache.

Dateien, die du in den Ordner des Projekts im
`uploads`-Ordner von vspark kopierst (zum Beispiel `uploads/<Projekt>/audio/`), erscheinen
nach etwa einer Sekunde von selbst im Assets-Bereich — ohne Neustart. Ersetzt
du dort eine Datei, wird sie ebenfalls aktualisiert. Löschst du dort eine Datei,
bleibt ihre Karte erhalten und zeigt **Datei fehlt**: Lege die Datei wieder an
dieselbe Stelle, dann funktioniert alles, was sie verwendet, wieder. Um eine
Datei endgültig zu entfernen, lösche sie im Assets-Bereich.

Du kannst Bilddateien auch **direkt auf den 3D-Viewport ziehen** — jedes Bild
wird hochgeladen und in einem Schritt als Billboard (Bildebene) zur Szene
hinzugefügt.

## Asset-Kategorien {#kinds}

Der Bereich ist in Reiter unterteilt, einen pro Dateityp:

| Reiter | Inhalt | Verwendung |
|--------|--------|-----------|
| **Modelle** | `.vrm`, `.glb`, `.gltf` | Dein Avatar und andere 3D-Objekte |
| **Animationen** | `.fbx`, `.bvh` | Bewegungsclips für einen Avatar |
| **Bilder** | `.png`, `.jpg`, `.webp`, `.gif`, … | Overlays, Texturen, Szenenhintergrund |
| **Videos** | `.mp4`, `.webm`, `.mov`, … | Video-Objekte oder Compose-Ebenen |
| **Audio** | `.mp3`, `.wav`, `.ogg`, … | Hintergrundmusik oder Soundeffekte |

Mit dem Suchfeld rechts in der Reiterleiste kannst du innerhalb eines
Reiters suchen — praktisch, wenn du viele Dateien verwaltest. Die Suche
funktioniert auf diesen fünf Datei-Reitern; auf den anderen Reitern bleibt das
Feld an seinem Platz, ist aber ausgegraut.

## Die Reiter des Bereichs {#tabs}

Die Reiter oben im Bereich sind gruppiert:

- **Hinzufügen** — **Erstellen**, also alles, was du zur Szene hinzufügen
  kannst.
- **Dateien** — **Modelle**, **Animationen**, **Bilder**, **Videos** und
  **Audio**.
- **Anhängen** — **Verhalten** und **Effekte**, die zum ausgewählten Objekt
  hinzukommen.
- **Bibliotheken** — **Vorlagen** und **Designs**.
- **Timeline** steht am Ende.

Der offene Reiter ist gefüllt und blau unterstrichen. Ein kleiner gelber Punkt
hinter dem Namen eines Reiters bedeutet, dass er zum ausgewählten Objekt passt
— wählst du einen Avatar, bekommt **Animationen** einen Punkt, wählst du eine
Kamera, bekommt ihn **Effekte**. Rechts stehen immer an derselben Stelle das
Suchfeld, **Hochladen…** und das **?** für den offenen Reiter.

Solange links **Compose** offen ist, zeigt der Bereich nur, was eine
Compose-Szene nutzen kann: Aus **Erstellen** wird **Ebenen**, und **Modelle**,
**Animationen**, **Verhalten** und **Effekte** sind ausgeblendet. Hattest du
einen davon offen, kommt er zurück, sobald du wieder zu **Bühne** wechselst.
Schickt dich etwas zu einem ausgeblendeten Reiter — zum Beispiel das
Hochladen eines Modells oder **Wählen…** für ein Modell in den Eigenschaften —,
wechselt die linke Seite zu **Bühne**, damit der Reiter erscheinen kann.

## Ein Asset in der Szene verwenden {#using}

Sobald eine Datei hochgeladen ist, kannst du sie auf verschiedene Arten
nutzen:

- **In die Szene ziehen** — ziehe eine Asset-Karte aus dem Bereich auf den
  Szenenbaum links oder in das 3D-Ansichtsfenster. Ein neues Objekt wird
  automatisch für dich erstellt.
- **Zur 3D-Szene hinzufügen / Zur Compose-Szene hinzufügen** — die
  Hauptschaltfläche einer Karte sagt, wohin die Datei kommt. Zeigt die linke
  Seite die **Bühne**, landet die Datei in der 3D-Szene (ein Modell oder
  Avatar, ein Bild als Billboard, ein Video- oder Audio-Objekt). Zeigt sie
  **Compose**, wird ein Bild, Video oder Audio zu einer Ebene in der offenen
  Compose-Szene.
- **Als Idle setzen** — die Hauptschaltfläche einer Animationskarte. Sie
  spielt den Clip als Idle-Schleife des ausgewählten Avatars. Solange kein
  Avatar und kein Modell ausgewählt ist, ist sie ausgegraut, und ihr Tooltip
  sagt, was du auswählen musst.
- **⋯ (Weitere Aktionen)** — öffnet dasselbe Menü wie ein Rechtsklick auf
  die Karte:
  - **Auf [Name] anwenden** tauscht Modell, Textur, Video, Audio oder
    Live2D-Modell des ausgewählten Objekts aus (oder die Quelle der
    ausgewählten Ebene).
  - **Als Basis setzen** (Animationen) macht den Clip zur Schleife, auf die
    Live-Tracking stapelt.
  - **Als Hintergrund** (Bilder, mit ausgewählter Kamera) nutzt das Bild als
    Hintergrund dieser Kamera.
  - **Verschieben nach** / **Kopieren nach** in ein Theme und **Datei
    löschen…**.

Ein Anwenden-Eintrag erscheint nur im Menü, wenn die passende Art von Objekt
ausgewählt ist. Lässt er sich noch nicht nutzen, ist er ausgegraut, und sein
Tooltip sagt, was du auswählen musst — bei einem Bild zum Beispiel ein
Billboard, ein Partikelsystem oder eine Kamera.

## Mehrere Dateien auswählen {#select}

Im Assets-Bereich kannst du mit mehreren Dateien gleichzeitig arbeiten:

- **Klicke** auf eine Karte, um sie auszuwählen. Mit **Strg-Klick**
  (**⌘-Klick** auf dem Mac) fügst du eine Karte hinzu oder nimmst sie wieder
  heraus; **Umschalt-Klick** wählt alle Karten zwischen der zuletzt
  angeklickten und dieser aus. **Strg+A** wählt alle angezeigten Karten aus.
- Klicke auf eine freie Stelle oder drücke **Esc**, um die Auswahl
  aufzuheben.
- **Ziehe** eine der ausgewählten Karten auf den Abschnitt eines Themes, um
  alle dorthin zu verschieben; halte beim Ablegen **Strg** gedrückt, um sie
  stattdessen zu kopieren.
- **Rechtsklicke** auf eine ausgewählte Karte oder klicke ihr **⋯** an:
  **Verschieben nach**, **Kopieren nach** und **Löschen** gelten für alle
  ausgewählten Dateien.
- **Strg+Z** macht das Verschieben oder Kopieren mehrerer Dateien in einem
  Schritt rückgängig (beim Kopieren werden die Kopien wieder gelöscht).
  Löschen lässt sich nicht rückgängig machen, deshalb fragt vspark vorher
  nach.
- Ausgewählt bleiben nur die Karten, die du siehst: Ein Tab-Wechsel, eine
  Suche oder ein eingeklappter Abschnitt hebt die Auswahl der verborgenen
  Karten auf.
