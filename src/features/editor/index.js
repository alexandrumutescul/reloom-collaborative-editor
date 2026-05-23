const STYLE_ID = "reloom-editor-styles";

function ensureStylesheet() {
  if (document.getElementById(STYLE_ID)) {
    return;
  }

  const link = document.createElement("link");
  link.id = STYLE_ID;
  link.rel = "stylesheet";
  link.href = "/src/features/editor/editor.css";
  document.head.append(link);
}

function orderedBlocks(documentState) {
  return Object.values(documentState.blocks || {});
}

function blockText(block) {
  if (typeof block?.data?.text === "string") {
    return block.data.text;
  }

  if (Array.isArray(block?.data?.items)) {
    return block.data.items.join("\n");
  }

  return "";
}

function sessionIdentifiers(context) {
  const identifiers = [context.session?.id, context.session?.name].filter(Boolean);
  return identifiers.length > 0 ? identifiers : ["local-session"];
}

function primarySessionId(context) {
  return sessionIdentifiers(context)[0];
}

function currentLamport(documentState) {
  return orderedBlocks(documentState).reduce((highest, block) => {
    const lamport = Number(block.lamport || block.meta?.lamport || 0);
    return Number.isFinite(lamport) && lamport > highest ? lamport : highest;
  }, 0);
}

function cloneWithBlocks(documentState, blocks) {
  return {
    ...documentState,
    blocks: blocks.reduce((nextBlocks, block) => {
      nextBlocks[block.id] = block;
      return nextBlocks;
    }, {}),
  };
}

function persistDocument(context, nextDocument) {
  context.document = nextDocument;
  context.store.setState(nextDocument);
  globalThis.__DOC_STATE__ = nextDocument;
  context.bus?.publish?.("document:changed", nextDocument);
  return nextDocument;
}

function editedBlock(block, text, lamport, context) {
  const editorSessionId = primarySessionId(context);
  const editorSessions = sessionIdentifiers(context);

  return {
    ...block,
    data: {
      ...(block.data || {}),
      text,
    },
    lamport,
    lastEditor: editorSessionId,
    lastEditedBy: editorSessionId,
    lastEditorSession: editorSessionId,
    editorSession: editorSessionId,
    editors: editorSessions,
    meta: {
      ...(block.meta || {}),
      lamport,
      lastEditor: editorSessionId,
      lastEditedBy: editorSessionId,
      lastEditorSession: editorSessionId,
      editorSession: editorSessionId,
      editors: editorSessions,
    },
  };
}

function createParagraphBlock(documentState, context) {
  const now = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 8);
  const id = `block-${now}-${random}`;
  const lamport = currentLamport(documentState) + 1;
  const editorSessionId = primarySessionId(context);
  const editorSessions = sessionIdentifiers(context);

  return {
    id,
    type: "paragraph",
    data: { text: "" },
    lamport,
    lastEditor: editorSessionId,
    lastEditedBy: editorSessionId,
    lastEditorSession: editorSessionId,
    editorSession: editorSessionId,
    editors: editorSessions,
    meta: {
      lamport,
      lastEditor: editorSessionId,
      lastEditedBy: editorSessionId,
      lastEditorSession: editorSessionId,
      editorSession: editorSessionId,
      editors: editorSessions,
    },
  };
}

function titleForType(type) {
  return String(type || "block").replace(/-/g, " ");
}

function moveBlock(context, blockId, offset) {
  const blocks = orderedBlocks(context.store.getState());
  const index = blocks.findIndex((block) => block.id === blockId);
  const targetIndex = index + offset;

  if (index < 0 || targetIndex < 0 || targetIndex >= blocks.length) {
    return;
  }

  const nextBlocks = [...blocks];
  const [block] = nextBlocks.splice(index, 1);
  nextBlocks.splice(targetIndex, 0, block);
  persistDocument(context, cloneWithBlocks(context.store.getState(), nextBlocks));
}

function deleteBlock(context, blockId) {
  const blocks = orderedBlocks(context.store.getState());

  if (blocks.length <= 1) {
    return;
  }

  persistDocument(
    context,
    cloneWithBlocks(
      context.store.getState(),
      blocks.filter((block) => block.id !== blockId),
    ),
  );
}

function updateBlockText(context, blockId, text) {
  const documentState = context.store.getState();
  const lamport = currentLamport(documentState) + 1;
  const blocks = orderedBlocks(documentState).map((block) =>
    block.id === blockId ? editedBlock(block, text, lamport, context) : block,
  );

  persistDocument(context, cloneWithBlocks(documentState, blocks));
}

function insertBlock(context, afterBlockId = null) {
  const documentState = context.store.getState();
  const blocks = orderedBlocks(documentState);
  const newBlock = createParagraphBlock(documentState, context);
  const nextBlocks = [...blocks];

  if (afterBlockId) {
    const index = nextBlocks.findIndex((block) => block.id === afterBlockId);
    nextBlocks.splice(index >= 0 ? index + 1 : nextBlocks.length, 0, newBlock);
  } else {
    nextBlocks.push(newBlock);
  }

  persistDocument(context, cloneWithBlocks(documentState, nextBlocks));
  return newBlock.id;
}

function isCaretAtEnd(input) {
  return input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
}

function renderEditor(host, context, focusBlockId = null) {
  const documentState = context.store.getState();
  const blocks = orderedBlocks(documentState);
  host.textContent = "";

  const editor = document.createElement("section");
  editor.className = "doc-editor";
  editor.dataset.testid = "doc-editor";

  const header = document.createElement("div");
  header.className = "doc-editor__header";

  const title = document.createElement("h2");
  title.className = "doc-editor__title";
  title.textContent = documentState.title || "Untitled document";

  const addButton = document.createElement("button");
  addButton.type = "button";
  addButton.className = "doc-editor__add";
  addButton.dataset.testid = "add-block";
  addButton.textContent = "Add block";
  addButton.addEventListener("click", () => {
    const newBlockId = insertBlock(context);
    renderEditor(host, context, newBlockId);
  });

  header.append(title, addButton);

  const list = document.createElement("div");
  list.className = "doc-editor__blocks";

  blocks.forEach((block, index) => {
    const blockElement = document.createElement("section");
    blockElement.className = `doc-editor__block doc-editor__block--${block.type || "paragraph"}`;
    blockElement.dataset.blockId = block.id;
    blockElement.dataset.blockType = block.type || "paragraph";

    const blockHeader = document.createElement("div");
    blockHeader.className = "doc-editor__block-header";

    const label = document.createElement("span");
    label.className = "doc-editor__block-type";
    label.textContent = titleForType(block.type);

    const controls = document.createElement("div");
    controls.className = "doc-editor__controls";

    const upButton = document.createElement("button");
    upButton.type = "button";
    upButton.dataset.testid = "move-up";
    upButton.className = "doc-editor__control";
    upButton.textContent = "Move up";
    upButton.disabled = index === 0;
    upButton.addEventListener("click", () => {
      moveBlock(context, block.id, -1);
      renderEditor(host, context, block.id);
    });

    const downButton = document.createElement("button");
    downButton.type = "button";
    downButton.dataset.testid = "move-down";
    downButton.className = "doc-editor__control";
    downButton.textContent = "Move down";
    downButton.disabled = index === blocks.length - 1;
    downButton.addEventListener("click", () => {
      moveBlock(context, block.id, 1);
      renderEditor(host, context, block.id);
    });

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.dataset.testid = "delete-block";
    deleteButton.className = "doc-editor__control doc-editor__control--danger";
    deleteButton.textContent = "Delete";
    deleteButton.disabled = blocks.length <= 1;
    deleteButton.addEventListener("click", () => {
      deleteBlock(context, block.id);
      renderEditor(host, context);
    });

    controls.append(upButton, downButton, deleteButton);
    blockHeader.append(label, controls);

    const input = document.createElement("textarea");
    input.className = "doc-editor__input";
    input.dataset.testid = "block-input";
    input.value = blockText(block);
    input.rows = block.type === "heading" ? 1 : 3;
    input.setAttribute("aria-label", `${titleForType(block.type)} block`);
    input.addEventListener("input", () => {
      updateBlockText(context, block.id, input.value);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        input.blur();
        return;
      }

      if (event.key === "Enter" && !event.shiftKey && isCaretAtEnd(input)) {
        event.preventDefault();
        const newBlockId = insertBlock(context, block.id);
        renderEditor(host, context, newBlockId);
      }
    });

    blockElement.append(blockHeader, input);
    list.append(blockElement);
  });

  editor.append(header, list);
  host.append(editor);

  if (focusBlockId) {
    const nextInput = host.querySelector(`[data-block-id="${CSS.escape(focusBlockId)}"] [data-testid="block-input"]`);
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
    }
  }
}

export const id = "editor";

export async function mount(context) {
  ensureStylesheet();
  renderEditor(context.root, context);
}
