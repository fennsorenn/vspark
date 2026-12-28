# OBS-Integration {#obs}

vspark kann sowohl _auf_ OBS reagieren als auch OBS _steuern_ — alles über den
**Logik**-Tab. Szenen zeitgesteuert wechseln, den Wiederholungspuffer starten,
wenn ein Zuschauer erscheint, die Musik absenken, während du sprichst, oder
einen gespeicherten Clip feiern.

## vspark mit OBS verbinden {#obs-websocket}

All das läuft über **obs-websocket**, das OBS bereits mitbringt. Einmalig
einrichten:

1. Öffne in OBS **Werkzeuge → WebSocket-Servereinstellungen** und aktiviere den
   Server.
2. Übertrage den dort angezeigten **Server-Port** und das **Server-Passwort**.
3. Öffne in vspark **Einstellungen → Konten → OBS-Verbindungen**, klicke
   **+ OBS hinzufügen** und trage beides ein. Läuft OBS auf dem Rechner, auf
   dem vspark läuft (der übliche Fall), bleibt der Host `localhost`.

**OBS auf einem anderen Rechner:** Trage dessen Adresse als **Host** ein (und
gib den Port in dessen Firewall frei). Die OBS-Knoten unten funktionieren über
so eine Verbindung, aber [Zu OBS hinzufügen](topic:compose#add-to-obs) und die
OBS-Fensteraufnahme brauchen OBS auf dem Rechner, auf dem vspark läuft: Die
Quellen, die sie anlegen, zeigen auf diesen Rechner.

Die Verbindung liegt im Backend und stellt sich automatisch wieder her. Ihr
Status wird als Punkt neben der Verbindung unter Einstellungen → Konten angezeigt, und der
Knoten **OBS Verbindungsstatus** lässt deinen Graphen reagieren, wenn die
Verbindung abbricht oder zurückkehrt.

Ohne Verbindung tun die folgenden OBS-Knoten nichts — und schreiben genau das
ins Backend-Protokoll, mitsamt Knoten und Grund.

## Die Ausgabe-Schaltfläche {#output-button}

Die Schaltfläche **Ausgabe** in der oberen Leiste ist der eine Ort, an dem
deine Szenen nach OBS kommen. Sie zeigt den Zustand der OBS-Verbindung des
Projekts:

- **Ausgabe** — das Projekt hat noch keine OBS-Verbindung.
- **Ausgabe · OBS verbunden** (grün) — die Verbindung steht.
- **Ausgabe · OBS offline** (orange) — eine Verbindung ist eingerichtet, aber
  OBS ist gerade nicht erreichbar: OBS läuft nicht, sein WebSocket-Server ist
  aus oder das Passwort stimmt nicht. vspark versucht weiter, sich neu zu
  verbinden.

Ein Klick öffnet das Ausgabe-Popover:

- **Die OBS-Zeile** sagt dasselbe in Worten, mit der Fehlermeldung von OBS,
  wenn es eine gibt. **Verbindung…** (oder **Einrichten…** ohne Verbindung)
  öffnet **Einstellungen → Konten**, wo die Verbindung liegt.
- **Compose-Szenen** — eine Zeile pro Compose-Szene. **Zu OBS hinzufügen**
  legt die Szene in die Szene, die OBS gerade zeigt (das geht nur, solange OBS
  verbunden ist). Um sie stattdessen in eine neue OBS-Szene zu legen, nutze
  [Zu OBS hinzufügen](topic:compose#add-to-obs) in den Einstellungen der
  Compose-Szene. **Öffnen** zeigt die Zuschauerseite der Szene in einem neuen
  Tab, und **Link kopieren** kopiert ihre Adresse, für eine Browserquelle, die
  du von Hand anlegst.
- **Kameras** — eine Zeile pro Kamera, mit **Öffnen** und **Link kopieren**.
  Die Seite einer Kamera zeigt nur deren 3D-Ansicht, ohne Compose-Ebenen.

Escape oder ein Klick daneben schließt das Popover.

## Auf OBS reagieren {#events}

Diese Knoten lösen aus, wenn sich in OBS etwas ändert:

- **OBS Szene gewechselt** — löst aus, wenn die aktive Programmszene wechselt.
  Gibt den Namen der neuen Szene und die Leinwandgröße aus. Trage einen
  Szenennamen im Knoten ein, um nur auf diese Szene zu reagieren.
- **OBS Ausgabestatus** — löst aus, wenn Streaming, Aufnahme, der
  Wiederholungspuffer oder die virtuelle Kamera startet oder stoppt. Gibt aus,
  welche Ausgabe sich geändert hat, den Übergang (gestartet / gestoppt /
  pausiert / gespeichert …) und ob sie jetzt aktiv ist. Ein gespeicherter
  Wiederholungs-Clip ist ein guter Auslöser für eine Jubel-Animation.
- **OBS Lautstärke geändert** / **OBS Stummschaltung geändert** — reagieren, wenn
  du einen Regler bewegst oder eine Quelle stummschaltest.
- **OBS Verbindungsstatus** — reagieren, wenn die OBS-Verbindung auf- oder
  abgebaut wird.

## OBS steuern {#actions}

Diese Knoten weisen OBS an, beim Auslösen etwas zu tun:

- **OBS Szene setzen** / **OBS Übergang setzen** — die aktive Programmszene oder
  den aktiven Szenenübergang per Namen wechseln.
- **OBS Steuerung** — Streaming, Aufnahme (samt Pause/Fortsetzen), den
  Wiederholungspuffer (einschließlich _Speichern_) oder die virtuelle Kamera
  starten/stoppen.
- **OBS Lautstärke setzen** / **OBS Stumm** — die Lautstärke eines Audio-Eingangs
  setzen (in dB oder als linearer Multiplikator) oder ihn stummschalten /
  aufheben / umschalten. Ideal, um bei einer Spende die Musik abzusenken, oder
  für eine Boss-Key-Stummschaltung.
- **OBS Wiederholungspfad** — den Dateipfad des zuletzt gespeicherten
  Wiederholungs-Clips abrufen, um mit der Datei selbst weiterzuarbeiten.

> **Seitenberechtigungen der Browserquelle spielen keine Rolle mehr.** Frühere
> vspark-Versionen schickten Szenen- und Ausgabesteuerung über die
> OBS-Browserquelle, wo OBS alles oberhalb der Berechtigungsstufe der Quelle
> stillschweigend ignorierte — Aktionen konnten also folgenlos verpuffen.
> Inzwischen läuft alles über obs-websocket, das keine solche Sperre kennt und
> jeden Fehlschlag meldet. Die Seitenberechtigungen der Browserquelle kannst du
> unangetastet lassen.

## Szenen, die nicht auf Sendung sind {#off-air}

Jede Compose-Szene, die du zu OBS hinzufügst, wird weiter gezeichnet, auch
während OBS eine andere Szene zeigt. Bei mehreren Szenen summiert sich das.
Schalte unter **Einstellungen → Video** **Szenen verlangsamen, die nicht auf
Sendung sind** ein: Diese Szenen bleiben geladen, damit OBS sofort zu ihnen
wechseln kann, werden aber viel seltener gezeichnet, solange OBS sie nicht
zeigt.

- **Bildrate, solange nicht auf Sendung** — standardmäßig 2 fps. Eine niedrige
  Bildrate hält die Vorschau in OBS und das erste Bild nach einem Wechsel
  nahezu aktuell. **0** hält das Zeichnen ganz an; nach einem Wechsel zeigt OBS
  dann kurz ein altes Bild, bis wieder gezeichnet wird.
- **Was als auf Sendung gilt** — mit einer [OBS-Verbindung](#obs-websocket)
  das, was OBS in seiner Programmszene hat, verschachtelte Szenen
  eingeschlossen. Das gilt für Browserquellen und Ausgabefenster. Ohne
  Verbindung weiß eine Browserquelle trotzdem von OBS selbst, ob sie gezeigt
  wird; ein Ausgabefenster wird dann normal gezeichnet.
- **Wenn nichts bekannt ist** — keine Verbindung, OBS antwortet nicht, eine
  Seite in einem normalen Browser-Tab: Die Seite wird normal gezeichnet.

Nur die 3D- und Kameraansichten werden langsamer. Videos und animierte Texte
oder Alerts in einer Szene laufen weiter.

## Auf erscheinende Clients reagieren {#lifecycle}

Der Knoten **Client-Lebenszyklus** löst aus, wenn sich ein Render-Client — eine
OBS-Browserquelle oder ein normaler Browser-Tab — mit deiner Szene verbindet
oder trennt. Nutze ihn, um eine Eingangs-Animation abzuspielen, wenn dein
Overlay auf dem Bildschirm erscheint, oder um in den Leerlauf zu gehen, wenn es
verschwindet. Er meldet außerdem, wie viele Clients aktuell verbunden sind.
Dieser Knoten benötigt überhaupt keine OBS-Verbindung. Um mehrere Quellen zu
unterscheiden, gib jeder eine feste Kennung, indem du `?obsTarget=name` an ihre
URL anhängst und im Knoten danach filterst.
