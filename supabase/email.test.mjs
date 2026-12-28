import test from 'node:test';
import assert from 'node:assert/strict';
import { createOtpEmailSender } from './functions/bmtc/email.mjs';

test('Gmail sender uses TLS on port 465, the verified mailbox, and the registration code', async () => {
  let options;
  let mail;
  const send = createOtpEmailSender({
    provider: 'gmail', gmailUser: 'example@gmail.com', gmailAppPassword: 'synthetic app password',
  }, async () => ({ default: { createTransport(config) {
    options = config;
    return { sendMail: async message => { mail = message; return { accepted: [message.to] }; } };
  } } }));
  await send('recipient@example.invalid', 'email_verification', '123456');
  assert.equal(options.host, 'smtp.gmail.com');
  assert.equal(options.port, 465);
  assert.equal(options.secure, true);
  assert.equal(mail.from, 'example@gmail.com');
  assert.equal(mail.to, 'recipient@example.invalid');
  assert.match(mail.text, /Use 123456 to create your account/);
});

test('missing Gmail secrets fail before contacting SMTP', async () => {
  const send = createOtpEmailSender({ provider: 'gmail' }, () => assert.fail('SMTP was loaded'));
  await assert.rejects(send('recipient@example.invalid', 'login', '123456'), /configuration missing/);
});
