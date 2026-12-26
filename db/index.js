// Chooses the storage backend and exports one store object.
//   mysql   MySQL / MariaDB (cPanel): DB_NAME, DB_USER, DB_PASSWORD (default when DB_NAME is set)
//   sqlite  a local file, no setup, Node.js 22.5+ (default otherwise)
//   memory  tests and local trials only; data is lost on restart
// Store API (see memoryStore.js for the reference implementation):
//   info(), getCampDoc(id) -> {doc, rev} | null, getCampLogs(id), createCamp(id, doc, logs),
//   commit(id, {expectedRev, docChanges, logSet, logDelete}) -> rev, deleteCamp(id), listCamps(fields),
//   watchCamp(id, {onDoc, onLogs, onError}) -> unsubscribe, getSetting(key), setSetting(key, value),
//   createSettingIfAbsent(key, value) -> stored value, putMedia(name, data, type), getMedia(name),
//   listMedia() -> [{name, createdAt}], deleteMedia(name, olderThan)
import '../lib/env.js';
import { createMemoryStore } from './memoryStore.js';
import { createSqlStore } from './sqlStore.js';

export const ADAPTERS = ['mysql', 'sqlite', 'memory'];
export const adapterName = process.env.DB_ADAPTER || (process.env.DB_NAME ? 'mysql' : 'sqlite');
if (!ADAPTERS.includes(adapterName)) throw new Error(`DB_ADAPTER="${adapterName}" is not supported (${ADAPTERS.join(' | ')}).`);

export const store = adapterName === 'memory' ? createMemoryStore() : createSqlStore(adapterName);
console.log(`📦 Database adapter: ${adapterName}`);

export { ConflictError, ExistsError, NotFoundError } from './errors.js';
