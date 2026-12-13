import React, { useState } from "react";
import { onEnter, useFlash } from "../../ui.jsx";
import { api } from "../../api.js";
import EditableSection from "./EditableSection.jsx";


export default function ManufacturerDetailsSection({ manufacturer, onManufacturerSaved, writable, pageBusy }) {
    const [error, setError] = useFlash();
    const [message, setMessage] = useFlash();
    const [detailsDraft, setDetailsDraft] = useState(null);
    const [editing, setEditing] = useState(false);
    const [busy, setBusy] = useState(false);

    const savedDetails = {
        name: manufacturer.name,
        country: manufacturer.country ?? '',
        notes: manufacturer.notes ?? '',
    };

    const details = detailsDraft ?? savedDetails;

    function updateDetails(field, value) {
        setDetailsDraft((prev) => ({
            ...(prev ?? savedDetails),
            [field]: value,
        }));
    }

    function discardDraft() {
        if (pageBusy) return;
        setError('');
        setMessage('');
        setDetailsDraft(null);
        setEditing(false);
        setBusy(false);
        setMessage('Draft discarded.');
    }

    async function saveDetails() {
        if (pageBusy || busy || !writable) return;
        setError('');
        setMessage('');
        setBusy(true);
        try {
            const { manufacturer: updatedManufacturer } = await api(
                `/manufacturers/${manufacturer.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(details),
                }
            );

            const changedDetails = Object.fromEntries(
                Object.keys(details).map((field) => [field, updatedManufacturer[field]])
            );
            onManufacturerSaved({
                id: updatedManufacturer.id,
                ...changedDetails,
            });

            setEditing(false);
            setDetailsDraft(null);
            setMessage('Manufacturer details successfully saved.')
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    }

    const feedback = (
        <>
            {error && <div className="banner error" role="alert">{error}</div>}
            {message && <p className="banner notice" role="status">{message}</p>}
        </>
    );

    const summary = (
        <dl className="details-summary">
            <div>
                <dt>Country</dt>
                <dd>{manufacturer.country ?? '—'}</dd>
            </div>
            <div>
                <dt>Notes</dt>
                <dd className="details-notes">{manufacturer.notes ?? '–'}</dd>
            </div>
        </dl>
    );

    const form = (
        <>
            <div className="field" style={{flex: 1}}>
                <label>Name</label>
                <input
                    value={details.name}
                    onChange={(e) => updateDetails('name', e.target.value)}
                    onKeyDown={onEnter(saveDetails)}
                    disabled={pageBusy || busy || !writable}
                />
            </div>
            <div className="field" style={{flex: 1}}>
                <label>Country</label>
                <input
                    value={details.country}
                    onChange={(e) => updateDetails('country', e.target.value)}
                    onKeyDown={onEnter(saveDetails)}
                    disabled={pageBusy || busy || !writable}
                />
            </div>
            <div className="field" style={{flex: 1}}>
                <label htmlFor="manufacturer-notes">Notes</label>
                <textarea
                    id="manufacturer-notes"
                    rows={4}
                    value={details.notes}
                    onChange={(e) => updateDetails('notes', e.target.value)}
                    disabled={pageBusy || busy || !writable}
                />
            </div>
        </>
    );

    const editActions = (
        <>
            {writable && (
                <div className="editable-section-actions">
                    <button
                        className="primary"
                        onClick={saveDetails}
                        disabled={pageBusy || busy || !writable}
                    >
                        Save details
                    </button>
                    <button
                        className="primary"
                        onClick={discardDraft}
                        disabled={pageBusy || busy || !writable}
                    >
                        Discard draft
                    </button>
                </div>
            )}
        </>
    );

    return (
        <EditableSection
            classNameAs="tile wide"
            headingAs="h1"
            title={writable && editing ? null : manufacturer.name}
            canEdit={writable}
            editing={editing}
            onEdit={() => {setEditing(true); setMessage(''); setError('')}}
            editActions={editActions}
            summary={summary}
            optionalForm={form}
            feedback={feedback}
        />
    );
}