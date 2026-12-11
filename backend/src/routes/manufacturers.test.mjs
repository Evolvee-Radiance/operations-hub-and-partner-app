import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';
import { createManufacturerTestApi } from '../../test-support/manufacturerApi.cjs';

let testApi;
let baseUrl;

before(async () => {
    testApi = await createManufacturerTestApi();
    baseUrl = testApi.baseUrl;
});

// Runs even when an assertion fails; removes all test records and audit events.
after(async () => {
    await testApi?.close();
});

async function loginAs(email) {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            email: email,
            password: process.env.TEST_ACCOUNT_PASSWORD,
        }),
    });

    assert.equal(response.status, 200);

    const cookieHeader = response.headers.getSetCookie()
        .map(cookie => cookie.split(';')[0])
        .join('; ');

    const loginData = await response.json();

    return {
        cookieHeader,
        csrfToken: loginData.csrf_token,
        user: loginData.user,
    };
}

function sessionHeaders(session) {
    return { Cookie: session.cookieHeader, 'X-CSRF-Token': session.csrfToken, 'Content-Type': 'application/json' };
}

async function createManufacturerFixture(headers, name = 'TEST - Issue #33 Manufacturer') {
    const manufacturerResponse = await fetch(`${baseUrl}/api/manufacturers`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: name }),
    });
    assert.equal(manufacturerResponse.status, 201);
    const { manufacturer } = await manufacturerResponse.json();

    return { manufacturer };
}

test('manufacturer API rejects requests without a session', async () => {
    const response = await fetch(`${baseUrl}/api/manufacturers`);

    assert.equal(response.status, 401);
});

test('admin can sign in and read manufacturers', async () => {
    const session = await loginAs(process.env.TEST_ADMIN_EMAIL);

    const manufacturersResponse = await fetch(`${baseUrl}/api/manufacturers`, {
        headers: {
            Cookie: session.cookieHeader,
        },
    });

    assert.equal(manufacturersResponse.status, 200);
});

test('admin can update a contact email while retaining its identity', async () => {
    const session = await loginAs(process.env.TEST_ADMIN_EMAIL);

    const headers = {
        Cookie: session.cookieHeader,
        'X-CSRF-Token': session.csrfToken,
        'Content-Type': 'application/json',
    };

    const manufacturerResponse = await fetch(`${baseUrl}/api/manufacturers`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            name: 'TEST — contact editing',
        }),
    });

    assert.equal(manufacturerResponse.status, 201);
    const { manufacturer } = await manufacturerResponse.json();

    const contactResponse = await fetch(
        `${baseUrl}/api/manufacturers/${manufacturer.id}/contacts`,
        {
            method: 'POST',
            headers,
            body: JSON.stringify({
                name: 'Test contact',
                email: 'old@example.com',
                role: 'Account Manager',
                phone: '+1 202-555-0142',
                notes: 'Synthetic contact for Issue #33',
            }),
        }
    );

    assert.equal(contactResponse.status, 201);
    const { contact } = await contactResponse.json();

    const updateResponse = await fetch(
        `${baseUrl}/api/manufacturers/${manufacturer.id}/contacts/${contact.id}`,
        {
            method: 'PATCH',
            headers,
            body: JSON.stringify({
                email: 'new@example.com',
            }),
        }
    );

    assert.equal(updateResponse.status, 200);

    const { contact: updatedContact } = await updateResponse.json();

    assert.equal(updatedContact.id, contact.id);
    assert.equal(updatedContact.name, contact.name);
    assert.equal(updatedContact.email, 'new@example.com');

    const updatedManufacturerResponse = await fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}`, {
        method: 'GET',
        headers,
    });

    assert.equal(updatedManufacturerResponse.status, 200);

    const { contacts } = await updatedManufacturerResponse.json();

    const persistedContact = (contacts.find(c => (c.id === contact.id)));

    assert.ok(persistedContact, 'The contact should remain retrievable');
    assert.equal(persistedContact.email, 'new@example.com');
    assert.equal(persistedContact.name, contact.name);
    assert.equal(persistedContact.role, contact.role);
    assert.equal(persistedContact.phone, contact.phone);
    assert.equal(persistedContact.notes, contact.notes);

    const auditResponse = await fetch(`${baseUrl}/api/audit`, {
        method: 'GET',
        headers,
    });

    assert.equal(auditResponse.status, 200);

    const { entries } = await auditResponse.json();

    const auditEntry = entries.find(entry =>
        entry.action === 'update' &&
        entry.entity === 'manufacturer_contact' &&
        entry.entity_id === contact.id
    );

    const expectedBefore = {
        name: contact.name,
        role: contact.role,
        email: contact.email,
        phone: contact.phone,
        notes: contact.notes,
    };

    const expectedAfter = {
        ...expectedBefore,
        email: 'new@example.com',
    };

    assert.ok(auditEntry, 'The contact update should have an audit event');
    assert.deepEqual(auditEntry.details.before, expectedBefore);
    assert.deepEqual(auditEntry.details.after, expectedAfter);
    assert.equal(auditEntry.user_id, session.user.id);
    assert.ok(auditEntry.created_at, 'The audit event should have a timestamp');
});

test('marketing can sign in but cannot read manufacturer', async () => {
    const session = await loginAs(process.env.TEST_MARKETING_EMAIL);

    const manufacturersResponse = await fetch(`${baseUrl}/api/manufacturers`, {
        headers: {
            Cookie: session.cookieHeader,
        },
    });

    assert.equal(manufacturersResponse.status, 403);
});

test('marketing cannot modify contacts', async () => {
    const adminSession = await loginAs(process.env.TEST_ADMIN_EMAIL);

    const adminHeaders = {
        Cookie: adminSession.cookieHeader,
            'X-CSRF-Token': adminSession.csrfToken,
            'Content-Type': 'application/json',
    };

    const manufacturerResponse = await fetch(`${baseUrl}/api/manufacturers`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            name: 'TEST – contact editing',
        }),
    });

    assert.equal(manufacturerResponse.status, 201);
    const { manufacturer } = await manufacturerResponse.json();

    const contactResponse = await fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}/contacts`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            name: 'Test contact',
            email: 'old@email.com',
        }),
    });

    assert.equal(contactResponse.status, 201);
    const { contact } = await contactResponse.json();

    const marketingSession = await loginAs(process.env.TEST_MARKETING_EMAIL);

    const updatedResponse = await fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}/contacts/${contact.id}`, {
        method: 'PATCH',
        headers: {
            Cookie: marketingSession.cookieHeader,
            'X-CSRF-Token': marketingSession.csrfToken,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            email: 'new@email.com',
        }),
    });

    assert.equal(updatedResponse.status, 403);

    const readResponse = await fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}`, {
        method: 'GET',
        headers: {
            Cookie: adminSession.cookieHeader,
        },
    });

    assert.equal(readResponse.status, 200);

    const { contacts } = await readResponse.json();
    const unchangedContact = contacts.find(c => c.id === contact.id);

    assert.ok(unchangedContact, 'The contact should remain retrievable');
    assert.equal(unchangedContact.name, contact.name);
    assert.equal(unchangedContact.email, contact.email);
});

// Fixtures live in the per-run schema owned by testApi, never the normal Hub tables.
async function createContactFixture(headers, name = 'Issue #33 test contact') {
    const { manufacturer } = await createManufacturerFixture(headers, 'TEST — Issue #33 contact contract')
    const contactResponse = await fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}/contacts`, {
        method: 'POST', headers,
        body: JSON.stringify({ name, role: 'Buyer', email: 'before@example.com', phone: '+1 202-555-0100', notes: 'Retain this note' }),
    });
    assert.equal(contactResponse.status, 201);
    const { contact } = await contactResponse.json();
    return { manufacturer, contact, path: `${baseUrl}/api/manufacturers/${manufacturer.id}/contacts/${contact.id}` };
}

async function readContact(fixture, headers) {
    const response = await fetch(`${baseUrl}/api/manufacturers/${fixture.manufacturer.id}`, { headers });
    assert.equal(response.status, 200);
    return (await response.json()).contacts.find((entry) => entry.id === fixture.contact.id);
}

async function contactAudits(fixture, headers) {
    const response = await fetch(`${baseUrl}/api/audit`, { headers });
    assert.equal(response.status, 200);
    return (await response.json()).entries.filter((entry) => entry.entity === 'manufacturer_contact' && entry.entity_id === fixture.contact.id);
}

test('contact editing enforces its API contract', async (t) => {
    const headers = sessionHeaders(await loginAs(process.env.TEST_ADMIN_EMAIL));

    await t.test('contact lookup is scoped to its manufacturer', async () => {
        const fixture = await createContactFixture(headers);
        const other = await createContactFixture(headers);
        const response = await fetch(`${baseUrl}/api/manufacturers/${other.manufacturer.id}/contacts/${fixture.contact.id}`, {
            method: 'PATCH', headers, body: JSON.stringify({ email: 'wrong-parent@example.com' }),
        });
        assert.equal(response.status, 404);
        assert.deepEqual(await readContact(fixture, headers), fixture.contact);
        assert.equal((await contactAudits(fixture, headers)).length, 0);
    });

    await t.test('missing and malformed contact IDs are rejected', async () => {
        const fixture = await createContactFixture(headers);
        for (const [id, status] of [['2147483647', 404], ['invalid', 400], ['-1', 400]]) {
            const response = await fetch(`${baseUrl}/api/manufacturers/${fixture.manufacturer.id}/contacts/${id}`, {
                method: 'PATCH', headers, body: JSON.stringify({ email: 'missing@example.com' }),
            });
            assert.equal(response.status, status, `Contact ID ${id}`);
        }
        assert.deepEqual(await readContact(fixture, headers), fixture.contact);
    });

    await t.test('invalid fields or values cannot change a contact or create an audit', async () => {
        const fixture = await createContactFixture(headers);
        const invalidBodies = [
            {}, [], { id: 1 }, { manufacturer_id: 1 }, { unknown: 'value' },
            { name: '' }, { name: '   ' }, { name: null }, { name: 7 },
            { role: true }, { email: [] }, { phone: {} }, { notes: 7 },
            { email: 'must-not-save@example.com', name: '' },
        ];
        for (const body of invalidBodies) {
            const response = await fetch(fixture.path, { method: 'PATCH', headers, body: JSON.stringify(body) });
            assert.equal(response.status, 400, JSON.stringify(body));
        }
        assert.deepEqual(await readContact(fixture, headers), fixture.contact);
        assert.equal((await contactAudits(fixture, headers)).length, 0);
    });

    await t.test('empty strings and null clear optional values without replacing the contact', async () => {
        const fixture = await createContactFixture(headers);
        const response = await fetch(fixture.path, {
            method: 'PATCH', headers,
            body: JSON.stringify({ role: null, email: '', phone: null, notes: '' }),
        });
        assert.equal(response.status, 200);
        const expected = { ...fixture.contact, role: null, email: null, phone: null, notes: null };
        assert.deepEqual((await response.json()).contact, expected);
        assert.deepEqual(await readContact(fixture, headers), expected);
        assert.equal((await contactAudits(fixture, headers)).length, 1);
    });

    await t.test('submitting unchanged values succeeds without a misleading change audit', async () => {
        const fixture = await createContactFixture(headers);
        const response = await fetch(fixture.path, {
            method: 'PATCH', headers, body: JSON.stringify({ email: fixture.contact.email }),
        });
        assert.equal(response.status, 200);
        assert.deepEqual((await response.json()).contact, fixture.contact);
        assert.equal((await contactAudits(fixture, headers)).length, 0);
    });

    await t.test('writes require a session and a valid CSRF token', async () => {
        const fixture = await createContactFixture(headers);
        for (const [requestHeaders, status] of [
            [{ 'Content-Type': 'application/json' }, 401],
            [{ Cookie: headers.Cookie, 'Content-Type': 'application/json' }, 403],
        ]) {
            const response = await fetch(fixture.path, {
                method: 'PATCH', headers: requestHeaders, body: JSON.stringify({ email: 'denied@example.com' }),
            });
            assert.equal(response.status, status);
        }
        assert.deepEqual(await readContact(fixture, headers), fixture.contact);
        assert.equal((await contactAudits(fixture, headers)).length, 0);
    });

    await t.test('developer and operations-manager write grants also allow contact edits', async () => {
        for (const email of [process.env.TEST_DEVELOPER_EMAIL, process.env.TEST_OPS_MANAGER_EMAIL]) {
            const fixture = await createContactFixture(headers);
            const writerHeaders = sessionHeaders(await loginAs(email));
            const response = await fetch(fixture.path, {
                method: 'PATCH', headers: writerHeaders, body: JSON.stringify({ role: 'Updated job title' }),
            });
            assert.equal(response.status, 200);
            assert.equal((await readContact(fixture, headers)).role, 'Updated job title');
        }
    });

    await t.test('concurrent partial edits preserve both changes and a continuous audit history', async () => {
        const fixture = await createContactFixture(headers);
        const responses = await Promise.all([
            fetch(fixture.path, { method: 'PATCH', headers, body: JSON.stringify({ email: 'concurrent@example.com' }) }),
            fetch(fixture.path, { method: 'PATCH', headers, body: JSON.stringify({ phone: '+1 202-555-0199' }) }),
        ]);
        for (const response of responses) assert.equal(response.status, 200);
        const persisted = await readContact(fixture, headers);
        assert.equal(persisted.email, 'concurrent@example.com');
        assert.equal(persisted.phone, '+1 202-555-0199');
        const audits = (await contactAudits(fixture, headers)).sort((a, b) => a.id - b.id);
        assert.equal(audits.length, 2);
        assert.deepEqual(audits[1].details.before, audits[0].details.after);
        assert.equal(audits[1].details.after.email, persisted.email);
        assert.equal(audits[1].details.after.phone, persisted.phone);
    });
});

// Fault injection always targets the schema and API created by this test process.
test('audit-write failure rolls the contact edit back and a later retry succeeds', async (t) => {
    const { createRequire } = await import('node:module');
    const { randomUUID } = await import('node:crypto');
    const { Pool } = createRequire(import.meta.url)('pg');
    const target = new URL(testApi.databaseUrl);
    const apiTarget = new URL(baseUrl);
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname), 'Fault injection requires a local database');
    const isolatedSchema = target.searchParams.get('options');
    assert.match(isolatedSchema || '', /^-csearch_path=opshub_test_[a-z0-9_]+$/);
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(apiTarget.hostname), 'Fault injection requires a local API');

    const database = new Pool({ connectionString: target.href, ssl: false });
    const triggerName = `issue33_audit_failure_${randomUUID().replaceAll('-', '')}`;
    t.after(async () => {
        try {
            await database.query(`DROP TRIGGER IF EXISTS "${triggerName}" ON audit_log`);
            await database.query(`DROP FUNCTION IF EXISTS "${triggerName}"()`);
        } finally {
            await database.end();
        }
    });

    const headers = sessionHeaders(await loginAs(process.env.TEST_ADMIN_EMAIL));
    const fixture = await createContactFixture(headers, `TEST rollback ${randomUUID()}`);
    const stored = await database.query('SELECT * FROM manufacturer_contacts WHERE id = $1', [fixture.contact.id]);
    // The random fixture name proves the API and injection connection target the same DB.
    assert.equal(stored.rows[0]?.name, fixture.contact.name);
    assert.ok(Number.isInteger(fixture.contact.id));

    await database.query(`
        CREATE FUNCTION "${triggerName}"() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.entity = 'manufacturer_contact' AND NEW.entity_id = ${fixture.contact.id} THEN
                RAISE EXCEPTION 'Issue33 controlled audit failure';
            END IF;
            RETURN NEW;
        END; $$;
        CREATE TRIGGER "${triggerName}" BEFORE INSERT ON audit_log
        FOR EACH ROW EXECUTE FUNCTION "${triggerName}"();
    `);

    const response = await fetch(fixture.path, {
        method: 'PATCH', headers, body: JSON.stringify({ email: 'must-roll-back@example.com' }),
    });
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'Something went wrong on the server.' });
    assert.deepEqual(await readContact(fixture, headers), fixture.contact);
    assert.equal((await contactAudits(fixture, headers)).length, 0);

    await database.query(`DROP TRIGGER "${triggerName}" ON audit_log`);
    const retry = await fetch(fixture.path, {
        method: 'PATCH', headers, body: JSON.stringify({ email: 'retry@example.com' }),
    });
    assert.equal(retry.status, 200);
    assert.equal((await readContact(fixture, headers)).email, 'retry@example.com');
    assert.equal((await contactAudits(fixture, headers)).length, 1);
});

async function createCommunicationFixture(headers, channel = 'email', summary = 'This is a test') {
    const { manufacturer } = await createManufacturerFixture(headers, 'TEST - Issue #33 communications log')
    const communicationResponse = await fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}/communications`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ channel: channel, summary: summary }),
    });
    assert.equal(communicationResponse.status, 201);
    const { communication } = await communicationResponse.json();
    return { manufacturer, communication };
}

async function attemptCommunicationEdit(headers, manufacturer, communication, changes) {
    return await fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}/communications/${communication.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(changes),
    });
}

test('admin can update a communication-log', async () => {
    const session = await loginAs(process.env.TEST_ADMIN_EMAIL);
    const headers = sessionHeaders(session);
    const { manufacturer, communication } = await createCommunicationFixture(headers, 'email', 'This is a test');

    const updateResponse = await attemptCommunicationEdit(headers, manufacturer, communication, {channel: 'other', summary: 'This is an edit test'});
    assert.equal(updateResponse.status, 200);
    const { communication: updatedCommunication } = await updateResponse.json();

    assert.equal(updatedCommunication.id, communication.id);
    assert.equal(updatedCommunication.manufacturer_id, communication.manufacturer_id);
    assert.equal(updatedCommunication.contact_id, communication.contact_id);
    assert.equal(updatedCommunication.logged_by, communication.logged_by);
    assert.equal(updatedCommunication.logged_at, communication.logged_at);
    assert.equal(updatedCommunication.channel, 'other');
    assert.equal(updatedCommunication.summary, 'This is an edit test');

    const persistenceResponse = await fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}`, {
        method: 'GET',
        headers,
    });
    assert.equal(persistenceResponse.status, 200);
    const { communications } = await persistenceResponse.json();

    const persistedCommunication = (communications.find(c => (c.id === updatedCommunication.id)));
    assert.ok(persistedCommunication, 'The communication log should remain retrievable');
    assert.equal(persistedCommunication.channel, 'other');
    assert.equal(persistedCommunication.summary, 'This is an edit test');
    assert.equal(persistedCommunication.manufacturer_id, updatedCommunication.manufacturer_id);
    assert.equal(persistedCommunication.contact_id, updatedCommunication.contact_id);
    assert.equal(persistedCommunication.logged_by, updatedCommunication.logged_by);
    assert.equal(persistedCommunication.logged_at, updatedCommunication.logged_at);

    const auditResponse = await fetch(`${baseUrl}/api/audit`, {
        method: 'GET',
        headers,
    });
    assert.equal(auditResponse.status, 200);
    const { entries } = await auditResponse.json();

    const updates = entries.filter((entry) =>
        entry.entity === 'manufacturer_communication' &&
        entry.entity_id === persistedCommunication.id &&
        entry.action === 'update'
    );
    assert.equal(updates.length, 1);

    const [audit] = updates;
    assert.deepEqual(audit.details.before, {
        channel: communication.channel,
        summary: communication.summary,
    });
    assert.deepEqual(audit.details.after, {
        channel: updatedCommunication.channel,
        summary: updatedCommunication.summary,
    });
    assert.equal(audit.user_id, session.user.id);
    assert.ok(audit.created_at, 'The update audit should have a timestamp');
});

test('marketing cannot modify a communication log.', async () => {
    const adminSession = await loginAs(process.env.TEST_ADMIN_EMAIL);
    const adminHeader = sessionHeaders(adminSession);

    const channel = 'email';
    const summary = 'This is a test'
    const { manufacturer, communication } = await createCommunicationFixture(adminHeader, channel, summary);
    assert.equal(communication.channel, channel);
    assert.equal(communication.summary, summary);

    const marketingSession = await loginAs(process.env.TEST_MARKETING_EMAIL);
    const marketingHeaders = sessionHeaders(marketingSession);

    const marketingCommunicationResponse = await attemptCommunicationEdit(marketingHeaders, manufacturer, communication, {channel: 'other', summary: 'This is an edit test'});
    assert.equal(marketingCommunicationResponse.status, 403);

    const manufacturerListResponse = await fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}`, {
        method: 'GET',
        headers: adminHeader,
    });
    assert.equal(manufacturerListResponse.status, 200);
    const { communications } = await manufacturerListResponse.json();

    const persistedCommunication = (communications.find(c => (c.id === communication.id)));
    assert.ok(persistedCommunication, 'The communication log should remain retrievable');
    assert.equal(persistedCommunication.channel, channel);
    assert.equal(persistedCommunication.summary, summary);
    assert.equal(persistedCommunication.manufacturer_id, communication.manufacturer_id);
    assert.equal(persistedCommunication.contact_id, communication.contact_id);
    assert.equal(persistedCommunication.logged_by, communication.logged_by);
    assert.equal(persistedCommunication.logged_at, communication.logged_at);

    const auditResponse = await fetch(`${baseUrl}/api/audit`, {
        method: 'GET',
        headers: adminHeader,
    });
    assert.equal(auditResponse.status, 200);
    const { entries } = await auditResponse.json();

    const updates = entries.filter((entry) =>
        entry.entity === 'manufacturer_communication' &&
        entry.entity_id === persistedCommunication.id &&
        entry.action === 'update'
    );
    assert.equal(updates.length, 0);
});

test('audit-write failure rolls the communication edit back and a later retry succeeds', async (t) => {
    const { randomUUID } = await import('node:crypto');
    const session = await loginAs(process.env.TEST_ADMIN_EMAIL);
    const headers = sessionHeaders(session);

    const channel = 'email';
    const summary = 'This is a test';
    const { manufacturer, communication } = await createCommunicationFixture(headers, channel, summary);
    assert.equal(communication.channel, channel);
    assert.equal(communication.summary, summary);

    const triggerName = `issue33_audit_failure_${randomUUID().replaceAll('-', '')}`;
    t.after(async () => {
        await testApi.query(`DROP TRIGGER IF EXISTS "${triggerName}" ON audit_log`);
        await testApi.query(`DROP FUNCTION IF EXISTS "${triggerName}"()`);
    });

    await testApi.query(`
        CREATE FUNCTION "${triggerName}"() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.entity = 'manufacturer_communication' AND NEW.entity_id = ${communication.id} THEN
                RAISE EXCEPTION 'Issue33 controlled audit failure';
            END IF;
            RETURN NEW;
        END; $$;
        CREATE TRIGGER "${triggerName}" BEFORE INSERT ON audit_log
        FOR EACH ROW EXECUTE FUNCTION "${triggerName}"();
    `);

    const changes = { summary: 'This is an edit test' };
    const communicationResponse = await attemptCommunicationEdit(headers, manufacturer, communication, changes);
    assert.equal(communicationResponse.status, 500);

    const persistenceResponse = await fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}`, {
        method: 'GET',
        headers,
    });
    assert.equal(persistenceResponse.status, 200);

    const { communications } = await persistenceResponse.json();
    const persistedCommunication = communications.find(c => c.id === communication.id);
    assert.ok(persistedCommunication, 'The communication log should remain retrievable');
    assert.equal(persistedCommunication.channel, channel);
    assert.equal(persistedCommunication.summary, summary);

    const auditResponse = await fetch(`${baseUrl}/api/audit`, {
        method: 'GET',
        headers,
    });
    assert.equal(auditResponse.status, 200);

    const { entries } = await auditResponse.json();
    const updates = entries.filter(entry => (
        entry.entity === 'manufacturer_communication' &&
        entry.entity_id === communication.id &&
        entry.action === 'update'
    ));
    assert.equal(updates.length, 0);

    await testApi.query(`DROP TRIGGER "${triggerName}" ON audit_log`);

    const communicationEditRetry = await attemptCommunicationEdit(headers, manufacturer, communication, changes);
    assert.equal(communicationEditRetry.status, 200);

    const { communication: editRetry } = await communicationEditRetry.json();
    assert.equal(editRetry.channel, communication.channel);
    assert.equal(editRetry.summary, 'This is an edit test');

    const auditRetryResponse = await fetch(`${baseUrl}/api/audit`, {
        method: 'GET',
        headers,
    });
    assert.equal(auditRetryResponse.status, 200);

    const { entries: entriesRetry } = await auditRetryResponse.json();
    const auditRetry = entriesRetry.filter(entry => (
        entry.entity === 'manufacturer_communication' &&
        entry.entity_id === editRetry.id &&
        entry.action === 'update'
    ));
    assert.equal(auditRetry.length, 1);

    const manufacturerResponse = await fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}`, {
        method: 'GET',
        headers,
    });
    assert.equal(manufacturerResponse.status, 200);

    const { communications: updatedCommunications } = await manufacturerResponse.json();
    const updatedPersistedComm = updatedCommunications.find(c => c.id === communication.id);
    assert.ok(updatedPersistedComm, 'The communication log should remain retrievable');
    assert.equal(updatedPersistedComm.channel, channel);
    assert.equal(updatedPersistedComm.summary, changes.summary);
});

test('no audit-write for a no-change update', async () => {
    const session = await loginAs(process.env.TEST_ADMIN_EMAIL);
    const headers = sessionHeaders(session);
    const { manufacturer } = await createManufacturerFixture(headers, 'TEST - no-audit-no-change');

    const manufacturerPatch = () => fetch(`${baseUrl}/api/manufacturers/${manufacturer.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
            lead_time_days: '8'
        }),
    });
    const manufacturerResponse = await manufacturerPatch();
    assert.equal(manufacturerResponse.status, 200);

    const { manufacturer: updatedManufacturer } = await manufacturerResponse.json();
    assert.equal(updatedManufacturer.id, manufacturer.id);
    assert.equal(updatedManufacturer.lead_time_days, 8);

    const getAudit = () => fetch(`${baseUrl}/api/audit`, {
        method: 'GET',
        headers,
    });
    const auditResponse = await getAudit();
    assert.equal(auditResponse.status, 200);

    const { entries } = await auditResponse.json();
    const auditFilter = (entries) => entries.filter(entry =>
        entry.action === 'update' &&
        entry.entity === 'manufacturer' &&
        entry.entity_id === updatedManufacturer.id
    );
    const auditEntry = auditFilter(entries);
    assert.equal(auditEntry.length, 1);
    assert.deepEqual(auditEntry[0].details, { lead_time_days: 8 });

    const manufacturerResponse2 = await manufacturerPatch();
    assert.equal(manufacturerResponse2.status, 200);

    const { manufacturer: updatedManufacturer2 } = await manufacturerResponse2.json();
    assert.equal(updatedManufacturer2.id, updatedManufacturer.id);
    assert.equal(updatedManufacturer2.lead_time_days, updatedManufacturer.lead_time_days);
    assert.equal(updatedManufacturer2.updated_at, updatedManufacturer.updated_at);

    const auditResponse2 = await getAudit();
    assert.equal(auditResponse2.status, 200);

    const { entries: entries2 } = await auditResponse2.json();
    const auditEntry2 = auditFilter(entries2);
    assert.equal(auditEntry2.length, 1);
});