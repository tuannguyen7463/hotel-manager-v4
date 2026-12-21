/** Cấu hình Jest: kiểm thử đơn vị (tests/unit) và tích hợp với CSDL MySQL thật (tests/integration) */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  roots: ["<rootDir>/tests"],
  setupFiles: ["<rootDir>/tests/setup-env.ts"],
  globalSetup: "<rootDir>/tests/global-setup.ts",
  moduleNameMapper: {
    "^config/(.*)$": "<rootDir>/src/config/$1",
    "^controllers/(.*)$": "<rootDir>/src/controllers/$1",
    "^services/(.*)$": "<rootDir>/src/services/$1",
    "^utils/(.*)$": "<rootDir>/src/utils/$1",
    "^validation/(.*)$": "<rootDir>/src/validation/$1",
    "^routes/(.*)$": "<rootDir>/src/routes/$1",
  },
  transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: { esModuleInterop: true, target: "es2019", module: "commonjs", skipLibCheck: true, sourceMap: true } , diagnostics: { warnOnly: false } }] },
  collectCoverageFrom: ["src/services/**/*.ts", "src/utils/**/*.ts", "src/middleware/**/*.ts", "src/validation/**/*.ts"],
  coverageReporters: ["text", "text-summary", "html", "json-summary"],
  testTimeout: 30000,
  maxWorkers: 1,
};
