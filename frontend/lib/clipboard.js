// Copies text to the clipboard, and says whether it could. Browsers refuse the async clipboard
// API over plain http, which is exactly how the admin pages run on a LAN, so execCommand is the
// fallback.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    // Fall through to execCommand.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const success = document.execCommand("copy");
    document.body.removeChild(textarea);
    return success;
  } catch (_) {
    return false;
  }
}
