/**
 * Minimal stand-in for mw.libs.confirmEdit.CaptchaWidget (from ConfirmEdit's
 * ext.confirmEdit.CaptchaWidget module), which isn't available in the jsdom
 * test environment. Mirrors just enough of the real contract (see
 * https://gerrit.wikimedia.org/g/mediawiki/extensions/ConfirmEdit/+/master/resources/libs/ext.confirmEdit.CaptchaWidget.js)
 * for tests to drive the CAPTCHA flow without a real FancyCaptcha/hCaptcha backend.
 */
module.exports = class MockCaptchaWidget {
    /**
     * @param {CaptchaWidgetConfig} config
     */
    constructor( config ) {
        this.config = config || {};
        this.captchaId = '';
        this.captchaWord = 'mock-captcha-response';
        this.captchaRendered = false;
    }

    /**
     * @param {Object} [captchaData]
     * @return {Promise<boolean>}
     */
    updateForFailure( captchaData ) {
        if ( !captchaData ) {
            return Promise.resolve( false );
        }
        this.config.type = ( captchaData.type || 'fancycaptcha' ).toLowerCase();
        this.captchaId = captchaData.id || '';
        return Promise.resolve( false );
    }

    /**
     * @return {Promise<void>}
     */
    renderCaptcha() {
        this.captchaRendered = true;
        return Promise.resolve();
    }

    /**
     * @return {Promise<CaptchaSubmissionData>}
     */
    getCaptchaDataForSubmission() {
        return Promise.resolve( {
            captchaid: this.captchaId,
            captchaword: this.captchaWord
        } );
    }
};
