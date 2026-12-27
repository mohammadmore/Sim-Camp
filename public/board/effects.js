// Sounds and confetti.

// Short sound: 'success' rises, anything else falls.
function playSound(type) {
    if (!Feat.shown(latestState, 'sound')) return;
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    
    if (type === 'success') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, audioCtx.currentTime); 
        osc.frequency.setValueAtTime(659.25, audioCtx.currentTime + 0.1); 
        gainNode.gain.setValueAtTime(0.3, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.5);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.5);
    } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(250, audioCtx.currentTime);
        osc.frequency.setValueAtTime(200, audioCtx.currentTime + 0.1);
        gainNode.gain.setValueAtTime(0.3, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.4);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.4);
    }
}

let activeAlarmOsc = null;
let activeAlarmInterval = null;

function startSirenAlarm() {
    if (!Feat.shown(latestState, 'sound')) return;
    try {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        stopSirenAlarm();
        
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sawtooth';
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        
        gain.gain.setValueAtTime(0.18, audioCtx.currentTime);
        osc.start();
        
        let high = true;
        osc.frequency.setValueAtTime(750, audioCtx.currentTime);
        activeAlarmInterval = setInterval(() => {
            if (!osc) return;
            try {
                high = !high;
                const freq = high ? 880 : 620;
                osc.frequency.setTargetAtTime(freq, audioCtx.currentTime, 0.08);
            } catch(e) {}
        }, 240);
        
        activeAlarmOsc = { osc, gain };
    } catch(e) {
        console.warn('Siren audio error:', e);
    }
}

function stopSirenAlarm() {
    if (activeAlarmInterval) {
        clearInterval(activeAlarmInterval);
        activeAlarmInterval = null;
    }
    if (activeAlarmOsc) {
        try {
            activeAlarmOsc.gain.gain.linearRampToValueAtTime(0.01, audioCtx.currentTime + 0.08);
            setTimeout(() => {
                try { activeAlarmOsc.osc.stop(); } catch(e){}
                activeAlarmOsc = null;
            }, 100);
        } catch(e) {
            activeAlarmOsc = null;
        }
    }
}

function playSuccessChime() {
    if (!Feat.shown(latestState, 'sound')) return;
    try {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
        notes.forEach((freq, idx) => {
            setTimeout(() => {
                try {
                    const osc = audioCtx.createOscillator();
                    const gain = audioCtx.createGain();
                    osc.type = 'triangle';
                    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
                    osc.connect(gain);
                    gain.connect(audioCtx.destination);
                    gain.gain.setValueAtTime(0.22, audioCtx.currentTime);
                    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.45);
                    osc.start();
                    osc.stop(audioCtx.currentTime + 0.45);
                } catch(e){}
            }, idx * 75);
        });
    } catch(e) {}
}

function triggerConfetti() {
    if (reducedMotion() || !Feat.shown(latestState, 'confetti')) return;
    try {
        if (typeof confetti === 'function') {
            confetti({
                particleCount: 80,
                spread: 100,
                origin: { y: 0.55 },
                colors: ['#10B981', '#34D399', '#FBBF24', '#60A5FA', '#F472B6', '#F59E0B']
            });
            setTimeout(() => {
                confetti({
                    particleCount: 55,
                    angle: 60,
                    spread: 65,
                    origin: { x: 0.05, y: 0.7 },
                    colors: ['#10B981', '#34D399', '#FBBF24', '#60A5FA']
                });
                confetti({
                    particleCount: 55,
                    angle: 120,
                    spread: 65,
                    origin: { x: 0.95, y: 0.7 },
                    colors: ['#10B981', '#34D399', '#FBBF24', '#60A5FA']
                });
            }, 220);
        } else {
            launchFallbackConfetti();
        }
    } catch(e) {
        launchFallbackConfetti();
    }
}

function launchFallbackConfetti() {
    const canvas = document.createElement('canvas');
    canvas.style.position = 'fixed';
    canvas.style.inset = '0';
    canvas.style.width = '100vw';
    canvas.style.height = '100vh';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '3000';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const particles = [];
    const colors = ['#10B981', '#34D399', '#FBBF24', '#60A5FA', '#F472B6', '#F59E0B'];
    for (let i = 0; i < 90; i++) {
        particles.push({
            x: canvas.width / 2 + (Math.random() - 0.5) * 200,
            y: canvas.height * 0.45,
            vx: (Math.random() - 0.5) * 16,
            vy: (Math.random() - 1.2) * 14,
            size: Math.random() * 8 + 4,
            color: colors[Math.floor(Math.random() * colors.length)],
            rot: Math.random() * 360,
            rotSpeed: (Math.random() - 0.5) * 12
        });
    }

    let start = Date.now();
    function draw() {
        if (Date.now() - start > 2400) {
            canvas.remove();
            return;
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        particles.forEach(p => {
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.4;
            p.rot += p.rotSpeed;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate((p.rot * Math.PI) / 180);
            ctx.fillStyle = p.color;
            ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 1.5);
            ctx.restore();
        });
        requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
}
