// Startup file for cPanel "Setup Node.js App" (Passenger / LiteSpeed load it with require()).
// Before the first setup (no .env yet) it opens the setup page (setup/) instead of the app.
const fs = require('fs');
process.env.NODE_ENV = process.env.NODE_ENV || 'production';
process.chdir(__dirname);

if (parseInt(process.versions.node, 10) < 20) {
    require('http').createServer((req, res) => {
        res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(`<!DOCTYPE html><html lang="fa" dir="rtl"><meta name="viewport" content="width=device-width"><body style="font:18px/2 Tahoma;max-width:36em;margin:10vh auto;padding:0 20px"><h1>نسخه Node.js قدیمی است</h1><p>این برنامه با Node.js نسخه ۲۰ به بالا کار می‌کند و الان نسخه ${process.versions.node} انتخاب شده. در سی‌پنل، Setup Node.js App، دکمه مداد (Edit) را بزنید، Node.js version را روی ۲۲ بگذارید، Save و بعد Restart را بزنید.</p>`);
    }).listen(process.env.PORT || 3000);
} else {
    const configured = fs.existsSync('.env') || fs.existsSync('data/simcamp.sqlite')
        || ['DB_NAME', 'DB_ADAPTER', 'SQLITE_FILE', 'SUPERADMIN_PASS'].some(k => process.env[k]);
    import(configured ? './server.js' : './setup/index.js').catch(err => { console.error('Startup failed:', err); process.exit(1); });
}
