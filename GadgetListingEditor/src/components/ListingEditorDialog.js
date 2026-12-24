const { CdxDialog, CdxMessage, CdxButton, CdxProgressBar } = require( '@wikimedia/codex' );
const { defineComponent, ref, onMounted, nextTick } = require( 'vue' );
const { translate } = require( '../translate.js' );

// Used for interfaceName in mw.libs.confirmEdit.CaptchaWidget, which uses it for analytics.
const CAPTCHA_INTERFACE_NAME = 'listingeditor';

module.exports = defineComponent( {
    name: 'ListingEditorDialog',
    components: {
        CdxProgressBar,
        CdxDialog,
        CdxMessage,
        CdxButton
    },
    template: `<cdx-dialog
:open="isOpen"
:title="title"
:default-action="defaultAction"
:class="dialogClass"
:useCloseButton="!modal"
@update:open="closeAction"
>
<div v-if="saveInProgress" id="progress-dialog">
    <div v-show="captchaRequested" id="captcha-dialog">
        <strong>{{ $translate( 'enterCaptcha' ) }}</strong>
        <p>{{ $translate( 'externalLinks' ) }}</p>
        <div ref="captchaContainer"></div>
        <cdx-button @click="onCaptchaSubmit">{{ $translate( 'submit' ) }}</cdx-button>
    </div>
    <div v-show="!captchaRequested">
        <cdx-progress-bar
            :aria-label="$translate( 'saving' )"></cdx-progress-bar>
        {{ $translate( 'saving' ) }}
    </div>
</div>
<div class="ui-dialog-content" ref="targetElement" :style="saveInProgress ? 'display:none;' : ''">
    <slot />
</div>
<template #footer>
    <div class="ui-dialog-buttonpane" v-if="submitAction">
        <div v-if="!saveInProgress" class="ui-dialog-buttonset">
            <cdx-button v-if="helpClickAction" id="listing-help" @click="helpClickAction">?</cdx-button>
            <cdx-button class="submitButton"
                @click="submitAction" :disabled="disabledMessage"> {{ $translate( 'submit' ) }}</cdx-button>
            <cdx-button @click="closeAction">{{ $translate( 'cancel' ) }}</cdx-button>
        </div>
        <div if="!saveInProgress">
            <div v-if="disabledMessage">
                <cdx-message>{{ disabledMessage }}</cdx-message>
            </div>
            <div v-else-if="!modal" class="listing-license"
                v-translate-html:licenseText></div>
            <span class="listing-license">{{ $translate('listing-editor-version', [ version ]) }}</span>
            <span class="listing-license">&nbsp;<a href="https://github.com/jdlrobson/Gadget-Workshop/issues">
                {{ $translate( 'report-bug' ) }}</a></span>
        </div>
    </div>
</template>
</cdx-dialog>`,
    props: {
        disabledMessage: {
            type: String
        },
        version: {
            type: String,
            default: window.__WIKIVOYAGE_LISTING_EDITOR_VERSION__
        },
        modal: {
            type: Boolean
        },
        title: {
            type: String
        },
        dialogClass: {
            type: String
        },
        dialogElement: {
            type: HTMLElement,
            required: false
        },
        onCaptchaSubmit: {
            type: Function,
            default: () => {}
        },
        onSubmit: {
            type: Function,
            default: () => {}
        },
        onMount: {
            type: Function,
            default: () => {}
        },
        onClose: {
            type: Function,
            default: () => {}
        },
        onHelp: {
            type: Function,
            required: false
        }
    },
    setup( {
        title,
        onCaptchaSubmit,
        onSubmit, onClose, dialogElement, dialogClass, onHelp, onMount
    } ) {
        /** @type {Vue.Ref<AbortableJQueryDeferred<any>|null>} */
        const activeXhr = ref( null );
        const captchaRequested = ref( false );
        /** @type {Vue.Ref<HTMLElement|null>} */
        const captchaContainer = ref( null );
        /**
         * Lazily created. Reused across CAPTCHA failures within a single save attempt
         * so hCaptcha's single-use token flow and FancyCaptcha's image/id state can be
         * tracked by the one widget instance.
         *
         * @type {CaptchaWidget|null}
         */
        let captchaWidget = null;
        const saveInProgress = ref( false );
        const defaultAction = {
            label: 'Cancel'
        };
        const isOpen = ref( true );
        const closeDialog = () => {
            isOpen.value = false;
            saveInProgress.value = false;
        };
        const getCaptchaWidget = () => {
            if ( !captchaWidget ) {
                captchaWidget = new mw.libs.confirmEdit.CaptchaWidget( {
                    container: /** @type {Element} */ ( captchaContainer.value ),
                    interfaceName: CAPTCHA_INTERFACE_NAME
                } );
            }
            return captchaWidget;
        };
        /**
         * @param {Object} [captchaData] edit.captcha from the API response, or
         *   omitted to hide the CAPTCHA pane while a save attempt is in flight
         * @return {Promise<void>}
         */
        const setCaptcha = ( captchaData ) => {
            if ( !captchaData ) {
                captchaRequested.value = false;
                // Reset any single-use hCaptcha token so a later CAPTCHA re-request
                // (e.g. a stricter challenge) gets a fresh one.
                return captchaWidget ? captchaWidget.updateForFailure().then( () => {} ) : Promise.resolve();
            }
            return Promise.resolve( mw.loader.using( 'ext.confirmEdit.CaptchaWidget' ) ).then( () => {
                captchaRequested.value = true;
                return nextTick();
            } ).then( () => {
                const widget = getCaptchaWidget();
                return widget.updateForFailure( captchaData ).then( ( shouldResubmit ) => {
                    const renderPromise = widget.captchaRendered ?
                        Promise.resolve() : widget.renderCaptcha();
                    return renderPromise.then( () => shouldResubmit );
                } );
            } ).then( ( shouldResubmit ) => {
                if ( shouldResubmit ) {
                    triggerCaptchaSubmit();
                }
            } ).catch( ( /** @type {Error} */ error ) => {
                // e.g. the hCaptcha SDK failed to load after retrying
                alert( error.message || error );
                captchaRequested.value = false;
                saveInProgress.value = false;
            } );
        };
        /** @type {Vue.Ref<HTMLElement|null>} */
        const targetElement = ref( null );
        // Snapshot of the form field values taken when the dialog opens, used to
        // detect whether the user has made any changes before closing.
        /**
         * @type {Record<string,boolean>}
         */
        const initialValues = {};
        /**
         * @param {HTMLInputElement} el
         * @return {boolean}
         */
        const fieldValue = ( el ) => !!(
            el.type === 'checkbox' || el.type === 'radio' ? String( el.checked ) : el.value
        );
        const captureInitialValues = () => {
            if ( !targetElement.value ) {
                return;
            }
            ( /** @type {NodeListOf<HTMLInputElement>} */ (
                targetElement.value.querySelectorAll( 'input, textarea, select' ) )
            ).forEach( ( el ) => {
                if ( el.id ) {
                    initialValues[ el.id ] = fieldValue( el );
                }
            } );
        };
        const hasUnsavedChanges = () => {
            if ( !targetElement.value ) {
                return false;
            }
            const fields = /** @type {NodeListOf<HTMLInputElement>} */ (
                targetElement.value.querySelectorAll( 'input, textarea, select' )
            );
            for ( let i = 0; i < fields.length; i++ ) {
                const el = fields[ i ];
                if ( el.id && ( el.id in initialValues ) &&
                    initialValues[ el.id ] !== fieldValue( el ) ) {
                    return true;
                }
            }
            return false;
        };
        const submitAction = () => {
            saveInProgress.value = true;
            const xhr = onSubmit( closeDialog, () => {
                saveInProgress.value = false;
            }, setCaptcha );
            activeXhr.value = xhr;
        };
        // Shared by the "submit" button click and by setCaptcha's auto-resubmit
        // (triggered when the CAPTCHA widget reports the failure was just the
        // server asking for a stricter challenge to be re-solved).
        const triggerCaptchaSubmit = () => {
            getCaptchaWidget().getCaptchaDataForSubmission().then( ( captchaData ) => {
                onCaptchaSubmit( captchaData, setCaptcha, closeAction );
            } ).catch( ( /** @type {Error} */ error ) => {
                // e.g. the user closed the hCaptcha challenge without solving it;
                // leave the CAPTCHA pane up so they can try submitting again
                alert( error.message || error );
            } );
        };
        const closeAction = () => {
            if ( saveInProgress.value && activeXhr.value ) {
                if ( activeXhr.value.abort ) {
                    activeXhr.value.abort();
                }
                saveInProgress.value = false;
                return;
            }
            if ( hasUnsavedChanges() && !window.confirm( translate( 'confirmDiscard' ) ) ) {
                // Keep the dialog open; isOpen is controlled one-way via :open so
                // simply not closing leaves the dialog visible.
                return;
            }
            onClose();
            closeDialog();
        };
        onMounted(() => {
            if (targetElement.value && dialogElement ) {
                targetElement.value.appendChild( dialogElement );
            }
            onMount( targetElement.value );
            captureInitialValues();
        });
        return {
            onCaptchaSubmit: triggerCaptchaSubmit,
            captchaRequested,
            captchaContainer,
            saveInProgress,
            title,
            dialogClass,
            targetElement,
            closeAction,
            defaultAction,
            isOpen,
            helpClickAction: onHelp,
            submitAction
        };
    }
} );
