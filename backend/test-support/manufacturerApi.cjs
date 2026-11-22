const { createTestApi } = require('./testApi.cjs');

// Keep this suite's route selection in one place; the lifecycle is shared.
function createManufacturerTestApi() {
    return createTestApi({ routes: [['/api/manufacturers', 'src/routes/manufacturers.js']] });
}

module.exports = { createManufacturerTestApi };
