/**
 * 仓库密钥与依赖卫生扫描（实验10 2.5 / 2.6）
 *
 * 检查三件事：
 * 1) 版本库跟踪的文件里是否出现疑似密钥（云厂商 Key、私钥头、password= 等）；
 * 2) .env 是否被误提交（应当只提交 .env.example）；
 * 3) 运行时依赖数量（本项目设计为零第三方依赖，依赖越少攻击面越小）。
 *
 * 只读扫描，不修改任何文件；CLI 结果写入 data/security10-scan.json。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const RULES = [
  { id: 'API_KEY_LIKE', severity: 'high', re: /\b(?:sk|ak|pk)-[A-Za-z0-9]{16,}\b/ },
  { id: 'AWS_ACCESS_KEY', severity: 'high', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'PRIVATE_KEY_HEADER', severity: 'high', re: /-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----/ },
  { id: 'ENV_KEY_ASSIGNED', severity: 'high', re: /(?:LLM_API_KEY|OPENAI_API_KEY|DASHSCOPE_API_KEY|ARK_API_KEY)\s*=\s*[A-Za-z0-9._-]{8,}/ },
  { id: 'PASSWORD_ASSIGNED', severity: 'medium', re: /(?:password|passwd|secret)\s*[:=]\s*['"][^'"]{6,}['"]/i },
];

const TEXT_EXT = new Set(['.js', '.json', '.md', '.html', '.css', '.txt', '.yml', '.yaml', '.env', '.example', '.sh', '.ps1']);
const IGNORE_DIRS = new Set(['node_modules', '.git', 'logs', 'data']);

/** 找到可用的 git 可执行文件：PATH 里没有时回退到 Windows 常见安装路径 */
function resolveGit() {
  const candidates = [process.env.GIT_BIN, 'git', 'C:\\Program Files\\Git\\cmd\\git.exe'].filter(Boolean);
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--version'], { stdio: 'ignore' });
      return bin;
    } catch {
      // 试下一个
    }
  }
  return null;
}

/** 列出被 git 跟踪的文件（相对仓库根）；没有 git 时退化为遍历目录 */
export function listTrackedFiles(root) {
  const git = resolveGit();
  if (git) {
    try {
      const out = execFileSync(git, ['-C', root, 'ls-files'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
      return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    } catch {
      // 回退遍历
    }
  }
  const files = [];
  const walk = (dir, rel = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (IGNORE_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name), path.join(rel, entry.name));
      } else {
        files.push(path.join(rel, entry.name).replace(/\\/g, '/'));
      }
    }
  };
  walk(root);
  return files;
}

function isTextFile(file) {
  const ext = path.extname(file).toLowerCase();
  if (TEXT_EXT.has(ext)) return true;
  return path.basename(file).startsWith('.env');
}

/** 逐行扫描文本，返回命中位置（行号 + 规则 + 脱敏后的片段） */
export function scanText(text) {
  const findings = [];
  const lines = String(text).split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const rule of RULES) {
      if (rule.re.test(line)) {
        findings.push({ rule: rule.id, severity: rule.severity, line: idx + 1 });
      }
    }
  });
  return findings;
}

/**
 * 扫描仓库。
 * @param {string} root 仓库根目录
 * @returns {{ok: boolean, tracked_count: number, findings: Array, env_tracked: boolean, dependencies: number, scanned_at: string}}
 */
export function scanRepository(root) {
  const tracked = listTrackedFiles(root);
  const findings = [];
  for (const rel of tracked) {
    if (!isTextFile(rel)) continue;
    const abs = path.join(root, rel);
    let text;
    try {
      const stat = fs.statSync(abs);
      if (stat.size > 2 * 1024 * 1024) continue; // 跳过超大文件
      text = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    for (const f of scanText(text)) findings.push({ ...f, file: rel });
  }

  const envTracked = tracked.some((f) => /(^|\/)\.env$/.test(f));
  let dependencies = 0;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    dependencies = Object.keys(pkg.dependencies || {}).length;
  } catch {
    dependencies = -1;
  }

  return {
    ok: findings.length === 0 && !envTracked,
    tracked_count: tracked.length,
    findings,
    env_tracked: envTracked,
    dependencies,
    scanned_at: new Date().toISOString(),
  };
}
