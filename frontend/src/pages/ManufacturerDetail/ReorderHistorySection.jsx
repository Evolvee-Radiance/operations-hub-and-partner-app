import React, {useEffect, useRef, useState} from 'react';
import { onEnter, useFlash } from "../../ui.jsx";
import { api } from "../../api.js";
import EditableSection from "./EditableSection.jsx";
import { useSearchParams } from "react-router-dom";
import { formatCalendarDate } from "../../dateFormatting.js";
import FormActions from "./FormActions.jsx";

const EMPTY_REORDER = { product_id: '', quantity_ordered: '', notes: '' };

export default function ReorderHistorySection({ manufacturerId, data, onReorderSaved, writable, pageBusy }) {
    const [error, setError] = useFlash();
    const [message, setMessage] = useFlash();
    const [reorderDraft, setReorderDraft] = useState(EMPTY_REORDER);
    const [editing, setEditing] = useState(false);
    const [busy, setBusy] = useState(false);
    const prefilled = useRef(false);
    const [params] = useSearchParams();
    const reorderFormAnchor = useRef(null);
    const saving = useRef(false);

    const reorder = reorderDraft ?? EMPTY_REORDER;
    const hasAssignedProduct = data.products.length !== 0;

    // Prefill the reorder form when arriving via a "Reorder" link with a product in the query string.
    // Only runs once per page load (guarded by the prefilled ref).
    useEffect(function () {
        if (prefilled.current || !data || !writable) return;

        const pid = params.get('reorder_product');
        if (!pid || !data.products.some((p) => String(p.id) === pid)) return;

        setEditing(true);
        prefilled.current = true;
        const lastOrder = data.reorder_history.find((r) => String(r.product_id) === pid);
        const qty = lastOrder
            ? String(lastOrder.quantity_ordered)
            : data.manufacturer.min_order_quantity
                ? String(data.manufacturer.min_order_quantity)
                : '';

        setReorderDraft({ product_id: pid, quantity_ordered: qty, notes: '' });
        reorderFormAnchor.current?.scrollIntoView({ block: 'start' });
    }, [data, params]);

    function updateReorder(field, value) {
        setReorderDraft(function (prev) {
            return { ...prev, [field]: value };
        });
    }

    function discardDraft() {
        if (pageBusy || busy || saving.current) return;
        setError('');
        setMessage('');
        setReorderDraft(EMPTY_REORDER);
        setEditing(false);
        setMessage('Draft discarded.');
    }

    async function submitReorder() {
        if (busy || pageBusy || !writable || saving.current) return;

        const productId = Number(reorder.product_id);
        if (!productId) {
            setError('Select an assigned product.');
            return;
        }

        const quantity = Number(reorder.quantity_ordered)
        if (!Number.isInteger(quantity) || quantity < 1) {
            setError('Enter a positive whole quantity.')
            return
        }

        setError('');
        saving.current = true;
        setBusy(true);

        // Select and input values are strings; the API wants numbers.
        const body = {
            ...reorder,
            product_id: productId,
            quantity_ordered: quantity,
        };
        try {
            const { reorder: savedReorder } = await api(`/manufacturers/${manufacturerId}/reorders`, {
                method: 'POST',
                body: JSON.stringify(body)
            });
            onReorderSaved(savedReorder);
            setReorderDraft(EMPTY_REORDER);
            setEditing(false);
            setMessage('Reorder successfully saved.');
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
    );

    const summary = (
        <>
            {data.reorder_history.length === 0 && (
                <p className="empty">No reorders logged yet.</p>
            )}

            <div ref={reorderFormAnchor} />
            <table>
                <tbody>
                {data.reorder_history.map(function (r) {
                    return (
                        <tr key={r.id}>
                            <td>{formatCalendarDate(r.ordered_at)}</td>
                            <td>{r.sku} — {r.product_name}</td>
                            <td className="num">{r.quantity_ordered} units</td>
                        </tr>
                    );
                })}
                </tbody>
            </table>

            {writable && editing && (
                <>
                    <h3 style={{ fontSize: 13, marginTop: 16 }}>Log a reorder</h3>

                    <div className="row">
                        <select
                            value={reorder.product_id}
                            onChange={(e) => updateReorder('product_id', e.target.value)}
                            disabled={pageBusy || busy || !writable}
                            aria-label={`Product to reorder`}
                        >
                            {hasAssignedProduct ? (
                                <>
                                    <option value="">Choose product…</option>
                                    {data.products.map(function (p) {
                                        return (
                                            <option key={p.id} value={p.id}>
                                                {p.sku} — {p.name}
                                            </option>
                                        );
                                    })}
                                </>
                            ) : <option value="" disabled={!hasAssignedProduct}>No assigned products</option>}
                        </select>
                        <input
                            type="number"
                            min="1"
                            placeholder="Quantity"
                            value={reorder.quantity_ordered}
                            onChange={(e) => updateReorder('quantity_ordered', e.target.value)}
                            onKeyDown={onEnter(submitReorder)}
                            style={{ maxWidth: 120 }}
                            disabled={pageBusy || busy || !writable || !hasAssignedProduct}
                            aria-label={`Reorder quantity`}
                        />
                    </div>
                </>
            )}
        </>
    );

    const editActions = (
        <FormActions
            onSave={submitReorder}
            onDiscard={discardDraft}
            saveLabel='Log reorder'
            saving={busy}
            disabled={pageBusy || !writable}
            saveDisabled={!hasAssignedProduct}
        />
    );

    return (
        <>
            <EditableSection
                title={"Reorder history"}
                canEdit={writable}
                editing={editing}
                onEdit={() => {setEditing(true); setMessage(''); setError('')}}
                editActions={editActions}
                summary={summary}
                feedback={feedback}
            />
        </>
    );
}