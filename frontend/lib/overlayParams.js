export function getSearchParams() {
  if (typeof window === "undefined") return new URLSearchParams();
  return new URLSearchParams(window.location.search || "");
}

export function getBoolParam(params, key, defaultValue = true) {
  if (!params) return defaultValue;
  const value = params.get(key);
  if (value === null) return defaultValue;
  return value !== "0";
}

export function getNumberParam(params, key) {
  const value = params.get(key);
  if (value === null) return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}
