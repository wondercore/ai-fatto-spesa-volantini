# AI fatto spesa · volantini

Legge le offerte di **Eurospin** (offerte nazionali dal sito ufficiale) e **Conad** (PDF ufficiale del negozio, letto con Claude)
e le scrive in `offerte.json`, nel formato `Flyer` dell'app. GitHub Actions lo fa ogni giorno alle **8:00** e alle **12:00** ora italiana.
L'app scarica `offerte.json`, lo salva sul telefono e mostra le offerte sugli elementi della lista. Niente database, niente login.

- Negozi Conad da seguire: `negozi.json` (indirizzo della pagina del negozio su conad.it).
- Segreto necessario: `ANTHROPIC_API_KEY` (Settings → Secrets and variables → Actions).
- Prova subito: Actions → "Aggiorna volantini" → Run workflow.

Regole: si rispettano i robots.txt dei due siti, nessun aggregatore, nessuna API con login, una richiesta ogni 1,5 s, due giri al giorno.
