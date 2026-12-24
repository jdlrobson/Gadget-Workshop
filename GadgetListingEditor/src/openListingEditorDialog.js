const dialog = require( './dialogs.js' );
const ListingEditorFormDialog = require( './components/ListingEditorFormDialog.js' );
const getListingWikitextBraces = require( './getListingWikitextBraces' );
const saveForm = require( './saveForm' );
const { EDITOR_CLOSED_SELECTOR } = require( './selectors.js' );
const { MODE_ADD, MODE_EDIT } = require( './mode.js' );
const { fixupFormValues } = require( './fixupFormValues.js' );
const stripComments = require( './stripComments.js' );
const isCustomListingType = require( './isCustomListingType.js' );
const formToText = require( './formToText.js' );
const wikiTextToListing = require( './wikiTextToListing.js' );
const { translate } = require( './translate.js' );
const { getSectionText, setSectionText } = require( './currentEdit' );
const { getConfig } = require( './Config' );
const listingTemplateAsMapToEnglish = require( './listingTemplateAsMapToEnglish' );

/**
 * @typedef {Object} ListingEditorDialogOptions
 * @property {string[]} telephoneCodes
 * @property {string[]} NATL_CURRENCY
 */
/**
 * This method is called asynchronously after the initListingEditorDialog()
 * method has retrieved the existing wiki section content that the
 * listing is being added to (and that contains the listing wiki syntax
 * when editing).
 *
 * @param {string} mode
 * @param {number} sectionNumber
 * @param {number} listingIndex
 * @param {string} listingType
 * @param {ListingEditorDialogOptions} options
 */
var openListingEditorDialog = function(mode, sectionNumber, listingIndex, listingType, {
    telephoneCodes,
    NATL_CURRENCY
}) {
     const {
        LISTING_TYPE_PARAMETER,
        SPECIAL_CHARS,
        LISTING_TEMPLATE_PARAMETERS,
        SUPPORTED_SECTIONS,
        SHOW_LAST_EDITED_FIELD
    } = getConfig();

    setSectionText(
        stripComments(
            getSectionText()
        )
    );
    var /** @type {Object<String,string>} */listingTemplateAsMap,
        /** @type {string} */listingTemplateWikiSyntax;
    if (mode == MODE_ADD) {
        listingTemplateAsMap = {};
        listingTemplateAsMap[LISTING_TYPE_PARAMETER] = listingType;
    } else {
        listingTemplateWikiSyntax = getListingWikitextBraces(listingIndex);
        listingTemplateAsMap = wikiTextToListing(listingTemplateWikiSyntax);
        listingType = listingTemplateAsMap[LISTING_TYPE_PARAMETER];
    }
    // modal form - must submit or cancel
    const dialogTitleSuffix = window.__USE_LISTING_EDITOR_BETA__ ? 'Beta' : '';

    /**
     * @type {[string, boolean, number]|null}
     */
    let captchaSaveArgs;

    /**
     * @param {Function} setCaptcha
     * @param {Function} reset
     * @return {Function}
     */
    const handleCaptchaError = ( setCaptcha, reset ) => {
        /**
         * @param {Object} options
         * @param {MwApiEditObjResponse} options.edit
         * @param {[string, boolean, number]} options.args
         */
        return ( { edit, args } ) => {
            if ( edit && edit.captcha ) {
                captchaSaveArgs = args;
                setCaptcha( edit.captcha );
            } else {
                reset();
            }
        };
    };

   /**
    * @param {CaptchaSubmissionData} captchaData
     * @param {Function} setCaptcha
     * @param {Function} closeAction
     */
    const onCaptchaSubmit = ( captchaData, setCaptcha, closeAction ) => {
        if ( captchaSaveArgs ) {
            /** @type {[string, boolean, number, CaptchaSubmissionData]} */
            const args = [ ...captchaSaveArgs, captchaData ];
            // hide the CAPTCHA pane and show the generic "saving" spinner
            // while this attempt is in flight
            setCaptcha( null );
            // @ts-ignore argument
            saveForm.apply( null, args ).then( () => {
                captchaSaveArgs = null;
                closeAction();
            }, handleCaptchaError( setCaptcha, closeAction ) );
        }
    };

    /**
     * @param {() => void} closeDialog
     * @param {Function} reset
     * @param {Function} setCaptcha
     * @return {AbortableJQueryDeferred<any>}
     */
    const onSubmit = ( closeDialog, reset, setCaptcha ) => {
        const restoreText = getSectionText();
        /**
         * @param {string} arg
         */
        const teardown = ( arg ) => {
            handleCaptchaError( setCaptcha, reset )( arg );
            // if it failed we need to restore it for subsequent attempts
            // since formToText has side effects on the section text
            setSectionText( restoreText );
        };
        let rtn;
        if ($(EDITOR_CLOSED_SELECTOR).is(':checked')) {
            // no need to validate the form upon deletion request
            rtn = formToText(mode, listingTemplateWikiSyntax, listingTemplateAsMap, sectionNumber);
        } else {
            fixupFormValues();
            rtn = formToText(mode, listingTemplateWikiSyntax, listingTemplateAsMap, sectionNumber);
        }
        const newRtn = rtn.then( closeDialog, teardown );
        return Object.assign( newRtn, { abort: rtn.abort } );
    };

    const customListingType = isCustomListingType(listingType) ? listingType : undefined;
    const listingTemplateAsMapEn = listingTemplateAsMapToEnglish( listingTemplateAsMap );
    const { wikipedia, wikidata, image, lat, long,
        alt, address, email, directions, phone, tollfree, fax,
        hours, checkin, checkout, price,
        name, content, lastedit, url } = listingTemplateAsMapEn;
    // RL cannot support spread operator so have to do this.
    const otherKeys = Object.keys( listingTemplateAsMapEn )
        .filter( ( key ) => ![ 'wikipedia', 'wikidata', 'image', 'lat', 'long',
            'alt', 'address', 'email', 'directions', 'phone', 'tollfree', 'fax',
            'hours', 'checkin', 'checkout', 'price', 'type',
            'name', 'content', 'lastedit', 'url'
        ].includes( key ) );
    /** @type {ListingEditorFieldDefinition[]} */
    const customFields = [];
    otherKeys.forEach( ( customFieldName ) => {
        if ( customFieldName !== 'type' ) {
            customFields.push( {
                name: customFieldName,
                label: LISTING_TEMPLATE_PARAMETERS[ customFieldName ].label || customFieldName,
                value: listingTemplateAsMapEn[customFieldName]
            } );
        }
    } );

    const app = dialog.render( ListingEditorFormDialog, {
        wikipedia, wikidata, image,
        lat, url, long, content,
        lastedit,
        address,
        email,
        directions,
        phone,
        tollfree,
        fax,
        hours,
        checkin, checkout,
        price,
        aka: alt,
        listingName: name,
        listingType,
        customFields,
        nationalCurrencies: NATL_CURRENCY,
        listingTypes: (
                customListingType ? SUPPORTED_SECTIONS.concat( listingType ) : SUPPORTED_SECTIONS
            ),
        mode,
        onCaptchaSubmit,
        onSubmit,
        telephoneCodes,
        characters: SPECIAL_CHARS,
        showLastEditedField: mode === MODE_EDIT && SHOW_LAST_EDITED_FIELD,
        onHelp: () => {
            window.open( translate( 'helpPage' ) );
        },
        title: (mode == MODE_ADD) ?
            translate( `addTitle${dialogTitleSuffix}` ) : translate( `editTitle${dialogTitleSuffix}` ),
        dialogClass: 'listing-editor-dialog'
    } );
    // @ts-ignore for testing only
    app.test = {
        handleCaptchaError,
        onCaptchaSubmit,
        onSubmit
    };
    return app;
};

module.exports = openListingEditorDialog;
