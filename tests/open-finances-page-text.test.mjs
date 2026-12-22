import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPageTextEditor } from '../features/open-finances/page-text-editor.ts';

test('a failed blur keeps the draft and only an explicit retry resubmits it', async () => {
    let draft;
    const editor = createPageTextEditor((next) => {
        draft = next;
    });
    const writes = [];
    const first = Promise.withResolvers();
    const second = Promise.withResolvers();
    const save = (trigger) =>
        editor.save(
            'Old title',
            (value) => {
                writes.push(value);
                return writes.length === 1 ? first.promise : second.promise;
            },
            trigger,
        );

    editor.edit('New title');
    const initial = save('blur');
    editor.edit('Unexpected edit');
    await save('blur');
    editor.sync('Old title');
    assert.deepEqual(draft, { value: 'New title', status: 'saving' });
    assert.deepEqual(writes, ['New title']);

    first.reject(new Error('HTTP 503'));
    await initial;
    await save('blur');
    assert.deepEqual(draft, { value: 'New title', status: 'failed' });
    assert.deepEqual(writes, ['New title']);

    const retry = save('retry');
    await save('retry');
    editor.sync('New title');
    assert.deepEqual(draft, { value: 'New title', status: 'saving' });
    second.resolve();
    await retry;
    editor.sync('New title');
    await save('blur');
    assert.equal(draft, null);
    assert.deepEqual(writes, ['New title', 'New title']);
});

test('a delayed echo cannot resubmit a saved description or discard a new edit', async () => {
    let draft;
    const editor = createPageTextEditor((next) => {
        draft = next;
    });
    const writes = [];
    const save = (current) =>
        editor.save(current, async (value) => writes.push(value), 'blur');

    editor.edit('Old description');
    await save('Old description');
    assert.equal(draft, null);

    editor.edit('');
    await save('Old description');
    editor.sync('Old description');
    await save('Old description');
    assert.deepEqual(draft, { value: '', status: 'saved' });
    assert.deepEqual(writes, ['']);

    editor.edit('Old description');
    editor.sync('Old description');
    assert.deepEqual(draft, { value: 'Old description', status: 'editing' });
    await save('Old description');
    editor.sync('');
    assert.deepEqual(draft, { value: 'Old description', status: 'saved' });
    editor.sync('Old description');
    assert.equal(draft, null);
    assert.deepEqual(writes, ['', 'Old description']);
});
