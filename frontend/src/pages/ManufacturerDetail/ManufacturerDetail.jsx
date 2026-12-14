import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { api, canWrite, getUser } from '../../api.js';
import { statusPillClass, formatStatus } from '../../status.js';
import { formatCalendarDate } from '../../dateFormatting.js';
import { onEnter } from '../../ui.jsx';
import ManufacturerDetailsSection from "./ManufacturerDetailsSection.jsx";
import SupplierMetricsSection from './SupplierMetricsSection.jsx';
import ContactsSection from "./ContactsSection.jsx";
import CommunicationsSection from "./CommunicationsSection.jsx";

export default function ManufacturerDetail() {
    const { id } = useParams();
    const activeManufacturerId = useRef(id);
    const latestLoad = useRef(0);
    const [params] = useSearchParams();
    const prefilled = useRef(false);
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [reorder, setReorder] = useState({ product_id: '', quantity_ordered: '', notes: '' });
    const [busy, setBusy] = useState(false);
    const writable = canWrite('manufacturers');

    const load = useCallback(function loadManufacturer() {
        if (activeManufacturerId.current !== id) return;

        const requestNumber = ++latestLoad.current;
        const isCurrent = () =>
            activeManufacturerId.current === id &&
            latestLoad.current === requestNumber;

        return api(`/manufacturers/${id}`)
            .then((result) => {
                if (isCurrent()) setData(result);
            })
            .catch(function (e) {
                if (isCurrent()) setError(e.message);
            });
    }, [id]);

    useEffect(function () {
        setError('');
        activeManufacturerId.current = id;
        load();
    }, [id, load]);

    // Prefill the reorder form when arriving via a "Reorder" link with a product in the query string.
    // Only runs once per page load (guarded by the prefilled ref).
    useEffect(function () {
        if (prefilled.current || !data) return;

        const pid = params.get('reorder_product');
        if (!pid || !data.products.some((p) => String(p.id) === pid)) return;

        prefilled.current = true;
        const lastOrder = data.reorder_history.find((r) => String(r.product_id) === pid);
        const qty = lastOrder
            ? String(lastOrder.quantity_ordered)
            : data.manufacturer.min_order_quantity
                ? String(data.manufacturer.min_order_quantity)
                : '';

        setReorder({ product_id: pid, quantity_ordered: qty, notes: '' });
        document.querySelector('[data-reorder-form]')
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, [data, params]);

    // POST a sub-resource, then clear its form and reload.
    async function post(path, body, reset) {
        if (busy || !writable) return;
        setError('');
        setBusy(true);
        try {
            await api(path, { method: 'POST', body: JSON.stringify(body) });
            reset();
            await load();
        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    }

    function updateReorder(field, value) {
        setReorder(function (prev) {
            return { ...prev, [field]: value };
        });
    }

    function submitReorder() {
        // Select and input values are strings; the API wants numbers.
        const body = {
            ...reorder,
            product_id: Number(reorder.product_id),
            quantity_ordered: Number(reorder.quantity_ordered),
        };
        post(
            `/manufacturers/${id}/reorders`,
            body,
            function () {
                setReorder({ product_id: '', quantity_ordered: '', notes: '' });
            }
        );
    }

    function onManufacturerSaved(updatedManufacturer) {
        setData(current => {
            if (updatedManufacturer.id !== current?.manufacturer?.id) return current;
            return {
                ...current,
                manufacturer: { ...current.manufacturer, ...updatedManufacturer },
            };
        });
    }

    function onContactSaved(savedContact, editing) {
        setData(current => {
            if (savedContact.manufacturer_id !== current?.manufacturer?.id) return current;
            return {
                ...current,
                contacts: (editing
                        ? current.contacts.map((entry) => entry.id === savedContact.id ? savedContact : entry)
                        : [...current.contacts, savedContact]
                ).sort((a, b) => a.name.localeCompare(b.name)),
            };
        });
    }

    function onCommunicationSaved(savedCommunication, editing) {
        const user = editing ? null : getUser()
        let entryToAppend = savedCommunication

        if (user && user.id === savedCommunication.logged_by) {
            entryToAppend = { ...savedCommunication, logged_by_name: user.name }
        }

        setData(current => {
            if (savedCommunication.manufacturer_id !== current?.manufacturer?.id) {
                return current;
            }
            return {
                ...current,
                communications: (editing
                        ? current.communications.map((entry) => entry.id === savedCommunication.id
                             ? { ...entry, ...savedCommunication }
                             : entry)
                        : [...current.communications, entryToAppend]
                ).sort((a, b) => b.logged_at.localeCompare(a.logged_at)),
            };
        });
    }

    const hasCurrentManufacturer = data != null && String(data.manufacturer.id) === id;

    if (error && !hasCurrentManufacturer) {
        return <div className="banner error">{error}</div>;
    }

    if (!hasCurrentManufacturer) {
        return <p className="empty">Loading…</p>;
    }

    const manufacturer = data.manufacturer;

    return (
        <>
            <p style={{ marginTop: 0 }}>
                <Link to="/manufacturers">← All manufacturers</Link>
            </p>

            {error && (
                <div className="banner error">{error}</div>
            )}

            <div className="grid">
                <ManufacturerDetailsSection
                    manufacturer={manufacturer}
                    onManufacturerSaved={onManufacturerSaved}
                    writable={writable}
                    pageBusy={busy}
                />
                <SupplierMetricsSection
                    manufacturer={manufacturer}
                    onManufacturerSaved={onManufacturerSaved}
                    writable={writable}
                    pageBusy={busy}
                />
                <ContactsSection
                    manufacturerId={manufacturer.id}
                    contacts={data.contacts}
                    onContactSaved={onContactSaved}
                    writable={writable}
                    pageBusy={busy}
                />
                <CommunicationsSection
                    manufacturerId={manufacturer.id}
                    communicationLog={data.communications}
                    onCommunicationSaved={onCommunicationSaved}
                    writable={writable}
                    pageBusy={busy}
                />

                <section className="tile">
                    <h2>Products made here</h2>

                    {data.products.length === 0 ? (
                        <p className="empty">
                            No SKUs / item IDs assigned. Assign products on the{' '}
                            <Link to="/products">Products &amp; thresholds</Link> page.
                        </p>
                    ) : (
                        <table>
                            <thead>
                                <tr>
                                    <th>SKU / Item ID</th>
                                    <th>Product</th>
                                    <th className="num">Reorder threshold</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.products.map(function (p) {
                                    return (
                                        <tr key={p.id}>
                                            <td>{p.sku}</td>
                                            <td>{p.name}</td>
                                            <td className="num">{p.threshold ?? '—'}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </section>

                <section className="tile" data-reorder-form>
                    <h2>Reorder history</h2>

                    {data.reorder_history.length === 0 && (
                        <p className="empty">No reorders logged yet.</p>
                    )}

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

                    <h3 style={{ fontSize: 13, marginTop: 16 }}>Log a reorder</h3>

                    <div className="row">
                        <select
                            value={reorder.product_id}
                            onChange={(e) => updateReorder('product_id', e.target.value)}
                        >
                            <option value="">Choose product…</option>
                            {data.products.map(function (p) {
                                return (
                                    <option key={p.id} value={p.id}>
                                        {p.sku} — {p.name}
                                    </option>
                                );
                            })}
                        </select>
                        <input
                            type="number"
                            min="1"
                            placeholder="Quantity"
                            value={reorder.quantity_ordered}
                            onChange={(e) => updateReorder('quantity_ordered', e.target.value)}
                            onKeyDown={onEnter(submitReorder)}
                            style={{ maxWidth: 120 }}
                        />
                    </div>

                    {writable && (
                    <p>
                        <button className="primary" onClick={submitReorder} disabled={busy}>
                            Log reorder
                        </button>
                    </p>
                    )}
                </section>

                <section className="tile wide">
                    <h2>Production runs</h2>

                    {data.production_runs.length === 0 ? (
                        <p className="empty">
                            No production runs. Start one from the{' '}
                            <Link to="/production">Production runs</Link> page.
                        </p>
                    ) : (
                        <table>
                            <thead>
                                <tr>
                                    <th>Product</th>
                                    <th className="num">Qty</th>
                                    <th>Status</th>
                                    <th>Expected</th>
                                    <th>Notes</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.production_runs.map(function (r) {
                                    return (
                                        <tr key={r.id}>
                                            <td>{r.sku ? `${r.sku} — ${r.product_name}` : '—'}</td>
                                            <td className="num">{r.quantity ?? '—'}</td>
                                            <td>
                                                <span className={statusPillClass(r.status)}>
                                                    {formatStatus(r.status)}
                                                </span>
                                            </td>
                                            <td>
                                                {formatCalendarDate(r.expected_date)}
                                            </td>
                                            <td style={{ color: 'var(--muted)' }}>{r.notes || ''}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </section>
            </div>
        </>
    );
}