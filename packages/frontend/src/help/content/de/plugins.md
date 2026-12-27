# Plugins {#overview}

**Plugins** erweitern vspark ohne neue vspark-Version: neue Knoten für
[Logik](topic:logic)-Graphen, neue [Aktionen](topic:actions) und Reaktionen,
neue Widgets in der Ebenen-Palette und Verbindungen zu Diensten wie Spotify.
Die Hilfeseiten eines Plugins erscheinen in diesem Hilfefenster unter seinem
Namen.

Plugins laufen mit denselben Rechten wie vspark selbst – installiere nur
Plugins, denen du vertraust.

## Plugins installieren und verwalten {#manage}

Öffne **Einstellungen → Plugins** in der oberen Leiste.

- **Verfügbar** zeigt, was deine Quellen anbieten. **Installieren** zeigt, mit
  welchen externen Diensten das Plugin sprechen wird, lädt es dann herunter,
  prüft, dass es genau das veröffentlichte Paket ist, und startet es – ohne
  Neustart.
- **Installiert** zeigt deine Plugins. Ein Punkt am Knopf **Plugins** heißt:
  Ein Update wartet oder eine Änderung braucht einen Neustart.
- **Aktualisieren**, ein laufendes Plugin ausschalten und **Deinstallieren**
  wirken beim nächsten Start von vspark; das Fenster bietet dann **vspark neu
  starten** an. **Änderung zurücknehmen** bricht so eine Änderung ab.
- Knoten und Widgets eines entfernten Plugins bleiben in deinen Projekten als
  **⚠ Fehlt: …** und funktionieren wieder, sobald es zurück ist.

## Quellen {#registries}

Eine Quelle ist die Liste der Plugins, die das Fenster zeigt. vspark beginnt mit
der offiziellen. Unter **Quellen** kannst du weitere hinzufügen (die Adresse
muss mit `https://` beginnen). Plugins aus einer Quelle, die du nicht als
**Vertraut** markiert hast, werden angezeigt, lassen sich aber nicht
installieren. **Auf Standard zurücksetzen** kehrt zur offiziellen Liste zurück.

## Plugin-Konten {#accounts}

Ein Plugin, das mit einem Dienst spricht, bringt einen eigenen Block im
Tab **Konten** der **Einstellungen** mit. Konten gehören zu einem Projekt, wie Twitch-Konten.

1. Lege beim Dienst eine App an (die Hilfeseite des Plugins erklärt, wo) und
   trage die im Block angezeigte **Redirect-URI** ein. Sie beginnt mit
   `http://127.0.0.1:` – `localhost` akzeptieren die Dienste dort nicht.
2. Trage die Daten der App (zum Beispiel ihre Client-ID) im Block ein.
3. Klicke auf **Verbinden** und melde dich im neuen Fenster an.

Das erste Konto eines Dienstes ist das **Standardkonto** des Projekts; Knoten
und Aktionen ohne gewähltes Konto nutzen es. **Neu verbinden** erscheint, wenn
der Dienst eine neue Anmeldung verlangt. Deine Anmelde-Tokens verlassen diesen
Computer nie.

Manche Dienste brauchen keine Anmeldung, sondern nur ein paar Angaben – meist
eine Serveradresse und einen API-Schlüssel. Ihr Block zeigt dann **Konto
hinzufügen** statt **Verbinden**: Fülle das Formular aus und klicke auf
**Speichern**. vspark prüft die Angaben beim Dienst und zeigt das Ergebnis als
Status des Kontos; **Prüfen** wiederholt das. Ein gespeicherter Schlüssel wird
nicht wieder angezeigt: Lass sein Feld beim Bearbeiten leer, um ihn zu behalten.

Braucht ein Knoten, ein Aktionsschritt oder eine Widget-Einstellung ein solches
Konto und das Projekt hat noch keines, erscheint **Unter Konten einrichten**; das
öffnet diesen Tab beim passenden Block.

## Statuskreise und Schaltflächen {#field-controls}

Manche Plugin-Einstellungen haben rechts daneben kleine Bedienelemente:

- Ein **Kreis** zeigt den Zustand dessen, was die Einstellung auswählt, etwa
  ob eine Stimme schon heruntergeladen ist: ein Pfeil (noch nicht da —
  klicken, um es jetzt zu holen), ein sich füllender Ring (in Arbeit), ein
  Haken (bereit) oder ein rotes Zeichen (fehlgeschlagen — mit der Maus darauf
  zeigen, um den Grund zu sehen).
- Eine **Schaltfläche** führt etwas mit den aktuellen Einstellungen aus, etwa
  einen Testsatz sprechen. Der Ton dabei spielt nur in diesem Editor-Tab,
  auch wenn **Ton** in der oberen Leiste aus ist; Zuschauer und OBS-Quellen
  hören ihn nicht.

Was die einzelnen Elemente tun, steht auf der Hilfeseite des Plugins.

## Listen von Einträgen {#records}

Manche Plugin-Einstellungen sind eine Liste, etwa die Stimmen, zwischen
denen ein Text wechseln kann. Jeder Eintrag ist eine kleine Karte mit
eigenen Einstellungen:

- **+ Hinzufügen** (oder die Beschriftung des Plugins) fügt am Ende einen
  Eintrag hinzu.
- **↑** / **↓** verschieben einen Eintrag; die Reihenfolge kann wichtig sein
  (mit der ersten Stimme beginnt etwa ein Text).
- **✕** entfernt den Eintrag.
- **▾** / **▸** klappen die Einstellungen eines Eintrags zu und wieder auf.

Kreise und Schaltflächen in einem Eintrag verwenden die Einstellungen dieses
Eintrags.

## Fehlende Plugins {#missing}

Ein Knoten, dessen Plugin nicht installiert ist (oder nicht läuft), erscheint
als **⚠ Fehlt: …**. Er und seine Verbindungen bleiben erhalten und tun nichts,
bis das Plugin wieder läuft. Wenn dir jemand eine Szene teilt, kann vspark dir
den Namen des Plugins nennen, das ein Knoten braucht – auch wenn du es nicht
hast.
