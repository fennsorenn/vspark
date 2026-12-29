# Compose {#compose}

**Compose** ist die 2D-Layout-Ansicht für deinen Stream. Während die
[Szene](topic:scene) deine 3D-Welt verwaltet — Avatar, Lichter, Kameras —
ermöglicht Compose das Platzieren flacher Ebenen vor oder hinter dem 3D-Bild,
um das endgültige Aussehen für deine Zuschauer zu gestalten. Stell es dir wie
einen Stapel transparenter Folien vor, die vor deiner Kamera liegen.

## Übersicht {#overview}

Öffne den Tab **Komposition**, um den Ebenenbaum links und eine Echtzeit-Vorschau
der Ausgabe in der Mitte zu sehen. Jede **Compose-Szene** ist ein benanntes
Layout, zwischen dem du wechseln kannst — zum Beispiel ein Layout für die
Gesichtskamera und ein anderes für eine Ganzkörperaufnahme. Ebenen innerhalb
einer Szene stapeln sich übereinander; die Reihenfolge bestimmt, was vorne
erscheint.

Um ein neues Layout aus einem bestehenden zu machen, klicke mit der rechten
Maustaste auf die Szene und wähle **Szene duplizieren**. Die Kopie bekommt alle
Ebenen der Szene, auch Widgets wie Alerts mit ihrer Logik und ihren Animationen,
und ist eigenständig: Änderungen an der Kopie betreffen das Original nicht.

Zum Umbenennen wähle die Szene aus und klicke oben in ihren Einstellungen auf ihren Namen
(oder öffne **Szeneneinstellungen** in der Vorschau-Werkzeugleiste).

## Die Vorschau-Werkzeugleiste {#canvas-view}

Die Leiste über der Vorschau ist immer da, egal was ausgewählt ist:

- Der **Name** der Szene, ihre **Auflösung** (zum Beispiel **1920 × 1080**) und
  wie viele Ebenen sie hat. Ein Klick auf die Auflösung öffnet die
  Szeneneinstellungen.
- **Szeneneinstellungen** — Name, Auflösung, OBS-Fensteraufnahme, Zu OBS
  hinzufügen und Vorschauhintergrund der Szene, in einem Feld unter der
  Schaltfläche. Deine Ebenenauswahl bleibt dabei erhalten.
- **Zu OBS hinzufügen** — fügt diese Szene in OBS ein (siehe
  [Zu OBS hinzufügen](#add-to-obs)).
- **Einrasten** und **An Knochen anheften** — schalten das
  [Einrasten](#positioning) und den [Anheften-Modus](#attach-bone) ein und
  aus. Eine hervorgehobene Schaltfläche ist eingeschaltet.
- **−**, die Zoomstufe, **+** und **Einpassen** — zoomen die Vorschau.
  **Einpassen** zeigt die ganze Fläche und folgt der Größe des Bereichs; die
  Zoomstufe ist die echte Größe, **100 %** heißt also ein Pixel der Fläche
  pro Bildschirmpixel (ein Klick auf die Prozentzahl springt dorthin). Ein
  selbst gewählter Zoom bleibt gleich, wenn sich die Größe des Bereichs
  ändert. Beim Wechsel zu einer anderen Szene gilt wieder **Einpassen**.
- **↗ Viewer** — öffnet in einem neuen Tab, was deine Zuschauer sehen (dieselbe
  Seite, die OBS zeigt). Das **↗** an der Szenenzeile im Baum macht dasselbe.

Mit der Maus über der Vorschau:

- **Alt + Scrollen** zoomt um den Mauszeiger herum hinein oder heraus.
- Halte die **Leertaste** und ziehe, oder ziehe mit der **mittleren
  Maustaste**, um die Fläche zu verschieben.
- Die Ebene, die ein Klick auswählen würde, bekommt einen dünnen Rahmen, und
  über der ausgewählten Ebene wird der Mauszeiger zum Verschieben-Zeiger.

Zoom und Position gelten nur für dich beim Bearbeiten; die Ausgabe ändern sie
nicht.

In einer Szenenzeile fügt **+** eine Ebene hinzu (es öffnet die Palette
Erstellen), das Pfeilsymbol öffnet den Broadcast-Viewer der Szene, und **⋯**
enthält **Szene löschen**. Alles andere findest du per Rechtsklick auf die
Zeile.

## Ebenen {#layers}

Eine Ebene ist ein einzelnes flaches Element in deiner Compose-Szene. Unter den
Arten:

- **Bild** — ein Standbild aus deinen Assets. Verwende es für Rahmen, Logos
  oder andere statische Grafiken, die über dem 3D-Bild liegen.
- **Video** — eine Videodatei, die im Layout abgespielt wird. Unterstützt
  Autostart (startet, sobald die Ebene sichtbar wird — mit OBS-Verbindung,
  sobald OBS zu einer Szene wechselt, die sie zeigt), Wiederholen und
  Chroma-Key (Greenscreen-Entfernung). Jeder Viewer zeigt denselben Moment;
  welche Seite ihren Ton spielt, legst du unter
  [Tonausgabe](topic:audio#audio) fest.
- **Browserquelle** — eine Live-Webseite, die innerhalb einer Ebene dargestellt
  wird. Nützlich für Benachrichtigungsboxen, Spendenanzeigen oder webbasierte
  Overlay-Tools.
- **Vorlage / Feed** — eine dynamische Ebene, die durch Daten aus deinem Stream
  gespeist wird (siehe [Feed-Ebenen](#feed) unten).
- **Rahmen** — nur ein Rahmen um den Kasten der Ebene (siehe
  [Rahmen](#frames) unten).
- **Ausschnitt** — ein durchsichtiges Loch in den Ebenen darunter, für eine
  Spielaufnahme hinter dem Overlay (siehe [Ausschnitte](#cutouts) unten).

Wähle eine Ebene im Baum aus, um ihre Einstellungen im Eigenschaften-Bereich
rechts zu bearbeiten. Zum Umbenennen klicke im Baum auf ihren Namen, wenn sie
ausgewählt ist, wähle **Umbenennen…** in ihrem Rechtsklick-Menü oder drücke
**F2**, während die Ebene ausgewählt ist: Der Name wird direkt in ihrer Zeile zu
einem Feld. **Enter** oder ein Klick daneben übernimmt den neuen Namen, **Esc**
behält den alten.

Jede Ebenenzeile zeigt ihren Namen und darunter ihre Art — bei einer
Kameraansicht mit ihrer Kamera, bei einer eingebundenen Szene mit deren Namen,
bei einer Gruppe mit der Zahl der Ebenen darin. Die Schaltflächen Schloss,
Auge und **⋯** erscheinen, wenn du auf die Zeile zeigst, sie mit **Tab**
erreichst oder sie auswählst (auch bei mehreren ausgewählten): Das Schloss
verhindert, dass die Ebene in der Vorschau verschoben wird, das Auge blendet
sie aus oder ein, und **⋯** öffnet das [Ebenenmenü](#layer-menu), dasselbe
wie per Rechtsklick, mit **Löschen** und allem Weiteren. Eine gesperrte Ebene
behält ein graues Schloss, eine ausgeblendete ihr rotes durchgestrichenes Auge
und einen abgedunkelten Namen. Bei einer Kameraansicht bleibt das
**3D**-Schloss sichtbar: golden, solange sich 3D-Objekte darin nicht anklicken
lassen. Eine Ebene mit Ebenen darin hat einen Pfeil, um sie einzuklappen; der
Baum merkt sich das. Umschalt-Klick und **Strg+A** überspringen die Ebenen
einer eingeklappten Gruppe, und eine Ebene, die du in eine eingeklappte Gruppe
ziehst, klappt sie auf.

Die ausgewählte Zeile zeigt außerdem zum Beispiel **1 Clip · keine Logik**:
Ein Klick darauf springt zum Abschnitt **Clips** oder **Logik** unten in den
Eigenschaften der Ebene, wo du ihre Clips und Logikgraphen hinzufügst,
einfügst und öffnest. Jede andere Ebene mit Clips oder Logikgraphen zeigt
stattdessen hinter ihrem Namen eine kleine Filmklappe (Clips) oder ein
Ablaufdiagramm-Symbol (Logik): Zeig darauf, um zu sehen, wie viele es
sind, und klick darauf, um die Ebene auszuwählen und zu diesem Abschnitt zu
springen.

Eine ausgeblendete Ebene lässt sich in der Vorschau nicht anklicken, ebenso wenig
eine Ebene in einer ausgeblendeten Gruppe oder einer ausgeblendeten eingebetteten
Szene – wähle sie stattdessen im Baum aus. Eine ausgeblendete Ebene, die du im
Baum auswählst, zeigt in der Vorschau trotzdem Rahmen und Griffe: Ziehe innerhalb
ihres Rahmens, um sie zu verschieben, oder nutze die Griffe, um ihre Größe zu
ändern oder sie zu drehen.

Um ein Bild, ein Video oder einen Sound hinzuzufügen, ziehe ihn aus der
Asset-Leiste unten (oder vom Desktop) auf den Ebenenbaum oder die Vorschau.
Legst du ihn **auf** einer Ebene derselben Art ab — ein Bild auf einer
Bildebene —, **ersetzt** er deren Datei; halte die **Umschalttaste**, um ihn
stattdessen als neue Ebene hinzuzufügen. Auf einer Gruppe abgelegt, landet er in
der Gruppe. Kacheln aus der Erstellen-Palette kannst du ebenfalls auf die
Vorschau ziehen; die neue Ebene erscheint dort, wo du sie ablegst.

## Das Ebenenmenü {#layer-menu}

Ein Rechtsklick auf eine Ebene — auf ihre Zeile im Baum **oder** auf die Ebene
selbst in der Vorschau — öffnet ihr Menü. An beiden Stellen ist es dasselbe
Menü. In der Vorschau gehört es zur vordersten Ebene unter dem Mauszeiger, die
ein Klick auswählen könnte (gesperrte Ebenen werden wie beim Klick
übersprungen), und diese Ebene wird ausgewählt. Über den 3D-Objekten einer
Kameraansicht ist es das Menü der Kameraansicht-Ebene. Über einer leeren
Stelle der Leinwand öffnet sich nichts.

- **Umbenennen…** (**F2**) bearbeitet den Namen in der Zeile der Ebene.
- **Ebene kopieren**, **Ebene duplizieren**, **Ebene als Kind einfügen** (wenn
  eine Ebene kopiert ist), **Logik hier einfügen** (wenn Logik kopiert ist) und
  **Widget auflösen** (bei einem Widget).
- **In den Vordergrund** (**Strg+Umschalt+↑**) und **In den Hintergrund**
  (**Strg+Umschalt+↓**) setzen die Ebene an den Anfang bzw. das Ende ihrer
  Ebene, **Eine Ebene nach vorne** (**Strg+↑**) und **Eine Ebene nach hinten**
  (**Strg+↓**) um einen Schritt (siehe [Reihenfolge der Ebenen](#ordering)).
- **Auswahl gruppieren** (**Strg+G**) legt die Ebene in eine neue Gruppe, und
  bei einer Gruppe holt **Gruppierung aufheben** (**Strg+Umschalt+G**) ihre
  Ebenen wieder heraus (siehe [Ebenen gruppieren](#group)).
- **Rahmen** wählt einen Rahmen-Look, **Rahmen entfernen** nimmt ihn ab (siehe
  [Rahmen an Elementen](#element-frames)).
- **Sperren** / **Entsperren**, **3D sperren** / **3D entsperren**
  (Kameraansichten) und **Ausblenden** / **Einblenden** tun dasselbe wie die
  Schaltflächen Schloss, 3D und Auge in der Zeile. Eine Ebene, die du in der
  Vorschau sperrst, reagiert dort sofort nicht mehr auf Klicks; wähle sie im
  Baum aus, um sie zu entsperren.
- **In 3D senden** (siehe unten) und **Löschen**.

Sind mehrere Ebenen ausgewählt, öffnet ein Rechtsklick auf eine von ihnen das
Menü der ganzen Auswahl: **N Ebenen kopieren**, **N Ebenen duplizieren**,
**Anordnen** (siehe [Ebenen anordnen](#arrange)), **Auswahl gruppieren** (und
**Gruppierung aufheben**, wenn eine Gruppe dabei ist), **Sperren**, **3D sperren**,
**Ausblenden** und **N Ebenen löschen**. Sperren und Ausblenden wirken auf alle:
Sind schon alle gesperrt (oder ausgeblendet), werden alle entsperrt
(eingeblendet), sonst werden alle gesperrt (ausgeblendet).

## Mehrere Ebenen auswählen {#select-layers}

- **Klicke** auf eine Ebene, um sie auszuwählen; mit **Strg-Klick**
  (**⌘-Klick** auf dem Mac) fügst du eine Ebene hinzu oder nimmst sie wieder
  heraus; **Umschalt-Klick** wählt alle Ebenen zwischen der zuletzt
  angeklickten und dieser aus, so wie die Liste sie zeigt. **Strg+A** wählt
  alle Ebenen dieser Compose-Szene aus, **Esc** (in der Liste oder der
  Vorschau) hebt die Auswahl auf.
- Die Vorschau umrandet jede ausgewählte Ebene und zeichnet einen
  gestrichelten Rahmen um alle. Ziehen in der Vorschau verschiebt alle
  gemeinsam (gesperrte Ebenen bleiben, wo sie sind), und **Strg+Z** macht es
  in einem Schritt rückgängig. Die Griffe zum Skalieren und Drehen gehören zur
  zuletzt angeklickten Ebene.
- Das Eigenschaften-Panel zeigt, was die ausgewählten Ebenen gemeinsam
  haben: oben Position, Größe und Drehung, darunter ihre Arten mit Anzahl
  (zum Beispiel „3 Bild · 1 Text“). Eine Änderung oben gilt für jede
  ausgewählte Ebene. Klicke auf eine Art, um ihre Einstellungen zu öffnen:
  Eine Änderung dort gilt für jede ausgewählte Ebene dieser Art – nur der
  Wert, den du geändert hast, ihre übrigen Einstellungen bleiben. Ist nur eine
  Art ausgewählt, sind ihre Einstellungen gleich offen. Ein Feld zeigt
  **gemischt**, wenn die Ebenen darin unterschiedliche Werte haben. Der Name
  bleibt je Ebene.
- **Löschen** (die Entf- oder Rücktaste oder das Rechtsklick-Menü) entfernt alle
  ausgewählten Ebenen nach einer einzigen Rückfrage – und wenn einige davon
  andere Ebenen enthalten, entscheidest du einmal für alle: diese mitlöschen
  oder behalten. **Strg+Z** holt alles in einem Schritt zurück. Teile eines
  Widgets bleiben, wo sie sind.
- **Ziehe** eine der ausgewählten Ebenen, um alle an diese Stelle derselben
  Compose-Szene zu verschieben; ihre Reihenfolge bleibt erhalten, und
  **Strg+Z** macht es in einem Schritt rückgängig.
- **Kopiere** mehrere Ebenen auf einmal: mit **Strg+C**, mit **N Ebenen
  kopieren** im Rechtsklick-Menü oder durch Ziehen mit gedrückter **Strg**-Taste
  (ziehst du sie in eine andere Compose-Szene, werden sie dorthin verschoben).
  **Speichern** im Vorlagen-Tab macht aus allen ausgewählten Ebenen
  eine Vorlage; beim Einfügen oder Hinzufügen erscheinen sie wieder
  nebeneinander.
- **Duplizieren** mit **Strg+D** oder **Ebene duplizieren** / **N Ebenen duplizieren** im Rechtsklick-Menü:
  Jede ausgewählte Ebene wird mit den Ebenen darin kopiert und an dieselbe
  Stelle im Baum gesetzt, und die Kopien sind danach ausgewählt. Teile eines
  Widgets werden nicht einzeln dupliziert.

## Ebenen anordnen {#arrange}

Wähle mehrere Ebenen aus, klicke mit rechts auf eine davon (in der
Ebenenliste oder in der Vorschau) und öffne **Anordnen**:

- **Horizontal / Vertikal gleichmäßig verteilen**: Die beiden äußersten
  Ebenen bleiben, wo sie sind; die dazwischen rücken so, dass alle Abstände
  zwischen ihnen gleich sind, egal wie groß sie sind.
- **Mitten horizontal / vertikal gleichmäßig**: Die beiden äußersten bleiben,
  die Mitten der anderen werden gleichmäßig zwischen ihren verteilt. Bei
  unterschiedlich großen Ebenen sind die Abstände dann verschieden.
- **Gleiche Breite / Gleiche Höhe (Durchschnitt)**: Jede ausgewählte Ebene
  bekommt die durchschnittliche Breite oder Höhe der Auswahl; ihre Mitte
  bleibt, wo sie ist.

Verteilen braucht drei Ebenen, eine gleiche Größe zwei. Ebenen werden mit den
anderen in derselben Gruppe angeordnet (Ebenen in verschiedenen Gruppen jeweils
in ihrer Gruppe), eine gedrehte mit dem Rahmen um sie herum. Gesperrte Ebenen
bleiben außen vor. **Strg+Z** macht eine Anordnung in einem Schritt rückgängig.

## Ebenen gruppieren {#group}

**Auswahl gruppieren** (**Strg+G**, **⌘+G** auf dem Mac) legt die
ausgewählten Ebenen in eine neue Gruppenebene. Der Rahmen der Gruppe passt
sich um sie herum an, und auf der Leinwand bewegt sich nichts: Jede Ebene
behält ihre Einheiten (px oder %) und ihren Ankerpunkt, nur ihre Zahlen
ändern sich, damit sie von der Gruppe aus messen. Die Gruppe nimmt den Platz
der vordersten von ihnen in der Liste ein, und in ihr behalten sie ihre
Reihenfolge. Die neue Gruppe ist danach ausgewählt, sodass du die Ebenen
gleich gemeinsam verschieben, drehen oder ausblenden kannst.

**Gruppierung aufheben** (**Strg+Umschalt+G**) macht das Umgekehrte für die
ausgewählten Gruppen: Ihre Ebenen rücken an den Platz der Gruppe in der
Liste, wieder ohne sich auf der Leinwand zu bewegen, und die Gruppe selbst
wird gelöscht. War die Gruppe gedreht, behalten ihre Ebenen die Drehung. Was
an der Gruppe selbst eingestellt war (ihre Deckkraft, ihr Farbset oder ihre
Logik), verschwindet mit ihr.

Beides steht auch im [Ebenenmenü](#layer-menu), und **Strg+Z** macht es in
einem Schritt rückgängig. Gruppieren lassen sich nur Ebenen mit derselben
übergeordneten Ebene (alle auf der obersten Stufe oder alle in derselben
Gruppe); eine Ebene in einer anderen ausgewählten geht mit dieser mit.
Gesperrte Ebenen und die Teile eines Widgets lassen sich nicht gruppieren,
und die Gruppierung eines Widgets lässt sich nicht aufheben. Geht das
Gruppieren nicht, ist der Menüeintrag ausgegraut; zeig mit der Maus darauf,
um den Grund zu sehen.

## Reihenfolge der Ebenen {#ordering}

![Stapelreihenfolge der Ebenen](/help/diagrams/compose-order.svg)

_Das 3D-Bild (hervorgehoben) ist eine Ebene wie die anderen: Ebenen darüber in der Liste liegen davor, Ebenen darunter dahinter._

Ebenen sind von oben (vorne) nach unten (hinten) angeordnet. Ziehe eine Ebene
**zwischen** zwei Zeilen (oder an den Anfang bzw. das Ende einer Ebene), um sie
dort umzusortieren, oder lasse sie **auf** einer anderen Ebene fallen, um sie als
Unterebene zu verschachteln — eine blaue Linie zeigt das Umsortieren, eine
hervorgehobene Zeile das Verschachteln. Lasse sie auf dem leeren Bereich einer
Compose-Szene fallen, um eine Ebene zurück auf deren oberste Ebene zu verschieben,
oder auf eine **andere** Compose-Szene, um sie dorthin zu verschieben. Halte beim
Loslassen **Strg** (**⌘** auf dem Mac) gedrückt, um statt des Verschiebens eine
**Kopie** abzulegen.

Die Schaltflächen unter **Stapelreihenfolge** in den Eigenschaften einer Ebene
tun dasselbe ohne Ziehen: **Ganz vorne** und **Ganz hinten** setzen sie an den
Anfang bzw. das Ende ihrer Ebene, **Nach vorne** und **Nach hinten** um einen
Schritt. Das [Ebenenmenü](#layer-menu) hat dieselben vier Schritte, ebenso die
Tasten, wenn eine Ebene ausgewählt ist (**⌘** statt **Strg** auf dem Mac):
**Strg+Umschalt+↑** und **Strg+Umschalt+↓** für Ganz vorne und Ganz hinten,
**Strg+↑** und **Strg+↓** für Nach vorne und Nach hinten.

Die 3D-Szene ist kein fester Hintergrund: Sie kommt über eine
**Kameraansicht**-Ebene in die Ausgabe, die sich wie jede andere Ebene
einsortiert. Lege ein Overlay über die Kameraansicht-Ebene, um es vor dem
3D-Bild zu zeigen, darunter, um es dahinter zu zeigen.

## Ebenen positionieren {#positioning}

Wähle eine Ebene aus und verwende den **Eigenschaften**-Bereich, um Position,
Größe und Drehung festzulegen. Alle Werte sind standardmäßig in Pixel, du
kannst aber auf Prozentangaben umstellen, damit sich die Ebene an die
Ausgabeauflösung anpasst.

Prozent beziehen sich immer auf das übergeordnete Element: Eine Ebene der
obersten Stufe misst am Ausgabebereich, eine Ebene in einer Gruppe am Rahmen der
Gruppe und wächst deshalb mit, wenn du die Gruppe vergrößerst. Beim Wechsel
zwischen px und % bleibt die Ebene, wo sie ist. Auch die Schriftgröße einer
**Text**-Ebene kann in **%** sein – Prozent der Ebenenhöhe –, dann wächst und
schrumpft der Text mit seiner Ebene.

Der **Ankerpunkt** legt fest, von welcher Ecke, Kante oder der Mitte des
übergeordneten Elements (bei einer Ebene der obersten Stufe: des
Ausgabebereichs) X/Y gemessen werden. Setzt du den Ankerpunkt zum Beispiel auf
die untere rechte Ecke und X/Y auf null, liegt die Ebene in der unteren rechten
Ecke. Mit dem Ankerpunkt **Mitte** sind X/Y der Abstand von der Mitte des
übergeordneten Elements zur Mitte der Ebene: X/Y = 0 zentriert die Ebene, und
sie bleibt zentriert, wenn sich dessen Größe ändert. Beim Wechsel des
Ankerpunkts bleibt die Ebene, wo sie ist; nur die Zahlen ändern sich.

Wenn du eine Ebene in der Vorschau ziehst **oder ihre Größe änderst**, **rastet**
sie an der Mitte und den Kanten ihres übergeordneten Elements ein (bei einer Ebene
der obersten Ebene die gesamte Leinwand): Die Kanten und die Mitte der Ebene — oder
die Kante, deren Größe du änderst — ziehen sich zu den Kanten und der Mitte des
übergeordneten Elements, und eine rosa Hilfslinie zeigt jede aktive Einrastung.
Sie rastet auch an den anderen Ebenen auf derselben Stufe ein (in derselben
Gruppe oder an den anderen Ebenen der obersten Stufe): Deren Kanten und Mitten
richten sich mit deinen aus. Ausgeblendete Ebenen zählen nicht; eine gedrehte
Ebene zählt mit dem Rahmen um sie herum. Halte beim Ziehen **Alt** gedrückt, um frei ohne Einrasten zu verschieben, oder
schalte das Einrasten mit der Schaltfläche **Einrasten** in der
Vorschau-Werkzeugleiste ganz aus.

Du kannst eine Ebene in 2D sperren, damit sie in der Vorschau nicht versehentlich
verschoben wird, oder die 3D-Interaktion sperren, falls sie den 3D-Viewport
überlappt. Eine gesperrte Ebene sieht in der Vorschau genau so aus, wie deine
Zuschauer sie sehen: Klicks gehen durch sie hindurch, und selbst wenn du sie im
Baum auswählst, bekommt sie keinen Rahmen und keine Griffe (das Schloss zeigt
die Ebenenliste). So kannst du alles wegsperren, was du im Livebetrieb nicht
anfassen musst.

### Tasten beim Platzieren von Ebenen {#layer-keys}

- Die **Pfeiltasten** verschieben die ausgewählten Ebenen um ein Pixel der
  Leinwand, **Umschalt+Pfeil** um zehn. Mehrere schnelle Tastendrücke
  machst du in einem Schritt rückgängig.
- Halte die **Umschalttaste** gedrückt, um eine Ebene beim Ziehen nur entlang
  einer Achse zu verschieben, beim Skalieren ihre Proportionen zu behalten und
  beim Drehen in 15°-Schritten zu drehen.
- **Esc** während des Ziehens, Skalierens oder Drehens bricht ab: Die Ebene
  kehrt an ihren Platz zurück.
- **Strg+Umschalt+↑** setzt die ausgewählte Ebene nach ganz vorne in ihrer
  Ebene, **Strg+Umschalt+↓** nach ganz hinten; **Strg+↑** und **Strg+↓**
  setzen sie einen Schritt nach vorne oder hinten.
- **Strg+G** gruppiert die ausgewählten Ebenen, **Strg+Umschalt+G** hebt die
  Gruppierung der ausgewählten Gruppen auf (siehe [Ebenen gruppieren](#group)).
- **F2** benennt die ausgewählte Ebene in ihrer Zeile um.

Wenn eine Bild- oder Videoebene eine **Kameraansicht**-Ebene überlappt, bietet ein
Rechtsklick darauf (in der Ebenenliste **oder** in der Vorschau) **In 3D senden**:
Dadurch wird ein passendes Billboard (oder eine Videoebene) in der 3D-Szene dieser
Kamera erstellt — so positioniert und skaliert, dass es genau dort sitzt, wo die
2D-Ebene in der Kameraansicht lag — und die flache 2D-Ebene anschließend entfernt;
das neue 3D-Objekt erscheint an ihrer Stelle durch die Kameraansicht. Praktisch, um
ein flaches Overlay in die 3D-Szene zu übernehmen, wo es wie jedes andere Objekt
verschachtelt, animiert oder beleuchtet werden kann. Du bleibst in der Compose-Ansicht;
ein Hinweis nennt das neue Objekt und seine Szene, und sein Knopf **In 3D zeigen**
öffnet diese Szene auf dem Stage-Tab mit dem Objekt ausgewählt. **Strg+Z** macht
das Ganze rückgängig.

## 3D-Objekte in einer Kameraansicht bearbeiten {#camera-view-editing}

Klicke ein in einer **Kameraansicht**-Ebene gezeigtes 3D-Objekt an, um es
auszuwählen, und bearbeite es direkt dort, ohne die Compose-Ansicht zu
verlassen. Das ausgewählte Modell bekommt ein warmes oranges Leuchten hinter
sich, einen dünnen orangen Rahmen und darüber ein kleines Schild, zum Beispiel
**Avatar · 3D in Kameraansicht**, egal wie du es ausgewählt hast (auf der
Leinwand, im Bühnen-Baum oder anderswo). Feste 3D-Kulissen um das Modell, etwa
ein Raum oder ein Boden dahinter, können das Leuchten verdecken; Rahmen und
Schild bleiben sichtbar. Das alles gibt es nur im Editor; deine Zuschauer und
OBS sehen es nie.

Solange ein 3D-Objekt ausgewählt ist (und keine Ebene), zeigt das
Eigenschaften-Panel rechts seine Einstellungen, genau wie im Bühnen-Tab.

Ein [gesperrtes](topic:scene#lock) 3D-Objekt lässt sich hier nicht anklicken,
ziehen oder per Mausrad bewegen: Ein Klick trifft, was dahinter liegt. Sperre
und entsperre es im Bühnen-Baum oder in seinen Eigenschaften. Um alle
3D-Objekte einer Kameraansicht festzuhalten, nimm stattdessen das
**3D**-Schloss der Kameraansicht-Ebene.

- **Ziehen** — bewegt es auf der zur Kamera zeigenden Ebene.
- **Strg + Ziehen** — dreht es um seine eigenen Achsen: nach links/rechts ziehen
  dreht um die senkrechte Achse des Objekts, nach oben/unten kippt es um seine
  seitliche Achse.
- **Strg + Scrollen** — rollt es um seine eigene Vorne-hinten-Achse.
- **Scrollen** — skaliert es unter einer orthografischen Kamera oder bewegt es
  unter einer perspektivischen Kamera zur Kamera hin/weg.
- **Umschalt + Scrollen** — vertauscht beides: skalieren unter einer
  perspektivischen Kamera oder entlang der Sichtachse bewegen (Tiefe anpassen)
  unter einer orthografischen Kamera.

## An einen Knochen anheften {#attach-bone}

Innerhalb einer **Kameraansicht**-Ebene kannst du die dort gezeigten 3D-Objekte
ziehen. Aktiviere den **Anheften-Modus** über die Schaltfläche **An Knochen anheften**
neben **Einrasten** in der Vorschau-Werkzeugleiste (oder halte beim Ziehen die
**Umschalttaste**), ziehe dann ein Objekt auf ein Modell und lasse es über dem
gewünschten Körperteil los. Das Objekt bindet sich an den Knochen, der diesen Teil
steuert — den mit dem stärksten Einfluss dort — lege es also auf eine Hand, folgt es
der Hand; lege es auf den Kopf, folgt es dem Kopf. Während du ziehst, leuchtet
dieser Knochen am Modell auf. Seine Bildschirmposition bleibt
erhalten, und ab da wird seine Transformation relativ zu diesem Knochen gemessen.
Lasse es frei von jedem Modell los, kehrt es auf die oberste Ebene der Szene zurück
und behält dabei seine Position. So bekommst du am schnellsten ein Schwert in die
Hand oder einen Hut auf den Kopf, ohne den Szenenbaum zu durchsuchen.

## Vorlage / Feed-Ebenen {#feed}

Eine **Vorlage**-Ebene ist eine live-datengesteuerte Ebene. Sie verwendet einen
kleinen Markup-Ausschnitt (JSX-ähnliche htm-Syntax), der auf Daten verweisen
kann, die von deinem Logikgraph veröffentlicht werden — zum Beispiel eine laufende
Liste von Chat-Nachrichten, eine Abonnenten-Benachrichtigung oder ein aktueller
Songname.

Du musst keinen Code schreiben, um grundlegende Vorlagen zu verwenden: Die
eingebauten Vorlagen decken gängige Anwendungsfälle wie Chat-Overlays und
Benachrichtigungsboxen ab. Für individuelle Layouts akzeptiert das Vorlagenfeld
Standard-HTML-Elemente und kann auf jedes Feld verweisen, das ein
**set_data**-Knoten in den Geltungsbereich der Ebene veröffentlicht.

Statische visuelle Stile können im Feld **Stile (CSS)** hinzugefügt werden;
dynamische Stile (Farben oder Größen, die sich mit den Daten ändern) werden direkt
im Vorlagen-Markup selbst inline angegeben.

## Rahmen {#frames}

Eine **Rahmen**-Ebene zeichnet nur einen Rahmen um ihren Kasten – lege sie über
eine Kameraansicht oder ein Bild, um es einzurahmen. Füge sie über die
Erstellen-Palette hinzu und gib ihr eine Größe wie jeder anderen Ebene. Der
Rahmen wird innerhalb des Kastens der Ebene gezeichnet.

Wähle das **Design** des Rahmens: zuerst kommen die Designs aus den Themes
deines Projekts, dann die mitgelieferten – **Durchgezogen**, **Gestrichelt**,
**Doppelt**, **Leuchten**, **Verlauf** und **9-Slice-Bild**. Darunter stellst
du seine Werte ein, etwa **Farbe**, **Dicke** und **Ecken** (ein
Verlaufsrahmen hat immer eckige Ecken). Das Symbol neben jedem Wert zeigt, woher
er kommt; siehe „Designs & Themes“ — fahre mit der Maus darüber für Details,
klicke es, um deine eigene Änderung zurückzunehmen.

- **9-Slice-Bild** verwendet ein Bild eines Rahmens. **Ränder** gibt an, wie
  viele Pixel vom oberen, rechten, unteren und linken Bildrand die Ecken und
  Seiten sind: Die Ecken behalten ihre Form, die Seiten werden gestreckt (oder
  unter **Seiten** wiederholt), damit der Rahmen in jeder Größe passt.
  **Breite** ist, wie breit der Rahmen gezeichnet wird. Ziehe ein Bild aus der
  Asset-Leiste auf einen Rahmen, um es zu verwenden.
- **Lösen und Code bearbeiten …** macht aus dem Rahmen deinen eigenen Code (**Eigenes**),
  ausgehend vom Code des Designs: CSS, in dem `:scope` der Kasten des Rahmens
  ist, und optional ein HTML-Template – zum Beispiel eine Fenster-Titelleiste,
  die `${vars.title}` zeigt.

## Rahmen an Elementen {#element-frames}

Bilder, Videos, Kameraansichten, Browser-Quellen, Feeds und Ausschnitte können
einen eigenen Rahmen tragen – ohne eigene Rahmen-Ebene. Er wird innerhalb des
Kastens des Elements gezeichnet: Der Inhalt wird um die Rahmenbreite kleiner,
und runde Ecken schneiden ihn ab.

- In den Einstellungen der Ebene wählt **Rahmen** das Rahmen-Design
  (**Keiner** entfernt ihn). Die Werte und **Lösen und Code bearbeiten …** funktionieren
  wie bei einer Rahmen-Ebene (siehe [Rahmen](#frames)).
- **Vom Design** trägt den Rahmen, für den das Design des Elements gemacht ist,
  angezeigt etwa als „Panel (vom Design)“ oder „Keiner (vom Design)“. Wechselst
  du das Design, wechselt der Rahmen mit. Die Werte, die das Design ausfüllt,
  erscheinen blasser; eigene Werte setzt du darüber. Wählst du selbst einen
  Rahmen, bleibt er, egal welches Design.
- Neue Elemente starten mit dem Rahmen, den deine Themes für ihre Art nennen –
  zum Beispiel Bilder mit Holzrahmen, Videos ohne. Das legst du unter den
  **Standards** eines Themes fest (siehe **Designs & Themes** in der Hilfe).
  Nennt kein Theme einen, starten neue Elemente mit **Vom Design**.
- Halte beim Ablegen eines Bildes, Videos oder einer Palettenkachel **Alt**
  gedrückt, um es ohne seinen Standardrahmen einzufügen.
- Rechtsklick auf eine Ebene im Baum bietet **Rahmen ▸** (Design wählen) und
  **Rahmen entfernen**.
- Ziehe ein Rahmen-Design aus dem **Designs**-Dock auf ein Element, im Baum
  oder in der Vorschau, um es damit einzurahmen.

Ein kleines Rahmen-Symbol im Baum zeigt, welche Elemente einen Rahmen tragen.

## Sichtbarkeit {#element-visibility}

Ein Feed – jedes Widget ist einer – kann sagen, in welchem Zustand sein
Inhalt ist, und das Element legt fest, wie sichtbar es jeweils ist:

- **Normal** – meistens (multipliziert mit der Deckkraft der Ebene).
- **Im Leerlauf** – während der Inhalt ruht, etwa wenn kein Song läuft.
- **Nach einer Änderung hervorheben** – **Für (s)** Sekunden nach einer
  Änderung (neuer Song, neuer Follower, neuer Top-Supporter) zeigt sich das
  Element mit **Nach Änderung**, danach wieder normal.
- **Einblenden (s)** und **Ausblenden (s)** – wie schnell es sichtbarer und
  unsichtbarer wird; schnell ein- und langsam ausblenden passt zu einem
  Hinweis.

Zum Beispiel: Leerlauf 0 %, Normal 30 %, nach einer Änderung 90 % für 10 s –
das Song-Widget ist weg, solange nichts läuft, dezent, während ein Song läuft,
und tritt hervor, wenn ein neuer beginnt. Der Leerlauf geht vor: Eine Änderung,
während nichts läuft, zeigt sich nicht.

Was als Leerlauf oder Änderung zählt, bringt das Widget mit (ein neuer Song bei
den Song-Widgets, ein neues Ereignis bei *Letztes Ereignis*, ein Ziel, das
steigt, Zeit, die zu einem Subathon kommt, eine neue Chat-Nachricht). Ein
Design kann es anders sagen (siehe *Ruhender Inhalt* in der Hilfe **Designs &
Themes**). Im Editor bleibt ein ausgewähltes Element mindestens zu 25 %
sichtbar, damit du weiter daran arbeiten kannst.

## Textdesigns {#text-looks}

Eine Text-Ebene kann ein **Textdesign** verwenden – Schrift, Farbe, Stärke,
Zeichenabstand, Großbuchstaben, eine **Kontur**, einen **Schatten** und eine
**Fläche** hinter dem Text (Hintergrund, Innenabstand, Ecken). Neue
Text-Ebenen starten mit dem Textdesign, das deine Themes als Standard für
**Text** nennen (sonst **Schlicht**); die Beschriftung eines Alerts bekommt es
beim Platzieren ebenfalls.

**Schrift**, **Farbe** und **Schriftstärke** der Ebene sind ihre Werte des Designs:
Setzt du einen, überschreibt er das Design; klicke sein Quellen-Symbol, um
wieder dem Design zu folgen. **Ohne** zeichnet den Text wie vor den
Designs. Größe, Ausrichtung und HTML bleiben Einstellungen der Ebene.

## Bilddesigns {#image-looks}

Eine Bild-Ebene kann ein **Bilddesign** verwenden. Zwei sind eingebaut:

- **Schlicht** zeichnet das Bild unverändert, auf Wunsch mit abgerundeten
  **Ecken**.
- **Maske (Farbe)** nutzt nur die **Form** des Bildes (durchsichtige Stellen
  bleiben leer) und füllt sie mit einer **Farbe**. Die Farbe folgt der
  **Akzentfarbe** deines Themes – änderst du das Theme, färbt sich das Bild
  mit um, praktisch für Symbole. Nimm ein Bild mit durchsichtigem
  Hintergrund (SVG oder PNG).

Setzt du die Farbe an der Ebene, überschreibt sie das Theme; klicke ihr
Quellen-Symbol, um wieder dem Theme zu folgen. **Keiner** zeichnet das Bild
ohne Gestaltung. Neue Bild-Ebenen starten mit dem Design, das deine
Themes für **Bildebenen** nennen (standardmäßig keines). Im eigenen Code
eines Designs steht das Bild als `var(--image)` (eine CSS-URL) bereit und
seine Einpassung als `var(--image-size)`.

## Ausschnitte {#cutouts}

Ein **Ausschnitt** zeichnet selbst nichts: Die Ebenen **unter** ihm sind in
seinem Kasten durchsichtig. Leg ihn dorthin, wo OBS unter der vspark-Quelle
deine Spielaufnahme (oder eine Kamera) zeigt – Hintergrund und alles andere
unter dem Ausschnitt bekommen ein Loch, und die Aufnahme ist dort zu sehen.

- Er schneidet durch die Ebenen unter ihm in **derselben Gruppe** (oder durch
  die ganze Szene, wenn er auf oberster Ebene liegt), samt ihrem Inhalt.
  Ebenen über ihm werden normal gezeichnet.
- Gib ihm einen **Rahmen** (zum Beispiel ein Fenster-Design), um ein Fenster
  um das Loch zu zeichnen; neue Ausschnitte starten mit dem Rahmen, den deine
  Themes für **Ausschnitt-Rahmen** nennen. Mit Rahmen ist das Loch nur das
  **Innere** des Rahmens: Rand, Titelleiste und runde Ecken des Rahmens
  zeigen, was unter ihnen liegt, und das Innere des Rahmens ist immer
  durchsichtig, egal welche Farbe sein Design ihm gibt.
- Zwei übereinanderliegende Ausschnitte sehen aus wie gestapelte Fenster: Der
  obere schneidet auch durch den Rahmen des unteren. Schieb einen in der Liste
  nach oben oder unten, um ihn nach vorn zu holen.
- Im Editor markiert eine gestrichelte Linie das Loch; die Ausgabe zeigt dort
  nichts.
- Das Loch ist der Kasten des Ausschnitts (oder das Innere seines Rahmens)
  ohne Drehung, an seiner eingestellten Position (eine animierte Position
  verschiebt das Loch nicht).

## OBS-Fensteraufnahme {#obs-window-capture}

Normalerweise fügst du eine Kompositionsszene als **Browserquelle** in OBS ein
(der Link zum Broadcast-Viewer). Das funktioniert gut, aber alle
Browserquellen in OBS teilen sich eine Browser-Engine. Läuft ein Spiel im
**Vollbild mit unbegrenzter Bildrate** und lastet deine Grafikkarte voll aus,
können Browserquellen ruckeln — besonders bei mehreren animierten
Browserquellen gleichzeitig. Dass es nach dem Heraustabben aus dem Spiel
wieder flüssig läuft, ist das typische Anzeichen.

Für solche Fälle aktivierst du **Für OBS-Fensteraufnahme aktivieren** in den
Einstellungen der Kompositionsszene. Solange vspark läuft, wird die Szene dann
in einem versteckten Fenster bereitgehalten — außerhalb des Bildschirms und
nicht in der Taskleiste. Beim ersten Aktivieren lädt vspark einmalig die
Fenster-Laufzeit herunter (etwa 100 MB); das Einstellungsfeld zeigt den
Fortschritt. In OBS:

1. Füge eine **Fensteraufnahme**-Quelle hinzu.
2. Wähle das Fenster **vspark – *Szenenname*** (das Einstellungsfeld zeigt den
   genauen Namen).
3. Entferne die alte Browserquelle für diese Szene.

Die Transparenz bleibt erhalten, und das Fenster behält seine volle Bildrate,
während ein Spiel im Vollbild läuft. Benennst du die Kompositionsszene um,
ändert sich auch der Fenstertitel; solange OBS verbunden ist, richtet vspark die
Fensteraufnahme selbst auf den neuen Titel aus (siehe **Zu OBS hinzufügen**
weiter unten).

Unabhängig von der Aufnahmeart helfen zwei Einstellungen viel: **begrenze die
Bildrate deines Spiels** (Limiter im Spiel oder im Grafiktreiber) und aktiviere
**Quelle herunterfahren, wenn nicht sichtbar** bei Browserquellen, die du
nicht in jeder Szene brauchst.

## Zu OBS hinzufügen {#add-to-obs}

Sobald OBS verbunden ist (**Einstellungen → Konten → OBS-Verbindungen**; der Link **OBS-Verbindung einrichten** öffnet sie), fügt die
Schaltfläche **Zu OBS hinzufügen** in der Vorschau-Werkzeugleiste (oder derselbe
Abschnitt in den Einstellungen der Compose-Szene) die Szene für dich in OBS
ein — ohne Links zu kopieren oder Fenster von Hand auszuwählen.

Schneller geht es über die [Ausgabe-Schaltfläche](topic:obs#output-button) in
der oberen Leiste: Sie hat für jede Compose-Szene ein **Zu OBS hinzufügen**,
das immer in die Szene einfügt, die OBS gerade zeigt.

1. Wähle das Ziel: **In die aktuelle OBS-Szene** (die Szene, die OBS gerade
   zeigt) oder **In eine neue OBS-Szene**, und gib der neuen Szene einen Namen.
2. Klicke auf **Zu OBS hinzufügen**.

Was vspark hinzufügt, hängt von **Für OBS-Fensteraufnahme aktivieren** ab:

- **Aus:** eine **Browserquelle** namens **vspark – *Szenenname***, die diese
  Compose-Szene in ihrer Auflösung zeigt.
- **An:** eine **Fensteraufnahme**-Quelle namens **vspark – *Szenenname*
  (window)**, die auf das versteckte Fenster der Szene zeigt. Das funktioniert
  mit OBS unter Windows und unter Linux mit X11. Unter macOS oder mit OBS unter
  Wayland fügst du die Fensteraufnahme von Hand hinzu (siehe oben). Unter Linux
  liegt das versteckte Fenster auf einem Arbeitsbereich, auf dem du gerade
  nicht bist (der Desktop braucht mindestens zwei Arbeitsbereiche); wechselst
  du dorthin, siehst du es.

Weicht die Auflösung der Compose-Szene von der OBS-Leinwand ab, wird die Quelle
passend auf die Leinwand skaliert. Fügst du dieselbe Compose-Szene erneut
hinzu, wird ihre Quelle wiederverwendet statt kopiert: Sie kommt in die gewählte
OBS-Szene, und ihre Einstellungen werden aufgefrischt.

Benennst du die Compose-Szene um, während OBS verbunden ist, zieht OBS mit: Die
Fensteraufnahme sucht das Fenster unter seinem neuen Titel, und die Quelle und
die OBS-Szene, die vspark angelegt hat, werden mit umbenannt. Namen, die du in
OBS selbst geändert hast, bleiben, wie sie sind. Eine Umbenennung ohne
OBS-Verbindung wird nicht nachgeholt; das nächste **Zu OBS hinzufügen** legt
dann eine Quelle unter dem neuen Namen an.
