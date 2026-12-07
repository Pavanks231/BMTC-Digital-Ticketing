import bcrypt from 'bcryptjs';
import { stdin, stdout } from 'node:process';

if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
  throw new Error('Run this command in an interactive terminal so the password can be entered without echo.');
}

stdout.write('Enter a private admin password (12–72 bytes): ');
stdin.setRawMode(true);
stdin.resume();
const passwordBytes = [];

stdin.on('data', async (chunk) => {
  for (const byte of chunk) {
    if (byte === 3) {
      stdin.setRawMode(false);
      stdout.write('\nCancelled.\n');
      process.exit(130);
    }
    if (byte === 13 || byte === 10) {
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      const password = Buffer.from(passwordBytes).toString('utf8');
      const length = Buffer.byteLength(password, 'utf8');
      if (length < 12 || length > 72) {
        stdout.write('Use a password between 12 and 72 bytes.\n');
        process.exitCode = 1;
        return;
      }
      const hash = await bcrypt.hash(password, 12);
      stdout.write(`ADMIN_PASSWORD_HASH=${hash}\n`);
      passwordBytes.fill(0);
      return;
    }
    if (byte === 8 || byte === 127) {
      passwordBytes.pop();
      continue;
    }
    if (byte >= 32 && byte <= 126 && passwordBytes.length < 72) passwordBytes.push(byte);
  }
});
