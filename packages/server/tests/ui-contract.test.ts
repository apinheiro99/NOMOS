import type { AddressInfo } from "node:net";
import { after } from "node:test";
import { apiContract } from "../../ui/tests/api-contract.ts";
import { createHttpApi } from "../../ui/src/api/http-api.ts";
import { createMockApi } from "../../ui/src/api/mock-api.ts";
import { migrate } from "../dist/db/migrate.js";
import { createPool } from "../dist/db/project-lock.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { createNomosServer } from "../dist/server.js";
import { createUseCases } from "../dist/use-cases.js";
import { fakeTaiga } from "./support/taiga.ts";
import { createTestDatabase, needsDatabase } from "./support/pg.ts";

// The UI's own adapter against the real server and PostgreSQL: the same promises the example data keeps.
apiContract("HttpApi", async () => {
  const db = await createTestDatabase();
  const pool = createPool(db.url);
  await migrate(pool);
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0" }), () => createNomosServer(), undefined, createUseCases(pool, fakeTaiga().source));
  after(async () => {
    http.close();
    http.closeAllConnections();
    await pool.end();
    await db.drop();
  });
  return { ...createHttpApi(`http://127.0.0.1:${(http.address() as AddressInfo).port}`), system: createMockApi().system };
}, needsDatabase);
