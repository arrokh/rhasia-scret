import { randomBytes } from "node:crypto";
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { loadWorkspaceEnvironment } from "./load-workspace-environment";
import { hasDockerConnectionOverride, isLocalDockerContext } from "./docker-context";

const POSTGRES_PORT = 5432;
const POSTGRES_DATABASE = "rhasia_scret_test";
const POSTGRES_USER = "rhasia_test";
const POSTGRES_PASSWORD = "rhasia_test_password";
const CONTAINER_STOP_TIMEOUT_MS = 10_000;
type TerminationSignal = "SIGINT" | "SIGTERM";
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const apiRoot = resolve(repositoryRoot, "apps/api");
const LEGACY_SCHEMA_FIXTURE_PATH = resolve(apiRoot, "db/sqitch/test-fixtures/legacy-prisma-schema.sql");

class LoopbackPostgresContainer extends GenericContainer {
  withLoopbackExposedPort(port: number): this {
    this.withExposedPorts(port);
    this.hostConfig.PortBindings = {
      ...this.hostConfig.PortBindings,
      [`${port}/tcp`]: [{ HostIp: "127.0.0.1", HostPort: "0" }],
    };
    return this;
  }
}

async function main(): Promise<number> {
  const mode = process.argv[2];
  if (mode !== "--integration" && mode !== "--test" && mode !== "--full") {
    console.error("Usage: pnpm test:integration:container|test:container|test:full:container");
    return 2;
  }
  loadWorkspaceEnvironment();
  assertLocalDockerContext();

  let container: StartedTestContainer | undefined;
  let poolerID: string | undefined;
  let activeChild: ChildProcess | undefined;
  let terminationSignal: TerminationSignal | undefined;
  let migrationImage: string | undefined;
  let migrationContainer: string | undefined;
  let adoptionMigrationContainer: string | undefined;
  let containerVolumes: string[] = [];
  const handleTermination = (signal: TerminationSignal) => {
    terminationSignal = signal;
    if (activeChild && activeChild.exitCode === null && activeChild.signalCode === null) {
      activeChild.kill(signal);
    }
  };

  process.on("SIGINT", handleTermination);
  process.on("SIGTERM", handleTermination);

  try {
    const runId = randomBytes(8).toString("hex");
    const imageTag = `rhasia-scret-api-migrate-test:${runId}`;
    migrationImage = imageTag;
    const buildExitCode = await runCommand(
      "docker",
      ["build", "--file", "apps/api/Dockerfile.migration", "--target", "migration", "--tag", imageTag, "."],
      repositoryRoot,
      process.env,
      (child) => {
        activeChild = child;
        if (terminationSignal) child.kill(terminationSignal);
      },
    );
    if (terminationSignal) return 1;
    if (buildExitCode !== 0) return buildExitCode;

    container = await new LoopbackPostgresContainer("postgres:16-alpine")
      .withEnvironment({
        POSTGRES_DB: POSTGRES_DATABASE,
        POSTGRES_USER,
        POSTGRES_PASSWORD,
      })
      .withLoopbackExposedPort(POSTGRES_PORT)
      .withLoopbackExposedPort(6432)
      .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
      .withStartupTimeout(120_000)
      .start();
    const containerID = container.getId();
    containerVolumes = inspectPostgresVolumes(containerID);
    if (terminationSignal) return 1;

    const connectionString = `postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@${container.getHost()}:${container.getMappedPort(POSTGRES_PORT)}/${POSTGRES_DATABASE}?schema=public`;
    const sqitchURL = new URL(connectionString);
    sqitchURL.hostname = "127.0.0.1";
    sqitchURL.port = String(POSTGRES_PORT);
    sqitchURL.searchParams.set("sslmode", "disable");
    poolerID = execFileSync("bash", [resolve(apiRoot, "scripts/start-test-pgbouncer.sh"), containerID], {
      encoding: "utf8",
      timeout: 120_000,
    }).trim();
    if (!/^[a-f0-9]{64}$/.test(poolerID)) throw new Error("Missing disposable PgBouncer ID");
    const environment = {
      ...process.env,
      DATABASE_URL: connectionString,
      DIRECT_URL: connectionString,
      RHSIA_GO_INTEGRATION_DATABASE_URL: connectionString,
      RHSIA_PGBOUNCER_TEST_PORT: String(container.getMappedPort(6432)),
      RHSIA_DISPOSABLE_RUN_ID: runId,
      RHSIA_DISPOSABLE_DATA_CLASSIFICATION: "synthetic",
      RHSIA_TESTCONTAINER_ID: containerID,
      RHSIA_BROWSER_E2E_CLEANUP: "",
      RHSIA_BROWSER_E2E_CLEANUP_EMAILS: "",
      COMPOSE_PROJECT_NAME: "",
      REQUIRE_DATABASE_INTEGRATION: "1",
    };

    migrationContainer = `rhasia-scret-sqitch-${runId}`;
    const migrationExitCode = await runCommand(
      "docker",
      [
        "run",
        "--rm",
        "--name",
        migrationContainer,
        "--label",
        `rhasia.scret.disposable-run-id=${runId}`,
        "--label",
        "rhasia.scret.purpose=sqitch-test",
        "--network",
        `container:${containerID}`,
        "--env",
        "DIRECT_URL",
        imageTag,
      ],
      repositoryRoot,
      { ...process.env, DIRECT_URL: sqitchURL.toString() },
      (child) => {
        activeChild = child;
        if (terminationSignal) child.kill(terminationSignal);
      },
    );
    if (terminationSignal) return 1;
    if (migrationExitCode !== 0) return migrationExitCode;
    verifySqitchRejectsUnexpectedObjects(containerID, migrationContainer, imageTag, sqitchURL.toString(), runId);
    adoptionMigrationContainer = `rhasia-scret-sqitch-adoption-${runId}`;
    verifySqitchLegacyAdoption(containerID, adoptionMigrationContainer, imageTag, sqitchURL.toString(), runId);

    const runPackage = (args: string[], cwd: string, childEnvironment = environment) =>
      runCommand(pnpmCommand(), args, cwd, childEnvironment, (child) => {
        activeChild = child;
        if (terminationSignal) child.kill(terminationSignal);
      });
    const runGo = (args: string[]) =>
      runCommand("go", args, apiRoot, environment, (child) => {
        activeChild = child;
        if (terminationSignal) child.kill(terminationSignal);
      });

    if (mode === "--integration") {
      const integrationExitCode = await runGo(["test", "-p=1", "./...", "-count=1"]);
      return integrationExitCode;
    }

    const hostedCommand = mode === "--test" ? "test:hosted" : "test:full:hosted";
    const hostedExitCode = await runPackage(["run", hostedCommand], repositoryRoot);
    return hostedExitCode;
  } finally {
    process.off("SIGINT", handleTermination);
    process.off("SIGTERM", handleTermination);
    if (activeChild && activeChild.exitCode === null && activeChild.signalCode === null) {
      activeChild.kill("SIGTERM");
    }
    const cleanupErrors: string[] = [];
    if (poolerID) {
      try {
        ensureContainerAbsent(poolerID, "PgBouncer");
      } catch {
        cleanupErrors.push("Disposable PgBouncer cleanup failed.");
      }
    }
    if (container) {
      try {
        await stopTestContainer(container, containerVolumes);
      } catch (error: unknown) {
        cleanupErrors.push(error instanceof Error ? error.message : "Disposable database cleanup failed.");
      }
    }
    for (const containerName of [migrationContainer, adoptionMigrationContainer]) {
      if (!containerName) continue;
      try {
        ensureContainerAbsent(containerName);
      } catch (error: unknown) {
        cleanupErrors.push(error instanceof Error ? error.message : "Sqitch migration container cleanup failed.");
      }
    }
    if (migrationImage) {
      try {
        removeMigrationImage(migrationImage);
      } catch (error: unknown) {
        cleanupErrors.push(error instanceof Error ? error.message : "Sqitch test image cleanup failed.");
      }
    }
    if (cleanupErrors.length > 0) throw new Error(cleanupErrors.join(" "));
  }
}

function pnpmCommand(): string {
  return process.platform === "win32" ? "pnpm.cmd" : "pnpm";
}

function runCommand(
  command: string,
  args: string[],
  cwd: string,
  environment: NodeJS.ProcessEnv,
  onStarted?: (child: ChildProcess) => void,
): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd, env: environment, stdio: "inherit" });
    onStarted?.(child);
    child.once("error", reject);
    child.once("exit", (code, signal) => resolvePromise(code ?? (signal ? 1 : 0)));
  });
}

function verifySqitchRejectsUnexpectedObjects(
  postgresContainerID: string,
  verifierContainerName: string,
  imageTag: string,
  directURL: string,
  runID: string,
): void {
  const sqlArguments = [
    "exec",
    postgresContainerID,
    "psql",
    "--no-psqlrc",
    "--set",
    "ON_ERROR_STOP=1",
    "--username",
    POSTGRES_USER,
    "--dbname",
    POSTGRES_DATABASE,
    "--command",
  ];
  const createResult = spawnSync(
    "docker",
    [
      ...sqlArguments,
      `BEGIN;
        CREATE SEQUENCE public.synthetic_sqitch_untracked_sequence;
        CREATE VIEW public.synthetic_sqitch_untracked_view AS SELECT 1 AS marker;
        CREATE FUNCTION public.synthetic_sqitch_untracked_trigger() RETURNS trigger
          LANGUAGE plpgsql AS $function$ BEGIN RETURN NEW; END; $function$;
        CREATE TRIGGER synthetic_sqitch_untracked_trigger
          BEFORE INSERT ON public.application_users
          FOR EACH ROW EXECUTE FUNCTION public.synthetic_sqitch_untracked_trigger();
        CREATE POLICY synthetic_sqitch_untracked_policy ON public.application_users USING (true);
      COMMIT;`,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  if (createResult.error || createResult.status !== 0) {
    throw new Error("Could not create synthetic Sqitch verifier objects.");
  }

  const runVerifier = () =>
    spawnSync(
      "docker",
      [
        "run",
        "--rm",
        "--name",
        verifierContainerName,
        "--label",
        `rhasia.scret.disposable-run-id=${runID}`,
        "--label",
        "rhasia.scret.purpose=sqitch-verify-guard-test",
        "--network",
        `container:${postgresContainerID}`,
        "--env",
        "DIRECT_URL",
        imageTag,
        "verify",
      ],
      {
        cwd: repositoryRoot,
        env: { ...process.env, DIRECT_URL: directURL },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

  try {
    const verification = runVerifier();
    const output = `${verification.stdout ?? ""}\n${verification.stderr ?? ""}`;
    if (
      verification.error ||
      verification.status === 0 ||
      !output.includes("Expected 340 schema objects, found 345.")
    ) {
      throw new Error("Sqitch verify did not reject synthetic untracked schema objects.");
    }
    console.info("Sqitch verify rejected synthetic untracked schema objects.");
  } finally {
    const cleanupResult = spawnSync(
      "docker",
      [
        ...sqlArguments,
        `BEGIN;
      DROP POLICY IF EXISTS synthetic_sqitch_untracked_policy ON public.application_users;
      DROP TRIGGER IF EXISTS synthetic_sqitch_untracked_trigger ON public.application_users;
      DROP FUNCTION IF EXISTS public.synthetic_sqitch_untracked_trigger();
      DROP VIEW IF EXISTS public.synthetic_sqitch_untracked_view;
      DROP SEQUENCE IF EXISTS public.synthetic_sqitch_untracked_sequence;
    COMMIT;`,
      ],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    if (cleanupResult.error || cleanupResult.status !== 0) {
      throw new Error("Could not remove synthetic Sqitch verifier objects from the disposable database.");
    }
  }

  const cleanVerification = runVerifier();
  if (cleanVerification.error || cleanVerification.status !== 0) {
    throw new Error("Sqitch verify did not pass after synthetic untracked objects were removed.");
  }
}

function verifySqitchLegacyAdoption(
  postgresContainerID: string,
  migrationContainerName: string,
  imageTag: string,
  baseDirectURL: string,
  runID: string,
): void {
  const legacyDatabase = `rhasia_scret_legacy_${runID}`;
  if (!/^rhasia_scret_legacy_[0-9a-f]{16}$/.test(legacyDatabase)) {
    throw new Error("Synthetic legacy database name is invalid.");
  }

  runPostgresSQL(postgresContainerID, POSTGRES_DATABASE, `CREATE DATABASE ${legacyDatabase};`);
  runPostgresSQL(postgresContainerID, legacyDatabase, "DROP SCHEMA public CASCADE;");
  const legacySchemaFixture = readFileSync(LEGACY_SCHEMA_FIXTURE_PATH, "utf8");
  runPostgresSQL(postgresContainerID, legacyDatabase, undefined, legacySchemaFixture, false, true);

  const initDatabase = `rhasia_scret_init_${runID}`;
  if (!/^rhasia_scret_init_[0-9a-f]{16}$/.test(initDatabase)) {
    throw new Error("Synthetic init database name is invalid.");
  }
  runPostgresSQL(postgresContainerID, POSTGRES_DATABASE, `CREATE DATABASE ${initDatabase};`);
  const initURL = new URL(baseDirectURL);
  initURL.pathname = `/${initDatabase}`;
  const initDeployment = spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "--name",
      `${migrationContainerName}-baseline`,
      "--label",
      `rhasia.scret.disposable-run-id=${runID}`,
      "--label",
      "rhasia.scret.purpose=sqitch-init-baseline-test",
      "--network",
      `container:${postgresContainerID}`,
      "--env",
      "DIRECT_URL",
      imageTag,
      "deploy",
      "--to-change",
      "init",
    ],
    {
      cwd: repositoryRoot,
      env: { ...process.env, DIRECT_URL: initURL.toString() },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (initDeployment.error || initDeployment.status !== 0) {
    throw new Error("Sqitch could not create the synthetic init-only schema.");
  }
  const freshSchema = dumpPublicSchema(postgresContainerID, initDatabase);
  const legacySchema = dumpPublicSchema(postgresContainerID, legacyDatabase);
  if (legacySchema !== freshSchema) {
    throw new Error("Synthetic Prisma-era schema does not match a fresh Sqitch init-only schema.");
  }

  const sentinelID = `legacy-sentinel-${runID}`;
  const sentinelEmail = `legacy-sentinel+${runID}@example.test`;
  runPostgresSQL(
    postgresContainerID,
    legacyDatabase,
    `INSERT INTO public.application_users (id, email, status, updated_at) VALUES ('${sentinelID}', '${sentinelEmail}', 'ACTIVE', CURRENT_TIMESTAMP);`,
  );
  const sentinelQuery = `SELECT id || '|' || email || '|' || status || '|' || count(*)::text FROM public.application_users WHERE id = '${sentinelID}' GROUP BY id, email, status;`;
  const sentinelBefore = runPostgresSQL(postgresContainerID, legacyDatabase, sentinelQuery, undefined, true);
  const userCountBefore = runPostgresSQL(
    postgresContainerID,
    legacyDatabase,
    "SELECT count(*)::text FROM public.application_users;",
    undefined,
    true,
  );
  if (sentinelBefore !== `${sentinelID}|${sentinelEmail}|ACTIVE|1` || userCountBefore !== "1") {
    throw new Error("Synthetic legacy sentinel fixture was not isolated as expected.");
  }
  const protectedDatabase = `rhasia_scret_rls_${runID}`;
  runPostgresSQL(
    postgresContainerID,
    POSTGRES_DATABASE,
    `CREATE DATABASE ${protectedDatabase} TEMPLATE ${legacyDatabase};`,
  );
  const protectedSQL = (sql: string) => runPostgresSQL(postgresContainerID, protectedDatabase, sql, undefined, true);
  protectedSQL(`
    DO $$
    DECLARE tbl record;
    BEGIN
      FOR tbl IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl.tablename);
      END LOOP;
    END $$;
  `);
  const schemaBeforeAdoption = dumpPublicSchema(postgresContainerID, legacyDatabase);

  const runMigration = (database: string, args: string[]) => {
    const adoptionURL = new URL(baseDirectURL);
    adoptionURL.pathname = `/${database}`;
    return spawnSync(
      "docker",
      [
        "run",
        "--rm",
        "--name",
        migrationContainerName,
        "--label",
        `rhasia.scret.disposable-run-id=${runID}`,
        "--label",
        "rhasia.scret.purpose=sqitch-legacy-adoption-test",
        "--network",
        `container:${postgresContainerID}`,
        "--env",
        "DIRECT_URL",
        imageTag,
        ...args,
      ],
      {
        cwd: repositoryRoot,
        env: { ...process.env, DIRECT_URL: adoptionURL.toString() },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
  };
  const registration = runMigration(legacyDatabase, ["deploy", "--log-only", "--to-change", "init"]);
  if (registration.error || registration.status !== 0) {
    throw new Error("Sqitch could not register init against the synthetic legacy schema.");
  }
  const verification = runMigration(legacyDatabase, ["verify"]);
  if (verification.error || verification.status !== 0) {
    throw new Error("Sqitch could not verify the synthetic legacy schema after log-only adoption.");
  }

  const registeredChanges = runPostgresSQL(
    postgresContainerID,
    legacyDatabase,
    "SELECT count(*)::text FROM sqitch.changes WHERE change = 'init';",
    undefined,
    true,
  );
  const sentinelAfter = runPostgresSQL(postgresContainerID, legacyDatabase, sentinelQuery, undefined, true);
  const userCountAfter = runPostgresSQL(
    postgresContainerID,
    legacyDatabase,
    "SELECT count(*)::text FROM public.application_users;",
    undefined,
    true,
  );
  const schemaAfterAdoption = dumpPublicSchema(postgresContainerID, legacyDatabase);
  if (
    registeredChanges !== "1" ||
    sentinelAfter !== sentinelBefore ||
    userCountAfter !== userCountBefore ||
    schemaAfterAdoption !== schemaBeforeAdoption ||
    schemaAfterAdoption !== freshSchema
  ) {
    throw new Error("Sqitch legacy adoption changed the application schema or synthetic sentinel data.");
  }
  const protectedSchema = dumpPublicSchema(postgresContainerID, protectedDatabase);
  const expectSuccess = (args: string[]) => {
    const result = runMigration(protectedDatabase, args);
    if (result.error || result.status !== 0) throw new Error(`Synthetic RLS adoption failed: ${args.join(" ")}`);
  };
  const rejectDrift = (table: string) => {
    protectedSQL(`ALTER TABLE public.${table} DISABLE ROW LEVEL SECURITY;`);
    const result = runMigration(protectedDatabase, ["verify"]);
    if (result.error || result.status === 0 || !/fingerprint mismatch/.test(result.stdout + result.stderr)) {
      throw new Error("Sqitch did not detect synthetic row security drift.");
    }
    protectedSQL(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
  };
  expectSuccess(["deploy", "--log-only", "--to-change", "init"]);
  expectSuccess(["verify"]);
  if (dumpPublicSchema(postgresContainerID, protectedDatabase) !== protectedSchema) {
    throw new Error("Sqitch registration changed the synthetic RLS schema.");
  }
  rejectDrift("application_users");
  expectSuccess(["deploy", "--verify"]);
  expectSuccess(["verify"]);
  rejectDrift("personal_vault_reset_email_challenges");
  rejectDrift("personal_vault_reset_email_confirmation_rate_limits");
  expectSuccess(["verify"]);
  if (
    protectedSQL(sentinelQuery) !== sentinelBefore ||
    protectedSQL("SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND rowsecurity;") !== "23"
  ) {
    throw new Error("Synthetic RLS adoption lost row security or changed the sentinel.");
  }
  verifyResetTableAccess(protectedSQL, sentinelID);
  console.info(
    "Synthetic legacy schema matched fresh Sqitch init; log-only adoption preserved schema and sentinel rows.",
  );
}

function verifyResetTableAccess(runSQL: (sql: string) => string, sentinelID: string): void {
  // Exercise the owner contract without relying on the Testcontainer superuser's RLS bypass.
  runSQL(`
    BEGIN;
    CREATE ROLE reset_owner NOLOGIN NOSUPERUSER NOBYPASSRLS;
    CREATE ROLE reset_reader NOLOGIN NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA public TO reset_owner, reset_reader;
    ALTER TABLE public.personal_vault_reset_email_challenges OWNER TO reset_owner;
    ALTER TABLE public.personal_vault_reset_email_confirmation_rate_limits OWNER TO reset_owner;
    GRANT SELECT ON public.personal_vault_reset_email_challenges,
      public.personal_vault_reset_email_confirmation_rate_limits TO reset_reader;
    SET LOCAL ROLE reset_owner;
    INSERT INTO public.personal_vault_reset_email_challenges
      (id, application_user_id, token_digest, verified_email_digest, expires_at)
      VALUES ('synthetic', '${sentinelID}', repeat('a', 32)::bytea, repeat('b', 32)::bytea, now() + interval '15 minutes');
    INSERT INTO public.personal_vault_reset_email_confirmation_rate_limits
      (bucket_kind, bucket_digest, window_started_at, expires_at, request_count)
      VALUES ('token', repeat('a', 32)::bytea, now(), now() + interval '10 minutes', 1);
    DO $$ BEGIN
      IF NOT EXISTS (SELECT FROM public.personal_vault_reset_email_challenges)
        OR NOT EXISTS (SELECT FROM public.personal_vault_reset_email_confirmation_rate_limits)
      THEN RAISE EXCEPTION 'Owner access failed'; END IF;
    END $$;
    SET LOCAL ROLE reset_reader;
    DO $$ BEGIN
      IF EXISTS (SELECT FROM public.personal_vault_reset_email_challenges)
        OR EXISTS (SELECT FROM public.personal_vault_reset_email_confirmation_rate_limits)
      THEN RAISE EXCEPTION 'Non-owner read reset data'; END IF;
    END $$;
    ROLLBACK;
  `);
}

function runPostgresSQL(
  postgresContainerID: string,
  databaseName: string,
  command: string | undefined,
  input?: string,
  tupleOutput = false,
  singleTransaction = false,
): string {
  const args = ["exec"];
  if (input !== undefined) args.push("--interactive");
  args.push(
    postgresContainerID,
    "psql",
    "--no-psqlrc",
    "--set",
    "ON_ERROR_STOP=1",
    "--username",
    POSTGRES_USER,
    "--dbname",
    databaseName,
  );
  if (tupleOutput) args.push("--tuples-only", "--no-align");
  if (singleTransaction) args.push("--single-transaction");
  if (command !== undefined) args.push("--command", command);
  const result = spawnSync("docker", args, {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
  if (result.error || result.status !== 0) {
    throw new Error("A synthetic PostgreSQL 16 Sqitch adoption check failed.");
  }
  return (result.stdout ?? "").trim();
}

function dumpPublicSchema(postgresContainerID: string, databaseName: string): string {
  const result = spawnSync(
    "docker",
    [
      "exec",
      postgresContainerID,
      "pg_dump",
      "--no-owner",
      "--no-privileges",
      "--schema-only",
      "--schema=public",
      "--exclude-table=public._prisma_migrations",
      "--username",
      POSTGRES_USER,
      "--dbname",
      databaseName,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  if (result.error || result.status !== 0) {
    throw new Error("Could not compare synthetic Sqitch adoption schema dumps.");
  }
  return (result.stdout ?? "")
    .split(/\r?\n/)
    .filter((line) => !/^\\(?:un)?restrict(?:\s|$)/.test(line))
    .join("\n")
    .trimEnd();
}

function assertLocalDockerContext(): void {
  if (hasDockerConnectionOverride(process.env)) {
    throw new Error("Root test wrappers reject Docker daemon override variables; no test database was started.");
  }
  let contexts: unknown;
  try {
    contexts = JSON.parse(execFileSync("docker", ["context", "inspect"], { encoding: "utf8" }));
  } catch {
    throw new Error("Unable to verify the local Docker context; no test database was started.");
  }
  if (!isLocalDockerContext(contexts)) {
    throw new Error("Root test wrappers require a local Docker context; no test database was started.");
  }
  const daemon = spawnSync("docker", ["info"], { encoding: "utf8", stdio: ["ignore", "ignore", "ignore"] });
  if (daemon.error || daemon.status !== 0) {
    throw new Error("The local Docker daemon is unavailable; no test database was started.");
  }
}

function inspectPostgresVolumes(containerID: string): string[] {
  const result = spawnSync("docker", ["inspect", containerID], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (result.error || result.status !== 0) {
    throw new Error("Could not record the run-owned PostgreSQL container volumes.");
  }
  try {
    const inspected = JSON.parse(result.stdout) as Array<{
      Mounts?: Array<{ Type?: string; Name?: string; Destination?: string }>;
    }>;
    if (inspected.length !== 1) throw new Error("unexpected inspection result");
    const mounts = inspected[0]?.Mounts ?? [];
    if (
      mounts.length !== 1 ||
      mounts[0]?.Type !== "volume" ||
      mounts[0].Destination !== "/var/lib/postgresql/data" ||
      !mounts[0].Name
    ) {
      throw new Error("The disposable PostgreSQL container must use one named data volume and no host mounts.");
    }
    return [mounts[0].Name];
  } catch {
    throw new Error("Could not safely inspect the run-owned PostgreSQL volumes.");
  }
}

async function stopTestContainer(container: StartedTestContainer, volumes: string[]): Promise<void> {
  const containerID = container.getId();
  let recordedVolumes = volumes;
  let volumeInspectionError: unknown;
  if (recordedVolumes.length === 0) {
    try {
      recordedVolumes = inspectPostgresVolumes(containerID);
    } catch (error: unknown) {
      volumeInspectionError = error;
    }
  }
  let stopError: unknown;
  try {
    await container.stop({ timeout: CONTAINER_STOP_TIMEOUT_MS, remove: true, removeVolumes: true });
  } catch (error: unknown) {
    stopError = error;
  }

  const containerAbsent = resourceIsAbsent("container", containerID);
  if (!containerAbsent) removeDockerResource("container", containerID);
  for (const volume of recordedVolumes) {
    if (!resourceIsAbsent("volume", volume)) removeDockerResource("volume", volume);
  }
  const remainingContainers = resourceIsAbsent("container", containerID) ? [] : [containerID];
  const remainingVolumes = recordedVolumes.filter((volume) => !resourceIsAbsent("volume", volume));
  if (volumeInspectionError || stopError || remainingContainers.length > 0 || remainingVolumes.length > 0) {
    const details = [
      volumeInspectionError ? "PostgreSQL volumes could not be recorded" : "",
      stopError ? "Testcontainers stop failed" : "",
      remainingContainers.length ? "PostgreSQL container remains" : "",
      remainingVolumes.length ? "PostgreSQL volume remains" : "",
    ].filter(Boolean);
    throw new Error(`Disposable database cleanup failed: ${details.join("; ")}.`);
  }
  console.info("Disposable PostgreSQL Testcontainer and data volumes removed and verified absent.");
}

function resourceIsAbsent(kind: "container" | "volume" | "image", identifier: string): boolean {
  const args =
    kind === "container"
      ? ["container", "inspect", identifier]
      : kind === "image"
        ? ["image", "inspect", identifier]
        : ["volume", "inspect", identifier];
  const result = spawnSync("docker", args, { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] });
  if (result.error || result.status === 0) return false;
  const message = (result.stderr ?? "").toLowerCase();
  return ["no such object", "no such container", "no such volume", "no such image"].some((marker) =>
    message.includes(marker),
  );
}

function removeDockerResource(kind: "container" | "volume", identifier: string): void {
  const args = kind === "container" ? ["rm", "--force", "--volumes", identifier] : ["volume", "rm", identifier];
  const result = spawnSync("docker", args, { encoding: "utf8", stdio: ["ignore", "ignore", "ignore"] });
  if (result.error || result.status !== 0) {
    console.error(`Could not remove the run-owned PostgreSQL ${kind}; cleanup will be reported as failed.`);
  }
}

function ensureContainerAbsent(identifier: string, label = "Sqitch migration"): void {
  if (resourceIsAbsent("container", identifier)) return;
  removeDockerResource("container", identifier);
  if (!resourceIsAbsent("container", identifier)) {
    throw new Error(`Run-owned ${label} container remains after cleanup.`);
  }
  console.info(`Run-owned ${label} container removed and verified absent.`);
}

function removeMigrationImage(image: string): void {
  if (resourceIsAbsent("image", image)) return;
  const result = spawnSync("docker", ["image", "rm", image], {
    encoding: "utf8",
    stdio: ["ignore", "ignore", "ignore"],
  });
  if (result.error || result.status !== 0) throw new Error("Could not remove the run-owned Sqitch test image.");
  if (!resourceIsAbsent("image", image)) throw new Error("Run-owned Sqitch test image remains after cleanup.");
  console.info("Run-owned Sqitch test image removed and verified absent.");
}

main()
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
