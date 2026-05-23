export const id = "presence";

const STORAGE_KEY = "reloom.presence.v1";
const HEARTBEAT_MS = 500;
const STALE_MS = 2200;
const KNOWN_USERS = new Map([
  ["alice", { displayName: "Alice", initial: "A" }],
  ["bob", { displayName: "Bob", initial: "B" }],
]);

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function colourFor(value) {
  const hue = hashString(value.toLowerCase()) % 360;
  return `hsl(${hue} 62% 45%)`;
}

function titleCase(value) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1).toLowerCase()}`)
    .join(" ");
}

function normaliseUser(value) {
  const trimmed = String(value || "").trim();
  return trimmed || "guest";
}

function createPresenceSession(context) {
  const params = new URLSearchParams(globalThis.location?.search || "");
  const rawUser = normaliseUser(params.get("user") || context.session?.name || "guest");
  const userKey = rawUser.toLowerCase();
  const known = KNOWN_USERS.get(userKey);
  const displayName = known?.displayName || titleCase(rawUser);
  const initial = known?.initial || displayName.charAt(0).toUpperCase() || "?";
  const hash = hashString(userKey).toString(36);

  return {
    sessionId: `presence-${hash}`,
    userKey,
    displayName,
    initial,
    colour: colourFor(userKey),
  };
}

function readPresenceStore(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writePresenceStore(storage, participantsById) {
  storage.setItem(STORAGE_KEY, JSON.stringify(participantsById));
}

function participantIsFresh(participant, now) {
  return Boolean(participant?.sessionId && now - Number(participant.lastSeen || 0) <= STALE_MS);
}

function sortedFreshParticipants(participantsById, now) {
  return Object.values(participantsById)
    .filter((participant) => participantIsFresh(participant, now))
    .sort((left, right) => {
      const nameCompare = left.displayName.localeCompare(right.displayName);
      return nameCompare || left.sessionId.localeCompare(right.sessionId);
    });
}

function exposePresence(sessionId, participants) {
  globalThis.__DOC_PRESENCE__ = {
    sessionId,
    participants: participants.map((participant) => ({ ...participant })),
  };
}

function ensureStylesheet() {
  if (document.querySelector('link[data-feature-css="presence"]')) {
    return;
  }

  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/src/features/presence/presence.css";
  link.dataset.featureCss = "presence";
  document.head.append(link);
}

function renderParticipants(list, participants) {
  list.textContent = "";

  for (const participant of participants) {
    const item = document.createElement("li");
    item.className = "presence__participant";
    item.dataset.testid = "participant";
    item.dataset.sessionId = participant.sessionId;

    const chip = document.createElement("span");
    chip.className = "presence__chip";
    chip.style.setProperty("--presence-colour", participant.colour);
    chip.textContent = participant.initial;
    chip.setAttribute("aria-hidden", "true");

    const name = document.createElement("span");
    name.className = "presence__name";
    name.textContent = participant.displayName;

    item.append(chip, name);
    list.append(item);
  }
}

export async function mount(context) {
  ensureStylesheet();

  const storage = globalThis.localStorage;
  const session = createPresenceSession(context);
  const root = context.root;
  const bus = context.bus;

  const region = document.createElement("section");
  region.className = "presence";
  region.dataset.testid = "presence";
  region.setAttribute("aria-label", "Document presence");

  const header = document.createElement("div");
  header.className = "presence__header";

  const title = document.createElement("h2");
  title.className = "presence__title";
  title.textContent = "Presence";

  const count = document.createElement("p");
  count.className = "presence__count";

  const list = document.createElement("ul");
  list.className = "presence__list";

  header.append(title, count);
  region.append(header, list);
  root.append(region);

  let participants = [];

  function publishSnapshot(reason) {
    const now = Date.now();
    const currentStore = readPresenceStore(storage);
    const freshParticipants = sortedFreshParticipants(currentStore, now);
    participants = freshParticipants;
    count.textContent = `${freshParticipants.length} ${freshParticipants.length === 1 ? "participant" : "participants"}`;
    renderParticipants(list, freshParticipants);
    exposePresence(session.sessionId, freshParticipants);
    bus.publish("presence:updated", {
      reason,
      sessionId: session.sessionId,
      participants: freshParticipants,
    });
  }

  function writeHeartbeat(reason = "heartbeat") {
    const now = Date.now();
    const currentStore = readPresenceStore(storage);
    const nextStore = {};

    for (const participant of Object.values(currentStore)) {
      if (participantIsFresh(participant, now) || participant.sessionId === session.sessionId) {
        nextStore[participant.sessionId] = participant;
      }
    }

    nextStore[session.sessionId] = {
      sessionId: session.sessionId,
      userKey: session.userKey,
      displayName: session.displayName,
      initial: session.initial,
      colour: session.colour,
      lastSeen: now,
    };

    writePresenceStore(storage, nextStore);
    bus.publish("presence:heartbeat", nextStore[session.sessionId]);
    publishSnapshot(reason);
  }

  function pruneStaleParticipants() {
    const now = Date.now();
    const currentStore = readPresenceStore(storage);
    const nextStore = {};
    let changed = false;

    for (const participant of Object.values(currentStore)) {
      if (participantIsFresh(participant, now)) {
        nextStore[participant.sessionId] = participant;
      } else {
        changed = true;
      }
    }

    if (changed) {
      writePresenceStore(storage, nextStore);
    }

    publishSnapshot(changed ? "prune" : "poll");
  }

  const onStorage = (event) => {
    if (event.key === STORAGE_KEY) {
      bus.publish("presence:storage", { key: event.key });
      publishSnapshot("storage");
    }
  };

  const onUnload = () => {
    const currentStore = readPresenceStore(storage);
    delete currentStore[session.sessionId];
    writePresenceStore(storage, currentStore);
  };

  globalThis.addEventListener("storage", onStorage);
  globalThis.addEventListener("pagehide", onUnload);
  globalThis.addEventListener("beforeunload", onUnload);

  writeHeartbeat("mount");
  const heartbeatTimer = globalThis.setInterval(() => writeHeartbeat(), HEARTBEAT_MS);
  const pruneTimer = globalThis.setInterval(pruneStaleParticipants, HEARTBEAT_MS);

  context.presence = {
    sessionId: session.sessionId,
    getParticipants() {
      return participants.map((participant) => ({ ...participant }));
    },
    destroy() {
      globalThis.clearInterval(heartbeatTimer);
      globalThis.clearInterval(pruneTimer);
      globalThis.removeEventListener("storage", onStorage);
      globalThis.removeEventListener("pagehide", onUnload);
      globalThis.removeEventListener("beforeunload", onUnload);
      onUnload();
    },
  };
}
