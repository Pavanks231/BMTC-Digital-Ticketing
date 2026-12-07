export function getRazorpayTestConfig() {
  const keyId = process.env.RZP_KEY_ID?.trim() || '';
  const keySecret = process.env.RZP_KEY_SECRET || '';
  const requested = (process.env.PAYMENT_PROVIDER || 'demo').trim().toLowerCase() === 'razorpay_test';
  const configured = requested && /^rzp_test_[A-Za-z0-9]+$/.test(keyId) && keySecret.length >= 8;
  return {
    requested,
    configured,
    enabled: configured,
    keyId: configured ? keyId : '',
    keySecret: configured ? keySecret : '',
  };
}

export function isOnlinePaymentRequired() {
  return (process.env.PAYMENT_PROVIDER || 'demo').trim().toLowerCase() === 'razorpay_test';
}
