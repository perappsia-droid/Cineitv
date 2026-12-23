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
