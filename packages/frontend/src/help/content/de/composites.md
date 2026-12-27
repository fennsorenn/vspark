# Widgets {#composites}

Ein **Widget** ist ein fertiges Overlay – ein Alert, ein Chat-Overlay –, das
als **ein Objekt mit eigenen Einstellungen** eingefügt wird. Statt dich durch
Ebenen, einen Track-Clip und einen Logik-Graphen zu suchen, um die Nachricht oder
den Ton zu ändern, stellst du beides direkt am Widget ein.

Widgets stehen in der Palette **Erstellen** neben den normalen Objekten und
Ebenen und tragen ein kleines Kennzeichen **Widget**. Dasselbe Kennzeichen
erscheint an ihrer Zeile im Szenen- oder Kompositionsbaum.

## Einstellungen {#settings}

Wähle ein Widget aus, um seine **Einstellungen** im Eigenschaften-Bereich zu
sehen. Jede Einstellung schreibt direkt in die Teile des Widgets – eine
getrennte Kopie des Werts gibt es nicht. Du kannst die Teile also auch direkt
bearbeiten (die Nachricht verschieben, ihr eine andere Schriftart geben), und die
Einstellung zeigt die Änderung.

Jede Änderung ist ein Rückgängig-Schritt. Zeigt eine Einstellung auf etwas, das
du aus der Logik des Widgets entfernt hast, steht dort _nicht verfügbar_.

## Demodaten {#demo}

Widgets, die Events anzeigen (Chat, Ziele, Timer, letzte Ereignisse, letztes
Ereignis, Top-Unterstützer, Werbepausen und Plugin-Overlays, die es unterstützen), haben
oben in ihren Einstellungen einen Schalter **Demodaten**. Schalte ihn ein, um
das Widget mit Beispielinhalt zu füllen – Nachrichten, ein halb erreichtes Ziel,
ein laufender Timer –, damit du ein Design wählen und Farben und Größen
einstellen kannst, ohne auf echte Events zu warten. Deine eigenen Texte (die
Beschriftung eines Ziels, ein Titel) bleiben, wie du sie eingestellt hast.

Demodaten erscheinen nur im Editor. Deine Stream-Ausgabe (die Viewer-Seite, die
du in OBS einbindest) zeigt immer die echten Daten – es schadet also nicht, wenn
du vergisst, sie auszuschalten.

## Design {#template}

Manche Overlays haben ein **Design**: eine Auswahl fertiger Darstellungen für
denselben Inhalt (zum Beispiel eine Karte mit Cover oder eine schmale
einzeilige Leiste). Wähle eins aus, und das Overlay wechselt sofort; Werte, die
du eingestellt hast und die das neue Design auch hat (Farben, Schrift),
bleiben.

Die Chat-Overlays, das Ziel, der Countdown, der Subathon-Timer, die letzten
Ereignisse, das letzte Ereignis, die Top-Unterstützer (auch Platz 1) und die
Werbepause haben alle eins – zum Beispiel
den Chat als Sprechblasen, Karten oder reinen Text, ein Ziel als Balken oder
Ring, die Top-Unterstützer als Liste, Siegertreppchen oder Laufband. Designs
funktionieren wie unter **Designs & Themes** in der Hilfe beschrieben: Die
Designs deiner Themes stehen oben in der Liste, das Symbol neben jedem Wert
(Schrift, Farben, Größen, …) zeigt, ob er vom Theme, vom Design oder von diesem
Overlay kommt, und ein Theme kann festlegen, mit welchem Design neue Overlays
einer Art starten.

Neben seinen eigenen Werten hat jedes eingebaute Design zwei eingeklappte
Gruppen: **Text** (Zeichenabstand, Zeilenhöhe, Schriftstärke, Großbuchstaben) und
**Fläche** – eine Fläche hinter dem ganzen Overlay mit Innenabstand,
Ecken, Rand und Schatten. Unberührt ändern sie nichts.

**Lösen und Code bearbeiten …** macht das Design des Overlays zu eigenem Code
(**Eigenes**), ausgehend von Template und CSS des Designs. Die Änderungen
gelten, sobald du aus dem Feld klickst. Seine Werte (Schrift, Farben, …)
bleiben einstellbar: Es sind CSS-Variablen, die am Overlay gesetzt werden –
nutze sie als `var(--w-accent)`. Wählst du wieder ein Design, ersetzt es deinen
Code (Rückgängig holt ihn zurück). **Als Design speichern** behält deine
Fassung als eigenes Design.

Plugin-Overlays, die vor den Designs platziert wurden, behalten die ältere
Einstellung **Template** (ein neu platziertes bekommt ein Design).

Größen (Schriftgröße, Zeilenecken, Abstände, Zeilenabstand innen) brauchen eine
CSS-Einheit wie `px`, `em` oder `%`. Eine reine Zahl bekommt `px` angehängt,
sobald du das Feld verlässt.

## Alert {#alert}

Ein Alert zeigt bei einem Ereignis ein Bild, eine Nachricht und einen Ton und
blendet dann wieder aus. Alerts, die gleichzeitig ankommen, warten in einer
Warteschlange und laufen nacheinander.

- **Auslöser** – was den Alert zeigt: eine **Spende**, ein **Trinkgeld**,
  **Bits**, ein **Abo**, **verschenkte Abos**, ein **Follow** oder ein **Raid**
  auf deinem verbundenen Konto, oder ein **Benannter Auslöser**. Den sendet die Option _Auslöser senden_ einer Aktion oder ein
  Knoten _Send Trigger_ in einem beliebigen Logik-Graphen; trage hier denselben
  **Namen des Auslösers** ein.
- **Abo-Filter** – bei einem **Abo**-Alert: die **Stufe**, **Geschenkt** (Abo-Alerts
  lassen verschenkte Abos weg, auch bestehende, weil ein Geschenk schon sein
  eigenes Ereignis **verschenkte Abos** hat; sonst zeigte jedes verschenkte Abo
  zusätzlich einen Abo-Alert), **Neu oder Verlängerung** und **Mindestens
  Monate**. Twitch meldet eine Verlängerung nur, wenn die Person ihre
  Verlängerungsnachricht im Chat teilt. Ein Verlängerungs-Alert kann `${months}`
  und `${streak}` in seiner Nachricht zeigen.
- **Geschenk-Filter** – bei einem Alert für **verschenkte Abos**:
  **Geschenkgröße** (ein einzelnes Geschenk-Abo oder eine Geschenk-Bombe ab 2),
  **Mindestens Abos** und die **Stufe**. Ein neuer Alert für verschenkte Abos
  zeigt Geschenk-Bomben; für einzelne Geschenk-Abos lege einen zweiten Alert an
  und stelle seine Geschenkgröße auf einzeln. Die Nachricht kann `${count}`
  verwenden.
- **Nachricht** – der Text, mit Platzhaltern wie `${displayName}`, die aus dem
  Ereignis gefüllt werden (bei einem Raid auch `${viewerCount}`; bei einem
  benannten Auslöser jedes Feld dessen, was mitgeschickt wurde, oder
  `${payload}` für reinen Text).
- **Bildart** – ein festes **Bild** oder ein **Video**, und welches gezeigt wird.
- **Ton** und **Lautstärke** – werden bei jedem Alert abgespielt.
- **Anzeigedauer** – wie lange der Alert zu sehen ist, Ein- und Ausblenden
  eingeschlossen.
- **Abstand** – wie lange die Warteschlange bis zum nächsten Alert wartet.

Ein neuer Alert ist in Prozent seines eigenen Rahmens aufgebaut: Änderst du die
Größe des Alerts (oder der Gruppe, in der er liegt, wenn diese in Prozent
bemessen ist), wachsen Bild, Nachricht und Schriftgröße mit. Seine
**Schriftgröße** ist dann in **%** der Höhe der Nachricht. Vorher platzierte
Alerts behalten ihre Pixelgrößen.

### Erweiterungen {#extensions}

Plugins können einem Alert einen eigenen Abschnitt hinzufügen – zum Beispiel
ein Sprachausgabe-Plugin, das die Nachricht vorliest. Jede Erweiterung
erscheint als Schalter unter den Einstellungen des Alerts; schalte sie ein, um
sie diesem Alert hinzuzufügen, darunter stehen ihre eigenen Einstellungen. Ist
das Plugin nicht installiert, fehlt der Abschnitt, und ein Alert, der die
Erweiterung schon nutzt, funktioniert ohne sie weiter.

Sobald eine Erweiterung eingeschaltet ist, erscheinen unter **Erweiterungen**
zwei weitere Einstellungen:

- **Auf Erweiterungen warten** – ein Alert wartet, bis seine Erweiterungen
  bereit sind (etwa bis die Sprache erzeugt ist), bevor er erscheint,
  höchstens so viele Sekunden.
- **Wenn eine Erweiterung länger dauert** – was passiert, wenn die Zeit des
  Alerts abgelaufen ist, eine Erweiterung aber noch läuft (eine lange
  Nachricht wird noch vorgelesen): **Nach dem Alert zu Ende laufen lassen**,
  **Alert stehen lassen, bis sie fertig ist** (der Alert hält vor dem
  Ausblenden an) oder **Mit dem Alert beenden**.

## Chat-Overlays {#chat}

- **Chat-Overlay** (2D) und **Chat-Overlay (3D)** zeigen die neuesten
  Chatnachrichten eines Kontos. Stelle das **Konto**, die Zahl der **angezeigten
  Nachrichten** sowie **Schriftart**, **Schriftgröße**, **Textfarbe** und
  **Blasenfarbe** ein.
- **Laufender Chat (3D)** lässt jede Nachricht quer durch die Szene fliegen.
  Stelle die **Durchlaufzeit** und den Bereich der Höhen und Tiefen ein, in denen
  die Nachrichten fliegen.

## Stream-Widgets {#widgets}

Zielbalken, Timer und Ereignislisten für dein Overlay. Es sind 2D-Ebenen; jede
zeigt ihre Daten auf der Seite an und aktualisiert sich nur, wenn sich etwas
ändert.

### Ziel {#goal}

Ein Balken, der sich bis zu einem Zielwert füllt.

- **Ziel aus** – das **Twitch-Ziel** des Kanals (welche Art, wählst du unter
  **Twitch-Ziel**) oder ein **Eigenes Ziel** mit **Beschriftung** und
  **Zielwert**.
- Bei einem eigenen Ziel legt **Zählt** fest, welches Ereignis es voranbringt
  (Follows, Abos, verschenkte Abos, Bits, der Trinkgeldbetrag, Raid-Zuschauer
  oder ein benannter Auslöser) – oder _Nichts_, um es nur von Hand zu setzen.
  **Aktueller Stand** setzt es jederzeit von Hand.
- Der Stand liegt in einer Projekt-**Variable** – `goal`, oder `goal 2`,
  `goal 3`, …, wenn der Name schon vergeben ist, sodass sich zwei Ziele nie
  versehentlich einen Stand teilen. Auch Aktionen und andere Logik können ihn
  ändern; das Feld schlägt die schon verwendeten Variablennamen vor, falls zwei
  Widgets sich absichtlich einen teilen sollen.
- **Behalten** – den Stand beim Streamstart zurücksetzen (**Dieser Stream**)
  oder weiterzählen (**Über Streams hinweg**).

Twitch-Ziele brauchen die Freigabe für Ziele auf deinem Konto: Erscheint ein
Twitch-Ziel nicht, verbinde das Konto einmal neu.

### Countdown {#countdown}

Ein Timer, der **eine feste Dauer** oder **bis zu einer Uhrzeit** (etwa `20:00`)
herunterzählt. Nutze **Starten**, **Pausieren**, **Fortsetzen** und
**Zurücksetzen** in seinen Einstellungen. Dieselben Aktionen sind benannte
Auslöser – `countdown start`, `countdown pause`, … (den Grundnamen änderst du
unter **Namen der Auslöser**; ein zweiter Countdown beginnt mit
`countdown 2 start`, …, damit ein Auslöser nie beide steuert) –, sodass
Aktionen, Tastenkürzel und andere Logik ihn steuern können. **Bei null Auslöser senden** sendet einen benannten Auslöser,
wenn er abläuft, etwa um die Szene zu wechseln oder einen Alert zu zeigen.

Ein laufender Timer läuft nach einem Neustart von vspark weiter.

Solange noch Zeit übrig ist, fragen die Schaltflächen **Neu starten** und
**Zurücksetzen** vorher nach und zeigen, wie viel verloren ginge: Rückgängig
holt sie nicht zurück. Die Auslöser wirken sofort.

### Subathon-Timer {#subathon}

Ein Timer, dem Unterstützung Zeit hinzufügt.

- **Startzeit** – worauf **Starten** den Timer setzt.
- **Zeit pro** – wie viel Zeit ein Abo, ein verschenktes Abo, 100 Bits, eine
  Währungseinheit Trinkgeld oder ein Follow hinzufügt. Verschenkte Abos zählen
  einmal pro verschenktem Abo, nicht noch einmal als Abo.
- **Harte Grenze** – die größte Gesamtdauer (Startzeit plus alles
  Hinzugefügte), die der Timer erreichen kann; `0` heißt ohne Grenze.
- **Stufen der weichen Grenze** – ab einer Gesamtdauer zählt jede weitere Zeit
  weniger, zum Beispiel ab 12 Stunden ×0,5 und ab 24 Stunden ×0,25. Trage den
  **Geplanten Start** ein, um zu sehen, welcher Endzeit jede Stufe entspricht –
  der Timer erreicht eine Stufe, wenn er zu dieser Zeit enden würde.

Gesteuert wird er wie der Countdown (`subathon start`, `subathon pause`, …).

### Letzte Ereignisse {#recent}

Die neuesten Follows, Abos, verschenkten Abos, Bits, Trinkgelder und Raids, das
neueste zuerst. Schalte jede Art an oder aus, ändere den Text dazu und wie viele
**Einträge** angezeigt werden. **Behalten** leert die Liste beim Streamstart oder
behält sie über Streams hinweg.

Die **Vorlage** wählt das Aussehen: eine Liste, ein Laufband, der neueste
Eintrag groß (**Nur das Neueste**) oder in einer Zeile, oder **Das Neueste je
Art** – eine Zeile pro eingeschalteter Art, etwa der neueste Follower und das
neueste Abo. Um nur den neuesten Follower zu zeigen, schalte alle anderen Arten
aus. Die Liste behält die neuesten **Einträge**; erhöhe sie bei **Das Neueste je
Art**, falls eine seltenere Art herausfällt.

Unter **Aussehen**: die **Schriftart** (aus der Liste wählen oder eine beliebige
Schrift eintippen, die dort installiert ist, wo das Overlay läuft – für OBS auf
dem Streaming-PC), Größe und Farben sowie für die Zeilen **Hintergrund**,
**Ecken**, **Abstand zwischen Zeilen**, **Abstand innen**, **Namensstärke** und
**Textschatten**. Ecken und Abstände nehmen CSS-Größen wie `8px` oder `6px 10px`.

Die Liste bleibt über Neustarts von vspark erhalten; Ereignisse von bevor sie
eingerichtet wurde, werden nicht geladen.

### Top-Unterstützer {#top}

Eine Bestenliste, wer am meisten gegeben hat – **Sortiert nach** Bits,
Trinkgeld, verschenkten Abos, Abos oder Raid-Zuschauern – für **Dieser Stream**
oder **Über Streams hinweg**.

### Letztes Ereignis {#latest}

Ein Zuschauer: der letzte Follower, Abonnent, Schenker, Cheer, das letzte
Trinkgeld oder der letzte Raid. Wähle das **Ereignis** – für mehrere Arten setzt
du das Widget mehrmals ein. Der **Titel** (etwa „Letzter Follower“) wechselt mit
dem Ereignis, bis du einen eigenen schreibst. Beträge erscheinen bei
verschenkten Abos, Bits, Trinkgeld und Raids.

**Behalten** steht anfangs auf **Über Streams hinweg**: Der Letzte aus deinem
vorigen Stream bleibt stehen, bis jemand Neues kommt. Mit **Dieser Stream** wird
es beim Streamstart geleert. Die Designs sind **Karte**, **Eine Zeile** und
**Großer Name** ohne Hintergrund; unter **Aussehen** stellst du neben Schrift
und Farben **Hintergrund**, **Ecken** und **Innenabstand** des Kastens ein.

Für mehrere Ereignisse in einer Liste nimm stattdessen **Letzte Ereignisse**.

### Top-Unterstützer (Platz 1) {#topone}

Platz 1 der **Top-Unterstützer** mit seiner Summe – **Sortiert nach** Bits,
Trinkgeld, verschenkten Abos, Abos oder Raid-Zuschauern, für **Dieser Stream**
oder **Über Streams hinweg**. Der **Titel** („Top-Cheerer“, „Top-Schenker“, …)
folgt der Sortierung, bis du ihn änderst. Die Designs sind dieselben wie beim
**Letzten Ereignis**.

### Werbepause {#adbreak}

Erscheint, während eine Werbepause läuft, mit deiner **Nachricht** und der Zeit
bis zu ihrem Ende, und verschwindet danach wieder.

## Teile bleiben an ihrem Platz {#parts}

Die Objekte in einem Widget sind seine **Teile**. Du kannst sie wie jedes
andere Objekt auswählen, bearbeiten und umsortieren, aber nicht aus dem
Widget heraus oder in eine Gruppe darin verschieben und auch nicht einzeln
löschen: Die Logik des Widgets spricht sie an genau dieser Stelle an. Löschst
du das ganze Widget, verschwinden seine Teile mit ihm.

## Auflösen {#dissolve}

**Widget auflösen** (im Abschnitt Einstellungen und im Rechtsklickmenü des
Baums) macht aus einem Widget eine normale Gruppe. Darin ändert sich nichts,
aber die Einstellungen verschwinden und die Teile lassen sich frei verschieben
und löschen – für den Fall, dass du mehr anpassen willst, als die Einstellungen
erlauben. Auflösen lässt sich rückgängig machen.
