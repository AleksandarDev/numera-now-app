import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    groupedSettingsSections,
    resolveSettingsRedirect,
    SETTINGS_SECTIONS,
} from '../features/settings/settings-sections.ts';

test('old ?section= links go to their own route', () => {
    for (const section of ['general', 'accounting', 'automation', 'audit']) {
        assert.equal(
            resolveSettingsRedirect({ section }),
            `/settings/${section}`,
        );
    }
    assert.equal(
        resolveSettingsRedirect({ section: 'documents' }),
        '/settings/documents',
    );
});

test('integrations became connections', () => {
    assert.equal(
        resolveSettingsRedirect({ section: 'integrations' }),
        '/settings/connections',
    );
});

test('an unknown section falls back to general', () => {
    assert.equal(
        resolveSettingsRedirect({ section: 'nope' }),
        '/settings/general',
    );
    assert.equal(resolveSettingsRedirect({ section: '' }), '/settings/general');
});

test('other params come along with the section', () => {
    assert.equal(
        resolveSettingsRedirect({
            section: 'audit',
            from: '2025-01-01',
            to: '2025-12-31',
        }),
        '/settings/audit?from=2025-01-01&to=2025-12-31',
    );
});

test('a bank sign-in callback opens the banking sheet with its params', () => {
    assert.equal(
        resolveSettingsRedirect({ code: 'abc', state: 'conn_1' }),
        '/settings/connections?code=abc&state=conn_1&connection=banking',
    );
    assert.equal(
        resolveSettingsRedirect({ error: 'access_denied', state: 'conn_1' }),
        '/settings/connections?error=access_denied&state=conn_1&connection=banking',
    );
});

test('plain /settings shows the section list', () => {
    assert.equal(resolveSettingsRedirect({}), null);
    assert.equal(resolveSettingsRedirect({ from: '2025-01-01' }), null);
});

test('repeated params survive', () => {
    assert.equal(
        resolveSettingsRedirect({ section: 'tags', tag: ['a', 'b'] }),
        '/settings/tags?tag=a&tag=b',
    );
});

test('every section is in exactly one group, and slugs are unique', () => {
    const grouped = groupedSettingsSections().flatMap((g) => g.sections);
    assert.equal(grouped.length, SETTINGS_SECTIONS.length);
    const slugs = new Set(SETTINGS_SECTIONS.map((s) => s.slug));
    assert.equal(slugs.size, SETTINGS_SECTIONS.length);
});

test('URLSearchParams work as input too', () => {
    assert.equal(
        resolveSettingsRedirect(
            new URLSearchParams('section=integrations&from=2025-01-01'),
        ),
        '/settings/connections?from=2025-01-01',
    );
    assert.equal(resolveSettingsRedirect(new URLSearchParams()), null);
});
