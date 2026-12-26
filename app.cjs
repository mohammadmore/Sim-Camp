// Startup file for cPanel "Setup Node.js App" (Passenger / LiteSpeed load it with require()).
process.env.NODE_ENV = process.env.NODE_ENV || 'production';
process.chdir(__dirname);
import('./server.js').catch(err => { console.error('Startup failed:', err); process.exit(1); });
