# Barra di navigazione Android

I pannelli e i menu di Vega aperti in una finestra modale usano `VegaModal` per estendere lo sfondo sotto la barra di navigazione Android. Il modulo nativo rende trasparente la barra della finestra e mantiene chiari i pulsanti di sistema e l’indicatore dei gesti. Quando la finestra si chiude, Android torna a mostrare la finestra sottostante con la sua barra.

I pannelli della selezione provider, delle impostazioni provider, dei filtri archivio e delle azioni su titoli ed episodi estendono il proprio sfondo fino al bordo. I dialoghi a schermo intero dei dettagli e delle stagioni mostrano il fondo nero. I menu flottanti e i dialoghi centrati mostrano la superficie visibile sotto la barra, compreso l’eventuale oscuramento. I contenuti interattivi dei pannelli rispettano gli inset della finestra.

Le tendine delle impostazioni e dei filtri usano la stessa finestra tramite la patch a `react-native-element-dropdown`. Quando si aggiorna la dipendenza, verificare la posizione e la chiusura delle tendine, anche quando restano aperte sopra un altro pannello. Per provare la modifica nativa serve ricompilare l’app Android. La verifica può essere fatta con navigazione a tre pulsanti e con gesti, aprendo anche la tastiera da Aggiungi sorgente.
