# CineiTV — connexió segura

Aquesta branca prepara una passarel·la de només lectura per a TMDb i OMDb; no canvia l'URL de GitHub Pages, la clau de localStorage de la biblioteca, el format de còpia ni el flux Trakt. El Worker no rep tokens de Trakt ni les dades personals de la biblioteca; només les consultes explícites necessàries (títol, identificador, idioma, temporada).

## Configuració a Cloudflare Workers (pla gratuït)

1. Crea un Worker anomenat `cineitv-api` a Workers & Pages (no cal connectar GitHub ni traslladar la web).
2. A l'editor, substitueix el codi d'exemple pel de `worker/worker.mjs` i desplega'l. Sense el secret de control d'accés no autoritza cap consulta.
3. A Settings → Variables and Secrets, afegeix tres variables de tipus **Secret**:
   - `TMDB_API_KEY`: clau actual de l'aplicació TMDb.
   - `OMDB_API_KEY`: clau actual d'OMDb.
   - `CINEITV_ACCESS_TOKEN`: un codi aleatori nou i llarg (p. ex., 48 caràcters alfanumèrics generats amb el teu gestor de contrasenyes). No és una de les claus dels proveïdors.
4. Desplega els canvis. Conserva l'URL HTTPS exacta del Worker `*.workers.dev`. No copiïs cap secret al repositori, a la consola, ni al xat.
5. Després de publicar la branca a GitHub Pages, obre CineiTV amb el mateix navegador i, a «Conexión segura», introdueix l'URL del Worker i el codi privat que has creat. «Comprobar y guardar» fa dues consultes reals, una per proveïdor, i en mostra només l'estat. Si totes dues passen, guarda la configuració només al navegador. No cal tornar-les a introduir en cada ús; sí en un altre navegador o si esborres les dades del lloc.

El codi privat local permet utilitzar el Worker: mantén-lo confidencial. El Worker comprova tant l'origen permès com el codi, restringeix rutes i paràmetres i no funciona com a servidor intermediari general. El codi del Worker és públic i no conté claus. La protecció no impedeix que algú que hagués copiat les antigues claus d'altres versions continuï utilitzant-les; s'ha acordat conservar les claus actuals per compatibilitat. Els secrets de Cloudflare no es retornen al navegador. El domini de GitHub Pages comparteix origen entre projectes del mateix compte; el codi d'accés local no està aïllat de scripts executats en aquest mateix origen. No hi ha canvis en els tokens ni en l'historial de Trakt.

Proves amb dades sintètiques: `node --test tests/*.test.mjs`. No utilitza credencials reals. Abans d'activar la versió en producció cal comprovar la connexió real. El service worker renova només la memòria cau de CineiTV, sense esborrar les dades personals.

## Accés amb Google (preferent; prova abans de publicar)

1. A Google Cloud Console → Google Auth Platform, crea un projecte dedicat `CineiTV` (o utilitza un projecte dedicat existent). Configura el nom de l'aplicació, un correu de suport, l'audiència externa i el teu correu de contacte. Si l'aplicació és en mode de proves, afegeix el teu Gmail com a usuari de prova quan sigui necessari.
2. A Clients → Create client, tria **Web application**, nom `CineiTV web`; Authorized JavaScript origins: `https://perappsia-droid.github.io` (sense `/Cineitv/`). Aquesta implementació usa el callback JS: no cal cap redirect URI. Copia només el **Client ID**, acabat en `.apps.googleusercontent.com`. No cal el client secret de Google.
3. A Cloudflare → Workers & Pages → `cineitv-api` → Settings → Runtime variables and secrets, mantén els tres secrets existents i afegeix `GOOGLE_CLIENT_ID` (Text, identificador públic del client web) i `CINEITV_GOOGLE_EMAIL` (Secret, Gmail exacte autoritzat). Desplega el Worker nou. No cal Cloudflare Zero Trust ni traslladar la web.
4. Obre `google-connexio.html` a la web de CineiTV. Selecciona el Gmail autoritzat. El Worker comprova la signatura RS256, emissor, audiència, dates i correu verificat. Si les dues fonts responen correctament es desa una sessió de 30 dies al navegador; ni el token de Google ni les claus dels proveïdors queden desats. No es modifica la biblioteca.
5. Quan la prova real sigui correcta, publica la branca segura. Opcionalment afegeix `CINEITV_GOOGLE_ONLY=true` (Text) per desactivar l'accés de reserva amb codi. Conserva `CINEITV_ACCESS_TOKEN` al Worker com a secret de signatura de sessions; si el canvies, les sessions anteriors caduquen. El botó de tancar sessió elimina les credencials locals, no les dades de biblioteca ni Trakt. El Gmail només s'autoritza al Worker, mai es posa en codi públic.

La sessió és un token de portador desat al navegador. No es pot revocar individualment al servidor; caduca als 30 dies o es revoca globalment canviant el secret de signatura o la configuració Google. El domini de GitHub Pages continua compartint origen entre projectes. No es transmet el correu de l'usuari a TMDb ni OMDb. Proves sintètiques: `node --test tests/*.test.mjs`.
