# Szene {#scene}

Die **Szene** ist deine 3D-Welt, die auf dem Tab **Bühne** angezeigt wird. Alles,
was dein Publikum sieht, befindet sich hier: dein [Avatar](topic:avatar), die
Kamera, die ihn einrahmt, Lichter sowie Requisiten oder Effekte.

Um eine Szene umzubenennen, klicke sie in der Szenenliste an und dann noch
einmal auf ihren Namen, drücke **F2** oder wähle im Rechtsklick-Menü
**Umbenennen…**: Der Name wird an Ort und Stelle zu einem Feld. **Enter**
übernimmt den neuen Namen, **Esc** behält den alten. Du kannst den **Namen**
auch rechts in den Einstellungen der Szene ändern.

## Knoten {#nodes}

Jedes Element einer Szene ist ein **Knoten**. Gängige Arten sind:

- **Avatar** — eine VRM-Figur.
- **Kamera** — legt den gestreamten Blickwinkel fest.
- **Licht** — beleuchtet die Szene.
- **Gruppe** — ein leerer Knoten, um mehrere Elemente zu ordnen oder gemeinsam zu
  bewegen.
- **Requisiten** — Bilder, Video, Text und Partikeleffekte.

Wähle einen Knoten aus, um ihn im **Eigenschaften**-Bereich rechts zu bearbeiten.

Um einen Knoten umzubenennen, klicke im Baum auf seinen Namen, wenn er
ausgewählt ist, drücke **F2** oder wähle im Rechtsklick-Menü **Umbenennen…**:
Der Name wird in seiner Zeile zu einem Feld. **Enter** übernimmt den neuen
Namen, **Esc** behält den alten. **Name** oben in seinen Eigenschaften tut
dasselbe.

Jeder Knoten ist eine Zeile im Baum. Seine Schaltflächen erscheinen am Ende
der Zeile, wenn du auf sie zeigst, sie mit **Tab** erreichst oder sie
auswählst (auch bei mehreren ausgewählten): Das **Schloss** [sperrt](#lock)
den Knoten, das **Auge** blendet ihn aus oder ein, und **⋯** öffnet das Menü
des Knotens, dasselbe wie per Rechtsklick. Darin steht alles Weitere, unter
anderem **Löschen**, **Verhalten, Effekte, Clips und Logik anzeigen** und bei
einer Kamera **Effekte im Ansichtsfenster vorschauen** und **Betrachter
öffnen**. Ein
ausgeblendeter Knoten behält sein durchgestrichenes Auge und einen
abgedunkelten Namen.

Hinter dem Namen öffnet die **⚙**-Plakette mit einer Zahl den Bereich unter
dem Knoten: seine Verhalten, Kameraeffekte, Clips und Logikgraphen sowie
**+ Hinzufügen…**. Die Zahl zählt Verhalten und Effekte; ein Knoten ohne
beides hat keine Plakette (öffne seinen Bereich dann über **⋯**).
Bei einer Kamera leuchtet **✦**, solange die Effektvorschau an ist; ein Klick
darauf schaltet sie aus. Ein Knoten (oder eine Szene) mit Clips oder
Logikgraphen zeigt hinter seinem Namen eine kleine Filmklappe (Clips) oder ein
Ablaufdiagramm-Symbol (Logik): Zeig darauf, um zu sehen, wie viele es sind,
und klick darauf, um den Knoten auszuwählen und den Bereich darunter zu
öffnen. Der ausgewählte Knoten schreibt sie stattdessen in eine Zeile unter
seiner Zeile aus, zum Beispiel **1 Clip · keine Logik**; ein Klick darauf
öffnet den Bereich.

In einer Szenenzeile fügt **+** einen Knoten hinzu (es öffnet die Palette
Erstellen), und **⋯** enthält **Szene löschen** (**Entfernen** bei einer Szene,
die jemand anderes mit dir teilt). Alles andere findest du per Rechtsklick auf
die Zeile.

## Knoten sperren {#lock}

Sperre einen Knoten, damit du ihn nicht aus Versehen verschiebst: Zeig auf
seine Zeile und klick auf das **Schloss**, setz in den Eigenschaften unter
seinem Namen den Haken bei **Knoten sperren** oder wähle im Rechtsklick-Menü
**Sperren**. Ein gesperrter Knoten behält ein graues Schloss in seiner Zeile.

- In einer **Kameraansicht** in Compose lässt sich ein gesperrter Knoten nicht
  anklicken oder ziehen: Ein Klick trifft, was dahinter liegt.
- In der Bühnenansicht hat er keine Verschiebe-Griffe. Sind mehrere Knoten
  ausgewählt, bewegen die Griffe nur die nicht gesperrten.
- Im Baum kannst du ihn weiter auswählen und ziehen, und in seinen
  Eigenschaften alles ändern.

Eine Sperre gilt nur für den Knoten selbst: Seine Kinder werden nicht mit
gesperrt. Per Rechtsklick auf einen Knoten mit Kindern gibt es **Mit Kindern
sperren** und **Mit Kindern entsperren**, auf eine Szenenzeile **Alle Knoten
sperren** und **Alle Knoten entsperren**. Jeder dieser Schritte lässt sich in
einem Schritt rückgängig machen.

## Hierarchie {#hierarchy}

![Übergeordneter Knoten und Unterknoten](/help/diagrams/scene-hierarchy.svg)

_Die Unterknoten eines Knotens folgen seiner Transformation: Bewegst oder drehst du den übergeordneten Knoten, kommt alles darunter mit._

Knoten sind in einem Baum angeordnet. Ein Knoten kann Unterknoten haben, und
diese folgen ihrem übergeordneten Knoten: Bewegst oder drehst du den
übergeordneten Knoten, kommt alles darunter mit. So bewegst du ein ganzes Set auf
einmal; damit eine Requisite einer Hand folgt, befestige sie an einem
[Knochen](#attach-bone).

Du kannst die Szenenliste per Ziehen umordnen. Lässt du einen Knoten auf der
**Mitte** eines anderen Knotens (oder irgendwo zwischen dessen Unterknoten) fallen,
wird er zu dessen Unterknoten; eine hervorgehobene Zeile zeigt, dass er darin
verschachtelt wird. Lässt du ihn am **oberen oder unteren Rand** einer Zeile
fallen — das zeigt eine grüne Linie —, wandert er auf die Ebene dieser Zeile, in
dieselbe Gruppe. Die Liste hat keine eigene Reihenfolge: Der Knoten kommt auf
diese Ebene, bleibt aber nicht genau an der Stelle zwischen den beiden Zeilen.
Du kannst einen Knoten auf eine **andere Szene** (ihre
Zeile oder ihre Knotenliste) ziehen, um ihn dorthin zu verschieben. Halte beim
Loslassen **Strg** (**⌘** auf dem Mac) gedrückt, um statt des Verschiebens eine
**Kopie** abzulegen — die Kopie umfasst den gesamten Unterbaum des Knotens, seine
Behaviors und seine Logik.

Rechtsklicke eine **Szenen**-Zeile, um auf der obersten Ebene der Szene einen
Knoten hinzuzufügen oder einen kopierten Knoten bzw. Logikgraphen einzufügen.

## An einem Knochen befestigen {#attach-bone}

Ein Hut auf dem Kopf, ein Schwert in der Hand: Befestige einen Knoten an einem
**Knochen** eines Avatars (oder eines Modells mit Skelett), und er folgt diesem
Knochen, wenn sich der Avatar bewegt.

**Ziehe** den Knoten in der Szenenliste auf die Zeile des Avatars und halte ihn
dort einen Moment. Unter der Zeile öffnet sich eine **Körperkarte**: eine Figur
mit einem Punkt für jeden Hauptknochen (Kopf, Hals, Brust, Wirbelsäule, Hüfte,
Schultern, Arme, Hände, Beine und Füße). Fahre auf einen Punkt — er leuchtet
auf, ebenso der Knochen am Avatar in der 3D-Ansicht — und lass los, um den
Knoten dort zu befestigen. Halte beim Loslassen **Strg** (**⌘** auf dem Mac)
gedrückt, um stattdessen eine **Kopie** zu befestigen. Lässt du auf der Zeile
selbst los, wird der Knoten wie bisher ein einfacher Unterknoten des Avatars.

Um einen kopierten Knoten an einem Knochen einzufügen, **rechtsklicke** die
Zeile des Avatars und wähle **An Knochen einfügen…**. Die Körperkarte öffnet
sich; klicke einen Punkt an oder gib den Namen eines Knochens in **Knochen
eingeben…** ein und wähle ihn aus der Liste.

Ein befestigter Knoten steht unter dem Avatar, mit einem Hinweis wie
**an „Kopf“**. Seine Transformation wird dann vom Knochen aus gemessen; passe
Position und Drehung also so an, dass er richtig am Körperteil sitzt.

In den **Eigenschaften** des Knotens zeigt **Befestigt an** den Knochen. Klicke
darauf, um die Körperkarte zu öffnen und einen anderen Knochen zu wählen: Der
Knoten bleibt, wo er im Bild ist, und folgt ab dann dem neuen Knochen. **Lösen**
nimmt ihn vom Knochen und legt ihn auf die oberste Ebene der Szene, ebenfalls
an seiner Stelle im Bild. Auch wenn du den Knoten auf einen anderen Knoten oder
auf die Szene ziehst, löst er sich.

**Augen, Kiefer und Finger** haben eine eigene Nahansicht des Kopfes und jeder
Hand. Halte den Knoten beim Ziehen etwa eine Sekunde über dem Punkt des Kopfes
oder einer Hand: Die Karte wechselt zur Nahansicht, und du legst ihn dort auf
dem genauen Knochen ab. Beim Auswählen per Klick nimmst du die kleine **Lupe**
neben dem Kopf oder einer Hand. Der **Pfeil** oben in einer Nahansicht führt
zurück zum ganzen Körper — klicke ihn an oder halte einen gezogenen Knoten kurz
darüber. Zehen haben keinen Punkt: Gib ihren Namen in die Suche ein (zum
Beispiel *Zehen* oder *linkes Auge*).

**Alle Knochen** unter der Karte listet das ganze Skelett des Modells so auf,
wie es aufgebaut ist: mit dem eigenen Namen jedes Knochens aus der Modelldatei
und, wo es einer ist, dem Körperteil, für den er steht. Klicke einen Knochen an,
um ihn zu wählen. So erreichst du auch Knochen ohne Körperteil, etwa Haare,
einen Schwanz oder einen Schwertgurt. Ein Knochen, dessen Namen auch ein anderer
Knochen trägt, ist ausgegraut und kann nicht gewählt werden. Die Liste erscheint,
sobald das Modell in der 3D-Ansicht geladen ist.

Knochen funktionieren auch bei **Modellen** (glTF/GLB), nicht nur bei
VRM-Avataren. Bei einem Modell mit einem gängigen Rig (Mixamo, Unreal, Blender
Rigify, VRoid und ähnliche) erkennt vspark die Körperteile an den Knochennamen
und zeigt die Körperkarte. Liegt die Zuordnung daneben, wähle den richtigen
Knochen unter **Alle Knochen**. Ein Modell, dessen Knochen keinem menschlichen
Körper folgen (ein Tier, ein Requisit mit wenigen Knochen), bekommt nur die
Knochenliste — beim Ziehen wie beim Auswählen per Klick.

Solange die Körperkarte offen ist, zeigt die 3D-Ansicht das Skelett des Modells.

Du kannst auch in einer **Kameraansicht** in der Komposition befestigen, indem
du ein Objekt auf den gewünschten Körperteil fallen lässt — siehe
[An einen Knochen anheften](topic:compose#attach-bone).

## Mehrere Knoten auswählen {#select-nodes}

- **Klicke** auf einen Knoten, um ihn auszuwählen; mit **Strg-Klick**
  (**⌘-Klick** auf dem Mac) fügst du einen Knoten hinzu oder nimmst ihn
  wieder heraus; **Umschalt-Klick** wählt alle Knoten zwischen dem zuletzt
  angeklickten und diesem aus, so wie die Liste sie zeigt. **Strg+A** wählt
  alle angezeigten Knoten der aktiven Szene aus, **Esc** hebt die Auswahl
  auf. Ein Klick auf einen ausgewählten Knoten lässt ihn ausgewählt.
- Das Gizmo in der 3D-Ansicht sitzt in der Mitte aller ausgewählten Knoten:
  Verschiebst, drehst oder skalierst du es, passiert dasselbe mit jedem von
  ihnen, um diese Mitte herum, und **Strg+Z** macht es in einem Schritt
  rückgängig.
- Der **Eigenschaften**-Bereich zeigt, was die ausgewählten Knoten gemeinsam
  haben: oben Position, Drehung und Skalierung, darunter ihre Arten mit
  Anzahl (zum Beispiel „2 Kamera · 3 Licht“). Eine Änderung oben gilt für
  jeden ausgewählten Knoten. Klicke auf eine Art, um ihre Einstellungen zu
  öffnen: Eine Änderung dort gilt für jeden ausgewählten Knoten dieser Art –
  nur der Wert, den du geändert hast. Ist nur eine Art ausgewählt, sind ihre
  Einstellungen gleich offen. Ein Feld zeigt **gemischt**, wenn die Knoten
  darin unterschiedliche Werte haben. Der Name bleibt je Knoten.
- **Löschen** (die Taste oder das Rechtsklick-Menü) entfernt alle
  ausgewählten Knoten nach einer einzigen Rückfrage – und wenn einige davon
  Unterknoten haben, entscheidest du einmal für alle: diese mitlöschen oder
  behalten. **Strg+Z** holt alles in einem Schritt zurück. Teile eines
  Widgets bleiben, wo sie sind.
- **Ziehe** einen der ausgewählten Knoten auf einen anderen Knoten, um alle
  zu dessen Unterknoten zu machen, oder auf den Rand einer Zeile, um alle auf
  deren Ebene zu verschieben – innerhalb derselben Szene. **Strg+Z** macht es
  in einem Schritt rückgängig.
- **Kopiere** mehrere Knoten auf einmal: mit **Strg+C**, mit **N Knoten
  kopieren** im Rechtsklick-Menü oder durch Ziehen mit gedrückter
  **Strg**-Taste (ziehst du sie auf eine andere Szene, werden sie dorthin
  verschoben). **Speichern** im Vorlagen-Tab macht aus allen
  ausgewählten Knoten eine Vorlage; beim Einfügen oder Hinzufügen erscheinen
  sie wieder nebeneinander.
- **Duplizieren** mit **Strg+D** oder **Knoten duplizieren** / **N Knoten duplizieren** im Rechtsklick-Menü:
  Jeder ausgewählte Knoten wird mit allem darunter kopiert und neben das
  Original gesetzt, und die Kopien sind danach ausgewählt. Teile eines
  Widgets werden nicht einzeln dupliziert.

## Mehrere Verhalten oder Effekte {#select-components}

Unter den Knoten im Baum wählst du mit **Strg**-Klick (**⌘** auf dem Mac)
mehrere Verhalten aus – auch unter verschiedenen Knoten, zum Beispiel
*Atmung* auf all deinen Avataren –, mit **Umschalt**-Klick einen Bereich.
Kamera-Effekte funktionieren genauso; Verhalten und Effekte werden getrennt
ausgewählt. Rechtsklicke eines davon, um alle zu **kopieren**, zu
**aktivieren**, zu **deaktivieren** oder zu **entfernen**; beim Entfernen
mehrerer wird einmal nachgefragt, und ein **Strg+Z** holt sie zurück. Die
**Entf**-Taste auf einem angeklickten Verhalten oder Effekt entfernt es (oder
alle ausgewählten) – nicht den Knoten –, und **Esc** hebt die Auswahl auf.

Um kopierte Verhalten oder Effekte einzufügen, öffne **+ Hinzufügen…** unter
dem Knoten, auf den sie sollen, und wähle **Einfügen**. Eine Kamera hat jeden
Effekt nur einmal, daher werden Effekte übersprungen, die sie schon hat.

## Kameras {#cameras}

Die Kamera bestimmt, was deine Zuschauer sehen. Du kannst sie positionieren, auf
deinen Avatar ausrichten und mehrere für verschiedene Einstellungen erstellen.
Jede Kamera kann zudem eigene visuelle Effekte haben, etwa Bloom oder
Tiefenunschärfe.

## Lichter {#lights}

Lichter bestimmen die Stimmung. Realistische
[Materialien](topic:avatar#materials) reagieren auf sie, während Materialien im
Toon-Stil sie meist ignorieren. Probiere ein Hauptlicht plus ein weicheres
Fülllicht für einen schmeichelhaften Look.

## Compose {#compose}

Die **Compose**-Ansicht platziert 2D-Ebenen — Overlays, Bilder, Browserquellen,
deinen Webcam-Rahmen — vor oder hinter dem 3D-Bild. Hier baust du das endgültige
Layout für deinen Stream auf, unabhängig von der 3D-Szene selbst.

Solange Compose offen ist, zeigt der Bereich unten nur, was eine Compose-Szene
nutzen kann: **Erstellen** heißt dort **Ebenen**, und die reinen 3D-Reiter
(**Modelle**, **Animationen**, **Verhalten**, **Effekte**) sind ausgeblendet
(siehe [Die Reiter des Bereichs](topic:assets#tabs)).

## Rückgängig & Wiederholen {#undo}

Die Pfeile für Rückgängig und Wiederholen in der oberen Leiste (oder **Strg+Z** /
**Strg+Umschalt+Z**, **Strg+Y** zum Wiederholen) machen deine letzten
Änderungen Schritt für Schritt rückgängig bzw. stellen sie wieder her.
Rückgängig arbeitet pro Aktion — ein Druck macht eine Änderung rückgängig. In
einer geteilten Sitzung betrifft Rückgängig nur *deine eigenen* Änderungen, und
es tritt sicher zurück, wenn eine andere Person dasselbe zwischenzeitlich
geändert hat, sodass niemandes Arbeit unbemerkt überschrieben wird.

Löschen ist eine Aktion wie jede andere: Ein Rückgängig holt einen gelöschten
Knoten oder eine ganze gelöschte Szene zurück, mit Unterknoten, Behaviors und
Logikgraphen.
