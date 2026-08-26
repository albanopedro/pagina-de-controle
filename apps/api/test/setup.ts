import { loadRootEnv } from "@sld/contracts/node";

loadRootEnv();

// Precisa acontecer antes de qualquer módulo ler o ambiente.
const testUrl = process.env["TEST_API_DATABASE_URL"] ?? process.env["TEST_DATABASE_URL"];
if (testUrl) process.env["DATABASE_URL"] = testUrl;
