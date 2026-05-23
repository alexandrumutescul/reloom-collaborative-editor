export async function mountRegisteredFeatures(features, context) {
  const root = context.root;
  const featureHost = document.createElement("section");
  featureHost.className = "shell__features";
  featureHost.dataset.featureCount = String(features.length);
  root.append(featureHost);

  for (const feature of features) {
    if (!feature || typeof feature.mount !== "function") {
      continue;
    }

    const mountPoint = document.createElement("article");
    mountPoint.className = "shell__feature";
    if (feature.id) {
      mountPoint.dataset.featureId = feature.id;
    }
    featureHost.append(mountPoint);
    await feature.mount({ ...context, root: mountPoint });
  }

  return featureHost;
}
