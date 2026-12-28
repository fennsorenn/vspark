# Verhalten {#behaviors}

Ein **Verhalten** ist etwas, das du an einen Knoten anhängst, damit dieser von
selbst etwas tut. Verhalten sind die Brücke zwischen der Außenwelt (deine Kamera,
dein Mikrofon, deine Tracking-App) und deinem [Avatar](topic:avatar).

Du fügst Verhalten über den **Verhalten**-Tab hinzu und hängst sie an einen
Knoten. Ein einzelner Avatar kann mehrere Verhalten gleichzeitig ausführen — zum
Beispiel Tracking *und* Lippensynchronisation.

## Die Einstellungen eines Verhaltens {#settings}

Klicke im **Bühne**-Baum auf ein Verhalten unter seinem Knoten, um seine
Einstellungen zu öffnen: Sie ersetzen den Inhalt des Eigenschaften-Panels. Die
Zeile ganz oben (**← Name des Knotens / Name des Verhaltens**) bringt dich
zurück zu dem Knoten, zu dem das Verhalten gehört.

Oben in den Einstellungen findest du:

- **?** — öffnet den Hilfe-Abschnitt zu dieser Art von Verhalten.
- **An / Aus** — schaltet das Verhalten ein oder aus, genau wie der Punkt am
  Ende seiner Zeile im Baum. Ein ausgeschaltetes Verhalten behält seine
  Einstellungen, tut aber nichts.
- **Status** — bei Verhalten, die etwas empfangen, ob es ankommt:
  *Wartet auf eine Verbindung*, bis die sendende App sich verbindet, danach
  *Empfängt · Tracking aktiv*, solange ein Gesicht oder Körper erkannt wird.
  Eine Lippensynchronisation, die auf dem Server aufnimmt, zeigt, ob Audio
  ankommt.

Tracking-Empfänger falten ihre Einstellungen in **Blick**, **Gesichts-Mapper**
und **Kalibrierung**; jeder Abschnitt merkt sich, ob du ihn offen gelassen
hast.

Das Panel eines Avatars endet mit einer Liste **Verhalten**: jedes Verhalten
darauf mit seinen Statuspunkten und **Einstellungen ›**, um die Einstellungen
dieses Verhaltens zu öffnen.

## Der Graph eines Verhaltens {#graph}

Unter der Haube führt jedes Verhalten (außer der **API-Steuerung**) einen
[Logik-Graphen](topic:logic) aus: die Knoten, die Tracking-Daten, Mikrofon-
Eingaben oder einen Takt in Bewegung verwandeln. Dieser Graph gehört zum
Verhalten, und du kannst ihn wie jeden anderen Graphen bearbeiten — die
Einstellungen im Panel des Verhaltens wirken weiter, weil der Graph sie über
seine **Einstellungen**-Knoten liest.

Die Zeile **Graph** oben in den Einstellungen eines Verhaltens zeigt:

- **Graph öffnen** — öffnet den Graphen auf der Arbeitsfläche. Änderungen
  wirken sofort auf das laufende Verhalten.
- **Geändert** — der Graph weicht von dem ab, was die Vorlage des Verhaltens
  erzeugt hat. Knoten zu verschieben zählt nicht als Änderung.
- **Vorlagen-Update** — eine neuere vspark-Version erzeugt für dieses
  Verhalten einen anderen Graphen. Unveränderte Graphen werden beim Start von
  vspark automatisch aktualisiert; ein von dir bearbeiteter Graph bleibt, wie
  er ist, und zeigt stattdessen dieses Abzeichen.
- **Kein Graph** — das Verhalten hat keinen gespeicherten Graphen und läuft
  mit seiner Vorlage.
- **Graph zurücksetzen** — baut den Graphen aus der Vorlage neu auf. Vorher
  wird nachgefragt, weil deine Änderungen am Graphen verloren gehen.
  **Rückgängig** holt sie zurück.

Knoten, die auf Chat, Tastenkürzel, OBS oder Auslöser reagieren, erhalten
diese Ereignisse nur in Logik-Graphen, nicht im Graphen eines Verhaltens.

## VMC-Empfänger {#vmc}

**VMC** ist ein verbreiteter Standard, den Motion-Capture-Apps nutzen, um
Posendaten über dein Netzwerk zu senden. Werkzeuge wie Smartphone-Gesichtstracker
und Ganzkörperanzüge können VMC senden; das VMC-Empfänger-Verhalten hört darauf
und leitet es an deinen Avatar weiter.

Du gibst lediglich an, auf welchem Port es lauschen soll (die sendende App zeigt
diesen an), und die Bewegung fließt herein. Wenn die Augen des Avatars zu weit
schauen, siehe [Blick](topic:behaviors#eye-range).

## iFacialMocap-Empfänger {#ifacialmocap}

**iFacialMocap** ist eine iPhone-/iPad-App, die Apples Gesichtstracking nutzt, um
deine Mimik aufzunehmen. Dieses Verhalten empfängt diesen Stream und steuert
damit **Kopf, Augen und Gesichts-Blendshapes** deines Avatars — es ist eine reine
Gesichtsquelle, Arme, Hände und Beine spielen also weiter ihre Animation.

Beide Geräte müssen im selben Netzwerk sein. Es gibt zwei Wege zu verbinden:

- **Trage die Geräte-IP ein**, die dir die App auf dem Telefon anzeigt. vspark
  fordert den Stream dann beim Telefon an und verbindet sich von selbst neu,
  wenn die App neu gestartet wird.
- **Lass die Geräte-IP leer** und trage stattdessen eine der aufgeführten
  Rechner-Adressen in der App ein; starte den Stream dann vom Telefon aus.

In beiden Fällen sprechen beide Seiten über Port **49983**, den Port der App.

### Es kommt nichts an, obwohl die App eine Verbindung meldet {#ifacialmocap-firewall}

Das ist fast immer die **Firewall** deines Computers.

Die App meldet eine Verbindung, sobald sie zu *senden* beginnt. Sie kann nicht
erkennen, ob etwas bei vspark ankommt — ein blockierter eingehender Port sieht
vom Telefon aus also genauso aus wie eine funktionierende Verbindung, während
vspark mit dunklem Verbindungspunkt und reglosem Avatar dasteht.

Erlaube eingehendes **UDP auf Port 49983**, dann funktioniert es sofort, ohne
Neustart. Unter Windows erscheint die Abfrage meist beim ersten Öffnen des Ports;
wenn du sie einmal weggeklickt hast, muss die Regel von Hand angelegt werden.

Bewegt sich dein Kopf in die falsche Richtung — nickt er etwa nach oben, wenn du
nach unten nickst — kehre den passenden Schalter unter **Kopfachsen** um. Wenn
die Richtungen stimmen, nimm eine entspannte neutrale Haltung ein und drücke
**Erfassen**, damit deine Ruhehaltung zur Ruhehaltung des Avatars wird.

Die Mimik wird genau wie beim [VMC-Empfänger](topic:behaviors#vmc) zugeordnet —
dieselben drei Gesichts-Mapper, derselbe Editor für eigene Zuordnungen.

### Blick: Augen schauen zu weit {#eye-range}

Jedes Avatar-Modell legt fest, wie weit sich seine Augen drehen dürfen – meist
nur etwa 10°, weil Anime-Augen groß sind. iFacialMocap meldet, wie weit sich
**deine** Augen tatsächlich drehen, bis etwa 30°. Direkt übernommen rutscht die
Iris schon bei normalen Augenbewegungen unter die Lider, und der Avatar zeigt
das Weiße seiner Augen.

**Augenbewegung an den Augenbereich des Modells anpassen** (unter **Blick**)
behebt das: Deine Augendrehung wird so skaliert, dass eine Drehung um den
**physischen Augenbereich** (standardmäßig 30°) die Grenze des Modells erreicht;
alles darüber bleibt dort stehen. Verkleinere den Bereich, wenn sich die Augen
des Avatars träge anfühlen; vergrößere ihn, wenn sie immer noch zu weit schauen.

Bei iFacialMocap ist die Anpassung standardmäßig an. Der
[VMC-Empfänger](topic:behaviors#vmc) hat dieselbe Einstellung, standardmäßig aus:
Die meisten VMC-Sender passen die Augen schon an dein Modell an, und eine
doppelte Anpassung würde sie zu klein machen. Schalte sie dort nur ein, wenn dein
Sender rohe Augenwinkel weiterreicht.

## Kamera-Tracking {#tracking}

Kamera-Tracking nutzt eine gewöhnliche **Webcam**, um deine Gesichts-, Hand- und
Körperhaltung zu schätzen — keine spezielle Hardware nötig. Es läuft in deinem
Browser und sendet das Ergebnis an deinen Avatar.

Das ist der einfachste Einstieg: hänge das Tracking-Verhalten an, erlaube den
Kamerazugriff und [kalibriere](topic:avatar#calibration) einmal, während du in
einer entspannten, neutralen Pose stehst.

Die Schalter **Gesicht**, **Pose** und **Hände** bestimmen, welche Teile erfasst
werden. **HD-Gesicht** steuert, wie der Gesichtsausdruck geschätzt wird: aus (die
Voreinstellung) leitet ihn günstig aus den ohnehin erfassten Gesichtspunkten ab,
während ein eigens hochwertiges Gesichtsmodell für genauere Ausdrücke sorgt — auf
Kosten zusätzlicher CPU-Last. Aktiviere es nur, wenn deine Maschine eine flüssige
Bildrate hält.

### Optionen der Arm-Berechnung {#arm-solve}

Ist **IK-Arme verwenden** aus, werden die Arme Knochen für Knochen aus den
Körper- und Handpunkten der Kamera berechnet. Im Abschnitt **Arm-Berechnung
(experimentell)** kannst du die einzelnen Techniken ein- und ausschalten und so
während der Bewegung sehen, was jede bewirkt. Alles eingeschaltet ist die
empfohlene Einstellung.

- **Berechnung** — *Ellbogen-Scharnier* behandelt den Ellbogen als Scharnier:
  Die Drehung des Oberarms ergibt sich aus dem Winkel deines Arms am Ellbogen,
  und nur der Unterarm dreht sich mit der Hand. *Alt* ist das frühere Verfahren,
  das den ganzen Arm der Hand folgen lässt; es bleibt zum Vergleich erhalten und
  kippt leicht, wenn deine Finger auf die Kamera zeigen.
- **Geschätzte Gelenke behalten** — hält Unterarm und Hand in Bewegung, wenn die
  Kamera nur raten kann, wo dein Handgelenk ist (etwa außerhalb des Bildes),
  statt sie in die Ruhepose fallen zu lassen.
- **Ellbogenebene am Handgelenk prüfen** — verhindert, dass eine geratene
  Handgelenksposition deinen Oberarm umdreht.
- **Keine Verdrehung im Handgelenk** und **Unmögliche Handgelenkswinkel
  ignorieren** — verhindern, dass sich die Hand verdreht oder abknickt, wie es
  ein echtes Handgelenk nicht kann.
- **Seitlich gehaltener Handfläche misstrauen** und **Hand mit Körper-Tracking
  abgleichen** — die Kamera erkennt die Drehung deiner Hand schlecht, wenn die
  Handfläche seitlich steht, und verwechselt manchmal Handfläche und Handrücken.
  Diese Optionen lassen Unterarm und Hand in solchen Momenten ruhiger bewegen,
  statt zu springen.
- **Vertrauensbasierte Glättung** — führt die Teile, bei denen sich die Kamera
  unsicher ist, sanft an ihre neue Position heran, statt sie springen zu lassen.
- **Einzelbild-Sprünge zurückhalten** — ignoriert eine plötzliche große Drehung,
  bis sie einige Bilder lang anhält. Das entfernt Flackern; sehr schnelle echte
  Bewegungen kommen einen Moment später an.

Zum Vergleichen halte eine Pose, die Probleme macht (Finger zur Kamera eignet
sich gut), und schalte jeweils eine Option um.

## Gelerntes Tracking {#learned}

Gelerntes Tracking schätzt **Oberkörper, Kopf, Schultern, Arme, Hände und
Finger** sowie deine **Beine** per Webcam mit gelernten Modellen statt mit
handgeschriebenen Regeln. Ziel ist ein ruhigeres Ergebnis als beim
Kamera-Tracking, besonders wenn deine Arme unterhalb des Bildes ruhen. Sind deine
Beine nicht im Bild (etwa am Schreibtisch), dreh den Einfluss der Beine im Mixer
herunter. Deine **Mimik** kommt vorerst aus herkömmlichen Verfahren; sie wird wie
beim [VMC-Empfänger](topic:behaviors#vmc) zugeordnet.

Es läuft als eigenes Programm, die **motiontracker-Runtime**, die vspark für
dich startet und beendet. Es braucht:

- die Runtime selbst: **Runtime herunterladen** in den Eigenschaften des
  Verhaltens holt die Version, mit der dieses vspark getestet wurde (etwa 18 MB,
  Modelle inklusive), und startet sie. Eine lokale motiontracker-Kopie geht auch:
  Ein Ordner `motiontracker` neben dem vspark-Ordner wird verwendet, solange
  nichts heruntergeladen ist, und ein in der `config.json` gesetzter Pfad
  `learnedTracker.runtimePath` hat immer Vorrang,
- [uv](https://docs.astral.sh/uv/), das die Python-Umgebung der Runtime beim
  ersten Start installiert (das dauert einmalig ein paar Minuten).

Die Runtime öffnet die **Kamera** selbst, schalte also das Kamera-Tracking auf
derselben Webcam aus. Wähle die Kamera aus der Liste; **Aktualisieren** fragt
die Runtime erneut. Die Auswahl wird am Gerät festgemacht, nicht an seiner
Position in der Liste: Eine Kamera, die ab- und wieder angesteckt wurde (auch an
einem anderen Anschluss), wird wiedergefunden. Eine nicht verbundene Kamera
erscheint als „(nicht verbunden)“. Die Statuszeile zeigt, ob die Runtime
startet, läuft (Bilder pro Sekunde, Latenz) oder mit einem Fehler gestoppt ist.

Wird die Kamera abgesteckt oder liefert sie keine Bilder mehr, meldet die
Runtime einen Fehler und versucht es alle paar Sekunden von selbst erneut, wie
nach einem Absturz. **Runtime neu starten** beendet sie und startet sie sofort
neu.

**An die Proportionen des Avatars anpassen** (standardmäßig aus) passt die Arme
so an, dass deine Hände ihre Lage zum Körper und zueinander behalten, auch wenn
der Avatar anders proportioniert ist als du. Ohne diese Option übernimmt der
Avatar deine Gelenkwinkel. Die Funktion ist experimentell: Hände, die sich
berühren sollten, können dabei getrennt bleiben. Sie wirkt sofort, du kannst sie
also zum Vergleichen ein- und ausschalten. Sie braucht einen Avatar aus einer
VRM-Datei.

**Bildrate** legt fest, wie viele Kamerabilder pro Sekunde die Runtime
verarbeitet. Höhere Raten reagieren schneller (mit 20 fps etwa doppelt so
schnell wie mit 10), brauchen aber mehr CPU (bei 20 fps etwa doppelt so viel)
und zeigen etwas mehr Zittern; die Voreinstellung Glatt im Bewegungsfilter des
Avatars beruhigt das. **Verlaufsversatz** ist ein Experiment für 20 fps: Er
verringert ein leichtes Flackern von einem Bild zum nächsten. Beides wirkt
sofort.

**Tracker** wählt, wie die Runtime die Landmarks der Kamera in eine Pose
umsetzt, zum Vergleich: der Merger mg3 (Standard), der ältere M1-Lifter (nur
Oberkörper), die Joint-Modelle s2h und nz2b oder ein deterministischer Tracker,
der ohne gelerntes Modell ein Skelett an die Landmarks anpasst. Die Liste zeigt
die Tracker, die die installierte Runtime anbietet. Der Wechsel wirkt sofort;
der deterministische Tracker braucht deutlich mehr CPU als die anderen.

Der Avatar folgt nur, solange ein Körper im Bild ist; danach übernimmt die
Leerlauf-Animation des Avatars. Die Kalibrierung funktioniert wie beim
VMC-Empfänger.

### Kameravorschau {#learned-preview}

**Kameravorschau** öffnet ein schwebendes Fenster mit dem, was die Kamera der
Runtime sieht: das Bild, die erkannten Landmarks oder beides, in der gewählten
Größe. Die Runtime sendet es nur, solange das Fenster offen ist. Du schließt es
mit **✕** oder mit **Esc**, während du darin arbeitest.

## Lippensynchronisation {#lipsync}

Die Lippensynchronisation hört auf dein **Mikrofon** und wandelt Sprache in
Mundformen um, sodass sich der Mund deines Avatars im Takt deiner Stimme bewegt.
Sie funktioniert auch ohne Gesichts-Tracking, was praktisch ist, wenn du lieber
nicht vor der Kamera bist.

Du kannst sie auf deine eigene Stimme kalibrieren, um schärfere Vokalformen zu
erhalten.

**Audioeingang** legt fest, woher die Stimme kommt:

- **Browser-Mikrofon** — öffne das Medieneingabe-Fenster und wähle dort ein
  Mikrofon. Der Browser-Tab muss geöffnet bleiben.
- **Server (PipeWire-Quelle)** — der vSpark-Server hört selbst eine Audioquelle
  auf diesem Rechner ab, ganz ohne Browser-Tab. Gib den Namen der Quelle ein,
  zum Beispiel `mein_sink.monitor`, um allem zu folgen, was in den Sink
  `mein_sink` abgespielt wird. So kann ein anderes Programm, etwa die Stimme
  einer KI-Figur, den Mund steuern. Nimmt OBS dieselbe Quelle auf, bleiben Mund
  und Stream-Ton synchron. Nur unter Linux mit PipeWire oder PulseAudio: Die
  Option erscheint nur, wenn der Server Audio aufnehmen kann.

  Unter der Quelle zeigt eine Statuszeile, was die Aufnahme gerade tut:
  **Nimmt auf**, **Warte auf Audio** (die Quelle passt, aber es wird nichts
  hineingespielt) oder **Aufnahme fehlgeschlagen** mit dem Grund, zum Beispiel
  einem unbekannten Quellnamen. Eine fehlgeschlagene Aufnahme versucht es von
  selbst erneut. Im Szenengraphen leuchtet der Punkt des Verhaltens, solange
  Audio ankommt.

## Atmung {#breathing}

Die Atmung fügt ein dezentes, automatisches Heben und Senken von Brust und
Schultern hinzu, damit dein Avatar lebendig wirkt, selbst wenn du stillhältst.
Das Ausmaß der Brust- und Schulterbewegung ist einstellbar.

## Stilisiertes Tracking {#stylized}

Exaktes Tracking ist nicht immer schmeichelhaftes Tracking. Eine Kamera oder ein
VMC-Anzug liefert dir genau das, was dein Körper getan hat — einschließlich der
Momente, in denen der Ellbogen für zwei Bilder verloren ging und dein Arm quer
durch den Raum flog, und einschließlich der Tatsache, dass eine Kopfdrehung nur
den Kopf bewegt, während der Rest von dir dasteht wie eine Schaufensterpuppe.

Stilisiertes Tracking ist ein **Nachbearbeitungsschritt**. Es sitzt zwischen der
Quelle deiner Bewegung und deinem Avatar und formt die Bewegung unterwegs um — so,
wie ein 2D-Avatar gerigged ist: Eine Handvoll grober **Steuerwerte** wird aus
deiner Performance gelesen — wohin dein Kopf zeigt, wohin dein Oberkörper lehnt,
wie hoch deine Arme sind — und diese Steuerwerte werden dann wieder über deinen
ganzen Körper verteilt.

Das löst beide Probleme auf einmal.

**Es wirkt lebendiger.** Eine Kopfdrehung endet nicht mehr am Hals: Sie wandert
durch Brust, Wirbelsäule und Hüfte, jeweils etwas schwächer als darüber und
jeweils etwas später, sodass dein Körper als eine zusammenhängende Performance
gelesen wird. Der Kopf bleibt außerdem waagerecht, wenn sich der Körper neigt,
die Schultern laufen einer Drehung hinterher, und jede Schulter hebt sich, wenn
du den zugehörigen Arm hebst — die Kleinigkeiten, die ein Mensch tut, ohne
darüber nachzudenken, und die Tracking fast nie einfängt.

**Es geht nicht mehr kaputt.** Die vom Rig gesteuerten Knochen werden aus den
Steuerwerten *neu aufgebaut* statt vom Tracking übernommen, und die Steuerwerte
sind auf einen festen Bereich begrenzt und dürfen sich nicht schneller bewegen,
als ein Mensch sich bewegen kann. Ein Tracking-Ruckler kann höchstens einen
Steuerwert anstupsen — aus einem kaputten Bild wird also ein kleines Wackeln
statt eines abgeknickten Gliedes.

### Voreinstellungen

Eine Voreinstellung ist ein Ausgangspunkt für das ganze Verhalten — die
Körperzuordnung, und teilweise auch, wie weit du dich bewegen musst und wie stark
der Körper nachläuft. Alles danach kannst du anpassen; ein Wechsel setzt alles neu
auf, was du nicht selbst geändert hast.

**Körper folgt dem Kopf** *(Standard)* — du drehst den Kopf, und Brust,
Wirbelsäule und Hüfte drehen sich mit. Der ganze Körper lehnt sich in den Blick
hinein. Warm und zugewandt, und die sanftere der beiden Konventionen.

**Körper gegen den Kopf** — du drehst den Kopf, und der Oberkörper dreht sich
dagegen. Der Kontrapost- oder S-Kurven-Eindruck: theatralisch, gestellt, mehr
„Figur“. Es ist nicht einfach die Umkehrung der ersten Variante — Kopf und Hals
tragen deutlich mehr Rotation, um auszugleichen, dass der Oberkörper abzieht statt
zu addieren. So schaust du weiterhin dorthin, wohin du schaust.

**Kopfgesteuert, Körper folgt** — dein Kopf ist das *einzige*, was den Avatar
steuert. Oberkörper- und Arm-Tracking werden vollständig ignoriert. Gut in zwei
Fällen: Du nutzt einen reinen Gesichts-Tracker (ein Handy- oder
Webcam-Gesichtstracker liefert nur Kopfrotation — damit steuert sie einen ganzen
Körper), oder dein Körper-Tracking ist zu verrauscht und der Kopf ist das einzige
saubere Signal. Der Körper dreht sich merklich stärker pro Kopfbewegung, weil es
kein anderes Signal gibt.

**Kopfgesteuert, Körper dagegen** — dasselbe, mit der Kontrapost-Drehung: Dein
Kopf steuert, und der Oberkörper dreht sich dagegen. Zwischen diesen beiden
wählst du wie zwischen dem ersten Paar; es ist dieselbe Charakterfrage, nur auf
einem reinen Kopfsignal.

In beiden kopfgesteuerten Varianten bleibt das **Nicken in Kopf und Hals**, statt
die Wirbelsäule hinunterzuwandern. Das ist Absicht: Drehen und Neigen sind
Ganzkörper-Gesten — du drehst dich aus der Hüfte, um nach hinten zu schauen — aber
ein über die Wirbelsäule verteiltes Nicken liest sich nicht mehr als Nicken,
sondern als *Verbeugung*, und das bedeutet etwas ganz anderes.

**Ausdrucksstark** — dieselbe Zuordnung wie „Körper folgt dem Kopf“, aber es
braucht viel weniger Bewegung für die volle Wirkung, und der Körper läuft weiter
nach. Für alle, die sich wenig bewegen und trotzdem lebendig wirken wollen. Achtung:
Diese Variante **verstärkt** bewusst — dein Avatar dreht sich etwa 1,5-mal so weit
wie du. Wenn du originalgetreues Tracking mit lebendigerem Körper willst, bleib bei
„Körper folgt dem Kopf“ und dreh stattdessen die Stärke hoch.

Keine der ersten beiden ist richtiger; es sind unterschiedliche Charaktere.
Probiere sie aus und behalte die, die zu deinem Avatar passt.

(Es gibt eine zweite, davon unabhängige Kopplung in die andere Richtung: Dein Kopf
dreht immer gegen die Neigung deines *Körpers*, damit dein Blick waagerecht bleibt.
Die ist in jeder Voreinstellung aktiv, denn sie ist es, die einen Körper wie einen
Darsteller statt wie eine Marionette wirken lässt.)

### Die Regler

**Mischung** ist der Regler zwischen beiden Welten: 0 ist dein Tracking unberührt,
1 ist voll stilisiert. Alles dazwischen ist eine Mischung, sodass du etwas von
deiner eigenen Präzision behalten und trotzdem den Nachlauf bekommen kannst.
Fang bei 1 an und geh herunter, wenn es dir zu weich wird.

**Stärke** ist die schnelle Gesamtanpassung: ein Multiplikator darauf, wie weit
die stilisierte Bewegung geht. 1 ist das Rig wie entworfen, unter 1 nimmt alles
zurück, über 1 übertreibt es — bis zum Doppelten.

Die beiden sind leicht zu verwechseln, also: **Mischung fragt, wie viel Stilisierung
du willst, Stärke fragt, wie groß sie sein soll.** Die Mischung herunterzudrehen
lässt mehr von deinem echten Tracking durch. Die Stärke herunterzudrehen behält die
volle Kontrolle bei der Stilisierung, lässt sie aber weniger ausschlagen. Vor allem:
Die Stärke kann *über* 1 gehen und damit über das Rig hinaus — die Mischung kann das
nicht, sie endet bei „voll stilisiert“. Fühlt sich die Bewegung richtig an, ist aber
zu groß oder zu klein, nimm die Stärke; willst du mehr eigene Präzision zurück, nimm
die Mischung.

**Nachlauf** ist, wie weit der Körper den Steuerwerten hinterherläuft, in
Sekunden. Größer ist lockerer und cartoonhafter; 0 lässt alles gleichzeitig
laufen. Wenn die Bewegung *überschwingen* und ausschwingen soll, statt nur
aufzuholen, wähle im [Bewegungsfilter](topic:avatar#motion-filter) des Avatars
die Voreinstellung **Federnd**; sie legt sich obendrauf.

**Nicht gesteuerte Knochen in Ruhelage** schickt alles außerhalb des Rigs
(Finger, Beine) in seine neutrale Haltung zurück, statt das Tracking
durchzureichen. Genau richtig, wenn ausgerechnet dein Hand-Tracking spinnt.

### Ansprechverhalten

Der Abschnitt **Ansprechverhalten** entscheidet, wie aus deiner Bewegung
Steuerwerte werden. Die drei *Bereich*-Werte sind, wie weit du dich für volle
Wirkung bewegen musst — senke sie, um aus kleinen Bewegungen große stilisierte
Bewegung zu holen, erhöhe sie, wenn der Avatar zappelig wirkt.

Der Rest ist Aufbereitung. Die **Totzone** ist, wie viel Bewegung noch als
Stillhalten gilt — das verhindert, dass Sensorrauschen den Avatar flimmern lässt.
Die **maximale Rate** ist das Tempolimit, das aus einem Tracking-Ruckler eine
kurze Fahrt statt eines Zuckens macht — sie zu senken macht den Avatar ruhiger
und fehlertoleranter. **Glättung** macht alles weicher, um den Preis von etwas
Verzögerung.

### Antwort-Rig

Das **Antwort-Rig** ist die Zuordnung selbst, und es gibt zwei Wege, sie zu
bearbeiten.

**Vereinfacht** (Standard) behandelt dich als Kopf und Körper. Sechs Bewegungen —
der Kopf dreht, neigt und nickt; der Körper dreht, schwingt und beugt sich — als
Raster. Jede Zelle sagt, wie weit eine dieser Bewegungen diesen Teil dreht, in
Grad. Die Zeile *Körper drehen* zu lesen sagt dir, was den Körper dreht: er selbst,
dein Kopf, oder beides.

Die letzten drei Zeilen sind der **Körperversatz**: Statt zu drehen, schieben sie
deinen ganzen Körper zur Seite, nach oben oder nach vorn. Reine Rotation dreht
dich um ein festes Becken, was steif wirkt — die Hüfte tatsächlich ein wenig
wandern zu lassen, macht aus einer Neigung erst echtes Gewicht. Diese Werte sind
ein Anteil der Hüfthöhe deines Avatars statt Grad, damit dieselbe Einstellung auf
einem großen wie auf einem kleinen Modell stimmt.

Änderst du eine Zelle, skaliert die ganze Kette mit und behält die Form, die die
Voreinstellung ihr gegeben hat — die Hüfte bewegt sich weiterhin weniger als die
Brust, der Abfall bleibt erhalten. Zwei Dinge laufen von allein mit: Die Arme
gleichen den Körper im selben Verhältnis weiter aus, und der Kopf dreht weiter
dagegen, damit dein Blick waagerecht bleibt. Diese Gegenbewegungen sind die
negativen Zellen im Raster — du kannst sie also sehen und ändern.

Ein Lesetipp: Ist die Zeile *Körper drehen* in ihrer eigenen Spalte leer, hat aber
einen Wert unter *Kopf drehen*, siehst du eine kopfgesteuerte Voreinstellung — der
Körper bewegt sich ausschließlich, weil dein Kopf es tut.

**Pro Knochen** öffnet die vollständige Tabelle: Zu jedem Knochen stehen die
Steuerwerte, die ihn bewegen, und wie viele Grad jeder bei voller Stärke
beiträgt, in X / Y / Z.

Ein Knochen ist in einem von zwei Modi. **Ersetzen** heißt, der Knochen wird
vollständig aus den Steuerwerten gebaut und das Tracking verworfen — das macht
ihn ruckelfest, und es ist die richtige Wahl für Wirbelsäule, Hals, Kopf und
Schultern. **Addieren** behält deine getrackte Bewegung und legt den Beitrag des
Rigs darüber; so arbeiten die Arme, damit deine eigenen Gesten erhalten bleiben.

**Du kannst frei zwischen beiden wechseln.** Der Wechsel übernimmt deine
Einstellung unverändert — dein Avatar zuckt nicht einmal. Der Wechsel zu *Pro
Knochen* schreibt genau das aus, was die vereinfachte Ansicht erzeugt hat, sodass
du von dort aus feinjustieren kannst; zurück fasst es wieder zu den Bereichssummen
zusammen.

**Nachlauf** ist ein Multiplikator pro Knochen auf den globalen Nachlauf. Das
Standard-Rig staffelt ihn die Kette hinunter — die Hüfte läuft am weitesten
hinterher, der Kopf kaum — und genau das erzeugt das Peitschen und Ausschwingen.
Du kannst einem Knochen Steuerwerte hinzufügen, Knochen hinzufügen, die das
Standard-Rig ignoriert (Beine, für ein wiegendes Ganzkörper-Idle), und jeden
Knochen oder das ganze Rig jederzeit auf den Standard zurücksetzen.

Ein schöner Nebeneffekt: Weil Knochen im Modus „Ersetzen“ erzeugt und nicht
kopiert werden, werden sie auch dann gesteuert, wenn dein Tracker sie nie
sendet. Ein reiner Gesichts-Tracker bewegt durch dieses Rig deinen ganzen Körper.

## Mimik-Begrenzungen {#expression-limits}

Gesichtstracking, Lippensynchronisation und manuell gesetzte Mimik landen alle
im selben Frame und addieren sich standardmäßig einfach auf. Genau daraus
entstehen die übertriebenen oder schlicht kaputten Gesichter, die man manchmal
sieht: Volle **Freude** kneift die Augen bereits zusammen, ein zusätzliches
Blinzeln lässt die Lider dann in sich zusammenfallen, und ein weit geöffneter
Lipsync-Vokal auf einem Freude-Lächeln dehnt den Mund über das hinaus, wofür das
Modell gebaut wurde.

Das Verhalten **Mimik-Begrenzungen** ist ein korrigierender Durchgang über den
fertigen Mimik-Frame, kurz bevor er den Avatar erreicht. Füge es einem Avatar
hinzu, und es wirkt sofort — die mitgelieferten Standardwerte decken die
üblichen Fälle ab.

**Exklusive Gruppen.** Mimiken einer Gruppe können nicht gleichzeitig auftreten.
Die stärkste setzt sich durch, die übrigen werden in dem Maß ausgeblendet, wie
stark sie ist — konkurrierende Emotionen blenden also ineinander über, statt zu
springen. Standardmäßig liegen alle fünf Emotions-Vorgaben — Freude, Wut,
Trauer, Entspannung und Überraschung — in einer Gruppe, dein Avatar kann also
immer nur eines davon sein. „Summe normalisieren“ ist die sanftere Alternative:
Niemand gewinnt, aber wenn die Mimiken der Gruppe zusammen über 1 kommen, werden
sie alle so weit zurückgenommen, bis es passt.

**Emotionsüberlappung.** Eine Emotion zeigt schon einen Teil anderer Formen:
Bei vielen Modellen hat ein fröhliches Gesicht den Mund offen und die Augen halb
geschlossen. Öffnet das Face-Tracking dann zusätzlich den Mund, addiert sich
beides und das Gesicht bricht – die Zähne können durchs Kinn kommen. Mit
eingeschalteter Emotionsüberlappung (Standard) verschiebt eine aktive Emotion
stattdessen die getrackten Mundformen: Sie werden um das abgesenkt, was die
Emotion schon davon zeigt. Ein geschlossener getrackter Mund hebt den offenen
Mund der Emotion auf und lässt ihr Lächeln stehen; ein ganz offener gibt den
offenen Mund zurück. Das Tracking bestimmt, wie weit der Mund offen ist, die
Emotion behält ihr Lächeln und ihre Augen, und jeder Vokal sieht weiter wie er
selbst aus. Jede andere Form – etwa ein Blinzeln – darf nur noch hinzufügen,
was die Emotion davon noch nicht zeigt. Wie viel jede Emotion zeigt, wird
einmal aus der Modelldatei des Avatars gemessen, wenn das Verhalten zum ersten
Mal läuft – es gibt nichts zu kalibrieren. *Stärke* schwächt die Wirkung für
alle Emotionen ab. Darunter hat jede Emotion eine eigene Zeile: ihre
Schreibweisen und einen Regler, wie stark diese Emotion zurückhält – dreh ihn
herunter, um etwa mehr vom offenen Mund bei Überraschung zu behalten
(standardmäßig alle fünf Vorgaben; eigene Emotions-Mimiken kannst du als
weitere Zeilen ergänzen). Die letzte Liste legt fest, welche Formen verschoben
werden (standardmäßig die Mundöffnungsformen
und Vokale).

**Begrenzungsregeln.** Solange eine auslösende Mimik aktiv ist, wird eine Menge
von Zielformen in einen kleineren Bereich gedeckelt. Die beiden mitgelieferten
Regeln nutzen beide Freude als Auslöser: Die eine hält die Augenschluss- und
Blinzelformen zurück, die andere die Mundöffnungsformen und Lipsync-Vokale. Die
„Schwelle“ legt fest, wie stark der Auslöser sein muss, bevor die Regel
überhaupt greift; mit „Mit Auslöser einblenden“ zieht sich die Begrenzung
allmählich zu, statt schlagartig einzusetzen.

**Namen.** Namen werden ohne Rücksicht auf Groß- und Kleinschreibung verglichen,
und `*` dient als Platzhalter — `Fcl_MTH_*` erfasst mit einem Eintrag sämtliche
VRoid-Mundformen. So deckt ein Regelsatz Modelle ab, die dieselbe Mimik `happy`,
`Joy` oder `Fcl_ALL_Joy` nennen. Eine Mitgliedszeile enthält gerade deshalb
mehrere Namen, weil sie für dein Modell alle *dieselbe* Mimik sind; das
Eingabefeld schlägt die Namen vor, die dein geladener Avatar tatsächlich
anbietet. Eine Regel, die eine Form nennt, die dein Modell nicht hat, bewirkt
schlicht nichts.

**Rohes JSON.** Der gesamte Regelsatz ist unten im Panel als JSON editierbar —
der schnellste Weg, eine eingestellte Konfiguration von einem Avatar auf einen
anderen zu übertragen. „Auf Standard zurücksetzen“ stellt die mitgelieferten
Regeln wieder her.

## Emotions-Erkennung {#emotion-detection}

Die Ausdrucks-Zuordnung des Trackers macht aus Gesichtsformen Emotionen nach
festen Regeln: ein Lächeln ist etwas **happy**, gesenkte Brauen etwas **angry**.
Diese Regeln kennen dein Gesicht nicht, können keine eigene Emotion abdecken
und reagieren auf Sprechen.

Das Verhalten **Emotions-Erkennung** lernt stattdessen dein Gesicht. Du nimmst
von jeder Emotion ein paar Sekunden auf, und von da an zeigt der Avatar sie so
stark wie du. Solange das Verhalten aktiv ist, ersetzt es die Emotionen, die es
kennt, im fertigen Ausdrucks-Frame; schaltest du es aus, gelten wieder die
Regeln der Zuordnung. Alles andere (Blinzeln, Mundformen, Lipsync) bleibt
unberührt.

**Kalibrierung.** Eine Kalibrierung enthält die Aufnahmen deines Gesichts, wie
ein Tracker es sieht. Sie gehört zum Projekt, jeder Avatar darin kann dieselbe
nutzen. Eine mit einem Tracker aufgenommene Kalibrierung passt nicht zu einem
anderen: dasselbe Gesicht wird über eine Webcam anders gelesen als über ein
iPhone. Lege pro Tracker eine an.

**Aufnehmen.** Starte den Tracker und nimm in dieser Reihenfolge auf:

1. **Neutral**: dein entspanntes Gesicht.
2. **Neutral, sprechend**: dasselbe, während du einen Satz laut vorliest. So
   lernt das Verhalten, was Sprechen allein mit deinem Gesicht macht, damit es
   nicht mit einer Emotion verwechselt wird.
3. Jede Emotion: Ausdruck halten und **Aufnehmen** drücken. Nach einem kurzen
   Countdown wird drei Sekunden aufgenommen.
4. Optional jede Emotion noch einmal mit **Sprechend aufnehmen**. Lohnt sich
   für Emotionen, die im Mund sitzen, etwa ein Lächeln.

Ein grüner Haken zeigt, was aufgenommen ist; ein Klick darauf löscht die
Aufnahme. Wird eine Emotion als kaum von Neutral verschieden markiert, oder als
bei einer anderen Aufnahme anschlagend, nimm sie deutlicher erneut auf.

**Emotionen.** Die Liste beginnt mit den fünf Standard-Ausdrücken. Füge eigene
hinzu und gib jeder einen oder mehrere Ausdrücke oder Morph-Targets des Avatars,
die sie steuert. Der Balken unter einer Emotion zeigt, wie stark sie gerade
erkannt wird.

**Halten.** Wenn dein Gesicht etwas tut, das nie aufgenommen wurde (Gähnen, eine
Hand vor dem Mund), oder der Tracker es verliert, rät das Verhalten nicht: es
hält die letzten Emotionen einen Moment und blendet sie dann aus.
*Empfindlichkeit* legt fest, wie ungewohnt das Gesicht sein muss; *Halten*, wie
lange die Emotionen bleiben.

## Kamera & Mikrofon einrichten {#devices}

Im **Medienfenster** wählst du aus, welche Kamera und welches Mikrofon vspark
verwenden soll. Öffne es über die Werkzeugleiste; es kann auch in einem
separaten Browser-Tab laufen, damit es aktiv bleibt, während du das Fenster
wechselst.

Seine Titelleiste zeigt, was läuft (Lippensynchronisation, Tracking oder dass
das Tracking angehalten hat). **−** klappt das Fenster bis auf die Titelleiste
ein. **✕** oder **Esc**, während du im Fenster arbeitest, blendet es nur aus:
Mikrofon und Kamera laufen weiter, bis du sie anhältst.

**Gerät auswählen.** Nutze die Auswahlmenüs, um die gewünschte Kamera oder
das gewünschte Mikrofon festzulegen. Die Liste wird beim ersten Start einer
Aufzeichnungssitzung befüllt. Falls ein Gerät nicht erscheint, prüfe, ob es
angeschlossen ist und nicht von einer anderen App belegt wird.

**Browser-Berechtigungen.** Die Aufnahme läuft vollständig im Browser — kein
Plugin oder Treiber ist erforderlich. Beim ersten Start von Tracking oder
Lippensynchronisation fragt der Browser nach der Berechtigung für den Zugriff
auf Kamera oder Mikrofon. Erteile die Erlaubnis, und das Gerät wird für die
aktuelle Sitzung gespeichert. Hast du die Berechtigung versehentlich abgelehnt,
öffne die Website-Einstellungen deines Browsers für vspark, setze die
Berechtigung zurück und lade die Seite neu.

**Kalibrieren.** Nachdem du das Tracking gestartet hast, nutze den Block
**Kalibrierung** des Behaviors (siehe [Kalibrierung](topic:avatar#calibration)):
Damit lernt vspark deine neutrale Haltung und bei den Armen deine Reichweite,
sodass der Avatar passt. Bei der
Lippensynchronisation hilft es, einige Vokale zu sprechen, während der
Pegelanzeiger sichtbar ist, damit das System deine Stimmstärke erlernt.

### Die Medien-Schaltfläche {#media-button}

Die Schaltfläche **Medien** in der oberen Leiste erscheint nur, solange das
Projekt ein eingeschaltetes Verhalten **Lippensynchronisation** oder
**MediaPipe-Tracking** hat: Nur diese bedient das Medienfenster. Fügst du eines
hinzu, kommt die Schaltfläche zurück.

Solange Mikrofon oder Kamera laufen, zeigt die Schaltfläche einen **roten
Punkt**, auch wenn das Fenster ausgeblendet ist. Der grüne Rahmen bedeutet
weiterhin nur, dass das Fenster offen ist. Ein Klick auf die Schaltfläche
öffnet dann statt des Fensters ein kleines Menü:

- **Fenster zeigen** / **Fenster ausblenden** zeigt das Medienfenster oder
  blendet es aus.
- **Alle stoppen** hält Mikrofon und Kamera an.

Läuft nichts, öffnet oder schließt ein Klick das Fenster direkt. Löschst du
das letzte Verhalten für Lippensynchronisation oder Tracking, während noch
aufgenommen wird, bleibt die Schaltfläche, bis du die Aufnahme anhältst.

Der rote Punkt gilt nur für das Medienfenster dieses Browser-Tabs. Eine
Aufnahme auf der separaten Medienseite (der Pfeil neben der Schaltfläche)
wird hier nicht angezeigt.

## API-Steuerung {#api}

> **Fortgeschritten.** Dieses Verhalten richtet sich an Nutzer, die Skripte
> oder Automatisierungstools einsetzen, um vspark von außen zu steuern.

Das Verhalten „API-Steuerung" gibt vsparks lokale HTTP-API frei, sodass externe
Werkzeuge — Skripte, Stream-Deck-Makros oder andere Programme — Animationen
auslösen, Mimik setzen oder Szenen-Eigenschaften zur Laufzeit anpassen können.
Du konfigurierst das Verhalten einmalig; die API ist danach im lokalen Netzwerk
auf dem im Panel angezeigten Port erreichbar. Die vollständige Liste der
Endpunkte und Nutzlastformate findest du in der API-Referenz (im Hilfemenü
zugänglich).
