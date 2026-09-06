// @swc/jest does not read tsconfig.json's experimentalDecorators/emitDecoratorMetadata the way
// tsc does -- without this, it errors on any file using Nest decorators (@Injectable(), etc.)
// with a bare "Expression expected" syntax error, since decorator syntax is opt-in at the parser
// level. `legacyDecorator`/`decoratorMetadata` here are swc's names for the same two tsconfig
// options, kept in sync with tsconfig.json's compilerOptions on purpose.
const swcJestConfig = {
  jsc: {
    parser: { syntax: "typescript", decorators: true },
    transform: { legacyDecorator: true, decoratorMetadata: true },
  },
};

// The web app's components live in .tsx and are compiled by Vite, not by this project -- but a
// handful of specs under test/unit assert things about them (see web-*.spec.ts). Those have all
// been source-level string checks until now, because Jest here could not load a .tsx file at all.
// This transform lets one of them RENDER instead, through react-dom/server, which needs no DOM and
// no new dependency: `web-password-toggle.spec.ts` proves the login field's show/hide control from
// its markup rather than from a grep for the component's name.
const swcJestTsxConfig = {
  jsc: {
    parser: { syntax: "typescript", tsx: true, decorators: true },
    transform: { legacyDecorator: true, decoratorMetadata: true, react: { runtime: "automatic" } },
  },
};

/** @type {import('jest').Config} */
module.exports = {
  projects: [
    {
      displayName: "unit",
      rootDir: __dirname,
      testEnvironment: "node",
      transform: {
        "^.+\\.tsx$": ["@swc/jest", swcJestTsxConfig],
        "^.+\\.(ts|js)$": ["@swc/jest", swcJestConfig],
      },
      // jose ships ESM-only (no CJS build, as of v6) -- node_modules is excluded from
      // transformation by default, so Jest's own CJS-based module loader chokes on its `export`
      // syntax even though plain Node handles it fine via native require(esm) interop. This isn't
      // a production concern (the compiled build never goes through Jest), just a test-tooling one.
      transformIgnorePatterns: ["node_modules/(?!(jose)/)"],
      moduleFileExtensions: ["ts", "tsx", "js", "json"],
      // **Two Reacts live in this repo**, and a spec that renders a web component has to pick the
      // right one. `apps/web/node_modules` holds React 18.3.1, which is what the app ships;
      // `apps/api/node_modules` holds 19.2.8, pulled in transitively. Without this mapping the
      // component resolves `react` from the web tree while the spec's `react-dom/server` resolves
      // from the api tree, the hook dispatcher is null, and `useId()` throws with a message about
      // invalid hook calls that says nothing about two copies.
      //
      // Pointing both at the web tree is also the correct answer rather than merely a working one:
      // testing a React 18 component against React 19's renderer would be testing something the
      // application never runs.
      moduleNameMapper: {
        "^react$": "<rootDir>/../web/node_modules/react",
        "^react/jsx-runtime$": "<rootDir>/../web/node_modules/react/jsx-runtime",
        "^react-dom/server$": "<rootDir>/../web/node_modules/react-dom/server",
      },
      // `test/unit` holds specs that are not about a single source file -- repo-wide conventions
      // that need a guardrail but have no ESLint rule available (see PHASE-1.md on TypeScript 7).
      testMatch: ["<rootDir>/src/**/*.spec.ts", "<rootDir>/test/unit/**/*.spec.ts"],
      setupFiles: ["<rootDir>/test/setup-unit-env.ts"],
    },
    {
      displayName: "integration",
      rootDir: __dirname,
      testEnvironment: "node",
      transform: {
        "^.+\\.tsx$": ["@swc/jest", swcJestTsxConfig],
        "^.+\\.(ts|js)$": ["@swc/jest", swcJestConfig],
      },
      transformIgnorePatterns: ["node_modules/(?!(jose)/)"],
      moduleFileExtensions: ["ts", "tsx", "js", "json"],
      testMatch: ["<rootDir>/test/integration/**/*.integration.spec.ts"],
      setupFiles: ["<rootDir>/test/integration/setup-env.ts"],
      globalSetup: "<rootDir>/test/integration/globalSetup.ts",
    },
  ],
};
