# Designs & Themes {#looks}

Ein **Design** ist eine wiederverwendbare Gestaltung für eine Art von Element:
Rahmen, Text, Bilder und Plugin-Elemente wie Chat-Overlays und Widgets. Ein **Theme** ist
eine benannte Sammlung von Designs deines Projekts mit gemeinsamen Werten, etwa
einer Akzentfarbe oder einer Schrift.

## So funktioniert das Umgestalten {#restyling}

```
Themes ─ für das ganze Projekt, in der Reihenfolge deiner Theme-Liste;
 │       das oberste gewinnt
 ├─ Theme-Werte   Schriften, Größen, Abstände, Farben
 └─ Designs       Rahmen, Text, Chat … und Farbsets (eins ist der Standard)
        │
        ▼  ein Element trägt ein Design
Element ─ kann ein anderes Farbset wählen oder einzelne Farben und Werte
          überschreiben
```

**Ein Wert** kommt vom ersten dieser Orte, der ihn setzt:

1. vom Element (ein Wert, den du dort gesetzt hast),
2. vom Design,
3. vom Theme – nur, wo das Design einem Theme-Wert folgt.

**Eine Farbe** kommt vom ersten dieser Orte, der eine hat:

1. eine einzelne Farbe am Element,
2. das Farbset, das das Element wählt,
3. das Farbset, das das Design nennt,
4. das Farbset der nächsten Gruppe um das Element, danach das der Szene,
5. das Standard-Farbset des Themes, zu dem das Design gehört (oder, wenn
   dieses keins nennt, des obersten Themes, das eins nennt).

Ein Farbset, dessen Farben aus einem Bild kommen, das noch nicht da ist,
nimmt stattdessen sein Set unter **Ohne Bild**, sonst das **Ersatzset** des
Themes (siehe [Farbsets](#colour-sets)).

## Ein Design wählen {#picking}

Ein Element mit Designs zeigt sein **Design** in seinen Einstellungen als
kleine Vorschau mit dem Namen des Designs. Ein Klick darauf öffnet
Vorschau-Kacheln zur Auswahl: zuerst Möglichkeiten wie **Eigenes** oder
**Ohne**, dann die Designs aus den Themes deines Projekts in der
Reihenfolge deiner Theme-Liste, dann die mitgelieferten. Tippe ins
Suchfeld, um die Kacheln einzugrenzen, und **Enter** nimmt die erste; die
**Pfeiltasten** wechseln zwischen den Kacheln, **Enter** wählt die gerade
markierte. **Esc** schließt, ohne etwas zu ändern. **Eigenes** heißt, dass das Element statt eines Designs seinen
eigenen Code verwendet. Rahmen, die Standards eines Themes und Farbsets
wählst du genauso.

Ein Element *folgt* seinem Design: Änderst du das Design, ändern sich alle
Elemente, die es verwenden. **Design bearbeiten** neben dem Design öffnet
es im Design-Editor (siehe [Ein Design bearbeiten](#editing)); der Pfad
oben im Editor führt zurück zum Element. *Eigenes* und *Ohne* haben kein
Design zum Bearbeiten, dort fehlt der Knopf.

## Woher ein Wert kommt {#sources}

Jeder Wert eines Designs hat ein kleines Symbol davor:

- **Palette** – der Wert kommt aus einem Theme (zum Beispiel die Akzentfarbe
  des Themes).
- **Pinsel** – der Wert kommt aus dem Design selbst.
- **Stift** (hervorgehoben) – du hast den Wert an diesem Element gesetzt. Er
  hat Vorrang vor Design und Theme.

Fahre mit der Maus über das Symbol, um zu sehen, woran der Wert gebunden ist.
Klicke ein hervorgehobenes Symbol, um deinen eigenen Wert zu entfernen: Das
Element folgt dann wieder dem Design (oder dem Theme).

Werte, die du dort, wo du gerade bearbeitest, nicht gesetzt hast (sie folgen
dem Design, dem Theme oder der Voreinstellung), sind blasser dargestellt –
so fallen die geänderten auf.

Werte werden auf drei Ebenen gesetzt – Theme, Design, Element –, und jede Ebene
hat Vorrang vor der davor.

### Farben aus anderen Farben {#derived-colours}

Ein Farbwert – in einem Theme, einem Design oder an einem Element – kann
aus anderen Farben berechnet werden, statt fest zu sein. Klick auf **Σ**
neben der Farbe: Die Zeile zeigt dann das Ergebnis als Farbfeld mit der
Formel darunter, und das Fenster **Farbformel** öffnet sich. **Anpassen**
(der Knopf mit den Reglern in der Zeile) öffnet es später wieder.

Das Fenster zeigt die Farbe **vorher** und **nachher**, mit dem Code des
Ergebnisses, und die **Formel** selbst, in die du auch tippen kannst. Wähle
unter **Aus** eine Farbe als Start und verschiebe dann **Helligkeit**,
**Sättigung**, **Farbton**, **Deckkraft** oder **Mischen mit** einer anderen
Farbe (**Anteil** erscheint, sobald du eine gewählt hast). Der Wert ändert
sich schon beim Einstellen; **Übernehmen** behält ihn, **Abbrechen**, **✕**
oder **Esc** stellen wieder her, was vorher da war, und **Zurücksetzen**
stellt die Regler und **Mischen mit** zurück, sodass das Ergebnis die
unveränderte Farbe unter **Aus** ist. Es ist immer nur
ein Farbformel-Fenster offen, und es schließt sich ohne Änderung, wenn seine
Zeile verschwindet (du wählst etwas anderes oder klappst die Gruppe der
Zeile zu). Du kannst eine Formel auch direkt in die Zeile schreiben. Sie
wird in CSS geschrieben, alles, was du über CSS-Farben lernst, gilt also
auch hier:

- `oklch(from var(--accent) calc(l - 0.1) c h)` – der Akzent, 10 Punkte dunkler
- `oklch(from var(--accent) l c calc(h + 30))` – der Akzent mit gedrehtem Farbton
- `oklch(from var(--accent) l c h / 40%)` – der Akzent, durchscheinend
- `color-mix(in oklch, var(--accent) 30%, var(--surface))` – vor allem die Panel-Farbe, etwas Akzent
- `contrast-color(var(--surface))` – Schwarz oder Weiß, je nachdem, was auf dem Panel besser lesbar ist
- `readable(var(--accent), var(--surface))` – der Akzent, gerade so viel heller oder dunkler, dass er auf dem Panel gut lesbar ist

`readable()` gibt es nur in vspark, nicht in CSS: `readable(Farbe, Hintergrund, Verhältnis)`.
Ist die Farbe schon gut lesbar, bleibt sie, wie sie ist; sonst verschiebt
vspark ihre Helligkeit (der Farbton bleibt), bis beide das
Kontrastverhältnis erreichen. Das Verhältnis ist optional: ohne Angabe 4,5
(was normal große Schrift braucht), 3 für große Schrift, höchstens 21
(Schwarz auf Weiß). Ein durchscheinender Hintergrund zählt als deckend,
weil vspark nicht wissen kann, was dahinter liegen wird.

`var(--name)` liest einen anderen Wert: in einem Theme seine anderen Werte,
in einem Design (und an einem Element) die eigenen Werte des Designs.
Ändert sich die gelesene Farbe, folgt diese mit. vspark rechnet das
Ergebnis selbst aus, es klappt also in jedem Browser; das Farbfeld zeigt
es, und ein roter Hinweis sagt, was nicht stimmt, wenn sich eine Formel
nicht ausrechnen lässt (die Farbe fällt dann auf den festen Wert des
Designs zurück). **Σ** macht wieder eine feste Farbe daraus – die, die sie
gerade zeigt.

### Standardfarben {#colour-slots}

Alle Themes teilen dieselben Standardfarben, damit eingebaute Designs,
Rahmen und [Farbsets](#colour-sets) wissen, was sie nehmen:

| Farbe | Wofür |
| --- | --- |
| Hintergrund | hinter allem (der Hintergrund einer Szene) |
| Fläche | Panels und Karten |
| Zeile | eine Zeile auf einem Panel (folgt der Fläche, bis du sie setzt) |
| Rahmen | Rahmen und Fensterkanten |
| Text auf dem Rahmen | Text auf einem Rahmen (Schwarz oder Weiß, was besser lesbar ist) |
| Linie | dünne Linien und Ränder (Text, durchscheinend) |
| Text | Text |
| Gedämpfter Text | weniger wichtiger Text (Text in die Fläche gemischt) |
| Akzent | was hervorsticht: Hervorhebungen, Banner, gefüllte Balken |
| Text auf dem Akzent | Text auf dem Akzent (Schwarz oder Weiß) |
| Zweiter Akzent | eine zweite Hervorhebung: Umrisse, Knöpfe (folgt dem Akzent, bis du ihn setzt) |
| Dritter Akzent | eine dritte Hervorhebung (folgt dem zweiten Akzent, bis du ihn setzt) |
| Leere Leiste | der leere Teil eines Balkens (Text, durchscheinend) |

Der Theme-Editor zeigt alle unter **Theme-Werte**: die ersten neun, dann
**6 weitere Standardfarben**, das klappt den Rest auf. Solange ein
[Farbset](#colour-sets) ihnen ihre Werte gibt – das Standard-Set des
Themes oder das des nächsten Themes –, stehen sie dort so, wie das Set sie
hat, nur zum Ansehen, unter *Aus dem Farbset …*: Ändern kannst du sie im
Set, das **Bearbeiten ›** öffnet. Nur ein Projekt ganz ohne Farbset nutzt
die eigenen Standardfarben des Themes; dann bearbeitest du sie direkt
dort. Die blasseren sind in diesem Theme nicht gesetzt. Die abgeleiteten (Zeile, Text auf dem
Rahmen, Linie, Gedämpfter Text, Text auf dem Akzent, Leere Leiste) folgen
einer Formel, bis du ihnen einen Wert gibst; der Zurücksetzen-Knopf
daneben holt die Formel zurück. Die eigenen Werte des Themes, die keine
Standardfarben sind, stehen getrennt unter **Eigene Werte**; dort fügst du
auch neue hinzu.

### Farbsets {#colour-sets}

Ein **Farbset** gibt den [Standardfarben](#colour-slots) ihre Werte. Jedes
Theme hat eins als Standard; Designs folgen ihm, sodass ein anderes Set
alles im Theme umfärbt, Rahmen eingeschlossen. Neu anlegen mit **+ Design → Farbset** unter einem Theme im Designs-Dock; seine Karte zeigt seine Farben.

Überall, wo du ein Farbset wählst – unter **Farben** eines Elements oder
eines Designs, beim **Farbset** und **Ersatzset** des Themes, bei **Ohne
Bild** eines Sets –, erscheint jedes Set als Streifen seiner Farben.
**Geerbt** (oder **Keine Vorgabe**, **Ersatzset des Themes**) zeigt den
Streifen des Sets, für das es gerade steht, mit *jetzt …* und seinem
Namen. Am Ende der Liste steht **+ Neues Farbset …**: Es legt ein neues
Set an (Harmonie, Standard-Regler), wählt es gleich dort und öffnet es im
Design-Editor – alles in einem Schritt, den ein Rückgängig zurücknimmt.
Von einem Element aus kommt das neue Set in dein eigenes Theme, von einem
Design, Theme oder Set aus in dessen Theme.

Unter seinem Namen zeigt ein Farbset, wo es verwendet wird: wie viele Elemente
(Gruppen, Szenen) und Designs es wählen und bei welchen Themes es das
Standard- oder Ersatzset ist. Elemente, die es nur erben, zählen nicht
mit.

Ein Set wählt seine Farben auf eine von drei Arten (**Farben**):

- **Einzeln wählen** – du setzt jede Farbe selbst.
- **Harmonie** – du wählst eine **Harmonie** und einen Farbton auf dem
  Farbkreis; das Set rechnet seine Farben daraus aus:

  | Harmonie | Farben |
  | --- | --- |
  | Eine Farbe | alles in einem Farbton |
  | Zwei Farben, benachbart / gegenüber | ein zweiter Farbton neben dem ersten oder gegenüber auf dem Kreis |
  | Drei Nachbarn | der Farbton und je einer links und rechts |
  | Dreiklang | der Farbton und zwei ihm gegenüber |
  | Vier Farben | zwei Paare gegenüber auf dem Kreis |

  **Abstand** legt fest, wie weit die Farbtöne auseinanderliegen. Der erste
  Farbton färbt Hintergründe, Rahmen, Text und **Akzent**; die anderen gehen
  an **Zweiter Akzent** und **Dritter Akzent** (bei weniger Farbtönen
  wiederholen sie sich). Die Vorlagen – **Ausgewogen**, **Hoher Kontrast**,
  **Kräftig**, **Sanft** – und **Hell machen / Dunkel machen** füllen die
  Regler darunter: **Helligkeit** und **Stärke** (wie farbig) für
  Hintergründe, Rahmen, Text und Akzente. Text bleibt immer lesbar.

- **Dynamisch** – wie Harmonie, aber ein Bild dreht den Farbkreis (siehe
  unten).

**Einem Bild folgen.** Ein dynamisches Set **folgt** einem Bild:

- *Dem Bild des Elements* – was das Element zeigt, das es trägt: das Cover
  in einem Spotify-Widget, das Bild einer Bildebene.
- Einem Bild, das ein Plugin für das ganze Projekt anbietet, zum Beispiel
  **Spotify: aktueller Song**. Jedes Element mit diesem Set nimmt die
  Farben des Songs an – eine Szene, eine Gruppe, ein Webcam-Rahmen –, ganz
  ohne Spotify-Widget.

Die Hauptfarbe des Bildes bestimmt den Farbton, die Harmonie wählt die
anderen aus Farben, die wirklich im Bild vorkommen, und deine Regler
bestimmen weiter, wie hell und kräftig jeder Teil ist. Ein neues Bild wird
in etwa einer Sekunde eingeblendet. Solange es kein Bild gibt (kein Song
läuft, das Plugin ist nicht installiert), nutzt das Set sein Set **Ohne
Bild**, sonst das **Ersatzset** des Themes. Im Designs-Dock und bei der
Auswahl eines Sets tragen dynamische Sets die Markierung **Dynamisch**;
eines, das dem Bild eines Plugins folgt, zeigt die Farben, die es gerade
hat.

**Welches Set gilt** – das nächste gewinnt:

1. das eigene des Elements (seine Eigenschaften, unter **Farben**),
2. das, das sein Design nennt (der Design-Editor, unter **Farben**),
3. das seiner Gruppe, dann das der Szene (ihre Eigenschaften, unter
   **Farben**),
4. das Standard-**Farbset** des Themes (das Theme-Panel, unter *Farben
   dieses Themes*).

So kann eine Szene dem Song folgen, während andere Szenen die Farben des
Themes behalten: Gib dieser Szene ein dynamisches Set. **Einzelne Farben
ändern** an einem Element (oder einer Gruppe) ändert eine Farbe seines
Sets; Farben, die daraus ausgerechnet werden, ändern sich mit.

## Eigener Code {#custom}

**Lösen und Code bearbeiten …** macht aus einem Element deinen eigenen Code
(**Eigenes**), ausgehend vom Code seines Designs. Vorher fragt vspark nach,
denn das Element folgt dem Design danach nicht mehr; Rückgängig oder erneutes
Auswählen des Designs verbindet es wieder. **Eigenes** in der Auswahl zu wählen
bewirkt dasselbe. Der Code hat zwei Teile:

- **CSS** – `:scope` ist der Kasten des Elements. Verwende die Werte des
  Designs als `var(--name)`, zum Beispiel
  `:scope { border: 4px solid var(--color); }`.
- **Template** (optional) – HTML in derselben Syntax wie bei Template-Ebenen.
  `${vars.title}` zeigt einen Wert, `${name}` den Namen des Elements und
  `<${Content} />` setzt den Inhalt des Elements ein (bei einem Rahmen um ein
  Bild: das Bild).

Ein Textwert darf `{name}` enthalten, das zum Namen des Elements wird – ein
Fensterrahmen mit dem Titel `{name}` zeigt „Gast-Kamera“ auf einer Ebene namens
Gast-Kamera.

**Variablen aus deinem Code.** Jede CSS-Variable, die dein Code deklariert,
wird zu einem Wert, den du einstellen kannst, ohne den Code anzufassen:
Schreib `--glow: #ff00ff;`, und unter den Werten erscheint eine Farbe
**glow**, die bei `#ff00ff` beginnt. Dasselbe gilt für `${vars.title}` im
Template (ein Text). Die Art des Werts wird aus dem Geschriebenen erraten –
eine Farbe, eine Größe wie `12px`, eine Zahl, eine Schriftliste, sonst
einfaches CSS. Um sie selbst zu wählen, schreib direkt hinter die Deklaration
einen Kommentar: `--glow: #ff00ff; /* @color Leuchtfarbe */` (Arten: `color`,
`length`, `number`, `font`, `text`, `toggle`, `image`; der Rest des Kommentars
ist der Name). Im Design-Editor stehen sie bei den Variablen unter **Im Code
verwendet**, wo **Deklarieren** eine zu einer richtigen Variable macht (Typ,
Name und Theme-Wert sind dann einstellbar).

### Zeit in einem Template {#time}

Widgets, die einen Song oder einen Timer veröffentlichen, senden nur dann
einen neuen Stand, wenn er sich ändert, nie jede Sekunde; zwei Helfer zählen
die Zeit stattdessen auf der Seite:

- `<${Progress} state=${spotifyNowPlaying} className="bar" />` zeichnet einen
  Balken, dessen inneres Element (`.bar > *`) mit dem Song wächst.
- `<${Countdown} state=${timer} />` zeigt die Restzeit als Uhr.

Gib einem der beiden stattdessen eine Funktion, dann ruft er sie viermal pro
Sekunde mit dem aktuellen Stand auf; damit kannst du zeichnen, was du willst:

```
<${Progress} state=${spotifyNowPlaying}>${(p) => html`
  <span className="time">-${p.remaining}</span>
`}<//>
```

`Progress` liefert `p.fraction` (0 bis 1), `p.elapsed` und `p.remaining` (als
`1:27`), `p.elapsedMs`, `p.remainingMs`, `p.durationMs` und `p.playing`.
`Countdown` liefert `c.text` (die Uhr), `c.seconds` und `c.running`. Eine
Zahl kann als Wert ins CSS – `style=${{ '--p': p.fraction }}`, dann
`width: calc(var(--p) * 100%)`. Alles in der Funktion wird viermal pro
Sekunde neu gezeichnet, also nimm nur den Teil hinein, der sich bewegt: Titel,
Cover und der Rest bleiben draußen.

### Ruhender Inhalt {#idle}

`<${State} idle=${!spotifyNowPlaying.isPlaying} changed=${spotifyNowPlaying.title} />`
sagt dem Element, in welchem Zustand sein Inhalt ist. Es zeichnet nichts.

- `idle` – der Inhalt ruht (hier: der Song pausiert).
- `changed` – ein Wert, dessen Änderung als Änderung zählt (hier: der Titel).
  Der erste Wert ist keine Änderung.

Das Element zeigt sich dann mit seinen Stufen unter **Sichtbarkeit** (siehe
*Sichtbarkeit* in der Ebenen-Hilfe), samt Rahmen, und Element und Rahmen
tragen `data-idle` oder, eine Weile nach einer Änderung, `data-changed` – so
kann auch das CSS des Rahmens oder Designs reagieren: `:scope[data-changed]
.title { animation: pop .4s; }`. Widgets sagen das schon von sich aus; ein
`State` im Design ersetzt, was das Widget sagen würde, Teil für Teil (`idle`
und `changed` getrennt).

### Farben aus einem Bild {#image-colors}

`<${ImageColors} src=${spotifyNowPlaying.coverUrl} className="card">…<//>`
zeichnet einen Kasten (mit dieser Klasse), der seine Farben aus dem Bild
nimmt – einem Albumcover, einem Avatar. Darin kann das CSS nutzen:

- `--img-background` – die Farbe, die das Bild überwiegend hat,
- `--img-accent` – eine kräftige Farbe aus dem Bild, die sich davon abhebt,
- `--img-text` – lesbarer Text auf dem Hintergrund (fast weiß oder fast schwarz),
- `--img-accent-text` – lesbarer Text auf dem Akzent.

Ist das Bild dunkel, trägt der Kasten außerdem `data-dark`. Solange die
Farben noch nicht bekannt sind – und bei einem Bild von einer Seite, die das
nicht erlaubt – fehlen die Variablen, gib also immer eine eigene Farbe als
Ersatz an: `background: var(--img-background, var(--card))`. Bei einem neuen
Bild bleiben die alten Farben, bis die neuen da sind, so blendet
`transition: background-color .8s` einen Song in den nächsten über. Gibst du
ihm stattdessen eine Funktion, ruft es sie mit den Farben auf
(`c.background`, `c.accent`, `c.text`, `c.accentText`, `c.dark`; `null`,
solange sie nicht bekannt sind). Soll man es abschalten können, leg einen
Schalter an und gib `src=${vars.album ? cover : null}` an.

## Die Designs-Leiste {#dock}

Der Reiter **Designs** der unteren Leiste zeigt die Themes deines Projekts,
jedes mit seinen Designs, und darunter die mitgelieferten Designs. Die Designs
eines Themes sind danach gruppiert, wofür sie sind – Rahmen, Text, Bilder und
jede Widget-Art bekommen einen eigenen Abschnitt; die Widgets eines Plugins
tragen den Namen des Plugins („Spotify · Now playing“). Klicke den Titel eines
Abschnitts, um ihn einzuklappen; die Leiste merkt sich, welche eingeklappt
sind.

Jedes Design ist eine Karte mit kleiner Vorschau: ein Rahmen um ein
Beispielbild, Text oder ein Bild im Design, ein Widget mit seinen Demodaten
in dem Rahmen, für den das Design gemacht ist. Die Vorschauen stehen still,
bis du auf sie zeigst; dann bewegen sie sich. Klicke eine Karte, um das
Design rechts zu bearbeiten; wähle wieder eine Ebene, um ihre Einstellungen
zurückzubekommen.

Ein Theme kann Designs für die Widgets eines Plugins mitbringen (zum Beispiel
ein *Now playing* für Spotify). Ohne das Plugin bleiben sie im Theme, in einem
Abschnitt mit **Plugin nicht installiert**; sobald das Plugin installiert ist,
funktionieren sie und seine Widgets können sie verwenden.

Die Reihenfolge der Themes zählt: Die Design-Listen zeigen die Designs des
obersten Themes zuerst, und für neue Elemente gilt das oberste Theme, das einen
Standard nennt. Ziehe ein Theme an seinem Griff oder nutze die Pfeile, um die
Reihenfolge zu ändern. **Neues Theme** fügt eines oben ein.

Ziehe ein Rahmen-Design auf ein Element – im Compose-Baum oder in der
Vorschau –, um ihm diesen Rahmen zu geben (einer Rahmen-Ebene dieses Design).

**Als Design speichern** (in den Design-Einstellungen eines Elements, sobald
du einen Wert oder den Code geändert hast) speichert, was das Element zeigt,
als neues Design im eigenen Theme deines Projekts – **Meine Designs** – und
stellt das Element darauf um.

### Mehrere Designs auswählen {#select-several}

Mit **Strg**-Klick (**⌘** auf dem Mac) wählst du mehrere Designs aus, mit
**Umschalt**-Klick einen Bereich, mit **Strg+A** alle; **Esc** hebt die
Auswahl auf. Rechtsklicke eines davon:

- **Duplizieren** legt von jedem eine Kopie im selben Theme an (die Kopie
  eines mitgelieferten Designs kommt in **Meine Designs**).
- **Verschieben nach** verschiebt sie in ein anderes Theme.
- **Löschen** (oder die **Entf**-Taste) entfernt sie. Nutzen Elemente sie,
  wirst du einmal gefragt, ob diese ihr Aussehen behalten oder auf ein anderes
  Design wechseln. Mitgelieferte Designs lassen sich nicht verschieben oder
  löschen. Ein Rückgängig holt alles zurück.

## Themes {#themes}

Ein Theme hat einen Namen, **Theme-Werte**, seine **Farben** und
**Standards**:

- **Theme-Werte** sind eine gemeinsame Palette – zum Beispiel eine
  `accent`-Farbe oder eine `font`. Ein Design des Themes kann einem Theme-Wert
  folgen; änderst du ihn einmal, ändern sich alle Designs, die ihm folgen.
  Zuerst kommen die [Standardfarben](#colour-slots), danach die **Eigenen
  Werte** des Themes.
- **Farben dieses Themes** nennt das Standard-**Farbset** des Themes und
  sein **Ersatzset** (siehe [Farbsets](#colour-sets)). Änderst du sie,
  färben sich die Elemente, die das Theme verwenden, sofort um.
  **Bearbeiten ›** neben dem Farbset öffnet es.
- **Standards** legen fest, mit welchem Design neue Elemente starten. Das
  Theme-Panel zeigt sie in drei aufklappbaren Gruppen, jede mit der Zahl
  ihrer Zeilen:
  - **Ebenen**: Rahmen-Ebenen, Text-Ebenen und 3D-Text (siehe **Compose** →
    *Textdesigns*) und Bild-Ebenen.
  - **Rahmen an Elementen**: der Rahmen, mit dem Bilder, Videos,
    Kameraansichten, Browser-Quellen, einfache Feed-Ebenen und Ausschnitte
    starten (siehe **Compose** → *Rahmen an Elementen* in der Hilfe).
  - **Widgets**: eine Zeile je Art von Widget, mit dem **Design**, mit dem es
    startet, und dem **Rahmen** drumherum – zum Beispiel ein kleines Fenster
    um jedes neue *Letzte Ereignis*. 3D-Widgets haben keinen Rahmen. Widgets
    aus einem Plugin stehen unter dem Namen des Plugins.

  **Keine Vorgabe** überlässt es dem nächsten Theme in der Liste; **Ohne**
  heißt: kein Design (kein Rahmen). Der Rahmen eines Widgets kommt nur aus
  seiner eigenen Zeile, nicht vom Rahmen für einfache Feeds.

**Theme löschen** entfernt das Theme und seine Designs. Gehören dem Theme
Dateien oder Vorlagen, wählst du zuerst, ob sie im Projekt bleiben oder mit
ihm verschwinden; Dateien, die Elemente noch verwenden, werden aufgelistet.
Verwenden Elemente seine Designs, wählst du: **Als eigenes behalten** behält genau, was sie zeigen, als
eigenen Code (auf Sendung ändert sich nichts), **Zum nächsten Standard
wechseln** gibt ihnen das Design, das ohne dieses Theme der Standard wäre.

## Ein Design bearbeiten {#editing}

Der Design-Editor öffnet sich rechts, anstelle der Eigenschaften: aus dem
Designs-Dock oder mit **Design bearbeiten** in den Eigenschaften eines
Elements. Der blaue Streifen oben ist der **Pfad**: das Element, von dem
du kommst, dann jedes Design, Theme oder Farbset, das du geöffnet hast.
Klicke einen früheren Namen, um dorthin zurückzugehen, den Namen des
Elements, um den Editor zu schließen und wieder das Element zu zeigen,
**←** für einen Schritt zurück und **×** (oder **Esc**) zum Schließen. In
einem Textfeld verlässt **Esc** zuerst das Feld (oder nimmt zurück, was du
dort getippt hast); ein zweites **Esc** schließt. Unter dem Pfad steht,
was du bearbeitest, und sein Name.

**Bearbeiten ›** neben dem **Theme** oder dem **Farbset** des Designs
öffnet dieses Theme oder Set an derselben Stelle, einen Schritt weiter auf
dem Pfad. Bei *Geerbt* öffnet es das Set, das das Design bekommt: von der
Gruppe oder Szene des Elements, wenn du von einem Element kommst, sonst
das Standard-Farbset des Themes.

Ein Design hat einen Namen, das Theme, zu dem es gehört, seine **Werte**,
seine **Variablen** und seinen **Code**, bei Rahmen-Designs mit einer
Vorschau oben. Die Teile lassen sich auf- und zuklappen, und der Editor
merkt sich, welche du geöffnet hast: **Werte** und **Farben** sind zuerst
offen; **Rahmen**, **Variablen bearbeiten** und **Code** sind zuerst
zugeklappt und sagen, was darin steckt.

- Am Design gesetzte **Werte** gelten für alle Elemente, die es verwenden
  (außer ein Element setzt einen eigenen). Das Symbol vor einem Wert zeigt, ob
  er aus dem Theme oder dem Design selbst kommt; klicke ein hervorgehobenes
  Symbol, um wieder dem Theme zu folgen.
- **Variablen bearbeiten** fügt Variablen hinzu oder entfernt sie, legt ihren
  Typ fest und lässt eine Variable **einem Theme-Wert folgen**.
- **CSS** und **Template** funktionieren wie unter *Eigener Code* beschrieben.
- **Rahmen** (nicht bei Rahmen-Designs) nennt den Rahmen, für den das Design
  gemacht ist: **Keine Vorgabe**, **Ohne** (das Design ist dafür gemacht,
  ohne Rahmen zu stehen) oder ein Rahmen-Design. Darunter füllst du die Werte
  dieses Rahmens für das Design aus – zum Beispiel den Fenstertitel. Elemente,
  deren Rahmen **Vom Design** ist, tragen ihn; siehe *Rahmen an Elementen* in
  der Ebenen-Hilfe.

Mitgelieferte Designs lassen sich nicht ändern: **In meine Designs
duplizieren** macht eine bearbeitbare Kopie.

## Theme-Dateien {#files}

Ein Theme kann als **Theme-Datei** (`.vstheme`) in ein anderes Projekt –
oder zu jemand anderem – reisen: mit Theme-Werten, Standards, Designs, den
Vorlagen, die es enthält, den Dateien, die ihm gehören (siehe *Dateien in
einem Theme*), und den Bildern, die seine Werte verwenden.

- **Exportieren** (im Editor des Themes) speichert die Datei. Setze vorher
  eine **Version**, wenn du Aktualisierungen weitergibst. Eine Datei ab
  50 MB – meist, weil dem Theme Avatar-Modelle gehören – wird erst nach
  deiner Bestätigung gespeichert.
- **Importieren** (in der Designs-Leiste) liest eine Datei. Ein Theme, das
  das Projekt noch nicht hat, landet oben in der Liste. Eine Datei eines
  Themes, das das Projekt schon hat – eine Aktualisierung –, ändert dieses
  Theme nach deiner Bestätigung an Ort und Stelle: Elemente mit seinen
  Designs übernehmen sie, ihre eigenen Werte bleiben. Fällt bei der
  Aktualisierung ein Design weg, das Elemente noch verwenden, wählst du wie
  beim Löschen eines Designs.

## Vorlagen in einem Theme {#presets}

Ein Theme kann Vorlagen enthalten. In der **Vorlagenbibliothek** kopiert
**Theme** an einer Vorlage sie in ein Theme; die Vorlagen eines Themes stehen
oben in der Bibliothek unter dem Namen des Themes und reisen mit seiner
Datei. Du kannst eine Vorlage auch zwischen den Abschnitten ziehen (siehe
*Dateien in einem Theme*). Die Dateien einer Vorlage reisen mit.

## Dateien in einem Theme {#theme-assets}

Einem Theme können Dateien gehören – Bilder, Klänge, Schriften, sogar
Avatar-Modelle. Der **Assets**-Bereich und die **Vorlagenbibliothek** zeigen über
den eigenen Dateien und Vorlagen des Projekts einen Abschnitt pro Theme.

- **Ziehe** eine Datei oder Vorlage auf einen Abschnitt, um sie dorthin zu
  verschieben; halte beim Loslassen **Strg** (**⌘** auf dem Mac), um sie
  stattdessen zu kopieren. Eine Datei gehört höchstens einem Theme; eine
  Vorlage zu verschieben verschiebt ihre Dateien nicht.
- Oder klicke mit der rechten Maustaste auf eine Datei oder Vorlage:
  **Verschieben nach** und **Kopieren nach** führen das Projekt und jedes
  Theme auf. Wähle vorher mehrere Dateien aus, um sie zusammen zu
  verschieben oder zu kopieren (siehe
  [Mehrere Dateien auswählen](topic:assets#select)).
- Ein Klick auf die Überschrift eines Abschnitts klappt ihn ein; vspark
  merkt sich das.
- Während du ein Theme (oder eines seiner Designs) bearbeitest, erscheint
  sein Abschnitt auch leer, damit du etwas hineinziehen kannst.
- Wo du eine Datei auswählst (eine Bildebene, ein Bildwert eines Designs, …),
  stehen die eigenen Dateien des Projekts zuerst, danach die jedes Themes
  unter seinem Namen.
- Die Dateien eines Themes reisen mit seiner Theme-Datei. Elemente
  verwenden sie weiter, egal wo sie liegen.
- **Theme löschen** fragt, ob seine Dateien und Vorlagen im Projekt bleiben
  oder mit dem Theme verschwinden.

## Ein Theme aus deinen Elementen {#from-elements}

**Theme aus Elementen…** in der Designs-Leiste listet die Elemente, die du
angepasst hast, danach geordnet, wie weit du gegangen bist:

- **Eigener Code** – von Hand bearbeiteter Code (Eigenes);
- **Anderes Design** – ein anderes als das übliche eingebaute Design;
- **Eigene Werte** – eigene Werte auf einem Design.

Hake die gewünschten an (das Kästchen einer Gruppe hakt die ganze Gruppe
an), gib dem Theme einen Namen und klicke **Theme erstellen**: Das Design
jedes Elements wird – mit seinen Werten – ein Design des neuen Themes, und
das Element verwendet es ab dann, auf Sendung ändert sich also nichts. Gleich
aussehende Elemente teilen sich ein Design.
