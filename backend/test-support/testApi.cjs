const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const express = require('express');

const backendRoot = path.resolve(__dirname, '..');
const dbModule = path.join(backendRoot, 'src/config/db.js');

// Each test process owns a schema and API server. No requests reach the developer's
// running Hub, and committed API writes disappear when the schema is removed.
async function createTestApi({ routes = [] } = {}) {
    if (process.env.NODE_ENV === 'production') {
        throw new Error('API integration tests cannot run in production.');
    }
    if (require.cache[dbModule]) {
        throw new Error('Start the isolated test API before importing application database modules.');
    }

    const envPath = path.join(backendRoot, '.env');
    const localConfig = fs.existsSync(envPath) ? dotenv.parse(fs.readFileSync(envPath)) : {};
    const source = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || localConfig.DATABASE_URL;
    if (!source) throw new Error('Set TEST_DATABASE_URL or provide a local backend/.env DATABASE_URL.');
    const databaseUrl = new URL(source);
    if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(databaseUrl.hostname)) {
        throw new Error('API integration tests require a local PostgreSQL database.');
    }

    const accounts = [
        ['admin', 'TEST_ADMIN_EMAIL'],
        ['developer', 'TEST_DEVELOPER_EMAIL'],
        ['ops_manager', 'TEST_OPS_MANAGER_EMAIL'],
        ['marketing', 'TEST_MARKETING_EMAIL'],
        ['partner', 'TEST_PARTNER_EMAIL'],
    ];
    for (const key of ['TEST_ACCOUNT_PASSWORD', ...accounts.map(([, key]) => key)]) {
        if (!process.env[key]) throw new Error(`Missing ${key}; load backend/.env.test.local.`);
    }

    const schemaName = `opshub_test_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    // Remove any inherited search_path from the schema-management connection.
    databaseUrl.searchParams.delete('options');
    const managementPool = new Pool({ connectionString: databaseUrl.href, ssl: false, connectionTimeoutMillis: 5000 });
    let schemaCreated = false;
    let applicationPool;
    let server;
    let closed = false;
    const overrides = {
        DATABASE_URL: '',
        DATABASE_SSL: 'false',
        NODE_ENV: 'test',
        JWT_SECRET: crypto.randomBytes(48).toString('hex'),
        AUTO_SEED: 'false',
        CROSS_SITE_COOKIES: 'false',
        SHOPIFY_MODE: 'off',
        ZOHO_CRM_MODE: 'off',
        ZOHO_BOOKS_MODE: 'off',
        PARTNER_DASHBOARD_MODE: 'off',
    };
    const previousEnv = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]));

    async function close() {
        if (closed) return;
        closed = true;
        const errors = [];
        // Attempt every cleanup step even if an earlier one fails.
        if (server) {
            try { await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
            catch (error) { errors.push(error); }
        }
        if (applicationPool) {
            try { await applicationPool.end(); }
            catch (error) { errors.push(error); }
        }
        if (schemaCreated) {
            try { await managementPool.query(`DROP SCHEMA "${schemaName}" CASCADE`); }
            catch (error) { errors.push(error); }
        }
        try { await managementPool.end(); }
        catch (error) { errors.push(error); }
        for (const [key, value] of Object.entries(previousEnv)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        if (errors.length) throw new AggregateError(errors, `Failed to clean up isolated test schema ${schemaName}.`);
    }

    try {
        await managementPool.query(`CREATE SCHEMA "${schemaName}"`);
        schemaCreated = true;
        // No public-schema fallback: every application connection uses this schema.
        databaseUrl.searchParams.set('options', `-csearch_path=${schemaName}`);
        overrides.DATABASE_URL = databaseUrl.href;
        Object.assign(process.env, overrides);

        const db = require(dbModule);
        applicationPool = db.pool;
        const location = await db.query('SELECT current_schema() AS name');
        if (location.rows[0].name !== schemaName) throw new Error('Test database isolation check failed.');
        await db.query(fs.readFileSync(path.join(backendRoot, 'db/schema.sql'), 'utf8'));

        const passwordHash = await bcrypt.hash(process.env.TEST_ACCOUNT_PASSWORD, 10);
        for (const [role, key] of accounts) {
            await db.query('INSERT INTO users (email, password_hash, full_name, role) VALUES ($1,$2,$3,$4)',
                [process.env[key], passwordHash, `API test ${role}`, role]);
        }

        // Mount the real routes/middleware without server.js startup jobs or seeding.
        const app = express();
        app.use(express.json());
        app.use('/api/auth', require('../src/routes/auth'));
        // Paths are relative to backend/. Load routes only after configuring the test DB.
        for (const [mountPath, modulePath] of routes) {
            app.use(mountPath, require(path.resolve(backendRoot, modulePath)));
        }
        app.use('/api/audit', require('../src/routes/audit'));
        app.use((req, res) => res.status(404).json({ error: `No route: ${req.method} ${req.originalUrl}` }));
        app.use(require('../src/middleware/errorHandler').errorHandler);
        server = await new Promise((resolve, reject) => {
            const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
            instance.once('error', reject);
        });
        return {
            baseUrl: `http://127.0.0.1:${server.address().port}`,
            databaseUrl: databaseUrl.href,
            schemaName,
            query: db.query,
            close,
        };
    } catch (error) {
        try { await close(); }
        catch (cleanupError) { throw new AggregateError([error, cleanupError], 'Isolated test API setup and cleanup failed.'); }
        throw error;
    }
}

module.exports = { createTestApi };
