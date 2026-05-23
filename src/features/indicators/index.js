export const id = "indicators";

const STYLE_ID = "reloom-indicators-styles";
const PRESENCE_STORAGE_KEY = "reloom.presence.v1";
const HEARTBEAT_MS = 500;
const STALE_MS = 2200;

function ensureStylesheet() {
  if (document.getElementById(STYLE_ID)) {
    return;
  }

  const link = document.createElement("link");
  link.id = STYLE_ID;
  link.rel = "stylesheet";
  link.href = "/src/features/indicators/indicators.css";
  document.head.append(link);
}

function readPresenceStore(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(PRESENCE_STORAGE_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writePresenceStore(storage, participantsById) {
  storage.setItem(PRESENCE_STORAGE_KEY, JSON.stringify(participantsById));
}

function participantIsFresh(participant, now = Date.now()) {
  return Boolean(participant?.sessionId && now - Number(participant.lastSeen || 0) <= STALE_MS);
}

function currentUserKey(context) {
  const params = new URLSearchParams(globalThis.location?.search || "");
  return (
    String(params.get("user") || context.session?.name || "guest")
      .trim()
      .toLowerCase() || "guest"
  );
}

function userIdentifier(participant) {
  return String(participant.userKey || participant.sessionId || "");
}

function blockIdForElement(element) {
  return element?.closest?.("[data-block-id]")?.dataset?.blockId || null;
}

function escapeSelector(value) {
  if (globalThis.CSS?.escape) {
    return globalThis.CSS.escape(value);
  }

  return String(value).replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function initialsFor(participant) {
  return String(participant.initial || participant.displayName?.charAt(0) || participant.userKey?.charAt(0) || "?")
    .charAt(0)
    .toUpperCase();
}

function removeManagedIndicators() {
  document.querySelectorAll('[data-testid="editing-indicator"][data-indicators-managed="true"]').forEach((indicator) => {
    indicator.remove();
  });
}

function renderIndicators(participants, localUserKey) {
  removeManagedIndicators();

  const now = Date.now();
  const renderedUsers = new Set();

  for (const participant of participants) {
    const participantUserKey = userIdentifier(participant);
    const activeBlockId = participant.activeBlockId;

    if (
      !participantUserKey ||
      participantUserKey === localUserKey ||
      !activeBlockId ||
      !participantIsFresh(participant, now) ||
      renderedUsers.has(participantUserKey)
    ) {
      continue;
    }

    const block = document.querySelector(`[data-block-id="${escapeSelector(activeBlockId)}"]`);
    if (!block) {
      continue;
    }

    const indicator = document.createElement("span");
    indicator.className = "editing-indicator";
    indicator.dataset.testid = "editing-indicator";
    indicator.dataset.sessionId = participantUserKey;
    indicator.dataset.presenceSessionId = participant.sessionId || "";
    indicator.dataset.indicatorsManaged = "true";
    indicator.style.setProperty("--indicator-colour", participant.colour || "hsl(220 65% 45%)");
    indicator.title = `${participant.displayName || participantUserKey} is editing`;
    indicator.setAttribute("aria-label", indicator.title);
    indicator.textContent = initialsFor(participant);

    block.append(indicator);
    renderedUsers.add(participantUserKey);
  }
}

function freshParticipantsFromStore(storage) {
  const now = Date.now();
  return Object.values(readPresenceStore(storage)).filter((participant) => participantIsFresh(participant, now));
}

function patchLocalActiveBlock(storage, localUserKey, activeBlockId) {
  const store = readPresenceStore(storage);
  const localParticipant = Object.values(store).find((participant) => userIdentifier(participant) === localUserKey);

  if (!localParticipant) {
    return;
  }

  const nextActiveBlockId = activeBlockId || null;
  if ((localParticipant.activeBlockId || null) === nextActiveBlockId) {
    return;
  }

  store[localParticipant.sessionId] = {
    ...localParticipant,
    activeBlockId: nextActiveBlockId,
  };
  writePresenceStore(storage, store);
}

export async function mount(context) {
  ensureStylesheet();

  const storage = globalThis.localStorage;
  const localUserKey = currentUserKey(context);
  let localActiveBlockId = null;
  let lastParticipants = [];

  function refresh(participants = freshParticipantsFromStore(storage)) {
    lastParticipants = participants;
    renderIndicators(lastParticipants, localUserKey);
  }

  function setLocalActiveBlock(blockId) {
    localActiveBlockId = blockId || null;
    patchLocalActiveBlock(storage, localUserKey, localActiveBlockId);
    refresh();
  }

  const onFocusIn = (event) => {
    const blockId = blockIdForElement(event.target);
    if (blockId) {
      setLocalActiveBlock(blockId);
    }
  };

  const onFocusOut = (event) => {
    const previousBlockId = blockIdForElement(event.target);
    if (!previousBlockId) {
      return;
    }

    globalThis.setTimeout(() => {
      const nextBlockId = blockIdForElement(document.activeElement);
      if (!nextBlockId) {
        setLocalActiveBlock(null);
      }
    }, 0);
  };

  const onKeyDown = (event) => {
    if (event.key === "Escape" && blockIdForElement(event.target)) {
      setLocalActiveBlock(null);
    }
  };

  const onStorage = (event) => {
    if (event.key === PRESENCE_STORAGE_KEY) {
      refresh();
    }
  };

  const unsubscribePresenceUpdated = context.bus?.subscribe?.("presence:updated", (snapshot) => {
    refresh(snapshot?.participants || freshParticipantsFromStore(storage));
  });

  const unsubscribeHeartbeat = context.bus?.subscribe?.("presence:heartbeat", () => {
    if (localActiveBlockId) {
      patchLocalActiveBlock(storage, localUserKey, localActiveBlockId);
    }
    refresh();
  });

  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("focusout", onFocusOut, true);
  document.addEventListener("keydown", onKeyDown, true);
  globalThis.addEventListener("storage", onStorage);

  const pollTimer = globalThis.setInterval(() => refresh(), HEARTBEAT_MS);
  refresh();

  context.indicators = {
    refresh,
    destroy() {
      unsubscribePresenceUpdated?.();
      unsubscribeHeartbeat?.();
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("keydown", onKeyDown, true);
      globalThis.removeEventListener("storage", onStorage);
      globalThis.clearInterval(pollTimer);
      removeManagedIndicators();
    },
  };
}
