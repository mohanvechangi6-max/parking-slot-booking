let loader = null;

const loadCheckoutScript = () => {
  if (window.Razorpay) return Promise.resolve();
  if (!loader) {
    loader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => { loader = null; reject(new Error('Could not load Razorpay Checkout. Check your connection and try again.')); };
      document.body.appendChild(script);
    });
  }
  return loader;
};

/**
 * Opens Razorpay Checkout. Resolves with the handler payload on success,
 * rejects with { reason, payload } on failure, or { dismissed: true } when closed.
 * The payload must be verified by the server; it is never trusted here.
 */
export const openRazorpayCheckout = async (checkout) => {
  await loadCheckoutScript();
  return new Promise((resolve, reject) => {
    let settled = false;
    const instance = new window.Razorpay({
      key: checkout.keyId,
      order_id: checkout.orderId,
      amount: checkout.amount,
      currency: checkout.currency,
      name: checkout.name,
      description: checkout.description,
      prefill: checkout.prefill,
      theme: { color: '#1d4f9f' },
      handler: (response) => { settled = true; resolve(response); },
      modal: {
        ondismiss: () => { if (!settled) reject({ dismissed: true }); },
        confirm_close: true,
      },
    });
    instance.on('payment.failed', (response) => {
      settled = true;
      reject({
        reason: response.error?.description || 'Payment failed.',
        payload: { razorpay_order_id: checkout.orderId, razorpay_payment_id: response.error?.metadata?.payment_id },
      });
      instance.close();
    });
    instance.open();
  });
};
