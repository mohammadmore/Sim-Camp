// State shared by all operator/*.js files: the camp, the signed-in user, and the last data from the server.

const urlParams = new URLSearchParams(window.location.search);
const pathParts = window.location.pathname.split('/');
let campId = urlParams.get('id');
if (!campId && pathParts[pathParts.length - 1] && pathParts[pathParts.length - 1] !== 'operator.html' && pathParts[pathParts.length - 1] !== 'operator') campId = pathParts[pathParts.length - 1];
if (campId && !/^[A-Za-z0-9_-]{1,64}$/.test(campId)) campId = null;

// The installed app opens operator.html without an id: go back to the last camp used here.
try {
    if (campId) localStorage.setItem('last_camp_id', campId);
    else if (localStorage.getItem('last_camp_id')) { window.location.replace('operator.html?id=' + encodeURIComponent(localStorage.getItem('last_camp_id'))); }
} catch (e) { /* storage unavailable */ }

window.AUTH_STORAGE_KEY = 'camp_token_' + campId;

// Older versions kept the password itself in the browser; remove it.
try { sessionStorage.removeItem('camp_auth_' + campId); } catch (e) {}

const COLORS = [
    '#000000', '#ffffff', '#808080', '#c0c0c0', '#a9a9a9',
    '#ff0000', '#800000', '#ff5733', '#ffa500', '#ff8c00',
    '#ffff00', '#ffd700', '#bdb76b', '#f0e68c', '#eee8aa',
    '#008000', '#00ff00', '#32cd32', '#228b22', '#006400',
    '#0000ff', '#000080', '#00bfff', '#1e90ff', '#4169e1',
    '#800080', '#ff00ff', '#8b008b', '#9400d3', '#9932cc',
    '#ffc0cb', '#ff69b4', '#ff1493', '#c71585', '#db7093',
    '#8b4513', '#a0522d', '#d2691e', '#cd853f', '#f4a460',
    '#00ffff', '#20b2aa', '#008080', '#40e0d0', '#48d1cc',
    '#e6e6fa', '#fff0f5', '#f5fffa', '#f0f8ff', '#f5f5dc'
];

let currentTeams = [];
let currentStages = [];
let currentOrgName = "";
let currentTitle = "";
let currentNumLang = "fa";
let currentDir = "rtl";
let currentLogo = "";
let isLocked = false;
let currentUser = null;
let currentFieldJudgingMode = "free";
let currentFieldJudgingValues = [5, 10, 15, 20];
let currentPositiveTags = ['نظم', 'خلاقیت', 'کار تیمی', 'اخلاق ورزشی'];
let currentNegativeTags = ['بی‌نظمی', 'تاخیر', 'نقض قوانین', 'رفتار نامناسب'];
let currentCampType = "simple";
let currentTieredPointsLadder = [500, 400, 300, 200, 100];
let currentTimeScoring = 'seconds'; // points of time stages: 'rank' or the seconds themselves
let currentClosedStages = {};
let currentStageTieredResults = {};
let currentActiveStageId = null;
let currentAnnouncement = null;

// Local state for instant score signs (+ or -)
let signs = {};
