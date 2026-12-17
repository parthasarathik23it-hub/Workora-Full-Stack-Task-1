// Quick Notes in the browser: talks to the API with fetch() and updates the UI without reloading.

const MAX = 500;
const TOAST_MS = 6000;

const form = document.querySelector('#note-form');
const input = document.querySelector('#note-text');
const saveButton = document.querySelector('#save');
const list = document.querySelector('#notes');
const empty = document.querySelector('#empty');
const noMatches = document.querySelector('#no-matches');
const count = document.querySelector('#count');
const chars = document.querySelector('#chars');
const formError = document.querySelector('#form-error');
const loadError = document.querySelector('#load-error');
const retryLoadButton = document.querySelector('#retry-load');
const toolbar = document.querySelector('#notes-toolbar');
const searchInput = document.querySelector('#search');
const clearSearchButton = document.querySelector('#clear-search');
const resetFilterButton = document.querySelector('#reset-filter');
const filterStatus = document.querySelector('#filter-status');
const toast = document.querySelector('#toast');
const toastMessage = document.querySelector('#toast-message');
const toastUndo = document.querySelector('#toast-undo');
const toastClose = document.querySelector('#toast-close');

const state = {
  notes: [],
  query: '',
  editingId: null,
  lastDeleted: null,
  toastTimer: null,
};

function showError(message) {
  formError.textContent = message;
  formError.hidden = !message;
}

function setCounterState(el, length) {
  el.textContent = `${length} / ${MAX}`;
  el.classList.toggle('is-near-limit', length >= 420 && length < 485);
  el.classList.toggle('is-at-limit', length >= 485);
}

function formatTimestamp(iso) {
  return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

async function readErrorMessage(res, fallback) {
  try {
    const data = await res.json();
    if (data && typeof data.error === 'string' && data.error) {
      return data.error;
    }
  } catch {
    // Ignore non-JSON error responses and fall back to status text.
  }
  return fallback;
}

function hideToast() {
  clearTimeout(state.toastTimer);
  state.toastTimer = null;
  state.lastDeleted = null;
  toast.hidden = true;
  toastUndo.hidden = true;
  toastUndo.disabled = false;
}

function showToast(message, undoNote = null) {
  clearTimeout(state.toastTimer);
  state.lastDeleted = undoNote;
  toastMessage.textContent = message;
  toastUndo.hidden = !undoNote;
  toastUndo.disabled = false;
  toast.hidden = false;
  state.toastTimer = setTimeout(hideToast, TOAST_MS);
}

function getFilteredNotes() {
  const needle = state.query.trim().toLowerCase();
  if (!needle) return state.notes;
  return state.notes.filter((note) => note.text.toLowerCase().includes(needle));
}

function buildViewCard(note) {
  const item = document.createElement('li');
  item.className = 'note';
  item.dataset.id = note.id;

  const text = document.createElement('p');
  text.textContent = note.text;

  const meta = document.createElement('div');
  meta.className = 'note-meta';

  const timestampWrap = document.createElement('div');
  timestampWrap.className = 'note-time';
  const time = document.createElement('time');
  time.dateTime = note.createdAt;
  time.textContent = formatTimestamp(note.createdAt);
  timestampWrap.append(time);

  if (note.updatedAt && note.updatedAt !== note.createdAt) {
    const edited = document.createElement('span');
    edited.className = 'edited-tag';
    edited.textContent = ' · Edited';
    edited.title = `Edited ${formatTimestamp(note.updatedAt)}`;
    timestampWrap.append(edited);
  }

  const actions = document.createElement('div');
  actions.className = 'note-actions';

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'edit';
  editBtn.textContent = 'Edit';
  editBtn.setAttribute('aria-label', 'Edit this note');

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'delete';
  delBtn.textContent = 'Delete';
  delBtn.setAttribute('aria-label', 'Delete this note');

  actions.append(editBtn, delBtn);
  meta.append(timestampWrap, actions);
  item.append(text, meta);
  return item;
}

function buildEditCard(note) {
  const item = document.createElement('li');
  item.className = 'note note-editing';
  item.dataset.id = note.id;

  const editForm = document.createElement('form');
  editForm.className = 'note-edit-form';
  editForm.noValidate = true;

  const label = document.createElement('label');
  const inputId = `edit-note-${note.id}`;
  label.htmlFor = inputId;
  label.className = 'visually-hidden';
  label.textContent = 'Edit note';

  const editInput = document.createElement('textarea');
  editInput.id = inputId;
  editInput.className = 'note-edit-input';
  editInput.rows = 3;
  editInput.maxLength = MAX;
  editInput.value = note.text;

  const editError = document.createElement('p');
  editError.className = 'error note-edit-error';
  editError.role = 'alert';
  editError.hidden = true;

  const footer = document.createElement('div');
  footer.className = 'note-edit-footer';

  const editChars = document.createElement('span');
  editChars.className = 'muted edit-chars';
  setCounterState(editChars, editInput.value.length);

  const actions = document.createElement('div');
  actions.className = 'note-edit-actions';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'cancel-edit';
  cancelBtn.textContent = 'Cancel';

  const saveEditBtn = document.createElement('button');
  saveEditBtn.type = 'submit';
  saveEditBtn.className = 'save-edit';
  saveEditBtn.textContent = 'Save';

  actions.append(cancelBtn, saveEditBtn);
  footer.append(editChars, actions);
  editForm.append(label, editInput, editError, footer);
  item.append(editForm);

  editInput.addEventListener('input', () => {
    setCounterState(editChars, editInput.value.length);
  });

  editInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      state.editingId = null;
      render();
      return;
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      editForm.requestSubmit();
    }
  });

  cancelBtn.addEventListener('click', () => {
    state.editingId = null;
    render();
  });

  editForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saveEditBtn.disabled) return;

    saveEditBtn.disabled = true;
    cancelBtn.disabled = true;
    saveEditBtn.textContent = 'Saving...';

    try {
      const res = await fetch(`/api/notes/${encodeURIComponent(note.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: editInput.value }),
      });

      if (res.status === 404) {
        state.editingId = null;
        await loadNotes();
        showToast('That note was already deleted.');
        return;
      }

      if (!res.ok) {
        editError.textContent = await readErrorMessage(
          res,
          `Could not update note (server answered ${res.status}).`
        );
        editError.hidden = false;
        saveEditBtn.disabled = false;
        cancelBtn.disabled = false;
        saveEditBtn.textContent = 'Save';
        return;
      }

      state.editingId = null;
      await loadNotes();
      showToast('Note updated');
    } catch {
      editError.textContent = 'Could not reach the server. Check your connection and try again.';
      editError.hidden = false;
      saveEditBtn.disabled = false;
      cancelBtn.disabled = false;
      saveEditBtn.textContent = 'Save';
    }
  });

  return item;
}

function render() {
  const total = state.notes.length;
  const visible = getFilteredNotes();
  const hasQuery = state.query.trim().length > 0;

  count.textContent = total === 1 ? '1 note' : `${total} notes`;
  toolbar.hidden = total === 0;
  clearSearchButton.hidden = !state.query;

  if (hasQuery && total > 0) {
    filterStatus.textContent = `Showing ${visible.length} of ${total}`;
    filterStatus.hidden = false;
  } else {
    filterStatus.hidden = true;
  }

  empty.hidden = total > 0;
  noMatches.hidden = total === 0 || visible.length > 0;

  list.replaceChildren(
    ...visible.map((note) => (note.id === state.editingId ? buildEditCard(note) : buildViewCard(note)))
  );

  if (state.editingId) {
    const activeInput = list.querySelector('.note-edit-input');
    if (activeInput) {
      activeInput.focus();
      const end = activeInput.value.length;
      activeInput.setSelectionRange(end, end);
    }
  }
}

async function loadNotes() {
  try {
    const res = await fetch('/api/notes');
    if (!res.ok) throw new Error(`The server answered ${res.status}`);
    state.notes = await res.json();
    loadError.hidden = true;
    render();
  } catch {
    count.textContent = 'Offline';
    loadError.hidden = false;
  }
}

function clearSearch() {
  state.query = '';
  searchInput.value = '';
  render();
}

input.addEventListener('input', () => setCounterState(chars, input.value.length));

input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    form.requestSubmit();
  }
});

searchInput.addEventListener('input', () => {
  state.query = searchInput.value;
  render();
});

clearSearchButton.addEventListener('click', () => {
  clearSearch();
  searchInput.focus();
});

resetFilterButton.addEventListener('click', () => {
  clearSearch();
  searchInput.focus();
});

retryLoadButton.addEventListener('click', loadNotes);
toastClose.addEventListener('click', hideToast);

toastUndo.addEventListener('click', async () => {
  if (!state.lastDeleted || toastUndo.disabled) return;
  const textToRestore = state.lastDeleted.text;
  toastUndo.disabled = true;

  try {
    const res = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: textToRestore }),
    });
    if (!res.ok) {
      showError(await readErrorMessage(res, `Could not restore note (server answered ${res.status}).`));
      hideToast();
      return;
    }
    hideToast();
    if (state.query) clearSearch();
    await loadNotes();
    showToast('Note restored');
  } catch {
    showError('Could not reach the server to restore that note.');
    hideToast();
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saveButton.disabled) return;

  saveButton.disabled = true;
  saveButton.textContent = 'Saving...';

  try {
    const res = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: input.value }),
    });

    if (!res.ok) {
      showError(await readErrorMessage(res, `Could not save note (server answered ${res.status}).`));
      return;
    }

    input.value = '';
    setCounterState(chars, 0);
    showError('');
    if (state.query) {
      state.query = '';
      searchInput.value = '';
    }
    await loadNotes();
    input.focus();
  } catch {
    showError('Could not reach the server. Check your connection and try again.');
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = 'Save note';
  }
});

list.addEventListener('click', async (event) => {
  const editButton = event.target.closest('button.edit');
  if (editButton) {
    const item = editButton.closest('.note');
    if (!item) return;
    state.editingId = item.dataset.id;
    render();
    return;
  }

  const deleteButton = event.target.closest('button.delete');
  if (!deleteButton || deleteButton.disabled) return;
  const item = deleteButton.closest('.note');
  if (!item) return;

  const id = item.dataset.id;
  const deletedSnapshot = state.notes.find((n) => String(n.id) === id) || null;
  deleteButton.disabled = true;

  try {
    const res = await fetch(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok || res.status === 404) {
      if (state.editingId === id) state.editingId = null;
      showError('');
      await loadNotes();
      if (res.ok && deletedSnapshot) {
        showToast('Note deleted', deletedSnapshot);
      }
      return;
    }

    showError(await readErrorMessage(res, `Could not delete note (server answered ${res.status}).`));
    deleteButton.disabled = false;
  } catch {
    showError('Could not reach the server. Could not delete that note.');
    deleteButton.disabled = false;
  }
});

loadNotes();
