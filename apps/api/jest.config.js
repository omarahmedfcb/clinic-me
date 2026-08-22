/** @type {import('jest').Config} */
module.exports = {
  projects: [
    {
      displayName: "unit",
      rootDir: __dirname,
      testEnvironment: "node",
      transform: { "^.+\\.(ts|js)$": ["@swc/jest"] },
      // jose ships ESM-only (no CJS build, as of v6) -- node_modules is excluded from
      // transformation by default, so Jest's own CJS-based module loader chokes on its `export`
      // syntax even though plain Node handles it fine via native require(esm) interop. This isn't
      // a production concern (the compiled build never goes through Jest), just a test-tooling one.
      transformIgnorePatterns: ["node_modules/(?!(jose)/)"],
      moduleFileExtensions: ["ts", "js", "json"],
      testMatch: ["<rootDir>/src/**/*.spec.ts"],
      setupFiles: ["<rootDir>/test/setup-unit-env.ts"],
    },
    {
      displayName: "integration",
      rootDir: __dirname,
      testEnvironment: "node",
      transform: { "^.+\\.(ts|js)$": ["@swc/jest"] },
      transformIgnorePatterns: ["node_modules/(?!(jose)/)"],
      moduleFileExtensions: ["ts", "js", "json"],
      testMatch: ["<rootDir>/test/integration/**/*.integration.spec.ts"],
      setupFiles: ["<rootDir>/test/integration/setup-env.ts"],
      globalSetup: "<rootDir>/test/integration/globalSetup.ts",
    },
  ],
};
