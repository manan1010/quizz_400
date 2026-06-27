/* ===================================================================
   VoltPrep — Application Logic
   Modules: Storage, State, Sound, Theme, Home/Config, Quiz Engine,
            Palette, Results, Analytics, Export, Confetti
=================================================================== */

(function () {
'use strict';

/* ===================== CONSTANTS ===================== */
const STORAGE_KEYS = {
  THEME: 'vp_theme',
  SOUND: 'vp_sound',
  ANIM: 'vp_anim_reduced',
  BOOKMARKS: 'vp_bookmarks',
  WRONG: 'vp_wrong_set',
  PROGRESS: 'vp_session_progress',
  HISTORY: 'vp_score_history',
  PROFILE: 'vp_profile',
  CONFIG: 'vp_last_config'
};

const TOTAL_Q = QUESTIONS.length;
const PASS_PERCENT = 50;

/* ===================== STORAGE HELPERS ===================== */
const Store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full / unavailable */ }
  }
};

/* ===================== GLOBAL STATE ===================== */
const State = {
  config: { mode: 'practice', order: 'sequential', set: 'all', timer: 'on', negative: 'off', topics: new Set() },
  activeQuestions: [],      // array of question objects for current session
  currentIndex: 0,
  responses: {},            // qid -> { selected: 'A', status: 'answered'|'skipped'|'review', timeSpent: sec }
  visited: new Set(),
  startTime: null,
  elapsedSec: 0,
  timerInterval: null,
  timePerQ: 60,             // seconds, used when timer on
  questionStartTime: null,
  paused: false,
  bookmarks: new Set(Store.get(STORAGE_KEYS.BOOKMARKS, [])),
  wrongSet: new Set(Store.get(STORAGE_KEYS.WRONG, [])),
  profile: Store.get(STORAGE_KEYS.PROFILE, { xp: 0, level: 1, streak: 0, lastPlayDate: null }),
  history: Store.get(STORAGE_KEYS.HISTORY, []),
  soundOn: Store.get(STORAGE_KEYS.SOUND, true),
  reduceMotion: Store.get(STORAGE_KEYS.ANIM, false),
};

const TOPICS = Array.from(new Set(QUESTIONS.map(q => q.topic)));
State.config.topics = new Set(TOPICS);

/* ===================== UTIL ===================== */
function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function formatTime(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/* ===================== SOUND ===================== */
const Sound = {
  ctx: null,
  ensureCtx() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* unsupported */ }
    }
    return this.ctx;
  },
  beep(freq, duration, type) {
    if (!State.soundOn) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + duration);
  },
  correct() { this.beep(880, 0.18, 'sine'); setTimeout(() => this.beep(1175, 0.18, 'sine'), 90); },
  wrong() { this.beep(160, 0.28, 'sawtooth'); },
  click() { this.beep(520, 0.06, 'sine'); },
  finish() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.beep(f, 0.22, 'sine'), i * 110)); }
};

/* ===================== TOAST ===================== */
function toast(message, type, icon) {
  const stack = $('#toast-stack');
  const el = document.createElement('div');
  el.className = `toast ${type ? 'toast-' + type : ''}`;
  el.innerHTML = `<span class="toast-icon">${icon || '✓'}</span><span>${escapeHtml(message)}</span>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.classList.add('toast-out');
    setTimeout(() => el.remove(), 220);
  }, 2600);
}

/* ===================== MODAL ===================== */
function showModal(title, body, actions) {
  const overlay = $('#modal-overlay');
  const box = $('#modal-box');
  box.innerHTML = `<h3>${escapeHtml(title)}</h3><p>${body}</p><div class="modal-actions"></div>`;
  const actionsEl = $('.modal-actions', box);
  (actions || []).forEach(a => {
    const btn = document.createElement('button');
    btn.className = `btn ${a.className || 'btn-ghost'}`;
    btn.textContent = a.label;
    btn.onclick = () => { hideModal(); if (a.onClick) a.onClick(); };
    actionsEl.appendChild(btn);
  });
  overlay.hidden = false;
}
function hideModal() { $('#modal-overlay').hidden = true; }
$('#modal-overlay').addEventListener('click', (e) => { if (e.target.id === 'modal-overlay') hideModal(); });

/* ===================== THEME ===================== */
function applyTheme(theme) {
  document.body.setAttribute('data-theme', theme);
  Store.set(STORAGE_KEYS.THEME, theme);
  const moonIcon = $('#theme-icon-moon');
  if (moonIcon) {
    moonIcon.innerHTML = theme === 'dark'
      ? '<path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/>'
      : '<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>';
  }
}
(function initTheme() {
  const saved = Store.get(STORAGE_KEYS.THEME, 'dark');
  applyTheme(saved);
})();
$('#theme-toggle').addEventListener('click', () => {
  const current = document.body.getAttribute('data-theme');
  applyTheme(current === 'dark' ? 'light' : 'dark');
  Sound.click();
});

function applySoundIcon() {
  const icon = $('#sound-icon-on');
  icon.style.opacity = State.soundOn ? '1' : '0.35';
}
applySoundIcon();
$('#sound-toggle').addEventListener('click', () => {
  State.soundOn = !State.soundOn;
  Store.set(STORAGE_KEYS.SOUND, State.soundOn);
  applySoundIcon();
  if (State.soundOn) Sound.click();
  toast(State.soundOn ? 'Sound on' : 'Sound muted', 'success', '🔊');
});

if (State.reduceMotion) document.body.classList.add('reduce-motion');

const FONT_SIZE_KEY = 'vp_font_size';
State.fontSize = Store.get(FONT_SIZE_KEY, 'md');
function applyFontSize(size) {
  document.documentElement.style.fontSize = { sm: '14px', md: '16px', lg: '18px' }[size] || '16px';
  State.fontSize = size;
  Store.set(FONT_SIZE_KEY, size);
}
applyFontSize(State.fontSize);

$('#btn-settings').addEventListener('click', () => {
  const overlay = $('#modal-overlay');
  const box = $('#modal-box');
  box.innerHTML = `
    <h3>Settings</h3>
    <div style="display:flex;flex-direction:column;gap:18px;margin-bottom:22px;">
      <div>
        <label style="font-size:0.82rem;color:var(--text-secondary);display:block;margin-bottom:8px;">Animations</label>
        <div class="pill-group" id="settings-anim-group">
          <button class="pill ${!State.reduceMotion ? 'active' : ''}" data-value="on">On</button>
          <button class="pill ${State.reduceMotion ? 'active' : ''}" data-value="off">Reduced</button>
        </div>
      </div>
      <div>
        <label style="font-size:0.82rem;color:var(--text-secondary);display:block;margin-bottom:8px;">Font Size</label>
        <div class="pill-group" id="settings-font-group">
          <button class="pill ${State.fontSize === 'sm' ? 'active' : ''}" data-value="sm">Small</button>
          <button class="pill ${State.fontSize === 'md' ? 'active' : ''}" data-value="md">Medium</button>
          <button class="pill ${State.fontSize === 'lg' ? 'active' : ''}" data-value="lg">Large</button>
        </div>
      </div>
    </div>
    <div class="modal-actions"><button class="btn btn-primary" id="settings-close">Done</button></div>`;
  $all('.pill', $('#settings-anim-group')).forEach(p => p.onclick = () => {
    $all('.pill', $('#settings-anim-group')).forEach(x => x.classList.remove('active'));
    p.classList.add('active');
    State.reduceMotion = p.dataset.value === 'off';
    Store.set(STORAGE_KEYS.ANIM, State.reduceMotion);
    document.body.classList.toggle('reduce-motion', State.reduceMotion);
  });
  $all('.pill', $('#settings-font-group')).forEach(p => p.onclick = () => {
    $all('.pill', $('#settings-font-group')).forEach(x => x.classList.remove('active'));
    p.classList.add('active');
    applyFontSize(p.dataset.value);
  });
  overlay.hidden = false;
  $('#settings-close').onclick = hideModal;
});

/* ===================== PROFILE / GAMIFICATION ===================== */
function saveProfile() { Store.set(STORAGE_KEYS.PROFILE, State.profile); }

function touchStreak() {
  const today = new Date().toDateString();
  if (State.profile.lastPlayDate === today) return;
  const yesterday = new Date(Date.now() - 86400000).toDateString();
  if (State.profile.lastPlayDate === yesterday) {
    State.profile.streak += 1;
  } else {
    State.profile.streak = 1;
  }
  State.profile.lastPlayDate = today;
  saveProfile();
}

function addXP(amount) {
  State.profile.xp += amount;
  const newLevel = Math.floor(State.profile.xp / 500) + 1;
  const leveledUp = newLevel > State.profile.level;
  State.profile.level = newLevel;
  saveProfile();
  return leveledUp;
}

function renderProfileStrip() {
  $('#ps-streak').textContent = State.profile.streak;
  $('#ps-xp').textContent = State.profile.xp;
  $('#ps-level').textContent = State.profile.level;
  $('#ps-bookmarks').textContent = State.bookmarks.size;
  $('#qc-bookmarks-count').textContent = `${State.bookmarks.size} saved`;
  $('#qc-wrong-count').textContent = `${State.wrongSet.size} to review`;
  $('#qc-history-count').textContent = `${State.history.length} attempts`;

  const savedProgress = Store.get(STORAGE_KEYS.PROGRESS, null);
  $('#btn-resume').hidden = !savedProgress;
}

/* ===================== ANIMATED COUNTER (hero stats) ===================== */
function animateCounters() {
  $all('.stat-value').forEach(el => {
    const target = parseInt(el.getAttribute('data-count'), 10);
    let cur = 0;
    const step = Math.max(1, Math.ceil(target / 40));
    const tick = () => {
      cur += step;
      if (cur >= target) { el.textContent = target; return; }
      el.textContent = cur;
      requestAnimationFrame(tick);
    };
    tick();
  });
}

/* ===================== HOME: CONFIG BUILDER ===================== */
function renderTopicChips() {
  const grid = $('#topic-chip-grid');
  grid.innerHTML = '';
  TOPICS.forEach(topic => {
    const count = QUESTIONS.filter(q => q.topic === topic).length;
    const chip = document.createElement('button');
    chip.className = 'topic-chip active';
    chip.dataset.topic = topic;
    chip.innerHTML = `${escapeHtml(topic)} <span class="topic-chip-count">${count}</span>`;
    chip.addEventListener('click', () => {
      if (State.config.topics.has(topic)) {
        State.config.topics.delete(topic);
        chip.classList.remove('active');
      } else {
        State.config.topics.add(topic);
        chip.classList.add('active');
      }
      Sound.click();
      updateConfigSummary();
    });
    grid.appendChild(chip);
  });
  $('#topic-count-label').textContent = `(${TOPICS.length} subjects)`;
}

function setupPillGroup(selector, configKey) {
  const group = $(selector);
  $all('.pill', group).forEach(pill => {
    pill.addEventListener('click', () => {
      $all('.pill', group).forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      State.config[configKey] = pill.dataset.value;
      Sound.click();
      updateConfigSummary();
    });
  });
}
setupPillGroup('#mode-group', 'mode');
setupPillGroup('#order-group', 'order');
setupPillGroup('#set-group', 'set');
setupPillGroup('#timer-group', 'timer');
setupPillGroup('#neg-group', 'negative');

function getEligiblePool() {
  let pool = QUESTIONS.filter(q => !q.missing && State.config.topics.has(q.topic));
  const setMode = State.config.set;
  if (setMode === 'bookmarked') pool = pool.filter(q => State.bookmarks.has(q.id));
  else if (setMode === 'wrong') pool = pool.filter(q => State.wrongSet.has(q.id));
  else if (setMode === 'unattempted') {
    const saved = Store.get(STORAGE_KEYS.PROGRESS, null);
    const attempted = new Set(saved && saved.responses ? Object.keys(saved.responses).map(Number) : []);
    pool = pool.filter(q => !attempted.has(q.id));
  } else if (setMode === 'random50') pool = shuffle(pool).slice(0, 50);
  else if (setMode === 'random100') pool = shuffle(pool).slice(0, 100);
  else if (setMode === 'random20') pool = shuffle(pool).slice(0, 20);
  return pool;
}

function updateConfigSummary() {
  const pool = getEligiblePool();
  $('#config-summary').textContent = `${pool.length} question${pool.length === 1 ? '' : 's'} selected`;
}

/* ===================== LAUNCH QUIZ ===================== */
function launchQuiz(overridePool, overrideConfig) {
  let pool = overridePool || getEligiblePool();
  if (overrideConfig) Object.assign(State.config, overrideConfig);

  if (pool.length === 0) {
    toast('No questions match this selection', 'warn', '⚠️');
    return;
  }
  if (State.config.order === 'random' && !overridePool) pool = shuffle(pool);

  State.activeQuestions = pool;
  State.currentIndex = 0;
  State.responses = {};
  State.visited = new Set();
  State.startTime = Date.now();
  State.elapsedSec = 0;
  State.paused = false;

  touchStreak();
  renderProfileStrip();

  $('#screen-home').hidden = true;
  $('#screen-result').hidden = true;
  $('#screen-quiz').hidden = false;
  $('#circuit-progress').hidden = false;
  $('#score-pill').hidden = State.config.mode !== 'practice';

  $('#qp-total').textContent = pool.length;
  buildPalette();
  renderQuestion();
  startTimer();
  Sound.click();
}

$('#btn-start-quiz').addEventListener('click', () => {
  State.config.topics = new Set(TOPICS);
  State.config.set = 'all';
  launchQuiz(QUESTIONS.filter(q => !q.missing));
});
$('#btn-customize').addEventListener('click', () => {
  document.querySelector('.section').scrollIntoView({ behavior: 'smooth' });
});
$('#btn-launch').addEventListener('click', () => launchQuiz());

$('#btn-resume').addEventListener('click', () => {
  const saved = Store.get(STORAGE_KEYS.PROGRESS, null);
  if (!saved) return;
  const pool = saved.questionIds.map(id => QUESTIONS.find(q => q.id === id)).filter(Boolean);
  State.activeQuestions = pool;
  State.responses = saved.responses || {};
  State.currentIndex = saved.currentIndex || 0;
  State.config = { ...State.config, ...saved.config, topics: new Set(saved.config.topics) };
  State.elapsedSec = saved.elapsedSec || 0;
  State.startTime = Date.now() - State.elapsedSec * 1000;
  State.visited = new Set(saved.visited || []);

  $('#screen-home').hidden = true;
  $('#screen-quiz').hidden = false;
  $('#circuit-progress').hidden = false;
  $('#score-pill').hidden = State.config.mode !== 'practice';
  $('#qp-total').textContent = pool.length;
  buildPalette();
  renderQuestion();
  startTimer();
  toast('Resumed your last test', 'success', '▶️');
});

$('#qc-bookmarks').addEventListener('click', () => {
  const pool = QUESTIONS.filter(q => State.bookmarks.has(q.id));
  if (!pool.length) { toast('No bookmarks yet', 'warn', '🔖'); return; }
  launchQuiz(pool, { mode: 'practice' });
});
$('#qc-wrong').addEventListener('click', () => {
  const pool = QUESTIONS.filter(q => State.wrongSet.has(q.id));
  if (!pool.length) { toast('No wrong answers yet — nice!', 'success', '🎉'); return; }
  launchQuiz(pool, { mode: 'practice' });
});
$('#qc-daily').addEventListener('click', () => {
  const seedDate = new Date().toDateString();
  let seed = 0; for (let i = 0; i < seedDate.length; i++) seed += seedDate.charCodeAt(i);
  const rng = shuffle(QUESTIONS.filter(q => !q.missing));
  const pool = rng.slice(seed % 50, seed % 50 + 10);
  launchQuiz(pool, { mode: 'practice' });
});
$('#qc-history').addEventListener('click', () => openHistoryModal());

function openHistoryModal() {
  if (!State.history.length) {
    showModal('No attempts yet', 'Complete a test to see your score history here.', [{ label: 'Close', className: 'btn-primary' }]);
    return;
  }
  const rows = State.history.slice(-10).reverse().map(h =>
    `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--surface-border);font-size:0.88rem;">
       <span>${new Date(h.date).toLocaleDateString()} · ${h.total}Q</span>
       <strong style="color:var(--accent)">${h.accuracy}%</strong>
     </div>`).join('');
  const overlay = $('#modal-overlay');
  const box = $('#modal-box');
  box.innerHTML = `<h3>Score History</h3><div style="max-height:300px;overflow-y:auto;margin-bottom:18px;">${rows}</div><div class="modal-actions"><button class="btn btn-primary" id="hist-close">Close</button></div>`;
  overlay.hidden = false;
  $('#hist-close').onclick = hideModal;
}

renderTopicChips();
renderProfileStrip();
animateCounters();
updateConfigSummary();

/* ===================== TIMER ===================== */
function startTimer() {
  clearInterval(State.timerInterval);
  updateTimerDisplay();
  State.timerInterval = setInterval(() => {
    if (State.paused) return;
    State.elapsedSec += 1;
    updateTimerDisplay();
    maybeAutoSubmit();
  }, 1000);
}
function totalAllowedSeconds() {
  if (State.config.timer === 'off') return Infinity;
  return State.activeQuestions.length * State.timePerQ;
}
function updateTimerDisplay() {
  const pill = $('#timer-pill');
  if (State.config.timer === 'off') {
    $('#timer-display').textContent = formatTime(State.elapsedSec);
    pill.classList.remove('timer-warn', 'timer-danger');
    return;
  }
  const remaining = Math.max(0, totalAllowedSeconds() - State.elapsedSec);
  $('#timer-display').textContent = formatTime(remaining);
  pill.classList.remove('timer-warn', 'timer-danger');
  if (remaining <= 60) pill.classList.add('timer-danger');
  else if (remaining <= 300) pill.classList.add('timer-warn');
  if ([600, 300, 60].includes(remaining)) {
    toast(`${Math.floor(remaining / 60) || 1} minute${remaining > 60 ? 's' : ''} remaining!`, 'warn', '⏰');
  }
}
function maybeAutoSubmit() {
  if (State.config.timer === 'on' && State.elapsedSec >= totalAllowedSeconds()) {
    clearInterval(State.timerInterval);
    toast('Time is up — auto-submitting', 'warn', '⏰');
    setTimeout(() => finishQuiz(), 800);
  }
}
$('#btn-timer-pause').addEventListener('click', () => {
  State.paused = !State.paused;
  const icon = State.paused
    ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>'
    : '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
  $('#btn-timer-pause').innerHTML = icon;
  toast(State.paused ? 'Timer paused' : 'Timer resumed', 'success', State.paused ? '⏸️' : '▶️');
});

/* ===================== QUIZ RENDERING ===================== */
function currentQuestion() { return State.activeQuestions[State.currentIndex]; }

function renderQuestion() {
  const q = currentQuestion();
  if (!q) return;
  State.visited.add(q.id);
  State.questionStartTime = Date.now();

  $('#qnum-badge').textContent = `Q${State.currentIndex + 1}`;
  $('#qp-current').textContent = State.currentIndex + 1;
  $('#topic-badge').textContent = q.topic;
  const diffBadge = $('#difficulty-badge');
  diffBadge.textContent = q.difficulty;
  diffBadge.setAttribute('data-level', q.difficulty);
  $('#question-text').textContent = q.question;

  const bookmarkBtn = $('#btn-bookmark');
  bookmarkBtn.classList.toggle('active', State.bookmarks.has(q.id));

  const grid = $('#options-grid');
  grid.innerHTML = '';
  const existingResponse = State.responses[q.id];
  const isLocked = State.config.mode === 'practice' && existingResponse && existingResponse.selected;

  ['A', 'B', 'C', 'D'].forEach(letter => {
    const btn = document.createElement('button');
    btn.className = 'option-card';
    btn.dataset.letter = letter;
    btn.innerHTML = `<span class="option-letter">${letter}</span><span>${escapeHtml(q.options[letter])}</span>`;
    if (isLocked) {
      btn.classList.add('locked');
      if (letter === q.answer) btn.classList.add('correct');
      if (letter === existingResponse.selected && letter !== q.answer) btn.classList.add('incorrect');
      if (letter === existingResponse.selected) btn.classList.add('selected');
    } else if (existingResponse && existingResponse.selected === letter) {
      btn.classList.add('selected');
    }
    btn.addEventListener('click', () => selectOption(letter));
    grid.appendChild(btn);
  });

  const feedbackPanel = $('#feedback-panel');
  if (isLocked) {
    showFeedback(q, existingResponse.selected);
  } else {
    feedbackPanel.hidden = true;
  }

  updateProgressBars();
  updatePaletteHighlight();
  updateScoreDisplay();

  $('#btn-next').hidden = State.currentIndex === State.activeQuestions.length - 1;
  $('#btn-finish').hidden = State.currentIndex !== State.activeQuestions.length - 1;
  $('#btn-prev').disabled = State.currentIndex === 0;
}

function selectOption(letter) {
  const q = currentQuestion();
  const already = State.responses[q.id];
  if (State.config.mode === 'practice' && already && already.selected) return; // locked after first answer in practice

  const timeSpent = (Date.now() - State.questionStartTime) / 1000;
  State.responses[q.id] = {
    selected: letter,
    status: 'answered',
    timeSpent: (already ? already.timeSpent || 0 : 0) + timeSpent,
    markedReview: already ? already.markedReview : false
  };

  if (letter === q.answer) {
    State.wrongSet.delete(q.id);
  } else {
    State.wrongSet.add(q.id);
  }
  Store.set(STORAGE_KEYS.WRONG, Array.from(State.wrongSet));

  $all('.option-card', $('#options-grid')).forEach(btn => {
    btn.classList.toggle('selected', btn.dataset.letter === letter);
  });

  if (State.config.mode === 'practice') {
    lockOptionsWithFeedback(q, letter);
  }

  updateProgressBars();
  updatePaletteHighlight();
  updateScoreDisplay();
  autoSaveProgress();
}

function lockOptionsWithFeedback(q, selectedLetter) {
  const correct = selectedLetter === q.answer;
  $all('.option-card', $('#options-grid')).forEach(btn => {
    btn.classList.add('locked');
    const letter = btn.dataset.letter;
    if (letter === q.answer) btn.classList.add('correct');
    if (letter === selectedLetter && !correct) {
      btn.classList.add('incorrect', 'shake');
      setTimeout(() => btn.classList.remove('shake'), 350);
    }
  });
  if (correct) Sound.correct(); else Sound.wrong();
  showFeedback(q, selectedLetter);
}

function showFeedback(q, selectedLetter) {
  const panel = $('#feedback-panel');
  const head = $('#feedback-head');
  const exp = $('#feedback-explanation');
  const correct = selectedLetter === q.answer;
  head.className = `feedback-head ${correct ? 'is-correct' : 'is-incorrect'}`;
  head.textContent = correct ? '✓ Correct!' : `✗ Incorrect — correct answer is ${q.answer}. ${q.options[q.answer]}`;
  exp.textContent = q.explanation || 'No additional explanation provided for this question.';
  panel.hidden = false;
}

function updateScoreDisplay() {
  if (State.config.mode !== 'practice') return;
  let score = 0;
  State.activeQuestions.forEach(q => {
    const r = State.responses[q.id];
    if (r && r.selected) {
      if (r.selected === q.answer) score += 1;
      else if (State.config.negative === 'on') score -= 0.25;
    }
  });
  $('#score-display').textContent = score.toFixed(2).replace(/\.00$/, '');
}

function updateProgressBars() {
  const answeredCount = Object.values(State.responses).filter(r => r.selected).length;
  const pct = (answeredCount / State.activeQuestions.length) * 100;
  $('#quiz-progress-fill').style.width = pct + '%';
  $('#circuit-progress-fill').style.width = pct + '%';
}

/* ===================== NAVIGATION ===================== */
function goTo(index) {
  if (index < 0 || index >= State.activeQuestions.length) return;
  State.currentIndex = index;
  renderQuestion();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
$('#btn-next').addEventListener('click', () => { Sound.click(); goTo(State.currentIndex + 1); autoSaveProgress(); });
$('#btn-prev').addEventListener('click', () => { Sound.click(); goTo(State.currentIndex - 1); });
$('#btn-skip').addEventListener('click', () => {
  const q = currentQuestion();
  if (!State.responses[q.id]) {
    State.responses[q.id] = { selected: null, status: 'skipped', timeSpent: 0, markedReview: false };
  }
  updatePaletteHighlight();
  Sound.click();
  if (State.currentIndex === State.activeQuestions.length - 1) finishQuiz();
  else goTo(State.currentIndex + 1);
});
$('#btn-clear-response').addEventListener('click', () => {
  const q = currentQuestion();
  delete State.responses[q.id];
  State.wrongSet.delete(q.id);
  Store.set(STORAGE_KEYS.WRONG, Array.from(State.wrongSet));
  renderQuestion();
  toast('Response cleared', 'success', '↺');
});
$('#btn-mark-review').addEventListener('click', () => {
  const q = currentQuestion();
  const r = State.responses[q.id] || { selected: null, status: 'skipped', timeSpent: 0 };
  r.markedReview = !r.markedReview;
  State.responses[q.id] = r;
  updatePaletteHighlight();
  toast(r.markedReview ? 'Marked for review' : 'Review mark removed', 'success', '🔖');
});
$('#btn-bookmark').addEventListener('click', () => {
  const q = currentQuestion();
  if (State.bookmarks.has(q.id)) { State.bookmarks.delete(q.id); }
  else { State.bookmarks.add(q.id); }
  Store.set(STORAGE_KEYS.BOOKMARKS, Array.from(State.bookmarks));
  $('#btn-bookmark').classList.toggle('active', State.bookmarks.has(q.id));
  renderProfileStrip();
  toast(State.bookmarks.has(q.id) ? 'Bookmarked' : 'Bookmark removed', 'success', '🔖');
});
$('#btn-finish').addEventListener('click', () => {
  showModal('Finish test?', 'You can still review and retake afterwards. Submit your answers now?', [
    { label: 'Keep going', className: 'btn-ghost' },
    { label: 'Finish test', className: 'btn-primary', onClick: finishQuiz }
  ]);
});
$('#btn-quiz-exit').addEventListener('click', () => {
  showModal('Exit test?', 'Your progress will be saved so you can resume later.', [
    { label: 'Cancel', className: 'btn-ghost' },
    { label: 'Save & exit', className: 'btn-primary', onClick: () => { autoSaveProgress(); exitToHome(); } }
  ]);
});
function exitToHome() {
  clearInterval(State.timerInterval);
  $('#screen-quiz').hidden = true;
  $('#circuit-progress').hidden = true;
  $('#screen-home').hidden = false;
  renderProfileStrip();
}

/* ===================== KEYBOARD SHORTCUTS ===================== */
document.addEventListener('keydown', (e) => {
  if ($('#screen-quiz').hidden) return;
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  const key = e.key.toUpperCase();
  if (['A', 'B', 'C', 'D'].includes(key)) { selectOption(key); }
  else if (e.key === 'ArrowRight' || e.key === 'Enter') { goTo(State.currentIndex + 1); }
  else if (e.key === 'ArrowLeft') { goTo(State.currentIndex - 1); }
  else if (key === 'M') { $('#btn-mark-review').click(); }
  else if (key === 'K') { $('#btn-bookmark').click(); }
});

/* ===================== AUTO-SAVE ===================== */
function autoSaveProgress() {
  Store.set(STORAGE_KEYS.PROGRESS, {
    questionIds: State.activeQuestions.map(q => q.id),
    responses: State.responses,
    currentIndex: State.currentIndex,
    config: { ...State.config, topics: Array.from(State.config.topics) },
    elapsedSec: State.elapsedSec,
    visited: Array.from(State.visited)
  });
}

/* ===================== PALETTE ===================== */
function buildPalette() {
  const wrap = $('#question-palette');
  wrap.innerHTML = '';
  State.activeQuestions.forEach((q, idx) => {
    const node = document.createElement('button');
    node.className = 'palette-node';
    node.textContent = idx + 1;
    node.dataset.idx = idx;
    node.title = `Q${idx + 1} — ${q.topic}`;
    node.addEventListener('click', () => { goTo(idx); closeSidebarMobile(); });
    wrap.appendChild(node);
  });
  updatePaletteHighlight();
}
function updatePaletteHighlight() {
  $all('.palette-node').forEach((node, idx) => {
    const q = State.activeQuestions[idx];
    node.classList.remove('answered', 'skipped', 'review', 'current');
    const r = State.responses[q.id];
    if (idx === State.currentIndex) node.classList.add('current');
    else if (r && r.markedReview) node.classList.add('review');
    else if (r && r.selected) node.classList.add('answered');
    else if (State.visited.has(q.id)) node.classList.add('skipped');
  });
}
$('#palette-search').addEventListener('input', (e) => {
  const term = e.target.value.trim().toLowerCase();
  $all('.palette-node').forEach((node, idx) => {
    const q = State.activeQuestions[idx];
    const match = !term || String(idx + 1).includes(term) || q.topic.toLowerCase().includes(term) || q.question.toLowerCase().includes(term);
    node.style.display = match ? '' : 'none';
  });
});
$('#btn-palette-toggle').addEventListener('click', () => {
  $('#quiz-sidebar').classList.toggle('open');
});
function closeSidebarMobile() {
  if (window.innerWidth <= 980) $('#quiz-sidebar').classList.remove('open');
}

/* ===================== FINISH / RESULTS ===================== */
function finishQuiz() {
  clearInterval(State.timerInterval);
  Sound.finish();

  const total = State.activeQuestions.length;
  let correct = 0, wrong = 0, skipped = 0, score = 0, totalTime = 0;

  State.activeQuestions.forEach(q => {
    const r = State.responses[q.id];
    if (r && r.selected) {
      totalTime += r.timeSpent || 0;
      if (r.selected === q.answer) { correct++; score += 1; }
      else { wrong++; if (State.config.negative === 'on') score -= 0.25; }
    } else {
      skipped++;
    }
  });

  const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
  const xpEarned = correct * 10 + (accuracy >= 80 ? 50 : 0);
  const leveledUp = addXP(xpEarned);

  const record = {
    date: Date.now(), total, correct, wrong, skipped, score, accuracy,
    timeTaken: State.elapsedSec, avgTime: total > 0 ? Math.round(State.elapsedSec / total) : 0
  };
  State.history.push(record);
  Store.set(STORAGE_KEYS.HISTORY, State.history);
  localStorage.removeItem(STORAGE_KEYS.PROGRESS);

  renderResults(record, xpEarned, leveledUp);

  $('#screen-quiz').hidden = true;
  $('#circuit-progress').hidden = true;
  $('#screen-result').hidden = false;
  window.scrollTo({ top: 0 });

  if (accuracy >= 85) launchConfetti();
}

function renderResults(record, xpEarned, leveledUp) {
  $('#result-percent').textContent = record.accuracy + '%';
  const ringFill = $('#result-ring-fill');
  const circumference = 553;
  const offset = circumference - (circumference * record.accuracy / 100);
  requestAnimationFrame(() => { ringFill.style.strokeDashoffset = offset; });
  ringFill.style.stroke = record.accuracy >= 75 ? 'var(--success)' : record.accuracy >= 50 ? 'var(--amber)' : 'var(--danger)';

  const verdicts = [
    [90, 'Outstanding performance! 🏆'],
    [75, 'Excellent work! 🎯'],
    [50, 'Solid effort — keep refining.'],
    [0, 'Room to grow — review and retry.']
  ];
  $('#result-verdict').textContent = verdicts.find(([min]) => record.accuracy >= min)[1];
  $('#result-sub').textContent = `You answered ${record.correct} out of ${record.total} correctly.`;

  const passEl = $('#result-passfail');
  const passed = record.accuracy >= PASS_PERCENT;
  passEl.className = `result-passfail ${passed ? 'pass' : 'fail'}`;
  passEl.textContent = passed ? `PASS (≥${PASS_PERCENT}%)` : `BELOW PASS (${PASS_PERCENT}%)`;

  $('#rs-total').textContent = record.total;
  $('#rs-correct').textContent = record.correct;
  $('#rs-wrong').textContent = record.wrong;
  $('#rs-skipped').textContent = record.skipped;
  $('#rs-score').textContent = record.score.toFixed(2).replace(/\.00$/, '');
  $('#rs-time').textContent = formatTime(record.timeTaken);
  $('#rs-avgtime').textContent = record.avgTime + 's';
  $('#rs-xp').textContent = '+' + xpEarned;

  if (leveledUp) toast(`Level up! You're now Level ${State.profile.level} 🎉`, 'success', '🏆');

  renderPieChart(record);
  renderTopicBarChart();
  renderInsights(record);
  renderReviewList('all');
  renderProfileStrip();
}

/* ===================== PIE CHART (canvas) ===================== */
function renderPieChart(record) {
  const canvas = $('#chart-pie');
  const ctx = canvas.getContext('2d');
  const cx = canvas.width / 2, cy = canvas.height / 2, r = 110;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const data = [
    { label: 'Correct', value: record.correct, color: '#3DDC84' },
    { label: 'Wrong', value: record.wrong, color: '#FF5470' },
    { label: 'Skipped', value: record.skipped, color: '#677088' }
  ].filter(d => d.value > 0);
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  let start = -Math.PI / 2;
  data.forEach(d => {
    const slice = (d.value / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, start, start + slice);
    ctx.closePath();
    ctx.fillStyle = d.color;
    ctx.fill();
    start += slice;
  });
  // donut hole
  const bgColor = getComputedStyle(document.body).getPropertyValue('--surface').trim();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.58, 0, Math.PI * 2);
  ctx.fillStyle = bgColor || '#121829';
  ctx.fill();

  // legend below via DOM (simple)
  let legendHtml = '<div style="display:flex;gap:14px;justify-content:center;margin-top:10px;flex-wrap:wrap;">';
  data.forEach(d => {
    legendHtml += `<span style="font-size:0.8rem;color:var(--text-secondary);display:flex;align-items:center;gap:5px;">
      <span style="width:9px;height:9px;border-radius:2px;background:${d.color};display:inline-block;"></span>${d.label} (${d.value})</span>`;
  });
  legendHtml += '</div>';
  let legendContainer = canvas.parentElement.querySelector('.pie-legend');
  if (!legendContainer) {
    legendContainer = document.createElement('div');
    legendContainer.className = 'pie-legend';
    canvas.parentElement.appendChild(legendContainer);
  }
  legendContainer.innerHTML = legendHtml;
}

/* ===================== TOPIC BAR CHART ===================== */
function renderTopicBarChart() {
  const byTopic = {};
  State.activeQuestions.forEach(q => {
    const r = State.responses[q.id];
    if (!byTopic[q.topic]) byTopic[q.topic] = { correct: 0, total: 0 };
    byTopic[q.topic].total++;
    if (r && r.selected === q.answer) byTopic[q.topic].correct++;
  });
  const wrap = $('#chart-bar');
  wrap.innerHTML = '';
  Object.entries(byTopic)
    .sort((a, b) => b[1].total - a[1].total)
    .forEach(([topic, stats]) => {
      const pct = Math.round((stats.correct / stats.total) * 100);
      const row = document.createElement('div');
      row.className = 'bar-row';
      const color = pct >= 75 ? 'var(--success)' : pct >= 50 ? 'var(--amber)' : 'var(--danger)';
      row.innerHTML = `
        <span class="bar-row-label" title="${escapeHtml(topic)}">${escapeHtml(topic)}</span>
        <span class="bar-track"><span class="bar-fill" style="width:0%;background:${color}"></span></span>
        <span class="bar-row-pct">${pct}%</span>`;
      wrap.appendChild(row);
      requestAnimationFrame(() => { row.querySelector('.bar-fill').style.width = pct + '%'; });
    });
}

/* ===================== INSIGHTS ===================== */
function renderInsights(record) {
  const byTopic = {};
  State.activeQuestions.forEach(q => {
    const r = State.responses[q.id];
    if (!byTopic[q.topic]) byTopic[q.topic] = { correct: 0, total: 0 };
    byTopic[q.topic].total++;
    if (r && r.selected === q.answer) byTopic[q.topic].correct++;
  });
  const topicStats = Object.entries(byTopic).map(([topic, s]) => ({ topic, pct: Math.round((s.correct / s.total) * 100), total: s.total }));
  const weak = topicStats.filter(t => t.pct < 50 && t.total >= 2).sort((a, b) => a.pct - b.pct);
  const strong = topicStats.filter(t => t.pct >= 85 && t.total >= 2).sort((a, b) => b.pct - a.pct);

  const list = $('#insights-list');
  list.innerHTML = '';
  const insights = [];

  weak.slice(0, 3).forEach(t => insights.push({ text: `Your <strong>${escapeHtml(t.topic)}</strong> concepts need work — only ${t.pct}% correct. Revisit this topic before the exam.`, type: 'warn' }));
  strong.slice(0, 3).forEach(t => insights.push({ text: `Excellent understanding of <strong>${escapeHtml(t.topic)}</strong> — ${t.pct}% accuracy. Keep it up!`, type: 'good' }));

  if (record.skipped > record.total * 0.15) {
    insights.push({ text: `You skipped ${record.skipped} questions (${Math.round(record.skipped / record.total * 100)}%). Practice with the timer on to improve pacing.`, type: 'warn' });
  }
  if (record.avgTime > 0 && record.avgTime < 15 && record.accuracy < 60) {
    insights.push({ text: `You're averaging ${record.avgTime}s per question but accuracy is ${record.accuracy}%. Slow down and re-read each option.`, type: 'warn' });
  }
  if (record.accuracy >= 80) {
    insights.push({ text: `Strong overall performance at ${record.accuracy}% accuracy — you're tracking well for the actual exam.`, type: 'good' });
  }
  if (insights.length === 0) {
    insights.push({ text: 'Complete more questions across topics to unlock detailed insights.', type: '' });
  }

  insights.forEach(ins => {
    const li = document.createElement('li');
    li.className = ins.type === 'warn' ? 'insight-warn' : ins.type === 'good' ? 'insight-good' : '';
    li.innerHTML = ins.text;
    list.appendChild(li);
  });
}

/* ===================== REVIEW LIST ===================== */
function renderReviewList(filter) {
  const wrap = $('#review-list');
  wrap.innerHTML = '';
  State.activeQuestions.forEach((q, idx) => {
    const r = State.responses[q.id];
    const status = !r || !r.selected ? 'skipped' : (r.selected === q.answer ? 'correct' : 'wrong');
    if (filter === 'wrong' && status !== 'wrong') return;
    if (filter === 'correct' && status !== 'correct') return;
    if (filter === 'skipped' && status !== 'skipped') return;
    if (filter === 'bookmarked' && !State.bookmarks.has(q.id)) return;

    const item = document.createElement('div');
    item.className = `review-item is-${status}`;
    item.innerHTML = `
      <div class="review-item-head">
        <span class="qnum-badge">Q${idx + 1}</span>
        <span class="topic-badge">${escapeHtml(q.topic)}</span>
        <span class="review-tag ${status}">${status}</span>
        ${State.bookmarks.has(q.id) ? '<span class="review-tag" style="background:var(--amber-dim);color:var(--amber)">bookmarked</span>' : ''}
      </div>
      <p class="review-item-q">${escapeHtml(q.question)}</p>
      <div class="review-item-ans">
        <span>Your answer: <strong class="${status === 'correct' ? 'ok' : status === 'wrong' ? 'bad' : ''}">${r && r.selected ? r.selected + '. ' + escapeHtml(q.options[r.selected]) : '—'}</strong></span>
        <span>Correct answer: <strong class="ok">${q.answer}. ${escapeHtml(q.options[q.answer])}</strong></span>
      </div>`;
    item.addEventListener('click', () => jumpToQuestionFromReview(idx));
    wrap.appendChild(item);
  });
  if (!wrap.children.length) {
    wrap.innerHTML = '<p style="color:var(--text-tertiary);text-align:center;padding:24px;">No questions match this filter.</p>';
  }
}
$all('#review-filter-pills .pill').forEach(pill => {
  pill.addEventListener('click', () => {
    $all('#review-filter-pills .pill').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    renderReviewList(pill.dataset.filter);
  });
});
function jumpToQuestionFromReview(idx) {
  State.config.mode = 'practice';
  $('#screen-result').hidden = true;
  $('#screen-quiz').hidden = false;
  $('#circuit-progress').hidden = false;
  buildPalette();
  goTo(idx);
}

/* ===================== RETAKE / EXPORT ===================== */
$('#btn-retake-full').addEventListener('click', () => launchQuiz(State.activeQuestions.slice()));
$('#btn-retake-wrong').addEventListener('click', () => {
  const pool = State.activeQuestions.filter(q => {
    const r = State.responses[q.id];
    return r && r.selected && r.selected !== q.answer;
  });
  if (!pool.length) { toast('No wrong answers to retake', 'success', '🎉'); return; }
  launchQuiz(pool, { mode: 'practice' });
});
$('#btn-retake-bookmarked').addEventListener('click', () => {
  const pool = QUESTIONS.filter(q => State.bookmarks.has(q.id));
  if (!pool.length) { toast('No bookmarks yet', 'warn', '🔖'); return; }
  launchQuiz(pool, { mode: 'practice' });
});
$('#btn-back-home').addEventListener('click', () => {
  $('#screen-result').hidden = true;
  $('#screen-home').hidden = false;
  renderProfileStrip();
  window.scrollTo({ top: 0 });
});

$('#btn-export-wrong').addEventListener('click', () => {
  const wrongQs = State.activeQuestions.filter(q => {
    const r = State.responses[q.id];
    return r && r.selected && r.selected !== q.answer;
  });
  if (!wrongQs.length) { toast('No wrong answers to export', 'warn', '📄'); return; }
  const text = wrongQs.map((q, i) => {
    const r = State.responses[q.id];
    return `Q${i + 1}. ${q.question}\nA. ${q.options.A}\nB. ${q.options.B}\nC. ${q.options.C}\nD. ${q.options.D}\nYour answer: ${r.selected}   Correct answer: ${q.answer}\nTopic: ${q.topic}\n`;
  }).join('\n');
  downloadTextFile('wrong-questions.txt', text);
  toast('Exported wrong questions', 'success', '📄');
});

$('#btn-export-pdf').addEventListener('click', () => {
  window.print();
});

function downloadTextFile(filename, text) {
  const blob = new Blob([text], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ===================== CONFETTI ===================== */
function launchConfetti() {
  const wrap = $('#confetti-wrap');
  const canvas = $('#confetti-canvas');
  wrap.hidden = false;
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const ctx = canvas.getContext('2d');
  const colors = ['#00D9C0', '#FFB020', '#3DDC84', '#9B8CFF', '#FF5470'];
  const particles = Array.from({ length: 140 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * canvas.height * 0.5,
    r: 4 + Math.random() * 5,
    color: colors[Math.floor(Math.random() * colors.length)],
    vx: -1.5 + Math.random() * 3,
    vy: 2 + Math.random() * 3,
    rot: Math.random() * 360,
    vr: -6 + Math.random() * 12
  }));
  let frame = 0;
  function tick() {
    frame++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    particles.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot * Math.PI / 180);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 0.6);
      ctx.restore();
    });
    if (frame < 150) requestAnimationFrame(tick);
    else { wrap.hidden = true; }
  }
  tick();
}

/* ===================== INIT: re-render config summary on load ===================== */
window.addEventListener('resize', () => {
  if (window.innerWidth > 980) $('#quiz-sidebar').classList.remove('open');
});

})();
