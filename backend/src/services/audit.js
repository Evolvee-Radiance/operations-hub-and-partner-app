const { query } = require('../config/db');

// Existing callers remain best-effort. A transaction client opts into strict logging:
// use that same connection and propagate failures so the caller can roll back.
async function recordAudit(req, { action, entity, entityId, details }, { client } = {}) {
    const execute = client ? client.query.bind(client) : query;
    try {
        await execute(
            'INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, details) ' +
            'VALUES ($1, $2, $3, $4, $5, $6)',
            [
                req.user?.id ?? null,
                req.user?.name ?? null,
                action,
                entity,
                entityId ?? null,
                details ? JSON.stringify(details) : null,
            ]
        );
    } catch (err) {
        if (client) throw err;
        console.error('[audit] failed to record:', err.message);
    }
}

module.exports = { recordAudit };
