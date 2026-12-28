const actions = {
  login: 'sign in',
  email_verification: 'create your account',
  password_reset: 'reset your password',
};

function message(from, to, purpose, code) {
  const action = actions[purpose];
  if (!action || typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new Error('Invalid OTP email');
  return {
    from, to,
    subject: 'BMTC college project · Code to ' + action,
    text: 'Use ' + code + ' to ' + action + '. This code expires in five minutes. Do not share it. If you did not request this, ignore this email.',
  };
}

async function sendResend(key, from, email, purpose, code) {
  if (!key || !from) throw new Error('Email configuration missing');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(message(from, [email], purpose, code)),
  });
  if (!response.ok || !(await response.json()).id) {
    console.warn('OTP email provider rejected delivery', { provider: 'resend', status: response.status });
    throw new Error('Delivery failed');
  }
}

export function createOtpEmailSender(settings, loadMailer = () => import('npm:nodemailer@10.6.3')) {
  const provider = settings.provider?.trim().toLowerCase() || 'resend';
  if (provider === 'resend') {
    return (email, purpose, code) => sendResend(settings.resendKey, settings.resendFrom, email, purpose, code);
  }

  let transport;
  return async (email, purpose, code) => {
    if (provider !== 'gmail') throw new Error('Unknown OTP email provider');
    const user = settings.gmailUser?.trim();
    const pass = settings.gmailAppPassword?.replace(/\s+/g, '');
    if (!user || !pass || !/^[^\s@]+@gmail\.com$/i.test(user)) {
      console.warn('Gmail OTP configuration is incomplete');
      throw new Error('Email configuration missing');
    }
    const mail = message(user, email, purpose, code);
    try {
      if (!transport) {
        const { default: nodemailer } = await loadMailer();
        transport = nodemailer.createTransport({
          host: 'smtp.gmail.com', port: 465, secure: true,
          auth: { user, pass },
          connectionTimeout: 4500, greetingTimeout: 4500, socketTimeout: 8000,
          disableFileAccess: true, disableUrlAccess: true,
        });
      }
      const result = await transport.sendMail(mail);
      if (!result.accepted?.length) throw new Error('Delivery failed');
    } catch (error) {
      const code = ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EENVELOPE', 'EMESSAGE'].includes(error?.code)
        ? error.code : 'DELIVERY_FAILED';
      console.warn('Gmail OTP delivery failed', { code });
      throw new Error('Delivery failed');
    }
  };
}
