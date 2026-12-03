// QA di TICKET-162: nessun coupon "-30 euro" e promesse di risposta in 1 ora sempre "negli orari di servizio".
//   node tools/qa-no-coupon.js <chrome-bin> <base-url> [larghezze=390,1440]
// Pagine: landing Sgrosso (sgrosso-casa e sgrosso-post-ristrutturazione), /roma/prezzi-pulizie/ e /thank-you/ nelle due
// viste (callback senza dati, legacy con l'email del calcolatore in sessionStorage). Per ogni pagina e larghezza legge il
// testo visibile, la meta description, il title, Open Graph e JSON-LD e verifica:
//   - nessuna occorrenza di "-30" ne di "30 euro";
//   - nessuna banda o riga coupon nel DOM (.sg-coupon, .sg-calc__coupon, .ty__coupon, [data-val=coupon]);
//   - ogni "entro 1 ora" / "in 1 ora" / "in 1h" e seguito da "negli orari di servizio".
// Nessuna chiamata a /api/leads e nessun lead: sola lettura delle pagine. Esce con 1 se un controllo fallisce.
const { withChrome } = require('./lib/cdp');
const [BIN, BASE, WIDTHS_ARG] = process.argv.slice(2, 5);
const WIDTHS = (WIDTHS_ARG || '390,1440').split(',').map(Number);
const checks = [];
function check(name, ok, detail) { checks.push([name, ok]); console.log((ok ? 'OK  ' : 'KO  ') + name + (detail ? '  [' + String(detail).slice(0, 260) + ']' : '')); }

const PAGES = [
	{ name: 'sgrosso-casa', path: '/roma/sgrosso-casa/' },
	{ name: 'sgrosso-post-ristrutturazione', path: '/roma/sgrosso-post-ristrutturazione/' },
	{ name: 'prezzi-pulizie', path: '/roma/prezzi-pulizie/' },
	{ name: 'thank-you (callback)', path: '/thank-you/' },
	{ name: 'thank-you (legacy)', path: '/thank-you/', legacy: true }
];
const READ = `(function(){
	var meta = function(sel){ var e = document.querySelector(sel); return e ? (e.getAttribute('content') || '') : ''; };
	var ld = Array.prototype.map.call(document.querySelectorAll('script[type="application/ld+json"]'), function(s){ return s.textContent; }).join(' ');
	var shown = Array.prototype.filter.call(document.querySelectorAll('[data-ty-view]'), function(e){ return e.offsetParent !== null; });
	return JSON.stringify({
		text: document.body.innerText + ' ' + Array.prototype.map.call(document.querySelectorAll('[hidden]'), function(e){ return e.textContent; }).join(' '),
		meta: [document.title, meta('meta[name="description"]'), meta('meta[property="og:description"]'), meta('meta[property="og:title"]'), meta('meta[name="twitter:description"]'), ld].join(' | '),
		dom: document.querySelectorAll('.sg-coupon, .sg-calc__coupon, .ty__coupon, [data-val="coupon"], .lead-form__coupon').length,
		view: shown.length ? shown.map(function(e){ return e.getAttribute('data-ty-view'); }).filter(function(v, i, a){ return a.indexOf(v) === i; }).join('+') : ''
	});
})()`;

function problems(text) {
	const out = [];
	const t = text.replace(/\s+/g, ' ');
	if (/(?<![\d\w])[-\u2212\u2013]\s?30\s?(€|euro|\b)|\b30\s?(€|euro)/i.test(t)) out.push('compare "-30"/"30 euro"');
	const re = /(entro|in)\s+(1\s?ora|1\s?h\b)/gi;
	let m;
	while ((m = re.exec(t))) {
		if (!/^\s+negli orari di servizio/i.test(t.slice(m.index + m[0].length))) out.push('promessa senza orari: "' + t.slice(Math.max(0, m.index - 20), m.index + m[0].length + 30) + '"');
	}
	return out;
}

(async () => {
	for (const w of WIDTHS) {
		for (const pg of PAGES) {
			await new Promise((resolve) => {
				withChrome(BIN, BASE + pg.path, { port: 9360 + (w % 50), width: w, mobile: w < 800, height: w < 800 ? 844 : 980 }, async ({ send, ev, sleep }) => {
					if (pg.legacy) {
						for (let i = 0; i < 20; i++) {
							if (await ev(`document.readyState === 'complete' && location.pathname === '/thank-you/'`)) break;
							await sleep(500);
						}
						await ev(`sessionStorage.setItem('tp_thankyou', JSON.stringify({ email: 'qa@example.com' })); setTimeout(function(){ location.reload(); }, 50); 'ok'`);
					}
					await sleep(3500);
					// Con la VPS carica la ricarica puo' finire dopo l'attesa fissa: per la vista legacy si aspetta (fino a 12 s)
					// che la pagina mostri davvero quella vista, poi si legge.
					if (pg.legacy) {
						for (let i = 0; i < 15; i++) {
							const v = JSON.parse(await ev(READ)).view;
							if (v === 'legacy') break;
							await sleep(800);
						}
					}
					const r = JSON.parse(await ev(READ));
					const label = pg.name + ' a ' + w;
					check(label + ': nessun "-30", nessuna promessa senza orari nel testo', problems(r.text).length === 0, problems(r.text).join(' ; '));
					check(label + ': meta description, title, OG e JSON-LD senza "-30" e senza promesse senza orari', problems(r.meta).length === 0, problems(r.meta).join(' ; '));
					check(label + ': nessuna banda o riga coupon nel DOM', r.dom === 0, r.dom);
					if (pg.name.indexOf('thank-you') === 0) check(label + ': vista attiva ' + (pg.legacy ? 'legacy' : 'callback'), r.view === (pg.legacy ? 'legacy' : 'callback'), r.view);
				}).catch((e) => { check(pg.name + ' a ' + w + ': esecuzione', false, e && e.message); }).finally(resolve);
			});
		}
	}
	const ko = checks.filter(c => !c[1]).length;
	console.log(ko ? 'ESITO: ' + ko + ' controlli falliti su ' + checks.length : 'ESITO: verde (' + checks.length + ' controlli)');
	process.exit(ko ? 1 : 0);
})();
