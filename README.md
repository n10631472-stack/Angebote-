# Angebots-Einkaufszettel

Private Web-App: vergleicht die Wochenangebote von Aldi Süd, Lidl, Kaufland, Netto, Norma und Penny für PLZ 73568 und erstellt einen Einkaufszettel nach Markt.

- `index.html` – die App (läuft auf GitHub Pages)
- `scripts/fetch-offers.mjs` – holt die Angebote (inoffizielle Marktguru-Schnittstelle, nur private Nutzung)
- `.github/workflows/angebote.yml` – holt montags und donnerstags automatisch neue Angebote nach `data/offers.json`

Postleitzahl ändern: in `.github/workflows/angebote.yml` die Zahl `73568` ersetzen.
