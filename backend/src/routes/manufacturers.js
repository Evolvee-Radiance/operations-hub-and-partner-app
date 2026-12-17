const express = require('express');
const { query, pool } = require('../config/db');
const { authenticate, requirePermission, requireWrite } = require('../middleware/auth');
const { asyncRoute } = require('../middleware/errorHandler');
const { validateId } = require('../middleware/validateId');
const { recordAudit } = require('../services/audit');
const { reorder, ReorderValidationError } = require("../services/reorder");

const router = express.Router();

router.use(authenticate, requirePermission('manufacturers'), requireWrite('manufacturers'));
router.param('id', validateId);
router.param('contact_id', validateId);
router.param('communication_id', validateId);

router.get('/', asyncRoute(async (req, res) => {
    const sql =
        'SELECT m.*, ' +
        '    (SELECT COUNT(*)::int FROM products p ' +
        '     WHERE p.manufacturer_id = m.id) AS product_count, ' +
        '    (SELECT COUNT(*)::int FROM production_runs pr ' +
        '     WHERE pr.manufacturer_id = m.id ' +
        "       AND pr.status IN ('ordered', 'in_production', 'shipped')) AS active_runs, " +
        '    (SELECT ROUND(AVG(EXTRACT(EPOCH FROM (pr.updated_at - pr.created_at)) / 86400.0)::numeric, 1) ' +
        '     FROM production_runs pr ' +
        "     WHERE pr.manufacturer_id = m.id AND pr.status = 'received') AS avg_production_days, " +
        '    (SELECT MAX(c.logged_at) FROM communications c ' +
        '     WHERE c.manufacturer_id = m.id) AS last_contacted ' +
        'FROM manufacturers m ' +
        'ORDER BY m.name';

    const result = await query(sql);

    res.json({ manufacturers: result.rows });
}));

router.get('/:id', asyncRoute(async (req, res) => {
    const id = Number(req.params.id);

    const mfr = await query(
        'SELECT m.*, ' +
        '    (SELECT ROUND(AVG(EXTRACT(EPOCH FROM (pr.updated_at - pr.created_at)) / 86400.0)::numeric, 1) ' +
        '     FROM production_runs pr ' +
        "     WHERE pr.manufacturer_id = m.id AND pr.status = 'received') AS avg_production_days " +
        'FROM manufacturers m WHERE m.id = $1',
        [id]
    );

    if (!mfr.rows[0]) {
        return res.status(404).json({ error: 'Manufacturer not found.' });
    }

    // Load everything related to this manufacturer in parallel.
    const contactsSql =
        'SELECT * FROM manufacturer_contacts WHERE manufacturer_id = $1 ORDER BY name';

    const productsSql =
        'SELECT p.*, rt.threshold ' +
        'FROM products p ' +
        'LEFT JOIN reorder_thresholds rt ON rt.product_id = p.id ' +
        'WHERE p.manufacturer_id = $1 ' +
        'ORDER BY p.sku';

    const commsSql =
        'SELECT c.*, u.full_name AS logged_by_name, mc.name AS contact_name ' +
        'FROM communications c ' +
        'LEFT JOIN users u ON u.id = c.logged_by ' +
        'LEFT JOIN manufacturer_contacts mc ON mc.id = c.contact_id ' +
        'WHERE c.manufacturer_id = $1 ' +
        'ORDER BY c.logged_at DESC';

    const runsSql =
        'SELECT pr.*, p.sku, p.name AS product_name ' +
        'FROM production_runs pr ' +
        'LEFT JOIN products p ON p.id = pr.product_id ' +
        'WHERE pr.manufacturer_id = $1 ' +
        'ORDER BY pr.created_at DESC';

    const historySql =
        'SELECT rh.*, p.sku, p.name AS product_name ' +
        'FROM reorder_history rh ' +
        'JOIN products p ON p.id = rh.product_id ' +
        'WHERE rh.manufacturer_id = $1 ' +
        'ORDER BY rh.created_at DESC, rh.id DESC';

    const [contacts, products, comms, runs, history] = await Promise.all([
        query(contactsSql, [id]),
        query(productsSql, [id]),
        query(commsSql, [id]),
        query(runsSql, [id]),
        query(historySql, [id])
    ]);

    res.json({
        manufacturer: mfr.rows[0],
        contacts: contacts.rows,
        products: products.rows,
        communications: comms.rows,
        production_runs: runs.rows,
        reorder_history: history.rows
    });
}));

router.post('/', asyncRoute(async (req, res) => {
    const body = req.body || {};
    const name = body.name;
    const country = body.country;
    const notes = body.notes;

    if (!name) {
        return res.status(400).json({ error: 'Manufacturer name is required.' });
    }

    const countryValue = country || null;
    const notesValue = notes || null;
    const leadTimeValue = body.lead_time_days === '' || body.lead_time_days == null ? null : Number(body.lead_time_days);
    const moqValue = body.min_order_quantity === '' || body.min_order_quantity == null ? null : Number(body.min_order_quantity);
    const paymentTermsValue = body.payment_terms || null;
    const qualityValue = body.quality_rating === '' || body.quality_rating == null ? null : Number(body.quality_rating);

    const result = await query(
        'INSERT INTO manufacturers (name, country, notes, lead_time_days, min_order_quantity, payment_terms, quality_rating) ' +
        'VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *',
        [name, countryValue, notesValue, leadTimeValue, moqValue, paymentTermsValue, qualityValue]
    );

    await recordAudit(req, {
        action: 'create', entity: 'manufacturer', entityId: result.rows[0].id,
        details: { name },
    });

    res.status(201).json({ manufacturer: result.rows[0] });
}));

const MANUFACTURER_METRIC_FIELDS = ['name', 'country', 'notes', 'lead_time_days', 'min_order_quantity', 'payment_terms', 'quality_rating'];

router.patch('/:id', asyncRoute(async (req, res) => {
    const body = req.body || {};
    const id = Number(req.params.id);

    const fields = Object.keys(body);
    if (fields.length === 0 || fields.some((field) => !MANUFACTURER_METRIC_FIELDS.includes(field))) {
        return res.status(400).json({ error: 'Supply only editable metric fields: name, country, notes, lead time, minimum order quantity, payment terms, quality rating.' });
    }

    const updates = {};
    for (const field of fields) {
        const value = body[field];
        switch (field) {
            case 'name': {
                if (typeof value !== 'string' || !value.trim()) {
                    return res.status(400).json({ error: `Manufacturer ${field} is required.` });
                }
                updates[field] = value;
                break;
            }
            case 'lead_time_days':
            case 'min_order_quantity':
            case 'quality_rating': {
                if (value === '' || value == null) {
                    updates[field] = null;
                    break;
                }

                const isIntegerString = typeof value === 'string' && /^[+-]?\d+$/.test(value.trim());
                const normalized = isIntegerString ? Number(value) : value;

                if (!Number.isSafeInteger(normalized)) {
                    return res.status(400).json({ error: `${field} should be an integer.` });
                }

                updates[field] = normalized;
                break;
            }
            default: {
                updates[field] = value || null;
                break;
            }
        }
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const current = await client.query(
            'SELECT * FROM manufacturers ' +
            `WHERE id = $1 FOR UPDATE`,
            [id]
        );
        const manufacturerMetrics = current.rows[0];
        if (!manufacturerMetrics) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Manufacturer not found' });
        }

        const changedFields = fields.filter(field => manufacturerMetrics[field] !== updates[field]);
        if (changedFields.length === 0) {
            await client.query('COMMIT');
            return res.status(200).json({ manufacturer: manufacturerMetrics });
        }

        const set = changedFields.map((field, index) => `${field} = $${index + 1}`);
        const parameters = changedFields.map((field) => updates[field]);
        parameters.push(id); // id = parameters.length

        const updateResults = await client.query(
            `UPDATE manufacturers SET ${set.join(', ')} ` +
            `WHERE id = $${parameters.length} RETURNING *`,
            parameters
        );
        const updatedMetrics = updateResults.rows[0];
        if (!updatedMetrics) {
            await client.query('ROLLBACK');
            return res.status(404).json({error: 'Manufacturer not found.'});
        }

        await recordAudit(req, {
            action: 'update',
            entity: 'manufacturer',
            entityId: id,
            details: Object.fromEntries(
                changedFields.map((field) => [field, updatedMetrics[field]])
            ),
        }, { client });

        await client.query('COMMIT');
        res.status(200).json({ manufacturer: updatedMetrics });
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}));

router.post('/:id/contacts', asyncRoute(async (req, res) => {
    const body = req.body || {};
    const name = body.name;
    const role = body.role;
    const email = body.email;
    const phone = body.phone;
    const notes = body.notes;

    if (!name) {
        return res.status(400).json({ error: 'Contact name is required.' });
    }

    const roleValue = role || null;
    const emailValue = email || null;
    const phoneValue = phone || null;
    const notesValue = notes || null;

    const manufacturerId = Number(req.params.id);
    const sql =
        'INSERT INTO manufacturer_contacts ' +
        '    (manufacturer_id, name, role, email, phone, notes) ' +
        'VALUES ($1, $2, $3, $4, $5, $6) RETURNING *';

    const result = await query(sql, [manufacturerId, name, roleValue, emailValue, phoneValue, notesValue]);
    res.status(201).json({ contact: result.rows[0] });
}));

// A contact keeps its identity; the audit stores its editable values before/after.
const CONTACT_FIELDS = ['name', 'role', 'email', 'phone', 'notes'];

router.patch('/:id/contacts/:contact_id', asyncRoute(async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({ error: 'Contact changes must be an object.' });
    }

    const fields = Object.keys(body);
    if (fields.length === 0 || fields.some((field) => !CONTACT_FIELDS.includes(field))) {
        return res.status(400).json({ error: 'Supply only editable contact fields: name, role, email, phone, notes.' });
    }

    const updates = {};
    for (const field of fields) {
        const value = body[field];
        if (field === 'name') {
            if (typeof value !== 'string' || !value.trim()) {
                return res.status(400).json({ error: 'Contact name is required.' });
            }
            updates[field] = value;
        } else {
            if (value !== null && typeof value !== 'string') {
                return res.status(400).json({ error: `Contact ${field} must be text or null.` });
            }
            updates[field] = value === '' ? null : value;
        }
    }

    const manufacturerId = Number(req.params.id);
    const contactId = Number(req.params.contact_id);
    const snapshot = (contact) => Object.fromEntries(CONTACT_FIELDS.map((field) => [field, contact[field]]));
    const client = await pool.connect();

    try {
        await client.query('BEGIN');
        // Serialize edits to this contact so the audit's "before" is the value
        // actually replaced, even when two requests arrive together.
        const current = await client.query(
            'SELECT * FROM manufacturer_contacts WHERE id = $1 AND manufacturer_id = $2 FOR UPDATE',
            [contactId, manufacturerId]
        );
        const contact = current.rows[0];
        if (!contact) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Contact not found for this manufacturer.' });
        }

        const changedFields = fields.filter((field) => contact[field] !== updates[field]);
        if (changedFields.length === 0) {
            await client.query('COMMIT');
            return res.json({ contact });
        }

        // Dynamically handles varied amounts of changes
        const values = changedFields.map((field) => updates[field]);
        const set = changedFields.map((field, index) => `${field} = $${index + 1}`);
        values.push(contactId, manufacturerId); // contactId = values.legnth - 1; manufacturerId = values.length
        const updated = await client.query(
            `UPDATE manufacturer_contacts SET ${set.join(', ')} ` +
            `WHERE id = $${values.length - 1} AND manufacturer_id = $${values.length} RETURNING *`,
            values
        );
        const updatedContact = updated.rows[0];

        await recordAudit(req, {
            action: 'update',
            entity: 'manufacturer_contact',
            entityId: contactId,
            details: { before: snapshot(contact), after: snapshot(updatedContact) },
        }, { client });

        await client.query('COMMIT');
        res.json({ contact: updatedContact });
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}));

router.post('/:id/communications', asyncRoute(async (req, res) => {
    const body = req.body || {};
    const channel = body.channel;
    const summary = body.summary;
    const contactId = body.contact_id;

    if (!summary) {
        return res.status(400).json({ error: 'A summary of the communication is required.' });
    }

    const channelValue = channel || 'email';
    const contactIdValue = contactId || null;

    const manufacturerId = Number(req.params.id);
    const sql =
        'INSERT INTO communications ' +
        '    (manufacturer_id, contact_id, channel, summary, logged_by) ' +
        'VALUES ($1, $2, $3, $4, $5) RETURNING *';

    const result = await query(sql, [manufacturerId, contactIdValue, channelValue, summary, req.user.id]);
    res.status(201).json({ communication: result.rows[0] });
}));

const COMMUNICATION_FIELDS = ['channel', 'summary'];
const ALLOWED_CHANNELS = ['email', 'phone', 'meeting', 'other'];

router.patch('/:id/communications/:communication_id', asyncRoute(async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({error: 'Communication changes must be an object.'});
    }

    const fields = Object.keys(body);
    if (fields.length === 0 || fields.some((field) => !COMMUNICATION_FIELDS.includes(field))) {
        return res.status(400).json({ error: 'Supply only editable communication fields: channel, summary.' });
    }

    const updates = {};
    for (const field of fields) {
        const value = body[field];
        switch (field) {
            case 'summary': {
                if (typeof value !== 'string' || !value.trim()) {
                    return res.status(400).json({ error: `Communication ${field} is required.` });
                }
                updates[field] = value;
                break;
            }
            case 'channel': {
                if (!ALLOWED_CHANNELS.includes(value)) {
                    return res.status(400).json({ error: `Communication ${field} is required.`})
                }
                updates[field] = value;
                break;
            }
        }
    }

    const manufacturerId = Number(req.params.id);
    const communicationId = Number(req.params.communication_id);
    const snapshot = (communication) => Object.fromEntries(COMMUNICATION_FIELDS.map((field) => [field, communication[field]]));
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const communicationsResult = await client.query(
            'SELECT * FROM communications WHERE manufacturer_id = $1 AND id = $2 FOR UPDATE',
            [manufacturerId, communicationId]
        );
        const communication = communicationsResult.rows[0];
        if (!communication) {
            await client.query('ROLLBACK');
            return res.status(404).json({error: 'Communication log could not be found.'});
        }

        const changedFields = fields.filter(field => communication[field] !== updates[field]);
        if (changedFields.length === 0) {
            await client.query('COMMIT');
            return res.json({ communication });
        }

        const values = changedFields.map((field) => updates[field]);
        const set = changedFields.map((field, index) => `${field} = $${index + 1}`);
        values.push(communicationId, manufacturerId); // communicationId = values.legnth - 1; manufacturerId = values.length
        const updated = await client.query(
            `UPDATE communications SET ${set.join(', ')} ` +
            `WHERE id = $${values.length - 1} AND manufacturer_id = $${values.length} RETURNING *`,
            values
        );
        const updatedCommunication = updated.rows[0];

        await recordAudit(req, {
            action: 'update',
            entity: 'manufacturer_communication',
            entityId: communicationId,
            details: { before: snapshot(communication), after: snapshot(updatedCommunication) },
            }, { client });

        await client.query('COMMIT');
        res.json({ communication: updatedCommunication });
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}));

router.post('/:id/reorders', asyncRoute(async (req, res) => {
    const body = req.body || {};
    const manufacturerId = Number(req.params.id);
    const userId = req.user.id;

    try {
        const result = await reorder(body, manufacturerId, userId, { query });
        const createdReorder = result.reorder;

        await recordAudit(req, {
            action: 'create',
            entity: 'reorder',
            entityId: createdReorder.id,
            details: {
                productId : createdReorder.product_id,
                manufacturerId : createdReorder.manufacturer_id,
                quantity : createdReorder.quantity_ordered,
                alertId : null,
            },
        });

        return res.status(201).json(result);
    } catch (err) {
        if (err instanceof ReorderValidationError) {
            return res.status(400).json({ error: err.message });
        }
        throw err;
    }
}));

module.exports = router;