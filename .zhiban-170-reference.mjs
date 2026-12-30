import {createRequire} from "node:module";const require=createRequire(import.meta.url);

// scripts/zhiban-deploy/build-openmaic-170-reference.ts
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { join as join2, resolve as resolve2 } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { Pool } from "pg";

// scripts/zhiban-local/pg-version.ts
import { createHash } from "node:crypto";
import { isAbsolute, normalize } from "node:path";
var localPgMajor = process.env.ZHIBAN_LOCAL_PG_PROFILE === void 0 ? 16 : process.env.ZHIBAN_LOCAL_PG_PROFILE === "PG18_V1" ? 18 : (() => {
  throw Error("Unsupported PostgreSQL profile");
})();
var pg18Lineage = process.env.ZHIBAN_PG18_LINEAGE ?? "PG18_FRESH_V1";
if (!["PG18_FRESH_V1", "PG16_IMPORTED_V1"].includes(pg18Lineage))
  throw Error("Unsupported PG18 source lineage");
var localPgBin = localPgMajor === 16 ? "/usr/lib/postgresql/16/bin" : process.env.ZHIBAN_PG18_BIN || "/usr/lib/postgresql/18/bin";
if (!isAbsolute(localPgBin) || normalize(localPgBin) !== localPgBin)
  throw Error("Absolute versioned PG binary directory required");
var hashPgInput = (b) => createHash("sha256").update(b).digest("hex");
function versionedContentPath(path) {
  return localPgMajor === 18 && pg18Lineage === "PG18_FRESH_V1" && /^docs\/v2\/candidates\/(?:m5-png|p4-interactive|p4-attempt-runtime|p4-joint-classroom)\/[^/]+\.sql$/.test(
    path
  ) ? "docs/v2/candidates/pg18-provider-v1/" + path.split("/").at(-1).replace(".sql", ".pg18.sql") : path;
}

// lib/zhiban/infrastructure/openmaic/validation.ts
import { createHash as createHash2, randomBytes } from "node:crypto";
var BridgeError = class extends Error {
  constructor() {
    super("Bridge request rejected");
    this.name = "BridgeError";
  }
};
function check(value) {
  if (!value) throw new BridgeError();
}
function opaque(value) {
  check(
    typeof value === "string" && Buffer.byteLength(value) >= 1 && Buffer.byteLength(value) <= 256 && !/[\x00-\x1f\x7f-\x9f]/.test(value)
  );
  return value;
}
function hash(bytes) {
  return createHash2("sha256").update(bytes).digest("hex");
}

// lib/zhiban/infrastructure/openmaic/catalog.ts
var official130 = Object.freeze({
  sha: "c0f296aa36096ec3d1e1e2b94a7a48e20075e0a1",
  storage: "0.38.1",
  dsl: "0.12.0",
  renderer: "0.2.0"
});
var official141 = Object.freeze({
  sha: "5c3531cef7f8c8e61a0cacf261a410b3e1f44f3b",
  storage: "0.39.3",
  dsl: "0.13.0",
  renderer: "0.2.0"
});
var official150 = Object.freeze({
  sha: "98a57ebedc3e311e669de17366adb1c20129b7cc",
  storage: "0.39.4",
  dsl: "0.13.0",
  renderer: "0.2.4"
});
var official160 = Object.freeze({
  sha: "acdcf4e0094d4143687c0100ff52224b4c959274",
  storage: "0.39.5",
  dsl: "0.13.0",
  renderer: "0.2.5"
});
var official = Object.freeze({
  sha: "a9f1023e2680259401fa2202938f0e43353941ea",
  storage: "0.39.8",
  dsl: "0.14.0",
  renderer: "0.2.8"
});
async function catalogFingerprint(client, schema) {
  const result = await client.query(
    `SELECT jsonb_build_object(
    'columns',(SELECT coalesce(jsonb_agg(x ORDER BY x.table_name,x.position),'[]') FROM (SELECT c.relname AS table_name,a.attname AS name,a.attnum AS position,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS required,pg_get_expr(d.adbin,d.adrelid) AS initial,a.attacl::text AS acl FROM pg_attribute AS a JOIN pg_class AS c ON c.oid=a.attrelid JOIN pg_namespace AS n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef AS d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE n.nspname=$1 AND c.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped) AS x),
    'constraints',(SELECT coalesce(jsonb_agg(x ORDER BY x.table_name,x.name),'[]') FROM (SELECT c.relname AS table_name,k.conname AS name,pg_get_constraintdef(k.oid) AS definition FROM pg_constraint AS k JOIN pg_class AS c ON c.oid=k.conrelid JOIN pg_namespace AS n ON n.oid=c.relnamespace WHERE n.nspname=$1) AS x),
    'functions',(SELECT coalesce(jsonb_agg(x ORDER BY x.name,x.args),'[]') FROM (SELECT p.proname AS name,pg_get_function_identity_arguments(p.oid) AS args,pg_get_functiondef(p.oid) AS definition,p.proacl::text AS acl FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid=p.pronamespace WHERE n.nspname=$1 OR ($1='zhiban_bridge' AND n.nspname='zhiban_identity' AND p.proname='bridge_identity_context')) AS x),
    'indexes',(SELECT coalesce(jsonb_agg(x ORDER BY x.name),'[]') FROM (SELECT c.relname AS name,pg_get_indexdef(i.indexrelid) AS definition FROM pg_index AS i JOIN pg_class AS c ON c.oid=i.indexrelid JOIN pg_namespace AS n ON n.oid=c.relnamespace WHERE n.nspname=$1) AS x),
    'triggers',(SELECT coalesce(jsonb_agg(x ORDER BY x.table_name,x.name),'[]') FROM (SELECT c.relname AS table_name,t.tgname AS name,pg_get_triggerdef(t.oid) AS definition,t.tgenabled AS enabled FROM pg_trigger AS t JOIN pg_class AS c ON c.oid=t.tgrelid JOIN pg_namespace AS n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND NOT t.tgisinternal) AS x),
    'policies',(SELECT coalesce(jsonb_agg(x ORDER BY x.table_name,x.name),'[]') FROM (SELECT c.relname AS table_name,p.polname AS name,p.polcmd AS command,p.polpermissive AS permissive,(SELECT jsonb_agg(pg_get_userbyid(r.role_id) ORDER BY pg_get_userbyid(r.role_id)) FROM unnest(p.polroles) AS r(role_id)) AS roles,pg_get_expr(p.polqual,p.polrelid) AS predicate,pg_get_expr(p.polwithcheck,p.polrelid) AS checking FROM pg_policy AS p JOIN pg_class AS c ON c.oid=p.polrelid JOIN pg_namespace AS n ON n.oid=c.relnamespace WHERE n.nspname=$1 OR ($1='zhiban_bridge' AND n.nspname='zhiban_identity' AND p.polname IN ('memberships_bridge_owner_lock','grants_bridge_owner_lock'))) AS x),
    'tables',(SELECT coalesce(jsonb_agg(x ORDER BY x.name),'[]') FROM (SELECT c.relname AS name,c.relrowsecurity AS rls,c.relforcerowsecurity AS force,c.relacl::text AS acl,pg_get_userbyid(c.relowner) AS owner FROM pg_class AS c JOIN pg_namespace AS n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relkind IN ('r','p')) AS x))::text AS catalog`,
    [schema]
  );
  check(result.rows.length === 1 && typeof result.rows[0].catalog === "string");
  return hash(result.rows[0].catalog);
}

// scripts/zhiban-deploy/pg18-catalog.ts
async function businessPg18Catalog(c) {
  const identity = (await c.query(
    "SELECT current_setting('server_version_num')::int AS version,current_database() AS db"
  )).rows[0];
  if (identity.version < 18e4 || identity.version >= 19e4)
    throw Error("PG18 catalog endpoint required");
  await c.query("SELECT set_config('search_path','pg_catalog',false)");
  const schemas2 = (await c.query(
    "SELECT nspname,pg_get_userbyid(nspowner) AS owner,nspacl::text AS acl FROM pg_namespace WHERE nspname!~'^pg_' AND nspname<>'information_schema' ORDER BY nspname"
  )).rows;
  const catalogs = {};
  for (const row of schemas2)
    catalogs[row.nspname] = await catalogFingerprint(c, row.nspname);
  const roles = (await c.query(
    "SELECT rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls,rolconnlimit,rolconfig FROM pg_roles WHERE rolname LIKE 'zhiban_%' AND rolname<>'zhiban_lesson_runtime' ORDER BY rolname"
  )).rows;
  const edges = (await c.query(
    "SELECT a.rolname AS role,b.rolname AS member,g.rolname AS grantor,m.admin_option,m.inherit_option,m.set_option FROM pg_auth_members m JOIN pg_roles a ON a.oid=m.roleid JOIN pg_roles b ON b.oid=m.member JOIN pg_roles g ON g.oid=m.grantor WHERE a.rolname LIKE 'zhiban_%' OR b.rolname LIKE 'zhiban_%' ORDER BY a.rolname,b.rolname,g.rolname"
  )).rows;
  const defaults = (await c.query(
    "SELECT pg_get_userbyid(defaclrole) AS owner,coalesce(n.nspname,'') AS schema,defaclobjtype,defaclacl::text FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace ORDER BY owner,schema,defaclobjtype"
  )).rows;
  const db = (await c.query(
    "SELECT pg_get_userbyid(datdba) AS owner,datacl::text AS acl FROM pg_database WHERE datname=current_database()"
  )).rows[0];
  const maintain = (await c.query(
    "SELECT r.rolname,n.nspname,c.relname FROM pg_roles r CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE r.rolname IN ('zhiban_auth_runtime','zhiban_runtime','zhiban_control_runtime','zhiban_bridge_runtime','zhiban_academic_runtime','zhiban_autograde_worker') AND n.nspname!~'^pg_' AND c.relkind IN ('r','p','m') AND has_table_privilege(r.oid,c.oid,'MAINTAIN')"
  )).rows;
  if (maintain.length) throw Error("PG18 restricted runtime MAINTAIN privilege rejected");
  const facts = { schemas: schemas2, catalogs, roles, edges, defaults, db };
  return { facts, fingerprint: hashPgInput(JSON.stringify(facts)) };
}

// scripts/zhiban-local/config.ts
import { createHash as createHash3 } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
var directory = join(homedir(), ".local/share/zhiban-m1");
var digest = (value) => createHash3("sha256").update(value).digest("hex");

// scripts/zhiban-local/content-profile.ts
var schemas = [
  "zhiban_identity",
  "zhiban_bridge",
  "zhiban_academic",
  "zhiban_learning",
  "zhiban_assessment",
  "zhiban_content"
];
async function contentProfile(client, enabled = true) {
  await client.query("SELECT set_config('search_path','pg_catalog',false)");
  const selected = schemas.filter((s) => enabled || s !== "zhiban_content");
  const fingerprints = {};
  for (const schema of selected)
    fingerprints[schema] = await catalogFingerprint(client, schema);
  const extra = (await client.query(
    `SELECT jsonb_build_object(
    'schemas',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.name) FROM (SELECT nspname AS name,pg_get_userbyid(nspowner) AS owner,nspacl::text AS acl FROM pg_namespace WHERE nspname=ANY($1)) x),
    'functionOwners',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.schema,x.name,x.args) FROM (SELECT n.nspname AS schema,p.proname AS name,pg_get_function_identity_arguments(p.oid) AS args,pg_get_userbyid(p.proowner) AS owner FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=ANY($1)) x),
    'roles',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.rolname) FROM (SELECT rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls FROM pg_roles WHERE rolname IN ('zhiban_identity_owner','zhiban_migrator','zhiban_runtime','zhiban_auth_runtime','zhiban_control_runtime','zhiban_bridge_runtime','zhiban_academic_runtime')) x),
    'edges',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.member,x.granted),'[]') FROM (SELECT member.rolname AS member,granted.rolname AS granted,m.admin_option,m.inherit_option,m.set_option FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member JOIN pg_roles granted ON granted.oid=m.roleid WHERE member.rolname IN ('zhiban_identity_owner','zhiban_migrator','zhiban_runtime','zhiban_auth_runtime','zhiban_control_runtime','zhiban_bridge_runtime','zhiban_academic_runtime') OR granted.rolname IN ('zhiban_identity_owner','zhiban_migrator','zhiban_runtime','zhiban_auth_runtime','zhiban_control_runtime','zhiban_bridge_runtime','zhiban_academic_runtime')) x),
    'defaults',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.schema,x.kind),'[]') FROM (SELECT coalesce(n.nspname,'') AS schema,d.defaclobjtype AS kind,d.defaclacl::text AS acl FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE d.defaclrole=(SELECT oid FROM pg_roles WHERE rolname='zhiban_identity_owner')) x)
  ) AS facts`,
    [selected]
  )).rows[0].facts;
  return { fingerprints, extra, fingerprint: digest(JSON.stringify({ fingerprints, extra })) };
}

// scripts/zhiban-local/joint-classroom-receipt.ts
import { createHash as createHash4 } from "node:crypto";
var hash2 = (value) => createHash4("sha256").update(value).digest("hex");
async function jointClassroomProfile(client) {
  const catalog = await catalogFingerprint(
    client,
    "zhiban_classroom"
  );
  const extra = (await client.query(
    `SELECT jsonb_build_object('schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_classroom'), 'functionOwners',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_classroom')) AS facts`
  )).rows[0].facts;
  return hash2(JSON.stringify({ catalog, extra }));
}

// lib/zhiban/infrastructure/teaching/postgres/relationships.ts
import { createHash as createHash5 } from "node:crypto";
async function teacherRelationshipPublicProfile(client) {
  const previous = (await client.query("SELECT current_setting('search_path') AS path")).rows[0].path;
  await client.query("SELECT set_config('search_path','pg_catalog',false)");
  try {
    const helper = (await client.query(`SELECT pg_get_functiondef(p.oid) AS definition,pg_get_userbyid(p.proowner) AS owner,
    (SELECT jsonb_agg(jsonb_build_object('role',coalesce(r.rolname,'PUBLIC'),'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY coalesce(r.rolname,'PUBLIC'),a.privilege_type) FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a LEFT JOIN pg_roles r ON r.oid=a.grantee) AS acl
    FROM pg_proc p WHERE p.oid IN(to_regprocedure('zhiban_teaching.identity_teacher_relationship(uuid,uuid,text,uuid)'),to_regprocedure('zhiban_teaching.identity_course_responsibility(uuid,uuid,uuid)')) ORDER BY p.proname`)).rows;
    const policies = (await client.query(
      `SELECT tablename,policyname,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='zhiban_academic' AND policyname LIKE 'teacher_relationship_owner_%' ORDER BY tablename,policyname`
    )).rows;
    if (helper.length !== 2 || policies.length !== 6)
      throw Error("Teacher relationship profile rejected");
    return createHash5("sha256").update(JSON.stringify({ helper, policies })).digest("hex");
  } finally {
    await client.query("SELECT set_config('search_path',$1,false)", [previous]);
  }
}

// lib/zhiban/infrastructure/openmaic/schema-state.ts
import { ASSET_PG_MIGRATIONS } from "@openmaic/storage/asset/pg";
import { DOCUMENT_PG_MIGRATIONS } from "@openmaic/storage/document/pg";
import {
  schemaMigrationChecksum
} from "@openmaic/storage/pg-migrations";
var documentSchemaSets = [ASSET_PG_MIGRATIONS, DOCUMENT_PG_MIGRATIONS];
async function expectedSchemaState(sets = documentSchemaSets) {
  const rows = await Promise.all(
    sets.flatMap(
      (set) => set.migrations.map(async (migration) => ({
        store: set.store,
        version: migration.version,
        name: migration.name,
        checksum: await schemaMigrationChecksum(migration)
      }))
    )
  );
  return rows.sort((a, b) => a.store.localeCompare(b.store) || a.version - b.version);
}
async function verifyNativeSchemaState(queryable, sets = documentSchemaSets) {
  const rows = (await queryable.query(
    "SELECT store,version,name,checksum FROM public.openmaic_schema_migrations ORDER BY store,version"
  )).rows;
  if (JSON.stringify(rows) !== JSON.stringify(await expectedSchemaState(sets)))
    throw Error("Native schema ledger rejected");
}

// lib/zhiban/infrastructure/openmaic/provision.ts
import { ensureAssetSchema } from "@openmaic/storage/asset/pg";
import { ensureDocumentSchema } from "@openmaic/storage/document/pg";

// lib/zhiban/infrastructure/openmaic/document-ownership.ts
var documentOwnership = Object.freeze({
  table: "public.zhiban_document_ownership",
  claimOnCreate: true
});
var ownershipSchema = `
CREATE TABLE IF NOT EXISTS public.zhiban_document_ownership (
  stage_id text PRIMARY KEY REFERENCES public.document_stages(id) ON DELETE CASCADE,
  owner_id text NOT NULL CHECK (octet_length(owner_id) BETWEEN 1 AND 256),
  lock_anchor boolean NOT NULL DEFAULT false
);
DO $ownership_backfill$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.document_stages'::regclass
             AND attname='owner_id' AND NOT attisdropped) THEN
    INSERT INTO public.zhiban_document_ownership(stage_id,owner_id)
      SELECT id,owner_id FROM public.document_stages WHERE owner_id IS NOT NULL
      ON CONFLICT(stage_id) DO NOTHING;
    IF EXISTS (SELECT 1 FROM public.document_stages s
      LEFT JOIN public.zhiban_document_ownership o ON o.stage_id=s.id
      WHERE o.owner_id IS NULL OR (s.owner_id IS NOT NULL AND o.owner_id<>s.owner_id)) THEN
      RAISE EXCEPTION 'Native ownership backfill rejected';
    END IF;
  ELSIF EXISTS(SELECT 1 FROM public.document_stages s
      LEFT JOIN public.zhiban_document_ownership o ON o.stage_id=s.id WHERE o.stage_id IS NULL) THEN
    RAISE EXCEPTION 'Unowned Native documents rejected';
  END IF;
END $ownership_backfill$;
REVOKE ALL ON public.zhiban_document_ownership FROM PUBLIC,zhiban_openmaic_runtime;
GRANT SELECT,INSERT ON public.zhiban_document_ownership TO zhiban_openmaic_runtime;
-- PostgreSQL FOR SHARE requires one UPDATE column. Grant only this inert
-- lock column; owner_id and stage_id remain immutable to the runtime role.
GRANT UPDATE(lock_anchor) ON public.zhiban_document_ownership TO zhiban_openmaic_runtime;
`;

// lib/zhiban/infrastructure/openmaic/provision.ts
async function provisionNative(pool, expectedDatabase, approvalRef) {
  opaque(approvalRef);
  opaque(expectedDatabase);
  const client = await pool.connect().catch(() => {
    throw new BridgeError();
  });
  try {
    const locked = await client.query("SELECT pg_try_advisory_lock(12061017) AS locked");
    check(locked.rows[0]?.locked === true);
    const identity = await client.query("SELECT session_user,current_database() AS db");
    check(
      identity.rows[0]?.session_user === "zhiban_openmaic_migrator" && identity.rows[0]?.db === expectedDatabase
    );
    const count = await client.query(
      "SELECT count(*)::integer AS n FROM pg_class AS c JOIN pg_namespace AS n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')"
    );
    check(count.rows[0]?.n === 0);
    await client.query("SET ROLE zhiban_openmaic_owner");
    await client.query("SET search_path=public,pg_catalog,pg_temp");
    await client.query("SET statement_timeout='15s'");
    await client.query("SET lock_timeout='5s'");
    const queryable = {
      query: async (sql, params) => ({
        rows: (await client.query(sql, params)).rows
      })
    };
    await ensureAssetSchema(queryable);
    await ensureDocumentSchema(queryable);
    await verifyNativeSchemaState(queryable);
    await client.query("BEGIN");
    await client.query(ownershipSchema);
    await client.query("SET LOCAL search_path=pg_catalog,public,pg_temp");
    await client.query(
      "REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC,zhiban_openmaic_runtime"
    );
    await client.query(
      "REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC,zhiban_openmaic_runtime"
    );
    await client.query(
      `GRANT SELECT,INSERT ON document_stages,document_scenes,document_outlines,document_stage_revision,document_scene_revision,asset_blobs,asset_entries,document_asset_refs,asset_reference_tracking,zhiban_document_ownership TO zhiban_openmaic_runtime`
    );
    for (const [table, columns] of [
      [
        "document_stages",
        "name,description,interactive_mode,task_engine_mode,created_at,updated_at,data"
      ],
      ["zhiban_document_ownership", "lock_anchor"],
      ["document_scenes", "scene_order,data"],
      ["document_outlines", "data"],
      ["document_stage_revision", "rev"],
      ["document_scene_revision", "rev"],
      ["asset_blobs", "byte_size,bytes,unreferenced_at"],
      ["asset_entries", "committed_at,expires_at,unreferenced_at"]
    ])
      await client.query(`GRANT UPDATE(${columns}) ON ${table} TO zhiban_openmaic_runtime`);
    await client.query(
      "GRANT DELETE ON document_scenes,document_outlines,document_asset_refs,document_asset_withdrawals TO zhiban_openmaic_runtime"
    );
    await client.query(
      "GRANT SELECT(stage_id) ON document_asset_withdrawals TO zhiban_openmaic_runtime"
    );
    await client.query("GRANT SELECT ON asset_root_refs TO zhiban_openmaic_runtime");
    await client.query(
      "GRANT SELECT, INSERT, DELETE ON asset_blob_stages TO zhiban_openmaic_runtime"
    );
    await client.query("GRANT UPDATE(expires_at) ON asset_blob_stages TO zhiban_openmaic_runtime");
    await client.query(
      "GRANT UPDATE(rule_version) ON asset_reference_tracking TO zhiban_openmaic_runtime"
    );
    await client.query("GRANT SELECT ON openmaic_schema_migrations TO zhiban_openmaic_runtime");
    const fingerprint = await catalogFingerprint(client, "public");
    const committed = await client.query("COMMIT");
    check(committed.command === "COMMIT");
    return Object.freeze({
      database: expectedDatabase,
      approvalRef,
      ...official,
      fingerprint
    });
  } catch {
    try {
      await client.query("ROLLBACK");
    } catch {
    }
    throw new BridgeError();
  } finally {
    client.release(true);
  }
}

// scripts/zhiban-local/autograde.ts
import { createHash as createHash6 } from "node:crypto";
var autogradeReference = "docs/v2/evidence/zhiban-autograde-profile-reference-local.json";
var hash3 = (v) => createHash6("sha256").update(v).digest("hex");
async function autogradeProfile(c) {
  await c.query("SET LOCAL search_path TO pg_catalog");
  const catalogs = {};
  for (const s of ["zhiban_autograde", "zhiban_academic", "zhiban_learning", "zhiban_assessment"])
    catalogs[s] = await catalogFingerprint(c, s);
  const roles = (await c.query(
    "SELECT rolname,rolcanlogin,rolsuper,rolinherit,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,(SELECT count(*) FROM pg_auth_members WHERE member=r.oid OR roleid=r.oid) AS edges FROM pg_roles r WHERE rolname='zhiban_autograde_worker'"
  )).rows;
  const tables = (await c.query(
    "SELECT n.nspname,c.relname,has_table_privilege('zhiban_autograde_worker',c.oid,'SELECT') AS r,has_table_privilege('zhiban_autograde_worker',c.oid,'INSERT') AS i,has_table_privilege('zhiban_autograde_worker',c.oid,'UPDATE') AS u,has_table_privilege('zhiban_autograde_worker',c.oid,'DELETE') AS d FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname LIKE 'zhiban_%' AND c.relkind='r' AND n.nspname IN('zhiban_autograde','zhiban_academic','zhiban_learning','zhiban_assessment','zhiban_identity') ORDER BY n.nspname,c.relname"
  )).rows;
  const functions = (await c.query(
    "SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS args,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proconfig,has_function_privilege('zhiban_autograde_worker',p.oid,'EXECUTE') AS worker,has_function_privilege('zhiban_academic_runtime',p.oid,'EXECUTE') AS business FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_autograde' ORDER BY p.proname"
  )).rows;
  return hash3(JSON.stringify({ catalogs, roles, tables, functions }));
}

// scripts/zhiban-local/attainment.ts
import { createHash as createHash7 } from "node:crypto";
var attainmentReference = "docs/v2/evidence/zhiban-attainment-profile-reference-local.json";
var hash4 = (v) => createHash7("sha256").update(v).digest("hex");
async function attainmentProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_attainment");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_attainment'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_attainment'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_attainment','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_attainment','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash4(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/ema.ts
import { createHash as createHash8 } from "node:crypto";
var emaReference = "docs/v2/evidence/zhiban-ema-profile-reference-local.json";
var hash5 = (v) => createHash8("sha256").update(v).digest("hex");
async function emaProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_ema");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_ema'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_ema'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_ema','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_ema','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash5(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/pbl.ts
import { createHash as createHash9 } from "node:crypto";
var pblReference = "docs/v2/evidence/zhiban-pbl-profile-reference-local.json";
var hash6 = (v) => createHash9("sha256").update(v).digest("hex");
async function pblProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_pbl");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_pbl'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_pbl'),
    'role',(SELECT jsonb_build_object('login',rolcanlogin,'super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'bridgeRole',(SELECT jsonb_build_object('login',rolcanlogin,'super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_bridge_runtime'),
    'bridgeEdges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_bridge_runtime')),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'helperExecute',jsonb_build_object('bridge',has_function_privilege('zhiban_bridge_runtime','zhiban_pbl.lock_participants(uuid,uuid[])','EXECUTE'),'runtime',has_function_privilege('zhiban_academic_runtime','zhiban_pbl.lock_participants(uuid,uuid[])','EXECUTE'),'public',(SELECT proacl::text FROM pg_proc WHERE oid='zhiban_pbl.lock_participants(uuid,uuid[])'::regprocedure)),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_pbl','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_pbl','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash6(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/flow.ts
import { createHash as createHash10 } from "node:crypto";
var flowReference = "docs/v2/evidence/zhiban-flow-simulation-profile-reference-local.json";
var hash7 = (v) => createHash10("sha256").update(v).digest("hex");
async function flowProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_flow");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_flow'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_flow'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_flow','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_flow','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash7(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/finalgrade.ts
import { createHash as createHash11 } from "node:crypto";
var finalgradeReference = "docs/v2/evidence/zhiban-finalgrade-profile-reference-local.json";
var hash8 = (v) => createHash11("sha256").update(v).digest("hex");
async function finalgradeProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_finalgrade");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_finalgrade'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_finalgrade'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_finalgrade','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_finalgrade','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash8(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/imports.ts
import { createHash as createHash12 } from "node:crypto";
var importsReference = "docs/v2/evidence/zhiban-imports-profile-reference-local.json";
var hash9 = (v) => createHash12("sha256").update(v).digest("hex");
async function importsProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_imports");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_imports'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_imports'),
    'participatingRoles',(SELECT jsonb_agg(jsonb_build_object('name',rolname,'super',rolsuper,'inherit',rolinherit,'bypass',rolbypassrls,'createRole',rolcreaterole,'createDb',rolcreatedb,'replication',rolreplication) ORDER BY rolname) FROM pg_roles WHERE rolname IN ('zhiban_academic_runtime','zhiban_auth_runtime','zhiban_control_runtime')),
    'participatingEdges',(SELECT count(*) FROM pg_auth_members WHERE member IN(SELECT oid FROM pg_roles WHERE rolname IN('zhiban_academic_runtime','zhiban_auth_runtime','zhiban_control_runtime'))),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_imports','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_imports','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash9(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/onboarding.ts
import { createHash as createHash13 } from "node:crypto";
var onboardingReference = "docs/v2/evidence/zhiban-onboarding-profile-reference-local.json";
var hash10 = (v) => createHash13("sha256").update(v).digest("hex");
async function onboardingProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_onboarding");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_onboarding'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_onboarding'),
    'participatingRoles',(SELECT jsonb_agg(jsonb_build_object('name',rolname,'super',rolsuper,'inherit',rolinherit,'bypass',rolbypassrls,'createRole',rolcreaterole,'createDb',rolcreatedb,'replication',rolreplication) ORDER BY rolname) FROM pg_roles WHERE rolname IN ('zhiban_academic_runtime','zhiban_auth_runtime','zhiban_control_runtime')),
    'participatingEdges',(SELECT count(*) FROM pg_auth_members WHERE member IN(SELECT oid FROM pg_roles WHERE rolname IN('zhiban_academic_runtime','zhiban_auth_runtime','zhiban_control_runtime'))),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_onboarding','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_onboarding','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash10(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/tutor.ts
import { createHash as createHash14 } from "node:crypto";
var tutorReference = "docs/v2/evidence/zhiban-tutor-profile-reference-local.json";
var hash11 = (v) => createHash14("sha256").update(v).digest("hex");
async function tutorProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_tutor");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_tutor'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_tutor'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_tutor','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_tutor','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash11(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/learner.ts
import { createHash as createHash15 } from "node:crypto";
var learnerReference = "docs/v2/evidence/zhiban-learner-profile-reference-local.json";
var hash12 = (v) => createHash15("sha256").update(v).digest("hex");
async function learnerProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_learner");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_learner'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_learner'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_learner','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_learner','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash12(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/concept.ts
import { createHash as createHash16 } from "node:crypto";
var conceptReference = "docs/v2/evidence/zhiban-concept-profile-reference-local.json";
var hash13 = (v) => createHash16("sha256").update(v).digest("hex");
async function conceptProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_concept");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_concept'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_concept'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_concept','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_concept','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash13(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/risk.ts
import { createHash as createHash17 } from "node:crypto";
var riskReference = "docs/v2/evidence/zhiban-risk-profile-reference-local.json";
var hash14 = (v) => createHash17("sha256").update(v).digest("hex");
async function riskProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_risk");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_risk'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_risk'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_risk','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_risk','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash14(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/remediation.ts
import { createHash as createHash18 } from "node:crypto";
var remediationReference = "docs/v2/evidence/zhiban-remediation-profile-reference-local.json";
var hash15 = (v) => createHash18("sha256").update(v).digest("hex");
async function remediationProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_remediation");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_remediation'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_remediation'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_remediation','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_remediation','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash15(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/reminder.ts
import { createHash as createHash19 } from "node:crypto";
var reminderReference = "docs/v2/evidence/zhiban-reminder-profile-reference-local.json";
var hash16 = (v) => createHash19("sha256").update(v).digest("hex");
async function reminderProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_reminder");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_reminder'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_reminder'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_reminder','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_reminder','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash16(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/followup.ts
import { createHash as createHash20 } from "node:crypto";
var followupReference = "docs/v2/evidence/zhiban-followup-profile-reference-local.json";
var hash17 = (v) => createHash20("sha256").update(v).digest("hex");
async function followupProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_followup");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_followup'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_followup'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_followup','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_followup','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash17(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/material.ts
import { createHash as createHash21 } from "node:crypto";
var materialMigration = "lib/zhiban/infrastructure/material/postgres/migrations/0001_material.sql";
var materialMigrations = [
  materialMigration,
  materialMigration.replace("0001_material.sql", "0002_resource_formats.sql")
];
var materialReference = "docs/v2/evidence/zhiban-material-reference-local.json";
var hash18 = (v) => createHash21("sha256").update(v).digest("hex");
async function materialCatalog(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_material");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_material'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_material'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_material','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_material','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash18(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/profile.ts
import { createHash as createHash22 } from "node:crypto";
var profileReference = "docs/v2/evidence/zhiban-profile-directory-reference-local.json";
var hash19 = (v) => createHash22("sha256").update(v).digest("hex");
async function profileCatalog(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_profile");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_profile'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_profile'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_profile','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_profile','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash19(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/discussion.ts
import { createHash as createHash23 } from "node:crypto";
var discussionReference = "docs/v2/evidence/zhiban-discussion-profile-reference-local.json";
var hash20 = (v) => createHash23("sha256").update(v).digest("hex");
async function discussionProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_discussion");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_discussion'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_discussion'),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_discussion','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_discussion','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash20(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-local/login-identifiers.ts
import { createHash as createHash24 } from "node:crypto";
var loginIdentifiersReference = "docs/v2/evidence/zhiban-login-identifiers-profile-reference-local.json";
var hash21 = (v) => createHash24("sha256").update(v).digest("hex");
async function loginIdentifiersProfile(client) {
  await client.query("SET LOCAL search_path TO pg_catalog");
  const catalog = await catalogFingerprint(client, "zhiban_login_identifiers");
  const facts = (await client.query(`SELECT jsonb_build_object(
    'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text) FROM pg_namespace WHERE nspname='zhiban_login_identifiers'),
    'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner)) ORDER BY p.proname),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='zhiban_login_identifiers'),
    'participatingRoles',(SELECT jsonb_agg(jsonb_build_object('name',rolname,'super',rolsuper,'inherit',rolinherit,'bypass',rolbypassrls,'createRole',rolcreaterole,'createDb',rolcreatedb,'replication',rolreplication) ORDER BY rolname) FROM pg_roles WHERE rolname IN ('zhiban_academic_runtime','zhiban_auth_runtime','zhiban_control_runtime')),
    'participatingEdges',(SELECT count(*) FROM pg_auth_members WHERE member IN(SELECT oid FROM pg_roles WHERE rolname IN('zhiban_academic_runtime','zhiban_auth_runtime','zhiban_control_runtime'))),
    'role',(SELECT jsonb_build_object('super',rolsuper,'inherit',rolinherit,'createRole',rolcreaterole,'createDb',rolcreatedb,'bypass',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname='zhiban_academic_runtime'),
    'edges',(SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='zhiban_academic_runtime')),
    'schemaPrivileges',jsonb_build_object('usage',has_schema_privilege('zhiban_academic_runtime','zhiban_login_identifiers','USAGE'),'create',has_schema_privilege('zhiban_academic_runtime','zhiban_login_identifiers','CREATE'))
  ) AS facts`)).rows[0].facts;
  return hash21(JSON.stringify({ catalog, facts }));
}

// scripts/zhiban-deploy/build-openmaic-170-reference.ts
var moduleProfiles = [
  [autogradeReference, autogradeProfile],
  [attainmentReference, attainmentProfile],
  [emaReference, emaProfile],
  [pblReference, pblProfile],
  [flowReference, flowProfile],
  [finalgradeReference, finalgradeProfile],
  [importsReference, importsProfile],
  [onboardingReference, onboardingProfile],
  [tutorReference, tutorProfile],
  [learnerReference, learnerProfile],
  [conceptReference, conceptProfile],
  [riskReference, riskProfile],
  [remediationReference, remediationProfile],
  [reminderReference, reminderProfile],
  [followupReference, followupProfile],
  [materialReference, materialCatalog],
  [profileReference, profileCatalog],
  [discussionReference, discussionProfile],
  [loginIdentifiersReference, loginIdentifiersProfile]
];
async function constructReference() {
  const imported = localPgMajor === 18 && pg18Lineage === "PG16_IMPORTED_V1";
  const sourceMajor = imported ? 16 : localPgMajor;
  const sourceBin = imported ? "/usr/lib/postgresql/16/bin" : localPgBin;
  const inputPath = imported ? (p) => p : versionedContentPath;
  const root = await mkdtemp(join2(tmpdir(), "zhiban-openmaic-170-reference-")), socket = join2(root, "socket"), data = join2(root, "data"), port = 56558;
  const pools = [];
  let activeSocket = socket;
  let targetStarted = false;
  let started = false;
  const sourceHashes = {};
  const source = async (p) => {
    const b = await readFile(p);
    sourceHashes[p] = hashPgInput(b);
    return b.toString();
  };
  const pool = (db, user = "postgres") => {
    const p = new Pool({
      host: activeSocket,
      port,
      user,
      database: db,
      max: 2,
      connectionTimeoutMillis: 1e3,
      statement_timeout: 15e3
    });
    pools.push(p);
    return p;
  };
  const psql = async (file, db) => {
    await source(file);
    execFileSync(
      join2(sourceBin, "psql"),
      [
        "-X",
        "-v",
        "ON_ERROR_STOP=1",
        "-h",
        socket,
        "-p",
        String(port),
        "-U",
        "postgres",
        "-d",
        db,
        "-f",
        resolve2(file)
      ],
      { stdio: "pipe" }
    );
  };
  try {
    await mkdir(socket, { mode: 448 });
    execFileSync(
      join2(sourceBin, "initdb"),
      [
        "-D",
        data,
        "-U",
        "postgres",
        "--auth-local=trust",
        "--auth-host=reject",
        "--encoding=UTF8",
        "--no-locale"
      ],
      { stdio: "pipe" }
    );
    execFileSync(
      join2(sourceBin, "pg_ctl"),
      [
        "-D",
        data,
        "-l",
        join2(root, "postgres.log"),
        "-o",
        `-p ${port} -k ${socket} -c listen_addresses=''`,
        "-w",
        "start"
      ],
      { stdio: "pipe" }
    );
    started = true;
    const master = pool("postgres"), db = "pg18_reference_identity", nativeDb = "pg18_reference_native";
    await master.query(`CREATE DATABASE ${db}`);
    for (const f of ["bootstrap-roles.pg18.sql", "bootstrap-bridge-roles.pg18.sql"])
      await psql(
        sourceMajor === 16 ? "lib/zhiban/infrastructure/identity/postgres/" + f.replace("pg18", "pg16") : "docs/v2/candidates/pg18-provider-v1/" + f,
        db
      );
    let admin = pool(db);
    let version = Number((await admin.query("SHOW server_version_num")).rows[0].server_version_num);
    if (Math.floor(version / 1e4) !== sourceMajor)
      throw Error("Builder source binary/endpoint mismatch");
    await psql("scripts/zhiban-local/autograde-bootstrap.sql", db);
    await admin.query(
      "CREATE ROLE zhiban_academic_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION"
    );
    for (const ctx of [
      "identity",
      "academic",
      "learning",
      "assessment",
      "curriculum",
      "classroom",
      "learning-files",
      "discussion",
      "profile",
      "material",
      "teaching",
      "followup",
      "reminder",
      "remediation",
      "risk",
      "concept",
      "learner",
      "tutor",
      "onboarding",
      "account-opening",
      "login-identifiers",
      "imports",
      "finalgrade",
      "flow",
      "pbl",
      "ema",
      "attainment",
      "autograde"
    ]) {
      const dir = `lib/zhiban/infrastructure/${ctx}/postgres/migrations`;
      for (const f of (await readdir(dir)).filter((f2) => f2.endsWith(".sql")).sort()) {
        const sql = await source(dir + "/" + f);
        await admin.query("BEGIN");
        await admin.query("SET LOCAL ROLE zhiban_identity_owner");
        await admin.query(sql);
        await admin.query(
          `INSERT INTO zhiban_${ctx.replaceAll("-", "_")}.schema_migrations VALUES($1,$2)`,
          [f.slice(0, 4), hashPgInput(sql)]
        );
        await admin.query("COMMIT");
      }
    }
    let content = "";
    for (const file of [
      "docs/v2/candidates/m5-content/01-schema.sql",
      "docs/v2/candidates/m5-content/02-helpers-and-guards.sql",
      "docs/v2/candidates/m5-content/03-acl.sql",
      "docs/v2/candidates/m5-png/0002-png.sql",
      "docs/v2/candidates/p4-interactive/0003-interactive.sql",
      "docs/v2/candidates/p4-attempt-runtime/0004-attempt-runtime.sql",
      "docs/v2/candidates/p4-joint-classroom/0005-joint-classroom.sql"
    ]) {
      const sql = await source(inputPath(file));
      await source(file);
      await admin.query("BEGIN");
      await admin.query("SET LOCAL ROLE zhiban_identity_owner");
      await admin.query(sql);
      if (file.includes("/m5-content/")) {
        content += sql;
        if (file.endsWith("03-acl.sql"))
          await admin.query("INSERT INTO zhiban_content.schema_migrations VALUES($1,$2)", [
            "0001",
            hashPgInput(content)
          ]);
      } else {
        const name = file.includes("/m5-png/") ? "png" : file.includes("/p4-interactive/") ? "interactive" : file.includes("/p4-attempt-runtime/") ? "attempt_runtime" : "joint";
        await admin.query(`INSERT INTO zhiban_content.${name}_schema_migrations VALUES($1,$2)`, [
          file.split("/").at(-1).slice(0, 4),
          hashPgInput(sql)
        ]);
      }
      await admin.query("COMMIT");
    }
    await master.query(`CREATE DATABASE ${nativeDb}`);
    await psql(
      sourceMajor === 16 ? "lib/zhiban/infrastructure/openmaic/bootstrap-native-roles.pg16.sql" : "docs/v2/candidates/pg18-provider-v1/bootstrap-native-roles.pg18.sql",
      nativeDb
    );
    let native = await provisionNative(
      pool(nativeDb, "zhiban_openmaic_migrator"),
      nativeDb,
      "OPENMAIC_170_REFERENCE_CONSTRUCTION_ONLY"
    );
    if (imported) {
      for (const p of pools.splice(0)) await p.end();
      const a = ["-h", socket, "-p", String(port), "-U", "postgres"];
      const globals = execFileSync(join2(sourceBin, "pg_dumpall"), [...a, "--roles-only"], {
        encoding: "utf8"
      });
      await writeFile(
        join2(root, "roles.sql"),
        globals.split("\n").filter((l) => l !== "CREATE ROLE postgres;").join("\n"),
        { mode: 384 }
      );
      for (const name of [db, nativeDb])
        execFileSync(
          join2(sourceBin, "pg_dump"),
          [...a, "-d", name, "-Fc", "--create", "-f", join2(root, name + ".dump")],
          { stdio: "pipe" }
        );
      activeSocket = join2(root, "target-socket");
      await mkdir(activeSocket, { mode: 448 });
      execFileSync(
        join2(localPgBin, "initdb"),
        [
          "-D",
          join2(root, "target-data"),
          "-U",
          "postgres",
          "--auth-local=trust",
          "--auth-host=reject",
          "--encoding=UTF8",
          "--no-locale"
        ],
        { stdio: "pipe" }
      );
      execFileSync(
        join2(localPgBin, "pg_ctl"),
        [
          "-D",
          join2(root, "target-data"),
          "-l",
          join2(root, "target.log"),
          "-o",
          `-p ${port} -k ${activeSocket} -c listen_addresses=''`,
          "-w",
          "start"
        ],
        { stdio: "pipe" }
      );
      targetStarted = true;
      const t = ["-h", activeSocket, "-p", String(port), "-U", "postgres", "-d", "postgres"];
      execFileSync(
        join2(localPgBin, "psql"),
        ["-X", "-v", "ON_ERROR_STOP=1", ...t, "-f", join2(root, "roles.sql")],
        { stdio: "pipe" }
      );
      for (const name of [db, nativeDb])
        execFileSync(
          join2(localPgBin, "pg_restore"),
          [...t, "--exit-on-error", "--create", join2(root, name + ".dump")],
          { stdio: "pipe" }
        );
      admin = pool(db);
      version = Number((await admin.query("SHOW server_version_num")).rows[0].server_version_num);
      if (Math.floor(version / 1e4) !== 18) throw Error("Imported reference requires PG18");
      const n = await pool(nativeDb, "zhiban_openmaic_migrator").connect();
      try {
        await n.query("SET ROLE zhiban_openmaic_owner");
        native = { ...native, fingerprint: await catalogFingerprint(n, "public") };
      } finally {
        n.release(true);
      }
    }
    const client = await admin.connect();
    let global, combined, joint, teacher;
    const results = {};
    try {
      global = localPgMajor === 18 ? await businessPg18Catalog(client) : { fingerprint: null, facts: null };
      combined = await contentProfile(client);
      joint = await jointClassroomProfile(client);
      teacher = await teacherRelationshipPublicProfile(client);
      for (const [name, fn] of moduleProfiles) results[name] = await fn(client);
    } finally {
      client.release();
    }
    const sourceFiles = execFileSync(
      "rg",
      ["--files", "packages/@openmaic/storage/src", "packages/@openmaic/dsl/src"],
      { encoding: "utf8" }
    ).trim().split("\n").filter((p) => /\.(ts|sql)$/.test(p));
    for (const p of [
      ...sourceFiles,
      ...[
        "autograde",
        "attainment",
        "ema",
        "pbl",
        "flow",
        "finalgrade",
        "imports",
        "onboarding",
        "tutor",
        "learner",
        "concept",
        "risk",
        "remediation",
        "reminder",
        "followup",
        "material",
        "profile",
        "discussion",
        "login-identifiers",
        "content-profile",
        "pg-version"
      ].map((n) => "scripts/zhiban-local/" + n + ".ts"),
      "scripts/zhiban-deploy/build-openmaic-170-reference.ts",
      "scripts/zhiban-deploy/pg18-catalog.ts",
      "lib/zhiban/infrastructure/openmaic/catalog.ts",
      "lib/zhiban/infrastructure/openmaic/provision.ts",
      "lib/zhiban/infrastructure/openmaic/document-ownership.ts",
      "lib/zhiban/infrastructure/openmaic/schema-state.ts",
      "lib/zhiban/infrastructure/teaching/postgres/relationships.ts",
      "pnpm-lock.yaml",
      "docs/v2/candidates/openmaic-170/quiz-extension-source.json",
      "packages/@openmaic/storage/package.json",
      "packages/@openmaic/dsl/package.json"
    ])
      await source(p);
    const sorted = Object.fromEntries(
      Object.entries(sourceHashes).sort(([a], [b]) => a.localeCompare(b))
    );
    const profiles = {};
    const template = async (name) => {
      const old = JSON.parse(await source(name));
      const r = {
        evidenceOrigin: "LOCAL",
        githubActions: false,
        scope: localPgMajor === 18 ? old.scope.replaceAll("PG16", "PG18") : old.scope,
        pgVersion: version,
        sourceHashes: sorted,
        constructionOnly: true
      };
      for (const [k, v] of Object.entries(old))
        if (/MigrationSha256$/.test(k) || k === "migrationSha256" || k === "migrationHashes" || k === "provider")
          r[k] = v;
      return r;
    };
    for (const [name] of moduleProfiles) {
      const r = await template(name);
      r.profileSha256 = results[name];
      profiles[name] = r;
    }
    for (const name of [
      "docs/v2/evidence/m5-png-profile-reference-teacher-local.json",
      "docs/v2/evidence/m5-png-profile-reference-quiz-local.json",
      "docs/v2/evidence/p4-interactive-profile-reference-local.json",
      "docs/v2/evidence/p4-attempt-runtime-profile-reference-local.json",
      "docs/v2/evidence/p4-joint-classroom-profile-reference-local.json"
    ]) {
      const r = await template(name);
      r.enabledProfile = combined;
      r.nativeFingerprint = native.fingerprint;
      r.teacherRelationshipFingerprint = teacher;
      r.jointClassroomFingerprint = joint;
      r.provider = official;
      for (const [key, old] of Object.entries({
        migrationSha256: "docs/v2/candidates/m5-png/0002-png.sql",
        interactiveMigrationSha256: "docs/v2/candidates/p4-interactive/0003-interactive.sql",
        attemptRuntimeMigrationSha256: "docs/v2/candidates/p4-attempt-runtime/0004-attempt-runtime.sql",
        jointMigrationSha256: "docs/v2/candidates/p4-joint-classroom/0005-joint-classroom.sql"
      })) {
        if (key in r) r[key] = hashPgInput(await readFile(inputPath(old)));
      }
      profiles[name] = r;
    }
    profiles["docs/v2/evidence/zhiban-autograde-content-reference-local.json"] = {
      evidenceOrigin: "LOCAL",
      githubActions: false,
      scope: `SOURCE_BUILT_PG${localPgMajor}_UNIFIED_CONTENT_REFERENCE`,
      constructionOnly: true,
      fingerprint: combined.fingerprint
    };
    const allSources = Object.fromEntries(
      Object.entries(sourceHashes).sort(([a], [b]) => a.localeCompare(b))
    );
    const reference = {
      kind: "OPENMAIC_170_SOURCE_BUILT_REFERENCE_V1",
      major: localPgMajor,
      pgVersion: version,
      sourceLineage: imported ? "PG16_IMPORTED_V1" : localPgMajor === 18 ? "PG18_FRESH_V1" : "PG16_FRESH_V1",
      evidenceOrigin: "LOCAL",
      githubActions: false,
      constructionOnly: true,
      provider: official,
      sourceHashes: allSources,
      businessFingerprint: global.fingerprint,
      contentFingerprint: combined.fingerprint,
      nativeFingerprint: native.fingerprint,
      businessCatalog: global.facts,
      profiles
    };
    return reference;
  } finally {
    for (const p of pools) await p.end();
    if (targetStarted)
      execFileSync(
        join2(localPgBin, "pg_ctl"),
        ["-D", join2(root, "target-data"), "-m", "fast", "-w", "stop"],
        { stdio: "pipe" }
      );
    if (started)
      execFileSync(join2(sourceBin, "pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], {
        stdio: "pipe"
      });
    await rm(root, { recursive: true, force: true });
  }
}
async function buildUpstreamReference(verify = false) {
  if (process.env.GITHUB_ACTIONS === "true" && !verify)
    throw Error("Cloud may verify approved references, not mint new pins");
  const reference = await constructReference();
  const bytes = JSON.stringify(reference, null, 2) + "\n";
  const dir = "docs/v2/candidates/openmaic-170";
  const suffix = localPgMajor === 18 && pg18Lineage === "PG16_IMPORTED_V1" ? "-imported" : "";
  const path = `${dir}/reference-pg${localPgMajor}${suffix}.json`;
  const pin = `${dir}/pin-pg${localPgMajor}${suffix}.json`;
  if (verify) {
    if (await readFile(path, "utf8") !== bytes)
      throw Error("Independent v1.7.0 reference differs");
    const expectedPin = JSON.parse(await readFile(pin, "utf8"));
    if (expectedPin.kind !== "OPENMAIC_170_REFERENCE_PIN_V1" || expectedPin.sha256 !== hashPgInput(bytes))
      throw Error("Independent v1.7.0 reference pin differs");
  } else {
    await mkdir(dir, { recursive: true });
    await writeFile(path, bytes);
    await writeFile(
      pin,
      JSON.stringify(
        { kind: "OPENMAIC_170_REFERENCE_PIN_V1", sha256: hashPgInput(bytes) },
        null,
        2
      ) + "\n"
    );
  }
  console.log(
    JSON.stringify({
      status: "PASS",
      scope: localPgMajor === 18 && pg18Lineage === "PG16_IMPORTED_V1" ? "OPENMAIC_170_SOURCE_ONLY_PG16_IMPORTED_REFERENCE" : "OPENMAIC_170_FRESH_OWNED_REFERENCE",
      major: localPgMajor,
      constructionOnly: true,
      targetRead: false,
      sha256: hashPgInput(bytes)
    })
  );
}
void buildUpstreamReference(process.argv.includes("--verify")).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
export {
  buildUpstreamReference
};
