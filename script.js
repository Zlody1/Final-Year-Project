const board = document.getElementById('board');
const storageKey = 'taskflow-board-state';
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

function loadBoard() {
  try {
    const savedBoard = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(savedBoard) && savedBoard.every((column) => column.id && column.title && Array.isArray(column.cards))) {
      initialColumns.splice(0, initialColumns.length, ...savedBoard);
    }
  } catch (error) {
    localStorage.removeItem(storageKey);
  }
}

function saveBoard() {
  localStorage.setItem(storageKey, JSON.stringify(initialColumns));
}

function renderBoard() {
  board.innerHTML = '';

  initialColumns.forEach((column) => {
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
  const column = initialColumns.find((item) => item.id === columnId);
  if (!column) return;
  if (column.cards.length > 0) {
    window.alert('Move all tasks out of this stage before deleting it.');
    return;
  }
  if (!window.confirm(`Delete the ${column.title} stage?`)) return;
  const columnIndex = initialColumns.indexOf(column);
  initialColumns.splice(columnIndex, 1);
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
  const responsibleInput = modal.querySelector('#task-responsible');
  titleInput.value = '';
  descriptionInput.value = '';
  responsibleInput.value = '';
  setTimeout(() => titleInput.focus(), 10);
}

function showEditTaskModal(cardId) {
  const column = initialColumns.find((item) => item.cards.some((card) => String(card.id) === String(cardId)));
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
  modal.querySelector('#task-responsible').value = card.responsible || '';
  setTimeout(() => modal.querySelector('#task-title').focus(), 10);
}

function deleteTask(cardId) {
  const column = initialColumns.find((item) => item.cards.some((card) => String(card.id) === String(cardId)));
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
  const column = initialColumns.find((item) => item.id === columnId);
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
    const existingStage = initialColumns.find((column) => column.id === editStageId);
    if (existingStage) {
      existingStage.title = title;
      saveBoard();
      hideCreateStageModal();
      renderBoard();
      return;
    }
    const id = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'stage'}-${Date.now()}`;
    initialColumns.push({ id, title, cards: [] });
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
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = titleInput.value.trim();
    const description = descriptionInput.value.trim();
    const responsible = responsibleInput.value.trim();
    if (!title || !responsible) return;
    const columnId = modal.dataset.column || 'todo';
    const column = initialColumns.find((c) => c.id === columnId);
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
  const column = initialColumns.find((item) => item.cards.some((card) => String(card.id) === String(cardId)));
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

  const sourceColumn = initialColumns.find((column) => column.cards.some((card) => card.id === cardId));
  const sourceCard = sourceColumn?.cards.find((card) => card.id === cardId);
  if (!sourceCard) return;

  sourceColumn.cards = sourceColumn.cards.filter((card) => card.id !== cardId);

  const targetColumn = initialColumns.find((column) => column.id === targetColumnId);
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

loadBoard();
renderBoard();
init();
