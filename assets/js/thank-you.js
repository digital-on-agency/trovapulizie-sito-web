/**
 * Pagina thank-you (page-thank-you.php, TICKET-42, TICKET-159). Legge sessionStorage.tp_thankyou scritto da lead-form.js
 * e sceglie la vista:
 *  - callback (default): lead lasciato col solo cellulare, dati {fase:'contatto', landing, tipoPulizia, tipoCasa}.
 *    Il pulsante WhatsApp riceve il testo precompilato col tipo di pulizia; al clic parte marketing_click_whatsapp
 *    {landing, cta_position:'thank_you'}. Senza dati (apertura diretta, ricarica) resta valido col testo generico.
 *  - legacy: dati con email o coupon (form atomico del calcolatore, {email, coupon}): riepilogo della richiesta (le righe
 *    senza dato restano nascoste) e signup precompilato. "Crea account" spara marketing_thankyou_create_account_click
 *    {cta_position:'thank-you'} e porta al signup dell'app con ?email=; Google va al signup senza prefill.
 */
(function () {
	'use strict';

	var main = document.querySelector('main.ty');
	if (!main) return;
	var signup = main.getAttribute('data-signup-url') || '';
	var data = {};
	try { data = JSON.parse(sessionStorage.getItem('tp_thankyou') || '{}') || {}; } catch (e) { data = {}; }

	var legacy = !!(data.coupon || data.email);
	main.querySelectorAll('[data-ty-view]').forEach(function (el) {
		el.hidden = el.getAttribute('data-ty-view') !== (legacy ? 'legacy' : 'callback');
	});

	var wa = main.querySelector('[data-ty-wa]');
	if (wa && !legacy) {
		var base = wa.getAttribute('data-wa-base') || '';
		var tipo = data.tipoCasa || '';
		if (base && tipo) wa.href = base + '?text=' + encodeURIComponent('Ciao, ho appena chiesto un preventivo per ' + tipo + ': ecco le foto e i metri quadri.');
		wa.addEventListener('click', function () {
			if (window.tpTrack) window.tpTrack('marketing_click_whatsapp', { landing: data.landing || '', cta_position: 'thank_you' });
		});
	}

	['zona', 'tipoCasa', 'email'].forEach(function (k) {
		var row = main.querySelector('[data-row="' + k + '"]');
		var val = main.querySelector('[data-val="' + k + '"]');
		if (row && val && data[k]) { val.textContent = data[k]; row.hidden = false; }
	});
	if (data.coupon) { var c = main.querySelector('[data-val="coupon"]'); if (c) c.textContent = data.coupon; }

	var form = main.querySelector('[data-ty-form]');
	var input = form ? form.querySelector('input[name="email"]') : null;
	var verified = main.querySelector('[data-verified]');
	function syncVerified() { if (verified && input) verified.hidden = !(data.email && input.value.trim() === data.email); }
	if (input && data.email) { input.value = data.email; }
	if (input) { input.addEventListener('input', syncVerified); syncVerified(); }

	if (form) {
		form.addEventListener('submit', function (e) {
			e.preventDefault();
			var email = input ? input.value.trim() : '';
			if (window.tpTrack) window.tpTrack('marketing_thankyou_create_account_click', { cta_position: 'thank-you' });
			window.location.href = signup + (email ? (signup.indexOf('?') === -1 ? '?' : '&') + 'email=' + encodeURIComponent(email) : '');
		});
	}
})();
