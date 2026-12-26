// The two-process tests of multi.test.js on MySQL/MariaDB.
process.env.MULTI_ADAPTER = 'mysql';
await import('./multi.test.js');
