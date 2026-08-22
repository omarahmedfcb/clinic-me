/** @type {import('jest').Config} */
module.exports = {
  projects: [
    {
      displayName: "unit",
      rootDir: __dirname,
      testEnvironment: "node",
      transform: { "^.+\\.ts$": ["@swc/jest"] },
      moduleFileExtensions: ["ts", "js", "json"],
      testMatch: ["<rootDir>/src/**/*.spec.ts"],
    },
    {
      displayName: "integration",
      rootDir: __dirname,
      testEnvironment: "node",
      transform: { "^.+\\.ts$": ["@swc/jest"] },
      moduleFileExtensions: ["ts", "js", "json"],
      testMatch: ["<rootDir>/test/integration/**/*.integration.spec.ts"],
      setupFiles: ["<rootDir>/test/integration/setup-env.ts"],
      globalSetup: "<rootDir>/test/integration/globalSetup.ts",
    },
  ],
};
