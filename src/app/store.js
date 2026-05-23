const STORAGE_KEY = "reloom.document";

export function createSeedDocument() {
  return {
    title: "reLoom Runtime Document",
    version: 1,
    blocks: {
      "seed-1": {
        id: "seed-1",
        type: "heading",
        data: { level: 1, text: "Welcome to reLoom" },
      },
      "seed-2": {
        id: "seed-2",
        type: "paragraph",
        data: { text: "This deterministic seed appears only for a new browser profile." },
      },
      "seed-3": {
        id: "seed-3",
        type: "checklist",
        data: { items: ["Build", "Serve", "Mount"] },
      },
      "seed-4": {
        id: "seed-4",
        type: "note",
        data: { tone: "info", text: "Feature manifests are regenerated during build." },
      },
      "seed-5": {
        id: "seed-5",
        type: "footer",
        data: { text: "Ready for collaborative sessions." },
      },
    },
  };
}

function safeParseDocument(raw) {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && typeof parsed.title === "string") {
      return parsed;
    }
  } catch {
    return null;
  }

  return null;
}

export function createDocumentStore(storage = globalThis.localStorage) {
  let documentState = safeParseDocument(storage.getItem(STORAGE_KEY));

  if (!documentState) {
    documentState = createSeedDocument();
    storage.setItem(STORAGE_KEY, JSON.stringify(documentState));
  }

  return {
    key: STORAGE_KEY,
    getState() {
      return documentState;
    },
    setState(nextState) {
      documentState = nextState;
      storage.setItem(STORAGE_KEY, JSON.stringify(documentState));
      return documentState;
    },
  };
}
