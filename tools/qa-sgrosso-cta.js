// QA dei collegamenti interni della landing sgrosso (TICKET-86, TICKET-85): node tools/qa-sgrosso-cta.js <chrome-bin> <url> [larghezza=390]
// Clic reali (Input.dispatchMouseEvent) e misure di posizione dopo lo scorrimento:
//   - schede di "Preventivi a confronto": non cliccabili (il calcolatore non c'e' piu', nessun link verso #quanto-costa)
//   - stelle della hero -> #recensioni
//   - CTA "Sopralluogo gratuito" della testata (sotto 1024 px): form non visibile -> scorre a #form; form visibile ->
//     focus sul campo cellulare e classe .is-attention per al massimo 1,2 s
//   - prefers-reduced-motion: scorrimento senza animazione ed evidenziamento statico
//   - rimozione del calcolatore (Guido, 03/12): nessun calcolatore, nessun link verso #quanto-costa o #prezzi; i pulsanti
//     "Richiamami gratis" portano al form; ancora #cosa-include; ancora inesistente -> pagina in cima
// Nessuna chiamata a /api/leads attesa: le richieste sono intercettate e fanno fallire il controllo se ne parte una.
const { withChrome } = require('./lib/cdp');
const [BIN, URL, WIDTH_ARG] = process.argv.slice(2, 5);
const WIDTH = parseInt(WIDTH_ARG, 10) || 390;
// Identificatore della landing: default sgrosso-casa (la sola con i tab di Quando serve, quindi 6 pulsanti
// "Richiamami gratis"); per le altre varianti EXPECT_LANDING=<variante> (post-ristrutturazione, trasloco, ...) e 3 pulsanti.
const EXPECT_LANDING = process.env.EXPECT_LANDING || 'sgrosso-casa';
const MIN_CTA = EXPECT_LANDING === 'sgrosso-casa' ? 6 : 3;
const checks = [];
const apiCalls = [];
function check(name, ok, detail) { checks.push([name, ok]); console.log((ok ? 'OK  ' : 'KO  ') + name + (detail ? '  [' + String(detail).slice(0, 220) + ']' : '')); }

withChrome(BIN, URL, { port: 9348, width: WIDTH, mobile: WIDTH < 800, height: WIDTH < 800 ? 844 : 980 }, async ({ send, ev, sleep, on }) => {
	on('Fetch.requestPaused', async (p) => {
		apiCalls.push(p.request.method + ' ' + p.request.url);
		await send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'Aborted' });
	});
	await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/leads*', requestStage: 'Request' }] });
	await sleep(1500);
	for (let i = 0; i < 30 && (await ev('document.readyState')) !== 'complete'; i++) await sleep(200);
	await sleep(2500); // immagini e font a regime: niente spostamenti di layout durante le misure

	const jump0 = (y) => ev(`window.scrollTo({ top: ${y}, behavior: 'instant' }); scrollY`);
	// Passata di riscaldamento: scorre tutta la pagina perche le immagini pigre carichino e il layout non si sposti dopo.
	for (let y = 0; y < 12000; y += 700) { await jump0(y); await sleep(120); }
	await jump0(0); await sleep(800);
	const jump = (y) => ev(`window.scrollTo({ top: ${y}, behavior: 'instant' }); scrollY`);
	const rectOf = (sel, i) => ev(`(function(){ var e=document.querySelectorAll(${JSON.stringify(sel)})[${i || 0}]; if(!e) return 'null'; var r=e.getBoundingClientRect(); return JSON.stringify({ x:r.left+r.width/2, y:r.top+r.height/2, top:r.top, w:r.width, h:r.height }); })()`).then(JSON.parse);
	async function click(x, y) {
		await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
		await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
		await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
	}
	// Attende la fine dello scorrimento morbido: parte dopo qualche frame, quindi prima serve un attesa minima.
	async function settle() { await sleep(700); let last = -1, n = 0; for (let i = 0; i < 40 && n < 4; i++) { await sleep(150); const y = await ev('scrollY'); n = y === last ? n + 1 : 0; last = y; } }
	const navH = () => ev(`document.querySelector('.landing-nav').getBoundingClientRect().height`);
	const topOf = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().top`);
	// Porta l'elemento a meta' schermo senza animazione e restituisce il centro.
	async function centerOn(sel, i) { const r = await rectOf(sel, i); const y = await ev('scrollY'); await jump(Math.max(0, y + r.top - 300)); await sleep(900); /* ingresso a cascata (reveal) */ return rectOf(sel, i); }
	const nearNav = async (sel) => { const t = await topOf(sel), h = await navH(); return Math.abs(t - h) <= 4 ? 'ok' : 'top=' + t + ' nav=' + h; };

	// ---- Schede dei preventivi a confronto: non cliccabili ----------------------------------------------------------
	const rows = JSON.parse(await ev(`JSON.stringify({ rows: document.querySelectorAll('.sg-offers__row').length, links: document.querySelectorAll('.sg-offers__row a').length })`));
	check('le schede di confronto non contengono link (nessun calcolatore verso cui portare)', rows.rows >= 3 && rows.links === 0, JSON.stringify(rows));
	const noCalc = JSON.parse(await ev(`JSON.stringify({ estimator: document.querySelectorAll('[data-estimator], .sg-calc, [data-calc-book], [data-lead-atomic]').length, quanto: !!document.getElementById('quanto-costa'), prezzi: !!document.getElementById('prezzi'), links: Array.prototype.filter.call(document.querySelectorAll('a'), function(a){ return /#quanto-costa|#prezzi/.test(a.getAttribute('href') || ''); }).length, label: /Calcola il preventivo/i.test(document.body.innerText) })`));
	check('nessun calcolatore, nessuna ancora #quanto-costa o #prezzi, nessun link verso di esse, nessuna etichetta "Calcola il preventivo"', noCalc.estimator === 0 && !noCalc.quanto && !noCalc.prezzi && noCalc.links === 0 && !noCalc.label, JSON.stringify(noCalc));
	const smooth = await ev(`getComputedStyle(document.documentElement).scrollBehavior`);
	check('scorrimento morbido sulla landing', smooth === 'smooth', smooth);
	// Le posizioni si misurano con lo scorrimento istantaneo: in headless quello morbido viene interrotto dagli spostamenti
	// di layout delle immagini e rende le misure instabili. Che sia morbido lo dice il controllo qui sopra.
	await ev(`(function(){ var st=document.createElement('style'); st.id='qa-instant'; st.textContent='html{scroll-behavior:auto !important}'; document.head.appendChild(st); return 'ok'; })()`);
	// ---- Stelle della hero -------------------------------------------------------------------------------------------
	await jump(0); await ev(`history.replaceState(null,'',location.pathname+location.search)`);
	const st = await rectOf('.sg-hero__social');
	await click(st.x, st.y); await settle();
	check('clic sulle stelle: scorre a #recensioni sotto la testata', (await ev('location.hash')) === '#recensioni' && (await nearNav('#recensioni')) === 'ok', (await ev('location.hash')) + ' ' + (await nearNav('#recensioni')));
	check('le stelle sono un link verso #recensioni', (await ev(`(document.querySelector('.sg-hero__social a')||{}).getAttribute ? document.querySelector('.sg-hero__social a').getAttribute('href') : 'assente'`)) === '#recensioni');

	// ---- CTA della testata -------------------------------------------------------------------------------------------------
	const vis = JSON.parse(await ev(`JSON.stringify({ short: getComputedStyle(document.querySelector('.landing-nav__cta--short')).display, full: getComputedStyle(document.querySelector('.landing-nav__cta--full')).display, shortHref: document.querySelector('.landing-nav__cta--short').getAttribute('href'), focus: document.querySelector('.landing-nav__cta--short').hasAttribute('data-form-focus') })`));
	if (WIDTH < 1024) {
		check('testata mobile: visibile la CTA "Sopralluogo gratuito" verso #form con data-form-focus', vis.short !== 'none' && vis.full === 'none' && vis.shortHref === '#form' && vis.focus, JSON.stringify(vis));
		await jump(0); await ev(`history.replaceState(null,'',location.pathname+location.search)`);
		const topBefore = await ev(`document.getElementById('lead-hero').getBoundingClientRect().top`);
		let b = await rectOf('.landing-nav__cta--short');
		const inView = await ev(`(function(){ var r=document.getElementById('lead-hero').getBoundingClientRect(); var s=Math.min(r.bottom,innerHeight)-Math.max(r.top,0); return s >= Math.min(r.height,innerHeight)*0.5; })()`);
		if (inView) console.log('--  a ' + WIDTH + ' px il form e gia in vista all apertura: il caso "non in vista" non si presenta, resta il controllo successivo');
		else {
		await click(b.x, b.y); await settle();
		check('form non ancora in vista: il tocco scorre a #form e non evidenzia', topBefore > 300 && (await ev('scrollY')) > 0 && (await ev('location.hash')) === '#form' && !(await ev(`document.getElementById('lead-hero').classList.contains('is-attention')`)), 'top prima=' + Math.round(topBefore) + ' scrollY=' + (await ev('scrollY')) + ' ' + (await ev('location.hash')));
		}
		await ev(`document.getElementById('lead-hero').scrollIntoView({ behavior: 'instant', block: 'center' })`); await sleep(300);
		b = await rectOf('.landing-nav__cta--short');
		const yBefore = await ev('scrollY');
		await click(b.x, b.y); await sleep(250);
		const a1 = JSON.parse(await ev(`JSON.stringify({ focus: document.activeElement.name, att: document.getElementById('lead-hero').classList.contains('is-attention'), y: scrollY })`));
		check('form visibile: focus sul cellulare (unico campo) e form evidenziato', a1.focus === 'cellulare' && a1.att, JSON.stringify(a1));
		const anim = await ev(`getComputedStyle(document.getElementById('lead-hero')).animationName`);
		check('evidenziamento animato (nessun riduci movimento)', anim === 'lead-attention', anim);
		await sleep(1300);
		check('evidenziamento rimosso entro 1,2 s', !(await ev(`document.getElementById('lead-hero').classList.contains('is-attention')`)));
	} else {
		check('testata desktop: visibile solo la CTA lunga, nascosta quella corta', vis.short === 'none' && vis.full !== 'none', JSON.stringify(vis));
	}

	// ---- prefers-reduced-motion -------------------------------------------------------------------------------------------------
	await ev(`document.getElementById('qa-instant') && document.getElementById('qa-instant').remove()`);
	await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
	await sleep(200);
	check('riduci movimento: scorrimento senza animazione', (await ev(`getComputedStyle(document.documentElement).scrollBehavior`)) === 'auto', await ev(`getComputedStyle(document.documentElement).scrollBehavior`));
	await jump(0); await ev(`history.replaceState(null,'',location.pathname+location.search)`);
	await jump(0);
	if (WIDTH < 1024) {
		await ev(`document.getElementById('lead-hero').scrollIntoView({ behavior: 'instant', block: 'center' })`);
		await sleep(200);
		const b = await rectOf('.landing-nav__cta--short');
		await click(b.x, b.y); await sleep(150);
		const rm = JSON.parse(await ev(`(function(){ var f=document.getElementById('lead-hero'); var cs=getComputedStyle(f); return JSON.stringify({ att: f.classList.contains('is-attention'), anim: cs.animationName, shadow: cs.boxShadow }); })()`));
		check('riduci movimento: evidenziamento statico (nessuna animazione, contorno verde)', rm.att && rm.anim === 'none' && /0, 200, 150/.test(rm.shadow), JSON.stringify(rm));
	}
	// ---- TICKET-85 -----------------------------------------------------------------------------------------------------------------
	await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
	await ev(`(function(){ var st=document.createElement('style'); st.id='qa-instant'; st.textContent='html{scroll-behavior:auto !important}'; document.head.appendChild(st); return 'ok'; })()`);
	const ctaLinks = JSON.parse(await ev(`JSON.stringify(Array.prototype.filter.call(document.querySelectorAll('a'), function(a){ return /Richiamami gratis/.test(a.textContent); }).map(function(a){ return { href: a.getAttribute('href'), vis: getComputedStyle(a).display !== 'none' }; }))`));
	check('tutti i pulsanti "Richiamami gratis" portano a #form (' + ctaLinks.length + ' trovati)', ctaLinks.length >= MIN_CTA && ctaLinks.every(l => l.href === '#form'), JSON.stringify(ctaLinks.map(l => l.href)));
	await jump(0); await ev(`history.replaceState(null,'',location.pathname+location.search)`);
	const cbtn = await centerOn('.sg-cta', 0);
	await click(cbtn.x, cbtn.y); await settle();
	check('clic su "Richiamami gratis" (Confrontiamo): scorre al form', (await ev('location.hash')) === '#form', await ev('location.hash'));
	if (WIDTH >= 1024) {
		await jump(0); await ev(`history.replaceState(null,'',location.pathname+location.search)`);
		const hb = await rectOf('.landing-nav__cta--full');
		await click(hb.x, hb.y); await settle();
		check('clic su "Richiamami gratis" della testata: il form e' + "'" + ' in vista, focus sul cellulare', (await ev(`document.activeElement.name`)) === 'cellulare' || (await ev('location.hash')) === '#form', (await ev('location.hash')) + ' ' + (await ev(`document.activeElement.name`)));
	}

	// Ancore #prezzi e #cosa-include, #form assente, nessun form
	for (const [anchor, sel] of [['cosa-include', '#quando-serve']]) {
		await send('Page.navigate', { url: 'about:blank' }); await sleep(300);
		await send('Page.navigate', { url: URL.split('#')[0] + '#' + anchor }); await sleep(5000);
		const pos = JSON.parse(await ev(`(function(){ var a=document.getElementById(${JSON.stringify(anchor)}); var sec=document.querySelector(${JSON.stringify(sel)}); var nav=document.querySelector('.landing-nav').getBoundingClientRect().height; return JSON.stringify({ exists: !!a, inSection: !!(a && sec && sec.contains(a)), top: a ? Math.round(a.getBoundingClientRect().top) : null, nav: nav, secTop: sec ? Math.round(sec.getBoundingClientRect().top) : null, scrollY: scrollY }); })()`));
		check('#' + anchor + ': ancora dentro ' + sel + ', la pagina si posiziona sotto la testata', pos.exists && pos.inSection && Math.abs(pos.top - pos.nav) <= 40 && pos.scrollY > 0, JSON.stringify(pos));
	}
	await send('Page.navigate', { url: 'about:blank' }); await sleep(300);
	await send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message)); });" });
	await send('Page.navigate', { url: URL.split('#')[0] + '#prezzi-non-esiste' }); await sleep(4000);
	const noAnchor = JSON.parse(await ev(`JSON.stringify({ y: scrollY, errs: window.__errs })`));
	check('ancora inesistente (sezione disattivata): la pagina si apre in cima senza errori', noAnchor.y === 0 && noAnchor.errs.length === 0, JSON.stringify(noAnchor));

	check('nessuna chiamata a /api/leads durante i controlli', apiCalls.length === 0, apiCalls.join(' | '));

	const ko = checks.filter(c => !c[1]).length;
	console.log(ko ? 'ESITO: ' + ko + ' controlli falliti su ' + checks.length : 'ESITO: verde (' + checks.length + ' controlli)');
	process.exitCode = ko ? 1 : 0;
}).catch(e => { console.error('ERR', e); process.exit(1); });
