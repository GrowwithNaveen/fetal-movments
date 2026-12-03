/* Explicit local recovery tool. Preview is read-only; --apply requires exact
 * session/count expectations and writes private backups before any mutation.
 * Uses the installed TypeScript compiler in memory, without build artifacts.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ts = require("typescript");

const args = process.argv.slice(2);
if (!args.length || args.includes("--help")) {
  console.log("Preview: npm run recover:session -- /absolute/path/recovery.json\nApply: add --apply --expect-session UUID --expect-kicks N --expect-rotations N\nThis tool restores records only; it never marks a session complete.");
  process.exit(0);
}
const inputPath = path.resolve(args[0]);
const flag = name => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
const apply = args.includes("--apply");
const root = path.resolve(__dirname, "..");

require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  module._compile(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText, filename);
};
const { loadEnvConfig } = require("@next/env");
const { JWT } = require("google-auth-library");
const { parseRecovery } = require("../packages/tracker/src/recovery.ts");
const { countMovements } = require("../packages/tracker/src/types.ts");
const { validateRecoveryRestore, validateId } = require("../apps/personal/src/lib/server/validation.ts");
const { normalizePrivateKey } = require("../apps/personal/src/lib/server/private-key.ts");
const { SheetsStore } = require("../apps/personal/src/lib/server/sheets-store.ts");

class RecoveryToolError extends Error {}
function fail(message) { throw new RecoveryToolError(message); }
function matchingCounts(session, expected) {
  const counts = countMovements(session.events);
  if (counts.kicks !== expected.kicks || counts.rotations !== expected.rotations) fail("Counts differ from the expected recovery totals. No further writes will be attempted.");
}

(async () => {
  const input = fs.readFileSync(inputPath, "utf8");
  if (args.includes("--complete")) fail("This tool restores records only. Session completion stays in the tracker.");
  if (Buffer.byteLength(input) > 512_000) fail("Recovery file is too large; review it manually first.");
  const parsed = parseRecovery(input);
  const recovery = validateRecoveryRestore(parsed, validateId(parsed.session.id));
  const expected = countMovements(recovery.session.events);
  if (apply && (flag("--expect-session") !== recovery.session.id || Number(flag("--expect-kicks")) !== expected.kicks || Number(flag("--expect-rotations")) !== expected.rotations)) {
    fail("Apply requires the exact --expect-session, --expect-kicks and --expect-rotations values.");
  }
  loadEnvConfig(path.join(root, "apps/personal"), false, { info() {}, error() {} });
  const sheetId = process.env.GOOGLE_SHEET_ID?.trim();
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  if (!sheetId || !/^[A-Za-z0-9_-]+$/.test(sheetId) || !email || !process.env.GOOGLE_PRIVATE_KEY) fail("Personal Google Sheets configuration is missing.");
  const auth = new JWT({ email, key: normalizePrivateKey(process.env.GOOGLE_PRIVATE_KEY), scopes: [apply ? "https://www.googleapis.com/auth/spreadsheets" : "https://www.googleapis.com/auth/spreadsheets.readonly"] });
  let allowWrites = false;
  const transport = {
    async request(suffix, method = "GET", body) {
      if (method !== "GET" && !allowWrites) fail("Preview refused a schema or data write. Review the sheet before restoring.");
      const { token } = await auth.getAccessToken();
      const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}${suffix}`, {
        method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000)
      });
      if (!response.ok) fail(`Google Sheets request failed (${response.status}); keep the recovery file and backups.`);
      return response.json();
    }
  };
  const store = new SheetsStore(transport);
  const preview = await store.previewRestore(recovery);
  matchingCounts(preview.session, expected);
  console.log(JSON.stringify({ mode: apply ? "apply" : "read-only preview", sessionId: recovery.session.id, kicks: expected.kicks, rotations: expected.rotations, intensity: preview.session.intensity ?? null, completed: !!preview.session.completedAt, pendingUndos: recovery.pendingUndos?.length ?? 0, atomicWriteRequests: preview.writeRequests }));
  if (!apply) return;

  // Back up both the exact phone payload and all current tracking tabs.
  const valuesPath = "/values:batchGet?ranges=Sessions!A:N&ranges=Events!A:E&ranges=UndoEvents!A:F&valueRenderOption=FORMULA";
  const rawSheet = await transport.request(valuesPath);
  const fullSheet = await transport.request("?includeGridData=true");
  const backupDirectory = path.join(root, "recovery-backups", `${recovery.session.id}-${Date.now()}-${crypto.randomUUID()}`);
  fs.mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(backupDirectory, "phone-original.json"), input, { mode: 0o600, flag: "wx" });
  fs.writeFileSync(path.join(backupDirectory, "sheet-before.json"), JSON.stringify(rawSheet, null, 2), { mode: 0o600, flag: "wx" });
  fs.writeFileSync(path.join(backupDirectory, "sheet-full-before.json"), JSON.stringify(fullSheet, null, 2), { mode: 0o600, flag: "wx" });
  if (fs.readFileSync(path.join(backupDirectory, "phone-original.json"), "utf8") !== input) fail("The phone backup could not be verified; restoration stopped.");
  const journal = { sessionId: recovery.session.id, phoneSha256: crypto.createHash("sha256").update(input).digest("hex"), expected: { kicks: expected.kicks, rotations: expected.rotations }, status: "backed-up" };
  const journalPath = path.join(backupDirectory, "journal.json");
  fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2), { mode: 0o600, flag: "wx" });
  allowWrites = true;
  const restored = await store.restoreSession(recovery);
  matchingCounts(restored, expected);
  const sheetAfter = await transport.request(valuesPath);
  const ownedEventIds = new Set([...recovery.session.events.map(event => event.id), ...(recovery.pendingUndos ?? []).map(undo => undo.event.id)]);
  const trim = row => { const copy = [...row]; while (copy.at(-1) === "") copy.pop(); return copy; };
  for (const [index, range] of rawSheet.valueRanges.entries()) {
    const after = new Map((sheetAfter.valueRanges[index]?.values ?? []).map(row => [row[0], row]));
    for (const row of range.values ?? []) {
      const belongsToTarget = index === 0 ? row[0] === recovery.session.id : index === 1 ? ownedEventIds.has(row[0]) || row[1] === recovery.session.id : row[1] === recovery.session.id;
      if (!belongsToTarget && JSON.stringify(trim(after.get(row[0]) ?? [])) !== JSON.stringify(trim(row))) fail("An unrelated row differs from its backup. Keep the full sheet backup for review.");
    }
  }
  fs.writeFileSync(path.join(backupDirectory, "sheet-after.json"), JSON.stringify(sheetAfter, null, 2), { mode: 0o600, flag: "wx" });
  journal.status = "restored-and-verified";
  fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  console.log(JSON.stringify({ status: journal.status, kicks: expected.kicks, rotations: expected.rotations, intensity: restored.intensity ?? null, completed: !!restored.completedAt, backupDirectory }));
})().catch(error => {
  // Never dump authentication exceptions, tokens, Google responses or keys.
  const safe = error.code && typeof error.code === "string" ? error.code : error instanceof RecoveryToolError ? error.message : "Check the connection and recovery file before retrying.";
  console.error("Recovery was not fully confirmed. Keep the source file and all backups.", safe?.includes("PRIVATE KEY") ? "Credential setup needs attention." : safe);
  process.exitCode = 1;
});
