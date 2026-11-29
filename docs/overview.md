# Panoramica

Vega e una app Android e iOS per lo streaming di contenuti multimediali. La UI e costruita con React Native + Expo (SDK 54) e integra un sistema di provider esterni caricati dinamicamente. Il web non e supportato.

## Obiettivo principale

- Consentire all'utente di cercare contenuti, consultarne i dettagli e riprodurli.
- Supportare watchlist, cronologia, download e riproduzione con player interno/esterno.

## Flussi principali utente

1. Home

- Visualizza contenuti in base al provider attivo.
- Slider per categorie e hero in evidenza.
- Le card per episodi recenti e calendario mostrano il badge "Ep. X" quando disponibile.
- Le card con titoli AnimeUnity che includono "(ITA)" mostrano un badge "ITA" in alto a sinistra sul poster.
- I titoli nelle card di home/ricerca/lista possono andare su due righe con ellissi finale per ridurre il taglio aggressivo.
- La vista "more" del calendario usa una griglia con sezioni per giorno.
- La vista "more" del calendario include anche la sezione "Undetermined".
- L'hero usa una cache giornaliera (24 ore) per provider; il refresh manuale della home non invalida la selezione, che cambia solo a scadenza o se l'immagine hero risulta non valida.
- Hero e Info usano l’artwork restituito dal provider e i suoi candidati di fallback. Vega non interroga Cinemeta automaticamente. I logo SVG remoti vengono renderizzati tramite `react-native-svg`.
- La home usa cache e refresh per categoria (chiave provider+filter): all'avvio vengono richieste solo le categorie stale, e una categoria con dati invariati non forza l'aggiornamento delle altre.
- Una risposta vuota valida aggiorna normalmente la categoria. Se il provider segnala un errore, la Home mantiene le card gia salvate, non registra una lista vuota come risultato riuscito e lascia attivi i tentativi di React Query; anche una risposta di tipo non valido viene trattata come errore.
- Il refresh automatico della home e progressivo per sezione (non globale): all'avvio (e al cambio provider) le categorie stale vengono richieste a batch fino a 4 in parallelo, con priorita alle sezioni archivio/catalogo completo; inoltre lo stale-check viene triggerato su focus Home, resume app e con polling leggero ogni 1 ora solo quando Home e attiva.
- La lista verticale della Home e virtualizzata (FlatList): vengono montate principalmente le sezioni visibili e quelle vicine, riducendo memoria e lavoro sul thread JS rispetto a una ScrollView unica.
- Ogni slider in home gestisce loading/error in modo indipendente; un refresh di una sezione non blocca le altre gia mostrate.
- I dati delle sezioni Home senza cambiamenti visibili mantengono la stessa identita React, inclusa la lista vuota delle card. Cosi gli aggiornamenti di caricamento o errore di una sezione non ridisegnano gli slider invariati; intervalli di refresh, cache per provider e filtro, aggiornamento manuale e contenuti mostrati restano invariati.
- L'apertura swipe del drawer provider in Home usa un edge-handle dedicato sul bordo sinistro (16px) con gesture custom; il drawer nativo non ascolta piu l'apertura globale quando e chiuso. Durante i drag orizzontali degli slider il drawer resta temporaneamente bloccato e viene riabilitato con un piccolo delay.

2. Ricerca

- Ricerca per titolo o filtro.
- La schermata Search usa OMDb per suggerimenti rapidi e salva la cronologia locale.
- Risultati raggruppati per provider.
- La ricerca globale usa cache LRU (max 10 query): resta valida mentre la tab Search e attiva, poi scade dopo 10 minuti dall'uscita.
- La cache della ricerca globale include un fingerprint dei provider installati (value/version/lastUpdated) e una TTL interna: se cambiano provider o versione, la stessa query viene ricalcolata evitando risultati parziali.

3. Dettaglio contenuto (Info)

- Metadati, poster, trama e accesso alle sorgenti/episodi.
- Supporta vista Episodi e vista Correlati.
- Include controlli di chiusura e ritorno al contenuto precedente.
- Il comando "Open in Web" usa GeckoView su Android (con bridge WebExtensionController built-in) e mantiene `react-native-webview` su iOS.
- Su Android, GeckoView prova a installare automaticamente l'estensione `AdGuard AdBlocker` (`adguardadblocker@adguard.com`) al primo avvio runtime; in caso di errore l'apertura Webview continua senza bloccare la UI.
- Nello screen Webview Android e disponibile un pulsante AdBlock nella barra superiore per aprire un pannello rapido con toggle enable/disable e retry installazione.
- In Webview la rotazione non viene forzata dall'app: segue lo stato di auto-rotazione del device.
- In Webview la tabbar inferiore dell'app viene nascosta per evitare overlay durante fullscreen video del sito provider.
- Mostra il pulsante "Riprendi"; se non esiste riproduzione salvata mostra "Riproduci Ep. 1 00:00".
- La lista episodi mostra una barra di avanzamento per gli episodi gia iniziati.
- Il pulsante "Riprendi/Riproduci" cambia automaticamente pagina quando il provider usa range di episodi (es. AnimeUnity).
- Se il provider fornisce rating e generi, vengono mostrati; per AnimeUnity i generi compaiono sotto "Studio".
- Se manca l'imdbId ma il provider espone malId/anilistId (es. AnimeUnity), la UI prova a recuperare metadata esterni da AniList/Jikan.
- Per AnimeUnity la sinossi in Info usa sempre quella del provider, anche se sono presenti metadata esterni.
- Per AnimeUnity con malId/anilistId, i dettagli del provider in Info sono limitati a sinossi, stato e studio; generi/cast/anno/durata/rating usano i metadata esterni quando disponibili, con fallback al provider se mancanti.
- Per AnimeUnity il titolo mostrato in app usa sempre quello del provider.
- In Info, per AnimeUnity doppiati, viene mostrata la dicitura "Doppiato in italiano" sotto il titolo usando info.extra.flags.dub.

4. Player

- Riproduzione video con supporto a qualita, sottotitoli, controlli.
- L'elenco episodi si apre dal pulsante laterale del player come drawer animato, mostra thumbnail/sinossi quando fornite dal provider e conserva il caricamento on-demand delle stagioni.
- La pressione prolungata sull'area video abilita temporaneamente la velocita 2x solo se la relativa preferenza e attiva; usa un riconoscitore dedicato, indipendente dalla preferenza per gli swipe verticali, e al rilascio ripristina la velocita precedente.
- Tap, doppio tap, pressione prolungata, pan verticale e pinch sono gestiti da un'unica superficie gesture estesa sull'intera area video, evitando elaborazioni duplicate con il contenitore del player.
- Durante il trascinamento, la seekbar mostra soltanto il timestamp di destinazione: non genera thumbnail e non effettua richieste o decodifiche aggiuntive sullo stream.
- La seekbar evidenzia gli intervalli AniSkip, supporta lo snap alla posizione iniziale del trascinamento con feedback aptico e il player supporta pinch-to-zoom.
- Il pulsante "Next" appare quando mancano circa 90 secondi alla fine e passa al prossimo episodio; se esiste una stagione successiva apre il primo episodio.
- Per AnimeUnity, il pulsante "Skip Intro" appare quando AniSkip fornisce un intervallo OP/mixed-op e permette di saltare l'intro. I pulsanti che saltano a un altro punto del video mantengono la visibilita corrente dei controlli del player: se erano nascosti, il salto non li mostra.
- Su Android, gli stream torrent attendono il primo pezzo video prima di avviare il player. Durante l'attesa mostrano stato e velocita del download; il controllo di avvio tiene conto dei byte scaricati e ha un limite massimo, mentre gli errori temporanei del server torrent locale vengono ritentati prima di passare a un'altra sorgente. I magnet senza tracker ricevono tracker pubblici di fallback per recuperare i metadati.
- Su Android e disponibile l'apertura in player esterno (es. VLC).
- Il player integra DRM opzionale fornito dai provider: Widevine, PlayReady e ClearKey su Android, con percorso FairPlay separato per iOS. Contratto, compatibilita e limiti sono descritti in [DRM nel player](player-drm.md).
- Su Android e disponibile il cast nativo Google Cast (default) dal player e dalla selezione server.
- Il cast nativo usa una queue episodi (quando disponibile) e prova a mantenere il tracking progresso su cronologia/cache anche durante la riproduzione remota.
- E disponibile anche `Vega Cast (LAN/Web)`: l'app genera una sessione web con codice pairing (one-time) per il receiver (`vega-cast-receiver`) utilizzabile da browser TV/PC sulla stessa rete.
- In modalita Vega Cast, il controllo principale avviene lato receiver/telecomando TV (play/pause/seek/next/prev).
- In modalita Vega Cast con pairing API attivo, il receiver sincronizza episodio/minutaggio verso l'app (watch history/progress).
- In modalita Vega Cast, quando disponibili `malId` ed episodio, il receiver espone anche `Skip Intro` (AniSkip).
- E mantenuto anche Web Video Caster (WVC) come alternativa selezionabile in Preferenze -> Player -> Cast Provider.
- Se il cast nativo non parte, l'app chiede conferma prima di aprire WVC come fallback.
- Per usare WVC, l'app Web Video Caster deve essere installata sul telefono. In caso contrario l'app prova ad aprire lo store.
- L'app resta in verticale fuori dal player; il player blocca l'orizzontale.

5. Watchlist e Cronologia

- Salva e consulta elementi preferiti e gia visti.
- La sezione Continue Watching mostra il badge episodio quando disponibile, fino a 30 elementi unici recenti. I film con progresso almeno al 95% vengono esclusi prima di applicare il limite. Una serie esce dalla sezione solo quando il catalogo di tutte le stagioni disponibili e completo e ogni episodio raggiunge il 95% (anche tramite "Segna come visto"). Un catalogo incompleto mantiene la serie visibile. I titoli completati restano in WatchHistory. I contenuti precedenti privi del tipo salvato rimangono visibili per evitare di nascondere serie per errore.
- Per le serie, il badge e la barra di Continue Watching indicano l'episodio da avviare: quello interrotto sotto il 95%, altrimenti il successivo disponibile. Il controllo in Home interroga il provider per un massimo di 12 serie per visita, rispettando intervalli di 4 ore per AnimeUnity in corso, 6 ore per StreamingUnity in corso e 24 ore per serie terminate o provider senza intervallo finito. Il confronto leggero dell'inventario avvia il recupero completo solo quando cambia il catalogo o manca un catalogo affidabile. Se arriva una nuova stagione dopo il completamento, la serie torna in testa con il badge "Nuovi episodi", progresso iniziale a zero e apertura della stagione/episodio nuovo; una riproduzione successiva di un altro titolo puo superarla nell'ordine. L'ordinamento usa l'evento piu recente tra riproduzione e rilevamento di nuovi episodi. Il badge scompare quando si avvia o si segna come visto un episodio nuovo. I controlli falliti vengono ritentati dopo un'ora. Questa ricerca avviene mentre Home e attiva, non in background a dispositivo/app chiusi; l'elenco WatchHistory conserva il proprio ordine e contenuto.
- Riprendere un contenuto gia presente nella cronologia lo riporta in cima all'ordine recente. "Segna come visto" mostra subito la barra completa dell'episodio e conserva il segno manuale anche dopo "Svuota cache"; "Segna come non visto" lo annulla.
- In Home, Continue Watching espone il comando "Altro" che apre una schermata dedicata con tutti i titoli idonei. Rimuovere un titolo da qui o dalla riga Home lo nasconde fino alla prossima riproduzione senza cancellarlo dalla WatchHistory o perdere i progressi.
- In WatchHistory, "Seleziona" (o la pressione prolungata su una card) permette di eliminare piu titoli insieme dopo una conferma. Solo i titoli selezionati vengono rimossi anche da Continue Watching, con i relativi progressi e segni manuali; "Cancella" in WatchHistory e "Svuota cronologia" nelle Impostazioni richiedono conferma e svuotano tutta la cronologia e i progressi.
- Per i provider animeunity, streamingunity/streamingcommunity e altadefinizionez il titolo mostrato segue la sorgente provider (coerente con le altre sezioni).
- WatchHistory e Continue Watching applicano una migrazione dei titoli gia salvati per riallinearli alle card provider, e mantengono il riallineamento anche per i nuovi elementi.
- La pulizia della cronologia rimuove anche i progressi salvati.
- La rimozione di un titolo dalla cronologia azzera anche i progressi episodio.

6. Download

- Download locale con stato e gestione file.
- Per AnimeUnity il download in-app usa solo il server "AnimeUnity Download"; i server HLS non supportati vengono esclusi.
- Nella lista episodi di una serie (da Downloads) e possibile selezionare ed eliminare singoli episodi.

## Estensioni/Provider

- I provider sono moduli JS remoti che forniscono catalogo, metadata e stream.
- Il sistema supporta aggiornamenti automatici e installazione/rimozione.
- Per AnimeUnity, se un'immagine fallisce il caricamento in lista, viene cercato il poster dai metadata.
- Alcuni provider (es. AnimeUnity) usano una lista Pastebin per risolvere il base URL; i fallback restano nel provider.

## Persistenza dati

- Impostazioni utente, watchlist, cronologia e download vengono salvati in storage locale MMKV.

## Sottotitoli online

- Il player cerca i sottotitoli tramite la REST API moderna di OpenSubtitles.com.
- La chiave API personale si configura in `Impostazioni > Preferenze sottotitoli` ed e salvata nello storage MMKV cifrato dell'app.
- La ricerca supporta titolo o ID IMDb, lingua, stagione ed episodio; il link temporaneo del file viene richiesto solo quando l'utente seleziona un risultato.

## Lingua e localizzazione (i18n)

- Lingue supportate: inglese e italiano (selezione in Preferenze).
- Al primo avvio, la lingua predefinita e italiano.
- Le stringhe UI usano `react-i18next` con chiavi in `src/i18n/en.json` e `src/i18n/it.json`.
- Per nuove funzionalita, aggiungere la chiave in entrambi i file e usare `t(...)` nei componenti o `i18n.t(...)` nei servizi.
