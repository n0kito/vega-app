# Database incrementale dei metadati (Android)

Vega salva in `vega-metadata.db` (Expo SQLite) i risultati già ottenuti per AnimeUnity e StreamingUnity: sezioni della home, URL dei poster risolti, schede Info, metadati arricchiti, hero ed episodi con titoli, descrizioni e miniature. StreamCenter può riutilizzare le schede e gli episodi salvati dai due provider di origine; i link di riproduzione specifici di StreamCenter vengono ricostruiti al momento dell'uso. La cache precedente MMKV rimane leggibile per gli aggiornamenti da versioni precedenti.

Il calendario apre il giorno corrente quando è disponibile e permette di cambiare
giorno dalla barra orizzontale. AnimeUnity e StreamCenter mostrano gli orari
forniti da CX nel fuso italiano, con appuntamenti SUB e ITA distinti e una voce
**Senza data** per le uscite indeterminate. Le prossime uscite sono blu, gli episodi
confermati disponibili sono verdi e quelli segnalati in ritardo sono ambra.
Per le uscite in pausa il calendario attenua il poster e mostra la data di fine
pausa, quando disponibile, separata dall'orario previsto dell'episodio.
Il calendario con questi metadati aggiorna gli stati ogni minuto finché la
schermata è attiva e l'app è in primo piano. I calendari precedenti continuano
a funzionare con i soli giorni della settimana.

I record non hanno una scadenza che li cancella. Fa eccezione l'uso dei poster preferiti delle card: un URL salvato viene riutilizzato solo entro 24 ore e con la stessa versione e revisione del provider. La UI mostra immediatamente gli altri dati salvati; una verifica leggera del catalogo o dell'inventario, quando dovuta, determina se aggiornare soltanto le parti cambiate. Gli episodi già noti conservano i metadati arricchiti e soltanto quelli nuovi passano nella catena di arricchimento. Una singola risposta incompleta non cancella episodi: la rimozione richiede due inventari completi concordi. Se la verifica fallisce, rimangono visibili i dati salvati e la riproduzione non viene bloccata.

Quando cambia la versione del provider installato, la successiva apertura aggiorna integralmente la scheda o la stagione salvata una sola volta, per recepire eventuali cambiamenti nelle regole del provider. La versione di origine viene conservata anche nei record condivisi con StreamCenter.

Per StreamingUnity e le sue stagioni in StreamCenter, ogni lista salva anche la revisione del catalogo verificato usato per generarla. Quando il provider attiva una revisione diversa, Vega rilegge i dettagli della stagione visibile anche se gli ID degli episodi sono identici. Le stagioni già salvate senza revisione vengono aggiornate alla prima apertura con un catalogo attivo. Durante l'aggiornamento restano visibili i dati salvati e un controllo dello stesso catalogo non avvia una nuova lettura.

Nella stessa apertura di Info, una richiesta di sincronizzazione del catalogo identica a una gia in corso o completata viene evitata finche i record degli episodi restano validi. Cambi di provider, stagione, episodi, versione del provider o aggiornamenti espliciti richiedono una nuova sincronizzazione. Una scansione incompleta o fallita non viene considerata valida. Il catalogo salvato continua a contenere tutte le stagioni disponibili: non vengono salvati cataloghi parziali limitati alle stagioni visibili.

Per AnimeUnity, `Terminato` e `Droppato` non prevedono verifiche periodiche degli episodi: restano l'aggiornamento manuale e la verifica prima della riproduzione. `In corso` e `In uscita` vengono verificati non più spesso di ogni 4 ore. Per StreamingUnity, serie `ended`/`canceled` sono verificate ogni 7 giorni, le altre serie ogni 6 ore; film disponibili ogni 24 ore, film in arrivo ogni 6 ore. Anche StreamCenter verifica la scheda e la stagione prima della riproduzione. L'attesa e limitata a 1,2 secondi: se il controllo termina in tempo, il player riceve le puntate e le stagioni aggiornate conservando l'episodio selezionato; se tarda o fallisce usa i dati gia disponibili. La home mantiene i propri intervalli di aggiornamento, soprattutto per le sezioni più dinamiche. L'utente può sempre usare l'aggiornamento manuale. Il comando **Svuota cache** elimina le cache temporanee, ma conserva il database dei metadati e la cronologia di visione.

Il database conserva soltanto URL delle immagini, non i file: il caricamento e la cache fisica delle immagini rimangono gestiti dal componente immagini. Se lo sfondo della scheda Info non si carica e finiscono i candidati, Vega tenta una sola nuova lettura dal provider. Per i loghi di Info e Hero, prova prima gli URL alternativi già noti; su AnimeUnity richiede al provider un altro logo soltanto dopo un errore reale dell'immagine. StreamingUnity conserva la riparazione tramite nuova lettura della scheda Info. Un'alternativa caricata con successo viene ricordata e mostrata subito alle aperture successive; il logo preferito viene riprovato dopo 24 ore, senza cancellare il database. Le priorità linguistiche e dei poster non cambiano. Non esiste ancora alcun task Android eseguito ad app chiusa; il precaricamento pianificato è una fase successiva.

Le funzioni `getContentInventory` e `getEpisodeInventory` sono opzionali nel contratto provider. Provider meno recenti o di altro tipo continuano a usare il percorso completo esistente. Se SQLite non è disponibile, Vega usa la cache precedente e continua a funzionare.
