/**
 * Modulo lead delle landing (ADR-004, TICKET-40/41/46; form a un campo da SPEC-form-sgrosso-un-campo, TICKET-158).
 * Nessuna libreria.
 *
 * Form a un campo [data-lead-form] (template-parts/lead-form.php), stesso contratto della SPA
 * (front-end/src/lib/marketing/leads.ts, SPEC-landing-sgrosso §2). Il visitatore lascia nome, zona, metri quadri (facoltativi) e cellulare:
 *   POST  {api}/api/leads                          contactOnly:true, nome, telefono, zona,
 *                                                  consentPrivacy:true, consentMarketing:false -> {contattoId, token}
 *   POST  {api}/api/leads/:contattoId/opportunita  token, tipo di pulizia della landing in datiPulizia, note con
 *                                                  l'etichetta del tipo e "form un campo"      -> {opportunitaId, token}
 * Al primo invio valido scatta una sola volta preventivo_sgrosso_submitted {landing, cta_position, tipoPulizia,
 * fase:'contatto'} (conversione Ads), poi sessionStorage tp_thankyou e navigazione a /thank-you/. Se la seconda chiamata
 * fallisce il Contatto resta e il visitatore va comunque alla thank-you; se fallisce la prima compare l'errore con
 * WhatsApp e fisso, senza evento, e un secondo invio non duplica un Contatto gia' creato.
 * Form atomico [data-lead-atomic] (calcolatore): POST {api}/api/leads con email, zona e note gia' nei campi.
 * Form B2B a un passo [data-lead-b2b] (landing Pulizie commerciali, SPEC-landing-sgrosso-commerciale §2): POST
 * {api}/api/leads con tipo b2b, telefono fisso o cellulare, zona, note = tipo di attivita', superficieMq facoltativa;
 * al 201 la card mostra la conferma al posto dei campi (nessuna thank-you) ed emette marketing_form_submit.
 *
 * Base URL dell'API in data-api sul form (Theme Options > Integrazioni).
 *
 * [ATTENZIONE] Valori delle opzioni e chiavi di datiPulizia sono quelli esatti del backend (typecast:false):
 * li legge dal DOM, non li riscrive. Il campo honeypot `website` compilato fa rispondere ok senza creare nulla.
 */
(function () {
	'use strict';

	var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
	var KNOWN_FAKE = { '3123456789': 1, '3123456780': 1, '3216549870': 1, '3000000000': 1 };
	var MSG_GENERIC = 'Invio non riuscito, riprova o chiamaci direttamente.';
	var MQ_MIN = 10, MQ_MAX = 500; // limiti dei metri quadri del calcolatore, per il precompilato
	var THANK_YOU = '/thank-you/';

	function track(name, params) { if (window.tpTrack) window.tpTrack(name, params); }
	function pageUrl() { return window.location.origin + window.location.pathname; }
	function utm() { return window.tpGetUtm ? window.tpGetUtm() : {}; }
	function gclid() { return window.tpGetGclid ? window.tpGetGclid() : undefined; }
	function phoneHref() { var a = document.querySelector('a[href^="tel:"]'); return a ? a.getAttribute('href') : ''; }

	/* ---- API ------------------------------------------------------------------------------------- */
	function apiBase(form) { return (form.getAttribute('data-api') || 'https://api.trovapulizie.com').replace(/\/+$/, ''); }

	function call(form, method, path, body) {
		return fetch(apiBase(form) + path, {
			method: method,
			cache: 'no-store',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		}).then(function (res) {
			return res.json().catch(function () { return {}; }).then(function (json) {
				if (res.ok) return json;
				var err = new Error(json && json.message ? json.message : 'HTTP ' + res.status);
				err.status = res.status;
				err.shown = res.status === 400 ? err.message : MSG_GENERIC;
				throw err;
			});
		}, function () {
			var err = new Error('network'); err.shown = MSG_GENERIC; throw err;
		});
	}

	/* ---- Validazioni ---------------------------------------------------------------------------- */
	function digits(s) { return (s || '').replace(/\D+/g, ''); }
	function isRepeated(d) { return /^(\d)\1+$/.test(d); }
	function isSequential(d) {
		var asc = true, desc = true;
		for (var i = 1; i < d.length; i++) {
			var a = +d[i - 1], b = +d[i];
			if (b !== (a + 1) % 10) asc = false;
			if (b !== (a + 9) % 10) desc = false;
		}
		return asc || desc;
	}
	// Numero locale normalizzato: via spazi, trattini, punti, parentesi e, con prefisso +39, anche "+39" e "0039"
	// scritti o incollati nel campo. Il valore inviato al backend resta prefisso + sole cifre, come prima.
	function localPhone(prefix, raw) {
		var s = (raw || '').replace(/[\s.\-()\u00a0]/g, '');
		if (prefix === '+39') s = s.replace(/^(\+39|0039)/, '');
		return digits(s);
	}
	function phoneOk(prefix, local) {
		var d = localPhone(prefix, local);
		if (prefix === '+39') {
			if (!/^3\d{8,9}$/.test(d)) return false; // solo mobile: il canale e' WhatsApp
			return !(isRepeated(d) || isSequential(d) || KNOWN_FAKE[d]);
		}
		return d.length >= 6 && d.length <= 15;
	}
	// Landing B2B: il recapito di un'attivita' e' spesso un fisso. Per +39 valgono fisso (0...) e cellulare (3...),
	// da 6 a 11 cifre, con gli stessi filtri anti-numeri finti; il backend non valida il formato.
	function phoneOkAny(prefix, local) {
		var d = digits(local);
		if (prefix === '+39') {
			if (!/^[03]\d{5,10}$/.test(d)) return false;
			return !(isRepeated(d) || isSequential(d) || KNOWN_FAKE[d]);
		}
		return d.length >= 6 && d.length <= 15;
	}

	/* ---- Errori a video ------------------------------------------------------------------------- */
	function setError(form, name, msg) {
		var box = form.querySelector('[data-error-for="' + name + '"]');
		if (box) box.textContent = msg || '';
		var field = form.querySelector('[data-field="' + name + '"]');
		if (field) field.classList.toggle('is-invalid', !!msg);
	}
	function clearErrors(form) {
		form.querySelectorAll('[data-error-for]').forEach(function (b) { b.textContent = ''; });
		form.querySelectorAll('.is-invalid').forEach(function (f) { f.classList.remove('is-invalid'); });
		showApiError(form, '');
	}
	function showApiError(form, msg, withPhone) {
		var box = form.querySelector('.lead-form__api-error');
		if (!box) return;
		box.textContent = '';
		if (!msg) { box.hidden = true; return; }
		box.appendChild(document.createTextNode(msg));
		var tel = phoneHref();
		if (withPhone && tel) {
			box.appendChild(document.createTextNode(' '));
			var a = document.createElement('a'); a.href = tel; a.textContent = 'Chiama ora'; box.appendChild(a);
		}
		box.hidden = false;
	}
	function focusFirstInvalid(form) {
		var f = form.querySelector('.is-invalid input, .is-invalid select');
		if (f) f.focus();
	}
	function val(form, name) { var el = form.querySelector('[name="' + name + '"]'); return el ? el.value.trim() : ''; }
	function checked(form, name) { var el = form.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : ''; }
	function isChecked(form, name) { var el = form.querySelector('input[name="' + name + '"]'); return !!(el && el.checked); }

	function busy(form, on) {
		var b = form.querySelector('[data-submit]');
		if (b) b.disabled = !!on;
		form.classList.toggle('is-busy', !!on);
	}

	function gotoThankYou(data) {
		try { sessionStorage.setItem('tp_thankyou', JSON.stringify(data)); } catch (e) {}
		window.location.href = THANK_YOU;
	}

	/* ---- Form a un campo (landing Sgrosso) ------------------------------------------------------- */
	// Il lead nasce al primo invio valido con le due chiamate di sempre: POST /api/leads (contactOnly) e POST
	// /api/leads/:contattoId/opportunita. Nome, zona, metri quadri facoltativi e cellulare: niente email.
	function initOneField(form) {
		var landing = form.getAttribute('data-landing') || '';
		var ctaPosition = form.getAttribute('data-cta-position') || 'hero';
		var fired = false;
		var state = { contattoId: '', contattoToken: '', opportunitaId: '', opportunitaToken: '', mq: 0, extra: 0 };
		var tipi = {};
		try { tipi = JSON.parse(form.getAttribute('data-tipi') || '{}') || {}; } catch (e) {}

		function tipoPulizia() { return val(form, 'tipoPulizia'); }
		function tipoPuliziaLabel() { var el = form.querySelector('input[name="tipoPulizia"]'); return el ? (el.getAttribute('data-label') || el.value) : ''; }
		function telefono() { var pf = val(form, 'prefisso'); return pf + localPhone(pf, val(form, 'cellulare')); }

		function note() {
			var parts = [tipoPuliziaLabel() || 'Sgrosso casa', 'form un campo'];
			if (state.mq) parts.push(state.mq + 'mq (calcolatore)');
			if (state.extra) parts.push(state.extra + ' extra');
			return parts.join(' · ');
		}

		// Cellulare: errore specifico per i numeri italiani (con il fisso del team come link), generico per gli altri prefissi.
		function setPhoneError() {
			var box = form.querySelector('[data-error-for="cellulare"]');
			var field = form.querySelector('[data-field="cellulare"]');
			if (!box) return;
			box.textContent = '';
			if (val(form, 'prefisso') !== '+39') { box.textContent = 'Numero non valido'; }
			else {
				var label = form.getAttribute('data-phone-label') || '06 9151 6075';
				var href = form.getAttribute('data-phone-href') || 'tel:+390691516075';
				box.appendChild(document.createTextNode('Inserisci un cellulare italiano (inizia con 3): ti scriviamo su WhatsApp. Se hai solo un fisso, chiamaci al '));
				var a = document.createElement('a'); a.href = href; a.textContent = label;
				box.appendChild(a);
			}
			if (field) field.classList.add('is-invalid');
		}
		// showEmpty: all'uscita dal campo vuoto non si segnala nulla (si attraversa il form con il Tab), all'invio si.
		function validatePhone(showEmpty) {
			var raw = val(form, 'cellulare');
			if (!raw) {
				if (!showEmpty) { setError(form, 'cellulare', ''); return true; }
				setError(form, 'cellulare', 'Numero obbligatorio'); return false;
			}
			if (!phoneOk(val(form, 'prefisso'), raw)) { setPhoneError(); return false; }
			setError(form, 'cellulare', '');
			return true;
		}
		(function () {
			var inp = form.querySelector('input[name="cellulare"]');
			var pre = form.querySelector('select[name="prefisso"]');
			if (inp) {
				inp.addEventListener('blur', function () { validatePhone(false); });
				// L'errore sparisce appena il valore diventa valido; mentre si digita non ne compare uno nuovo.
				inp.addEventListener('input', function () {
					if (inp.closest('[data-field]').classList.contains('is-invalid') && phoneOk(val(form, 'prefisso'), inp.value)) setError(form, 'cellulare', '');
				});
			}
			if (pre) pre.addEventListener('change', function () { if (val(form, 'cellulare')) validatePhone(false); });
		})();

		// Errore di invio (rete, 5xx): messaggio con i due recapiti. Un 400 mostra il messaggio del server.
		function showSendError(err) {
			if (err && err.status === 400) { showApiError(form, err.shown); return; }
			var box = form.querySelector('.lead-form__api-error');
			if (!box) return;
			box.textContent = '';
			box.appendChild(document.createTextNode('Non siamo riusciti a inviare: riprova o scrivici su '));
			var wa = form.getAttribute('data-wa-href');
			if (wa) { var a = document.createElement('a'); a.href = wa; a.textContent = 'WhatsApp'; box.appendChild(a); }
			else box.appendChild(document.createTextNode('WhatsApp'));
			box.appendChild(document.createTextNode(' o chiamaci al '));
			var t = document.createElement('a'); t.href = form.getAttribute('data-phone-href') || 'tel:+390691516075'; t.textContent = form.getAttribute('data-phone-label') || '06 9151 6075'; box.appendChild(t);
			box.appendChild(document.createTextNode('.'));
			box.hidden = false;
		}

		// Nascono Contatto e Opportunita'. Il recapito e' acquisito col primo POST: se il secondo fallisce il Contatto
		// resta e la conversione scatta comunque (il team lo vede in Airtable). Se il primo e' gia' riuscito (stato
		// conservato) un secondo invio non crea un Contatto doppio.
		function submitLead() {
			var p = Promise.resolve();
			if (!state.contattoId) {
				var body = Object.assign({
					tipo: 'b2c', nome: val(form, 'nome'), telefono: telefono(), zona: val(form, 'zona'),
					consentPrivacy: true, consentMarketing: false, honeypot: val(form, 'website'),
					contactOnly: true, pageUrl: pageUrl()
				}, utm());
				p = call(form, 'POST', '/api/leads', body).then(function (r) {
					if (r && r.contattoId && r.token) { state.contattoId = r.contattoId; state.contattoToken = r.token; }
				});
			}
			return p.then(function () {
				if (!state.contattoId || !state.contattoToken || state.opportunitaId) return null;
				var body = {
					token: state.contattoToken, tipo: 'b2c', zona: val(form, 'zona'), note: note(),
					superficieMq: val(form, 'mq') || undefined,
					datiPulizia: { tipoPulizia: tipoPulizia(), _step: 1, _completo: false }, gclid: gclid(), pageUrl: pageUrl()
				};
				return call(form, 'POST', '/api/leads/' + encodeURIComponent(state.contattoId) + '/opportunita', body).then(function (r) {
					if (r && r.opportunitaId && r.token) { state.opportunitaId = r.opportunitaId; state.opportunitaToken = r.token; }
				}, function () { /* l'opportunita' si recupera dal Contatto: il visitatore va comunque alla thank-you */ });
			}).then(function () {
				if (!fired) {
					fired = true;
					track('preventivo_sgrosso_submitted', { landing: landing, cta_position: ctaPosition, tipoPulizia: tipoPulizia(), fase: 'contatto' });
				}
				gotoThankYou({ fase: 'contatto', landing: landing, tipoPulizia: tipoPulizia(), tipoCasa: tipoPuliziaLabel() });
			});
		}

		// Precompilazione dal calcolatore (TICKET-85): window.tpLeadFormPrefill(form, {tipo, mq, extra}). Tipo = etichetta o
		// chiave del tipo di intervento; mq (10-500) ed extra non hanno un campo: vanno nelle note dell'Opportunita'.
		// Dopo l'invio il lead esiste gia': ritorna false.
		form.tpPrefill = function (d) {
			if (state.contattoId) return false;
			d = d || {};
			if (d.tipo) {
				var want = String(d.tipo).trim().toLowerCase();
				var hidden = form.querySelector('input[name="tipoPulizia"]');
				Object.keys(tipi).forEach(function (k) {
					if (hidden && (k.toLowerCase() === want || String(tipi[k]).toLowerCase() === want)) { hidden.value = k; hidden.setAttribute('data-label', tipi[k]); }
				});
			}
			var mq = parseInt(d.mq, 10);
			var mqClamped = isNaN(mq) ? 0 : Math.min(MQ_MAX, Math.max(MQ_MIN, mq));
			var mqInput = form.querySelector('input[name="mq"]');
			if (mqInput && mqClamped) mqInput.value = String(mqClamped);
			state.mq = mqInput ? 0 : mqClamped;
			state.extra = Math.max(0, parseInt(d.extra, 10) || 0);
			clearErrors(form);
			return true;
		};

		form.addEventListener('submit', function (e) {
			e.preventDefault();
			if (form.classList.contains('is-busy')) return;
			clearErrors(form);
			var ok = true;
			if (!val(form, 'nome')) { setError(form, 'nome', 'Nome obbligatorio'); ok = false; }
			if (!val(form, 'zona')) { setError(form, 'zona', 'Indica zona o CAP'); ok = false; }
			var mqv = val(form, 'mq');
			if (mqv && (!/^\d+$/.test(mqv) || +mqv < MQ_MIN || +mqv > MQ_MAX)) { setError(form, 'mq', 'Inserisci un valore tra ' + MQ_MIN + ' e ' + MQ_MAX + ' mq'); ok = false; }
			if (!validatePhone(true)) ok = false;
			if (!ok) { focusInvalid(); return; }
			busy(form, true);
			submitLead().catch(showSendError).finally(function () { busy(form, false); });
		});

		// Il primo controllo del campo telefono e' il prefisso: il focus deve andare al numero.
		function focusInvalid() {
			var f = form.querySelector('.is-invalid input:not([type="hidden"])') || form.querySelector('.is-invalid select');
			if (f) f.focus();
		}
	}

	/* ---- Form atomico (calcolatore) -------------------------------------------------------------- */
	function initAtomic(form) {
		var landing = form.getAttribute('data-landing') || '';
		var formName = form.getAttribute('data-form') || 'calcolatore';
		form.addEventListener('submit', function (e) {
			e.preventDefault();
			if (form.classList.contains('is-busy')) return;
			clearErrors(form);
			var ok = true;
			if (!val(form, 'email')) { setError(form, 'email', 'Email obbligatoria'); ok = false; }
			else if (!EMAIL_RE.test(val(form, 'email'))) { setError(form, 'email', 'Email non valida'); ok = false; }
			if (!isChecked(form, 'consentPrivacy')) { setError(form, 'consentPrivacy', 'Devi accettare la Privacy Policy per continuare'); ok = false; }
			if (!ok) { focusFirstInvalid(form); return; }
			var body = Object.assign({
				tipo: 'b2c', email: val(form, 'email'), zona: val(form, 'zona') || 'Non specificata (calcolatore)', note: val(form, 'note'),
				consentPrivacy: true, consentMarketing: false, honeypot: val(form, 'website'), pageUrl: pageUrl(), gclid: gclid()
			}, utm());
			busy(form, true);
			call(form, 'POST', '/api/leads', body).then(function () {
				track('marketing_form_submit', { landing: landing, form: formName });
				gotoThankYou({ email: val(form, 'email') });
			}).catch(function (err) { showApiError(form, err.shown || MSG_GENERIC, err.status !== 400 && err.status !== 413); }).finally(function () { busy(form, false); });
		});
	}

	/* ---- Form B2B a un passo (landing Pulizie commerciali) ------------------------------------- */
	function initB2B(form) {
		var landing = form.getAttribute('data-landing') || '';
		var ctaPosition = form.getAttribute('data-cta-position') || 'hero';
		var formName = form.getAttribute('data-form') || 'b2b';
		var other = form.querySelector('[data-other-field]');
		var otherInput = other ? other.querySelector('input') : null;

		function selected() { return form.querySelector('input[name="tipoAttivita"]:checked'); }
		function isOther() { var s = selected(); return !!(s && s.getAttribute('data-other') === '1'); }
		function syncOther(focus) {
			if (!other) return;
			var on = isOther();
			other.hidden = !on;
			if (!on) setError(form, 'tipoAttivitaAltro', '');
			else if (focus && otherInput) otherInput.focus();
		}
		form.querySelectorAll('input[name="tipoAttivita"]').forEach(function (r) {
			r.addEventListener('change', function () { syncOther(true); });
		});
		syncOther(false);

		function done() {
			form.classList.add('is-done');
			form.querySelectorAll('.lead-form__step, .lead-form__actions, .lead-form__note, .lead-form__urgency').forEach(function (el) { el.hidden = true; });
			var box = form.querySelector('[data-done]');
			if (box) { box.hidden = false; box.focus(); }
		}

		form.addEventListener('submit', function (e) {
			e.preventDefault();
			if (form.classList.contains('is-busy')) return;
			clearErrors(form);
			var ok = true;
			var tipo = checked(form, 'tipoAttivita');
			var leadTipo = (selected() && selected().getAttribute('data-tipo')) || 'b2b';
			if (form.querySelector('input[name="tipoAttivita"]') && !tipo) { setError(form, 'tipoAttivita', form.getAttribute('data-chooser-error') || 'Scegli il tipo di attività'); ok = false; }
			else if (isOther()) {
				tipo = val(form, 'tipoAttivitaAltro');
				if (!tipo) { setError(form, 'tipoAttivitaAltro', 'Scrivi che attività è'); ok = false; }
			}
			var mq = val(form, 'superficieMq');
			if (mq && !/^\d{1,6}$/.test(mq)) { setError(form, 'superficieMq', 'Solo numeri'); ok = false; }
			if (!val(form, 'zona')) { setError(form, 'zona', 'Indica zona o CAP'); ok = false; }
			var prefix = val(form, 'prefisso') || '+39';
			if (!val(form, 'telefono')) { setError(form, 'telefono', 'Telefono obbligatorio'); ok = false; }
			else if (!phoneOkAny(prefix, val(form, 'telefono'))) { setError(form, 'telefono', 'Numero non valido'); ok = false; }
			var email = form.querySelector('input[name="email"]') ? val(form, 'email') : '';
			if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError(form, 'email', 'Email non valida'); ok = false; }
			if (!isChecked(form, 'consentPrivacy')) { setError(form, 'consentPrivacy', 'Devi accettare la Privacy Policy per continuare'); ok = false; }
			if (!ok) { focusFirstInvalid(form); return; }
			var body = Object.assign({
				tipo: leadTipo, telefono: prefix + digits(val(form, 'telefono')), zona: val(form, 'zona'), note: (form.getAttribute('data-note-prefix') || '') + tipo,
				consentPrivacy: true, consentMarketing: isChecked(form, 'consentMarketing'), honeypot: val(form, 'website'), pageUrl: pageUrl(), gclid: gclid()
			}, utm());
			if (mq) body.superficieMq = mq;
			if (email) body.email = email;
			busy(form, true);
			call(form, 'POST', '/api/leads', body).then(function () {
				track('marketing_form_submit', { landing: landing, form: formName, cta_position: ctaPosition });
				done();
			}).catch(function (err) { showApiError(form, err.shown || MSG_GENERIC, err.status !== 400 && err.status !== 413); }).finally(function () { busy(form, false); });
		});
	}

	window.tpLeadFormPrefill = function (form, data) { return !!(form && typeof form.tpPrefill === 'function' && form.tpPrefill(data)); };
	document.querySelectorAll('[data-lead-form]').forEach(initOneField);
	document.querySelectorAll('[data-lead-atomic]').forEach(initAtomic);
	document.querySelectorAll('[data-lead-b2b]').forEach(initB2B);

	// CTA della testata con data-form-focus (TICKET-86): se il form e' gia' visibile a schermo il tocco non scorre
	// (non c'e' dove andare, e prima non succedeva nulla): porta il focus sul primo campo del passo corrente e
	// evidenzia il form per 1,2 s (classe .is-attention; con prefers-reduced-motion il CSS la rende statica).
	// Se il form non e' visibile resta il comportamento del link: scorre a #form.
	(function () {
		var timer = null;
		function formOf(a) {
			var hash = (a.getAttribute('href') || '').split('#')[1];
			var box = hash ? document.getElementById(hash) : null;
			return box ? (box.matches('[data-lead-form]') ? box : box.querySelector('[data-lead-form]')) : null;
		}
		function mostlyVisible(el) {
			var r = el.getBoundingClientRect();
			var vh = window.innerHeight || document.documentElement.clientHeight;
			var shown = Math.min(r.bottom, vh) - Math.max(r.top, 0);
			return shown >= Math.min(r.height, vh) * 0.5;
		}
		function firstField(form) {
			var step = form.querySelector('[data-step]:not([hidden])') || form;
			return step.querySelector('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]):not([type="range"]):not([type="file"])') || step.querySelector('input:not([type="hidden"])');
		}
		document.addEventListener('click', function (e) {
			var a = e.target && e.target.closest ? e.target.closest('a[data-form-focus]') : null;
			if (!a) return;
			var form = formOf(a);
			if (!form || !mostlyVisible(form)) return;
			e.preventDefault();
			var f = firstField(form);
			if (f) f.focus();
			form.classList.add('is-attention');
			clearTimeout(timer);
			timer = setTimeout(function () { form.classList.remove('is-attention'); }, 1200);
		});
	})();

	// CTA con data-preselect (tab "Per chi" della landing zanzare, TICKET-74): sceglie la voce nel form di arrivo.
	// Il form e' il primo [data-lead-b2b] dentro l'ancora del link (#form), o l'ancora stessa.
	document.addEventListener('click', function (e) {
		var a = e.target && e.target.closest ? e.target.closest('a[data-preselect]') : null;
		if (!a) return;
		var hash = (a.getAttribute('href') || '').split('#')[1];
		var box = hash ? document.getElementById(hash) : null;
		var form = box ? (box.matches('[data-lead-b2b]') ? box : box.querySelector('[data-lead-b2b]')) : null;
		if (!form) return;
		form.querySelectorAll('input[name="tipoAttivita"]').forEach(function (r) {
			if (r.value === a.getAttribute('data-preselect')) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
		});
	});
})();
