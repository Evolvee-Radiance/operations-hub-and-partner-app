import React, { useState } from 'react';
import { onEnter } from "../../ui.jsx";
import { api } from "../../api.js";

export default function SupplierMetricsSection({ manufacturer, onManufacturerSaved, writable, pageBusy }) {
    const [metricsDraft, setMetricsDraft] = useState(null);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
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
                });
            onManufacturerSaved(updatedManufacturer);
            setMetricsDraft(null);
            setMessage('Supplier metrics successfully saved.');
        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    }

    return (
        <section className="tile">
            <h2>Supplier metrics</h2>

            {error && <div className="banner error" role="alert">{error}</div>}
            {message && <p role="status">{message}</p>}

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

            {writable && (
                <p>
                    <button
                        className="primary"
                        onClick={saveMetrics}
                        disabled={pageBusy || busy || !writable}
                    >
                        Save metrics
                    </button>
                </p>
            )}
        </section>
    )
}