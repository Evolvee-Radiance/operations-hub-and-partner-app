import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, canWrite, getUser } from '../../api.js';
import { statusPillClass, formatStatus } from '../../status.js';
import { formatCalendarDate } from '../../dateFormatting.js';
import ManufacturerDetailsSection from "./ManufacturerDetailsSection.jsx";
import SupplierMetricsSection from './SupplierMetricsSection.jsx';
import ContactsSection from "./ContactsSection.jsx";
import CommunicationsSection from "./CommunicationsSection.jsx";
import ReorderHistorySection from "./ReorderHistorySection.jsx";

export default function ManufacturerDetail() {
    const { id } = useParams();
    const activeManufacturerId = useRef(id);
    const latestLoad = useRef(0);
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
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

    function onReorderSaved(savedReorder) {
        setData(current => {
            if (savedReorder.manufacturer_id !== current?.manufacturer?.id) {
                return current;
            }

            const product = current.products.find(p => p.id === savedReorder.product_id)
            return {
                ...current,
                reorder_history: ([...current.reorder_history, {
                    ...savedReorder,
                        sku: product?.sku,
                        product_name: product?.name }]
                ).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id),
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

                <ReorderHistorySection
                    manufacturerId={manufacturer.id}
                    data={data}
                    onReorderSaved={onReorderSaved}
                    writable={writable}
                    pageBusy={busy}
                />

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