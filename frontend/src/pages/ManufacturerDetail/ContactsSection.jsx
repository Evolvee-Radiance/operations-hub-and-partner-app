import React, {useRef, useState} from 'react';
import { onEnter, useFlash } from "../../ui.jsx";
import { api } from "../../api.js";
import EditableSection from "./EditableSection.jsx";

const EMPTY_CONTACT = { name: '', role: '', email: '', phone: '' };

export default function ContactsSection({ manufacturerId, contacts, onContactSaved, writable, pageBusy }) {
    const [error, setError] = useFlash();
    const [message, setMessage] = useFlash();
    const [contactId, setContactId] = useState(null);
    const [contactDraft, setContactDraft] = useState(EMPTY_CONTACT);
    const contactNameInput = useRef(null);
    const [editing, setEditing] = useState(false);
    const [busy, setBusy] = useState(false);
    const saving = useRef(false);

    const contact = contactDraft ?? EMPTY_CONTACT;

    function updateContact(field, value) {
        setContactDraft(function (prev) {
            return { ...prev, [field]: value };
        });
    }

    function editContact(entry) {
        if (busy || !writable || saving.current || pageBusy) return;
        setContactId(entry.id);
        setContactDraft({
            name: entry.name ?? '',
            role: entry.role ?? '',
            email: entry.email ?? '',
            phone: entry.phone ?? '',
        });
        setError('');
        setMessage('');
        contactNameInput.current?.focus();
    }

    function discardDraft() {
        if (pageBusy || saving.current) return;
        setError('');
        setMessage('');
        setContactId(null);
        setContactDraft(EMPTY_CONTACT);
        setEditing(false);
        setMessage('Draft discarded.');
    }

    async function submitContact() {
        // A ref also blocks repeated Enter/click events before React re-renders.
        if (busy || !writable || saving.current || pageBusy) return;
        if (!contact.name.trim()) {
            setError('Contact name is required.');
            return;
        }

        const isUpdating = contactId !== null;
        const path = `/manufacturers/${manufacturerId}/contacts` + (isUpdating ? `/${contactId}` : '');
        saving.current = true;
        setBusy(true);
        setError('');
        setMessage('');
        try {
            // The form exposes four fields. Omit notes so an edit preserves them.
            const { contact: savedContact } = await api(path, {
                method: isUpdating ? 'PATCH' : 'POST',
                body: JSON.stringify(contactDraft),
            });
            onContactSaved(savedContact, isUpdating)
            setContactId(null);
            setContactDraft(EMPTY_CONTACT);
            setEditing(false);
            setMessage(isUpdating ? 'Contact updated.' : 'Contact added.');
        } catch (e) {
            // Keep the selected contact and draft intact so the user can retry.
            setError(e.message);
        } finally {
            saving.current = false;
            setBusy(false);
        }
    }

    const feedback = (
        <>
            {error && <div className="banner error" role="alert">{error}</div>}
            {message && <p className="banner notice" role="status">{message}</p>}
        </>
    )

    const summary = (
        <>
            {contacts.length === 0 && (
                <p className="empty">No contacts yet — add the first one below.</p>
            )}

            <table>
                <tbody>
                {contacts.map(function (c) {
                    return (
                        <tr key={c.id}>
                            <td>
                                <strong>{c.name}</strong>
                                <br />
                                <span style={{ color: 'var(--muted)', fontSize: 12.5 }}>{c.role}</span>
                            </td>
                            <td>
                                {c.email}
                                <br />
                                <span style={{ color: 'var(--muted)' }}>{c.phone}</span>
                            </td>
                            {writable && editing && (
                                <td>
                                    <button
                                        className="link"
                                        onClick={() => editContact(c)}
                                        disabled={pageBusy || busy}
                                        aria-label={`Edit ${c.name}`}
                                    >
                                        Edit
                                    </button>
                                </td>
                            )}
                        </tr>
                    );
                })}
                </tbody>
            </table>

            {writable && editing && (
                <>
                    <h3 style={{ fontSize: 13, marginTop: 16 }}>
                        {contactId !== null ? 'Edit contact' : 'Add contact'}
                    </h3>

                    <div className="row">
                        <input
                            ref={contactNameInput}
                            aria-label="Contact name"
                            placeholder="Name"
                            value={contact.name}
                            onChange={(e) => updateContact('name', e.target.value)}
                            onKeyDown={onEnter(submitContact)}
                            disabled={pageBusy || busy}
                        />
                        <input
                            aria-label="Contact role"
                            placeholder="Role"
                            value={contact.role}
                            onChange={(e) => updateContact('role', e.target.value)}
                            onKeyDown={onEnter(submitContact)}
                            disabled={pageBusy || busy}
                        />
                    </div>

                    <div className="row" style={{ marginTop: 10, marginBottom: 18 }}>
                        <input
                            aria-label="Contact email"
                            placeholder="Email"
                            value={contact.email}
                            onChange={(e) => updateContact('email', e.target.value)}
                            onKeyDown={onEnter(submitContact)}
                            disabled={pageBusy || busy}
                        />
                        <input
                            aria-label="Contact phone"
                            placeholder="Phone"
                            value={contact.phone}
                            onChange={(e) => updateContact('phone', e.target.value)}
                            onKeyDown={onEnter(submitContact)}
                            disabled={pageBusy || busy}
                        />
                    </div>
                </>
            )}
        </>
    );

    const editActions = (
        <>
            {writable && editing && (
                <p>
                    <button className="primary" onClick={submitContact} disabled={pageBusy || busy}>
                        {saving.current ? 'Saving…' : contactId !== null ? 'Update contact' : 'Add contact'}
                    </button>
                    <button onClick={discardDraft} disabled={pageBusy || busy} style={{ marginLeft: 8 }}>
                        Discard edits
                    </button>
                </p>
            )}
        </>
    );

    return (
        <>
            <EditableSection
                title="Points of Contact"
                canEdit={writable}
                editing={editing}
                onEdit={() => {setEditing(true); setMessage(''); setError('')}}
                editActions={editActions}
                summary={summary}
                feedback={feedback}
            />
        </>
    )
}