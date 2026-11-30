# Barra di navigazione Android

I pannelli e i menu di Vega aperti in una finestra modale usano `VegaModal` per estendere lo sfondo sotto la barra di navigazione Android. Il modulo nativo rende trasparente la barra della finestra e mantiene chiari i pulsanti di sistema e l’indicatore dei gesti. Quando la finestra si chiude, Android torna a mostrare la finestra sottostante con la sua barra.

I pannelli della selezione provider, delle impostazioni provider, dei filtri archivio e delle azioni su titoli ed episodi estendono il proprio sfondo fino al bordo. I dialoghi a schermo intero dei dettagli e delle stagioni mostrano il fondo nero. I menu flottanti e i dialoghi centrati mostrano la superficie visibile sotto la barra, compreso l’eventuale oscuramento. I contenuti interattivi dei pannelli rispettano gli inset della finestra.

Il selettore dei server per i download di film ed episodi usa la stessa finestra sia con un tocco sia con una pressione prolungata. Lo sfondo del pannello si estende sotto la barra Android e l’area scorrevole termina sopra i controlli di sistema, anche durante il caricamento. Indietro chiude il pannello e ripristina la barra della schermata Info.

Preferenze, sorgenti provider e azioni di Info disegnano i menu nella finestra della schermata tramite `VegaMenuHost`. I pannelli Filtri Archivio e Impostazioni provider hanno un proprio contenitore nella finestra modale. In questi pannelli il tasto Indietro chiude prima il menu aperto. Il menu usa la posizione misurata al momento del tocco, si apre sul lato con spazio sufficiente e limita l’altezza per mantenere raggiungibili barra e pulsanti del pannello. Gli spostamenti della schermata e i cambi di tastiera o di dimensioni annullano una misura in corso.

I pulsanti e le voci dei menu usano stili statici compatibili con NativeWind e un’altezza minima di 48 dp. Ogni voce è premibile per tutta la sua larghezza, con un’area separata per le eventuali azioni aggiuntive. La selezione è indicata da una spunta e da uno sfondo leggero. Le liste lunghe scorrono e portano in vista la voce selezionata quando è fuori dall’area visibile.

Per il collaudo visivo conviene registrare il primo fotogramma e la chiusura dei menu con i tre pulsanti e con i gesti. Ripetere dopo uno scorrimento, vicino al fondo della schermata e con la tastiera di un modulo aperta. Per le sorgenti, provare anche la rimozione di una voce non selezionata e verificare che il pulsante di rimozione apra la conferma senza cambiare la fonte attiva.

### Collaudo integrato su Android

Sul dev client di `Medium_Phone_API_35`, controllare questi percorsi insieme.

- In Provider, aggiungere una sorgente di prova con la tastiera aperta e passare fra due sorgenti. Il pulsante chiuso mostra il nome attivo. Le righe del menu aperto mostrano gli URL. Annullare la rimozione della sorgente inattiva, poi confermarla e verificare la sorgente rimasta attiva.
- Con testo al 130% e navigazione a gesti, aprire Lingua e DNS in Preferenze. In Archivio, scorrere la lista degli anni, scegliere una voce dal bordo della riga e riaprire il menu. Indietro chiude il menu e lascia raggiungibile il pulsante Applica.
- In Info, aprire le azioni e «Altri dettagli», seguire una scheda in Correlati e tornare al titolo iniziale. Aprire Download su un film con i tre pulsanti e su un episodio con i gesti. Verificare lo sfondo del pannello durante il caricamento, la posizione del contenuto sopra i controlli di sistema e il ripristino della barra alla chiusura.
