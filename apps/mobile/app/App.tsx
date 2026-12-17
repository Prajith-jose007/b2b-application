import { io } from 'socket.io-client';
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  Image,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Linking,
  RefreshControl,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { randomUUID } from 'expo-crypto';
import { StatusBar } from 'expo-status-bar';
import type { Property, User, Booking, Quote, Conversation, Message } from '@rental/types';
import { money } from '@rental/api-client';
import { Checkout } from '../components/Checkout';
import { api, restoreToken, saveToken, getToken, imageUrl } from '../services/api';
type Tab = 'Explore' | 'Saved' | 'Trips' | 'Messages' | 'Account';
export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.safe}>
        <StatusBar style="dark" />
        <Marketplace />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
function Marketplace() {
  const [tab, setTab] = useState<Tab>('Explore'),
    [user, setUser] = useState<User | null>(null),
    [selected, setSelected] = useState<Property | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    restoreToken()
      .then(async (t) => {
        if (t)
          try {
            setUser(await api('/auth/me'));
          } catch {
            await saveToken(null);
          }
      })
      .catch((e) => setError(e.message));
  }, []);
  return (
    <>
      <View style={s.header}>
        <Text style={s.brand}>⌁ roam</Text>
        <Text style={s.tag}>FIND YOUR SOMEWHERE</Text>
      </View>
      {error && <Text style={s.error}>{error}</Text>}
      <View style={{ flex: 1 }}>
        {selected ? (
          <Detail
            property={selected}
            user={user}
            setUser={setUser}
            back={() => setSelected(null)}
            signin={() => {
              setSelected(null);
              setTab('Account');
            }}
          />
        ) : tab === 'Explore' || tab === 'Saved' ? (
          <Explore saved={tab === 'Saved'} user={user} select={setSelected} />
        ) : tab === 'Trips' ? (
          <Trips user={user} />
        ) : tab === 'Messages' ? (
          <Inbox user={user} />
        ) : (
          <Account user={user} setUser={setUser} />
        )}
      </View>
      <View style={s.nav}>
        {(['Explore', 'Saved', 'Trips', 'Messages', 'Account'] as Tab[]).map((t) => (
          <Pressable
            key={t}
            onPress={() => {
              setSelected(null);
              setTab(t);
            }}
            style={s.navItem}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t }}
          >
            <Text style={[s.navText, tab === t && s.navActive]}>{t}</Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}
function Explore({
  saved,
  user,
  select,
}: {
  saved: boolean;
  user: User | null;
  select: (p: Property) => void;
}) {
  const [items, setItems] = useState<Property[]>([]),
    [search, setSearch] = useState(''),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  async function load() {
    if (saved && !user) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setItems(
        await api(saved ? '/wishlists' : `/properties?search=${encodeURIComponent(search)}`),
      );
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [saved, user]);
  return (
    <ScrollView
      contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={s.eyebrow}>{saved ? 'SOMEWHERE, SOMEDAY' : 'LESS ORDINARY. MORE YOU.'}</Text>
      <Text style={s.title}>{saved ? 'Your little daydreams.' : 'Find your\nsomewhere.'}</Text>
      {!saved && (
        <View style={s.search}>
          <TextInput
            style={{ flex: 1 }}
            placeholder="Where would you like to go?"
            value={search}
            onChangeText={setSearch}
            onSubmitEditing={() => void load()}
            accessibilityLabel="Destination"
          />
          <Pressable onPress={() => void load()}>
            <Text style={s.link}>Search ↗</Text>
          </Pressable>
        </View>
      )}
      {error && <Text style={s.error}>{error}</Text>}
      {loading ? (
        <ActivityIndicator color="#365745" />
      ) : !items.length ? (
        <Text style={s.muted}>
          {saved && !user
            ? 'Sign in to see your saved places.'
            : 'No stays found. Try another destination.'}
        </Text>
      ) : (
        items.map((p) => (
          <Pressable key={p.id} style={s.card} onPress={() => select(p)}>
            <Image source={{ uri: imageUrl(p.images[0]) }} style={s.cardImage} />
            <View style={s.row}>
              <Text style={s.muted}>
                {p.area ? `${p.area}, ` : ''}
                {p.city}, {p.country}
              </Text>
              <Text style={s.label}>{p.rating?.toFixed(2) || 'New'} ★</Text>
            </View>
            <Text style={s.cardTitle}>{p.title}</Text>
            <Text style={s.muted}>
              {p.guests} guests · {p.bedrooms === 0 ? 'Studio' : `${p.bedrooms} bedrooms`} ·{' '}
              {p.beds} beds · {p.bathrooms} bathrooms
            </Text>
            <Text style={s.price}>
              {money(p.nightlyPrice, p.currency)} <Text style={s.muted}>/ night</Text>
            </Text>
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}
function Detail({
  property: p,
  user,
  setUser,
  back,
  signin,
}: {
  property: Property;
  user: User | null;
  setUser: (user: User | null) => void;
  back: () => void;
  signin: () => void;
}) {
  const [start, setStart] = useState(''),
    [end, setEnd] = useState(''),
    [guests, setGuests] = useState('2'),
    [contactName, setContactName] = useState(user?.name || ''),
    [contactEmail, setContactEmail] = useState(user?.email || ''),
    [contactPhone, setContactPhone] = useState(''),
    [quote, setQuote] = useState<Quote | null>(null),
    [booking, setBooking] = useState<Booking | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function calculate() {
    if (!contactName.trim() || !contactEmail.trim() || !contactPhone.trim()) {
      setError('Enter your name, email, and phone number to continue.');
      return;
    }
    setBusy(true);
    try {
      setQuote(
        await api('/quotes', {
          method: 'POST',
          body: JSON.stringify({
            propertyId: p.id,
            checkIn: start,
            checkOut: end,
            guests: Number(guests),
            contactName: contactName || user?.name,
            contactEmail: contactEmail || user?.email,
            contactPhone,
          }),
        }),
      );
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function reserve() {
    setBusy(true);
    try {
      const held = await api<Booking & { guestSessionToken?: string }>('/booking-holds', {
          method: 'POST',
          headers: {
            'Idempotency-Key': `mobile-${quote!.id}`,
            'X-Client-Platform': 'mobile',
          },
          body: JSON.stringify({ quoteId: quote!.id }),
        });
      if (held.guestSessionToken) {
        await saveToken(held.guestSessionToken);
        setUser(await api<User>('/auth/me'));
      }
      setBooking(held);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ScrollView contentContainerStyle={s.content}>
      <Pressable onPress={back}>
        <Text style={s.link}>← Back to the collection</Text>
      </Pressable>
      <Image
        source={{ uri: imageUrl(p.images[0]) }}
        style={[s.cardImage, { marginTop: 22, height: 280 }]}
      />
      <Text style={[s.title, { fontSize: 33, marginTop: 25 }]}>{p.title}</Text>
      <Text style={s.muted}>
        {p.city} · {p.guests} guests · {p.bedrooms === 0 ? 'Studio' : `${p.bedrooms} bedrooms`} ·{' '}
        {p.beds} beds · {p.bathrooms} bathrooms
      </Text>
      <Text style={s.paragraph}>{p.description}</Text>
      <Text style={s.cardTitle}>The little things, taken care of.</Text>
      <Text style={s.paragraph}>{p.amenities.join(' · ')}</Text>
      <Pressable
        onPress={async () => {
          if (!user) {
            signin();
            return;
          }
          try {
            await api(`/wishlists/${p.id}`, { method: 'PUT' });
            Alert.alert('Saved', 'This stay is in your wishlist.');
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        <Text style={s.link}>♡ Save this stay</Text>
      </Pressable>
      <View style={s.panel}>
        <Text style={s.price}>{money(p.nightlyPrice, p.currency)} / night</Text>
        {booking ? (
          <>
            <Text style={s.cardTitle}>Your dates are held.</Text>
            <Text style={s.paragraph}>
              Your stay is not yet confirmed. Finish secure payment before the hold expires.
            </Text>
            <Checkout bookingId={booking.id} />
          </>
        ) : (
          <>
            <Field
              label="Check-in (YYYY-MM-DD)"
              value={start}
              onChangeText={(v) => {
                setStart(v);
                setQuote(null);
              }}
            />
            <Field
              label="Check-out (YYYY-MM-DD)"
              value={end}
              onChangeText={(v) => {
                setEnd(v);
                setQuote(null);
              }}
            />
            <Field
              label="Guests"
              value={guests}
              onChangeText={(v) => {
                setGuests(v);
                setQuote(null);
              }}
              numeric
            />
            <Field
              label="Your name"
              value={contactName || user?.name || ''}
              onChangeText={(v) => {
                setContactName(v);
                setQuote(null);
              }}
            />
            <Field
              label="Email address"
              value={contactEmail || user?.email || ''}
              onChangeText={(v) => {
                setContactEmail(v);
                setQuote(null);
              }}
              keyboardType="email-address"
            />
            <Field
              label="Phone number"
              value={contactPhone}
              onChangeText={(v) => {
                setContactPhone(v);
                setQuote(null);
              }}
              keyboardType="phone-pad"
            />
            <Action
              label={busy ? 'Checking…' : 'Check availability'}
              onPress={() => void calculate()}
              disabled={busy}
            />
            {quote && (
              <>
                <Text style={s.paragraph}>
                  {quote.nights} nights: {money(quote.subtotal, quote.currency)}
                  {'\n'}Cleaning: {money(quote.cleaningFee, quote.currency)}
                  {'\n'}Service fee: {money(quote.serviceFee, quote.currency)}
                  {quote.repeatGuestDiscount > 0
                    ? `\nRepeat guest discount (10%): −${money(quote.repeatGuestDiscount, quote.currency)}`
                    : ''}
                </Text>
                <Text style={s.price}>Total {money(quote.total, quote.currency)}</Text>
                <Action label="Reserve dates" onPress={() => void reserve()} disabled={busy} />
              </>
            )}
          </>
        )}
        {error && <Text style={s.error}>{error}</Text>}
      </View>
    </ScrollView>
  );
}
function Trips({ user }: { user: User | null }) {
  const [items, setItems] = useState<Booking[]>([]),
    [error, setError] = useState('');
  async function load() {
    if (user)
      try {
        setItems(await api('/bookings'));
      } catch (e) {
        setError((e as Error).message);
      }
  }
  useEffect(() => {
    void load();
  }, [user]);
  return (
    <ScrollView contentContainerStyle={s.content}>
      <Text style={s.eyebrow}>THE PLACES YOU'LL GO</Text>
      <Text style={s.title}>Your next chapter.</Text>
      {!user && <Text style={s.muted}>Sign in to see your trips.</Text>}
      {error && <Text style={s.error}>{error}</Text>}
      {items.map((b) => (
        <View style={s.card} key={b.id}>
          <Image source={{ uri: imageUrl(b.property.images[0]) }} style={s.cardImage} />
          <Text style={s.eyebrow}>{b.state.replaceAll('_', ' ')}</Text>
          <Text style={s.cardTitle}>{b.property.title}</Text>
          <Text style={s.paragraph}>
            {b.checkIn.slice(0, 10)} — {b.checkOut.slice(0, 10)}
            {'\n'}
            {money(b.total, b.currency)} total
          </Text>
          {['PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED'].includes(b.state) && (
            <Pressable
              onPress={() =>
                Alert.alert('Cancel reservation?', 'Eligible payments will be refunded.', [
                  { text: 'Keep stay', style: 'cancel' },
                  {
                    text: 'Cancel stay',
                    style: 'destructive',
                    onPress: async () => {
                      try {
                        await api(`/bookings/${b.id}/cancel`, { method: 'POST' });
                        await load();
                      } catch (e) {
                        setError((e as Error).message);
                      }
                    },
                  },
                ])
              }
            >
              <Text style={s.link}>Cancel reservation</Text>
            </Pressable>
          )}
        </View>
      ))}
    </ScrollView>
  );
}
function Inbox({ user }: { user: User | null }) {
  const [items, setItems] = useState<Conversation[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [messages, setMessages] = useState<Message[]>([]),
    [body, setBody] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    if (user)
      api<Conversation[]>('/conversations')
        .then(setItems)
        .catch((e) => setError(e.message));
  }, [user]);
  useEffect(() => {
    if (!selected) return;
    const load = () =>
      api<Message[]>(`/conversations/${selected}/messages`)
        .then(setMessages)
        .catch((e) => setError(e.message));
    void load();
    const socket = io(`${process.env.EXPO_PUBLIC_API_ORIGIN || 'http://127.0.0.1:4000'}/messages`, {
      path: '/api/socket.io',
      auth: { token: getToken() },
    });
    socket.on('connect', () => socket.emit('conversation.join', selected));
    socket.on('message.created', () => void load());
    const timer = setInterval(() => void load(), 5000);
    return () => {
      socket.disconnect();
      clearInterval(timer);
    };
  }, [selected]);
  return (
    <ScrollView contentContainerStyle={s.content}>
      <Text style={s.title}>A friendly hello.</Text>
      {error && <Text style={s.error}>{error}</Text>}
      {!user && <Text style={s.muted}>Sign in to see your conversations.</Text>}
      {selected ? (
        <>
          <Pressable onPress={() => setSelected(null)}>
            <Text style={s.link}>← All conversations</Text>
          </Pressable>
          {messages.map((m) => (
            <View
              key={m.id}
              style={[s.panel, { backgroundColor: m.senderId === user?.id ? '#e7efdf' : 'white' }]}
            >
              <Text style={s.label}>{m.sender.name}</Text>
              <Text style={s.paragraph}>{m.body}</Text>
            </View>
          ))}
          <Field label="Your message" value={body} onChangeText={setBody} />
          <Action
            label="Send message"
            onPress={async () => {
              if (!body.trim()) return;
              try {
                const m = await api<Message>(`/conversations/${selected}/messages`, {
                  method: 'POST',
                  body: JSON.stringify({ body, clientMessageId: randomUUID() }),
                });
                setMessages((v) => [...v, m]);
                setBody('');
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          />
        </>
      ) : (
        items.map((c) => (
          <Pressable key={c.id} style={s.panel} onPress={() => setSelected(c.id)}>
            <Text style={s.cardTitle}>{c.booking.property.title}</Text>
            <Text style={s.muted}>Open conversation ↗</Text>
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}
function Account({ user, setUser }: { user: User | null; setUser: (u: User | null) => void }) {
  const [register, setRegister] = useState(false),
    [name, setName] = useState(''),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [hostBookings, setHostBookings] = useState<Booking[]>([]);
  useEffect(() => {
    if (user?.role === 'HOST')
      api<Booking[]>('/host/bookings')
        .then(setHostBookings)
        .catch((e) => setError(e.message));
  }, [user]);
  async function login() {
    setBusy(true);
    try {
      const data = await api<{ user: User; token: string }>(
        `/auth/mobile/${register ? 'register' : 'login'}`,
        {
          method: 'POST',
          body: JSON.stringify(register ? { name, email, password } : { email, password }),
        },
      );
      await saveToken(data.token);
      setUser(data.user);
      setPassword('');
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ScrollView contentContainerStyle={s.content}>
      <Text style={s.eyebrow}>MAKE YOURSELF AT HOME</Text>
      <Text style={s.title}>
        {user ? `Hello, ${user.name.split(' ')[0]}.` : 'Good to see you.'}
      </Text>
      {user ? (
        <>
          <Text style={s.paragraph}>
            {user.email}
            {'\n'}
            {user.role}
          </Text>
          <Action
            label="Open full host workspace"
            onPress={() =>
              void Linking.openURL(
                `${process.env.EXPO_PUBLIC_WEB_ORIGIN || 'http://localhost:3000'}/host`,
              )
            }
          />
          {hostBookings.map((b) => (
            <View key={b.id} style={s.panel}>
              <Text style={s.cardTitle}>{b.property.title}</Text>
              <Text style={s.paragraph}>
                {b.guest?.name} · {b.state}
                {'\n'}
                {b.checkIn.slice(0, 10)} — {b.checkOut.slice(0, 10)}
              </Text>
              {b.state === 'PENDING_APPROVAL' && (
                <View style={s.row}>
                  {['approve', 'decline'].map((action) => (
                    <Pressable
                      key={action}
                      onPress={async () => {
                        try {
                          await api(`/host/bookings/${b.id}/${action}`, { method: 'POST' });
                          setHostBookings(await api('/host/bookings'));
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      <Text style={s.link}>{action}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          ))}
          <Pressable
            onPress={async () => {
              try {
                await api('/auth/logout', { method: 'POST' });
              } finally {
                await saveToken(null);
                setUser(null);
              }
            }}
          >
            <Text style={[s.link, { marginTop: 25 }]}>Sign out</Text>
          </Pressable>
        </>
      ) : (
        <>
          {register && <Field label="Your name" value={name} onChangeText={setName} />}
          <Field label="Email" value={email} onChangeText={setEmail} />
          <Field label="Password" value={password} onChangeText={setPassword} secure />
          <Action
            label={busy ? 'One moment…' : register ? 'Create account' : 'Sign in'}
            onPress={() => void login()}
            disabled={busy}
          />
          <Pressable
            onPress={() => {
              setRegister(!register);
              setError('');
            }}
          >
            <Text style={[s.link, { marginTop: 25 }]}>
              {register ? 'Already have an account? Sign in' : 'New here? Create an account'}
            </Text>
          </Pressable>
        </>
      )}
      {error && <Text style={s.error}>{error}</Text>}
    </ScrollView>
  );
}
function Field({
  label,
  value,
  onChangeText,
  secure,
  numeric,
  keyboardType,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  secure?: boolean;
  numeric?: boolean;
  keyboardType?: 'email-address' | 'phone-pad';
}) {
  return (
    <View style={{ marginBottom: 17 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={s.input}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={secure}
        keyboardType={numeric ? 'number-pad' : keyboardType || 'default'}
        autoCapitalize="none"
      />
    </View>
  );
}
function Action({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      style={[s.button, disabled && { opacity: 0.5 }]}
      onPress={onPress}
      disabled={disabled}
    >
      <Text style={s.buttonText}>{label}</Text>
    </Pressable>
  );
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#faf9f6' },
  header: {
    padding: 20,
    borderBottomWidth: 1,
    borderColor: '#e2e5da',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: { fontSize: 33, fontWeight: '700', letterSpacing: -1.5, color: '#365745' },
  tag: { fontSize: 8, letterSpacing: 1.3, color: '#7e8975' },
  content: { padding: 23, paddingBottom: 45 },
  eyebrow: { fontSize: 9, letterSpacing: 1.8, color: '#7d8c70', marginBottom: 14, marginTop: 20 },
  title: {
    fontFamily: 'Georgia',
    fontSize: 43,
    lineHeight: 48,
    color: '#2c4033',
    marginBottom: 25,
  },
  search: {
    flexDirection: 'row',
    padding: 17,
    borderWidth: 1,
    borderColor: '#dce1d4',
    borderRadius: 9,
    backgroundColor: 'white',
    marginBottom: 30,
  },
  card: { marginBottom: 30 },
  cardImage: { width: '100%', height: 230, borderRadius: 12, backgroundColor: '#dde4d5' },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 13,
    gap: 10,
  },
  muted: { fontSize: 12, color: '#87917e', lineHeight: 19 },
  cardTitle: { fontFamily: 'Georgia', fontSize: 25, color: '#2c4033', marginBottom: 10 },
  price: { fontSize: 19, color: '#365745', marginTop: 12, marginBottom: 15 },
  link: { color: '#365745', fontSize: 13, fontWeight: '600' },
  paragraph: { fontSize: 13, color: '#7b8771', lineHeight: 23, marginVertical: 18 },
  panel: {
    padding: 22,
    borderWidth: 1,
    borderColor: '#dce2d2',
    backgroundColor: 'white',
    borderRadius: 12,
    marginVertical: 22,
  },
  label: { fontSize: 11, color: '#4b5f40', marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderColor: '#dce2d2',
    backgroundColor: 'white',
    padding: 14,
    borderRadius: 7,
    color: '#2c4033',
  },
  button: { backgroundColor: '#365745', padding: 16, borderRadius: 7, alignItems: 'center' },
  buttonText: { color: 'white', fontSize: 13, fontWeight: '600' },
  error: { color: '#a3513b', fontSize: 12, lineHeight: 20, marginVertical: 12 },
  nav: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderColor: '#dce2d2',
    paddingVertical: 18,
    backgroundColor: '#faf9f6',
  },
  navItem: { flex: 1, alignItems: 'center' },
  navText: { fontSize: 11, color: '#959e8b' },
  navActive: { color: '#365745', fontWeight: '700' },
});
