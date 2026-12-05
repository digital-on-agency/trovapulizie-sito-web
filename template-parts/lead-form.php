<?php
/**
 * Form lead delle landing Sgrosso a un passo (SPEC-form-sgrosso-un-campo, TICKET-158; ADR-004): nome, zona o CAP,
 * metri quadri (facoltativi) e cellulare. Tipo di pulizia = quello della landing (campo nascosto), privacy come
 * riga di testo sotto il pulsante (nessuna casella). Nessuna email.
 * Il comportamento (validazione del cellulare, le due chiamate alle rotte /api/leads, evento dataLayer, passaggio
 * alla thank-you) vive in assets/js/lead-form.js.
 * Senza JavaScript il bottone non fa nulla: e' voluto, il contratto dell'API richiede due chiamate con token e
 * non e' esprimibile come submit HTML.
 *
 * Il tipo di pulizia e' la chiave del backend (typecast:false, SPEC-landing-sgrosso §2): non cambiarla senza il
 * backend. `data-tipi` porta la mappa chiave -> etichetta per il precompilato del calcolatore (tpLeadFormPrefill).
 *
 * Args: id (prefisso degli id interni, obbligatorio e unico in pagina), cta_position (hero|bottom), landing,
 * default_tipo (chiave del tipo di pulizia della landing), title e subtitle (testata del form), cta_label (bottone),
 * privacy_url, phone_label (fisso del team citato negli errori; il link tel: si ricava dalle cifre, prefisso +39),
 * wa_href (link WhatsApp senza testo, citato nell'errore di invio; default il numero dei canali pubblici).
 */
$args = wp_parse_args( $args ?? array(), array(
	'id'           => 'lead',
	'cta_position' => 'hero',
	'landing'      => 'sgrosso-casa',
	'default_tipo' => 'post-ristrutturazione',
	'title'        => 'Ti richiamiamo noi',
	'subtitle'     => 'Lascia il tuo cellulare: ti chiamiamo per il sopralluogo gratuito.',
	'cta_label'    => 'Richiamami gratis',
	'privacy_url'  => home_url( '/privacy/' ),
	'phone_label'  => '06 9151 6075',
	'wa_href'      => '',
) );
$p = $args['id'];

$prefissi = array( '+39' => 'IT +39', '+41' => 'CH +41', '+33' => 'FR +33', '+34' => 'ES +34', '+44' => 'UK +44', '+49' => 'DE +49', '+40' => 'RO +40' );
$tipi_pulizia = array(
	'post-ristrutturazione' => 'Post-ristrutturazione',
	'trasloco'              => 'Trasloco',
	'fine-affitto'          => 'Fine affitto',
	'prima-pulizia-a-fondo' => 'Prima pulizia a fondo',
);
$tipo_key   = isset( $tipi_pulizia[ $args['default_tipo'] ] ) ? $args['default_tipo'] : 'post-ristrutturazione';
$wa_parts   = tp_whatsapp_parts( TP_CT_WHATSAPP );
$wa_href    = $args['wa_href'] ? $args['wa_href'] : ( $wa_parts ? $wa_parts['link'] : '' );
?>
<form class="lead-form lead-form--one" id="<?php echo esc_attr( $p ); ?>" data-lead-form data-api="<?php echo esc_attr( tp_api_base() ); ?>" data-cta-position="<?php echo esc_attr( $args['cta_position'] ); ?>" data-landing="<?php echo esc_attr( $args['landing'] ); ?>" data-phone-label="<?php echo esc_attr( $args['phone_label'] ); ?>" data-phone-href="<?php echo esc_attr( 'tel:+39' . preg_replace( '/\D+/', '', $args['phone_label'] ) ); ?>" data-wa-href="<?php echo esc_attr( $wa_href ); ?>" data-tipi="<?php echo esc_attr( wp_json_encode( $tipi_pulizia, JSON_UNESCAPED_UNICODE ) ); ?>" novalidate>
	<input class="lead-form__hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
	<input type="hidden" name="tipoPulizia" value="<?php echo esc_attr( $tipo_key ); ?>" data-label="<?php echo esc_attr( $tipi_pulizia[ $tipo_key ] ); ?>">

	<fieldset class="lead-form__step" data-step="1">
		<legend class="lead-form__title"><?php echo esc_html( $args['title'] ); ?></legend>
		<?php if ( $args['subtitle'] ) : ?><p class="lead-form__sub"><?php echo esc_html( $args['subtitle'] ); ?></p><?php endif; ?>

		<div class="tp-field" data-field="nome">
			<div class="tp-field__box">
				<input id="<?php echo esc_attr( $p ); ?>-nome" name="nome" type="text" placeholder=" " autocomplete="name" required>
				<label for="<?php echo esc_attr( $p ); ?>-nome">Nome *</label>
			</div>
			<p class="tp-field__error" data-error-for="nome" aria-live="polite"></p>
		</div>

		<div class="tp-field" data-field="zona">
			<div class="tp-field__box">
				<input id="<?php echo esc_attr( $p ); ?>-zona" name="zona" type="text" placeholder=" " autocomplete="off" required>
				<label for="<?php echo esc_attr( $p ); ?>-zona">Zona o CAP *</label>
			</div>
			<p class="tp-field__error" data-error-for="zona" aria-live="polite"></p>
		</div>

		<div class="tp-field" data-field="mq">
			<div class="tp-field__box">
				<input id="<?php echo esc_attr( $p ); ?>-mq" name="mq" type="number" inputmode="numeric" min="10" max="500" placeholder=" ">
				<label for="<?php echo esc_attr( $p ); ?>-mq">Metri quadri (facoltativo)</label>
			</div>
			<p class="tp-field__error" data-error-for="mq" aria-live="polite"></p>
		</div>

		<div class="tp-field tp-field--phone" data-field="cellulare">
			<div class="tp-field__box">
				<span class="tp-field__prefix">
					<select name="prefisso" aria-label="Prefisso internazionale">
						<?php foreach ( $prefissi as $val => $label ) : ?>
							<option value="<?php echo esc_attr( $val ); ?>"<?php selected( $val, '+39' ); ?>><?php echo esc_html( $label ); ?></option>
						<?php endforeach; ?>
					</select>
					<?php echo tp_icon_span( 'assets/icons/chevron.svg', 'tp-field__chevron' ); ?>
				</span>
				<span class="tp-field__sep" aria-hidden="true"></span>
				<span class="tp-field__num">
					<input id="<?php echo esc_attr( $p ); ?>-cellulare" name="cellulare" type="tel" inputmode="tel" placeholder=" " autocomplete="tel-national" required>
					<label for="<?php echo esc_attr( $p ); ?>-cellulare">Cellulare *</label>
				</span>
			</div>
			<p class="tp-field__error" data-error-for="cellulare" aria-live="polite"></p>
		</div>
	</fieldset>

	<p class="lead-form__api-error" role="alert" hidden></p>

	<div class="lead-form__actions">
		<button type="submit" class="tp-btn tp-btn--primary lead-form__submit" data-submit><?php echo esc_html( $args['cta_label'] ); ?></button>
	</div>
	<p class="lead-form__privacy">Inviando accetti l'<a href="<?php echo esc_url( $args['privacy_url'] ); ?>" target="_blank" rel="noopener">informativa privacy</a>.</p>
</form>
