import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ChatMessageDeletion, confirmChatMessageDeletion } from '../scripts/lichsoma-chat-delete.js';

function fixture() {
    let time = 1_000, decision = { confirmed: true, skip: false }, prompts = 0;
    const game = { world: { id: 'world-a' }, user: { id: 'a', isGM: false }, messages: new Map() };
    const errors = [], warnings = [];
    const controller = new ChatMessageDeletion({ now: () => time, getGame: () => game,
        confirm: async () => { prompts++; return typeof decision === 'function' ? decision() : decision; },
        warn: () => warnings.push('denied'), reportError: error => errors.push(error) });
    const add = (id, author = 'a', deleteImpl) => {
        const message = { id, author: { id: author }, calls: 0, async delete() {
            this.calls++;
            if (deleteImpl) return deleteImpl(this);
            game.messages.delete(id);
            return this;
        } };
        game.messages.set(id, message);
        return message;
    };
    const canDelete = message => game.user.isGM || message.author.id === game.user.id;
    return { game, controller, errors, warnings, add, canDelete,
        request: id => controller.request(id, canDelete),
        time: value => { time = value; }, decision: value => { decision = value; },
        get prompts() { return prompts; } };
}

test('No and dismissal do not delete or start a skip window, even when checked', async () => {
    for (const decision of [null, { confirmed: false, skip: true }]) {
        const f = fixture(), message = f.add('first');
        f.decision(decision);
        assert.equal(await f.request('first'), false);
        assert.equal(message.calls, 0);
        f.decision({ confirmed: true, skip: false });
        assert.equal(await f.request('first'), true);
        assert.equal(f.prompts, 2);
    }
});

test('Yes without the checkbox confirms each deletion', async () => {
    const f = fixture();
    for (const id of ['one', 'two']) { f.add(id); assert.equal(await f.request(id), true); }
    assert.equal(f.prompts, 2);
});

test('checked Yes starts a fixed 60 seconds after successful deletion; deletes do not extend it', async () => {
    const f = fixture();
    f.add('one', 'a', () => { f.time(5_000); f.game.messages.delete('one'); });
    f.decision({ confirmed: true, skip: true });
    assert.equal(await f.request('one'), true);
    f.time(64_999); f.add('two'); assert.equal(await f.request('two'), true);
    assert.equal(f.prompts, 1);
    f.time(65_000); f.add('three'); await f.request('three');
    assert.equal(f.prompts, 2, 'exact expiry requires confirmation');
});

test('separate clients and refreshed tabs never inherit a skip window', async () => {
    const a = fixture(), b = fixture();
    a.decision({ confirmed: true, skip: true }); a.add('one'); await a.request('one');
    b.add('one'); await b.request('one'); assert.equal(b.prompts, 1);
    const refreshed = fixture(); refreshed.add('one'); await refreshed.request('one');
    assert.equal(refreshed.prompts, 1);
});

test('user and world changes clear the client skip window', async () => {
    for (const change of [f => { f.game.user.id = 'b'; }, f => { f.game.world.id = 'world-b'; }]) {
        const f = fixture(); f.decision({ confirmed: true, skip: true });
        f.add('one'); await f.request('one'); change(f);
        f.add('two', f.game.user.id); await f.request('two'); assert.equal(f.prompts, 2);
    }
});

test('an open dialog blocks duplicate and other message clicks without queuing deletions', async () => {
    const f = fixture(), one = f.add('one'), two = f.add('two');
    let resolve; f.decision(() => new Promise(r => { resolve = r; }));
    const pending = f.request('one');
    assert.equal(await f.request('one'), false); assert.equal(await f.request('two'), false);
    resolve({ confirmed: true, skip: false }); await pending;
    assert.equal(one.calls, 1); assert.equal(two.calls, 0); assert.equal(f.prompts, 1);
});

test('repeated clicks during deletion cannot delete the same message twice', async () => {
    const f = fixture(); f.decision({ confirmed: true, skip: true });
    f.add('start'); await f.request('start');
    let resolve; const message = f.add('slow', 'a', () => new Promise(r => { resolve = () => { f.game.messages.delete('slow'); r(); }; }));
    const pending = f.request('slow'); assert.equal(await f.request('slow'), false);
    resolve(); await pending; assert.equal(message.calls, 1);
});

test('permission is checked before the dialog and again before deletion, including skip mode', async () => {
    const f = fixture(), other = f.add('other', 'b');
    assert.equal(await f.request('other'), false); assert.equal(f.prompts, 0); assert.equal(other.calls, 0);
    const own = f.add('own');
    f.decision(() => { own.author.id = 'b'; return { confirmed: true, skip: true }; });
    assert.equal(await f.request('own'), false); assert.equal(own.calls, 0);
    f.decision({ confirmed: true, skip: true }); f.add('start'); await f.request('start');
    assert.equal(await f.request('other'), false); assert.equal(other.calls, 0);
    f.game.user.isGM = true; assert.equal(await f.request('other'), true);
});

test('a message removed or a user changed while the dialog is open is not deleted', async () => {
    for (const change of [f => f.game.messages.delete('one'), f => { f.game.user.id = 'b'; }]) {
        const f = fixture(), message = f.add('one');
        f.decision(() => { change(f); return { confirmed: true, skip: true }; });
        assert.equal(await f.request('one'), false); assert.equal(message.calls, 0);
    }
});

test('failed and hook-cancelled deletions do not enable skipping, and clear pending locks', async () => {
    for (const deletion of [() => { throw Error('failed'); }, () => undefined]) {
        const f = fixture(); f.decision({ confirmed: true, skip: true });
        f.add('one', 'a', deletion); assert.equal(await f.request('one'), false);
        f.add('one'); assert.equal(await f.request('one'), true); assert.equal(f.prompts, 2);
    }
});

test('dialog construction failure never falls through to deletion', async () => {
    const f = fixture(), message = f.add('one'); f.decision(() => { throw Error('dialog failed'); });
    assert.equal(await f.request('one'), false); assert.equal(message.calls, 0); assert.equal(f.errors.length, 1);
    f.decision({ confirmed: true, skip: false }); assert.equal(await f.request('one'), true);
});

test('dialog uses an unchecked checkbox, Yes/No, and No as the default', async () => {
    const ko = JSON.parse(readFileSync(new URL('../lang/ko.json', import.meta.url)));
    globalThis.game = { i18n: { localize: key => key.split('.').reduce((value, part) => value[part], ko) } };
    let config;
    globalThis.foundry = { applications: { api: { DialogV2: { wait: async value => { config = value; } } } } };
    await confirmChatMessageDeletion();
    assert.ok(config.content.includes('이 메시지를 삭제합니까?'));
    assert.ok(config.content.includes('1분 동안 삭제 확인 생략'));
    assert.ok(!/\bchecked\b/.test(config.content));
    assert.equal(config.modal, true); assert.equal(config.rejectClose, false);
    assert.deepEqual(config.buttons.map(b => b.label), ['Yes', 'No']);
    assert.equal(config.buttons[1].default, true);
    for (const checked of [true, false]) {
        const button = { form: { elements: { namedItem: () => ({ checked }) } } };
        assert.deepEqual(config.buttons[0].callback(null, button), { confirmed: true, skip: checked });
    }
    assert.deepEqual(config.buttons[1].callback(), { confirmed: false, skip: false });
});
