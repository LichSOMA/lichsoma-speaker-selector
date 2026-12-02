const CONFIRMATION_SKIP_MS = 60_000;

function localize(key) {
    return globalThis.game.i18n.localize(`SPEAKERSELECTOR.${key}`);
}

function escapeHTML(text) {
    return String(text).replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

export async function confirmChatMessageDeletion() {
    return foundry.applications.api.DialogV2.wait({
        window: { title: localize('DeleteButton.Title') },
        position: { width: 400, height: 'auto' },
        content: `<p>${escapeHTML(localize('DeleteConfirmation.Question'))}</p>
            <label class="checkbox">
                <input type="checkbox" name="skipDeleteConfirmation">
                ${escapeHTML(localize('DeleteConfirmation.SkipOneMinute'))}
            </label>`,
        modal: true,
        rejectClose: false,
        buttons: [
            {
                action: 'yes', label: 'Yes',
                callback: (_event, button) => ({
                    confirmed: true,
                    skip: button.form.elements.namedItem('skipDeleteConfirmation')?.checked === true
                })
            },
            {
                action: 'no', label: 'No', default: true,
                callback: () => ({ confirmed: false, skip: false })
            }
        ]
    });
}

/** One instance per loaded client tab. No setting, flag, socket or persisted state. */
export class ChatMessageDeletion {
    constructor({ now = () => Date.now(), getGame = () => globalThis.game,
        confirm = confirmChatMessageDeletion,
        warn = () => globalThis.ui.notifications.warn(localize('Notifications.DeleteOwnOnly')),
        reportError = error => {
            console.error('[lichsoma-speaker-selector] Message deletion failed.', error);
            globalThis.ui.notifications.error(localize('DeleteConfirmation.Failed'));
        }
    } = {}) {
        this._now = now;
        this._getGame = getGame;
        this._confirm = confirm;
        this._warn = warn;
        this._reportError = reportError;
        this._context = null;
        this._skipUntil = 0;
        this._prompt = null;
        this._pending = new Set();
    }

    _currentContext() {
        const game = this._getGame();
        if (!game?.world?.id || !game?.user?.id) return null;
        return JSON.stringify([game.world.id, game.user.id]);
    }

    async request(messageId, canDelete) {
        const context = this._currentContext();
        if (!context || !messageId) return false;
        if (this._context !== context) {
            this._context = context;
            this._skipUntil = 0;
        }
        const key = JSON.stringify([context, messageId]);
        // Other clicks are not queued behind an open confirmation dialog.
        if (this._prompt || this._pending.has(key)) return false;
        this._pending.add(key);
        let prompt;
        try {
            let message = this._getGame().messages.get(messageId);
            if (!message) return false;
            if (!canDelete(message)) { this._warn(); return false; }

            let decision;
            if (this._now() >= this._skipUntil) {
                prompt = {};
                this._prompt = prompt;
                decision = await this._confirm();
                if (decision?.confirmed !== true) return false;
            }

            // The dialog may have stayed open while the document or user changed.
            if (this._currentContext() !== context) return false;
            message = this._getGame().messages.get(messageId);
            if (!message) return false;
            if (!canDelete(message)) { this._warn(); return false; }
            await message.delete();
            // A preDelete hook can cancel deletion without throwing an error.
            if (this._getGame().messages.has(messageId)) return false;
            if (decision?.skip === true && this._currentContext() === context) {
                this._skipUntil = this._now() + CONFIRMATION_SKIP_MS;
            }
            return true;
        } catch (error) {
            this._reportError(error);
            return false;
        } finally {
            if (prompt && this._prompt === prompt) this._prompt = null;
            this._pending.delete(key);
        }
    }
}

export const chatMessageDeletion = new ChatMessageDeletion();
