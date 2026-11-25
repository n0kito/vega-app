# Configurazione

## Expo

File: app.config.js

- newArchEnabled: false (disabilitato per stabilita).
- android.package: com.vega
- plugins: custom Android (android-native-config, with-android-notification-icons, with-android-release-gradle, with-android-signing, with-android-okhttp), react-native-video, react-native-edge-to-edge, react-native-bootsplash, expo-build-properties, expo-dev-client.
- firebase: @react-native-firebase/app e crashlytics sono opzionali. In Gradle i plugin Firebase sono commentati per default; per abilitarli serve decommentare i classpath in `android/build.gradle`, gli apply plugin in `android/app/build.gradle` e aggiungere i file `google-services.json`/`GoogleService-Info.plist`.
- android: minSdkVersion 24, edgeToEdgeEnabled true, supportsPictureInPicture true, launchMode singleTask, queries per http/https/vlc.

## OMDb fallback per i suggerimenti

- IMDb e la sorgente primaria e non richiede configurazione.
- OMDb viene interrogato solo quando IMDb non restituisce suggerimenti e solo se `EXPO_PUBLIC_OMDB_API_KEY` e valorizzata durante l'avvio/build Expo.
- Una chiave OMDb gratuita e soggetta al limite del relativo account. Essendo inclusa nel bundle mobile, deve essere considerata pubblica e non va riutilizzata come segreto per servizi privilegiati.

## Cast (Android)

### Cast nativo Google Cast (default)

- Dipendenza: `react-native-google-cast`.
- Inizializzazione Android:
  - `AndroidManifest.xml`: metadata cast options provider + receiver app id.
  - `MainActivity.kt`: `RNGCCastContext.getSharedInstance(this)` in `onCreate`.
- Receiver App ID configurato via placeholder Gradle:
  - variabile ambiente build: `VEGA_CAST_RECEIVER_APP_ID`
  - fallback: `CC1AD845`
- In `app.config.js` sono esposti anche:
  - `extra.castReceiverAppId`
  - `extra.castReceiverWebUrl`
  - `extra.castPairApiBaseUrl`

### Cast Web Video Caster (fallback/alternativa)

- Android: integrazione via `Intent ACTION_VIEW` con package `com.instantbits.cast.webvideo`.
- iOS: integrazione via URL scheme `wvc-x-callback://open?...`.
- Supporta passaggio URL stream, headers HTTP e sottotitoli (quando disponibili).
- Se WVC non e installata, l'app tenta apertura store (market/play store URL).

### Vega Cast (LAN/Web)

- Provider cast aggiuntivo che genera una sessione web per receiver browser TV/PC.
- Base URL receiver letto da:
  - `extra.castReceiverWebUrl` (in `app.config.js`)
  - variabile ambiente `EXPO_PUBLIC_CAST_RECEIVER_WEB_URL`
  - fallback: `https://nokitomo.github.io/vega-cast-receiver/`
- Base URL API pairing letto da:
  - `extra.castPairApiBaseUrl` (in `app.config.js`)
  - variabile ambiente `EXPO_PUBLIC_CAST_PAIR_API_BASE_URL`
- Con API pairing configurata, l'app crea un codice breve one-time (TTL) e il receiver recupera la sessione tramite Vercel Function.
- Con pairing API attivo, il receiver invia progress episodico/minutaggio agli endpoint progress (`/api/session/progress/*`) per sync lato app.
- In fallback (API non configurata/non raggiungibile), l'app usa il link sessione diretto in query.
- La sessione include stream URL, headers e sottotitoli; la queue non e limitata dalla lunghezza URL quando il pairing API e attivo.
- Per contenuti anime con `malId` disponibile, il receiver puo mostrare `Skip Intro` via AniSkip.
- Il receiver puo funzionare in modalita standalone (browser TV/PC) con telecomando (play/pause/seek/next/prev).
- Backend richiesto per pairing professionale: Vercel Function + KV (serverless, senza VPS h24).

### Scelta provider cast

- Impostazione utente: `Preferences -> Player -> Cast Provider`.
- Valori supportati:
  - `native` (default)
  - `vega`
  - `wvc`

## Player: timestamp e filler

- `Preferences -> Player -> Skip timestamps` abilita i pulsanti di skip; il valore predefinito e attivo.
- `Preferences -> Player -> Filler episodes` abilita un badge `Filler` ad alto contrasto nella lista episodi; il valore predefinito e disattivato.
- I servizi di timestamp e il database filler non richiedono chiavi configurate nell'app.
- AnimeSkip richiede un account personale configurabile da `Settings -> Account`; senza login il relativo resolver viene ignorato.
- In `Settings -> Account` ogni servizio e inizialmente compatto; toccando la riga AnimeSkip si aprono stato, login o logout e collegamento per creare un account.
- All'apertura di uno stream il player preferisce l'audio italiano, poi inglese e infine la prima traccia disponibile. Attiva automaticamente solo sottotitoli italiani marcati `forced`; in loro assenza i sottotitoli partono disabilitati.

## Signing release

- La build Android legge prima `android/signing.local.properties` e, solo come fallback, le variabili d'ambiente legacy (`MYAPP_UPLOAD_*`).
- Esempio pronto: `android/signing.local.properties.example`.
- Chiavi supportate nel file locale:
  - `storeFile` (path assoluto del keystore `.jks`)
  - `storePassword`
  - `keyAlias`
  - `keyPassword`
  - `useReleaseSigningForDebug` (`true`/`false`)
- Con `useReleaseSigningForDebug=true`, anche `debug` usa la stessa chiave della `release` nei build locali.

## GitHub Nightly (Android)

- Workflow: `.github/workflows/main.yml`
- Il job Android usa `environment: nightly`.
- La nightly pubblica una release GitHub `prerelease: true`.
- Firma in CI:
  - decodifica il keystore dal secret base64 in `android/ci-release.jks`
  - genera `android/signing.local.properties` al volo
  - esegue `./gradlew :app:assembleRelease --no-daemon --max-workers=2 -x lintVitalRelease`
  - usa `GRADLE_OPTS` con heap/metaspace aumentati per ridurre errori OOM (`Metaspace`) su runner GitHub
  - pulisce i file di signing a fine job
- Secrets richiesti (consigliato in `Environment secrets` dell'environment `nightly`):
  - `ANDROID_KEYSTORE_BASE64`
  - `ANDROID_KEYSTORE_PASSWORD`
  - `ANDROID_KEY_ALIAS`
  - `ANDROID_KEY_PASSWORD`
- In alternativa puoi metterli nei `Repository Secrets`.
- Compatibilita temporanea:
  - se i secret sopra non sono presenti, la pipeline prova i nomi legacy:
    - `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`
- La pipeline valida keystore/alias/password prima della build e fallisce subito con errore chiaro se i secret non sono corretti.

## GitHub Stable Release (Android, manuale)

- Workflow: `.github/workflows/android-release.yml`
- Il controllo aggiornamenti in app legge le release stabili di `nokitom0/vega-app`. Le build precedenti al cambio di URL possono installare manualmente il primo APK firmato dalla nuova pagina Releases.
- Trigger: `workflow_dispatch` da GitHub Actions.
- Input richiesti:
  - `ref`: branch/ref da buildare (default `main`)
  - `version`: semver `x.y.z` (es. `3.3.4`)
  - `release_notes`: testo release opzionale (visibile nella pagina release e nell'avviso update in app)
    - supporta caratteri speciali (es. virgolette) e `\n` per andare a capo
- Vincoli di sicurezza:
  - la pipeline fallisce se `version` non coincide con:
    - `android/app/build.gradle` (`versionName`)
    - `app.config.js` (`expo.version`)
    - `package.json` (`version`)
  - la pipeline fallisce se il tag `v<version>` esiste gia su origin.
- Output release:
  - tag: `v<version>`
  - nome release: `<version>`
  - APK allegati:
    - `Vega-universal-v<version>.apk`
    - `Vega-armeabi-v7a-v<version>.apk`
    - `Vega-arm64-v8a-v<version>.apk`
  - in app (Android) il download update seleziona l'APK in base alle ABI del device, con fallback sicuro su `universal`

## Metro

File: metro.config.js

- usa expo/metro-config
- integra NativeWind via withNativeWind con input `src/global.css`.

## Babel

File: babel.config.js

- plugin nativewind/babel
- react-native-reanimated/plugin

## Tailwind / NativeWind

- tailwind.config.js: content su src/\*\*
- nativewind: plugin babel
- patch-package: patches/@dr.pogodin+react-native-fs+2.34.0.patch

## Typescript

- tsconfig.json definisce target e path.

## Localizzazione (i18n)

- Configurazione in `src/i18n/index.ts` con i18next + react-i18next.
- Lingue supportate: en, it. Risorse in `src/i18n/en.json` e `src/i18n/it.json`.
