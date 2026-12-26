// Run with: npm test   (the shared API scenarios on the in-memory adapter)
import { runOn } from './node_server.js';
await runOn('memory');
