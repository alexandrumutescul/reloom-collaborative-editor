const DEFAULT_SESSION_NAME = "guest";

function normaliseSessionName(value) {
  const trimmed = String(value || "").trim();
  return trimmed || DEFAULT_SESSION_NAME;
}

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function colourFromHash(hash) {
  const hue = hash % 360;
  const saturation = 62;
  const lightness = 45;

  const chroma = (1 - Math.abs((2 * lightness) / 100 - 1)) * (saturation / 100);
  const huePrime = hue / 60;
  const secondary = chroma * (1 - Math.abs((huePrime % 2) - 1));
  const match = lightness / 100 - chroma / 2;

  let red = 0;
  let green = 0;
  let blue = 0;

  if (huePrime >= 0 && huePrime < 1) {
    red = chroma;
    green = secondary;
  } else if (huePrime < 2) {
    red = secondary;
    green = chroma;
  } else if (huePrime < 3) {
    green = chroma;
    blue = secondary;
  } else if (huePrime < 4) {
    green = secondary;
    blue = chroma;
  } else if (huePrime < 5) {
    red = secondary;
    blue = chroma;
  } else {
    red = chroma;
    blue = secondary;
  }

  return [red, green, blue]
    .map((channel) => Math.round((channel + match) * 255).toString(16).padStart(2, "0"))
    .join("");
}

export function createSession(search = globalThis.location?.search || "") {
  const params = new URLSearchParams(search);
  const name = normaliseSessionName(params.get("session"));
  const hash = hashString(name.toLowerCase());

  return {
    id: `session-${hash.toString(36)}`,
    name,
    colour: `#${colourFromHash(hash)}`,
  };
}
