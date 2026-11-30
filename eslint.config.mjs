// Code-health lint: oversized/over-branched functions and dead code. Not a style linter.
// Core rules only, so a globally installed `eslint` can run it -- a global install cannot
// resolve plugins or `globals` from this file. That is also why `no-undef` is off.
// Rules are "error" because only errors can be baselined: eslint-suppressions.json holds the
// existing ones, so `eslint .` fails on new problems only.

const SIZE_AND_SHAPE = {
  complexity: ["error", { max: 15 }],
  "max-lines-per-function": ["error", { max: 80, skipBlankLines: true, skipComments: true }],
  "max-lines": ["error", { max: 500, skipBlankLines: true, skipComments: true }],
  "max-depth": ["error", 4],
  "max-params": ["error", 5],
  "max-nested-callbacks": ["error", 4],
};

const DEAD_CODE = {
  "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
  "no-useless-assignment": "error",
  "no-unused-private-class-members": "error",
  "no-unused-expressions": "error",
  "no-unused-labels": "error",
  "no-unreachable": "error",
  "no-constant-condition": "error",
  "no-constant-binary-expression": "error",
  "no-dupe-else-if": "error",
  "no-duplicate-case": "error",
  "no-dupe-keys": "error",
  "no-duplicate-imports": "error",
  "no-self-assign": "error",
  "no-lone-blocks": "error",
  "no-useless-catch": "error",
  "no-useless-return": "error",
  "no-useless-rename": "error",
  "no-useless-constructor": "error",
  "no-empty": ["error", { allowEmptyCatch: true }],
};

const NO_FOCUSED_TEST = {
  selector: "CallExpression[callee.object.name=/^(test|it|describe)$/][callee.property.name='only']",
  message: "A focused test silently skips the rest of the file.",
};

export default [
  {
    ignores: [
      "**/dist/**",
      "electron/staging/**",
      "e2e-build/**",
      "guide/.vitepress/cache/**",
      "voice/.venv/**",
      "frontend/public/**",
      "data/**",
      ".playwright/**",
      "**/*.min.js",
    ],
  },
  {
    files: ["**/*.{js,jsx,mjs}"],
    languageOptions: { ecmaVersion: "latest", sourceType: "module" },
    linterOptions: { reportUnusedDisableDirectives: "warn" },
    rules: { ...SIZE_AND_SHAPE, ...DEAD_CODE },
  },
  {
    files: ["frontend/**/*.{js,jsx}"],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  },
  {
    files: ["server/**/*.js", "electron/**/*.js", "e2e/**/*.js", "playwright.config.js", ".claude/**/*.js"],
    languageOptions: { sourceType: "commonjs" },
  },
  {
    // Test files are long lists of cases by design; length says nothing about them.
    files: ["server/tests/**", "electron/tests/**", "e2e/**"],
    rules: { "max-lines-per-function": "off", "max-lines": "off", "max-nested-callbacks": "off" },
  },
  {
    files: ["server/tests/**", "electron/tests/**", "frontend/tests/**", "e2e/**"],
    rules: { "no-restricted-syntax": ["error", NO_FOCUSED_TEST] },
  },
  {
    // Repeats NO_FOCUSED_TEST: a later block replaces a rule's options rather than adding to them.
    files: ["e2e/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        NO_FOCUSED_TEST,
        {
          selector: "CallExpression[callee.property.name='waitForTimeout']",
          message:
            "Wait for a condition (settle(), expect.poll, a barrier) or move page.clock; see docs/dev-notes.md, \"Writing tests\". A pause that is itself the measurement needs a disable comment saying so.",
        },
      ],
    },
  },
];
