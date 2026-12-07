import api from './api.js';

export function loadRazorpayCheckout() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-razorpay-checkout]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.Razorpay), { once: true });
      existing.addEventListener('error', () => reject(new Error('Could not load secure checkout.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.dataset.razorpayCheckout = 'true';
    script.onload = () => resolve(window.Razorpay);
    script.onerror = () => {
      script.remove();
      reject(new Error('Could not load secure checkout.'));
    };
    document.body.appendChild(script);
  });
}

export async function purchasePass(passengerId, option, t) {
  const storageKey = `bmtc.pass-order.${passengerId}.${option.code}`;
  let resumeOrderId;
  try { resumeOrderId = sessionStorage.getItem(storageKey); } catch { /* Storage may be disabled. */ }
  function remember(orderId) {
    try {
      if (orderId) sessionStorage.setItem(storageKey, orderId);
      else sessionStorage.removeItem(storageKey);
    } catch { /* The server also remembers unpaid orders for this passenger and option. */ }
  }

  let result;
  try {
    const response = await api.post('/payments/pass-order', { optionCode: option.code, resumeOrderId });
    result = response.data;
  } catch (error) {
    if (error.response?.status === 404) remember(null);
    throw error;
  }
  if (result.pass) {
    remember(null);
    return result.pass;
  }
  const { order } = result;
  remember(order.orderId);
  const Checkout = await loadRazorpayCheckout();
  const proof = await new Promise((resolve) => {
    const checkout = new Checkout({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: 'BMTC Digital Ticketing',
      description: t('{period} pass', { period: t(option.period) }) + ' · ' + t(option.service),
      theme: { color: '#176c52' },
      handler: resolve,
      modal: { ondismiss: () => resolve(null) },
    });
    checkout.open();
  });
  if (!proof) return null;
  const { data } = await api.post('/payments/pass-order/verify', proof);
  remember(null);
  return data.pass;
}
