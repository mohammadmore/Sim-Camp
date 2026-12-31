// State shared by all board/*.js files: the camp, the last data shown, and the queue of score splashes.

const urlParams = new URLSearchParams(window.location.search);
const pathParts = window.location.pathname.split('/');
let campId = urlParams.get('id');
if (!campId && pathParts[pathParts.length - 1] && pathParts[pathParts.length - 1] !== 'board.html') campId = pathParts[pathParts.length - 1];
const board = document.getElementById('board');
let previousScores = {};
let previousRanks = {};
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
// The small board inside the operator panel: silent, without buttons.
const previewOnly = urlParams.get('preview') === '1';
if (previewOnly) {
    audioCtx.resume = () => Promise.resolve();
    audioCtx.suspend().catch(() => {});
    document.documentElement.classList.add('board-preview');
}

// State and Splash Management
let latestState = null;

let isSplashing = false;
let splashQueue = [];
