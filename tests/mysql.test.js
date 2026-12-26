// The shared API scenarios on MySQL/MariaDB (the storage used on cPanel). Needs TEST_DB_NAME etc., see node_server.js.
import { test, after } from 'node:test';
import { runOn, mysqlEnv, dropTables } from './node_server.js';

const env = mysqlEnv('t' + Date.now().toString(36) + '_');
if (!env) test('mysql scenarios', { skip: 'TEST_DB_NAME is not set' }, () => {});
else {
    after(() => dropTables(env));
    await runOn('mysql', env);
}
