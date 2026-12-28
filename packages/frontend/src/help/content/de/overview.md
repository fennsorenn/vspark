# Willkommen bei vspark {#overview}

vspark verwandelt echte Bewegung in eine 3D-Figur auf dem Bildschirm. Du
bringst Bewegung herein (von einer Webcam, einem Smartphone oder Tracking-
Hardware), richtest sie auf einen virtuellen Avatar, und vspark streamt das
Ergebnis in eine Ansicht, die du aufnehmen oder live zeigen kannst.

Du brauchst keinerlei technisches Vorwissen, um loszulegen — diese Anleitung
erklärt jeden Teil in einfacher Sprache. Achte auf die kleinen **?**-Schaltflächen
in der App: Fahre mit der Maus darüber für einen kurzen Hinweis, oder klicke für
die ausführliche Erklärung.

## Die wichtigsten Bereiche {#pieces}

vspark ist in vier Bereiche unterteilt. Die Tabs auf der linken Seite wechseln
zwischen ihnen:

- **[Bühne](topic:scene)** — die 3D-Welt. Dein Avatar, die Kameras und die
  Lichter befinden sich hier. Das ist es, was deinem Publikum gezeigt wird.
  Darin arbeitest du mit:
  - deinem **[Avatar](topic:avatar)** — der Figur selbst: wie sie geladen
    wird, sich bewegt, Mimik zeigt und aussieht;
  - **[Verhalten](topic:behaviors)** — den „Antrieben“, die an einem Knoten
    hängen und Dinge bewegen, etwa das Auslesen deiner Webcam oder deines
    Mikrofons.
- **[Komposition](topic:compose)** — eine 2D-Ebenen-Anordnung über der 3D-Szene
  (Overlays, Bilder, Webcam-Rahmen) für dein fertiges Stream-Layout.
- **[Logik](topic:logic)** — optionale Automatisierung: lass Dinge als Reaktion
  auf Ereignisse geschehen (zum Beispiel eine Chat-Nachricht oder eine
  Kanal-Belohnung).
- **[Aktionen](topic:actions)** — fertige Automatisierungen für typische
  Stream-Momente, per Formular statt durch Verbinden von Knoten eingerichtet:
  ein Hotkey, der einen Clip abspielt, ein Chat-Befehl, der antwortet.

## Eine typische erste Sitzung {#first-session}

1. Füge auf der Bühne einen **Avatar** hinzu und lade eine `.vrm`-Figurendatei.
2. Hänge ein **Verhalten** an, das deine Bewegung erfasst (Webcam-Tracking oder
   VMC).
3. Sieh zu, wie dein Avatar in der Ansicht zum Leben erwacht.
4. Füge optional **Logik** und **Compose**-Ebenen hinzu, um auf deinen Stream zu
   reagieren.

Jeder dieser Schritte hat eine eigene Seite in dieser Anleitung — nutze die
Themenliste links oder die **?**-Schaltflächen neben den Bedienelementen in der
App.

## Ton im Editor {#editor-audio}

Der Editor ist anfangs stumm, damit du arbeiten kannst, ohne jeden Sound und
jeden Alert zu hören. Der Knopf **Ton aus / Ton an** in der oberen Leiste
schaltet das für diesen Editor-Tab um: Audio- und Videoobjekte, Sounds aus
Aktionen und die Sprachausgabe. Viewer spielen Audio immer ab, egal was der
Knopf anzeigt.

## Sprache ändern {#language}

Nutze die Sprachauswahl in der oberen Leiste, um zwischen **English** und
**Deutsch** zu wechseln. Deine Wahl wird beim nächsten Öffnen von vspark
gespeichert.

## Was sich der Editor merkt {#remembered}

Der Editor merkt sich in diesem Browser, welche Abschnitte, Gruppen und Zweige
im Baum du auf- oder zugeklappt hast: Nach einem Neuladen sehen sie genauso
aus. Abschnitte, die jedes Objekt hat (zum Beispiel **Materialien**), merkt er
sich einmal für alle Objekte; Zweige im Baum, Material-Slots und Knochen jeweils
für sich. Ein anderer Browser oder Computer fängt mit seinen eigenen an.

## Ein Projekt umbenennen {#rename}

Klicke auf der Startseite in der Karte eines Projekts auf seinen Namen (oder
öffne das Menü **⋯** der Karte und wähle **Umbenennen…**) und tippe den neuen
Namen; **Enter** übernimmt ihn, mit **Esc** bleibt alles, wie es war. Klicke
auf die Beschreibung, oder auf **Beschreibung hinzufügen**, wenn es noch keine
gibt (oder wähle **Beschreibung bearbeiten…** im Menü **⋯**), um sie zu
ändern; **Strg+Enter** oder ein Klick daneben übernimmt sie.

Um ein Projekt zu löschen, wähle **Projekt löschen…** im Menü **⋯** seiner
Karte. vspark fragt vorher nach, denn ein gelöschtes Projekt lässt sich nicht
zurückholen. Exportiere es vorher, wenn du es vielleicht noch brauchst (siehe
[Projekte exportieren und importieren](#export-import)).

Solange es noch keine Projekte gibt, bietet die Startseite **+ Neues Projekt**,
**Ein Projekt importieren…** und einen Link zu
[Eine typische erste Sitzung](#first-session).

## Aktive und inaktive Projekte {#active}

Jedes Projekt auf der Startseite hat einen Schalter **Aktiv**. Der kurze
Hinweis daneben sagt, was der Schalter gerade bedeutet: **Tracking und Ausgabe
laufen**, solange er an ist, **aus**, solange er aus ist. Es können beliebig
viele Projekte gleichzeitig aktiv sein.

Ein **inaktives** Projekt behält alles: Du kannst es öffnen, bearbeiten und
exportieren. Aber nichts darin läuft: keine Verhalten (Tracking-Empfänger,
Atmung, Lippensynchronisation …), keine Logikgraphen, Aktionen oder Hotkeys,
keine Autoplay-Clips oder Medien und keine Verbindungen zu Twitch,
StreamElements oder OBS. Viewer zeigen seine Szene weiterhin, aber nichts darin
bewegt sich.

Schalte ein Projekt aus, wenn du es gerade nicht nutzt – dann belastet es deinen
Computer nicht und belegt keine Ports und Konten. Öffnest du ein inaktives
Projekt, weist ein Streifen unter der oberen Leiste darauf hin; klicke dort auf
**Aktivieren**, um es einzuschalten.

## Projekte exportieren und importieren {#export-import}

Um ein Projekt auf einen anderen Computer zu bringen, eine Sicherung anzulegen
oder jemandem eine Kopie zu geben, klicke auf der Startseite in seiner Karte auf
**Exportieren…**. Wähle, was in die Datei soll, und klicke auf
**Exportieren**. vspark speichert eine `.vspark`-Datei:

- **Projektdaten** — Szenen, Objekte, Verhalten, Logik, Aktionen, Vorlagen und
  Einstellungen.
- **Asset-Dateien** — die Modelle, Sounds, Animationen und Bilder des Projekts.
- **Logins und Passwörter** — Konto-Tokens, App-Geheimnisse und das
  OBS-Passwort. Das ist aus, solange du es nicht einschaltest. Ohne sie sind
  deine Konten und Verbindungen trotzdem in der Datei, du meldest dich nach dem
  Import aber neu an. Nimm Logins nur mit, wenn du die Datei für dich behältst.

Eine Datei ohne Projektdaten ist ein **Asset-Paket**: nur die Dateien, um
Modelle und Sounds weiterzugeben.

Zum Importieren klicke oben auf der Startseite auf **Importieren…** und wähle
eine `.vspark`-Datei. Eine Projektdatei wird zu einem **neuen Projekt**. Du
kannst sie neben dem Projekt importieren, aus dem sie stammt, und so oft du
willst. Bei einem Asset-Paket fragt vspark, zu welchem Projekt die Dateien
hinzugefügt werden sollen.

Ein importiertes Projekt startet **inaktiv** (siehe [Aktive und inaktive Projekte](#active)):
Nichts darin läuft, bis du es einschaltest. Aktivierst du eine Kopie neben ihrem
Original, wollen womöglich beide Tracking auf demselben Port empfangen: Schalte
die Empfänger in einem der beiden aus oder lass eines der beiden inaktiv.

Eine Datei aus einer neueren vspark-Version lässt sich nicht importieren.
Aktualisiere vspark zuerst.

## Ein Projekt duplizieren {#duplicate}

Um etwas auszuprobieren, ohne ein Projekt anzufassen, öffne auf der Startseite
das Menü **⋯** seiner Karte und wähle **Duplizieren**. vspark legt daneben eine
vollständige Kopie mit dem Namen „*Name* (Kopie)“ an: Szenen, Objekte,
Verhalten, Logik, Einstellungen, die Asset-Dateien und auch die Logins und
Passwörter, denn die Kopie bleibt auf diesem Computer. Du kannst die Kopie
danach umbenennen.

Ein großes Projekt zu kopieren dauert eine Weile; seine Karte zeigt
**Wird dupliziert…** und wie lange es schon dauert. Du bleibst auf der
Startseite, und sobald die Kopie fertig ist, erscheint ein Hinweis mit einer
Schaltfläche **Öffnen**.

Wie ein importiertes Projekt startet die Kopie **inaktiv** (siehe
[Aktive und inaktive Projekte](#active)), damit sie dem Original nicht
Tracking-Ports und Konten streitig macht. Schalte sie ein, wenn du sie nutzen
willst, und lass das Original gleichzeitig aus, wenn beide Tracking auf
demselben Port empfangen.

## Farben {#colours}

Jedes Farbfeld zeigt ein kleines Farbmuster. Ein Schachbrett dahinter scheint
durch, wo die Farbe transparent ist; eine rote Diagonale bedeutet, dass noch
keine Farbe gesetzt ist. Ein Klick auf das Muster öffnet die Farbauswahl:

- Ziehe im großen Feld und auf dem Farbton-Balken, um die Farbe zu wählen. Die
  Änderung wird gespeichert, sobald du loslässt.
- Wo eine Farbe **transparent** sein kann (Text, Rahmen und Hintergründe auf
  der Komposition, Feed-Knoten in der 3D-Szene, die meisten Look-Farben von
  Overlays), stellt ein dritter Balken die Transparenz ein. Eine solche Farbe
  wird als achtstelliger Code gespeichert, etwa `#ff880080` für halb
  durchsichtiges Orange. Farben der 3D-Szene (Lichter, Materialien, Partikel,
  Effekte, 3D-Text) und Chroma-Key-Farben haben keine Transparenz; ihre
  Farbauswahl weist darauf hin.
- Tippe einen Farbcode in das Feld unter der Auswahl und drücke Enter, etwa
  `#ff8800`.
- Die **Pipette** nimmt eine Farbe von einer beliebigen Stelle des Bildschirms
  auf. Eine so aufgenommene Farbe behält die Transparenz, die das Feld schon
  hatte.

Ein Klick neben die Farbauswahl oder Escape schließt sie.

## Tastatur {#keyboard}

- **Esc** schließt das oberste Fenster oder Menü, eines nach dem anderen:
  Eine Rückfrage in den Einstellungen schließt sich, die Einstellungen
  bleiben offen. In einem Feld, das du gerade geändert hast, setzt **Esc**
  zuerst den alten Wert zurück.
- **Rechtsklick-Menüs** lassen sich auch mit der Tastatur bedienen: Die
  **Pfeiltasten** wechseln zwischen den Einträgen, **Enter** führt einen aus,
  **→** öffnet ein Untermenü und **←** schließt es, **Esc** schließt das
  Menü. Hat ein Eintrag eine eigene Taste (**Strg+C**, **Strg+D**,
  **Entf**), zeigt das Menü sie rechts an.
- **Zahlenfelder** übernehmen einen Wert mit **Enter** oder einem Klick
  daneben; **Esc** setzt den alten Wert zurück. Bei einem Schieberegler
  klickst du auf die Zahl, um einen Wert einzutippen.
- In den Listen des Editors (Objekte, Ebenen, Dateien, Vorlagen, Aktionen,
  Designs, Logik) entfernen **Entf** oder die **Rücktaste** die ausgewählten
  Einträge.
- **F2** benennt die ausgewählte Szene (Tab **Bühne**) oder den geöffneten
  Logikgraphen (Tab **Logik**) direkt in seiner Zeile um.

## Einstellungen {#settings}

**Einstellungen** in der oberen Leiste öffnet ein Fenster mit einem Tab je Bereich:

- **Video** — wie deine Ausgabeseiten gezeichnet werden, etwa Szenen, die
  nicht auf Sendung sind, zu verlangsamen (siehe
  [Szenen, die nicht auf Sendung sind](topic:obs#off-air)).
- **Audio** — welche Seite den Ton deines Projekts spielt (siehe
  [Tonausgabe](topic:audio#audio)).
- **Konten** — deine Twitch- und StreamElements-Konten und OBS-Verbindungen
  (siehe [Streaming](topic:streaming#what)).
- **Updates** — die installierte Version, der Release-Kanal und Updates.
- **Plugins** — Plugins installieren, aktualisieren und verwalten (siehe
  [Plugins](topic:plugins#manage)).

Ein gelber Punkt am Button oder an einem Tab zeigt, dass dort etwas auf dich
wartet, zum Beispiel ein Plugin-Update.

## vspark aktualisieren {#updates}

vspark sucht automatisch im Hintergrund nach Updates. Sobald eine neue Version
verfügbar ist, erscheint eine Benachrichtigung in der oberen Leiste. Klicke darauf
oder öffne **Einstellungen → Updates**, um die Änderungen einzusehen und das
Update zu installieren.

**Wie es funktioniert.** Klicke auf **Jetzt aktualisieren**. vspark fragt
vorher nach, lädt dann die neue Version herunter, während du weiterarbeitest,
und startet von selbst neu, sobald der Download abgeschlossen ist. Deine
Projekte bleiben erhalten — kein manuelles Verschieben von Dateien ist nötig.
Während des Neustarts verlieren Ausgabeseiten und OBS-Browserquellen das Bild,
bis vspark wieder läuft; aktualisiere also besser nicht während eines
Livestreams.

**Release-Kanäle.** Du kannst wählen, wie aktuell deine Updates sind:

- **Stabil** — gründlich getestete Versionen, empfohlen für den täglichen
  Einsatz.
- **Aktuell** (Beta) — fertige Funktionen, die noch verfeinert werden.
  Größtenteils zuverlässig, aber gelegentliche Unebenheiten sind möglich.
- **Experimentell** (Alpha) — die neuesten Vorabversionen. Ideal, um neue
  Funktionen früh auszuprobieren, jedoch mit möglicher Instabilität.

Wechsle den Kanal jederzeit im **Updates**-Panel. vspark prüft sofort nach dem
Wechsel auf die neueste Version des gewählten Kanals.
