import { features } from "/src/features.generated.js";
import { createBus } from "./bus.js";
import { mountRegisteredFeatures } from "./registry.js";
import { createSession } from "./session.js";
import { createDocumentStore } from "./store.js";

function renderShell(root, context) {
  root.textContent = "";

  const shell = document.createElement("section");
  shell.className = "shell";

  const header = document.createElement("header");
  header.className = "shell__header";

  const titleGroup = document.createElement("div");
  const title = document.createElement("h1");
  title.className = "shell__title";
  title.textContent = context.document.title;
  const meta = document.createElement("p");
  meta.className = "shell__meta";
  meta.textContent = `Version ${context.document.version}`;
  titleGroup.append(title, meta);

  const session = document.createElement("div");
  session.className = "shell__session";
  session.style.setProperty("--session-colour", context.session.colour);
  session.innerHTML = `<span class="shell__swatch" aria-hidden="true"></span><span></span>`;
  session.querySelector("span:last-child").textContent = context.session.name;

  header.append(titleGroup, session);
  shell.append(header);
  root.append(shell);

  return shell;
}

async function mountApp() {
  document.body.dataset.ready = "false";

  const root = document.getElementById("app");
  if (!root) {
    throw new Error("Missing #app root");
  }

  const store = createDocumentStore();
  const bus = createBus();
  const session = createSession();
  const documentState = store.getState();

  const context = {
    root,
    store,
    bus,
    session,
    document: documentState,
    features,
  };

  globalThis.__APP_CONTEXT__ = context;
  globalThis.__DOC_STATE__ = documentState;

  const shell = renderShell(root, context);
  await mountRegisteredFeatures(features, { ...context, root: shell });

  const unsubscribe = bus.subscribe("shell:ping", () => undefined);
  context.unsubscribeReadyProbe = unsubscribe;
  bus.publish("shell:ready", context);

  document.body.dataset.ready = "true";
}

mountApp().catch((error) => {
  console.error(error);
  document.body.dataset.ready = "error";
});
