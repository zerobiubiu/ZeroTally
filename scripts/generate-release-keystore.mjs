import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const defaultKeyDir = path.join(os.homedir(), '.zerotally-keys');
const defaultKeystorePath = path.join(defaultKeyDir, 'zerotally-release.keystore');
const localSigningConfigPath = path.join(rootDir, 'signing.local.json');

function parseArgs(argv) {
  let outPath = defaultKeystorePath;
  let alias = 'zerotally-release';
  let force = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      outPath = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--alias' && argv[i + 1]) {
      alias = argv[i + 1];
      i += 1;
    } else if (arg === '--force') {
      force = true;
    }
  }
  return { outPath, alias, force };
}

function normalizePathForCompare(filePath) {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isPathInsideOrEqual(targetPath, baseDir) {
  const rel = path.relative(
    normalizePathForCompare(baseDir),
    normalizePathForCompare(targetPath)
  );
  return (
    rel === '' ||
    (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
  );
}

function applyRestrictedFileMode(filePath) {
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Windows 文件系统不完全支持 POSIX 权限位，此处安全容错，非 Windows 平台生效 0o600
  }
}

function resolveKeytool() {
  const candidates = [
    process.env.JAVA_HOME,
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
  ].filter(Boolean);

  for (const dir of candidates) {
    const bin = path.join(dir, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');
    if (fs.existsSync(bin)) {
      return bin;
    }
  }
  return 'keytool';
}

const { outPath, alias, force } = parseArgs(process.argv.slice(2));
if (isPathInsideOrEqual(outPath, rootDir)) {
  console.error(
    '安全拒绝：正式 Keystore 严禁存放在 Git 仓库目录内，请使用仓库外路径（默认 ~/.zerotally-keys/）。'
  );
  process.exit(1);
}

if (fs.existsSync(outPath) && !force) {
  console.error(
    `目标 Keystore 已存在：${outPath}\n为防止覆盖导致无法升级已安装应用，已中止。如需覆盖请显式传入 --force。`
  );
  process.exit(1);
}

fs.mkdirSync(path.dirname(outPath), { recursive: true, mode: 0o700 });
const password = crypto.randomBytes(18).toString('base64url');
const keytool = resolveKeytool();

// 通过环境变量向 keytool 传递密码，避免密码暴露在进程命令行参数（ps / 任务管理器）中
const keytoolEnv = {
  ...process.env,
  ZEROTALLY_GEN_STOREPASS: password,
  ZEROTALLY_GEN_KEYPASS: password,
};

console.log(`正在生成 ZeroTally 正式发布 Keystore：${outPath}`);
const genRes = spawnSync(
  keytool,
  [
    '-genkeypair',
    '-v',
    '-storetype',
    'PKCS12',
    '-keystore',
    outPath,
    '-alias',
    alias,
    '-keyalg',
    'RSA',
    '-keysize',
    '2048',
    '-validity',
    '10000',
    '-storepass:env',
    'ZEROTALLY_GEN_STOREPASS',
    '-keypass:env',
    'ZEROTALLY_GEN_KEYPASS',
    '-dname',
    'CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN',
  ],
  { stdio: 'inherit', env: keytoolEnv }
);

if (genRes.status !== 0) {
  console.error('生成 Keystore 失败，请检查 JDK / keytool 环境。');
  process.exit(genRes.status ?? 1);
}

applyRestrictedFileMode(outPath);

const localConfig = {
  keystorePath: outPath,
  keystorePassword: password,
  keyAlias: alias,
  keyPassword: password,
};
fs.writeFileSync(localSigningConfigPath, `${JSON.stringify(localConfig, null, 2)}\n`, {
  encoding: 'utf8',
  mode: 0o600,
});
applyRestrictedFileMode(localSigningConfigPath);

const listRes = spawnSync(
  keytool,
  [
    '-list',
    '-v',
    '-keystore',
    outPath,
    '-alias',
    alias,
    '-storepass:env',
    'ZEROTALLY_GEN_STOREPASS',
  ],
  { encoding: 'utf8', env: keytoolEnv }
);
const sha256Match = (listRes.stdout ?? '').match(/SHA256:\s*([0-9A-F:]+)/i);

console.log('\n============================================================');
console.log('ZeroTally 正式发布 Keystore 已生成并写入本地忽略配置 signing.local.json');
console.log(`- Keystore 路径：${outPath}`);
console.log(`- Key Alias：${alias}`);
if (sha256Match) {
  console.log(`- 证书 SHA-256 指纹：${sha256Match[1]}`);
}
console.log('- 重要提醒：请立即将上述 Keystore 文件与 signing.local.json 中的密码离线备份！');
console.log('  丢失此密钥将导致后续版本无法覆盖安装升级。');
console.log('- 如需接入 GitHub Actions 自动发版，请将以下 4 项配置至仓库 Secrets：');
console.log(
  '  ANDROID_KEYSTORE_BASE64 / ANDROID_KEYSTORE_PASSWORD / ANDROID_KEY_ALIAS / ANDROID_KEY_PASSWORD'
);
console.log('============================================================\n');
