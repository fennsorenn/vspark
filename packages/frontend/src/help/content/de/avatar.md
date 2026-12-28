# Avatar {#avatar}

Ein **Avatar** ist die 3D-Figur, die du steuerst. vspark nutzt das offene
**VRM**-Format, sodass jede `.vrm`-Datei funktioniert — egal ob selbst erstellt
oder heruntergeladen. Sobald ein Avatar auf der [Bühne](topic:scene) ist,
treiben ihn Verhalten und Bewegungsdaten in Echtzeit an.

## Eine Figur laden {#loading}

Füge der Szene einen Avatar-Knoten hinzu und wähle dann eine `.vrm`-Datei zum
Laden aus. Die Datei wird mit deinem Projekt gespeichert und beim nächsten Mal
automatisch wieder geladen.

Solange der Avatar kein Modell hat, zeigt sein Abschnitt **Modell** eine
Ablagefläche: Zieh eine Modellkarte aus dem Tab **Modelle** darauf oder lege
eine `.vrm`-Datei von deinem Computer ab, die zuerst ins Projekt hochgeladen
wird. **Tab „Modelle“ öffnen** daneben bringt dich zu deinen hochgeladenen
Modellen.

Ein frisch geladener Avatar steht in einer neutralen Ruhepose. Er beginnt sich
erst zu bewegen, wenn ihn ein [Verhalten](topic:behaviors) mit Bewegung
versorgt — zum Beispiel Webcam-Tracking oder eine VMC-Verbindung.

## Die Einstellungen des Avatars {#settings}

Wähle den Avatar aus, um seine Einstellungen im Eigenschaften-Panel zu sehen,
neben seinem Symbol, seinem Namen und einem **?**, das diese Seite öffnet. Sie
sind in Abschnitte gegliedert; ein Klick auf den Titel eines Abschnitts klappt
ihn zu oder wieder auf, und das Panel merkt sich, welche du offen lässt:

- **Modell** — die `.vrm`-Datei, darunter ihr Pfad.
- **Animation** — Leerlauf- und Basis-Animation, unter **Wechsel** die
  Überblendzeit und **Zurück zum Leerlauf nach** (siehe [Animation](#animation)).
- **Transformation** — Position, Rotation, Skalierung, Deckkraft und Schatten.
- **Tracking** — der [Bewegungsfilter](#motion-filter) und der
  [Tracking-Mix](#tracking-mix).
- **Gesicht** — die [Standard-Mimik](#expressions) und die Morph-Targets des
  Modells.
- **Materialien** — die Liste der [Materialien](#materials) des Modells;
  **Materialien bearbeiten…** öffnet das Materialien-Fenster.
- **Erweitert** — [Unterarm-Drehung](#twist) und eine Debug-Ansicht des
  FBX-Animationsmodells, die nur in deinem eigenen Editor erscheint.
- **Verhalten** — die [Verhalten](topic:behaviors#settings) des Avatars, jedes
  mit **Einstellungen ›**, um seine Einstellungen zu öffnen. Erscheint, sobald
  der Avatar eines hat.

Modell, Transformation, Materialien und Verhalten sind zu Beginn offen, die
anderen zugeklappt.
## Woher bekomme ich ein Modell? {#get-a-model}

Jede Figur im **VRM**-Format (`.vrm`) funktioniert als Avatar; `.glb`- und
`.gltf`-Dateien funktionieren als Requisiten.

- **Selbst erstellen** — [VRoid Studio](https://vroid.com/en/studio) ist ein
  kostenloses Programm, mit dem du eine Figur im Anime-Stil baust und als
  `.vrm` exportierst.
- **Herunterladen** — auf [VRoid Hub](https://hub.vroid.com/en) und anderen
  Modell-Seiten gibt es viele fertige VRM-Figuren. Live2D-Modelle (für eine
  flache 2D-Figur) lädst du über **Live2D hochladen** hoch (siehe
  [Live2D](topic:live2d#uploading)).
- **Lizenz prüfen** — jedes heruntergeladene Modell kommt mit
  Nutzungsbedingungen seiner Erstellerin oder seines Erstellers. Sieh sie dir
  an, bevor du damit streamst: Manche Modelle dürfen nicht kommerziell, nicht
  zum Streamen oder nicht verändert genutzt werden. VRM-Dateien tragen diese
  Bedingungen in sich, und Modell-Seiten zeigen sie auf der Seite des Modells.

Sobald du eine Datei hast, lege sie im Tab **Modelle** des Docks ab oder nutze
**Hochladen…** (siehe [Dateien hochladen](topic:assets#uploading)).

## Animation {#animation}

Animation ist Bewegung, die über die Zeit auf das Skelett des Avatars angewendet
wird. Sie stammt aus zwei Hauptquellen:

- **Live-Bewegung** — von deiner Webcam, deinem Smartphone oder Tracking-Hardware
  erfasst und Bild für Bild angewendet. Das lässt den Avatar dich spiegeln.
- **Animations-Clips** — vorab aufgezeichnete Bewegungen (Stehen, Winken,
  Tanzen), die du auslösen kannst. Sie sind nützlich für Momente, in denen du
  nicht aktiv getrackt wirst.

Die **Leerlauf-Animation** ist eine Basisschleife, die fortlaufend läuft, solange
nichts anderes den Avatar steuert. Sie ist an eine gemeinsame Uhr gekoppelt,
sodass alle Betrachter — auch Mitbearbeiter — sie an derselben Stelle der
Schleife sehen.

Wenn beides aktiv ist, überblendet vspark sie, damit der Übergang sanft wirkt
statt zu springen. Die Überblendzeit lässt sich pro Avatar einstellen:
**Überblendzeit** in der Gruppe **Wechsel** des Animations-Abschnitts, in
Sekunden.

Tracking ist selten perfekt: Das Signal kann kurz einfrieren oder ein paar Pakete
können ausbleiben, ohne dass die Verbindung tatsächlich abbricht. **Zurück zum
Leerlauf nach** legt fest, wie lange eine solche Lücke toleriert wird, bevor der Avatar
aufgibt und in seine Leerlauf-Animation zurückkehrt. Erhöhe den Wert, wenn dein
Avatar bei kurzen Aussetzern in den Leerlauf fällt; verringere ihn, wenn er nach
dem Ende des Trackings zu lange in einer eingefrorenen Pose verharrt. Der Wert
ergänzt die Überblendzeit: Diese Einstellung bestimmt, *wann* die Rückkehr in den
Leerlauf beginnt, die Überblendzeit, *wie schnell* sie abläuft. Alle
Tracking-Quellen des Avatars (VMC, Kamera-Tracking) nutzen dieselbe Einstellung.

> Tipp: Wirkt dein Avatar eingefroren, prüfe, ob ein Motion-Capture-Verhalten
> angehängt und verbunden ist — siehe [Verhalten](topic:behaviors).

## Tracking {#tracking}

Der Abschnitt **Tracking** des Avatars bestimmt, was mit der Bewegung geschieht,
die deine Tracking-Verhalten senden. Er hat zwei Gruppen:

- **Bewegungsfilter** — wie sich der Avatar zwischen den Tracking-Updates
  bewegt: gleitend, beruhigt oder federnd. Siehe
  [Bewegungsfilter](#motion-filter).
- **Tracking-Mix** — wie stark jede Quelle (die Animation und jedes
  Tracking-Verhalten) jeden Teil des Avatars bewegt. Siehe
  [Tracking-Mix](#tracking-mix).

## Bewegungsfilter {#motion-filter}

Das Tracking schickt 10- bis 60-mal pro Sekunde eine neue Pose, dein Bildschirm
zeichnet öfter. Der **Bewegungsfilter** bestimmt, wie sich der Avatar zwischen
diesen Updates bewegt: Er kann einfach von einer Pose zur nächsten gleiten,
Zittern beruhigen oder etwas Federung hinzufügen. Alles passiert in einem
Schritt, du bezahlst also nur für die Effekte, die du wählst.

Wähle eine **Voreinstellung**:

- **Minimal (Interpolation)**: gleitet nur zwischen den Updates, damit der Avatar
  nicht ruckelt. Reagiert am schnellsten. Am besten für Gelerntes Tracking, das
  schon ruhig ankommt. Das ist die Standardeinstellung.
- **Glatt**: beruhigt Zittern, solange du stillhältst; sobald du dich bewegst,
  lässt die Glättung nach, damit schnelle Bewegungen flott bleiben. Für
  unruhigere Quellen wie Kamera-Tracking.
- **Federnd**: in Ruhe wie Glatt, dazu etwas Überschwingen und Nachschwingen für
  ein lebendigeres Gefühl.
- **Eigene**: deine eigenen Werte.

Unter **Glättung, Tempo, Dämpfung, Reaktion** kannst du die vier Regler selbst
einstellen (eine Änderung schaltet die Voreinstellung auf Eigene):

- **Glättung**: 0 gleitet nur zwischen den Updates; höhere Werte beruhigen
  Zittern im Stillstand stärker.
- **Tempo-Anpassung**: wie schnell die Glättung bei schnelleren Bewegungen
  nachlässt. Höher heißt weniger Verzögerung bei schnellen Bewegungen.
- **Dämpfung**: 1 kommt ohne Überschwingen zur Ruhe; unter 1 federt es über;
  über 1 wirkt es schwer.
- **Reaktion**: 0 folgt einfach; höhere Werte reagieren der Bewegung voraus;
  negative Werte holen vor der Bewegung aus.

> Tipp: Wirkt der Avatar zittrig, wähle **Glatt**. Fühlt er sich langsam an,
> geh zurück zu **Minimal**.

## Tracking-Mix {#tracking-mix}

Der **Tracking-Mix** legt fest, wie stark jede Quelle deinen Avatar bewegt. Eine
Quelle ist die **Animation** (Basis- oder Leerlauf-Clip) oder eines der
Tracking-Verhalten des Avatars — VMC, iFacialMocap, Webcam-Tracking, Atmung,
Lippensynchronisation und so weiter. So kannst du zum Beispiel eine
Tanz-Animation auf den **Beinen** abspielen, während Live-Tracking den
**Oberkörper** steuert, oder das Webcam-Tracking den Kopf lenken lassen,
während ein VMC-Sender die Arme übernimmt.

Ein Verhalten erscheint im Mixer, wenn sein Graph etwas an den Avatar sendet:
ein **Send Pose**-Knoten gibt ihm eine Spalte unter **Körper**, ein **Send
Blendshapes**-Knoten eine unter **Gesicht**. Entfernst du diese Knoten aus dem
Graphen eines Verhaltens, verschwindet es aus dem Mixer (seine Gewichte bleiben
erhalten und kommen mit dem Knoten zurück).

In der Seitenleiste hat jede Quelle einen Regler, der ihr Gewicht überall
setzt. Klicke auf **Mixer öffnen…** für den vollständigen Editor:

- **Körper** — ein Raster aus Körperbereichen (**Kopf**, **Blick**,
  **Körper**, **Arme**, **Hände**, **Beine**) × Quellen. Klicke auf einen
  Bereich, um ihn aufzuklappen und einzelne Knochen einzustellen.
- **Gesicht** — die Mimiken des Modells, gruppiert in **Mund**, **Augen**,
  **Brauen**, **Emotionen** und **Sonstige**, × die Quellen, die Mimik senden.

Jedes Gewicht reicht von **0** bis **2**:

- **1** — die Quelle in voller Stärke (überall der Standard).
- **0** — die Quelle hat dort keinen Einfluss.
- **Zwischen 0 und 1** — die Quelle wird abgeschwächt.
- **Über 1** — die Quelle wird verstärkt, z. B. um einen zurückhaltenden Sender
  zu übertreiben.

Tracking wird **auf die Animation gestapelt**. Ein Bereich startet in der
Ruhepose, das Animationsgewicht blendet den Clip ein, und die Rotation jeder
Tracking-Quelle wird darübergelegt, skaliert mit ihrem Gewicht. Die Gewichte
müssen sich **nicht** zu 1 addieren: Zwei Quellen mit je 0,5 mitteln sich
ungefähr, während Atmung mit 1 auf vollem Tracking ihre Bewegung hinzufügt. Ein
Körperteil, den jede Tracking-Quelle mit 0 gewichtet, folgt allein der
Animation; eine Mimik, die jede Quelle mit 0 gewichtet, kehrt zur
Standard-Mimik zurück.

**Bereiche und einzelne Knochen.** Ein Bereichsregler (oder eine
Gesichtsgruppe, oder der Regler in der Seitenleiste) setzt alle Knochen darin.
Sobald du einen einzelnen Knochen änderst, zeigt der Bereich **Individuell**
statt eines Reglers. Sein Zurücksetzen-Knopf setzt alle Knochen des Bereichs auf
den Wert, den die meisten schon haben (bei Gleichstand den höheren), oder auf 1,
wenn sich kein Wert wiederholt.

> Die Animationsgewichte wirken nur, **solange eine Tracking-Quelle aktiv ist**.
> Ist das Tracking verloren — oder gar keine Tracking-Quelle aktiviert —, läuft
> die **Leerlauf-Animation** in voller Stärke; ein niedriges Animationsgewicht
> schwächt deine Leerlauf-Animation also nie ab.

> Die Hüfte gehört zum Bereich **Beine** — sowohl ihre Rotation als auch ihre
> **Position** (die Root-Motion: das Auf-und-Ab-Wippen und die
> Gewichtsverlagerung, die ein Clip mitbringt), da die Hüfte die untere
> Körperhälfte führt. Ein Animationsgewicht von 0 auf der Hüfte hält sie also an
> Ort und Stelle, während der Bereich **Körper** Wirbelsäule und Brust abdeckt.

### Reihenfolge der Quellen {#tracking-mix-order}

Der Reiter **Körper** zeigt die Tracking-Quellen in der Reihenfolge, in der sie
von links nach rechts auf die Animation angewendet werden. Mit den Pfeilen
verschiebst du eine Quelle nach vorn oder hinten. Die Reihenfolge zählt nur,
wenn zwei Quellen **denselben** Knochen in **verschiedene** Richtungen drehen —
Rotationen verketten sich wie erst Drehen und dann Kippen, was woanders endet
als erst Kippen. Mimiken werden einfach addiert, ihre Reihenfolge spielt also
keine Rolle.

### Basis-Animation {#base-animation}

Die **Basis-Animation** (im Animations-Abschnitt einstellbar) ist die Schleife,
auf die Tracking gestapelt wird, solange eine Tracking-Quelle verbunden ist —
getrennt von der **Leerlauf-Animation**. Bei Tracking-Verlust fällt der Avatar
auf den Leerlauf zurück. Ohne gesetzte Basis-Animation dient der Leerlauf als
Basis.

Beide Schleifen lassen sich direkt im **Assets**-Panel zuweisen: bei
ausgewähltem Avatar ist die Hauptschaltfläche jeder Animationskarte **Als Idle
setzen**, **Als Basis setzen** findest du in ihrem **⋯**-Menü (oder per
Rechtsklick auf die Karte). Siehe
[Ein Asset in der Szene verwenden](topic:assets#using).

> Hinweis: Beine per Tracking brauchen eine Ganzkörperquelle (ein Ganzkörper-
> VMC-Sender). Webcam-Tracking sendet noch keine Beine — mit einer Webcam folgen
> die Beine also der Animation; der **Tracking-Mix** kann keine Beinbewegung
> hinzufügen, die keine Quelle sendet.

## Mimik {#expressions}

Mimik sind im VRM definierte Gesichtsposen wie Lächeln, Blinzeln oder
Mundformen für Vokale. Sie werden getrennt von der Körperbewegung gesteuert:

- **Lippensynchronisation** wandelt dein Mikrofonaudio in Mundformen um.
- **Gesichts-Tracking** überträgt deine echte Mimik von der Webcam.
- **Standard-Mimik** legt ein Ruhegesicht fest, das der Avatar hält, wenn nichts
  anderes es überschreibt.

Die Standard-Mimik steht im Abschnitt **Gesicht** des Avatars, sobald das Modell
geladen ist. Er zeigt die ersten fünf Mimiken; ein Klick auf **… weitere** zeigt
den Rest. Darunter öffnet **Liste anzeigen** die Namen der Morph-Targets des
Modells.

## Materialien {#materials}

Materialien bestimmen, wie die Oberfläche des Avatars im Licht aussieht. Jedes
Material des Modells kann einen von mehreren Stilen verwenden:

- **Toon** — flache Schattierung im Anime-Stil, die das meiste Szenenlicht
  ignoriert.
- **Realistisch** — reagiert auf die Lichter und Reflexionen deiner Szene für
  einen physikalischeren Look.

Du kannst den Stil pro Material wechseln und jederzeit auf den ursprünglich
erstellten Zustand zurücksetzen. Das Eigenschaften-Panel listet die Materialien
mit ihrem Stil auf; die Einstellungen selbst stehen im
[Materialien-Fenster](topic:materials#window), das **Materialien bearbeiten…**
öffnet.

## Kalibrierung {#calibration}

Die Kalibrierung gleicht deine erfasste Bewegung an den Avatar an. Die
Tracking-Behaviors zeigen in ihren Einstellungen einen Block **Kalibrierung**.
Starte zuerst das Tracking: Eine Erfassung nimmt die Haltung, die gerade
ankommt. Ein Punkt neben jedem Schritt leuchtet auf, sobald er erfasst ist.

- **Kopf** — schau geradeaus, entspanne den Nacken und klicke **Erfassen**.
  Deine entspannte Haltung wird zu geradem Kopf und Rücken des Avatars, sodass
  eine gewohnte Schräghaltung nicht zu sehen ist.
- **Linker Arm** / **Rechter Arm** (VMC-Empfänger und gelerntes Tracking) —
  tippe mit dem Zeigefinger an die äußere Augenecke dieser Seite, halte still
  und klicke mit der anderen Hand **Erfassen**. vspark skaliert und verschiebt
  den Arm dann so, dass deine Fingerspitze an der Augenecke des Avatars landet;
  so passt deine Reichweite zu den Proportionen des Avatars. Erfasse jede Seite
  einzeln.
- Der **iFacialMocap-Empfänger** hat nur den Kopf-Schritt: schau entspannt
  gerade auf das Telefon und erfasse dann.
- **Kamera-Tracking** hat **Kopf erfassen** (entspannt und neutral stehen) und
  **Finger erfassen**: Halte eine Hand in der Finger-Ruhepose des Avatars hoch
  (bei VRoid-Modellen: gerade Finger, Daumen entspannt nach außen). Die höhere
  Hand zählt; die andere Seite wird von ihr gespiegelt.

**Gesamte Kalibrierung zurücksetzen** (beim Kamera-Tracking: die
**Zurücksetzen**-Schaltflächen) vergisst die Erfassungen, und der Avatar folgt
wieder dem rohen Tracking.

## Unterarm-Drehung {#twist}

Wenn der Avatar das Handgelenk dreht (Pronation/Supination), hat ein
Standard-VRM nur einen Unterarmknochen, sodass die gesamte Drehung am Ellbogen
landet — der Unterarm sieht aus wie ein ausgewrungenes Tuch. **Drehknochen
ergänzen** fügt jedem Unterarm einen versteckten Hilfsknochen hinzu und
gewichtet den Unterarm neu, damit sich die Drehung gleichmäßig vom Ellbogen zum
Handgelenk verteilt, wie bei einem echten Arm. Die Hand behält exakt dieselbe
Ausrichtung; nur die Fläche dazwischen wird geglättet.

Wenn das Modell mit eigenen Unterarm-Drehknochen erstellt wurde, werden diese
automatisch verwendet und der Schalter ist überflüssig. Der Schalter wirkt sich
nicht auf die Ruhepose aus — der Unterschied ist nur sichtbar, während das
Handgelenk gedreht wird.

**Ärmel ausschließen** hält die Drehung von losen Ärmeln und Manschetten fern,
sodass sich ein weiter Ärmel mit dem Arm beugt, ohne sich wie Haut zu drehen.
Dabei bleibt die Drehung nur auf Flächen, die mit der Hand verbunden sind;
separate Kleidungsstücke werden ausgelassen. Schalte es aus, wenn sich ein eng
anliegender Ärmel mit dem Arm drehen soll oder wenn ein Ärmel die einzige
Unterarm-Geometrie des Modells ist.
