import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const pkgPath = path.join(rootDir, 'package.json');
const appJsonPath = path.join(rootDir, 'app.json');
const changelogPath = path.join(rootDir, 'CHANGELOG.md');
const readmePath = path.join(rootDir, 'README.md');
const schemaPath = path.join(rootDir, 'src/db/schema.ts');
const exportSchemaPath = path.join(rootDir, 'src/features/export/formatter.ts');

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const appConfig = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
const changelog = fs.readFileSync(changelogPath, 'utf8');
const readme = fs.readFileSync(readmePath, 'utf8');
const schemaSource = fs.readFileSync(schemaPath, 'utf8');
const exportSchemaSource = fs.readFileSync(exportSchemaPath, 'utf8');

const pkgVersion = pkg.version;
const appVersion = appConfig?.expo?.version;

if (!pkgVersion || !appVersion) {
  console.error('版本号缺失：请检查 package.json 与 app.json 中的 version 字段。');
  process.exit(1);
}

if (pkgVersion !== appVersion) {
  console.error(`版本号不一致：package.json=${pkgVersion}，app.json=${appVersion}`);
  process.exit(1);
}

if (!changelog.includes(`## [${pkgVersion}]`)) {
  console.error(`CHANGELOG.md 缺少版本记录节：## [${pkgVersion}]`);
  process.exit(1);
}

// README 的版本口径必须与 package.json 一致（"ZeroTally `vX.Y.Z`"）
if (!readme.includes(`ZeroTally \`v${pkgVersion}\``)) {
  console.error(
    `README.md 版本漂移：缺少「ZeroTally \`v${pkgVersion}\`」，请同步首页版本号后再提交。`
  );
  process.exit(1);
}

// README 中的 Schema 标注必须与真实版本一致：数据库 Schema 与备份导出格式 Schema 两个口径
const dbSchemaMatch = schemaSource.match(/CURRENT_SCHEMA_VERSION\s*=\s*(\d+)/);
const exportSchemaMatch = exportSchemaSource.match(/EXPORT_SCHEMA_VERSION\s*=\s*(\d+)/);

if (!dbSchemaMatch || !exportSchemaMatch) {
  console.error('无法解析 Schema 版本常量：请检查 schema.ts 与 export/formatter.ts。');
  process.exit(1);
}

const dbSchema = Number(dbSchemaMatch[1]);
const exportSchema = Number(exportSchemaMatch[1]);
const allowedSchemas = new Set([dbSchema, exportSchema]);

if (!readme.includes(`Schema v${dbSchema}`)) {
  console.error(`README.md 缺少数据库 Schema 标注：应包含「Schema v${dbSchema}」。`);
  process.exit(1);
}

// 允许「Schema v1-v7」这类历史兼容区间；单独出现的「Schema vN」必须是当前数据库或导出格式版本
for (const match of readme.matchAll(/Schema v(\d+)(?:-v?(\d+))?/g)) {
  if (match[2]) {
    continue;
  }
  const version = Number(match[1]);
  if (!allowedSchemas.has(version)) {
    console.error(
      `README.md Schema 标注漂移：出现「Schema v${version}」，当前数据库 Schema 为 v${dbSchema}、备份导出格式为 v${exportSchema}。`
    );
    process.exit(1);
  }
}

console.log(
  `版本校验通过：v${pkgVersion}（README 已同步；SQLite Schema v${dbSchema}，备份格式 v${exportSchema}）`
);