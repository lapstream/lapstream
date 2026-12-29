// `value`, the recording's ffmpeg input args as typed, as the arguments ffmpeg is run with: split at spaces,
// except within quotes. Shared, so that what the server checks is what the page shows and ffmpeg gets.
export function splitArgs(value) {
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
}
