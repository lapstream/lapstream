"use strict";

// `n` and its noun, made plural for any other count: "1 warning", "3 warnings".
const counted = (n, noun, plural = `${noun}s`) => `${n} ${n === 1 ? noun : plural}`;

module.exports = { counted };
