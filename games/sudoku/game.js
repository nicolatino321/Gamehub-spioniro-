(function () {
  'use strict';

  var Engine = window.SudokuEngine;
  if (!Engine) return;

  var STORAGE_KEY = 'spioniroSudokuStateV1';
  var boardEl = document.getElementById('board');
  var timeValue = document.getElementById('timeValue');
  var statusEl = document.getElementById('status');
  var notesBtn = document.getElementById('notesBtn');
  var undoBtn = document.getElementById('undoBtn');
  var completeOverlay = document.getElementById('completeOverlay');
  var screenSetup = document.getElementById('screenSetup');
  var screenGame = document.getElementById('screenGame');
  var cells = [];
  var undoStack = [];
  var timerId = null;
  var state = null;
  var selectedDifficulty = 'medium';

  function randomSeed() {
    var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var values = new Uint32Array(8);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(values);
    else for (var i = 0; i < values.length; i++) values[i] = Math.floor(Math.random() * 0xffffffff);
    return Array.from(values, function (value) { return alphabet[value % alphabet.length]; }).join('');
  }

  function formatTime(totalSeconds) {
    var seconds = Math.max(0, Math.floor(totalSeconds || 0));
    var minutes = Math.floor(seconds / 60);
    var rest = seconds % 60;
    return String(minutes).padStart(2, '0') + ':' + String(rest).padStart(2, '0');
  }

  function currentElapsed() {
    if (!state) return 0;
    if (state.completed || !state.startedAt) return state.elapsed || 0;
    return state.elapsed + Math.floor((Date.now() - state.startedAt) / 1000);
  }

  function startTimer() {
    clearInterval(timerId);
    if (!state.completed) state.startedAt = Date.now();
    timeValue.textContent = formatTime(currentElapsed());
    timerId = setInterval(function () {
      timeValue.textContent = formatTime(currentElapsed());
    }, 1000);
  }

  function pauseTimer() {
    if (!state || state.completed) return;
    state.elapsed = currentElapsed();
    state.startedAt = 0;
    clearInterval(timerId);
    timeValue.textContent = formatTime(state.elapsed);
  }

  function sanitizeSaved(saved) {
    if (!saved || typeof saved !== 'object') return null;
    if (!Array.isArray(saved.puzzle) || saved.puzzle.length !== 81) return null;
    if (!Array.isArray(saved.solution) || saved.solution.length !== 81) return null;
    if (!Array.isArray(saved.entries) || saved.entries.length !== 81) return null;
    if (!Array.isArray(saved.notes) || saved.notes.length !== 81) return null;
    if (!Engine.isValidSolution(saved.solution)) return null;
    return {
      id: String(saved.id || ''),
      seed: Engine.normalizeSeed(saved.seed),
      difficulty: Engine.normalizeDifficulty(saved.difficulty),
      difficultyLabel: Engine.profiles[Engine.normalizeDifficulty(saved.difficulty)].label,
      puzzle: saved.puzzle.map(Number),
      solution: saved.solution.map(Number),
      entries: saved.entries.map(Number),
      notes: saved.notes.map(function (value) { return Number(value) & 0x1ff; }),
      elapsed: Math.max(0, Number(saved.elapsed) || 0),
      selected: Number.isInteger(saved.selected) && saved.selected >= 0 && saved.selected < 81 ? saved.selected : -1,
      noteMode: Boolean(saved.noteMode),
      completed: Boolean(saved.completed),
      startedAt: 0
    };
  }

  function readSaved() {
    try { return sanitizeSaved(JSON.parse(localStorage.getItem(STORAGE_KEY))); }
    catch (_) { return null; }
  }

  function save() {
    if (!state) return;
    var elapsed = currentElapsed();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        id: state.id,
        seed: state.seed,
        difficulty: state.difficulty,
        puzzle: state.puzzle,
        solution: state.solution,
        entries: state.entries,
        notes: state.notes,
        elapsed: elapsed,
        selected: state.selected,
        noteMode: state.noteMode,
        completed: state.completed
      }));
    } catch (_) {}
  }

  function setStatus(message, type) {
    statusEl.textContent = message;
    statusEl.className = 'status' + (type ? ' ' + type : '');
  }

  function renderDifficultyPicker() {
    document.querySelectorAll('[data-difficulty]').forEach(function (button) {
      button.classList.toggle('active', button.dataset.difficulty === selectedDifficulty);
    });
  }

  function showSetup() {
    pauseTimer();
    completeOverlay.classList.remove('show');
    screenGame.classList.remove('active');
    screenSetup.classList.add('active');
    if (state) selectedDifficulty = state.difficulty;
    renderDifficultyPicker();
  }

  function peers(index) {
    var row = Math.floor(index / 9);
    var col = index % 9;
    var result = [];
    for (var i = 0; i < 81; i++) {
      var otherRow = Math.floor(i / 9);
      var otherCol = i % 9;
      if (otherRow === row || otherCol === col || (Math.floor(otherRow / 3) === Math.floor(row / 3) && Math.floor(otherCol / 3) === Math.floor(col / 3))) result.push(i);
    }
    return result;
  }

  function removePeerNotes(index, number) {
    var bit = 1 << (number - 1);
    peers(index).forEach(function (peer) { state.notes[peer] &= ~bit; });
  }

  function hasRowConflict(index, value) {
    if (!value) return false;
    var rowStart = Math.floor(index / 9) * 9;
    for (var offset = 0; offset < 9; offset++) {
      var other = rowStart + offset;
      if (other !== index && state.entries[other] === value) return true;
    }
    return false;
  }

  function snapshot() {
    undoStack.push({
      entries: state.entries.slice(),
      notes: state.notes.slice(),
      selected: state.selected
    });
    if (undoStack.length > 120) undoStack.shift();
  }

  function buildBoard() {
    var fragment = document.createDocumentFragment();
    for (var index = 0; index < 81; index++) {
      var cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cell';
      cell.dataset.index = String(index);
      cell.setAttribute('role', 'gridcell');
      cell.addEventListener('click', onCellClick);
      cells.push(cell);
      fragment.appendChild(cell);
    }
    boardEl.appendChild(fragment);
  }

  function renderNotes(mask) {
    var notes = document.createElement('span');
    notes.className = 'notes';
    for (var number = 1; number <= 9; number++) {
      var note = document.createElement('span');
      note.className = 'note';
      note.textContent = mask & (1 << (number - 1)) ? String(number) : '';
      notes.appendChild(note);
    }
    return notes;
  }

  function render() {
    if (!state) return;
    var selected = state.selected;
    var selectedRow = selected >= 0 ? Math.floor(selected / 9) : -1;
    var selectedCol = selected >= 0 ? selected % 9 : -1;
    var selectedValue = selected >= 0 ? state.entries[selected] : 0;

    cells.forEach(function (cell, index) {
      var row = Math.floor(index / 9);
      var col = index % 9;
      var value = state.entries[index];
      var classNames = ['cell'];
      if (state.puzzle[index]) classNames.push('given');
      if (selected >= 0 && (row === selectedRow || col === selectedCol || (Math.floor(row / 3) === Math.floor(selectedRow / 3) && Math.floor(col / 3) === Math.floor(selectedCol / 3)))) classNames.push('related');
      if (selectedValue && value === selectedValue) classNames.push('same');
      if (index === selected) classNames.push('selected');
      if (hasRowConflict(index, value)) classNames.push('conflict');
      cell.className = classNames.join(' ');
      cell.replaceChildren();
      if (value) cell.textContent = String(value);
      else if (state.notes[index]) cell.appendChild(renderNotes(state.notes[index]));
      cell.setAttribute('aria-label', 'Zeile ' + (row + 1) + ', Spalte ' + (col + 1) + (value ? ', ' + value : ', leer'));
      cell.setAttribute('aria-selected', index === selected ? 'true' : 'false');
    });

    selectedDifficulty = state.difficulty;
    renderDifficultyPicker();
    notesBtn.classList.toggle('active', state.noteMode);
    notesBtn.setAttribute('aria-pressed', state.noteMode ? 'true' : 'false');
    undoBtn.disabled = undoStack.length === 0;

  }

  function createGame(seed, difficulty) {
    pauseTimer();
    var generated = Engine.generate(seed, difficulty);
    state = {
      id: generated.id,
      seed: generated.seed,
      difficulty: generated.difficulty,
      difficultyLabel: generated.difficultyLabel,
      puzzle: generated.puzzle,
      solution: generated.solution,
      entries: generated.puzzle.slice(),
      notes: new Array(81).fill(0),
      elapsed: 0,
      selected: generated.puzzle.findIndex(function (value) { return value === 0; }),
      noteMode: false,
      completed: false,
      startedAt: Date.now()
    };
    undoStack = [];
    completeOverlay.classList.remove('show');
    history.replaceState(null, '', location.pathname);
    screenSetup.classList.remove('active');
    screenGame.classList.add('active');
    setStatus('Wähle eine Zahl oder aktiviere Notizen.');
    render();
    save();
    startTimer();
  }

  function initializeSetup() {
    var params = new URLSearchParams(location.search);
    var saved = readSaved();
    selectedDifficulty = params.has('difficulty')
      ? Engine.normalizeDifficulty(params.get('difficulty'))
      : saved ? saved.difficulty : 'medium';
    history.replaceState(null, '', location.pathname);
    renderDifficultyPicker();
    showSetup();
  }

  function onCellClick(event) {
    state.selected = Number(event.currentTarget.dataset.index);
    if (state.puzzle[state.selected]) setStatus('Diese Zahl gehört zum Rätsel.');
    else setStatus(state.noteMode ? 'Notizmodus ist aktiv.' : 'Wähle eine Zahl.');
    render();
    save();
  }

  function checkComplete() {
    for (var i = 0; i < 81; i++) if (state.entries[i] !== state.solution[i]) return false;
    state.completed = true;
    state.elapsed = currentElapsed();
    state.startedAt = 0;
    clearInterval(timerId);
    timeValue.textContent = formatTime(state.elapsed);
    document.getElementById('completeText').textContent = state.difficultyLabel + ' in ' + formatTime(state.elapsed) + '.';
    completeOverlay.classList.add('show');
    setStatus('Geschafft!', 'good');
    save();
    return true;
  }

  function enterNumber(number) {
    var index = state.selected;
    if (index < 0 || state.puzzle[index] || state.completed) return;
    number = Number(number);
    if (number < 1 || number > 9) { eraseSelected(); return; }

    if (state.noteMode && !state.entries[index]) {
      snapshot();
      state.notes[index] ^= 1 << (number - 1);
      setStatus('Notiz ' + number + (state.notes[index] & (1 << (number - 1)) ? ' gesetzt.' : ' entfernt.'));
    } else {
      if (state.entries[index] === number) return;
      snapshot();
      state.entries[index] = number;
      state.notes[index] = 0;
      removePeerNotes(index, number);
      setStatus(hasRowConflict(index, number) ? 'Diese Zahl steht schon in der Reihe.' : 'Zahl gesetzt.', hasRowConflict(index, number) ? 'error' : '');
    }
    render();
    if (!checkComplete()) save();
  }

  function eraseSelected() {
    var index = state.selected;
    if (index < 0 || state.puzzle[index] || state.completed) return;
    if (!state.entries[index] && !state.notes[index]) return;
    snapshot();
    state.entries[index] = 0;
    state.notes[index] = 0;
    setStatus('Feld gelöscht.');
    render();
    save();
  }

  function undo() {
    var previous = undoStack.pop();
    if (!previous || state.completed) return;
    state.entries = previous.entries;
    state.notes = previous.notes;
    state.selected = previous.selected;
    setStatus('Letzte Eingabe zurückgenommen.');
    render();
    save();
  }

  function moveSelection(deltaRow, deltaCol) {
    var index = state.selected < 0 ? 0 : state.selected;
    var row = (Math.floor(index / 9) + deltaRow + 9) % 9;
    var col = (index % 9 + deltaCol + 9) % 9;
    state.selected = row * 9 + col;
    render();
    save();
  }

  document.getElementById('difficultyPicker').addEventListener('click', function (event) {
    var button = event.target.closest('[data-difficulty]');
    if (!button) return;
    selectedDifficulty = Engine.normalizeDifficulty(button.dataset.difficulty);
    renderDifficultyPicker();
  });
  document.getElementById('startGameBtn').addEventListener('click', function () { createGame(randomSeed(), selectedDifficulty); });
  document.getElementById('changeDifficultyBtn').addEventListener('click', showSetup);
  document.getElementById('numberPad').addEventListener('click', function (event) {
    var button = event.target.closest('[data-number]');
    if (button) enterNumber(button.dataset.number);
  });
  document.getElementById('eraseBtn').addEventListener('click', eraseSelected);
  document.getElementById('undoBtn').addEventListener('click', undo);
  notesBtn.addEventListener('click', function () {
    state.noteMode = !state.noteMode;
    setStatus(state.noteMode ? 'Notizmodus ist aktiv.' : 'Notizmodus ist aus.');
    render();
    save();
  });
  document.getElementById('closeCompleteBtn').addEventListener('click', function () { completeOverlay.classList.remove('show'); });
  document.getElementById('nextPuzzleBtn').addEventListener('click', showSetup);
  window.addEventListener('beforeunload', save);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { pauseTimer(); save(); }
    else if (state && !state.completed && screenGame.classList.contains('active')) startTimer();
  });
  document.addEventListener('keydown', function (event) {
    if (!state || !screenGame.classList.contains('active')) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (/^[1-9]$/.test(event.key)) { event.preventDefault(); enterNumber(Number(event.key)); return; }
    if (event.key === 'Backspace' || event.key === 'Delete' || event.key === '0') { event.preventDefault(); eraseSelected(); return; }
    if (event.key.toLowerCase() === 'n') { event.preventDefault(); notesBtn.click(); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); moveSelection(-1, 0); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); moveSelection(1, 0); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); moveSelection(0, -1); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); moveSelection(0, 1); }
  });

  buildBoard();
  initializeSetup();
})();
