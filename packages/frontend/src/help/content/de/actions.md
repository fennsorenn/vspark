# Aktionen {#overview}

**Aktionen** sind fertige Automatisierungen für typische Stream-Momente — du
richtest sie ein, indem du ein Formular ausfüllst, statt Knoten zu verbinden.
Ein Tastenkürzel, das einen Clip abspielt, ein Chat-Befehl, der mit einem Zähler
antwortet, oder eine Emote-Combo, die eine Animation auslöst, ist jeweils eine
Aktion.

Jede Aktion besteht aus einem **Auslöser** — was sie startet (ein Tastenkürzel,
ein Chat-Befehl, eine Kanalpunkte-Belohnung, …) — und einem oder mehreren
**Schritten** — was sie tut (einen Clip abspielen, im Chat antworten, einen Song
überspringen, …). Den Auslöser kannst du jederzeit austauschen: Eine Aktion, die
bei `!skip` einen Song überspringt, lässt sich auf ein Tastenkürzel umstellen,
ohne sonst etwas zu ändern.

Aktionen gehören zum ganzen Projekt und liegen im Tab **Aktionen**. Hinter jeder
Aktion steht ein normaler [Logik](topic:logic)-Graph, den vspark aus den
Einstellungen der Aktion für dich baut — du musst ihn dir nie ansehen, kannst
ihn aber jederzeit öffnen und ändern.

## Eine Aktion hinzufügen {#add}

Solange der Tab Aktionen offen ist, hat der Bereich unten drei Modi:

- **Aktionen**: fertige Kombinationen aus Auslöser und Schritt, etwa
  *Chat-Befehl mit Antwort* oder *Tastenkürzel-Clip*.
- **Auslöser**: eine Aktion mit einem Auslöser beginnen und die Schritte danach
  hinzufügen.
- **Schritte**: eine Aktion mit einem Schritt beginnen; sie bekommt einen
  passenden Auslöser, den du ändern kannst.

Die Tabs ordnen die Karten nach Kategorie: **Alle** zeigt alles, die anderen
*Chat*, *Stream-Ereignisse*, *Eingabe*, *Automatisierung*, *Animation*,
*Avatar*, *Medien* und *Szene*. Auslöser und Schritte eines Plugins landen
entweder in einer davon oder in einem eigenen Tab mit dem Namen des Plugins.
Über das Suchfeld findest du etwas nach Namen.

Jede Karte hat Knöpfe, die sagen, was sie tun:

- **Neue Aktion** legt aus der Karte eine neue Aktion an.
- **Als Auslöser** (Auslöser-Karten) macht sie zum Auslöser der geöffneten
  Aktion — der alte wird ersetzt. Beim aktuellen Auslöser ist der Knopf
  ausgegraut.
- **Schritt hinzufügen** (Schritt-Karten) hängt sie als letzten Schritt an die
  geöffnete Aktion an.

Der Bereich zeigt, welche Aktion geöffnet ist; ist keine offen, legen die Karten
nur neue Aktionen an.

Die neue Aktion öffnet sich sofort im Hauptbereich. In der Liste links sind die
Aktionen **nach Auslöser-Kategorie** gruppiert — oder, mit der Auswahl oben,
nach Schritt-Kategorie, nach Auslöser oder nach Schritt. Die Gruppierungen nach
Schritt richten sich nach dem ersten Schritt. Jede Zeile zeigt den Namen der
Aktion, ihren Auslöser und je Schritt eine Zeile.

- Klicke auf eine Zeile, um die Aktion zu bearbeiten.
- Das Kästchen am Anfang einer Zeile schaltet die Aktion ein oder aus, ohne sie
  zu löschen.
- Das **+** neben dem Namen einer Gruppe legt mit einem Klick eine weitere
  Aktion dieser Art an.
- **Aktion löschen** (unten in den Einstellungen) löscht die Aktion samt Graph
  (**Rückgängig** holt beides zurück).

## Mehrere Aktionen auswählen {#select-several}

Ein Klick öffnet eine Aktion. Mit **Strg**-Klick (**⌘** auf dem Mac) fügst
du eine zur Auswahl hinzu oder entfernst sie, mit **Umschalt**-Klick wählst
du einen Bereich, mit **Strg+A** alle; **Esc** hebt die Auswahl auf.
Rechtsklicke eine davon, um alle **einzuschalten**, **auszuschalten** oder zu
**löschen**. Löschen (oder die **Entf**-Taste) fragt einmal nach und entfernt
jede Aktion samt ihrem Graphen; ein Rückgängig holt sie zurück.

## Auslöser, Optionen und Schritte {#steps}

Die Einstellungen einer Aktion haben drei Teile:

- **Auslöser**: was die Aktion startet, mit seinen eigenen Einstellungen (das
  Tastenkürzel, der Befehl, die Belohnung, …). **Auslöser ändern** schaltet den
  Bereich unten auf *Auslöser*; klicke beim neuen auf **Als Auslöser**.
  Schritte und Optionen bleiben erhalten.
- **Optionen**: wie oft die Aktion laufen darf — [wer sie nutzen
  darf](#chat_command), eine [Abklingzeit](#cooldown), eine Abklingzeit **pro
  Zuschauer** und ein [Zähler](#counter). Es erscheinen nur die Optionen, die
  der Auslöser unterstützt: Ein Tastenkürzel kennt keinen Zuschauer, also gibt es
  dort weder Rang noch Abklingzeit pro Zuschauer.
- **Schritte**: was die Aktion tut. **Schritt hinzufügen** schaltet den Bereich
  unten auf *Schritte*; **Schritt hinzufügen** auf einer Karte hängt ihn am Ende
  an. **Entfernen** löscht einen — um einen Schritt zu tauschen, füge den neuen
  hinzu und entferne den alten. Bei mehreren
  Schritten wählst du, wie sie laufen:
  - *Alle der Reihe nach* — jeder Lauf führt jeden Schritt aus.
  - *Einer pro Lauf, abwechselnd* — jeder Lauf führt den nächsten Schritt aus,
    danach geht es von vorne los. Zwei Schritte ergeben einen Ein/Aus-Schalter.

Ein Schritt aus einem Plugin, das nicht installiert ist oder nicht läuft, wird
als **fehlt** angezeigt, und die Aktion läuft nicht, bis das Plugin wieder da
ist.

## Eingaben von Schritten {#inputs}

Manche Schritte brauchen einen Wert, mit dem sie arbeiten — ein Songwunsch
braucht den Song, *Falscher Song* muss wissen, wer gefragt hat, eine Antwort
braucht ihre Nachricht. Jede solche **Eingabe** ist ein Text, den du schreibst,
mit [Platzhaltern](#placeholders) für das, was der Auslöser liefert:

- `${message}` — der Text nach einem Chat-Befehl oder der Text, den ein
  Zuschauer beim Einlösen einer Belohnung eingegeben hat;
- `Never Gonna Give You Up` — ein fester Song, zum Beispiel bei einem Hotkey;
- `${message} (gewünscht von ${user})` — beides gemischt.

Unter jeder Eingabe stehen die Platzhalter, die der Auslöser der Aktion
liefert; ein Klick fügt einen ein. Ein Platzhalter, den der Auslöser **nicht**
liefert, wird rot markiert — zum Beispiel `${user}`, nachdem du den Auslöser auf
einen Hotkey umgestellt hast. Er bleibt beim Ausführen leer.

Eine Eingabe, die eine **Zahl** erwartet (etwa eine Position in der
Warteschlange), kann auch eine Rechnung sein: `${message} - 1`, `${count} * 2`.
Ist das Ergebnis keine Zahl, bekommt der Schritt keinen Wert.

Eine nötige Eingabe, die leer ist oder einen Platzhalter nutzt, den der Auslöser
nicht liefert, zeigt an der Aktion **braucht Eingabe**.

## Tastenkürzel {#hotkey}

Ein **Tastenkürzel** reagiert auf eine Tastenkombination, die irgendwo auf dem
Computer mit vspark gedrückt wird — auch wenn vspark nicht das aktive Fenster
ist.

- **Kürzel**: Klicke auf die Schaltfläche und drücke dann die gewünschten
  Tasten (zum Beispiel `Strg + Umschalt + 1`). `Esc` bricht ab.

Um auf derselben Taste zwischen mehreren Reaktionen zu wechseln, gib der Aktion
mehrere Schritte und wähle *Einer pro Lauf, abwechselnd*.

### Wenn Tastenkürzel nicht auslösen {#hotkey-trouble}

vspark hört selbst auf die Tastatur, ohne ein eigenes Hilfsprogramm. Klappt das
nicht, zeigen die Einstellungen des Tastenkürzels einen roten Hinweis mit dem
Grund und eine Schaltfläche **Erneut versuchen**. Häufige Ursachen:

- **Sicherheitssoftware** hat den Tastatur-Hook blockiert. Erlaube vspark dort
  und klicke dann auf **Erneut versuchen**.
- **Linux mit Wayland**: vspark sieht nur Tasten, die in X11-(XWayland-)Fenster
  getippt werden. Ein gelber Hinweis sagt daher, dass Tastenkürzel nicht
  auslösen, solange eine Wayland-App den Fokus hat. Melde dich in einer
  X11-Sitzung an, damit Tastenkürzel überall funktionieren.
- **macOS**: Erlaube vspark unter *Systemeinstellungen → Datenschutz &
  Sicherheit → Bedienungshilfen* (und *Eingabeüberwachung*) und klicke dann auf
  **Erneut versuchen**.

## Chat-Befehl {#chat_command}

Ein **Chat-Befehl** reagiert, wenn jemand einen Befehl wie `!hug` in deinen Chat
(Twitch) schreibt.

- **Befehl** und **Aliase**: der Befehlsname (mit oder ohne `!`) und weitere
  Namen mit derselben Wirkung, getrennt durch Leerzeichen oder Kommas — `!hug`
  mit den Aliasen `cuddle snuggle` reagiert auch auf `!cuddle` und `!snuggle`.
  Groß- und Kleinschreibung spielen keine Rolle.
- **Argumente müssen passen** (optional): ein [Muster](#patterns), zu dem der
  Text nach dem Befehl passen muss, zum Beispiel `^@?(?<target>\w+)$` für „genau
  ein Name“. Passt er nicht, passiert nichts. Benannte Gruppen werden zu
  [Platzhaltern](#placeholders).
- **Wer darf ihn nutzen** (eine Option): alle oder nur Abonnenten, VIPs,
  Moderatoren oder der Broadcaster (jeder Rang schließt die höheren ein). Die
  Optionen stehen im Abschnitt **Optionen** unter dem Auslöser.

Beispiel: Befehl `!hug`, Schritt *Im Chat antworten* mit
`${user} umarmt ${args}! (${count} Umarmungen bisher)` und eingeschaltetem
Zähler.

## Chat-Nachricht {#chat_message}

Eine **Chat-Nachricht** reagiert auf jede Chat-Nachricht, deren *gesamter* Text
zu einem [Muster](#patterns) passt. Benannte Gruppen im Muster werden zu
[Platzhaltern](#placeholders).

Beispiel: Das Muster `"(?<quote>.+)" - (?<who>[^.]+)\. (?<year>\d{4})` passt auf
`"I'll be back" - Terminator. 1984`, und eine Antwort kann `${quote}`, `${who}`
und `${year}` verwenden.

## Chat-Stichwort {#chat_keyword}

Ein **Chat-Stichwort** reagiert, wenn eines seiner Stichwörter oder Emotes
irgendwo in einer Chat-Nachricht vorkommt — als ganzes Wort, ohne Rücksicht auf
Groß- und Kleinschreibung (`LUL` passt auf „haha lul!“, aber nicht auf „LULZ“).

- **Stichwörter**: Wörter, Wortgruppen oder Emote-Namen, durch Kommas getrennt.

## Stichwort-Combo {#keyword_combo}

Eine **Stichwort-Combo** reagiert, wenn ein Stichwort oder Emote gespammt wird:
Sie zählt die Chat-Nachrichten, die es enthalten, solange jede neue Nachricht
**innerhalb** der angegebenen Sekunden nach der vorherigen kommt. Kommt so lange
keine Nachricht, endet die Combo und die Zählung beginnt von vorn.

- **Modus** entscheidet, wann die Schritte laufen:
  - **Bei Schwelle**: sobald die Anzahl die **Schwelle** erreicht.
  - **Nach Ablauf**: wenn die Combo endet, falls die Anzahl die **Schwelle** bis
    dahin erreicht hat — sie laufen also, nachdem der Spam abgeklungen ist.

  Den Modus zu ändern baut den Graphen der Aktion neu (siehe [Einstellungen, die
  den Graphen neu bauen](#value-shape)).
- **Jeden Chatter nur einmal zählen**: Wer das Stichwort wiederholt, zählt weder
  erneut noch hält er die Combo am Leben. Schalte es aus, um jede Nachricht zu
  zählen.
- **Abschlussnachricht** (optional): eine Chat-Nachricht, die gesendet wird, wenn
  eine Combo endet, die die Schwelle erreicht hat, mit `${count}` für die
  Endanzahl.

## Einlösung {#redemption}

Eine **Einlösung** reagiert, wenn ein Zuschauer eine deiner
Kanalpunkte-Belohnungen einlöst.

- **Belohnung**: der Titel der Belohnung, genau wie auf Twitch benannt (Groß- und
  Kleinschreibung spielen keine Rolle).
- **Einlösung als erledigt markieren**: markiert sie auf Twitch als erfüllt, wenn
  die Aktion läuft, sodass sie aus deiner Warteschlange verschwindet. Das braucht
  die Berechtigung des Kontos, Einlösungen zu verwalten, und funktioniert nur für
  Belohnungen, die von derselben App angelegt wurden.

## Eingehender Raid {#raid}

Ein **Eingehender Raid** startet die Aktion, wenn ein anderer Kanal deinen
raidet. Der Raider ist `${user}` (Anzeigename) und `${username}` (Login),
`${viewers}` ist die Zahl der Zuschauer, die mitkamen. Zusammen mit dem Schritt
[Shoutout](#shoutout) bekommt jeder Raider einen Shoutout (Vorlage
**Raid-Shoutout**).

## Benannter Auslöser {#named_trigger}

Ein **Benannter Auslöser** startet die Aktion, wenn ein Auslöser mit einem
bestimmten Namen gesendet wird — vom Schritt [Benannten Auslöser
senden](#trigger) einer anderen Aktion, vom **Send Trigger**-Knoten eines
[Logik](topic:logic)-Graphen, von einem Widget oder einem Plugin.

- **Name des Auslösers**: der Name, auf den gehört wird, genau wie er gesendet
  wird. Das Feld schlägt die im Projekt schon verwendeten Namen vor. Leer: Die
  Aktion läuft nie.

## Im Chat antworten {#reply}

Der Schritt **Im Chat antworten** sendet eine Chat-Nachricht. Die **Nachricht**
ist eine [Eingabe](#inputs) — schreib sie mit [Platzhaltern](#placeholders) für
das, was der Auslöser liefert. Leer gelassen wird nichts gesendet. **Konto**
legt fest, wer sie sendet (siehe [Konto](#account)).

## Shoutout {#shoutout}

Der Schritt **Shoutout** gibt einem Kanal einen Twitch-Shoutout. **Kanal** ist
eine [Eingabe](#inputs), standardmäßig `${username}`: der Raider bei einem
[Eingehenden Raid](#raid) oder zum Beispiel `${args}` bei einem Chat-Befehl wie
`!so jemand` (ein `@` am Anfang wird ignoriert).

Twitch erlaubt einen Shoutout alle 2 Minuten, denselben Kanal einmal pro
Stunde, und nur, während du live bist. Mit **Wenn es zu früh ist, warten und
erneut versuchen** (Standard) wartet ein Shoutout, den Twitch als zu früh
ablehnt, und wird gesendet, sobald er erlaubt ist. Mehrere wartende Shoutouts
gehen nacheinander raus, und ein Kanal, der schon wartet, kommt nicht doppelt
dazu. Sie verfallen, wenn dein Stream endet, oder nach **Höchstens warten**
Minuten (0: bis der Stream endet). Ausgeschaltet wird ein zu früher Shoutout
übersprungen.

vspark kennt nur die Shoutouts, die es selbst gesendet hat. Nach einem, den du
von Hand im Chat gegeben hast, versucht es alle 2 Minuten erneut, bis Twitch
ihn annimmt. Wartende Shoutouts gehen bei einem Neustart von vspark verloren.
Das Konto braucht die Twitch-Berechtigung, Shoutouts zu verwalten.

## Benannten Auslöser senden {#trigger}

Der Schritt **Benannten Auslöser senden** sendet bei jedem Lauf der Aktion einen
benannten *Auslöser*. Jeder [Logik](topic:logic)-Graph im Projekt kann mit einem
**On Trigger**-Knoten gleichen Namens darauf reagieren, und jede Aktion mit
einem [Benannten Auslöser](#named_trigger) dieses Namens läuft. Leer gelassen
wird nichts gesendet. Das Feld schlägt die im Projekt schon verwendeten
Auslösernamen vor; Namen von Cooldown-Gruppen werden genauso vorgeschlagen.

Der Auslöser trägt **Daten**:

- **Feld hinzufügen** fügt einen Namen und einen Wert hinzu, geschrieben wie eine
  [Eingabe](#inputs) — zum Beispiel `song` = `${message}`. Die empfangende
  Aktion liest ihn als `${payload.song}`.
- **Empfangene Daten der Aktion weitergeben** (standardmäßig an) schickt alles
  mit, was der Auslöser geliefert hat (die Chat-Nachricht, die Einlösung, die
  Daten eines benannten Auslösers); deine Felder kommen obendrauf.

## Platzhalter {#placeholders}

Antworten, Nachrichten und [Eingaben](#inputs) von Schritten können Platzhalter
der Form `${name}` enthalten, die beim Ausführen der Aktion ersetzt werden.
Welche es gibt, hängt vom Auslöser ab:

| Platzhalter | Bedeutung |
|---|---|
| `${user}` | Der Anzeigename des Chatters oder Zuschauers |
| `${username}` | Sein Login-Name (kleingeschrieben, ändert sich nicht mit dem Anzeigenamen) |
| `${message}` | Der Text des Auslösers: alles nach dem Befehl, die Chat-Nachricht oder der beim Einlösen eingegebene Text |
| `${args}` | Alles nach dem Befehl (Chat-Befehl) |
| `${reward}` | Der Titel der Belohnung (Einlösung) |
| `${userId}` | Die Twitch-Nutzer-ID des Raiders (eingehender Raid) |
| `${viewers}` | Wie viele Zuschauer mit dem Raid kamen (eingehender Raid) |
| `${combo}` | Die Zählung einer Stichwort-Combo |
| `${count}` | Der Wert des Zählers nach dem Zählen (siehe [Zähler](#counter)) — jede Aktion hat ihn |
| `${groups.…}` | Eine *benannte Gruppe* eines Musters, z. B. `${groups.quote}` für `(?<quote>…)` |
| `${payload.…}` | Ein Feld der Daten des Auslösers, z. B. `${payload.song}` für einen benannten Auslöser, der mit einem Feld `song` gesendet wurde |

Ein Platzhalter ohne Wert bleibt leer.

## Muster {#patterns}

Muster sind *reguläre Ausdrücke* — eine kompakte Art, Text zu beschreiben. Ein
paar Bausteine reichen weit:

- `.` ein beliebiges Zeichen, `\d` eine Ziffer, `\w` ein Buchstabe, eine Ziffer
  oder ein Unterstrich, `\s` ein Leerzeichen;
- `+` „ein oder mehrere“, `*` „beliebig viele“, `?` „optional“;
- `^` der Anfang und `$` das Ende des Texts;
- `(?<name>…)` eine *benannte Gruppe*: Was sie trifft, wird zum Platzhalter
  `${name}`.

Groß- und Kleinschreibung werden ignoriert. Ein ungültiges Muster passt nie.

## Abklingzeit {#cooldown}

Die **Abklingzeit** ist die Anzahl Sekunden, die die Aktion nach einem Lauf
wartet, bevor sie wieder reagiert; `0` schaltet sie aus. Aufrufe während der
Abklingzeit werden ignoriert.

Gib mehreren Aktionen denselben Namen als **geteilte Gruppe**, dann teilen sie
sich eine Abklingzeit: Nachdem eine von ihnen gelaufen ist, warten alle. Ohne
Gruppe hat jede Aktion ihre eigene Abklingzeit.

**Pro Zuschauer** (bei Auslösern, die den Zuschauer kennen) ist eine zweite
Abklingzeit, die nur den Zuschauer sperrt, der die Aktion gerade benutzt hat —
andere können sie weiter nutzen.

## Zähler {#counter}

Mit **Jede Nutzung zählen** zählt die Aktion, wie oft sie lief, und `${count}`
in einer Antwort zeigt die Zahl. **Schrittweite** ist, wie viel jede Nutzung
hinzufügt.

- Ohne Namen gehört der Zähler nur dieser Aktion.
- Mit Namen ist es ein geteilter Zähler: Aktionen mit demselben Namen zählen
  gemeinsam, und jede Logik kann ihn mit einem **Get Variable**-Knoten lesen.
  Das Namensfeld schlägt die schon verwendeten geteilten Namen vor.
- **Nach Neustart behalten** speichert den Zähler, sodass er einen Neustart von
  vspark übersteht.
- **Jeden Zuschauer einzeln zählen** (Chat-Auslöser) gibt jeder Person im Chat
  einen eigenen Zähler: `${count}` zeigt, wie oft *diese* Person die Aktion
  genutzt hat, zum Beispiel „du hast schon 5-mal umarmt“. Einen benannten
  Zähler pro Zuschauer kann eine Logik mit einem **Get Variable**-Knoten und dem
  Bereich `user:<Login-Name>` lesen.

## Konto {#account}

Chat- und Einlösungs-Auslöser hören auf einem Streaming-**Konto** aus den Konten
des Projekts (**Einstellungen** in der oberen Leiste → **Konten**), und *Im Chat antworten* sendet
mit einem. *Standardkonto* ist das Standardkonto des Projekts; wähle ein
anderes, wenn du mehrere hast.

## Sounds und Videos {#media}

- **Sound abspielen** spielt einen Sound aus deiner Sammlung einmal mit der
  gewählten **Lautstärke** (0–1) ab. Dafür musst du kein Audio-Objekt
  platzieren. Er ist im Viewer zu hören und im Editor nur, solange
  [oben in der Leiste der Ton an ist](topic:overview#editor-audio).
- **Video abspielen** spielt ein Video aus deiner Sammlung auf einem bereits
  platzierten Video-Objekt oder einer Video-Ebene (**Auf**) ab, ohne dieses
  Objekt zu ändern: Es läuft einmal, danach gilt die Einstellung *Am Ende* des
  Objekts, und beim nächsten Laden der Szene zeigt es wieder sein eigenes Video.
  *Stopp* (mit *Medien steuern*) holt sein eigenes Video ebenfalls zurück. Ein
  Video-Objekt kann so beliebig viele verschiedene Clips zeigen.

In einem Logik-Graphen erledigen das der Knoten **Play Sound** und der Eingang
**asset** des Knotens **Media Control**.

## Verhalten ein- und ausschalten {#behavior}

Der Schritt **Verhalten ein-/ausschalten** schaltet eines deiner
[Verhalten](topic:behaviors) — zum Beispiel die Emotions-Erkennung oder die
Atmung eines Avatars. Wähle das **Verhalten** (aufgeführt als *Objekt —
Verhalten*) und den **Modus**:

- **Umschalten** (Standard) schaltet es aus, wenn es an ist, und ein, wenn es
  aus ist.
- **Einschalten** / **Ausschalten** lassen es immer in diesem Zustand.

Die Änderung wird gespeichert, genau wie das Häkchen des Verhaltens im
Szenenbaum: Der Editor zeigt sie, alle, die am Projekt arbeiten, sehen sie, und
sie bleibt nach einem Neustart erhalten. Aufgeführt werden nur Verhalten auf
den eigenen Objekten dieses Projekts.

In einem Logik-Graphen erledigt das der Knoten **Set Behavior Enabled**.

## Einstellungen, die den Graphen neu bauen {#value-shape}

Die meisten Einstellungen — das Tastenkürzel, welcher Clip abgespielt wird, ein
zu setzender Wert — liest der Graph, während er läuft. Änderungen wirken sofort
und fassen den Graphen selbst nie an.

Ein paar Einstellungen bestimmen, wie der Graph *aussieht*: der **Auslöser**,
einen **Schritt** hinzufügen, entfernen oder ändern, wie mehrere Schritte
**laufen**, woher eine **Eingabe** eines Schritts kommt, und der **Modus** einer
Stichwort-Combo. Eine Änderung daran baut den Graphen neu. Hast du den Graphen
selbst bearbeitet, fragt vspark vorher, weil der Neubau diese Änderungen
verwirft.

## Geändert und Vorlagen-Updates {#modified}

- **Geändert** bedeutet, dass der Graph der Aktion von Hand geändert wurde und
  nicht mehr dem entspricht, was ihre Einstellungen erzeugen würden. Knoten auf
  der Fläche zu verschieben zählt nicht als Änderung.
- **Vorlagen-Update** bedeutet, dass eine neuere Version von vspark diese Aktion
  anders erzeugt. Unveränderte Aktionen werden beim Start von vspark automatisch
  aktualisiert; geänderte behalten deine Änderungen und zeigen stattdessen dieses
  Abzeichen.

## Zurücksetzen {#reset}

**Zurücksetzen** verwirft deine Änderungen am Graphen und baut ihn aus den
aktuellen Einstellungen der Aktion neu. vspark fragt vorher nach.
**Rückgängig** holt den bearbeiteten Graphen zurück.

## Den Graphen öffnen {#graph}

**Graph öffnen** zeigt den Graphen der Aktion auf der Logik-Fläche, wo du ihn
wie jede andere Logik ändern kannst — Knoten hinzufügen, neu verbinden, Werte
anpassen. Der Graph liest die Einstellungen der Aktion über
**Settings**-Knoten, sodass das Formular auch nach deinen Änderungen am Graphen
funktioniert. Der Logik-Tab listet den Graphen jeder Aktion in einem eigenen
Bereich **Aktions-Logik**.
