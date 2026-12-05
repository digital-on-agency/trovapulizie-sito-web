// QA del form lead sgrosso a un campo in headless con API simulata (TICKET-40/50, riscritto per il form a un solo
// cellulare da SPEC-form-sgrosso-un-campo, TICKET-158..160):
//   node tools/qa-sgrosso.js <chrome-bin> <url> [larghezza=390] [cartella-screenshot]
// Intercetta via CDP (Fetch) ogni chiamata a */api/leads* e risponde come il backend (201 con id e token): nessun lead
// reale, nessun CORS. Il comportamento dell'API simulata si cambia per scenario (`mode`): ok, fail1 (500 sul primo
// POST), bad400 (400 con messaggio), timeout (rete caduta), fail2 (500 sull'opportunita'), honeypot (201 skipped, come
// il server col campo trappola), slow (risposta ritardata, per il doppio invio).
// Verifica: struttura del form (solo cellulare, riga privacy, nessuna casella), validazione, le due chiamate con i
// corpi della SPEC (US-01), l'evento preventivo_sgrosso_submitted una sola volta, gli errori di rete e server, il campo
// trappola e la thank-you (US-02: WhatsApp precompilato, nessun coupon). Il calcolatore non c'e' piu' sulle landing (controllo
// di assenza); sulla guida prezzi (EXPECT_LANDING=prezzi-pulizie), dove resta, si provano ancora il precompilato e il
// calcolatore atomico con la thank-you nella vista di prima. Esce con 1 se un controllo fallisce.
// Con [cartella-screenshot] salva il form, l'errore di invio e la thank-you.
const { withChrome } = require('./lib/cdp');
const fs = require('fs');
const [BIN, BASE_URL, WIDTH_ARG, SHOTS] = process.argv.slice(2, 6);
const WIDTH = parseInt(WIDTH_ARG, 10) || 390;
// Identificatore della landing negli eventi e percorso della pagina: default sgrosso-casa. Le altre varianti e la
// guida prezzi si provano con EXPECT_LANDING, EXPECT_PATH ed EXPECT_TIPO (chiave del tipo di pulizia preselezionato),
// per esempio EXPECT_LANDING=post-ristrutturazione EXPECT_PATH=/roma/sgrosso-post-ristrutturazione/
// EXPECT_TIPO=post-ristrutturazione, oppure EXPECT_LANDING=prezzi-pulizie EXPECT_PATH=/roma/prezzi-pulizie/.
const EXPECT_LANDING = process.env.EXPECT_LANDING || 'sgrosso-casa';
const EXPECT_PATH = process.env.EXPECT_PATH || '/roma/sgrosso-casa/';
const EXPECT_TIPO = process.env.EXPECT_TIPO || 'post-ristrutturazione';
const TIPO_LABEL = { 'post-ristrutturazione': 'Post-ristrutturazione', 'trasloco': 'Trasloco', 'fine-affitto': 'Fine affitto', 'prima-pulizia-a-fondo': 'Prima pulizia a fondo' }[EXPECT_TIPO];
const sep = BASE_URL.indexOf('?') === -1 ? '?' : '&';
const URL = BASE_URL + sep + 'utm_source=google&utm_medium=cpc&utm_campaign=sgrosso&gclid=TESTGCLID';
const NOME = 'Mario Rossi', ZONA = 'Prati', MQ = '80';
const MSG_ERRORE = 'Non siamo riusciti a inviare: riprova o scrivici su WhatsApp';

const calls = [];
const checks = [];
let mode = 'ok';
function check(name, ok, detail) { checks.push([name, ok]); console.log((ok ? 'OK  ' : 'KO  ') + name + (detail ? '  [' + String(detail).slice(0, 300) + ']' : '')); }
const real = () => calls.filter(c => c.method !== 'OPTIONS');
const contactCalls = () => real().filter(c => c.method === 'POST' && /\/api\/leads$/.test(c.url));
const oppCalls = () => real().filter(c => /\/opportunita$/.test(c.url));
const patchCalls = () => real().filter(c => c.method === 'PATCH');

withChrome(BIN, URL, { port: 9347, width: WIDTH, mobile: WIDTH < 800, height: WIDTH < 800 ? 844 : 980 }, async ({ send, ev, shot, sleep, on }) => {
	on('Fetch.requestPaused', async (p) => {
		const req = p.request;
		let body = {};
		try { body = req.postData ? JSON.parse(req.postData) : {}; } catch (e) {}
		calls.push({ method: req.method, url: req.url, body });
		const headers = [
			{ name: 'Content-Type', value: 'application/json' },
			{ name: 'Access-Control-Allow-Origin', value: '*' },
			{ name: 'Access-Control-Allow-Methods', value: 'GET,POST,PATCH,OPTIONS' },
			{ name: 'Access-Control-Allow-Headers', value: 'Content-Type' }
		];
		const reply = (status, json) => send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: status, responseHeaders: headers, body: Buffer.from(JSON.stringify(json)).toString('base64') });
		if (req.method === 'OPTIONS') return reply(204, {});
		const isOpp = /\/api\/leads\/[^/]+\/opportunita$/.test(req.url);
		const isContact = /\/api\/leads$/.test(req.url) && !isOpp;
		if (mode === 'timeout' && isContact) return send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'TimedOut' });
		if (mode === 'slow') await sleep(1500);
		if (mode === 'fail1' && isContact) return reply(500, { message: 'Errore interno' });
		if (mode === 'bad400' && isContact) return reply(400, { message: 'Numero di telefono non valido' });
		if (mode === 'fail2' && isOpp) return reply(500, { message: 'Errore interno' });
		if (mode === 'honeypot' && isContact) return reply(201, { ok: true, skipped: 'honeypot' });
		if (isOpp) return reply(201, { opportunitaId: 'recOPP1', token: 'tok-opp' });
		if (isContact) return reply(201, body.contactOnly ? { contattoId: 'recCONT1', token: 'tok-cont' } : { ok: true, opportunitaId: 'recATOM1' });
		return reply(200, {});
	});
	await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/leads*', requestStage: 'Request' }] });
	// Copia ogni push del dataLayer in localStorage.__dl: gli eventi si leggono anche dopo la navigazione a /thank-you/.
	await send('Page.addScriptToEvaluateOnNewDocument', { source: "(function(){ var dl = window.dataLayer = window.dataLayer || []; var op = dl.push.bind(dl); dl.push = function(){ try { var a = JSON.parse(localStorage.getItem('__dl') || '[]'); Array.prototype.forEach.call(arguments, function(x){ a.push(x); }); localStorage.setItem('__dl', JSON.stringify(a)); } catch (e) {} return op.apply(null, arguments); }; })();" });

	async function load(m) {
		mode = m || 'ok';
		calls.length = 0;
		await send('Page.navigate', { url: URL });
		await sleep(2800);
		// Dal tema 0.67 il gclid parte solo con il consenso marketing: il test lo concede dal banner (resta nel profilo).
		await ev("(function(){ var b = document.querySelector('#tp-consent [data-consent-action=\"accept\"]'); if (b && !document.getElementById('tp-consent').hidden) b.click(); })()");
		await sleep(400);
		await ev("localStorage.removeItem('__dl'); sessionStorage.removeItem('tp_thankyou');");
	}
	const F = (id) => `document.getElementById('${id || 'lead-hero'}')`;
	const setf = (n, v, id) => ev(`(function(){ var f=${F(id)}; var e=f.querySelector('[name="${n}"]'); e.value=${JSON.stringify(v)}; e.dispatchEvent(new Event('input',{bubbles:true})); return e.value; })()`);
	const submit = (id) => ev(`(function(){ ${F(id)}.requestSubmit(); return 'ok'; })()`);
	const events = () => ev(`JSON.stringify(JSON.parse(localStorage.getItem('__dl')||'[]').filter(function(x){ return x && /^(preventivo_|marketing_form|marketing_click_whatsapp)/.test(x.event||''); }))`).then(JSON.parse);
	const err = (n, id) => ev(`${F(id)}.querySelector('[data-error-for="${n}"]').textContent`);
	const focused = () => ev(`document.activeElement && document.activeElement.name || ''`);
	const apiErr = (id) => ev(`(function(){ var b=${F(id)}.querySelector('.lead-form__api-error'); var wa=b.querySelector('a[href*="wa.me"]'); var tel=b.querySelector('a[href^="tel:"]'); return JSON.stringify({ hidden: b.hidden, text: b.textContent, wa: wa ? wa.getAttribute('href') : '', tel: tel ? tel.getAttribute('href') : '' }); })()`).then(JSON.parse);
	const clipOf = (sel) => ev(`(function(){ var r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return JSON.stringify({ x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height, scale: 1 }); })()`).then(JSON.parse);
	const shotForm = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await ev(`document.querySelector('#form').scrollIntoView()`); await ev(`(function(){ var st=document.getElementById('qa-hide-fixed')||document.head.appendChild(Object.assign(document.createElement('style'),{id:'qa-hide-fixed'})); st.textContent='.landing-nav,.landing-promo,.sticky-cta{visibility:hidden !important}'; return 'ok'; })()`); await sleep(500); await shot(SHOTS + '/' + name + '.png', await clipOf('#form .lead-form')); await ev(`document.getElementById('qa-hide-fixed').remove()`); };
	const shotPage = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await shot(SHOTS + '/' + name + '.png'); };
	// Attende che la thank-you sia pronta (il test gira anche su macchine cariche): elemento presente e script eseguito.
	const waitTy = async () => { for (let i = 0; i < 40; i++) { if ((await ev(`!!document.querySelector('main.ty [data-ty-wa]') && document.readyState === 'complete'`)) === true) break; await sleep(250); } await sleep(300); };
	const fillOk = async (tel, id) => { await setf('nome', NOME, id); await setf('zona', ZONA, id); await setf('mq', MQ, id); await setf('cellulare', tel || '347 123 4568', id); };

	// ---- Struttura: hero e fondo pagina ------------------------------------------------------------------------
	await load();
	for (const id of ['lead-hero', 'lead-bottom']) {
		const s = JSON.parse(await ev(`(function(){ var f=document.getElementById('${id}'); var visible=Array.prototype.filter.call(f.querySelectorAll('input,select,textarea'),function(e){ return e.type!=='hidden' && !e.closest('.lead-form__hp') && e.offsetParent!==null; }).map(function(e){return e.name;});
			var tipo=f.querySelector('input[name=tipoPulizia]'); var priv=f.querySelector('.lead-form__privacy'); var pl=priv ? priv.querySelector('a') : null;
			return JSON.stringify({ visible: visible, tipo: tipo ? tipo.value : '', tipoType: tipo ? tipo.type : '', label: tipo ? tipo.getAttribute('data-label') : '', checkbox: f.querySelectorAll('input[type=checkbox]').length, hp: !!f.querySelector('input[name=website]'),
				btn: f.querySelector('[data-submit]').textContent.trim(), privacy: priv ? priv.textContent.replace(/\\s+/g,' ').trim() : '', privacyHref: pl ? pl.getAttribute('href') : '', privacyBelow: priv ? (priv.getBoundingClientRect().top >= f.querySelector('[data-submit]').getBoundingClientRect().bottom - 1) : false,
				prefix: f.querySelector('select[name=prefisso]').value, steps: f.querySelectorAll('[data-step]').length, progress: !!f.querySelector('.lead-form__progress') }); })()`));
		check(id + ': campi visibili nome, zona, metri quadri, cellulare con prefisso; nessuna casella, campo trappola presente', s.visible.slice().sort().join() === 'cellulare,mq,nome,prefisso,zona' && s.checkbox === 0 && s.hp && s.steps === 1 && !s.progress && s.prefix === '+39', JSON.stringify(s));
		check(id + ': bottone "Richiamami gratis" e riga privacy sotto il pulsante con link a /privacy/', s.btn === 'Richiamami gratis' && s.privacy === "Inviando accetti l'informativa privacy." && /\/privacy\/$/.test(s.privacyHref) && s.privacyBelow, JSON.stringify([s.btn, s.privacy, s.privacyHref]));
		check(id + ': tipo di pulizia della landing in un campo nascosto (' + EXPECT_TIPO + ')', s.tipoType === 'hidden' && s.tipo === EXPECT_TIPO && s.label === TIPO_LABEL, JSON.stringify([s.tipoType, s.tipo, s.label]));
	}
	await shotForm('form-un-campo');

	// ---- Validazione del cellulare -------------------------------------------------------------------------------
	await submit(); await sleep(300);
	let evs = await events();
	check('campi vuoti: errori su nome, zona e cellulare, nessuna chiamata, nessun evento, focus sul nome', real().length === 0 && (await err('nome')) === 'Nome obbligatorio' && (await err('zona')) === 'Indica zona o CAP' && (await err('cellulare')) === 'Numero obbligatorio' && evs.length === 0 && (await focused()) === 'nome', JSON.stringify([await err('nome'), await err('zona'), await err('cellulare'), real().length, evs.length]));
	await setf('mq', '5'); await submit(); await sleep(300);
	check('metri quadri fuori da 10-500: errore, nessuna chiamata', real().length === 0 && /^Inserisci un valore tra 10 e 500 mq/.test(await err('mq')), await err('mq'));
	await setf('mq', '');
	await setf('cellulare', '06 9151 6075'); await submit(); await sleep(300);
	check('numero fisso: errore che rimanda al numero del team, nessuna chiamata', real().length === 0 && /^Inserisci un cellulare italiano \(inizia con 3\)/.test(await err('cellulare')) && (await ev(`!!${F()}.querySelector('[data-error-for="cellulare"] a[href^="tel:"]')`)), await err('cellulare'));
	await setf('cellulare', '333 333 3333'); await submit(); await sleep(300);
	check('numero ripetuto bloccato lato client', real().length === 0 && /^Inserisci un cellulare italiano/.test(await err('cellulare')), await err('cellulare'));
	await shotForm('form-errore-numero');

	// ---- Invio valido: due chiamate, un evento, thank-you ----------------------------------------------------------
	await fillOk('347 123 4568'); await submit(); await sleep(1800);
	const c1 = contactCalls()[0], c2 = oppCalls()[0];
	const keys1 = c1 ? Object.keys(c1.body).sort().join() : '';
	check('POST /api/leads: contactOnly, nome, telefono +393471234568, zona "' + ZONA + '", consenso privacy, nessun marketing, nessuna email', !!c1 && c1.body.contactOnly === true && c1.body.tipo === 'b2c' && c1.body.telefono === '+393471234568' && c1.body.zona === ZONA && c1.body.nome === NOME && c1.body.consentPrivacy === true && c1.body.consentMarketing === false && c1.body.honeypot === '' && !('email' in c1.body) && c1.body.utmSource === 'google' && c1.body.utmMedium === 'cpc' && c1.body.utmCampaign === 'sgrosso' && typeof c1.body.pageUrl === 'string' && c1.body.pageUrl.indexOf('?') === -1, keys1 + ' ' + JSON.stringify(c1 && c1.body));
	const d2 = c2 && c2.body.datiPulizia;
	check('POST opportunita: token, zona, superficieMq, note "<tipo> · form un campo", gclid, datiPulizia {tipoPulizia, _step:1, _completo:false}', !!c2 && /\/api\/leads\/recCONT1\/opportunita$/.test(c2.url) && c2.body.token === 'tok-cont' && c2.body.tipo === 'b2c' && c2.body.zona === ZONA && c2.body.note === TIPO_LABEL + ' · form un campo' && c2.body.gclid === 'TESTGCLID' && c2.body.pageUrl.indexOf('?') === -1 && c2.body.superficieMq === MQ && d2 && Object.keys(d2).sort().join() === '_completo,_step,tipoPulizia' && d2.tipoPulizia === EXPECT_TIPO && d2._step === 1 && d2._completo === false, JSON.stringify(c2 && c2.body));
	check('una sola POST di contatto e una di opportunita, nessun PATCH', contactCalls().length === 1 && oppCalls().length === 1 && patchCalls().length === 0, contactCalls().length + '/' + oppCalls().length + '/' + patchCalls().length);
	evs = await events();
	const sub = evs.find(e => e.event === 'preventivo_sgrosso_submitted');
	check('un solo evento preventivo_sgrosso_submitted {landing, cta_position:hero, tipoPulizia, fase:contatto}, nessun altro evento di passo', evs.length === 1 && !!sub && sub.fase === 'contatto' && sub.landing === EXPECT_LANDING && sub.cta_position === 'hero' && sub.tipoPulizia === EXPECT_TIPO, JSON.stringify(evs));
	const nav = JSON.parse(await ev(`JSON.stringify({ path: location.pathname, ty: sessionStorage.getItem('tp_thankyou') })`));
	const tyData = nav.ty ? JSON.parse(nav.ty) : {};
	check('navigazione a /thank-you/ con tipo di pulizia e landing nel riepilogo, senza coupon ne email', nav.path === '/thank-you/' && tyData.fase === 'contatto' && tyData.tipoPulizia === EXPECT_TIPO && tyData.tipoCasa === TIPO_LABEL && tyData.landing === EXPECT_LANDING && !tyData.coupon && !tyData.email, JSON.stringify(nav));

	// ---- Thank-you: conferma e WhatsApp precompilato -------------------------------------------------------------
	await waitTy();
	if (EXPECT_LANDING !== 'prezzi-pulizie') {
		const ct = JSON.parse(await ev(`(function(){ var m=document.querySelector('main.ty'); var shown=Array.prototype.filter.call(m.querySelectorAll('[data-ty-view]'), function(e){ return e.offsetParent!==null; }); var t=shown.map(function(e){ return e.innerText; }).join(' '); return JSON.stringify({ viste: shown.map(function(e){ return e.getAttribute('data-ty-view'); }), importi: /€|\\beuro\\b|\\bstima\\b|\\d\\s?mq|m²/i.test(t.replace(/foto e i m²/g,'')) }); })()`));
		check('thank-you dopo il form a un campo: solo la vista callback, nessun importo, stima o riepilogo di m2', ct.viste.every(function (v) { return v === 'callback'; }) && ct.viste.length > 0 && !ct.importi, JSON.stringify(ct));
	}

	const ty = JSON.parse(await ev(`(function(){ var m=document.querySelector('main.ty'); var vis=function(el){ return !!el && el.offsetParent!==null; };
		var wa=m.querySelector('[data-ty-wa]'); var href=wa.getAttribute('href'); var u=new URL(href);
		var visibleText=Array.prototype.filter.call(m.querySelectorAll('[data-ty-view]'),vis).map(function(e){return e.textContent;}).join(' ').replace(/\\s+/g,' ');
		return JSON.stringify({ lead: Array.prototype.filter.call(m.querySelectorAll('.ty__lead'),vis).map(function(e){return e.textContent.trim();}), waVisible: vis(wa), waText: wa.textContent.trim(), host: u.host, path: u.pathname, text: u.searchParams.get('text'), target: wa.getAttribute('target'), rel: wa.getAttribute('rel'),
			coupon: /coupon|-30|€ sul primo/i.test(visibleText), form: !!Array.prototype.filter.call(m.querySelectorAll('form,input,textarea'),vis).length, grid: vis(m.querySelector('.ty__grid')), overflow: document.documentElement.scrollWidth - innerWidth }); })()`));
	check('thank-you: conferma "Ti richiamiamo entro 1 ora negli orari di servizio"', ty.lead.length === 1 && ty.lead[0] === 'Ti richiamiamo entro 1 ora negli orari di servizio.', JSON.stringify(ty.lead));
	check('thank-you: pulsante "Mandaci 2 foto e i m² su WhatsApp" verso wa.me/393200980144 con testo che cita ' + TIPO_LABEL, ty.waVisible && ty.waText === 'Mandaci 2 foto e i m² su WhatsApp' && ty.host === 'wa.me' && ty.path === '/393200980144' && ty.text === 'Ciao, ho appena chiesto un preventivo per ' + TIPO_LABEL + ': ecco le foto e i metri quadri.' && ty.target === '_blank' && /noopener/.test(ty.rel || ''), JSON.stringify(ty));
	check('thank-you: nessun coupon, nessun form o campo, nessun riepilogo, nessuno scroll orizzontale', !ty.coupon && !ty.form && !ty.grid && ty.overflow <= 0, JSON.stringify(ty));
	await ev(`document.addEventListener('click', function(e){ if (e.target.closest && e.target.closest('[data-ty-wa]')) e.preventDefault(); }); document.querySelector('[data-ty-wa]').click();`); await sleep(400);
	const wev = (await events()).filter(e => e.event === 'marketing_click_whatsapp');
	check('clic su WhatsApp: evento marketing_click_whatsapp {landing, cta_position:thank_you}', wev.length === 1 && wev[0].cta_position === 'thank_you' && wev[0].landing === EXPECT_LANDING, JSON.stringify(wev));
	await shotPage('thank-you');

	// ---- Thank-you aperta senza dati -------------------------------------------------------------------------------
	await ev(`sessionStorage.removeItem('tp_thankyou'); setTimeout(function(){ location.reload(); }, 50); 'ok'`); await sleep(1500); await waitTy();
	const ty0 = JSON.parse(await ev(`(function(){ var m=document.querySelector('main.ty'); var wa=m.querySelector('[data-ty-wa]'); return JSON.stringify({ lead: wa.offsetParent!==null, text: new URL(wa.href).searchParams.get('text'), grid: m.querySelector('.ty__grid').offsetParent!==null }); })()`));
	check('thank-you senza dati: stessa vista, WhatsApp col testo generico, nessun riepilogo', ty0.lead && ty0.text === 'Ciao, ho appena chiesto un preventivo: ecco le foto e i metri quadri.' && !ty0.grid, JSON.stringify(ty0));

	// ---- +39 incollato e fondo pagina -------------------------------------------------------------------------------
	await load();
	await fillOk('+39 347 123 4568', 'lead-bottom'); await submit('lead-bottom'); await sleep(1500);
	const cb = contactCalls()[0];
	evs = await events();
	check('form in fondo: "+39" incollato nel campo non raddoppia il prefisso, cta_position bottom', !!cb && cb.body.telefono === '+393471234568' && evs.length === 1 && evs[0].cta_position === 'bottom', JSON.stringify([cb && cb.body.telefono, evs]));

	// ---- Errori del primo POST ---------------------------------------------------------------------------------------
	await load('fail1');
	await fillOk(); await submit(); await sleep(1500);
	let ae = await apiErr();
	evs = await events();
	check('primo POST in errore: "' + MSG_ERRORE + '" col link WhatsApp e il fisso, resto sulla landing, nessun evento, nessuna opportunita', !ae.hidden && ae.text.indexOf(MSG_ERRORE) === 0 && /wa\.me\/393200980144/.test(ae.wa) && ae.tel === 'tel:+390691516075' && ae.text.indexOf('06 9151 6075') !== -1 && (await ev('location.pathname')) === EXPECT_PATH && evs.length === 0 && oppCalls().length === 0 && (await ev(`!${F()}.querySelector('[data-submit]').disabled`)) && (await ev(`${F()}.querySelector('[name=cellulare]').value`)) === '347 123 4568', JSON.stringify(ae));
	await shotForm('form-errore-invio');
	mode = 'ok'; await submit(); await sleep(1800);
	check('dopo l errore, un nuovo invio riesce: thank-you, un solo evento', (await ev('location.pathname')) === '/thank-you/' && contactCalls().length === 2 && oppCalls().length === 1 && (await events()).filter(e => e.event === 'preventivo_sgrosso_submitted').length === 1, contactCalls().length + '/' + oppCalls().length);

	await load('bad400');
	await fillOk(); await submit(); await sleep(1500);
	ae = await apiErr();
	check('primo POST 400: messaggio del server senza link, resto sulla landing, nessun evento', !ae.hidden && ae.text === 'Numero di telefono non valido' && !ae.wa && !ae.tel && (await ev('location.pathname')) === EXPECT_PATH && (await events()).length === 0, JSON.stringify(ae));

	await load('timeout');
	await fillOk(); await submit(); await sleep(1800);
	ae = await apiErr();
	check('rete caduta sul primo POST: stesso messaggio con WhatsApp e fisso, nessun evento', !ae.hidden && ae.text.indexOf(MSG_ERRORE) === 0 && !!ae.wa && !!ae.tel && (await events()).length === 0, JSON.stringify(ae));

	// ---- Primo POST ok, opportunita' in errore ------------------------------------------------------------------------
	await load('fail2');
	await fillOk(); await submit(); await sleep(1800);
	evs = await events();
	check('opportunita in errore: submitted {fase:contatto} scatta comunque una volta e si arriva alla thank-you', evs.filter(e => e.event === 'preventivo_sgrosso_submitted').length === 1 && (await ev('location.pathname')) === '/thank-you/' && contactCalls().length === 1 && oppCalls().length === 1, JSON.stringify(evs.map(e => e.event)));

	// ---- Campo trappola -----------------------------------------------------------------------------------------------
	await load('honeypot');
	await setf('website', 'bot'); await fillOk(); await submit(); await sleep(1500);
	check('campo trappola compilato: la POST porta honeypot, il server risponde skipped, nessuna opportunita', contactCalls().length === 1 && contactCalls()[0].body.honeypot === 'bot' && oppCalls().length === 0, JSON.stringify(contactCalls()[0] && contactCalls()[0].body.honeypot));

	// ---- Doppio invio ----------------------------------------------------------------------------------------------------
	await load('slow');
	await fillOk(); await submit(); await sleep(150);
	const dis = await ev(`${F()}.querySelector('[data-submit]').disabled`);
	await submit(); await ev(`${F()}.querySelector('[data-submit]').click()`); await sleep(300);
	check('invio in corso: bottone disabilitato e nessuna seconda chiamata', dis === true && contactCalls().length === 1, 'disabled=' + dis + ' contatti=' + contactCalls().length);
	await sleep(4500);
	check('dopo la risposta lenta: un solo contatto, una sola opportunita, un solo evento', contactCalls().length === 1 && oppCalls().length === 1 && (await events()).filter(e => e.event === 'preventivo_sgrosso_submitted').length === 1, contactCalls().length + '/' + oppCalls().length);

	// ---- Nessun calcolatore sulle landing Sgrosso (rimosso su richiesta di Guido, 03/12) ----------------------------------------
	// Sulla guida prezzi il calcolatore resta (decisione aperta): li' il precompilato e la vista legacy della thank-you
	// hanno ancora un chiamante e si provano come prima.
	await load();
	const hasCalc = await ev(`!!document.querySelector('[data-estimator]')`);
	if (EXPECT_LANDING !== 'prezzi-pulizie') {
		check('landing Sgrosso: nessun calcolatore, nessun form atomico, nessuna ancora #quanto-costa', !hasCalc && !(await ev(`!!document.querySelector('[data-lead-atomic], [data-calc-book], #quanto-costa')`)), String(hasCalc));
		// Nessuna stima nel form: un solo passo (nessun passo 2 ne' 3), nessun importo ne' "stima" nel form, nessuna stima nel payload.
		const fm = JSON.parse(await ev(`(function(){ var f=document.getElementById('lead-hero'); var t=f.innerText+' '+f.outerHTML; return JSON.stringify({ steps: f.querySelectorAll('[data-step]').length, importi: /€|\\beuro\\b|\\bstima\\b|data-estimator/i.test(t), stimaFn: typeof window.tpSgrossoStima }); })()`));
		check('form landing: un solo passo, nessun importo ne\' stima, nessuna funzione di stima caricata', fm.steps === 1 && !fm.importi && fm.stimaFn === 'undefined', JSON.stringify(fm));
		check('il tipo di pulizia viene dalla landing: campo nascosto con la chiave ' + EXPECT_TIPO, (await ev(`(document.querySelector('#lead-hero input[name=tipoPulizia]')||{}).value`)) === EXPECT_TIPO, await ev(`(document.querySelector('#lead-hero input[name=tipoPulizia]')||{}).value`));
	} else {
		const pre = JSON.parse(await ev(`(function(){ var f=document.getElementById('lead-hero'); var ok=window.tpLeadFormPrefill(f,{tipo:'Trasloco',mq:80,extra:2}); var t=f.querySelector('input[name=tipoPulizia]'); return JSON.stringify({ ok: ok, key: t.value, label: t.getAttribute('data-label') }); })()`));
		check('guida prezzi, tpLeadFormPrefill: sceglie il tipo dall etichetta del calcolatore', pre.ok === true && pre.key === 'trasloco' && pre.label === 'Trasloco', JSON.stringify(pre));
		await fillOk(); await submit(); await sleep(1500);
		const pc = oppCalls()[0];
		check('guida prezzi, dopo il calcolatore: datiPulizia col tipo scelto, mq nel campo ed extra nelle note', !!pc && pc.body.datiPulizia.tipoPulizia === 'trasloco' && pc.body.note === 'Trasloco · form un campo · 2 extra' && pc.body.superficieMq === MQ, JSON.stringify(pc && pc.body.note));

		// Calcolatore (form atomico, invariato) e thank-you nella vista di prima
		await load();
		await ev(`(function(){ var f=document.querySelector('[data-lead-atomic]'); var e=f.querySelector('[name=email]'); e.value='qa-calc@example.com'; e.dispatchEvent(new Event('input',{bubbles:true})); f.querySelector('input[name=consentPrivacy]').checked=true; f.requestSubmit(); return 'ok'; })()`);
		await sleep(1500);
		const ca = real().find(c => c.method === 'POST');
		check('calcolatore: POST atomico invariato', !!ca && ca.body.tipo === 'b2c' && ca.body.email === 'qa-calc@example.com' && ca.body.zona === 'Non specificata (calcolatore)' && ca.body.consentPrivacy === true && !ca.body.contactOnly, JSON.stringify(ca && ca.body));
		check('calcolatore: navigazione a /thank-you/', (await ev('location.pathname')) === '/thank-you/', await ev('location.pathname'));
		await waitTy();
		const lg = JSON.parse(await ev(`(function(){ var m=document.querySelector('main.ty'); var vis=function(el){ return !!el && el.offsetParent!==null; }; return JSON.stringify({ wa: vis(m.querySelector('[data-ty-wa]')), grid: vis(m.querySelector('.ty__grid')), coupon: !!m.querySelector('[data-val=coupon], .ty__coupon'), email: (m.querySelector('[data-val=email]')||{}).textContent, input: (m.querySelector('input[name=email]')||{}).value }); })()`));
		check('thank-you dal calcolatore: vista di prima (riepilogo, signup con email), senza WhatsApp e senza riga coupon', !lg.wa && lg.grid && !lg.coupon && lg.email === 'qa-calc@example.com' && lg.input === 'qa-calc@example.com', JSON.stringify(lg));
	}

	const ko = checks.filter(c => !c[1]).length;
	console.log(ko ? 'ESITO: ' + ko + ' controlli falliti su ' + checks.length : 'ESITO: verde (' + checks.length + ' controlli)');
	process.exitCode = ko ? 1 : 0;
}).catch(e => { console.error('ERR', e); process.exit(1); });
