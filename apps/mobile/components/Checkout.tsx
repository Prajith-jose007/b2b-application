import React, { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { StripeProvider, useStripe } from '@stripe/stripe-react-native';
import { api } from '../services/api';
export function Checkout({ bookingId }: { bookingId: string }) {
  const [config, setConfig] = useState<{ publishableKey: string; clientSecret: string } | null>(
      null,
    ),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function initialize() {
    setBusy(true);
    try {
      const result = await api<{ publishableKey: string; clientSecret: string }>(
        `/bookings/${bookingId}/payment-intent`,
        { method: 'POST' },
      );
      if (!result.publishableKey) throw new Error('Payment setup is incomplete.');
      setConfig(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View>
      {config ? (
        <StripeProvider publishableKey={config.publishableKey} urlScheme="roam">
          <Payment clientSecret={config.clientSecret} />
        </StripeProvider>
      ) : (
        <Pressable
          onPress={() => void initialize()}
          disabled={busy}
          style={{ backgroundColor: '#365745', padding: 17, borderRadius: 7 }}
        >
          <Text style={{ textAlign: 'center', color: 'white' }}>
            {busy ? 'Preparing checkout…' : 'Continue to secure payment'}
          </Text>
        </Pressable>
      )}
      {!!error && <Text style={{ color: '#a3513b', lineHeight: 21, marginTop: 14 }}>{error}</Text>}
    </View>
  );
}
function Payment({ clientSecret }: { clientSecret: string }) {
  const { initPaymentSheet, presentPaymentSheet } = useStripe(),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  async function pay() {
    setBusy(true);
    try {
      const setup = await initPaymentSheet({
        merchantDisplayName: 'Roam',
        paymentIntentClientSecret: clientSecret,
        returnURL: 'roam://checkout',
        allowsDelayedPaymentMethods: false,
      });
      if (setup.error) throw new Error(setup.error.message);
      const result = await presentPaymentSheet();
      if (result.error) throw new Error(result.error.message);
      setMessage(
        'Payment authorization received. Check your trips for host approval and verified confirmation.',
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View>
      <Pressable
        onPress={() => void pay()}
        disabled={busy}
        style={{ backgroundColor: '#365745', padding: 17, borderRadius: 7 }}
      >
        <Text style={{ color: 'white', textAlign: 'center' }}>
          {busy ? 'Opening secure checkout…' : 'Authorize payment'}
        </Text>
      </Pressable>
      {!!message && (
        <Text style={{ color: '#5b6c50', lineHeight: 22, marginTop: 14 }}>{message}</Text>
      )}
    </View>
  );
}
