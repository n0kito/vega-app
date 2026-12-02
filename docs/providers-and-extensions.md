# Provider ed Estensioni

## Obiettivo

I contenuti non sono hardcoded: il catalogo e la logica di scraping/streaming vengono forniti da moduli esterni (provider) caricati dinamicamente.

## ExtensionManager

File: src/lib/services/ExtensionManager.ts

- Gestisce una o piu sorgenti provider configurabili dall'app.
- Se non esistono sorgenti locali, crea automaticamente la sorgente ufficiale:
  https://raw.githubusercontent.com/n0kito/vega-providers/refs/heads/main/manifest.json
- Migra i provider installati prima del supporto multi-sorgente associandoli alla sorgente di default.
- Gestisce installazione, aggiornamento e cache dei moduli separando manifest e moduli per sorgente.
- Supporta modalita test con baseUrl alternativo.
- La lettura dei moduli installati riusa in memoria l'array gia deserializzato
  finche la revisione della chiave MMKV non cambia. Installazione,
  aggiornamento, rimozione e cancellazione invalidano la copia; la scelta
  della sorgente attiva avviene a ogni lettura, anche quando la copia e valida.
  La modalita test continua a usare la propria cache dei moduli.

## Struttura dei moduli provider

Per ogni provider vengono scaricati file JS:

- posts.js (obbligatorio)
- meta.js (obbligatorio)
- stream.js (obbligatorio)
- catalog.js (obbligatorio)
- episodes.js (opzionale)
- settings.js (opzionale, schema delle impostazioni dedicate al provider)

In Gestione provider, StreamingUnity e StreamCenter mostrano un ingranaggio
per scegliere le dimensioni delle immagini TMDB. StreamCenter applica queste
scelte alle schede di StreamingUnity. La chiave API TMDB si gestisce invece in
Impostazioni > Preferenze > Metadati.

Nota: per AnimeUnity, il campo `filter` del catalogo puo includere query params per i filtri archivio. I valori possono essere passati in inglese e vengono normalizzati dal provider.
Esempi: `archive?order=rating`, `archive?type=tv&status=ongoing&genres=Action,Fantasy`.

## Contratto filtri (UI)

- `catalog.js` puo esportare `archiveFilters` con metadati (order, status, type, season, years, dubbed, genres).
- `ProviderManager.getArchiveFilters()` espone questi metadati all'interfaccia senza rendere obbligatoria l'esportazione: i provider meno recenti continuano a restituire un oggetto vuoto.
- `genres` espone scorciatoie per filtri di archive (usabili come sezioni o menu).
- Nelle liste basate su `archive`/`catalog/all`, il pulsante filtri viene mostrato solo se il provider esporta `archiveFilters`. Il pannello supporta titolo, anno, ordine, stato, tipo, stagione, selezione multipla dei generi, doppiaggio e ordine casuale; Applica riparte dalla prima pagina e Reset rimuove tutti i parametri.
- AltadefinizioneZ include i filtri `catalog/all?sorting=popserie` e `catalog/all?sorting=popfilm` per le sezioni "Serie TV del momento" e "Film del momento" in home.
- StreamingUnity usa `browse/trending`, `browse/latest`, `browse/top10`, `browse/upcoming` e `browse/genre?g=...` per le sezioni home, oltre ad `archive` per l'archivio.
- Per le sezioni genre di StreamingUnity il provider usa i percorsi `browse/genre` (sito/API) invece del fallback `archive?genre[]`, cosi ordine e contenuti restano allineati al sito.
- In home app, per StreamingUnity le sezioni `archive?type=movie` e `archive?type=tv` restano nel catalogo provider ma vengono nascoste solo nella schermata Home.
- La UI rispetta anche `staleTimeMs: 0`: le sezioni casuali mostrano subito l'eventuale cache ma vengono aggiornate a ogni nuova attivazione della Home, invece di ereditare la cache lunga dell'archivio.

## i18n dai provider (AnimeUnity)

- Alcuni campi possono includere chiavi i18n opzionali per tradurre etichette in app.
- `catalog.js`: `titleKey`/`titleParams` per i titoli delle sezioni.
- `posts`: `episodeLabelKey`/`episodeLabelParams` (con fallback su `episodeLabel`).
- `meta` e `episodes`: `titleKey`/`titleParams` per titoli (stagioni/episodi e fallback titolo), `tagKeys` per tradurre tag.
- L'app usa le chiavi se presenti, altrimenti mostra il testo originale.
- Al momento queste chiavi sono usate solo da AnimeUnity e dai provider futuri.

## Campi card e artwork opzionali

- I post possono includere `rating`, `dubStatus`/`dubStatusKey` e `variants`. `variants` conserva destinazioni SUB e ITA dello stesso titolo mantenendo `link` come fallback retrocompatibile.
- Le card Home, ricerca, calendario e lista completa mostrano badge coerenti per episodio, disponibilita SUB/ITA e voto; i dati delle varianti vengono mantenuti nella navigazione verso Info.
- Quando un post contiene piu `variants`, Info mostra il selettore di versione e ricarica metadata, episodi, player e azioni libreria usando il link SUB/ITA realmente selezionato. Il `Post.link` originario resta la selezione predefinita.
- I metadata possono includere `logo`, `background`, `poster` e `trailers` (URL HTTP/HTTPS o ID YouTube). Info apre il primo trailer del provider valido. Tutti i campi sono opzionali e non cambiano il contratto dei provider esistenti.
- In Info e nel banner della Home, le immagini contrassegnate come `catalog` da StreamingUnity e dalle sue schede in StreamCenter hanno precedenza sui candidati live ed esterni. Questi restano disponibili come riserva. I banner StreamingUnity già salvati sono ricalcolati con questa priorità al primo utilizzo.
- Per AnimeUnity poster e logo arrivano gia ordinati dal provider metadata. Il background usa la priorita: background AnimeUnity, banner stagionale AniList, background TMDB, Cinemeta, AniZip Fanart e AniZip Banner; immagine card e placeholder restano gli ultimi fallback. AniList viene interrogato per l'artwork soltanto quando esiste un `anilistId` e il provider non ha gia un proprio background. I trailer provider possono essere URL completi, mentre gli ID delle fonti esterne vengono normalizzati come URL YouTube.
- Per i provider film/serie, `artworkSources` dichiara la fonte scelta e `artworkCandidates` puo esporre i fallback ordinati. Info e Hero condividono il selettore e passano al candidato successivo quando il caricamento fallisce. Eventuali dati Cinemeta arrivano dal provider. Gli SVG remoti vengono renderizzati con `SvgUri`.

## Disponibilita contenuti futuri (upcoming)

- I provider possono valorizzare in `Info.linkList[]` i campi opzionali:
  - `availabilityStatus`: `upcoming` o `available`
  - `availabilityDate`: data normalizzata (`YYYY-MM-DD` o `YYYY`)
  - `availabilityPrecision`: `day`, `year` o `unknown`
- Quando una stagione/film e `upcoming` e non ci sono episodi/link, la UI mostra uno stato "In arrivo" con data (se disponibile) invece di una lista vuota.
- Implementato attualmente per: `streamingunity`, `altadefinizionez`, `animeunity`.
- Per StreamingUnity e attiva una reconciliation mirata per evitare falsi upcoming: se un titolo/stagione risulta `upcoming` ma con data non futura (es. data passata), il provider verifica la disponibilita reale.
- StreamingUnity e StreamCenter includono le stagioni speciali numerate `0` nelle liste, nell'inventario e nei metadati degli episodi. Il player prova prima i server VixCloud del provider usando l'ID episodio; VixSrc resta il fallback e riceve anche la stagione `0` quando disponibile.
- Film StreamingUnity: probe su `watch/iframe`; se viene rilevato un embed/playlist VixCloud valido (`/embed/<id>` o `/playlist/<id>`), il contenuto viene marcato `available`.
- Stagioni StreamingUnity: probe sulla pagina stagione; se `loadedSeason.episodes` contiene episodi, la stagione viene marcata `available`.
- Fail-safe: se la probe fallisce (timeout/rete/parsing), lo stato resta `upcoming` per non introdurre false disponibilita.
- Rationale: i campi editoriali sorgente (`status`/`release_date`) possono essere stale o incoerenti rispetto alla reale disponibilita stream.

## Metadati episodio/stagione per resume

- I provider possono valorizzare su `EpisodeLink` e `Link.directLinks[]`:
  - `episodeNumber`: numero episodio strutturato
  - `sourceEpisodeNumber` e `sourceEpisodeEndNumber`: estremi della numerazione del provider; quando l'estremo finale e maggiore di quello iniziale l'interfaccia mostra un intervallo, per esempio `Episodi 171-172`, mantenendo un solo elemento riproducibile
  - `seasonNumber`: numero stagione reale (quando applicabile)
- La UI usa questi campi per:
  - badge episodio in "Continua a guardare"
  - etichetta del bottone resume (`Sx-Epy` per stagioni reali, `Epy` negli altri casi)
  - ricerca nella lista episodi per numero sorgente, compresi gli intervalli come `171-172`
- Fallback retrocompatibile: se i campi mancano, la UI prova a estrarre il numero dal titolo episodio.

## Priorita metadati (sinossi)

- Quando sono presenti metadati esterni (Stremio per imdbId, AniList/Jikan per malId/anilistId), la UI usa quelli esterni.
- Per AnimeUnity la UI usa AniList tramite `anilistId` anche quando e presente un IMDb ID, cosi il banner stagionale resta separato dal background generale; Jikan resta fallback per i metadata non-artwork quando e disponibile soltanto `malId`.
- Per AnimeUnity, se mancano malId/anilistId non viene richiesto alcun metadata esterno.
- Per AnimeUnity la sinossi usa sempre quella del provider.
- Per AnimeUnity con malId/anilistId, i metadati del provider vengono usati per sinossi, stato e studio; generi/cast/anno/durata/rating usano i metadata esterni quando disponibili, con fallback al provider se mancanti.
- Per AnimeUnity il titolo mostrato in app usa sempre quello del provider.
- In Info, per AnimeUnity doppiati, viene mostrata la dicitura "Doppiato in italiano" sotto il titolo usando info.extra.flags.dub.
- Per AltadefinizioneZ la sinossi viene sempre dal provider (anche se esistono metadati esterni).
- Per StreamingUnity la sinossi usa sempre quella del provider; se manca fa fallback ai metadati esterni.
- Le schede StreamCenter applicano la priorita di titolo, sinossi, dettagli, badge e artwork del provider di origine (AnimeUnity o StreamingUnity), mantenendo StreamCenter per ricerca, server, cronologia e riproduzione. La sorgente viene letta anche dai link StreamCenter gia salvati; una sorgente non riconoscibile conserva il comportamento generico. La cache Hero di StreamCenter usa una nuova versione per non mostrare vecchi metadati con priorita errata.
- Il controllo periodico delle nuove puntate in "Continua a guardare" applica agli anime StreamCenter la frequenza AnimeUnity (4 ore per i titoli in corso); i link StreamCenter di StreamingUnity e quelli senza sorgente riconoscibile seguono la propria frequenza. Il controllo resta limitato a 12 titoli per visita e non cambia l'ordine della cronologia.
- Nelle card Home, archivio e ricerca, gli anime StreamCenter usano la stessa ricerca del poster TMDB/TVDB delle card AnimeUnity, con cache e fallback sull'immagine del catalogo. La ricerca usa il modulo e le impostazioni di StreamCenter, anche quando e l'unico provider installato. Le card StreamCenter provenienti da StreamingUnity mantengono l'immagine del catalogo, come nel provider indipendente.
- AnimeUnity e StreamCenter possono leggere e scrivere lo stesso file dell'indice pubblico AniBridge v3 per la medesima sorgente provider, anche quando uno solo dei due e installato. Il file resta disponibile finche almeno uno dei due provider della sorgente e installato; la rimozione dell'ultimo lo cancella. Le scritture simultanee sono serializzate, il formato viene validato dal provider e il limite di validita resta 24 ore. StreamingUnity non riceve accesso al file.
- La chiave API TMDB v3 facoltativa si inserisce in Impostazioni > Preferenze > Metadati ed e conservata nello storage cifrato dell'app. AnimeUnity, AltadefinizioneZ, StreamingUnity e StreamCenter leggono la stessa chiave tramite il contesto del provider, anche se e installato solo uno di loro. I vecchi campi TMDB dei provider vengono nascosti. Cambiare o rimuovere la chiave invalida i metadati derivati da questi provider e usa un nuovo namespace per le cache persistenti di Info, episodi e poster. Senza chiave continuano i fallback web.
- Per gli anime AnimeUnity e StreamCenter riusano i metadati della stessa opera: Info, episodi e poster sono salvati nella cache AnimeUnity anche quando li recupera StreamCenter. La lettura considera le vecchie copie StreamCenter e usa quella piu recente; il controllo automatico di "Continua a guardare" aggiorna la cache condivisa. Le query Info/episodi gia aperte vengono sincronizzate senza cambiare i link di riproduzione StreamCenter. La condivisione funziona anche con uno solo dei due provider installato; non riguarda il catalogo Home o i contenuti StreamingUnity.
- Lo stato di visione degli anime AnimeUnity e StreamCenter usa l'ID AnimeUnity del contenuto e il link originale dell'episodio come identita comuni. Segni manuali, progresso e completamento sono condivisi in entrambi i versi; i dati gia salvati con link separati vengono fusi alla prima lettura e un episodio visto prevale. Cronologia e "Continua a guardare" mostrano una sola card per opera, con scheda e provider usati piu di recente; i cataloghi delle stagioni e i link di riproduzione restano specifici del provider. Nascondere o cancellare la voce agisce sull'opera condivisa. StreamingUnity e gli altri provider mantengono stati distinti.
- All'apertura di una scheda StreamCenter, un link con un nuovo dominio riusa il link gia presente in cronologia o nei preferiti quando coincidono sorgente e ID del contenuto. Restano cosi associati alla stessa scheda progresso, cache e preferiti; link privi di un ID riconoscibile non vengono accorpati.
- Per StreamingUnity il logo usa TMDB, poi TVDB e infine il logo del provider; se nessun logo e caricabile viene mostrato il titolo testuale. Il titolo testuale usa la traduzione italiana se diversa dall'originale o con caratteri latini, ma se coincide con l'originale e contiene CJK viene ignorata; poi inglese con la stessa regola, quindi lo slug normalizzato e infine il titolo originale.
- Info mostra anno, durata, rating, generi, cast e conteggio episodi restituiti dal provider. StreamingUnity può recuperare durata e trailer mancanti da TMDB e poi da Cinemeta prima di restituire la scheda.
- Per StreamingUnity lo sfondo segue provider -> TMDB -> TVDB. AltadefinizioneZ usa quest'ordine anche per poster e logo. Se l'immagine non si carica, Info, Hero, griglie, ricerca e correlati chiedono al provider un'alternativa passando gli URL già falliti. Info mostra anche titolo, sinossi e miniatura degli episodi AltadefinizioneZ. Una miniatura guasta viene recuperata usando stagione e numero dell'episodio.
- In Home, per StreamingUnity l'hero viene estratto dall'archivio con filtro casuale (`archive?random=true`) per evitare una selezione limitata alle sole sezioni in pagina.
- Se un artwork non e caricabile (es. 404), la UI prova in ordine i candidati disponibili; l'hero viene scartato quando tutti i background candidati falliscono. Se la richiesta dei metadati termina con errore e non esistono dati gia utilizzabili, viene scelto un altro hero con lo stesso limite di tentativi delle immagini. L'aggiornamento manuale della Home non forza una nuova scelta dell'hero.
- Se i metadati esterni falliscono ma il provider risponde correttamente, la scheda Info resta disponibile usando i dati del provider.

## ProviderManager

I metadati di un titolo possono includere il campo opzionale `seasonLoading`.
Il valore `eager` precarica in background le altre stagioni, dalla piu vicina
alla piu lontana da quella selezionata. Il valore `lazy` limita il precaricamento alle
stagioni adiacenti. Vega usa `eager` per valori assenti o sconosciuti.
Il provider puo impostare lo stesso valore per tutti i titoli oppure
decidere per contenuto. `getEpisodeInventory` puo fornire una lista leggera
per azioni come «Segna come visti fin qui», indipendentemente da tale scelta.

Il modulo episodi puo esporre `getSeriesEpisodeInventory({urls, providerContext})`
per risolvere insieme piu URL stagione. Una risposta completa contiene
`complete: true` e un elemento `{url, episodes}` per ogni URL richiesto.
Ogni elenco mantiene gli stessi identificativi e confini dell'inventario
singolo. Se il modulo restituisce `undefined`, fallisce o consegna una risposta
incompleta, Vega torna al percorso per stagione.

File: src/lib/services/ProviderManager.ts

I moduli `stream` con VidSrc.pk possono esporre facoltativamente
`refreshVidSrcPkPlayback`. Vega usa i metadati `vidsrcPk` restituiti durante
la ricerca per richiedere un nuovo URL dello stesso contenuto e della stessa
sorgente upstream. L'URL di riproduzione viene passato al player senza
aprirlo in anticipo. Con i moduli precedenti Vega usa una nuova chiamata a
`getStream` e cerca VidSrc.pk nel risultato.

- Esegue i moduli in un contesto isolato (new Function).
- Espone API per catalogo, ricerca, metadata, stream, episodi.
- Usa providerContext con axios, cheerio, estrattori e utility.
- I provider possono fornire piu stream per lo stesso episodio (es. AnimeUnity via VixCloud Server1/Server2 con fallback Download e varianti qualita da master playlist).
- Nel player, su errori HTTP 403/503, viene fatto un refetch dei link stream per rigenerare i token prima di provare altri server, con cooldown per server e riuso della cache stream su mount.
- Nel player, quando si arriva all'ultimo episodio di una stagione, il passaggio alla stagione successiva usa prima `directLinks`/cache locale e, se mancanti, prova un fetch on-demand tramite `getEpisodes` (se il provider espone `episodes.js`) per mantenere il tasto "Avanti" anche cross-stagione.
- I messaggi utente (errori e toast relativi ai provider) sono localizzati via i18n.
- Se i provider restituiscono `Stream.headers`, l'app li usa per scaricare i sottotitoli esterni protetti e li salva in cache locale, poi li passa al player come file locali.
- Player interno, download, Vega Cast e Web Video Caster mantengono gli header stream. Per player Android generici viene mostrato un avviso con scelta tra apertura forzata e Web Video Caster. Il Cast nativo prova anche gli stream con header: alcuni funzionano senza inoltrarli al receiver predefinito. Se il caricamento o l'avvio remoto fallisce, propone Web Video Caster. Il receiver predefinito non puo applicare header HTTP arbitrari.
- Se sono presenti sottotitoli esterni, il player attende brevemente il loro download prima di avviare lo stream; se arrivano in ritardo, viene fatto un solo reload automatico per agganciarli.

## ProviderContext

File: src/lib/providers/providerContext.ts

- axios, cheerio, Crypto (expo-crypto)
- headers comuni e funzioni di estrazione (hubcloud, gofile, gdflix, superVideo)
- `openWebView(url, options)` per provider che devono risolvere una challenge WAF/captcha da WebView.
- `openWebView` mostra un dialog WebView globale, carica solo URL `http/https`, puo attendere un cookie specifico (`waitForCookie`, es. `cf_clearance`) e restituisce HTML renderizzato, cookie string e cookie map al provider.
- I cookie WebView vengono letti tramite `@preeternal/react-native-cookie-manager`; su Android il modulo e autolinkato nel dev client. Su iOS va rieseguito il normale flusso Pods quando si aggiorna il progetto nativo.

## Storage provider

- ExtensionStorage gestisce sorgenti provider, cache locale per sorgente e stato installato/abilitato.
- Nel pannello delle impostazioni del singolo provider, la finestra si ridimensiona sopra la tastiera su Android e iOS: anche i campi in fondo alla lista e i pulsanti di conferma restano visibili durante la digitazione.
- UpdateProvidersService verifica versioni per sorgente e aggiorna automaticamente.
- Le cache di catalogo, metadata, episodi e stream includono sorgente, nome e versione del modulo provider. Dopo un aggiornamento l'app sincronizza subito il provider attivo e rimuove soltanto le query della vecchia versione, senza cancellare cronologia, watchlist o preferenze.
- La data della cache dei moduli non genera da sola un aggiornamento: il download automatico avviene per una versione nuova o per riparare moduli mancanti/incompleti/incompatibili. Un riscaricamento manuale resta disponibile nella lista dei provider installati.
- Quando cambia il codice di un provider pubblicato, incrementare la sua versione nel manifest e pubblicare i file `dist` aggiornati nello stesso commit. Se cambia un modulo condiviso, incrementare le versioni di tutti i provider i cui bundle `dist` cambiano.
- Le notifiche di aggiornamento provider usano testi localizzati.

## Dove stanno i provider

- I provider non sono hardcoded nel repository dell'app.
- Sono moduli JS ospitati su GitHub e scaricati a runtime.
- Le icone mostrate dal Provider Manager sono URL HTTPS dichiarati nel campo `icon` del `manifest.json` della sorgente.
- Sorgente ufficiale predefinita: `n0kito/vega-providers`. Durante il primo avvio dopo un aggiornamento, l’app aggiorna l’URL della sorgente ufficiale, dei provider installati e del manifest in cache. La selezione della sorgente e le impostazioni locali dei provider sono preservate.
- Sorgenti aggiuntive: configurabili dal tab "Disponibili" del Provider Manager.
- Le nuove sorgenti vengono validate scaricando `manifest.json` prima di salvarle nello storage locale.
- Non esiste un backend privato: l'app consuma solo risorse pubbliche via HTTP.

## Dipendenze DNS e rete

- I provider eseguono chiamate HTTP direttamente dal device utente verso i domini target.
- Per AnimeUnity l'app legge l'indirizzo da Pastebin, segue l'eventuale redirect della pagina principale e usa l'host HTTPS finale per le richieste del provider. Il risultato resta in cache per un'ora; la revisione della cache evita di riusare vecchi host. Se Pastebin non risponde o il vecchio host non si risolve via DNS, viene verificato l'indirizzo di recupero `https://www.animeunity.co`. Un redirect verso un host non riconducibile ad AnimeUnity non viene salvato.
- Il modulo stream AnimeUnity riconosce il formato del player dalla pagina embed (`window.masterPlaylist` o `window.streams`), indipendentemente dal suffisso del dominio VixCloud. StreamCenter riusa lo stesso modulo per i propri stream AnimeUnity.
- Se il resolver DNS del device/rete restituisce `NXDOMAIN` o blocca un dominio provider, la chiamata fallisce prima della risposta HTTP.
- In questo scenario e possibile vedere provider installato ma risultati vuoti, anche con moduli corretti.
- Su Android l'utente puo selezionare un resolver in `Impostazioni > Preferenze > Rete > DNS su HTTPS`.
- Il DoH integrato copre le richieste React Native/Axios e il player interno Android; WebView, cast, app esterne e iOS usano stack DNS separati.
- Mitigazioni alternative: DNS privato del dispositivo, app DNS dedicata o VPN.
- Questo comportamento puo colpire solo alcuni provider e non altri, nella stessa installazione.
- Dettagli tecnici e limiti: `docs/dns-over-https.md`.

## Come aggiungere provider personalizzati

- Devi pubblicare un tuo set di provider (manifest + moduli JS) in un repository GitHub accessibile pubblicamente.
- Dal Provider Manager, tab "Disponibili", usa il selettore sorgenti e aggiungi un autore GitHub o un URL `github.com`/`raw.githubusercontent.com`.
- L'app converte la sorgente in URL raw GitHub, scarica `manifest.json`, salva la sorgente solo se il manifest e valido e mantiene cache/update separati per autore.
