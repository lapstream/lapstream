// An error the API answers with this status and code.
const refusal = (message, status, code) => Object.assign(new Error(message), { status, code });

// `name`, or else with the first number after it that isn't `isTaken`, "Hall eight (2)", in place of one it ends in.
function freeName(name, isTaken) {
  if (!isTaken(name)) return name;
  const base = name.replace(/ \(\d+\)$/, "");
  let number = 2;
  while (isTaken(`${base} (${number})`)) number += 1;
  return `${base} (${number})`;
}

// What is saved by name for any event to use, a row of `table` each: formats and tracks. Names are
// unique ignoring case, as each table's `name` column is. `what` is one of them in words, for the refusals.
function createNamedTable({ run, get }, table, what) {
  // `name` trimmed, and the row that has it already, if any.
  function wanted(name) {
    const trimmed = typeof name === "string" ? name.trim() : "";
    if (!trimmed) throw refusal(`A ${what} needs a name.`, 400, "BAD_VALUE");
    return { trimmed, taken: get(`SELECT id FROM ${table} WHERE name = @trimmed`, { trimmed }) };
  }

  const duplicate = (name) => refusal(`There's already a ${what} called ${name}.`, 400, "DUPLICATE");

  // Throws the 404 unless a write changed a row.
  function changing({ changes }) {
    if (!changes) throw refusal(`That ${what} doesn't exist.`, 404, "NOT_FOUND");
  }

  // Saves `columns` under `name` and returns the id. A taken name is refused, unless `replace` says to
  // overwrite that one, which keeps its id.
  function save(name, columns, { replace = false } = {}) {
    const { trimmed, taken } = wanted(name);
    if (taken && !replace) throw duplicate(trimmed);
    const values = { name: trimmed, ...columns };
    const keys = Object.keys(values);
    if (taken) {
      run(`UPDATE ${table} SET ${keys.map((key) => `${key} = @${key}`).join(", ")} WHERE id = @id`, { id: taken.id, ...values });
      return taken.id;
    }
    return Number(run(`INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map((key) => `@${key}`).join(", ")})`, values).lastInsertRowid);
  }

  function rename(id, name) {
    const { trimmed, taken } = wanted(name);
    if (taken && taken.id !== id) throw duplicate(trimmed);
    changing(run(`UPDATE ${table} SET name = @trimmed WHERE id = @id`, { id, trimmed }));
  }

  const remove = (id) => changing(run(`DELETE FROM ${table} WHERE id = @id`, { id }));

  return { save, rename, remove };
}

module.exports = { createNamedTable, freeName, refusal };
