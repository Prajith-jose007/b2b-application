'use client';
import { useMemo, useState } from 'react';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { api } from '@/lib/client';
function PaymentForm({ bookingId, onAuthorized }: { bookingId: string; onAuthorized?: () => void }) {
  const stripe = useStripe(),
    elements = useElements(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <form
      className="form-stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!stripe || !elements) return;
        setBusy(true);
        const result = await stripe.confirmPayment({
          elements,
          redirect: 'if_required',
          confirmParams: { return_url: `${window.location.origin}/trips?booking=${bookingId}` },
        });
        if (result.error) setError(result.error.message || 'Payment could not be completed.');
        else if (result.paymentIntent?.status === 'requires_capture' || result.paymentIntent?.status === 'succeeded') onAuthorized?.();
        setBusy(false);
      }}
    >
      <PaymentElement />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="button" disabled={!stripe || busy}>
        {busy ? 'Authorizing…' : 'Authorize payment'}
      </button>
      <p className="booking-note">
        Your bank processes the payment securely. Confirmation appears in your trips after payment
        verification.
      </p>
    </form>
  );
}
export function Checkout({ bookingId, onAuthorized }: { bookingId: string; onAuthorized?: () => void }) {
  const [config, setConfig] = useState<{ clientSecret: string; publishableKey: string } | null>(
      null,
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const stripe = useMemo(() => (config ? loadStripe(config.publishableKey) : null), [config]);
  async function initialize() {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ clientSecret: string; publishableKey: string }>(
        `/bookings/${bookingId}/payment-intent`,
        { method: 'POST' },
      );
      if (!result.publishableKey) throw new Error('Payment publishable key is missing.');
      setConfig(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {config && stripe ? (
        <Elements
          stripe={stripe}
          options={{
            clientSecret: config.clientSecret,
            appearance: {
              theme: 'stripe',
              variables: { colorPrimary: '#9b6b08', borderRadius: '6px' },
            },
          }}
        >
          <PaymentForm bookingId={bookingId} onAuthorized={onAuthorized} />
        </Elements>
      ) : (
        <button className="button" onClick={() => void initialize()} disabled={busy}>
          {busy ? 'Preparing secure checkout…' : 'Continue to secure payment'}
        </button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
