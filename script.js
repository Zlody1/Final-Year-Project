const board = document.getElementById('board');
const storageKey = 'taskflow-boards';
const legacyStorageKey = 'taskflow-board-state';
const accountStorageKey = 'taskflow-account';
const usersStorageKey = 'taskflow-users';
const userIdStorageKey = 'taskflow-user-id';
const localOwnerId = 'local-owner';
let boards = [];
let currentUser = null;
let users = [];
let activeBoardId = null;
let draggedCardId = null;
let draggedCardColumn = null;
let currentDropTarget = null;
const placeholder = document.createElement('article');
placeholder.className = 'card placeholder';
placeholder.innerHTML = '<p class="card-title">Drop here</p>';

const initialColumns = [
  {
    id: 'todo',
    title: 'To do',
    cards: [
      { id: 1, title: 'Outline homepage wireframes', description: 'Create the first homepage wireframe options.', responsible: 'Alex' },
      { id: 2, title: 'Gather user feedback', description: 'Collect feedback from the research sessions.', responsible: 'Sam' },
    ],
  },
  {
    id: 'progress',
    title: 'In progress',
    cards: [
      { id: 3, title: 'Build onboarding flow', description: 'Implement the onboarding screens and navigation.', responsible: 'Jordan' },
    ],
  },
  {
    id: 'review',
    title: 'Review',
    cards: [
      { id: 4, title: 'QA sprint checklist', description: 'Review the checks required for this sprint.', responsible: 'Taylor' },
    ],
  },
  {
    id: 'done',
    title: 'Done',
    cards: [
      { id: 5, title: 'Launch blog post', description: 'Publish the approved launch announcement.', responsible: 'Morgan' },
    ],
  },
];

function createDefaultBoard() {
  return { id: `board-${Date.now()}`, name: 'Product launch prep', ownerId: localOwnerId, joinCode: createJoinCode(), columns: initialColumns };
}

function createJoinCode() {
  return `JOIN-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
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
    userId = `user-${crypto.randomUUID()}`;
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
  try {
    currentUser = JSON.parse(localStorage.getItem(accountStorageKey)) || null;
    users = JSON.parse(localStorage.getItem(usersStorageKey)) || [];
    if (currentUser && !users.some((user) => user.id === currentUser.id)) users.push(currentUser);
    if (currentUser) localStorage.setItem(userIdStorageKey, currentUser.id);
    const remoteState = await apiRequest(`/api/state?userId=${encodeURIComponent(getStoredUserId())}`);
    if (remoteState.user) {
      currentUser = remoteState.user;
      users = [...users.filter((user) => user.id !== currentUser.id), currentUser];
      localStorage.setItem(accountStorageKey, JSON.stringify(currentUser));
    }
    const savedBoards = remoteState.boards || JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(savedBoards) && savedBoards.every((item) => item.id && item.name && Array.isArray(item.columns))) {
      boards = savedBoards.map((item) => ({
        ...item,
        ownerId: item.ownerId || localOwnerId,
        joinCode: item.joinCode || createJoinCode(),
        members: Array.isArray(item.members) ? item.members : [],
      }));
    } else {
      const legacyBoard = JSON.parse(localStorage.getItem(legacyStorageKey));
      boards = [legacyBoard ? { ...createDefaultBoard(), columns: legacyBoard } : createDefaultBoard()];
      await saveBoards();
    }
  } catch (error) {
    boards = [createDefaultBoard()];
    await saveBoards();
  }
  if (currentUser && boards.some((item) => item.ownerId === localOwnerId)) {
    boards = boards.map((item) => item.ownerId === localOwnerId ? { ...item, ownerId: currentUser.id } : item);
    saveBoards();
  }
  activeBoardId = boards[0]?.id || null;
}

async function saveBoards() {
  localStorage.setItem(storageKey, JSON.stringify(boards));
  try {
    await apiRequest('/api/state', {
      method: 'PUT',
      body: JSON.stringify({ userId: getStoredUserId(), boards }),
    });
  } catch (error) {
    console.error('Unable to save board data:', error);
  }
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
  const emailInput = document.getElementById('account-email');
  document.getElementById('account-error').textContent = '';
  nameInput.value = currentUser?.name || '';
  emailInput.value = currentUser?.email || '';
  document.getElementById('account-modal-title').textContent = currentUser ? 'Account settings' : 'Create an account';
  document.getElementById('account-submit-button').textContent = currentUser ? 'Save changes' : 'Create account';
  document.getElementById('sign-out-button').style.display = currentUser ? 'block' : 'none';
  modal.classList.add('open');
  setTimeout(() => nameInput.focus(), 10);
}

function hideAccountModal() {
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

function renderBoard() {
  const activeBoard = getActiveBoard();
  if (!activeBoard) return;
  document.getElementById('active-board-title').textContent = activeBoard.name;
  board.innerHTML = '';

  getActiveColumns().forEach((column) => {
    const columnEl = document.createElement('section');
    columnEl.className = 'column';
    columnEl.dataset.columnId = column.id;

    columnEl.innerHTML = `
      <div class="column-header">
        <div class="column-heading">
          <h3 class="column-title">${column.title}</h3>
          <span class="column-count">${column.cards.length}</span>
        </div>
        <div class="stage-actions">
          <button class="rename-stage-btn" type="button" data-rename-stage="${column.id}" aria-label="Rename ${column.title} stage">Rename</button>
          <button class="delete-stage-btn" type="button" data-delete-stage="${column.id}" aria-label="Delete ${column.title} stage">Delete</button>
        </div>
      </div>
      <div class="column-content" data-column-content="${column.id}"></div>
      <button class="add-card-btn" data-add-card="${column.id}">+ Add card</button>
    `;

    const content = columnEl.querySelector('.column-content');

    column.cards.forEach((card) => {
      const cardEl = document.createElement('article');
      cardEl.className = 'card';
      cardEl.setAttribute('draggable', 'true');
      cardEl.dataset.cardId = card.id;
      cardEl.dataset.columnId = column.id;
      cardEl.innerHTML = `
        <p class="card-title">${card.title}</p>
        <div class="card-meta">
          <span class="responsible">${card.responsible || 'Unassigned'}</span>
        </div>
      `;

      content.appendChild(cardEl);
    });

    board.appendChild(columnEl);
  });

  attachEvents();
}

function attachEvents() {
  document.querySelectorAll('.card').forEach((card) => {
    card.addEventListener('dragstart', handleDragStart);
    card.addEventListener('dragend', handleDragEnd);
    card.addEventListener('dblclick', () => showTaskDetails(card.dataset.cardId));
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

  document.getElementById('account-button').addEventListener('click', showAccountModal);
  const accountModal = document.getElementById('account-modal');
  accountModal.querySelector('.account-cancel').addEventListener('click', hideAccountModal);
  accountModal.addEventListener('click', (event) => {
    if (event.target === accountModal) hideAccountModal();
  });
  document.getElementById('account-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = document.getElementById('account-display-name').value.trim();
    const email = document.getElementById('account-email').value.trim();
    if (!name || !email) return;
    const previousUserId = currentUser?.id || localOwnerId;
    currentUser = { id: currentUser?.id || `user-${Date.now()}`, name, email };
    localStorage.setItem(userIdStorageKey, currentUser.id);
    users = [...users.filter((user) => user.id !== currentUser.id), currentUser];
    boards = boards.map((item) => item.ownerId === previousUserId ? { ...item, ownerId: currentUser.id } : item);
    localStorage.setItem(accountStorageKey, JSON.stringify(currentUser));
    localStorage.setItem(usersStorageKey, JSON.stringify(users));
    await apiRequest('/api/user', {
      method: 'PUT',
      body: JSON.stringify({ ...currentUser, boards }),
    });
    await saveBoards();
    renderAccount();
    renderBoardDirectory();
    hideAccountModal();
  });
  document.getElementById('sign-out-button').addEventListener('click', () => {
    currentUser = null;
    localStorage.removeItem(accountStorageKey);
    renderAccount();
    renderBoardDirectory();
    hideAccountModal();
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

loadBoards().then(() => {
  renderAccount();
  renderBoardDirectory();
  init();
  const url = new URL(window.location.href);
  const requestedBoardId = url.searchParams.get('board');
  if (url.searchParams.get('view') === 'board' && requestedBoardId && boards.some((item) => item.id === requestedBoardId)) {
    openBoard(requestedBoardId, false);
  } else {
    showBoardsHome(false);
  }
});
