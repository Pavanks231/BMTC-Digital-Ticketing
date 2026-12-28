import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Fail closed without printing matching credentials into CI logs.
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:sb_secret_|sk_live_|sk_test_|AKIA|ghp_|github_pat_|re_)[a-zA-Z0-9_-]{16,}/,
  /(?:mysql|postgres(?:ql)?):\/\/[^/\s:]+:[^/\s]+@/i,
  /\b(?:BMTC_EDGE_SECRET|JWT_SECRET|RAZORPAY_KEY_SECRET|ADMIN_PASSWORD_HASH|SMTP_PASS|SUPABASE_SERVICE_ROLE_KEY)\s*[:=]\s*["']?[^\s"']{8,}/i,
  /\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}/,
];
const root = new URL('../dist/', import.meta.url);
import {fileURLToPath} from 'node:url';
for (const name of readdirSync(root, {recursive:true,withFileTypes:true})) {
  if (name.isDirectory()) continue;
  if (/^\.env|\.map$|\.pem$|cloud-demo|cloud-admin/i.test(name.name)) throw Error('Private file in public build');
  if (!/\.(html|js|css|json|txt|xml)$/i.test(name.name)) continue;
  const data = readFileSync(join(name.parentPath || fileURLToPath(root),name.name),'utf8');
  if (secretPatterns.some(re=>re.test(data))) throw Error('Possible secret in public asset ' + name.name);
}
console.log('Public build passed the credential-pattern and private-file checks.');
