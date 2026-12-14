import React, {useCallback, useRef, useState} from 'react';
import { onEnter, useFlash } from "../../ui.jsx";
import {api, canWrite} from "../../api.js";
import EditableSection from "./EditableSection.jsx";
import {Link} from "react-router-dom";

const CHANNELS = ['email', 'phone', 'meeting', 'other'];
const EMPTY_COMM = { id: null, fields: { channel: 'email', summary: '' } };

export default function CommunicationsSection({ manufacturerId, communicationLog, onCommunicationSaved, writable, pageBusy }) {
    const [error, setError] = useFlash();
    const [message, setMessage] = useFlash();
    const communicationSummaryInput = useRef(null);
    const [communicationDraft, setCommunicationDraft] = useState(EMPTY_COMM);
    const [editing, setEditing] = useState(false);
    const [busy, setBusy] = useState(false);
    const saving = useRef(false);

    const communication = communicationDraft ?? EMPTY_COMM;

    function updateComm(field, value) {
        setCommunicationDraft(function (prev) {
            return {
                ...prev,
                fields: {
                    ...prev.fields,
                    [field]: value,
                },
            };
        });
    }

    function editComm(entry) {
        if (busy || !writable || saving.current || pageBusy) return;
        setCommunicationDraft({
            id: entry.id,
            fields: {
                channel: entry.channel,
                summary: entry.summary,
            },
        });
        setError('');
        setMessage('');
        communicationSummaryInput.current?.focus();
    }

    function discardDraft() {
        if (pageBusy || saving.current) return;
        setError('');
        setMessage('');
        setCommunicationDraft(EMPTY_COMM);
        setEditing(false);
        setMessage('Draft discarded.');
    }

    async function submitComm() {
        if (busy || !writable || saving.current || pageBusy) return;
        if (communication.fields.channel === '' || communication.fields.summary.trim() === '') {
            setError('Communication channel and summary must be set')
            return;
        }

        const isUpdating = communication.id !== null;
        const path = `/manufacturers/${manufacturerId}/communications` + (isUpdating ? `/${communication.id}` : '');
        saving.current = true;
        setBusy(true);
        setMessage('');
        setError('');
        try {
            const { communication: updatedCommunication } = await api(path, {
                method: isUpdating ? 'PATCH' : 'POST',
                body: JSON.stringify(communication.fields),
            });
            onCommunicationSaved(updatedCommunication, isUpdating);
            setCommunicationDraft(EMPTY_COMM);
            setEditing(false);
            setMessage(isUpdating ? 'Communication updated.' : 'Communication logged.');
        } catch (e) {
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
            {communicationLog.length === 0 && (
                <p className="empty">Nothing logged yet.</p>
            )}

            <table>
                <tbody>
                {communicationLog.map(function (c) {
                    return (
                        <tr key={c.id}>
                            <td style={{ width: 90 }}>
                                <span className="pill info">{c.channel}</span>
                                <br />
                                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                                    {new Date(c.logged_at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}
                                </span>
                            </td>
                            <td>
                                {c.summary}
                                {c.logged_by_name && (
                                    <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>
                                        — {c.logged_by_name}
                                    </span>
                                )}
                            </td>
                            {writable && editing && (
                                <td>
                                    <button
                                        className="link"
                                        onClick={() => editComm(c)}
                                        disabled={pageBusy || busy}
                                        aria-label={`Edit communication: ${c.summary}`}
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
                        {(communication.id !== null) ? 'Edit communication' : 'Log a communication'}
                    </h3>

                    <div className="row">
                        <select
                            value={communication.fields.channel}
                            onChange={(e) => updateComm('channel', e.target.value)}
                            style={{ maxWidth: 130 }}
                            disabled={pageBusy || busy}
                        >
                            {CHANNELS.map(function (c) {
                                return <option key={c}>{c}</option>;
                            })}
                        </select>
                        <textarea
                            ref={communicationSummaryInput}
                            rows={2}
                            placeholder="What was discussed or agreed"
                            value={communication.fields.summary}
                            onChange={(e) => updateComm('summary', e.target.value)}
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
                    <button className="primary" onClick={submitComm} disabled={pageBusy || busy}>
                        {busy ? 'Saving…' : (communication.id !== null) ? 'Update log entry' : 'Save log entry'}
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
                title="Communication Log"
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