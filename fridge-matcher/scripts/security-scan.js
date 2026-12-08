/**
 * 实验10：仓库安全扫描 CLI
 * 用法：node scripts/security-scan.js
 * 输出：控制台摘要 + data/security10-scan.json（结果文件入库作证据）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanRepository } from '../src/services/securityScan.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outFile = path.join(root, 'data', 'security10-scan.json');

const result = scanRepository(root);
fs.writeFileSync(outFile, JSON.stringify(result, null, 2), 'utf8');

console.log('仓库安全扫描');
console.log(`- 跟踪文件：${result.tracked_count}`);
console.log(`- 运行时依赖：${result.dependencies}`);
console.log(`- .env 是否被跟踪：${result.env_tracked ? '是（风险）' : '否'}`);
console.log(`- 疑似密钥命中：${result.findings.length}`);
for (const f of result.findings.slice(0, 10)) {
  console.log(`  ${f.file}:${f.line} ${f.rule} (${f.severity})`);
}
console.log(`- 结论：${result.ok ? '通过' : '需处理'}`);
console.log(`- 结果已写入：${outFile}`);

process.exitCode = result.ok ? 0 : 1;
