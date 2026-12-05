# Landing Sgrosso (page-sgrosso.php)

Cinque pagine su un template: `/roma/sgrosso-casa/` (generica, con tab) e quattro verticali per
ad group (`sgrosso-post-ristrutturazione`, `sgrosso-trasloco`, `sgrosso-fine-affitto`, `sgrosso-prima-pulizia`).
Decisioni, PRD e ticket nel vault: `clients/trovapulizie/projects/sito-web/adr/ADR-004-form-lead-nativo-nel-tema.md`,
`spec/SPEC-landing-sgrosso.md`, `spec/tickets/TICKET-37..50`. Contenuti e misure dal live React
(`front-end/src/pages/marketing/LandingSgrossoSopralluogo.tsx`); Figma `4364:6628` desktop, `4364:7087` mobile.

## File

| File | Ruolo |
|---|---|
| `page-sgrosso.php` | template (Template Name: Landing Sgrosso), legge i campi `sg_*`, compone gli `$args` delle parti nell'ordine del live |
| `inc/sgrosso-variants.php` | testi di default per variante (eyebrow, H1, title, description, H2 di sezione, prima FAQ, immagine hero, scenario) e `tp_sg_text()` |
| `header-landing.php` + `template-parts/head.php` | testata delle landing (promo bar, navbar senza menu, telefono, CTA con testo corto sotto soglia); `head.php` e' condiviso con `header.php` |
| `template-parts/lead-form.php` + `assets/js/lead-form.js` | form a un passo (nome, zona, metri quadri, cellulare), form atomico (solo guida prezzi) e form B2B, chiamate dirette all'API |
| `template-parts/trust-bar.php`, `comparison.php`, `scenario-tabs.php` (+ `scenario-tabs.js`), `steps-cards.php`, `cta-form.php` | sezioni proprie della landing |
| `template-parts/reviews-marquee.php` (`layout: grid`, `card: stars`), `faq-accordion.php`, `sticky-cta.php` (`variant: dual`, `data-watch`) | componenti della Home riusati con nuovi `$args` |
| `page-thank-you.php` + `assets/js/thank-you.js` | thank-you con due viste (callback con WhatsApp, vista di prima per il calcolatore), noindex e fuori sitemap |
| `inc/tracking.php` + `assets/js/tp-track.js` | iubenda, GTM, Clarity, helper dataLayer (tutto il tema) |
| `inc/seo.php` | title/description per variante, JSON-LD Service |

## Campi (scheda "Landing Sgrosso — Sezioni", prefisso `sg_`)

Variante, Testata, Hero, Form, Trust bar, Confrontiamo, Quando serve, Come funziona, Quanto costa, Recensioni e
FAQ, CTA finale (il coupon "-30 euro" e la sua banda sono stati tolti con TICKET-162: nessun campo li riporta). Regola unica: campo vuoto = default (della variante o del live), campo compilato vince.
Theme Options: Integrazioni (`tp_api_base`; `tp_here_key` non e' piu' usata dal form), Tracking (GTM, iubenda, Clarity).

## Form lead: contratto

Vedi SPEC §2 "Vincoli verificati" e `SPEC-form-sgrosso-un-campo` (ADR-004, TICKET-158; form a solo cellulare dalla
0.90.0 al 05/12, poi esteso; prima: `SPEC-landing-sgrosso-conversione-mobile`, form in tre passi dalla 0.66.0).

Dalla **0.92.0** (05/12, richiesta di Guido) il form chiede **Nome** (obbligatorio), **Zona o CAP** (obbligatorio, testo
libero, senza autofill), **Metri quadri** (facoltativo, 10-500) e **Cellulare** (prefisso +39 predefinito). Il tipo di
pulizia e' quello della landing, in un campo nascosto; sotto il pulsante "Richiamami gratis" c'e' la riga "Inviando
accetti l'informativa privacy" (nessuna casella, nessun consenso marketing). Niente email, indirizzo, foto. Al primo
invio valido:

1. `POST /api/leads` con `contactOnly:true`, `tipo:'b2c'`, `nome`, `telefono`, `zona`, `consentPrivacy:true`,
   `consentMarketing:false`, `honeypot`, `pageUrl`, UTM -> `{contattoId, token}`.
2. `POST /api/leads/:contattoId/opportunita` con `token`, `tipo:'b2c'`, `zona`, `superficieMq` (se compilato), `note`
   (etichetta del tipo + " · form un campo"; sulla guida prezzi anche gli extra del calcolatore), `datiPulizia
   {tipoPulizia, _step:1, _completo:false}`, `gclid`, `pageUrl` -> `{opportunitaId, token}`. Il precompilato del
   calcolatore (guida prezzi) riempie il campo metri quadri.

Non c'e' piu' il testo fisso "Da definire al telefono". [ATTENZIONE] Il conteggio delle conversioni Ads dal 05/12 non e'
confrontabile con quello del 04/12 (form a solo cellulare) ne' con lo storico.

Se la prima POST fallisce (rete, 5xx) il pulsante torna attivo e compare "Non siamo riusciti a inviare: riprova o
scrivici su WhatsApp o chiamaci al <fisso>", senza evento; un 400 mostra il messaggio del server. Se fallisce solo la
seconda il Contatto resta e si va comunque alla thank-you. Lo stato del form (contattoId) si conserva: un secondo invio
non duplica il Contatto. Al primo invio valido scatta una sola volta `preventivo_sgrosso_submitted {fase:'contatto'}`:
**e' la conversione Ads**. Non partono piu' gli eventi `preventivo_sgrosso_step` ne' `marketing_form_submit
{form:'dettagli'}`.

**Thank-you** (TICKET-159). `lead-form.js` scrive in `sessionStorage.tp_thankyou` `{fase:'contatto', landing, tipoPulizia,
tipoCasa}`; `thank-you.js` sceglie la vista. Vista **callback** (default, anche senza dati): "Ti richiamiamo entro 1 ora negli
orari di servizio" e il pulsante "Mandaci 2 foto e i m² su WhatsApp" verso `wa.me/<TP_CT_WHATSAPP>` con il testo "Ciao, ho
appena chiesto un preventivo per <tipo di pulizia>: ecco le foto e i metri quadri." (senza dati il testo e' generico);
al clic parte `marketing_click_whatsapp {landing, cta_position:'thank_you'}`. Nessun form di dettagli, nessun coupon,
nessun riepilogo, nessuna card account. Vista **legacy**, solo per chi arriva dal form atomico del calcolatore della guida prezzi (dati con
email): riepilogo (senza riga coupon), tre passi e card "Crea l'account".

Promesse di risposta: ogni "entro 1 ora" e seguito da "negli orari di servizio" (landing, thank-you, meta description della
thank-you). Le fasce promo di default sono "Sopralluogo gratuito · senza impegno" (desktop) e "Sopralluogo gratuito" (mobile).
I campi Carbon di testo (`sg_promo_*`, `ty_promo_*`, `ty_text`, `sg_hiw_steps`, `sg_cta_bullets`) se compilati con il vecchio testo
lo riportano: `tools/qa-no-coupon.js` lo segnala sulla pagina vera.

Valori delle opzioni e chiavi di `datiPulizia` sono quelli esatti del backend (`typecast:false`): non rinominarli.
Honeypot `website` compilato = risposta ok senza record (usato dai test). CORS: l'allowlist del backend accetta
`www.trovapulizie.it` e `staging.trovapulizie.it`, non lo slot Hostinger.

Calcolatore: **rimosso dalle landing Sgrosso il 03/12** (richiesta di Guido, tema 0.91.0), insieme ai campi Carbon `sg_calc_*`, alle
ancore `#quanto-costa` e `#prezzi` e al default `calc_h2`. Resta solo sulla guida prezzi (`page-guida-prezzi.php`), che usa
`template-parts/sgrosso-estimator.php`, `sgrosso-estimator.js` e il precompilato `window.tpLeadFormPrefill`. I pulsanti
"Richiamami gratis" (testata desktop, Confrontiamo, Quando serve) portano a `#form`; le schede di confronto non sono
cliccabili; la stelle della hero portano a `#recensioni`. Ancora alias per i sitelink Ads: `#cosa-include` (dentro
`#quando-serve`); `#prezzi` non esiste piu' sulle landing (la pagina si apre in cima). La CTA "Sopralluogo gratuito" della testata
mobile, con il form gia' in vista, porta il focus al cellulare (`data-form-focus`, classe `.is-attention`).

Eventi dataLayer, identici alla SPA: `preventivo_sgrosso_submitted` (con `fase:'contatto'`), `marketing_form_submit {form:'calcolatore'}` (solo guida prezzi),
`marketing_click_to_call/whatsapp/to_form`, `marketing_cta_click`, `marketing_thankyou_create_account_click` (solo vista legacy). Il parametro
di posizione e' `cta_position`, mai `source`. 

## Formula lato PHP

La stessa formula del calcolatore e' in `inc/prezzi.php` (`tp_sgrosso_stima()`, coefficienti di default in `tp_sgrosso_coef()`):
`template-parts/sgrosso-estimator.php` (solo guida prezzi) la usa per i default e per la stima iniziale, la guida prezzi
(`docs/guida-prezzi.md`) per la tabella. Cambiare la formula in `sgrosso-estimator.js` richiede di cambiarla anche li.

## Colori (dal 05/12, 0.94.0)

La landing porta i colori della Home v2 (scelta di Guido, 05/12): verde `#37B299` per bottoni, indicatori e bordi,
testo verde su chiaro `#007A5C`, nero dei titoli `#0F1F1B`, promo bar `#007A5C`. Solo token, sotto `body.tp-sgrosso`
(classe aggiunta da `inc/home-v2.php` per il template `page-sgrosso.php`, blocco in fondo a `style.css`): le altre pagine
restano su `#00C896`. Il testo dei bottoni verdi resta bianco (eccezione di brand, 20/11). Non cambiati: struttura di
testata, hero e titoli (il livello "struttura" dell'allineamento alla home richiede un mockup in Figma). Restano a
`rgba(0,200,150)` il lampo del form e due aloni sullo sfondo.

## Altri cambi del 05/12

Trust bar su una riga da 1024 px (`trust-bar.php` con `one_row`), due righe da due sotto; sotto i 1024 px il form sale
sotto il sottotitolo e punti e stelle vanno sotto il form (solo CSS, `order`); icona del telefono in testata; una sola
formula "Richiamami gratis" per le CTA verso il form; polpo tolto da tutto il tema (CTA finale delle landing e della guida
prezzi, blog, `cta-final.php` senza immagine di default). Audit completo: vault
`clients/trovapulizie/projects/sito-web/web-design/audit-ux-sgrosso-casa-2026-12-05.md`.

## QA

`tools/qa-mobile.js` (6 larghezze, riconosce le landing), `tools/qa-sgrosso.js` (form con nome, zona, mq e cellulare, API simulata via Fetch), `tools/qa-sgrosso-cta.js` (collegamenti interni, assenza del calcolatore, ancore),
`tools/qa-lead-contract.js` (rotte vere sullo staging API; `--real <email>` crea record da archiviare),
`tools/qa-tracking.js`, `tools/qa-seo.py`, `tools/qa-fullpage.js`. Dettagli in `tools/README.md`.

## Limiti noti

- La cache LiteSpeed tiene i 404 per un'ora: un URL chiesto prima che la pagina esista resta 404 anche dopo il purge.
- Recensioni e foto prima/dopo sono segnaposto (fittizie/generate): da sostituire prima del cutover.
- Il prefill `?email=` sul signup dell'app richiede una modifica lato portale.
