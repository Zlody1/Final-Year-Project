const board = document.getElementById('board');
const storageKey = 'taskflow-boards';
const legacyStorageKey = 'taskflow-board-state';
const accountStorageKey = 'taskflow-account';
const usersStorageKey = 'taskflow-users';
const userIdStorageKey = 'taskflow-user-id';
const localOwnerId = 'local-owner';
const boardSaveStatusId = 'board-save-status';
let boards = [];
let currentUser = null;
let users = [];
let activeBoardId = null;
let boardSaveQueue = Promise.resolve();
let draggedCardId = null;
let draggedCardColumn = null;
let currentDropTarget = null;
let selectedInviteUser = null;
let boardSuggestions = [];
let suggestionsBoardId = null;
const placeholder = document.createElement('article');
placeholder.className = 'card placeholder';
placeholder.innerHTML = '<p class="card-title">Drop here</p>';

function createJoinCode() {
  return `JOIN-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function createId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

function getCurrentOwnerId() {
  return currentUser?.id || localOwnerId;
}

function getUserName(userId) {
  if (userId === localOwnerId) return currentUser?.name || 'You';
  return users.find((user) => user.id === userId)?.name || 'Board member';
}

function getBoardMembers(activeBoard) {
  const memberIds = [activeBoard.ownerId, ...(activeBoard.joinedBy || [])];
  return [...new Set(memberIds)].map((id) => ({ id, name: getUserName(id) }));
}

function populateResponsibleUsers(selectedName = '') {
  const select = document.getElementById('task-responsible');
  const activeBoard = getActiveBoard();
  if (!select || !activeBoard) return;
  const members = getBoardMembers(activeBoard);
  select.innerHTML = '';
  members.forEach((member) => {
    const option = document.createElement('option');
    option.value = member.name;
    option.textContent = member.name;
    select.appendChild(option);
  });
  if (selectedName && !members.some((member) => member.name === selectedName)) {
    const previousOption = document.createElement('option');
    previousOption.value = selectedName;
    previousOption.textContent = `${selectedName} (previous assignment)`;
    select.appendChild(previousOption);
  }
  select.value = selectedName || getUserName(getCurrentOwnerId());
}

function getStoredUserId() {
  let userId = localStorage.getItem(userIdStorageKey);
  if (!userId) {
    userId = `user-${createId()}`;
    localStorage.setItem(userIdStorageKey, userId);
  }
  return userId;
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (!response.ok) throw new Error((await response.json()).error || 'Request failed');
  return response.json();
}

async function loadBoards() {
  users = JSON.parse(localStorage.getItem(usersStorageKey)) || [];
  let previouslyStoredUserId = null;
  try {
    previouslyStoredUserId = JSON.parse(localStorage.getItem(accountStorageKey))?.id || null;
  } catch {
    previouslyStoredUserId = null;
  }
  const sessionState = await apiRequest('/api/me');
  currentUser = sessionState.user;
  if (!currentUser) {
    boards = [];
    activeBoardId = null;
    localStorage.removeItem(accountStorageKey);
    localStorage.removeItem(userIdStorageKey);
    return;
  }

  users = [...users.filter((user) => user.id !== currentUser.id), currentUser];
  localStorage.setItem(accountStorageKey, JSON.stringify(currentUser));
  localStorage.setItem(userIdStorageKey, currentUser.id);
  const cacheKey = `${storageKey}:${currentUser.id}`;
  const pendingKey = `${cacheKey}:pending`;
  const parseCachedBoards = () => {
    try {
      const cachedBoards = JSON.parse(localStorage.getItem(cacheKey));
      return Array.isArray(cachedBoards) && cachedBoards.every((item) => item.id && item.name && Array.isArray(item.columns))
        ? cachedBoards
        : null;
    } catch {
      return null;
    }
  };

  let savedBoards;
  try {
    const remoteState = await apiRequest('/api/state');
    if (!Array.isArray(remoteState.boards) || !remoteState.boards.every((item) => item.id && item.name && Array.isArray(item.columns))) {
      throw new Error('The server returned invalid board data.');
    }
    savedBoards = localStorage.getItem(pendingKey) ? parseCachedBoards() : null;
    if (!savedBoards && remoteState.boards.length === 0 && previouslyStoredUserId === currentUser.id) {
      try {
        const legacyBoards = JSON.parse(localStorage.getItem(storageKey));
        if (Array.isArray(legacyBoards) && legacyBoards.every((item) => item.id && item.name && Array.isArray(item.columns))) {
          savedBoards = legacyBoards;
          localStorage.setItem(cacheKey, JSON.stringify(legacyBoards));
          localStorage.setItem(pendingKey, 'true');
        }
      } catch {
        savedBoards = null;
      }
    }
    if (!savedBoards) savedBoards = remoteState.boards;
    if (!localStorage.getItem(pendingKey)) localStorage.setItem(cacheKey, JSON.stringify(remoteState.boards));
    const status = document.getElementById(boardSaveStatusId);
    if (status) status.textContent = '';
  } catch (error) {
    savedBoards = parseCachedBoards();
    if (!savedBoards) throw error;
    console.error('Unable to load saved board data from the server; restoring the pending local copy:', error);
    setBoardSaveStatus('Showing this account’s locally saved boards. Changes will sync when the server is available.');
  }
  boards = savedBoards.map((item) => ({
    ...item,
    ownerId: item.ownerId || localOwnerId,
    joinCode: item.joinCode || createJoinCode(),
    members: Array.isArray(item.members) ? item.members : [],
  }));
  if (localStorage.getItem(pendingKey)) await saveBoards();
  if (currentUser && boards.some((item) => item.ownerId === localOwnerId)) {
    boards = boards.map((item) => item.ownerId === localOwnerId ? { ...item, ownerId: currentUser.id } : item);
    await saveBoards();
  }
  activeBoardId = boards[0]?.id || null;
}

function setBoardSaveStatus(message) {
  const status = document.getElementById(boardSaveStatusId);
  if (status) status.textContent = message;
}

function saveBoards() {
  if (!currentUser) {
    setBoardSaveStatus('Sign in before saving board changes.');
    return Promise.resolve();
  }
  const cacheKey = `${storageKey}:${currentUser.id}`;
  const pendingKey = `${cacheKey}:pending`;
  const userId = currentUser.id;
  const serializedBoards = JSON.stringify(boards);
  localStorage.setItem(cacheKey, serializedBoards);
  localStorage.setItem(pendingKey, 'true');
  localStorage.setItem(storageKey, serializedBoards);

  boardSaveQueue = boardSaveQueue.catch(() => {}).then(async () => {
    try {
      await apiRequest('/api/state', {
        method: 'PUT',
        body: JSON.stringify({ userId, boards: JSON.parse(serializedBoards) }),
      });
      if (localStorage.getItem(cacheKey) === serializedBoards) {
        localStorage.removeItem(pendingKey);
        setBoardSaveStatus('All changes saved.');
      }
    } catch (error) {
      console.error('Unable to save board data:', error);
      setBoardSaveStatus(`Changes are saved on this device but could not sync to the server: ${error.message}`);
    }
  });
  return boardSaveQueue;
}

function getActiveBoard() {
  return boards.find((item) => item.id === activeBoardId);
}

function getActiveColumns() {
  return getActiveBoard()?.columns || [];
}

function updateNavigationUrl(view, boardId = null) {
  const url = new URL(window.location.href);
  if (view === 'board' && boardId) {
    url.searchParams.set('view', 'board');
    url.searchParams.set('board', boardId);
  } else {
    url.searchParams.delete('view');
    url.searchParams.delete('board');
  }
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}

function saveBoard() {
  saveBoards();
  renderBoardDirectory();
}

function renderBoardDirectory() {
  const personalGrid = document.getElementById('personal-boards-grid');
  const joinedGrid = document.getElementById('joined-boards-grid');
  if (!personalGrid || !joinedGrid) return;
  personalGrid.innerHTML = '';
  joinedGrid.innerHTML = '';
  const personalBoards = boards.filter((item) => item.ownerId === getCurrentOwnerId());
  const joinedBoards = boards.filter((item) => item.ownerId !== getCurrentOwnerId() && (item.joinedBy || []).includes(getCurrentOwnerId()));

  function renderEmpty(grid, message, actionLabel, actionId) {
    grid.innerHTML = `<div class="empty-state"><strong>${message}</strong><span>Boards you create or join will appear here.</span><button class="ghost-btn empty-state-action" type="button" id="${actionId}">${actionLabel}</button></div>`;
  }

  function renderCards(grid, boardList, isPersonal) {
    boardList.forEach((item) => {
    const taskCount = item.columns.reduce((total, column) => total + column.cards.length, 0);
    const card = document.createElement('article');
    card.className = 'board-card';
    card.innerHTML = `
      <button class="board-card-open" type="button" data-open-board="${item.id}">
        <span class="board-card-mark">${item.name.charAt(0).toUpperCase()}</span>
        <span class="board-card-copy"><strong>${item.name}</strong><span>${taskCount} ${taskCount === 1 ? 'task' : 'tasks'} &middot; ${item.columns.length} stages</span></span>
        <span class="board-card-arrow" aria-hidden="true">&rarr;</span>
      </button>
      <div class="board-card-footer">
        <span class="board-code">${isPersonal ? `Invite: ${item.joinCode}` : 'Joined board'}</span>
        <button class="delete-board-btn" type="button" data-${isPersonal ? 'delete' : 'leave'}-board="${item.id}">${isPersonal ? 'Delete' : 'Leave'}</button>
      </div>
    `;
    grid.appendChild(card);
  });
  }

  renderCards(personalGrid, personalBoards, true);
  renderCards(joinedGrid, joinedBoards, false);
  if (!personalBoards.length) renderEmpty(personalGrid, 'No personal boards yet', 'Create a board', 'empty-create-board');
  if (!joinedBoards.length) renderEmpty(joinedGrid, 'No joined boards yet', 'Join a board', 'empty-join-board');

  document.querySelectorAll('[data-open-board]').forEach((button) => button.addEventListener('click', () => openBoard(button.dataset.openBoard)));
  document.querySelectorAll('[data-delete-board]').forEach((button) => button.addEventListener('click', () => deleteBoard(button.dataset.deleteBoard)));
  document.querySelectorAll('[data-leave-board]').forEach((button) => button.addEventListener('click', () => leaveBoard(button.dataset.leaveBoard)));
  document.getElementById('empty-create-board')?.addEventListener('click', showCreateBoardModal);
  document.getElementById('empty-join-board')?.addEventListener('click', showJoinBoardModal);
  document.getElementById('personal-board-count').textContent = personalBoards.length;
  document.getElementById('joined-board-count').textContent = joinedBoards.length;
}

function openBoard(boardId, updateHistory = true) {
  if (!boards.some((item) => item.id === boardId)) return;
  activeBoardId = boardId;
  if (updateHistory) updateNavigationUrl('board', boardId);
  document.getElementById('boards-home').classList.remove('active-view');
  document.getElementById('board-view').classList.add('active-view');
  renderBoard();
}

function showBoardsHome(updateHistory = true) {
  document.getElementById('board-view').classList.remove('active-view');
  document.getElementById('boards-home').classList.add('active-view');
  if (updateHistory) updateNavigationUrl('home');
  renderBoardDirectory();
}

function deleteBoard(boardId) {
  const boardToDelete = boards.find((item) => item.id === boardId);
  if (!boardToDelete || !window.confirm(`Delete the board "${boardToDelete.name}"?`)) return;
  boards = boards.filter((item) => item.id !== boardId);
  if (activeBoardId === boardId) activeBoardId = boards[0]?.id || null;
  saveBoards();
  showBoardsHome();
}

function leaveBoard(boardId) {
  const boardToLeave = boards.find((item) => item.id === boardId);
  if (!boardToLeave || !window.confirm(`Leave the board "${boardToLeave.name}"?`)) return;
  boards = boards.filter((item) => item.id !== boardId);
  saveBoards();
  showBoardsHome();
}

function showCreateBoardModal() {
  const modal = document.getElementById('create-board-modal');
  const input = document.getElementById('board-title');
  input.value = '';
  modal.classList.add('open');
  setTimeout(() => input.focus(), 10);
}

function hideCreateBoardModal() {
  document.getElementById('create-board-modal').classList.remove('open');
}

function renderAccount() {
  const name = currentUser?.name || 'Sign in';
  document.getElementById('account-name').textContent = name;
  document.getElementById('account-initial').textContent = currentUser ? name.charAt(0).toUpperCase() : '?';
  document.getElementById('welcome-title').textContent = currentUser ? `Welcome back, ${name.split(' ')[0]}` : 'Choose a board';
}

function showAccountModal() {
  const modal = document.getElementById('account-modal');
  const nameInput = document.getElementById('account-display-name');
  document.getElementById('account-error').textContent = '';
  nameInput.value = currentUser?.name || '';
  document.getElementById('account-username').value = currentUser?.username || '';
  document.getElementById('account-password').value = '';
  setAccountMode(currentUser ? 'profile' : 'login');
  document.getElementById('sign-out-button').style.display = currentUser ? 'block' : 'none';
  modal.classList.add('open');
  setTimeout(() => nameInput.focus(), 10);
}

function setAccountMode(mode) {
  const isProfile = mode === 'profile';
  const isRegister = mode === 'register';
  document.getElementById('account-modal').dataset.mode = mode;
  document.getElementById('account-modal-title').textContent = isProfile ? 'Account settings' : isRegister ? 'Create an account' : 'Sign in to TaskFlow';
  document.getElementById('account-modal-help').textContent = isProfile ? 'Update your display name.' : isRegister ? 'Create an account to keep your boards available wherever you sign in.' : 'Use your TaskFlow account to access your boards.';
  document.getElementById('display-name-field').style.display = isRegister || isProfile ? 'grid' : 'none';
  document.getElementById('account-display-name').required = isRegister || isProfile;
  document.getElementById('account-password').required = !isProfile;
  document.getElementById('account-submit-button').textContent = isProfile ? 'Save changes' : isRegister ? 'Create account' : 'Sign in';
  document.getElementById('account-mode-button').textContent = isRegister ? 'Already have an account? Sign in' : 'Create a new account';
  document.getElementById('account-mode-button').style.display = isProfile ? 'none' : 'block';
  document.getElementById('sign-out-button').style.display = currentUser ? 'block' : 'none';
}

function hideAccountModal() {
  if (!currentUser) return;
  document.getElementById('account-modal').classList.remove('open');
}

function showJoinBoardModal() {
  const modal = document.getElementById('join-board-modal');
  document.getElementById('join-board-code').value = '';
  document.getElementById('join-board-error').textContent = '';
  modal.classList.add('open');
  setTimeout(() => document.getElementById('join-board-code').focus(), 10);
}

function hideJoinBoardModal() {
  document.getElementById('join-board-modal').classList.remove('open');
}

function showInviteUserModal() {
  const activeBoard = getActiveBoard();
  if (!activeBoard || activeBoard.ownerId !== getCurrentOwnerId()) return;
  selectedInviteUser = null;
  document.getElementById('invite-user-search').value = '';
  document.getElementById('invite-user-results').innerHTML = '';
  document.getElementById('invite-user-error').textContent = '';
  document.getElementById('send-invite-button').disabled = true;
  document.getElementById('invite-user-modal').classList.add('open');
  setTimeout(() => document.getElementById('invite-user-search').focus(), 10);
}

function showAiSuggestionsModal() {
  const activeBoard = getActiveBoard();
  if (!activeBoard) return;
  document.getElementById('ai-suggestions-error').textContent = '';
  document.getElementById('project-description').value = activeBoard.description || '';
  document.getElementById('project-description-save-status').textContent = '';
  document.getElementById('ai-suggestions-prompt').value = '';
  document.getElementById('ai-suggestions-modal').classList.add('open');
  setTimeout(() => document.getElementById('ai-suggestions-prompt').focus(), 10);
}

async function saveProjectDescription() {
  const activeBoard = getActiveBoard();
  if (!activeBoard) throw new Error('Open a board before saving its project description.');
  activeBoard.description = document.getElementById('project-description').value.trim();
  await saveBoards();
  const pendingKey = `${storageKey}:${currentUser.id}:pending`;
  if (localStorage.getItem(pendingKey)) {
    throw new Error('The description is saved on this device but could not sync to the server yet.');
  }
}

function hideInviteUserModal() {
  document.getElementById('invite-user-modal').classList.remove('open');
}

async function searchInviteUsers() {
  const query = document.getElementById('invite-user-search').value.trim();
  const results = document.getElementById('invite-user-results');
  selectedInviteUser = null;
  document.getElementById('send-invite-button').disabled = true;
  if (query.length < 2) {
    results.innerHTML = '';
    return;
  }
  try {
    const response = await apiRequest(`/api/users?name=${encodeURIComponent(query)}`);
    results.innerHTML = response.users.length ? response.users.map((user) => `
      <button class="invite-result" type="button" data-user-id="${user.id}">
        <strong>${user.name}</strong><span>@${user.username}</span>
      </button>
    `).join('') : '<p class="modal-help">No matching users found.</p>';
    results.querySelectorAll('[data-user-id]').forEach((button) => button.addEventListener('click', () => {
      selectedInviteUser = response.users.find((user) => user.id === button.dataset.userId);
      results.querySelectorAll('.invite-result').forEach((item) => item.classList.remove('selected'));
      button.classList.add('selected');
      document.getElementById('send-invite-button').disabled = false;
    }));
  } catch (error) {
    document.getElementById('invite-user-error').textContent = error.message;
  }
}

async function showInvitesModal() {
  const modal = document.getElementById('invites-modal');
  const list = document.getElementById('invites-list');
  list.innerHTML = '<p class="modal-help">Loading invites...</p>';
  modal.classList.add('open');
  try {
    const response = await apiRequest('/api/invites');
    list.innerHTML = response.invites.length ? response.invites.map((invite) => `
      <article class="invite-item">
        <div><strong>${invite.board_name}</strong><span>Invited by ${invite.owner_name}</span></div>
        <div class="invite-actions"><button class="primary-btn" type="button" data-invite-action="accept" data-invite-id="${invite.id}">Accept</button><button class="ghost-btn" type="button" data-invite-action="decline" data-invite-id="${invite.id}">Decline</button></div>
      </article>
    `).join('') : '<p class="modal-help">You have no pending invites.</p>';
    list.querySelectorAll('[data-invite-action]').forEach((button) => button.addEventListener('click', () => handleInvite(button.dataset.inviteId, button.dataset.inviteAction)));
  } catch (error) {
    list.innerHTML = `<p class="form-error">${error.message}</p>`;
  }
}

async function handleInvite(inviteId, action) {
  try {
    await apiRequest(`/api/invites/${encodeURIComponent(inviteId)}`, { method: 'POST', body: JSON.stringify({ action }) });
    if (action === 'accept') {
      await loadBoards();
      renderBoardDirectory();
    }
    await showInvitesModal();
  } catch (error) {
    document.getElementById('invites-list').innerHTML = `<p class="form-error">${error.message}</p>`;
  }
}

function renderBoard() {
  const activeBoard = getActiveBoard();
  if (!activeBoard) return;
  document.getElementById('active-board-title').textContent = activeBoard.name;
  document.getElementById('project-description').value = activeBoard.description || '';
  board.innerHTML = '';

  getActiveColumns().forEach((column) => {
    const columnEl = document.createElement('section');
    columnEl.className = 'column';
    columnEl.dataset.columnId = column.id;
    const columnHeader = document.createElement('div');
    columnHeader.className = 'column-header';
    const columnHeading = document.createElement('div');
    columnHeading.className = 'column-heading';
    const title = document.createElement('h3');
    title.className = 'column-title';
    title.textContent = column.title;
    const count = document.createElement('span');
    count.className = 'column-count';
    count.textContent = String(column.cards.length);
    columnHeading.append(title, count);
    const stageActions = document.createElement('div');
    stageActions.className = 'stage-actions';
    const renameButton = document.createElement('button');
    renameButton.className = 'rename-stage-btn';
    renameButton.type = 'button';
    renameButton.dataset.renameStage = column.id;
    renameButton.setAttribute('aria-label', `Rename ${column.title} stage`);
    renameButton.textContent = 'Rename';
    const deleteButton = document.createElement('button');
    deleteButton.className = 'delete-stage-btn';
    deleteButton.type = 'button';
    deleteButton.dataset.deleteStage = column.id;
    deleteButton.setAttribute('aria-label', `Delete ${column.title} stage`);
    deleteButton.textContent = 'Delete';
    stageActions.append(renameButton, deleteButton);
    columnHeader.append(columnHeading, stageActions);
    const content = document.createElement('div');
    content.className = 'column-content';
    content.dataset.columnContent = column.id;
    const addCardButton = document.createElement('button');
    addCardButton.className = 'add-card-btn';
    addCardButton.type = 'button';
    addCardButton.dataset.addCard = column.id;
    addCardButton.textContent = '+ Add card';
    columnEl.append(columnHeader, content, addCardButton);

    column.cards.forEach((card) => {
      const taskSuggestion = suggestionsBoardId === activeBoard.id
        ? boardSuggestions.find((item) => item.action !== 'add' && String(item.taskId) === String(card.id))
        : null;
      const cardEl = document.createElement('article');
      cardEl.className = 'card';
      if (taskSuggestion) cardEl.classList.add(taskSuggestion.action === 'edit' ? 'ai-change-edit' : 'ai-change-delete');
      cardEl.setAttribute('draggable', 'true');
      cardEl.dataset.cardId = card.id;
      cardEl.dataset.columnId = column.id;
      const cardTitle = document.createElement('p');
      cardTitle.className = 'card-title';
      cardTitle.textContent = card.title;
      const cardMeta = document.createElement('div');
      cardMeta.className = 'card-meta';
      const responsible = document.createElement('span');
      responsible.className = 'responsible';
      responsible.textContent = card.responsible || 'Unassigned';
      cardMeta.appendChild(responsible);
      const detailsButton = document.createElement('button');
      detailsButton.className = 'card-details-button';
      detailsButton.type = 'button';
      detailsButton.setAttribute('aria-label', `View details for ${card.title}`);
      detailsButton.textContent = 'View details';
      cardEl.append(cardTitle, cardMeta, detailsButton);
      if (taskSuggestion) {
        const changeLabel = document.createElement('span');
        changeLabel.className = 'ai-change-label';
        changeLabel.textContent = taskSuggestion.action === 'edit' ? 'AI proposes task edit' : 'AI proposes task deletion';
        const preview = document.createElement('div');
        preview.className = 'ai-change-preview';
        if (taskSuggestion.action === 'edit') {
          const titlePreview = document.createElement('p');
          titlePreview.textContent = taskSuggestion.title === taskSuggestion.originalTitle
            ? 'Title unchanged'
            : `Title: ${taskSuggestion.originalTitle} → ${taskSuggestion.title}`;
          const descriptionPreview = document.createElement('p');
          descriptionPreview.textContent = taskSuggestion.description === taskSuggestion.originalDescription
            ? 'Description unchanged'
            : `Description: ${taskSuggestion.description || 'No description'}`;
          preview.append(titlePreview, descriptionPreview);
        } else {
          const deleteNotice = document.createElement('p');
          deleteNotice.textContent = 'This task will be permanently removed if you apply this change.';
          preview.appendChild(deleteNotice);
        }
        cardEl.append(changeLabel, preview, createSuggestionActions(taskSuggestion.id, taskSuggestion.action));
      }
      content.appendChild(cardEl);
    });

    board.appendChild(columnEl);
  });

  if (suggestionsBoardId === activeBoard.id) {
    boardSuggestions.forEach((suggestion) => {
      if (suggestion.action !== 'add') return;
      const columnContent = [...board.querySelectorAll('.column-content')].find((item) => item.dataset.columnContent === suggestion.stageId);
      if (columnContent) columnContent.appendChild(renderSuggestedTask(suggestion));
    });
  }

  updateApplyAiChangesButton(activeBoard);
  attachEvents();
}

function updateApplyAiChangesButton(activeBoard) {
  const button = document.getElementById('apply-ai-changes-button');
  if (!button) return;
  const pendingCount = suggestionsBoardId === activeBoard.id ? boardSuggestions.length : 0;
  button.hidden = pendingCount === 0;
  button.textContent = `Apply all changes (${pendingCount})`;
  document.getElementById('ai-suggestions-button').disabled = pendingCount > 0;
}

function createSuggestionActions(suggestionId, action) {
  const actions = document.createElement('div');
  actions.className = 'suggestion-actions';
  [
    { action: 'accept', label: action === 'add' ? 'Add task' : action === 'edit' ? 'Apply edit' : 'Delete task' },
    { action: 'dismiss', label: 'Dismiss' },
  ].forEach(({ action: controlAction, label }) => {
    const button = document.createElement('button');
    button.className = controlAction === 'dismiss'
      ? 'ghost-btn'
      : action === 'delete' ? 'suggestion-delete-btn' : 'primary-btn';
    button.type = 'button';
    button.dataset.suggestionAction = controlAction;
    button.dataset.suggestionId = suggestionId;
    button.textContent = label;
    actions.appendChild(button);
  });
  return actions;
}

function renderSuggestedTask(suggestion) {
  const card = document.createElement('article');
  card.className = 'card suggested-card ai-change-add';
  const label = document.createElement('span');
  label.className = 'ai-change-label';
  label.textContent = 'AI new task';
  const title = document.createElement('p');
  title.className = 'card-title';
  title.textContent = suggestion.title;
  const description = document.createElement('p');
  description.className = 'suggestion-description';
  description.textContent = suggestion.description;
  card.append(label, title, description, createSuggestionActions(suggestion.id, suggestion.action));
  return card;
}

function handleBoardSuggestion(suggestionId, action) {
  const suggestion = boardSuggestions.find((item) => item.id === suggestionId);
  const activeBoard = getActiveBoard();
  if (!suggestion || !activeBoard || suggestionsBoardId !== activeBoard.id) return;
  if (action === 'accept') {
    if (suggestion.action === 'delete' && !window.confirm(`Delete "${suggestion.title}" from this board? This cannot be undone.`)) return;
    if (!applyBoardSuggestion(suggestion, activeBoard)) {
      document.getElementById('board-suggestions-status').textContent = 'This suggestion is out of date because its task or stage has changed.';
      boardSuggestions = boardSuggestions.filter((item) => item.id !== suggestionId);
      renderBoard();
      return;
    }
    saveBoard();
  }
  boardSuggestions = boardSuggestions.filter((item) => item.id !== suggestionId);
  const status = document.getElementById('board-suggestions-status');
  status.textContent = action === 'accept'
    ? `${suggestion.action === 'add' ? 'Task added' : suggestion.action === 'edit' ? 'Task updated' : 'Task deleted'}.`
    : 'Suggestion dismissed.';
  renderBoard();
}

function applyBoardSuggestion(suggestion, activeBoard) {
  if (suggestion.action === 'add') {
    const column = activeBoard.columns.find((item) => item.id === suggestion.stageId);
    if (!column) return false;
    let cardId = Date.now();
    while (activeBoard.columns.some((item) => item.cards.some((card) => card.id === cardId))) cardId += 1;
    column.cards.push({
      id: cardId,
      title: suggestion.title,
      description: suggestion.description,
      responsible: getUserName(getCurrentOwnerId()),
    });
    return true;
  }

  const column = activeBoard.columns.find((item) => item.cards.some((card) => String(card.id) === String(suggestion.taskId)));
  const card = column?.cards.find((item) => String(item.id) === String(suggestion.taskId));
  if (!card) return false;
  if (suggestion.action === 'delete') {
    if (card.title !== suggestion.title || (card.description || '') !== suggestion.description) return false;
    column.cards = column.cards.filter((item) => String(item.id) !== String(suggestion.taskId));
    return true;
  }
  if (card.title !== suggestion.originalTitle || (card.description || '') !== suggestion.originalDescription) return false;
  card.title = suggestion.title;
  card.description = suggestion.description;
  return true;
}

function applyAllBoardSuggestions() {
  const activeBoard = getActiveBoard();
  if (!activeBoard || suggestionsBoardId !== activeBoard.id || !boardSuggestions.length) return;
  if (boardSuggestions.some((suggestion) => suggestion.action === 'delete')
    && !window.confirm('This batch includes task deletions. Apply all changes and permanently delete the marked tasks?')) return;

  const applied = [];
  const stale = [];
  boardSuggestions.forEach((suggestion) => {
    if (applyBoardSuggestion(suggestion, activeBoard)) applied.push(suggestion);
    else stale.push(suggestion);
  });
  boardSuggestions = [];
  if (applied.length) saveBoard();
  const status = document.getElementById('board-suggestions-status');
  status.textContent = stale.length
    ? `Applied ${applied.length} change${applied.length === 1 ? '' : 's'}; skipped ${stale.length} stale suggestion${stale.length === 1 ? '' : 's'}.`
    : `Applied all ${applied.length} suggested changes.`;
  renderBoard();
}

async function requestBoardSuggestions(prompt) {
  const activeBoard = getActiveBoard();
  if (!activeBoard) return;
  const response = await apiRequest('/api/ai/suggestions', {
    method: 'POST',
    body: JSON.stringify({ prompt, board: activeBoard }),
  });
  suggestionsBoardId = activeBoard.id;
  boardSuggestions = response.suggestions.map((suggestion) => ({ ...suggestion, id: createId() }));
  renderBoard();
  return boardSuggestions.length;
}

function attachEvents() {
  document.querySelectorAll('.card').forEach((card) => {
    card.addEventListener('dragstart', handleDragStart);
    card.addEventListener('dragend', handleDragEnd);
    card.querySelector('.card-details-button')?.addEventListener('click', () => showTaskDetails(card.dataset.cardId));
  });

  document.querySelectorAll('.column-content').forEach((content) => {
    content.addEventListener('dragover', handleDragOver);
    content.addEventListener('drop', handleDrop);
    content.addEventListener('dragenter', () => {
      if (currentDropTarget !== content) {
        if (currentDropTarget) {
          currentDropTarget.classList.remove('drop-target');
        }
        currentDropTarget = content;
        content.classList.add('drop-target');
      }
    });
    content.addEventListener('dragleave', (event) => {
      if (!content.contains(event.relatedTarget)) {
        content.classList.remove('drop-target');
        if (currentDropTarget === content) {
          currentDropTarget = null;
        }
      }
    });
  });

  document.querySelectorAll('.add-card-btn').forEach((button) => {
    button.addEventListener('click', () => {
      const columnId = button.dataset.addCard;
      showCreateTaskModal(columnId);
    });
  });

  document.querySelectorAll('.delete-stage-btn').forEach((button) => {
    button.addEventListener('click', () => deleteStage(button.dataset.deleteStage));
  });

  document.querySelectorAll('.rename-stage-btn').forEach((button) => {
    button.addEventListener('click', () => showRenameStageModal(button.dataset.renameStage));
  });

  document.querySelectorAll('[data-suggestion-action]').forEach((button) => {
    button.addEventListener('click', () => handleBoardSuggestion(button.dataset.suggestionId, button.dataset.suggestionAction));
  });
}

function deleteStage(columnId) {
  const column = getActiveColumns().find((item) => item.id === columnId);
  if (!column) return;
  if (column.cards.length > 0) {
    window.alert('Move all tasks out of this stage before deleting it.');
    return;
  }
  if (!window.confirm(`Delete the ${column.title} stage?`)) return;
  const columns = getActiveColumns();
  const columnIndex = columns.indexOf(column);
  columns.splice(columnIndex, 1);
  saveBoard();
  renderBoard();
}

function showCreateTaskModal(columnId = 'todo') {
  const modal = document.getElementById('create-task-modal');
  if (!modal) return;
  modal.dataset.column = columnId;
  modal.removeAttribute('data-edit-card');
  modal.classList.add('open');
  modal.querySelector('#task-modal-title').textContent = 'Create task';
  modal.querySelector('#task-submit-button').textContent = 'Add task';
  const titleInput = modal.querySelector('#task-title');
  const descriptionInput = modal.querySelector('#task-description');
  titleInput.value = '';
  descriptionInput.value = '';
  populateResponsibleUsers();
  setTimeout(() => titleInput.focus(), 10);
}

function showEditTaskModal(cardId) {
  const column = getActiveColumns().find((item) => item.cards.some((card) => String(card.id) === String(cardId)));
  const card = column?.cards.find((item) => String(item.id) === String(cardId));
  const modal = document.getElementById('create-task-modal');
  if (!card || !column || !modal) return;

  document.getElementById('task-details-modal').classList.remove('open');
  modal.dataset.column = column.id;
  modal.dataset.editCard = card.id;
  modal.classList.add('open');
  modal.querySelector('#task-modal-title').textContent = 'Edit task';
  modal.querySelector('#task-submit-button').textContent = 'Save changes';
  modal.querySelector('#task-title').value = card.title;
  modal.querySelector('#task-description').value = card.description || '';
  populateResponsibleUsers(card.responsible || '');
  setTimeout(() => modal.querySelector('#task-title').focus(), 10);
}

function deleteTask(cardId) {
  const column = getActiveColumns().find((item) => item.cards.some((card) => String(card.id) === String(cardId)));
  const card = column?.cards.find((item) => String(item.id) === String(cardId));
  if (!card || !column || !window.confirm(`Delete the task "${card.title}"?`)) return;

  column.cards = column.cards.filter((item) => String(item.id) !== String(cardId));
  saveBoard();
  document.getElementById('task-details-modal').classList.remove('open');
  renderBoard();
}

function hideCreateTaskModal() {
  const modal = document.getElementById('create-task-modal');
  if (!modal) return;
  modal.classList.remove('open');
  modal.removeAttribute('data-column');
}

function showCreateStageModal() {
  const modal = document.getElementById('create-stage-modal');
  const titleInput = modal.querySelector('#stage-title');
  titleInput.value = '';
  modal.removeAttribute('data-edit-stage');
  modal.querySelector('#stage-modal-title').textContent = 'Create stage';
  modal.querySelector('#stage-submit-button').textContent = 'Add stage';
  modal.classList.add('open');
  setTimeout(() => titleInput.focus(), 10);
}

function showRenameStageModal(columnId) {
  const column = getActiveColumns().find((item) => item.id === columnId);
  const modal = document.getElementById('create-stage-modal');
  if (!column) return;
  modal.dataset.editStage = column.id;
  modal.querySelector('#stage-modal-title').textContent = 'Rename stage';
  modal.querySelector('#stage-submit-button').textContent = 'Save name';
  modal.querySelector('#stage-title').value = column.title;
  modal.classList.add('open');
  setTimeout(() => modal.querySelector('#stage-title').focus(), 10);
}

function hideCreateStageModal() {
  const modal = document.getElementById('create-stage-modal');
  modal.classList.remove('open');
  modal.removeAttribute('data-edit-stage');
}

function init() {
  const boardModal = document.getElementById('create-board-modal');
  const boardForm = document.getElementById('board-form');
  document.getElementById('new-board-button').addEventListener('click', showCreateBoardModal);
  document.getElementById('home-button').addEventListener('click', showBoardsHome);
  document.getElementById('back-to-boards').addEventListener('click', showBoardsHome);
  boardModal.querySelector('.board-cancel').addEventListener('click', hideCreateBoardModal);
  boardModal.addEventListener('click', (event) => {
    if (event.target === boardModal) hideCreateBoardModal();
  });
  boardForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = document.getElementById('board-title').value.trim();
    if (!name) return;
    boards.push({
      id: `board-${Date.now()}`,
      name,
      ownerId: getCurrentOwnerId(),
      joinCode: createJoinCode(),
      members: [],
      description: '',
      columns: [
        { id: 'todo', title: 'To do', cards: [] },
        { id: 'progress', title: 'In progress', cards: [] },
        { id: 'done', title: 'Done', cards: [] },
      ],
    });
    saveBoards();
    hideCreateBoardModal();
    renderBoardDirectory();
  });

  document.getElementById('join-board-button').addEventListener('click', showJoinBoardModal);
  const joinModal = document.getElementById('join-board-modal');
  joinModal.querySelector('.join-cancel').addEventListener('click', hideJoinBoardModal);
  joinModal.addEventListener('click', (event) => {
    if (event.target === joinModal) hideJoinBoardModal();
  });
  document.getElementById('join-board-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const code = document.getElementById('join-board-code').value.trim().toUpperCase();
    const matchedBoard = boards.find((item) => item.joinCode === code && item.ownerId !== getCurrentOwnerId());
    const error = document.getElementById('join-board-error');
    if (!matchedBoard) {
      error.textContent = 'No board matches that invite code.';
      return;
    }
    matchedBoard.joinedBy = [...new Set([...(matchedBoard.joinedBy || []), getCurrentOwnerId()])];
    saveBoards();
    hideJoinBoardModal();
    renderBoardDirectory();
  });

  document.getElementById('invite-user-button').addEventListener('click', showInviteUserModal);
  const inviteModal = document.getElementById('invite-user-modal');
  inviteModal.querySelector('.invite-user-cancel').addEventListener('click', hideInviteUserModal);
  inviteModal.addEventListener('click', (event) => {
    if (event.target === inviteModal) hideInviteUserModal();
  });
  document.getElementById('invite-user-search').addEventListener('input', searchInviteUsers);
  document.getElementById('invite-user-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!selectedInviteUser) return;
    try {
      await apiRequest('/api/invites', { method: 'POST', body: JSON.stringify({ boardId: getActiveBoard().id, recipientId: selectedInviteUser.id }) });
      hideInviteUserModal();
    } catch (error) {
      document.getElementById('invite-user-error').textContent = error.message;
    }
  });

  document.getElementById('view-invites-button').addEventListener('click', showInvitesModal);
  const invitesModal = document.getElementById('invites-modal');
  invitesModal.querySelector('.invites-close').addEventListener('click', () => invitesModal.classList.remove('open'));
  invitesModal.addEventListener('click', (event) => {
    if (event.target === invitesModal) invitesModal.classList.remove('open');
  });

  document.getElementById('apply-ai-changes-button').addEventListener('click', applyAllBoardSuggestions);
  const aiSuggestionsModal = document.getElementById('ai-suggestions-modal');
  const aiSuggestionsForm = document.getElementById('ai-suggestions-form');
  document.getElementById('ai-suggestions-button').addEventListener('click', showAiSuggestionsModal);
  document.getElementById('ai-suggestions-cancel').addEventListener('click', () => aiSuggestionsModal.classList.remove('open'));
  aiSuggestionsModal.addEventListener('click', (event) => {
    if (event.target === aiSuggestionsModal) aiSuggestionsModal.classList.remove('open');
  });
  aiSuggestionsForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submitButton = document.getElementById('ai-suggestions-submit');
    const error = document.getElementById('ai-suggestions-error');
    const prompt = document.getElementById('ai-suggestions-prompt').value.trim();
    error.textContent = '';
    submitButton.disabled = true;
    submitButton.textContent = 'Thinking...';
    try {
      await saveProjectDescription();
      const count = await requestBoardSuggestions(prompt);
      aiSuggestionsModal.classList.remove('open');
      const counts = boardSuggestions.reduce((totals, suggestion) => {
        totals[suggestion.action] = (totals[suggestion.action] || 0) + 1;
        return totals;
      }, {});
      document.getElementById('board-suggestions-status').textContent = count
        ? `${counts.add || 0} task additions, ${counts.edit || 0} task edits, and ${counts.delete || 0} task deletions proposed. Review each change or apply all.`
        : 'The AI did not propose any task changes for this prompt.';
    } catch (requestError) {
      error.textContent = requestError.message;
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = 'Get suggestions';
    }
  });

  document.getElementById('account-button').addEventListener('click', showAccountModal);
  const accountModal = document.getElementById('account-modal');
  accountModal.querySelector('.account-cancel').addEventListener('click', hideAccountModal);
  accountModal.addEventListener('click', (event) => {
    if (event.target === accountModal) hideAccountModal();
  });
  document.getElementById('account-mode-button').addEventListener('click', () => {
    setAccountMode(accountModal.dataset.mode === 'register' ? 'login' : 'register');
    document.getElementById('account-error').textContent = '';
  });
  document.getElementById('account-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const mode = accountModal.dataset.mode;
    const name = document.getElementById('account-display-name').value.trim();
    const username = document.getElementById('account-username').value.trim();
    const password = document.getElementById('account-password').value;
    const error = document.getElementById('account-error');
    try {
      if (mode === 'profile') {
        currentUser = await apiRequest('/api/user', { method: 'PUT', body: JSON.stringify({ id: currentUser.id, name }) }).then((result) => result.user);
      } else {
        currentUser = await apiRequest(`/api/${mode}`, { method: 'POST', body: JSON.stringify({ name, username, password }) }).then((result) => result.user);
      }
      localStorage.setItem(accountStorageKey, JSON.stringify(currentUser));
      localStorage.setItem(userIdStorageKey, currentUser.id);
      users = [...users.filter((user) => user.id !== currentUser.id), currentUser];
      localStorage.setItem(usersStorageKey, JSON.stringify(users));
      if (mode !== 'profile') await loadBoards();
      renderAccount();
      renderBoardDirectory();
      document.body.classList.remove('auth-required');
      hideAccountModal();
    } catch (requestError) {
      error.textContent = requestError.message;
    }
  });
  document.getElementById('sign-out-button').addEventListener('click', async () => {
    try {
      await apiRequest('/api/logout', { method: 'POST' });
    } catch (error) {
      console.error('Unable to end the server session:', error);
    }
    currentUser = null;
    boards = [];
    activeBoardId = null;
    localStorage.removeItem(accountStorageKey);
    localStorage.removeItem(userIdStorageKey);
    document.body.classList.add('auth-required');
    renderAccount();
    setAccountMode('login');
    document.getElementById('account-modal').classList.add('open');
    showBoardsHome();
  });

  const headerAddButton = document.getElementById('new-task-button');
  if (headerAddButton) {
    headerAddButton.addEventListener('click', () => showCreateTaskModal('todo'));
  }

  const stageModal = document.getElementById('create-stage-modal');
  const stageForm = stageModal.querySelector('.stage-form');
  stageModal.querySelector('.stage-cancel').addEventListener('click', hideCreateStageModal);
  stageModal.addEventListener('click', (e) => {
    if (e.target === stageModal) hideCreateStageModal();
  });
  document.getElementById('new-stage-button').addEventListener('click', showCreateStageModal);
  document.getElementById('save-project-description').addEventListener('click', async () => {
    const button = document.getElementById('save-project-description');
    const status = document.getElementById('project-description-save-status');
    button.disabled = true;
    status.textContent = 'Saving...';
    try {
      await saveProjectDescription();
      status.textContent = 'Description saved.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  stageForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = stageForm.querySelector('#stage-title').value.trim();
    if (!title) return;
    const editStageId = stageModal.dataset.editStage;
    const existingStage = getActiveColumns().find((column) => column.id === editStageId);
    if (existingStage) {
      existingStage.title = title;
      saveBoard();
      hideCreateStageModal();
      renderBoard();
      return;
    }
    const id = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'stage'}-${Date.now()}`;
    getActiveColumns().push({ id, title, cards: [] });
    saveBoard();
    hideCreateStageModal();
    renderBoard();
  });

  const modal = document.getElementById('create-task-modal');
  if (!modal) return;

  const form = modal.querySelector('.modal-form');
  const cancelBtn = modal.querySelector('.modal-cancel');
  const titleInput = modal.querySelector('#task-title');
  const descriptionInput = modal.querySelector('#task-description');
  const responsibleInput = modal.querySelector('#task-responsible');

  cancelBtn.addEventListener('click', (e) => {
    e.preventDefault();
    hideCreateTaskModal();
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) hideCreateTaskModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hideCreateTaskModal();
      hideCreateStageModal();
      hideCreateBoardModal();
      hideJoinBoardModal();
      hideInviteUserModal();
      aiSuggestionsModal.classList.remove('open');
      document.getElementById('invites-modal').classList.remove('open');
      hideAccountModal();
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = titleInput.value.trim();
    const description = descriptionInput.value.trim();
    const responsible = responsibleInput.value;
    if (!title || !responsible) return;
    const columnId = modal.dataset.column || 'todo';
    const column = getActiveColumns().find((c) => c.id === columnId);
    if (!column) return;
    const editCardId = modal.dataset.editCard;
    const existingCard = column.cards.find((card) => String(card.id) === String(editCardId));
    if (existingCard) {
      existingCard.title = title;
      existingCard.description = description;
      existingCard.responsible = responsible;
    } else {
      column.cards.push({ id: Date.now(), title, description, responsible });
    }
    saveBoard();
    hideCreateTaskModal();
    renderBoard();
  });

  const detailsModal = document.getElementById('task-details-modal');
  detailsModal.querySelectorAll('.details-close').forEach((button) => {
    button.addEventListener('click', () => detailsModal.classList.remove('open'));
  });
  detailsModal.querySelector('#edit-task-button').addEventListener('click', () => {
    showEditTaskModal(detailsModal.dataset.cardId);
  });
  detailsModal.querySelector('#delete-task-button').addEventListener('click', () => {
    deleteTask(detailsModal.dataset.cardId);
  });
  detailsModal.addEventListener('click', (e) => {
    if (e.target === detailsModal) detailsModal.classList.remove('open');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') detailsModal.classList.remove('open');
  });
}

function showTaskDetails(cardId) {
  const column = getActiveColumns().find((item) => item.cards.some((card) => String(card.id) === String(cardId)));
  const card = column?.cards.find((item) => String(item.id) === String(cardId));
  if (!card) return;

  document.getElementById('details-title').textContent = card.title;
  document.getElementById('details-responsible').textContent = card.responsible || 'Unassigned';
  document.getElementById('details-stage').textContent = column.title;
  document.getElementById('details-description').textContent = card.description || 'No description provided.';
  document.getElementById('task-details-modal').dataset.cardId = card.id;
  document.getElementById('task-details-modal').classList.add('open');
}

function handleDragStart(event) {
  draggedCardId = Number(event.currentTarget.dataset.cardId);
  draggedCardColumn = event.currentTarget.dataset.columnId;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', draggedCardId);
  event.currentTarget.classList.add('dragging');
}

function handleDragEnd(event) {
  draggedCardId = null;
  draggedCardColumn = null;
  event.currentTarget.classList.remove('dragging');
  removePlaceholder();
  if (currentDropTarget) {
    currentDropTarget.classList.remove('drop-target');
    currentDropTarget = null;
  }
}

function handleDragOver(event) {
  event.preventDefault();
  const content = event.currentTarget;
  const afterElement = getDragAfterElement(content, event.clientY);

  if (afterElement == null) {
    content.appendChild(placeholder);
  } else {
    content.insertBefore(placeholder, afterElement);
  }
}

function handleDrop(event) {
  event.preventDefault();
  const cardId = Number(event.dataTransfer.getData('text/plain'));
  const targetColumnId = event.currentTarget.dataset.columnContent;

  const sourceColumn = getActiveColumns().find((column) => column.cards.some((card) => card.id === cardId));
  const sourceCard = sourceColumn?.cards.find((card) => card.id === cardId);
  if (!sourceCard) return;

  sourceColumn.cards = sourceColumn.cards.filter((card) => card.id !== cardId);

  const targetColumn = getActiveColumns().find((column) => column.id === targetColumnId);
  const insertIndex = Array.from(event.currentTarget.children).indexOf(placeholder);

  if (insertIndex === -1 || insertIndex >= targetColumn.cards.length) {
    targetColumn.cards.push(sourceCard);
  } else {
    targetColumn.cards.splice(insertIndex, 0, sourceCard);
  }

  saveBoard();
  renderBoard();
}

function getDragAfterElement(container, y) {
  const draggableElements = [...container.querySelectorAll('.card:not(.dragging):not(.placeholder)')];

  return draggableElements.reduce(
    (closest, child) => {
      const box = child.getBoundingClientRect();
      const offset = y - box.top - box.height / 2;
      if (offset < 0 && offset > closest.offset) {
        return { offset, element: child };
      }
      return closest;
    },
    { offset: Number.NEGATIVE_INFINITY, element: null }
  ).element;
}

function removePlaceholder() {
  const currentPlaceholder = document.querySelector('.card.placeholder');
  if (currentPlaceholder && currentPlaceholder.parentElement) {
    currentPlaceholder.parentElement.removeChild(currentPlaceholder);
  }
}

setAccountMode('login');
init();
loadBoards().then(() => {
  renderAccount();
  renderBoardDirectory();
  document.body.classList.toggle('auth-required', !currentUser);
  if (!currentUser) {
    setAccountMode('login');
    document.getElementById('account-modal').classList.add('open');
    return;
  }
  document.getElementById('account-modal').classList.remove('open');
  const url = new URL(window.location.href);
  const requestedBoardId = url.searchParams.get('board');
  if (url.searchParams.get('view') === 'board' && requestedBoardId && boards.some((item) => item.id === requestedBoardId)) {
    openBoard(requestedBoardId, false);
  } else {
    showBoardsHome(false);
  }
}).catch((error) => {
  currentUser = null;
  boards = [];
  activeBoardId = null;
  document.body.classList.add('auth-required');
  renderAccount();
  setAccountMode('login');
  document.getElementById('account-modal').classList.add('open');
  document.getElementById('account-error').textContent = `Unable to verify your session. ${error.message}`;
});
