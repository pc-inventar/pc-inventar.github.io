# PC Inventar

Statische Web-App zum Erfassen eines Bestands per Kamera (Code-39-Strichcode = Artikelnummer) in einer Excel-Datei mit den Blättern „Katalog“ und „Inventar“.

Der Katalog ohne Scan-Funktion steht unter [/katalog/](katalog/) bereit (Suche, Filter, Preise).

Die Scan-App läuft vollständig im Browser. Es werden keine Bestandsdaten auf diesem Server gespeichert. Die Katalogdaten (Artikelnummer, Name, Preis, Bild-URL) stammen aus dem öffentlichen Shop.

## Nutzung

1. Excel-Datei laden (Button „xlsx laden“).
2. Buchungsmodus wählen (+1 / −1 In Gebrauch oder OVP, oder Umbuchen).
3. „Scannen starten“ oder Artikelnummer eintippen. Wenn die geladene Datei ein Blatt „Lager“ hat, erscheint eine optionale Lager-Auswahl (nur aus dieser Datei, nicht öffentlich hinterlegt).
4. „Speichern“ und die erzeugte Datei an denselben Ort zurücklegen (bestehende Datei ersetzen).

Änderungen bleiben bis zum Speichern lokal im Browser. Beim Speichern werden sie auf die aktuell geladene Datei angewendet.

## Technik

Scanner: `BarcodeDetector`, sonst `zxing-wasm` (lokal ausgeliefert). Die App ändert nur das Blatt „Inventar“; Katalog und eingebettete Bilder bleiben unverändert. Excel rechnet die Formeln beim Öffnen neu.

Kamerazugriff erfordert HTTPS (hier: GitHub Pages) oder localhost.
