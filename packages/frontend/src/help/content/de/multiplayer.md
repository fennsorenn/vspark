# Mehrspieler-Verbindungen {#multiplayer}

Verbinde deinen vspark-Server mit dem Server einer anderen Person, um **Avatare
live zu teilen** – ihr getrackter Avatar erscheint in deiner Szene, in Echtzeit
gesteuert, ganz ohne Portfreigabe auf beiden Seiten.

Das alles geschieht im Fenster **Mehrspieler**: Öffne es mit **Mehrspieler** in
der oberen Leiste. Der Knopf wird grün, solange jemand verbunden ist (fahre mit
der Maus darüber, um zu sehen, wer), und eine rote Zahl darauf zählt die
Verbindungsanfragen, die auf dich warten.

Verbindungen laufen über einen kleinen öffentlichen **Rendezvous**-Server. vspark
bringt standardmäßig einen mit, sodass es sofort funktioniert – dein Host kann
einen anderen festlegen oder Mehrspieler ganz ausschalten. Die eigentlichen
Avatar-/Pose-Daten fließen **direkt zwischen den beiden Servern** (peer-to-peer);
der Rendezvous-Server hilft ihnen nur, sich zu finden.

## Deine Server-ID {#identity}

Jeder Server hat eine dauerhafte **ID** (ein kryptografischer Fingerabdruck).
Damit erkennen dich Kontakte auch dann, wenn sich deine IP ändert. Du musst sie
nicht selbst weitergeben: Die Kopplung tauscht die IDs aus, und das Fenster
**Mehrspieler** zeigt Personen mit ihrem Namen.

## Kopplung {#pairing}

Du koppelst dich mit jeder Person nur **einmal**; danach verbindest du dich ohne
Code wieder.

- **Code erstellen** → ein kurzer Einmal-Code. Schicke ihn der anderen Person.
- **Kopplungscode eingeben** → einen erhaltenen Code einfügen und **Beitreten**.

In beiden Fällen speichern sich beide Server gegenseitig als **Kontakte**.

## vspark auf einem anderen Gerät öffnen {#device-code}

vspark lässt einen Browser erst herein, nachdem er einmal verbunden wurde. Ein
Browser auf dem Computer, auf dem vspark läuft, wird automatisch verbunden — auch
wenn du statt `localhost` eine andere Adresse dieses Computers öffnest (etwa eine
Docker- oder Netzwerkadresse aus der Konsole).

So öffnest du vspark auf einem **anderen Gerät** (Laptop, Tablet):

1. Öffne die Adresse von vspark im Browser dieses Geräts.
2. Er fragt nach einem **Gerätecode**. Der aktuelle Code steht im Konsolenfenster
   von vspark und oben im Fenster **Mehrspieler** auf dem vspark-Computer.
3. Gib ihn ein. Der Browser bleibt danach verbunden.

Das regeln zwei Einstellungen, jeweils eine kommagetrennte Liste von Netzwerken:

- `VSPARK_ALLOW_LAN` — welche Geräte sich überhaupt verbinden dürfen. Ohne die
  Einstellung nur dieser Computer (`self`). `VSPARK_ALLOW_LAN=self,lan` lässt
  auch dein lokales Netzwerk herein, `self,lan,tailscale` zusätzlich deine
  Tailscale-Geräte; `any` lässt alle herein, `0` nur `localhost`.
- `VSPARK_TRUSTED_NETWORKS` — welche davon sich **ohne** Code verbinden. Ohne
  die Einstellung dieselben wie bei `VSPARK_ALLOW_LAN`: Wer sich verbinden darf,
  braucht keinen Code. Setze zum Beispiel `VSPARK_TRUSTED_NETWORKS=self`, um dein
  Netzwerk hereinzulassen, seine Geräte aber trotzdem nach dem Code zu fragen.

Bereiche (`192.168.1.0/24`) und einzelne Adressen gehen in beiden Listen.

Jeder Code gilt einmal; nach einigen falschen Versuchen wählt vspark einen neuen.
Das ist nicht der **Kopplungscode** für Multiplayer weiter oben, der zwei
vspark-Server verbindet.

## Eingehende Anfragen {#requests}

Wenn sich ein Kontakt zum ersten Mal in einer Sitzung verbindet, wirst du
gefragt, ob du **Annehmen** oder **Ablehnen** möchtest. Annehmen vertraut ihm für
den Rest der Sitzung (etwa 12 Stunden, auch über einen Neustart hinweg), sodass
erneutes Verbinden reibungslos ist. Ein manuelles **Trennen** hebt dieses
Vertrauen auf – beim nächsten Mal wird wieder gefragt.

## Kontakte {#contacts}

Deine gespeicherten Kontakte. **Verbinden** öffnet eine Live-Verbindung; die
Person steht dann unter **Verbunden** (über den Kontakten), mit einem grünen Punkt und
**Trennen**, um die Verbindung wieder zu schließen. **✕** entfernt den Kontakt
ganz, nachdem du **Entkoppeln?** bestätigt hast (zum erneuten Verbinden ist
eine neue Kopplung nötig).

## Verbundene Mitglieder {#connected}

Alle, mit denen du gerade eine Live-Verbindung hast, erscheinen unter
**Verbunden**. Klappe den Abschnitt **Mit dir geteilt** eines Mitglieds auf, um
die Objekte und Szenen zu sehen, die es mit dir teilt. Die Liste kommt aus dem,
was es mit deinem Server geteilt hat: Sie ist da, sobald ihr verbunden seid,
und zeigt, was es gerade teilt.

## Objekte teilen {#sharing}

Teilen hat zwei Seiten:

- **Ein Objekt anbieten** – klicke mit der rechten Maustaste auf ein Objekt im
  Szenenbaum und wähle **Teilen mit**, dann ein verbundenes Mitglied (oder
  **Alle Verbundenen**). Ein Häkchen zeigt, mit wem es geteilt ist; erneutes
  Klicken hebt die Freigabe auf. Du kannst auch mit der rechten Maustaste auf
  eine **Szenen**-Zeile klicken, um die ganze Szene auf dieselbe Weise zu teilen.
- **Ein geteiltes Objekt platzieren** – öffne die Liste **Mit dir geteilt** eines
  verbundenen Mitglieds und klicke auf **Platzieren**. Ein 📡 **Container**
  erscheint in deiner aktiven Szene und enthält sein Objekt; er folgt seinen
  Live-Änderungen. **Entfernen** nimmt ihn wieder heraus. Platzieren und
  Entfernen sind normale Änderungen deines Projekts: **Rückgängig** macht sie
  rückgängig. Objekte werden in deinen eigenen Szenen platziert: Solange eine
  Szene aktiv ist, die jemand mit dir teilt, ist **Platzieren** nicht verfügbar.

Das platzierte Element ist ein undurchsichtiger **Container**, der dir gehört: Du
kannst *ihn* bewegen, drehen und positionieren (das geteilte Objekt folgt, da es
darin liegt), aber sein Inhalt gehört dem Eigentümer – er erscheint nicht in
deinem Baum und du kannst ihn nicht bearbeiten. Der Inhalt ist eine Live-
**Projektion**: Er wird aus der Kopie des Eigentümers wiederhergestellt, solange
du verbunden bist, und verschwindet, wenn der Eigentümer die Freigabe beendet
oder die Verbindung trennt (der Container bleibt und füllt sich wieder, sobald er
zurück ist).

### Sounds für alle, die deine Szenen eingebunden haben {#shared-sounds}

Wenn du eine **Szene** mit jemandem teilst, kann diese Person sie in ihr eigenes
Projekt einbinden. Die Sounds deines Projekts – Reaktionen mit **Sound
abspielen**, Alerts, Sprachausgabe – laufen normalerweise nur in *deinen*
Viewern. Damit eine dieser Personen sie auch hört, öffne **Mehrspieler → Von
dir geteilt** und setze unter der Szene das Häkchen bei **Sounds dieses
Projekts auch bei *Name* abspielen**. Das ist aus, bis du es einschaltest, und
gilt pro Person. Sie hört die Sounds in dem Projekt, in das sie deine Szene
eingebunden hat, solange ihr verbunden seid.

### Mit dir geteilte Szenen {#mounted-scenes}

Eine **Szene**, die jemand mit dir teilt, erscheint in seiner Liste **Mit dir
geteilt** mit einer Schaltfläche **Einbinden**. Beim Einbinden kommt eine Szene
in dein aktuelles Projekt, die seine zeigt: Was einer von euch darin ändert,
erscheint auf beiden Seiten. Der Inhalt der Szene bleibt der des Autors – dein
Server hält eine Kopie, solange du sie eingebunden hast, und holt sie vom
Autor, sobald er erreichbar ist. Du kannst dieselbe Szene mehrmals einbinden,
zum Beispiel in zwei Projekten.

Das Ketten-Symbol neben einer eingebundenen Szene zeigt ihren Zustand: grün,
solange der Server des Autors mit deinem verbunden ist, rot, solange nicht, und
der Tooltip zeigt **wird nicht mehr mit dir geteilt**, sobald der Autor das
Teilen beendet hat.

**Wenn du eine eingebundene Szene löschst, entfernst du sie nur aus deinem
Projekt.** Der Autor behält seine Szene, und sie bleibt in deiner Liste **Mit
dir geteilt**, sodass du sie wieder einbinden kannst. **Rückgängig** holt die
Szene nach dem Löschen in dein Projekt zurück, zusammen mit deinen
Kameraansicht-Ebenen dieser Szene in der Komposition. Das geht auch, während
der Autor offline ist: Der Inhalt kommt zurück, sobald er erreichbar ist.

Beendet der Autor das Teilen, verlässt der Inhalt der Szene dein Projekt: Eine
lokale Kopie bleibt nicht zurück. Die Szene selbst bleibt in deinem Projekt,
als nicht mehr geteilt markiert, bis du sie löschst. Solange eine Szene
eingebunden ist, behält dein Server ihre Kopie auch über einen Neustart hinweg,
sodass die Szene ihren Inhalt zeigt, auch wenn der Autor offline ist; seine
Änderungen erreichen dich, sobald er wieder online ist.

## Ein geteiltes Objekt bearbeiten {#editing}

Standardmäßig ist ein geteiltes Objekt für die Personen, mit denen du es teilst,
**schreibgeschützt**. Wenn du eines anbietest, hat das Menü **Teilen mit** einen
Schalter **Bearbeiten erlauben**: Aktiviere ihn, *bevor* du ein Mitglied
auswählst, um ihm zusätzlich zum Ansehen auch Bearbeitungsrechte zu geben.

Ein Mitglied mit Bearbeitungsrecht sieht die inneren Knoten des geteilten Objekts
in seinem eigenen Baum (nicht nur den undurchsichtigen Container) und kann sie
auswählen, bewegen, umfärben, umbenennen, **untergeordnete Objekte hinzufügen**
und **löschen**. Jede solche Änderung ist eine *Anfrage* an dich, den Eigentümer:
Sie wird zuerst auf **deine** Kopie angewendet (dein Gerät bleibt die alleinige
Quelle der Wahrheit) und dann live an alle zurückgespiegelt, die das Objekt haben
– auch an den Bearbeiter. Die Freigabe aufzuheben oder **Bearbeiten erlauben**
auszuschalten stoppt weitere Änderungen sofort.

Eine Einschränkung in dieser Version: Bearbeiter können nur **Struktur und
Eigenschaften** des Objekts ändern, aber keine **Assets** (Modelle, Bilder, Audio)
daran anhängen. Diese Dateien liegen nur auf dem Gerät des Bearbeiters, daher wird
das Ablegen eines Assets auf einem geteilten Objekt abgelehnt – füge Assets
stattdessen auf dem besitzenden Server hinzu.

## Wenn eine Änderung abgelehnt wird {#refused}

Deine Änderungen erscheinen sofort – noch bevor das Gerät, dem das bearbeitete
Objekt gehört, ihnen zugestimmt hat. Fast immer stimmt es zu und dir fällt nichts
auf.

Wenn nicht – der Eigentümer hat dir die Bearbeitungsrechte mitten in der Sitzung
entzogen, oder die Änderung wäre auf seiner Kopie ungültig –, springt der Wert
auf seinen vorherigen Stand zurück und unten rechts erscheint eine kurze Meldung
mit der Begründung. Dieses Zurückspringen hält deine Ansicht ehrlich, es ist kein
Fehler: Die Kopie des Eigentümers zählt, also wird alles, was dort abgelehnt
wird, überall rückgängig gemacht – auch hier.

Die Meldung verschwindet von selbst, oder du schließt sie mit dem **×**. Kommt
sie für dieselbe Änderung immer wieder, wiederholt sich die Ablehnung und nicht
die Meldung – prüfe, ob du für diese Freigabe noch Bearbeitungsrechte hast.

## Versionen {#versions}

vspark-Server und die Seiten, die sie ausliefern, tauschen nur dann etwas aus,
wenn sie dieselbe Version haben. Sonst könnte eine Seite missverstehen, was die
andere schickt – statt halb zu funktionieren, tauschen sie deshalb gar nichts
aus.

- **„Diese Seite ist veraltet“** heißt: Die offene Seite und ihr vspark-Server
  haben unterschiedliche Versionen – meist, weil vspark aktualisiert wurde,
  während die Seite offen blieb. Lade die Seite neu; dann lädt sie die aktuelle
  Version des Servers.
- **Mitwirkende** brauchen ebenfalls dieselbe vspark-Version. Habt ihr
  unterschiedliche Versionen, bleiben eure Server verbunden, teilen aber nichts,
  bis eine Seite aktualisiert.
