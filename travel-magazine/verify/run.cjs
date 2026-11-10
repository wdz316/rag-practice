#!/usr/bin/env node
/**
 * 四道门禁（对应全局研发纪律）。
 *
 *   G1 语法：node --check + python compileall
 *   G2 回归：pytest + 空库 alembic upgrade head + next build
 *   G3 红线：静态断言（原文件保护 / AI 只见派生图 / 无坐标外泄 / 阈值不硬编码 / 无密钥）
 *   G4 构建：真实产物（阶段 0 尚无 PDF，明确 SKIP 而不是谎报通过）
 *
 * 用法：
 *   node verify/run.cjs            # 全量
 *   node verify/run.cjs --fast     # 跳过 next build
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const ROOT = path.resolve(__dirname, "..");
const FAST = process.argv.includes("--fast");
const isWin = process.platform === "win32";
const results = [];

const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    env: { ...process.env, ...(options.env ?? {}) },
    encoding: "utf8",
    shell: options.shell === true,
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function pythonPath() {
  const candidates = isWin
    ? ["services/.venv/Scripts/python.exe", "services/.venv/bin/python"]
    : ["services/.venv/bin/python", "services/.venv/Scripts/python.exe"];
  for (const candidate of candidates) {
    const absolute = path.join(ROOT, candidate);
    if (fs.existsSync(absolute)) return absolute;
  }
  return "python";
}

function walk(dir, extensions, skip = new Set()) {
  const found = [];
  if (!fs.existsSync(dir)) return found;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (skip.has(entry.name) || entry.name.startsWith(".")) continue;
      found.push(...walk(full, extensions, skip));
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      found.push(full);
    }
  }
  return found;
}

function readText(relativePath) {
  const absolute = path.join(ROOT, relativePath);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, "utf8") : "";
}

function record(name, ok, detail) {
  results.push({ name, ok, detail });
}

// ---------------------------------------------------------------- G1
function gateSyntax() {
  const jsFiles = walk(ROOT, [".js", ".cjs", ".mjs"], new Set(["node_modules", "services", ".next"]));
  let failures = [];
  for (const file of jsFiles) {
    const { status, stderr } = run(process.execPath, ["--check", file]);
    if (status !== 0) failures.push(`${rel(file)}: ${stderr.split("\n")[0]}`);
  }

  const python = pythonPath();
  const py = run(python, ["-m", "compileall", "-q", "app", "../scripts"], {
    cwd: path.join(ROOT, "services"),
  });
  if (py.status !== 0) failures.push(`python compileall: ${py.stderr.trim().split("\n").slice(-3).join(" | ")}`);

  // TypeScript 类型检查（--fast 时 next build 不跑，这里补上）
  const webDir = path.join(ROOT, "apps", "web");
  const tsc = path.join(webDir, "node_modules", "typescript", "bin", "tsc");
  let tsDetail = "tsc 未安装，跳过";
  if (fs.existsSync(tsc)) {
    const check = run(process.execPath, [tsc, "--noEmit"], { cwd: webDir });
    if (check.status !== 0) {
      failures.push(`tsc --noEmit:\n${(check.stdout + check.stderr).trim().split("\n").slice(0, 12).join("\n")}`);
    } else {
      tsDetail = "tsc --noEmit";
    }
  }

  record(
    "G1 syntax",
    failures.length === 0,
    `${jsFiles.length} js 配置 + python compileall + ${tsDetail}` +
      (failures.length ? `\n  ${failures.join("\n  ")}` : ""),
  );
}

// ---------------------------------------------------------------- G2
function gateRegression() {
  const python = pythonPath();
  const failures = [];

  const pytest = run(python, ["-m", "pytest", "tests", "-q"], { cwd: path.join(ROOT, "services") });
  const tail = (pytest.stdout || "").trim().split("\n").slice(-1)[0] ?? "";
  if (pytest.status !== 0) failures.push(`pytest 失败:\n${(pytest.stdout || "").trim().split("\n").slice(-18).join("\n")}`);

  // 空库跑迁移链：验证 02 文档的 DDL 真的能建出来
  const dbFile = path.join(ROOT, "data", `verify-${Date.now()}.db`);
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const alembic = run(python, ["-m", "alembic", "upgrade", "head"], {
    cwd: path.join(ROOT, "services"),
    env: { DATABASE_URL: `sqlite:///${dbFile.split(path.sep).join("/")}` },
  });
  if (alembic.status !== 0) {
    failures.push(`alembic upgrade head 失败:\n${(alembic.stderr || "").trim().split("\n").slice(-8).join("\n")}`);
  } else if (fs.existsSync(dbFile) && fs.statSync(dbFile).size < 1024) {
    failures.push("迁移后数据库为空，schema 可能未落地");
  }
  fs.rmSync(dbFile, { force: true });

  if (!FAST) {
    const webDir = path.join(ROOT, "apps", "web");
    // 直接调 next 的 JS 入口，避免 Windows 上 .cmd 需要 shell 的问题
    const nextBin = path.join(webDir, "node_modules", "next", "dist", "bin", "next");
    const build = fs.existsSync(nextBin)
      ? run(process.execPath, [nextBin, "build"], { cwd: webDir })
      : run(isWin ? "npm.cmd" : "npm", ["run", "build"], { cwd: webDir, shell: isWin });
    if (build.status !== 0) {
      const output = (build.stdout + build.stderr).trim();
      failures.push(
        `next build 失败:\n${output ? output.split("\n").slice(-18).join("\n") : "(无输出，检查 npm/next 是否可执行)"}`,
      );
    }
  }

  record(
    "G2 regression",
    failures.length === 0,
    `${tail || "pytest"} · alembic upgrade head · ${FAST ? "next build SKIP(--fast)" : "next build"}` +
      (failures.length ? `\n  ${failures.join("\n  ")}` : ""),
  );
}

// ---------------------------------------------------------------- G3
function gateRedlines() {
  const checks = [];
  const add = (name, ok, detail = "") => checks.push({ name, ok, detail });

  const appDir = path.join(ROOT, "services", "app");
  const pyFiles = walk(appDir, [".py"]).map((file) => ({ file, text: fs.readFileSync(file, "utf8") }));
  const within = (file, segment) => rel(file).includes(segment);

  // R2：禁止删除对象存储里的文件（DB 行删除不算，但要能区分开）
  const FILESYSTEM_DELETE = /os\.remove\(|os\.unlink\(|\.unlink\(|shutil\.rmtree\(|\bstore\.delete\(|ObjectStore\.delete|storage.*\.delete\(/;
  const DELETE_ALLOWLIST = new Set([
    "services/app/core/storage.py", // 唯一实现处（LocalObjectStore.delete）
    "services/app/services/uploads.py", // 仅清理上传中转临时文件
    "services/app/services/trip_deletion.py", // 阶段 4 的整趟删除入口
  ]);
  const deleteHits = pyFiles
    .filter(({ text }) => FILESYSTEM_DELETE.test(text))
    .filter(({ file }) => !DELETE_ALLOWLIST.has(rel(file)))
    .map(({ file }) => rel(file));
  add("R2 原文件删除路径", deleteHits.length === 0, deleteHits.length ? deleteHits.join(", ") : "仅 storage/uploads 允许");

  // R5：AI 输入只能是派生图规格
  const thumbs = readText("services/app/ingest/thumbnails.py");
  const modelKinds = /MODEL_INPUT_KINDS\s*=\s*frozenset\(\{([^}]*)\}\)/.exec(thumbs);
  const allowedKinds = modelKinds ? modelKinds[1] : "";
  add(
    "R5 AI 仅可见派生图",
    allowedKinds.includes("thumb_1024") && !allowedKinds.includes("original"),
    `MODEL_INPUT_KINDS = {${allowedKinds.trim()}}`,
  );

  // R8：对外 DTO 不含经纬度
  const serializer = readText("services/app/api/serializers.py");
  add(
    "R8 对外字段无经纬度",
    !/["'](latitude|longitude)["']\s*:/.test(serializer),
    "api/serializers.py 仅暴露 has_gps",
  );

  // R6：未知不得被 now() 顶替
  const coalesceHits = pyFiles
    .filter(({ text }) => /COALESCE\([^)]*now\(\)/i.test(text))
    .map(({ file }) => rel(file));
  add("R6 未知保持未知", coalesceHits.length === 0, coalesceHits.join(", "));

  // R7：模型名与聚类阈值不得散落硬编码
  const modelLiterals = pyFiles
    .filter(({ file, text }) => /["'](gpt-[\w.-]+|gemini-[\w.-]+|claude-[\w.-]+)["']/i.test(text))
    .map(({ file }) => rel(file));
  add("R7 模型名可配置", modelLiterals.length === 0, modelLiterals.join(", "));

  const magicNumbers = pyFiles
    .filter(({ file, text }) => within(file, "cluster/") && !within(file, "cluster/config.py"))
    .filter(({ text }) => /\b(45\.0|240\.0|800\.0|5000\.0|0\.55)\b/.test(text))
    .map(({ file }) => rel(file));
  add("R7 阈值集中在 cluster/config.py", magicNumbers.length === 0, magicNumbers.join(", "));

  // 密钥不得入库
  const secretHits = [];
  const secrets = walk(ROOT, [".py", ".ts", ".tsx", ".cjs", ".md", ".json", ".example"], new Set(["node_modules", ".venv", ".next", ".git"]))
    .filter((file) => !rel(file).includes("package-lock.json"))
    .filter((file) => /sk-[A-Za-z0-9]{20,}/.test(fs.readFileSync(file, "utf8")))
    .map((file) => rel(file));
  secretHits.push(...secrets);
  const git = run("git", ["ls-files"], { cwd: ROOT });
  const trackedEnv = (git.stdout || "").split("\n").filter((line) => /(^|\/)\.env$/.test(line));
  add("密钥与 .env 不入库", secretHits.length === 0 && trackedEnv.length === 0, [...secretHits, ...trackedEnv].join(", "));

  const failed = checks.filter((check) => !check.ok);
  record(
    "G3 redlines",
    failed.length === 0,
    `${checks.length} 项静态断言` + (failed.length ? `\n  ✗ ${failed.map((c) => `${c.name}: ${c.detail}`).join("\n  ✗ ")}` : ""),
  );
}

// ---------------------------------------------------------------- G4
function gateBuildArtifacts() {
  const renders = path.join(ROOT, "data", "renders");
  const pdfs = fs.existsSync(renders)
    ? fs.readdirSync(renders).filter((name) => name.endsWith(".pdf"))
    : [];
  if (pdfs.length === 0) {
    record("G4 build", "skip", "还没有渲染过 PDF，无法校验产物 — SKIP（不是通过）");
    return;
  }
  // 校验：PDF 页数必须等于 magazine_documents.page_count，否则就是排版被裁了
  const python = pythonPath();
  const check = run(python, ["verify/check_pdf.py"], {
    env: { PYTHONUTF8: "1" },
  });
  const detail = (check.stdout || check.stderr || "").trim().split("\n").slice(-2).join(" ");
  record("G4 build", check.status === 0, detail || `PDF 产物数 ${pdfs.length}`);
}

// ---------------------------------------------------------------- 输出
gateSyntax();
gateRegression();
gateRedlines();
gateBuildArtifacts();

let failedCount = 0;
let skippedCount = 0;
console.log("");
for (const item of results) {
  const tag = item.ok === true ? "PASS" : item.ok === "skip" ? "SKIP" : "FAIL";
  if (tag === "FAIL") failedCount += 1;
  if (tag === "SKIP") skippedCount += 1;
  console.log(`[${tag}] ${item.name.padEnd(16)} ${item.detail}`);
}
console.log("");
console.log(
  `${results.length - failedCount - skippedCount} passed, ${failedCount} failed, ${skippedCount} skipped` +
    (FAST ? "  (--fast: next build 未执行)" : ""),
);
process.exit(failedCount > 0 ? 1 : 0);
