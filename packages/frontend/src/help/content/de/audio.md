# Tonausgabe {#audio}

Dein Projekt macht auf mehreren Wegen Ton: **Sound abspielen**-Schritte und
-Knoten, Sprachausgabe und der Ton von Video- und Audio-Ebenen und -Objekten.
Jede Seite, die dein Projekt zeigt — eine OBS-Browserquelle, ein
vspark-Ausgabefenster, ein Browser-Tab — könnte diesen Ton abspielen. Täten es
alle, hörte OBS jeden Klang zwei- oder dreimal.

Deshalb spielt ihn genau eine Stelle. Welche, wählst du unter
**Einstellungen → Audio**. Dort siehst du auch, welche Seite gerade spielt.

Der **Editor** zählt nie mit: Er spielt Ton nur bei eingeschalteter
**Audio-Vorschau**, damit du beim Arbeiten mithören kannst.

## Modi {#modes}

- **Viewer: automatisch** — vspark wählt selbst eine Seite: ein Ausgabefenster,
  falls eines offen ist, sonst eine OBS-Browserquelle, sonst einen Browser-Tab.
  Teilt OBS mit, welche Szene gesendet wird, gewinnt die Seite mit dieser Szene
  (siehe [Auf Sendung](#on-air)). Kämen mehrere Seiten infrage und OBS teilt
  nichts mit, wird eine gewählt und der Tab weist darauf hin.
- **Viewer: Szenen wählen** — die Viewer der angehakten Kompositions-Szenen
  spielen den Ton. Ist eine Szene sowohl in einem Ausgabefenster als auch
  anderswo offen, spielt sie im Fenster. Du kannst mehrere Szenen anhaken; zeigt
  OBS aber mehr als eine davon, hört man ihre Medien doppelt. Projekt-Sounds
  laufen immer nur einmal, in der ersten gewählten Szene.
- **Eigene Tonquelle: Browserquelle** — eine eigene **Tonseite** spielt den
  ganzen Ton, alle Viewer bleiben stumm. Kopiere ihre Adresse aus dem Tab und
  füge sie in OBS als eigene Browserquelle hinzu (hake *Audio über OBS steuern*
  an).
- **Eigene Tonquelle: Anwendungsaufnahme** — die Tonseite läuft in einem
  versteckten vspark-Fenster. Füge in OBS eine **Anwendungsaudioaufnahme** hinzu
  und wähle die vspark-Ausgabefenster-App. vspark startet das Fenster selbst,
  solange dieser Modus gewählt ist.

Die Tonseite spielt die Projekt-Sounds und die Medien der gesendeten Szenen.
Ohne OBS-Verbindung spielt sie die im Tab angehakten Szenen, oder, wenn keine
angehakt ist, die Szenen, die in einem Viewer offen sind. Ein 3D-Audio-Objekt
klingt dort ohne seine Position im Raum, denn die Tonseite hat keine Kamera,
von der aus sie es hören könnte.

## Ausgabegerät {#device}

Seiten in einem vspark-Ausgabefenster — die Fenster für die OBS-Fensteraufnahme
und das Tonfenster — können statt auf dem Systemstandard auf einem gewählten
**Ausgabegerät** spielen, zum Beispiel einem virtuellen Audiokabel, das OBS als
Eingang aufnimmt. Die Liste zeigt die Geräte, die die offenen Ausgabefenster
sehen.

## Auf Sendung {#on-air}

Welche Szene gesendet wird, erfährt vspark über deine **OBS-Verbindung** (siehe
[OBS-Integration](topic:obs#obs-websocket)): die Kompositions-Szenen in der
OBS-Programmszene. Ohne Verbindung meldet eine OBS-Browserquelle immerhin, wann
OBS sie zeigt. Ausgabefenster können das nicht melden; dort entscheidet der
Modus allein.
