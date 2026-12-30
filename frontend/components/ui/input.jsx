// The admin's text boxes and drop-downs: a dark well in the panel. Classes
// rather than components, because the pages' inputs carry many different props and a
// wrapper would only pass them through.
const FIELD =
  "w-full min-w-0 rounded-md bg-field px-2 text-sm text-foreground placeholder:text-faint-foreground disabled:cursor-not-allowed disabled:opacity-45";

// An <input> or <select>, one line high.
export const inputClass = `h-8 ${FIELD}`;

// A <textarea>.
export const textareaClass = `py-1.5 ${FIELD}`;

// An <input type="file">: the browser's own button, drawn as a plain Button.
export const fileClass =
  "text-sm text-muted-foreground file:mr-3 file:h-8 file:cursor-pointer file:rounded-md file:bg-button file:px-3 file:text-sm file:font-medium file:text-foreground hover:file:bg-button-hover disabled:opacity-45";
