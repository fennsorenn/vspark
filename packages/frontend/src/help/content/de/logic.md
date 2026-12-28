# Logik {#logic}

Mit **Logik** kannst du Dinge automatisch als Reaktion auf Ereignisse geschehen
lassen, ohne zu programmieren. Sie ist optional — viele Setups brauchen sie nie
—, aber so baust du interaktive Momente, etwa Reaktionen auf deinen Chat oder
eine Kanal-Belohnung.

Du arbeitest mit Logik auf dem Tab **Logik**, indem du Kästchen auf einer
Arbeitsfläche miteinander verbindest.

## Aktionen oder Logik? {#actions-or-logic}

Fang mit einer [Aktion](topic:actions) an, wenn deine Idee zu „wenn *das*
passiert, tu *diese Schritte*“ passt und der Aktionen-Bereich beides anbietet:
ein Hotkey, ein Chat-Befehl, ein Stichwort oder eine Kanal-Belohnung, die einen
Clip abspielt, eine Mimik setzt, im Chat antwortet und so weiter. Du füllst ein
Formular aus und bist fertig.

Nimm Logik, wenn eine Aktion es nicht ausdrücken kann, zum Beispiel:

- eine Reaktion auf etwas, für das der Aktionen-Bereich keinen Auslöser hat,
  etwa ein Szenenwechsel in OBS oder der Start eines Streams;
- eine Entscheidung mit einer Bedingung, oder etwas, das sich eine Variable
  zwischen Ereignissen merkt;
- einen Wert, der ständig gesteuert wird statt einmal, etwa ein pulsierendes
  Licht.

Jede Aktion ist darunter ein Logikgraph: **Graph öffnen** an einer Aktion bringt
dich dorthin. Du kannst also mit einer Aktion anfangen und sie später hier
erweitern.

### Beispiel: ein müdes Gesicht in der BRB-Szene

Wenn OBS zu einer Szene namens *BRB* wechselt, schaut der Avatar entspannt.
(Dafür brauchst du eine [OBS-Verbindung](topic:obs#obs-websocket).)

1. Klicke im Tab **Logik** auf **+** neben **Globale Logik** und gib dem Graphen
   einen Namen.
2. Ziehe aus der Palette **OBS Scene Changed**, **Regex Match**, **If / Else**
   und **Set Expression** auf die Arbeitsfläche.
3. Verbinde **Name** von **OBS Scene Changed** mit **Text** von **Regex Match**
   und tippe `^BRB$` in dessen **Muster**.
4. Verbinde **Passt** von **Regex Match** mit **Bedingung** von **If / Else**.
5. Verbinde **Ereignis** von **OBS Scene Changed** mit **Eingang** von
   **If / Else** und **Dann** mit **Ausführen** von **Set Expression**.
6. Wähle bei **Set Expression** unter **Avatar** deinen Avatar, tippe `relaxed`
   in **Mimik** und `1` in **Gewichtung**.

Schalte OBS auf *BRB*: Das Ereignis läuft über die durchgezogenen Verbindungen,
und **If / Else** liest zum Entscheiden die gestrichelten Wertverbindungen. Um
das Gesicht bei deiner Rückkehr zurückzusetzen, verbinde **Sonst** mit einem
zweiten **Set Expression** mit Gewicht `0`.

## Automatisierungen {#automations}

Eine **Automatisierung** ist ein einzelnes Logik-Setup: eine Arbeitsfläche aus
verbundenen Knoten, die eine Aufgabe erfüllt. Du kannst mehrere Automatisierungen
haben, von denen jede ein anderes Szenario behandelt. Automatisierungen können
zum gesamten Projekt, zu einem Szenenknoten oder zu einer Ebene gehören.
Zum Umbenennen öffnest du sie und klickst in der Liste auf ihren Namen, drückst
**F2** oder rechtsklickst sie und wählst **Umbenennen…**. Tippe den neuen Namen
und drücke **Enter**; mit **Esc** bleibt der alte.

### Die Leiste über der Arbeitsfläche {#graph-header}

Solange ein Graph offen ist, zeigt eine schmale Leiste über der Arbeitsfläche
seinen Namen und wem er gehört — dem Projekt, einem Szenenknoten oder einer
Ebene. Klick auf den Namen, um ihn direkt dort umzubenennen, und schalte die
Automatisierung mit dem Schalter **An** ein oder aus (wie mit dem Punkt in
der Liste).

- Der Graph einer **Aktion** zeigt den Namen der Aktion; sein Schalter
  schaltet die Aktion ein oder aus, wie in der Aktionen-Liste.
- Der Graph eines **Verhaltens** zeigt dieselben Markierungen **Geändert**,
  **Vorlagen-Update** und **Kein Graph** wie die Eigenschaften des Verhaltens
  und **Graph zurücksetzen** (siehe
  [der Graph eines Verhaltens](topic:behaviors#graph)).
- **Schreibgeschützt** heißt: Der Graph läuft, hat aber keine gespeicherte
  Kopie und lässt sich hier nicht ändern.
- **Ausführlich** und **Kompakt** legen fest, wie die Knoten gezeichnet werden
  (siehe [Ausführlich und Kompakt](#compact)).

### Mehrere Graphen auf einmal {#select-several}

In der Graphenliste des Tabs **Logik** oder unter einem Element im Baum wählst du mit
**Strg**-Klick (**⌘** auf dem Mac) mehrere Graphen aus – auch von
verschiedenen Elementen –, mit **Umschalt**-Klick einen Bereich. Rechtsklicke
einen davon, um alle zu **kopieren**, zu **aktivieren**, zu **deaktivieren**
oder zu **löschen**. Eingefügte Graphen landen alle beim Element (oder im
Projekt), auf dem du einfügst; Löschen fragt einmal nach, und ein Rückgängig
holt alles zurück. Graphen, die zu einer Aktion oder einem Verhalten gehören,
lassen sich nicht auswählen – sie gehören zu ihrer Aktion oder ihrem
Verhalten.

## Knoten und Verbindungen {#nodes}

![Ereignis- und Wertverbindungen](/help/diagrams/logic-wire.svg)

*Knoten werden Ausgang → Eingang verbunden. Eine durchgezogene Verbindung mit eckigen Enden trägt Ereignisse (einen Moment); eine gestrichelte Verbindung mit Rauten-Enden trägt Werte (Daten, die bei Bedarf gelesen werden). Die Farbe zeigt die Art der Daten.*

Eine Logik-Arbeitsfläche besteht aus **Knoten** (den Kästchen), die durch
**Verbindungen** (den Linien dazwischen) verknüpft sind. Jeder Knoten erledigt
eine kleine Sache — auf ein Ereignis warten, eine Zufallszahl wählen, eine
Animation abspielen —, und die Verbindungen tragen Informationen von einem Knoten
zum nächsten, von links nach rechts.

Um etwas zu bauen, ziehe Knoten aus der Palette auf die Arbeitsfläche — oder
klicke eine Karte der Palette an (oder drücke **Enter** darauf), dann landet
der Knoten in der Mitte der Arbeitsfläche — und verbinde einen Ausgang eines
Knotens mit einem Eingang eines anderen. Ein leerer Graph schlägt ein paar
häufige Auslöser für den Anfang vor: Klick einen an, um ihn abzulegen. Um eine
Verbindung zu entfernen, klicke sie an: Sie leuchtet auf, und das Feld rechts
zeigt, wo sie verläuft, mit **Verbindung entfernen**. **Entf** oder die
**Rücktaste** entfernen sie ebenfalls.

### Einen Knoten lesen {#node-cards}

Der Kopf eines Knotens zeigt seinen Namen und wann er zuletzt lief („vor
120 ms“ in Grün, solange es frisch ist, „nie“, wenn er noch nicht lief). Jede
Zeile ist ein Verbindungspunkt, in einfachen Worten (fahr über einen Namen, um
die ID dahinter zu sehen). Ein Eingang, der einen eintippbaren Wert nimmt — Text, eine Zahl, ein
Häkchen, eine Auswahl —, zeigt sein Feld in derselben Zeile: Tippe einen Wert
ein oder schließ stattdessen eine Verbindung an. Sobald eine Verbindung ihn
speist, macht das Feld Platz für **← Name dessen, was ihn speist**; fahr
darüber, um zu sehen, welcher Knoten das ist. Darunter können nach einer Linie
ein paar weitere Einstellungen stehen, dann **+N weitere…**.

### Der Knoten in den Eigenschaften {#node-inspector}

Klick einen Knoten an, um ihn rechts im Feld **Eigenschaften** zu sehen: seinen
Namen, was er tut, seine Art und Kategorien (klein und grau, zum Beispiel
`text_contains · Werkzeuge`) und ein großes Feld für jeden Eingang, in den du
einen Wert eintippen kannst — dieselben Werte wie die Felder auf der Karte;
änderst du das eine, ändert sich das andere. Eingänge, die eine Verbindung
speist, stehen unter **Verbunden**, mit dem, was sie speist. Das **?** neben
dem Namen öffnet die Hilfe zu dieser Art von Knoten. Sind mehrere Knoten
ausgewählt, bitten die Eigenschaften nur darum, einen zu wählen.

### Ausführlich und Kompakt {#compact}

Die beiden Knöpfe **Ausführlich** und **Kompakt** in der Leiste über der
Arbeitsfläche legen fest, wie die Knoten gezeichnet werden. **Ausführlich**
zeigt jeden Verbindungspunkt und jede Einstellung an jedem Knoten. **Kompakt**
hält große Graphen lesbar: Ein Knoten zeigt nur seinen Namen, die
Verbindungspunkte mit Verbindung, wie viele ausgeblendet sind (**+2 Eingänge**)
und eine einzeilige Zusammenfassung seiner Werte (zum Beispiel `Fröhlich · 3 s`).
Der ausgewählte Knoten zeigt alles, und solange du eine neue Verbindung ziehst,
klappen alle Knoten auf, damit du sie auf jedem Eingang ablegen kannst. Die
Wahl merkt sich dieser Browser; am Graphen selbst ändert sie nichts.

Die **Legende** unten links auf der Arbeitsfläche fasst Formen und Farben
zusammen; ein Klick auf ihren Titel klappt sie ein.

## Ereignisse und Werte {#events}

Verbindungen tragen zwei Arten von Informationen:

- **Ereignisse** sind Momente — „eine Nachricht ist eingetroffen“, „der Timer
  hat ausgelöst“. Sie fließen durch den Graphen und lassen Dinge geschehen.
- **Werte** sind Daten — eine Zahl, etwas Text, ein Name. Knoten lesen Werte,
  wenn sie sie brauchen.

Auf der Arbeitsfläche unterscheidest du sie an der Form:

- **Ereignisse** haben eine **durchgezogene** Verbindung und **gefüllte,
  eckige** Verbindungspunkte. Eine Verbindung leuchtet kurz auf, wenn ein
  Ereignis durch sie läuft.
- **Werte** haben eine **gestrichelte** Verbindung und **hohle Rauten** als
  Verbindungspunkte.

Die **Farbe** einer Verbindung und ihrer Punkte zeigt die Art der Daten, nicht
ob es ein Ereignis oder ein Wert ist: zum Beispiel Grau für eine Zahl oder
einen einfachen Auslöser, Rot für an/aus, Türkis für Text. Übereinstimmende
Farben und Formen zeigen dir, was womit verbunden werden kann.

## Stream-Auslöser {#triggers}

Logik kann auf Live-Stream-Ereignisse von verbundenen [Konten](topic:overview)
reagieren — ein neuer Follower, ein Abo, ein Chat-Befehl, eine
Kanalpunkt-Einlösung und mehr. Kombiniere einen Auslöser-Knoten mit einem
Aktions-Knoten (eine Animation abspielen, ein Overlay zeigen, einen Effekt
erzeugen), um automatische Reaktionen für dein Publikum zu erstellen.

Logik kann auch antworten: Die Aktion **Chat senden** postet beim Auslösen eine
Nachricht in deinen Kanal. Ihre Nachricht ist eine Vorlage — schreibe festen
Text gemischt mit `${Platzhaltern}` und verbinde dann einen Wert mit jedem
benannten Eingang, um die Lücken zu füllen (zum Beispiel einen neuen Follower
mit Namen begrüßen). Zum Senden muss das Konto einmal neu verbunden werden,
damit es die Berechtigung zum Schreiben im Chat erteilt.

## System-Tastenkürzel {#hotkeys}

Der Auslöser **System-Tastenkürzel** reagiert, wenn du irgendwo auf dem
Computer, auf dem vspark läuft, eine Tastenkombination drückst — auch wenn
vspark im Hintergrund ist und eine andere App im Vordergrund läuft. Ideal für
freihändige Momente während des Streamens: per Tastendruck eine Animation
abspielen, einen Ausdruck wechseln oder ein Overlay einblenden.

Klicke im Knoten auf **Tastenkürzel festlegen…** und drücke die gewünschten
Tasten, zum Beispiel `Strg + F8` (**Escape** bricht ab). Die Häkchen für die
Zusatztasten — **Strg**, **Umschalt**, **Alt**, **Win / Cmd** (die
Windows-/Command-Taste) — folgen dem, was du gedrückt hast; du kannst sie auch
von Hand setzen oder entfernen. Die Übereinstimmung ist exakt: Ein
Kürzel `Strg + S` löst nicht bei `Strg + Umschalt + S` aus. Verbinde den
Ereignisausgang des Knotens mit einer Aktion, um darauf zu reagieren.

Da die Tastatur systemweit überwacht wird, funktioniert dies nur, wenn der
Server auf deinem eigenen Rechner läuft. Auf einem Headless- oder
Remote-Server oder dort, wo das Betriebssystem globale Tastatur-Hooks
blockiert, löst das Kürzel einfach nie aus — sonst wird nichts beeinträchtigt.

## Bedingungen und Text {#conditions}

Ein paar kleine Knoten helfen dir zu entscheiden, *ob* etwas passieren soll und
*was* gesagt wird:

- **If / Else** gibt ein Ereignis an seinen Ausgang **Dann** weiter, wenn die
  Bedingung wahr ist, sonst an **Sonst**. Verbinde einen beliebigen Ja/Nein-Wert
  mit der Bedingung.
- **Equals** sagt dir, ob zwei Werte gleich sind (bei Text zählt
  Groß-/Kleinschreibung).
- **Chat Rank** prüft, ob jemand im Chat mindestens Abonnent, VIP, Moderator
  oder der Streamer selbst ist — verbinde die passenden Ausgänge eines
  Chat-Auslösers und wähle den Mindestrang aus der Liste (verbindest du
  stattdessen einen Text, nutze `everyone`, `sub`, `vip`, `mod` oder
  `broadcaster`).
- **Regex Match** prüft Text gegen ein Muster und zieht Teile daraus heraus.
  Gib einem Teil des Musters einen Namen, etwa `(?<user>\w+)`, dann bekommt er
  einen eigenen Ausgang — so kann ein Befehl wie `!so bob` den Namen `bob` an
  den nächsten Knoten weitergeben.
- **Format Text** baut eine Nachricht aus einer Vorlage mit `${Platzhaltern}` —
  genau wie **Send Chat** — gefüllt aus seinen benannten Eingängen oder aus den
  benannten Teilen eines Regex Match.

## Variablen und Zähler {#variables}

Variablen merken sich einen Wert zwischen Ereignissen — einen Todeszähler, die
letzte Person, die eine Belohnung eingelöst hat, eine laufende Summe. **Set
Variable** speichert einen Wert, **Increment Variable** zählt eine Zahl hoch
(um 1, wenn du nichts anderes angibst), und **Get Variable** liest ihn wieder
aus.

Alle Automatisierungen im Projekt teilen sich dieselben Variablen: Eine
Automatisierung kann zählen und eine andere den Zählerstand anzeigen. Soll eine
Variable nur einer Automatisierung gehören, verbinde den Knoten **This Logic**
mit ihrem **Bereich**. Setze das Häkchen bei **Nach Neustart behalten**, damit
der Wert einen Neustart von vspark übersteht; sonst beginnt er von vorn.

Beim Tippen von **Name** oder **Bereich** schlägt das Feld die Namen vor, die in
diesem Bereich schon verwendet werden (bei **Bereich** die Automatisierungen des
Projekts) – wähle einen, um dieselbe Variable zu nutzen, oder tippe einen neuen
Namen. Dasselbe gilt für **Gruppe**-Namen von Cooldowns und, weiter unten, für
Auslösernamen.

## Abklingzeiten und Combos {#combos}

- **Cooldown** lässt ein Ereignis höchstens einmal pro eingestellter Sekundenzahl
  durch; Ereignisse, die zu früh kommen, gehen stattdessen über **Blockiert**
  hinaus. Gib mehreren Abklingzeiten denselben **Gruppe**-Namen, dann teilen sie
  sich eine — praktisch, wenn mehrere Chat-Befehle nicht zusammen gespammt
  werden sollen.
- **Combo Threshold** zählt Ereignisse, die kurz hintereinander kommen
  (innerhalb von **Zeitfenster (s)**), und löst einmal aus, sobald die Anzahl die
  Schwelle erreicht — etwa fünf Leute, die dasselbe Emote posten.
- **Combo Timeout** löst aus, wenn eine Serie von Ereignissen abreißt, und
  liefert die endgültige Anzahl (**Anzahl**).
- Verbinde den Namen der Person im Chat mit **Einmal zählen pro** einer Combo,
  damit jede Person nur einmal zählt.

## Auslöser zwischen Automatisierungen {#custom-triggers}

**Send Trigger** feuert einen benannten Auslöser, und jeder **On Trigger**-Knoten
mit demselben Namen — in jeder Automatisierung dieses Projekts — reagiert darauf.
Über **Daten** kannst du Daten mitschicken. So kann eine Automatisierung eine
andere starten, zum Beispiel ein Chat-Befehl, der einen woanders gebauten Alarm
auslöst. Ein Auslöser kann sich nicht erneut selbst auslösen, solange er noch
verarbeitet wird — Schleifen brechen also von selbst ab. Das Feld **Name** schlägt
die Auslösernamen vor, die im Projekt schon verwendet werden.

## Kopien erzeugen {#spawn-clip}

**Spawn Clip** zeigt eine Kopie des Elements, dem ein Track-Clip gehört — ein
Szenenknoten oder eine Ebene — und spielt den Clip auf der Kopie ab; das
Original bleibt, wie es ist. Löst du den Knoten mehrmals aus, entstehen mehrere
Kopien, jede mit ihrem eigenen Durchlauf des Clips. Gedacht ist das für kurze,
einmalige Momente: Eine Chatnachricht fliegt über den Bildschirm und
verschwindet.

Eine Kopie verschwindet, wenn:

- der Clip sein Ende erreicht;
- das **Zeitlimit (s)** abläuft, falls du eines einstellst (in Sekunden; leer oder 0
  heißt kein Zeitlimit). Mit Zeitlimit verschwindet die Kopie bei dem, was
  zuerst kommt: dem Ende des Clips oder dem Zeitlimit;
- du den Clip stoppst (die Stopp-Taste in der Zeitleiste oder ein Stopp von
  außen, z. B. über die API);
- das Projekt ausgeschaltet wird;
- das Original, seine Szene oder der Clip gelöscht wird.

Den Clip zu pausieren entfernt keine Kopien, ebenso wenig, wenn der Clip auf
dem Original selbst sein Ende erreicht.

Ein Clip in Schleife erreicht nie sein Ende, seine Kopie bleibt also, bis du
den Clip stoppst oder das Projekt ausschaltest. Läuft der Clip in Schleife,
stell ein Zeitlimit ein. Die Knotenkarte warnt dich, wenn ihr Clip in
Schleife läuft und kein Zeitlimit gesetzt ist; ein Zeitlimit, das von einem
anderen Knoten kommt, zählt als gesetzt.

## Lichter in Theme-Farben {#colour-lights}

**Colour Set Colour** liefert eine Farbe aus dem Standard-Farbset deines
Projekts (dem, das dein oberstes Theme nennt): Trag ihren Namen bei **Name**
ein, etwa `accent`, `accent-2`, `accent-3`, `text`, `surface`, `backdrop` oder
`frame`. Der Knoten feuert **Geändert**, wenn sich diese Farbe ändert — du
bearbeitest das Set, oder ein anderes Lied beginnt bei einem Set, das dem
Cover des Lieds folgt — und einmal beim Start der Automatisierung. Ein Set,
das dem Bild eines Elements folgt, hat hier kein Element und nimmt sein
Ersatzset.

So färbst du ein Licht: Verbinde **Geändert** mit **Ausführen** von **Set
Object Property**, die Farbe mit **Wert**, das Licht mit **Ziel**, und stelle
bei **Eigenschaft** `light.color` ein (`light.intensity` setzt die Helligkeit). Das
Licht behält seine eigene gespeicherte Farbe; die Farbe der Automatisierung
gilt, solange sie läuft. Mit **Änderung speichern** wird die Farbe stattdessen im Licht
gespeichert: Seine Einstellungen zeigen sie dann, und sie bleibt, wenn die
Automatisierung endet. Jede Änderung ist dann eine gespeicherte Bearbeitung –
lass es also aus bei Werten, die sich viele Male pro Sekunde ändern.

### Live-Werte {#live-values}

Was eine Automatisierung zur Laufzeit setzt – eine Position, eine Deckkraft,
die Farbe eines Lichts –, ändert den gespeicherten Wert nicht. Das Feld in den
Eigenschaften zeigt und bearbeitet weiter den gespeicherten Wert, und eine Zeile
**Live** darunter zeigt den Wert, der gerade gilt. Endet die Automatisierung,
gilt wieder der gespeicherte Wert.

**Smooth** führt eine Zahl oder Farbe über **Zeit (s)** Sekunden an ihren
Eingang heran, statt zu springen. Für ein weiches Überblenden feuerst du Set
Object Property von einer **Clock** aus und führst den Wert durch Smooth.
