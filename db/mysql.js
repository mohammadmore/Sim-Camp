// The MySQL driver. In the cPanel package it comes from vendor/deps.cjs (see scripts/build_cpanel.cjs).
export const loadMysql = async () => (await import('mysql2/promise')).default;
