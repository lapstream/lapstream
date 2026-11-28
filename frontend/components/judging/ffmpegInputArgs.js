// Reading and rewriting the recording's ffmpeg input args, so a detected device can be put
// into them and the args can say which device they point at.

// Split a CLI argument string into tokens while honoring quoted segments.
const splitArgsString = (value) => {
  if (!value) return [];
  const args = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (char === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (char === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (char === " " && !inSingle && !inDouble) {
      if (current) args.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current) args.push(current);
  return args;
};

// Serialize tokens into a single argument string, quoting tokens with whitespace.
const serializeArgsString = (tokens) => {
  return (tokens || [])
    .filter((token) => token !== undefined && token !== null && token !== "")
    .map((token) => {
      const value = String(token);
      if (!/\s/.test(value) && !value.includes('"')) return value;
      return `"${value.replace(/"/g, '\\"')}"`;
    })
    .join(" ");
};

// Match a detected device id based on the current clip input args.
export const matchClipDeviceId = (inputArgs, devices) => {
  if (!inputArgs || !Array.isArray(devices) || devices.length === 0) return "";
  const tokens = splitArgsString(inputArgs);
  const inputIndex = tokens.indexOf("-i");
  const inputValue = inputIndex >= 0 && inputIndex < tokens.length - 1 ? tokens[inputIndex + 1] : "";
  if (!inputValue) return "";
  const normalized = String(inputValue).trim();
  const videoValue = normalized.startsWith("video=") ? normalized.slice(6).trim() : normalized;
  const avfoundationValue = normalized.includes(":") ? normalized.split(":")[0] : normalized;
  const match = devices.find((device) => {
    if (!device) return false;
    const label = device.label ? String(device.label) : "";
    const id = device.id ? String(device.id) : "";
    if (device.format === "avfoundation") return id && id === avfoundationValue;
    if (device.format === "v4l2") return id && id === normalized;
    if (device.format === "dshow") return (label && label === videoValue) || (id && id === videoValue);
    return (id && normalized.includes(id)) || (label && normalized.includes(label));
  });
  return match ? match.id : "";
};

// Apply a detected device's format/input to the existing ffmpeg args.
export const applyDeviceToInputArgs = (currentArgs, device) => {
  if (!device) return String(currentArgs || "").trim();
  const tokens = splitArgsString(currentArgs || "");
  const next = tokens.length ? tokens.slice() : [];
  let hasFormat = false;
  let hasInput = false;
  for (let i = 0; i < next.length; i += 1) {
    if (next[i] === "-f") {
      hasFormat = true;
      if (i + 1 < next.length) {
        next[i + 1] = device.format;
      } else {
        next.push(device.format);
      }
    }
    if (next[i] === "-i") {
      hasInput = true;
      if (i + 1 < next.length) {
        next[i + 1] = device.input;
      } else {
        next.push(device.input);
      }
    }
  }
  if (!hasFormat) {
    next.push("-f", device.format);
  }
  if (!hasInput) {
    next.push("-i", device.input);
  }
  return serializeArgsString(next);
};
