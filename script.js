const board = document.getElementById('board');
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
      { id: 1, title: 'Outline homepage wireframes', tag: 'Design' },
      { id: 2, title: 'Gather user feedback', tag: 'Research' },
    ],
  },
  {
    id: 'progress',
    title: 'In progress',
    cards: [
      { id: 3, title: 'Build onboarding flow', tag: 'Frontend' },
    ],
  },
  {
    id: 'review',
    title: 'Review',
    cards: [
      { id: 4, title: 'QA sprint checklist', tag: 'Testing' },
    ],
  },
  {
    id: 'done',
    title: 'Done',
    cards: [
      { id: 5, title: 'Launch blog post', tag: 'Marketing' },
    ],
  },
];

function renderBoard() {
  board.innerHTML = '';

  initialColumns.forEach((column) => {
    const columnEl = document.createElement('section');
    columnEl.className = 'column';
    columnEl.dataset.columnId = column.id;

    columnEl.innerHTML = `
      <div class="column-header">
        <h3 class="column-title">${column.title}</h3>
        <span class="column-count">${column.cards.length}</span>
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
          <span class="badge">${card.tag}</span>
          <span>•</span>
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
}

function showCreateTaskModal(columnId = 'todo') {
  const modal = document.getElementById('create-task-modal');
  if (!modal) return;
  modal.dataset.column = columnId;
  modal.classList.add('open');
  const titleInput = modal.querySelector('#task-title');
  const customTagInput = modal.querySelector('#custom-tag');
  titleInput.value = '';
  customTagInput.value = '';
  customTagInput.style.display = 'none';
  // reset tag button selection
  const tagButtons = modal.querySelectorAll('.tag-option');
  tagButtons.forEach((b) => b.classList.remove('selected'));
  const noneBtn = modal.querySelector('.tag-option[data-value="none"]');
  if (noneBtn) noneBtn.classList.add('selected');
  setTimeout(() => titleInput.focus(), 10);
}

function hideCreateTaskModal() {
  const modal = document.getElementById('create-task-modal');
  if (!modal) return;
  modal.classList.remove('open');
  modal.removeAttribute('data-column');
}

function init() {
  const headerAddButton = document.querySelector('.primary-btn');
  if (headerAddButton) {
    headerAddButton.addEventListener('click', () => showCreateTaskModal('todo'));
  }

  const modal = document.getElementById('create-task-modal');
  if (!modal) return;

  const form = modal.querySelector('.modal-form');
  const cancelBtn = modal.querySelector('.modal-cancel');
  const tagOptions = modal.querySelector('#task-tag');
  const customTagInput = modal.querySelector('#custom-tag');
  const titleInput = modal.querySelector('#task-title');

  const tagButtons = tagOptions ? [...tagOptions.querySelectorAll('.tag-option')] : [];

  function clearTagSelection() {
    tagButtons.forEach((b) => b.classList.remove('selected'));
  }

  function selectTagValue(val) {
    clearTagSelection();
    const btn = tagButtons.find((b) => b.dataset.value === val);
    if (btn) btn.classList.add('selected');
    if (val === 'custom') customTagInput.style.display = 'block';
    else customTagInput.style.display = 'none';
  }

  // initialize selection to 'none'
  selectTagValue('none');

  tagButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectTagValue(btn.dataset.value);
      if (btn.dataset.value === 'custom') setTimeout(() => customTagInput.focus(), 10);
    });
  });

  cancelBtn.addEventListener('click', (e) => {
    e.preventDefault();
    hideCreateTaskModal();
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) hideCreateTaskModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideCreateTaskModal();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = titleInput.value.trim();
    if (!title) return;
    const selectedBtn = tagOptions.querySelector('.tag-option.selected');
    let tag = selectedBtn ? selectedBtn.dataset.value : 'none';
    if (tag === 'custom') tag = customTagInput.value.trim();
    if (tag === 'none') tag = '';
    const columnId = modal.dataset.column || 'todo';
    const column = initialColumns.find((c) => c.id === columnId);
    if (!column) return;
    column.cards.push({ id: Date.now(), title, tag: tag || '' });
    hideCreateTaskModal();
    renderBoard();
  });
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

renderBoard();
init();
