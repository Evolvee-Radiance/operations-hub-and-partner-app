import React, { useState } from 'react';
import { onEnter, useFlash } from "../../ui.jsx";
import { api } from "../../api.js";
import EditableSection from "./EditableSection.jsx";

export default function SupplierMetricsSection({ manufacturer, onManufacturerSaved, writable, pageBusy }) {
    const [error, setError] = useFlash();
    const [message, setMessage] = useFlash();
    const [metricsDraft, setMetricsDraft] = useState(null);
    const [editing, setEditing] = useState(false);
    const [busy, setBusy] = useState(false);

    const savedMetrics = {
        lead_time_days: manufacturer.lead_time_days ?? '',
        min_order_quantity: manufacturer.min_order_quantity ?? '',
        payment_terms: manufacturer.payment_terms ?? '',
        quality_rating: manufacturer.quality_rating ?? '',
    };

    const metrics = metricsDraft ?? savedMetrics;

    function updateMetrics(field, value) {
        setMetricsDraft((prev) => ({
            ...(prev ?? savedMetrics),
            [field]: value,
        }));
    }

    function discardDraft() {
        if (pageBusy) return;
        setError('');
        setMessage('');
        setMetricsDraft(null);
        setEditing(false);
        setBusy(false);
        setMessage('Draft discarded.');
    }

    async function saveMetrics() {
        if (pageBusy || busy || !writable) return;
        setError('');
        setMessage('');
        setBusy(true);
        try {
            const { manufacturer: updatedManufacturer } = await api(
                `/manufacturers/${manufacturer.id}`,
                {
                    method: 'PATCH',
                    body: JSON.stringify(metrics)
                }
            );

            const changedMetrics = Object.fromEntries(
                Object.keys(metrics).map((field) => [field, updatedManufacturer[field]])
            );
            onManufacturerSaved({
                id: updatedManufacturer.id,
                ...changedMetrics,
            });
            setEditing(false);
            setMetricsDraft(null);
            setMessage('Supplier metrics successfully saved.');
        } catch (e) {
            setError(e.message);
        } finally {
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
            <>
                <dl className="metrics-summary">
                    <div>
                        <dt>Lead time (days)</dt>
                        <dd>{manufacturer.lead_time_days ?? '—'}</dd>
                    </div>
                    <div>
                        <dt>Min order qty</dt>
                        <dd>{manufacturer.min_order_quantity ?? '—'}</dd>
                    </div>
                    <div>
                        <dt>Payment terms</dt>
                        <dd>{manufacturer.payment_terms ?? '–'}</dd>
                    </div>
                    <div>
                        <dt>Quality (1-5)</dt>
                        <dd>{manufacturer.quality_rating ?? '–'}</dd>
                    </div>
                </dl>
            </>

            <p style={{color: 'var(--muted)', fontSize: 13}}>
                Avg production time:{' '}
                <strong style={{color: 'var(--ink)'}}>
                    {manufacturer.avg_production_days != null ? `${manufacturer.avg_production_days} days` : '—'}
                </strong>{' '}
                (from received production runs)
            </p>
        </>
    );

    const form = (
        <>
            <div className="row">
                <div className="field" style={{flex: 1}}>
                    <label>Lead time (days)</label>
                    <input
                        type="number"
                        min="0"
                        value={metrics.lead_time_days}
                        onChange={(e) => updateMetrics('lead_time_days', e.target.value)}
                        onKeyDown={onEnter(saveMetrics)}
                        disabled={pageBusy || busy || !writable}
                    />
                </div>
                <div className="field" style={{flex: 1}}>
                    <label>Min order qty</label>
                    <input
                        type="number"
                        min="0"
                        value={metrics.min_order_quantity}
                        onChange={(e) => updateMetrics('min_order_quantity', e.target.value)}
                        onKeyDown={onEnter(saveMetrics)}
                        disabled={pageBusy || busy || !writable}
                    />
                </div>
            </div>

            <div className="row">
                <div className="field" style={{flex: 1}}>
                    <label>Payment terms</label>
                    <input
                        placeholder="e.g. Net 30"
                        value={metrics.payment_terms}
                        onChange={(e) => updateMetrics('payment_terms', e.target.value)}
                        onKeyDown={onEnter(saveMetrics)}
                        disabled={pageBusy || busy || !writable}
                    />
                </div>
                <div className="field" style={{flex: 1}}>
                    <label>Quality (1-5)</label>
                    <input
                        type="number"
                        min="1"
                        max="5"
                        value={metrics.quality_rating}
                        onChange={(e) => updateMetrics('quality_rating', e.target.value)}
                        onKeyDown={onEnter(saveMetrics)}
                        disabled={pageBusy || busy || !writable}
                    />
                </div>
            </div>

            <p style={{color: 'var(--muted)', fontSize: 13}}>
                Avg production time:{' '}
                <strong style={{color: 'var(--ink)'}}>
                    {manufacturer.avg_production_days != null ? `${manufacturer.avg_production_days} days` : '—'}
                </strong>{' '}
                (from received production runs)
            </p>
        </>
    );

    const editActions = (
        <>
            {writable && (
                <div className="editable-section-actions">
                    <button
                        className="primary"
                        onClick={saveMetrics}
                        disabled={pageBusy || busy || !writable}
                    >
                        Save metrics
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
        <>
            <EditableSection
                title="Supplier metrics"
                canEdit={writable}
                editing={editing}
                onEdit={() => {setEditing(true); setMessage(''); setError('')}}
                editActions={editActions}
                summary={summary}
                optionalForm={form}
                feedback={feedback}
            />
        </>
    )
}