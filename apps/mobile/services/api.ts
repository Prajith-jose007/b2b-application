import * as SecureStore from 'expo-secure-store';
import { createClient } from '@rental/api-client';
let token: string | null = null;
export const api = createClient(
  `${process.env.EXPO_PUBLIC_API_ORIGIN || 'http://127.0.0.1:4000'}/api/v1`,
  () => token,
);
export async function restoreToken() {
  token = await SecureStore.getItemAsync('roam.session');
  return token;
}
export async function saveToken(value: string | null) {
  token = value;
  if (value) await SecureStore.setItemAsync('roam.session', value);
  else await SecureStore.deleteItemAsync('roam.session');
}

export const getToken = () => token;

export const imageUrl = (url: string) =>
  url.startsWith('/api/v1/media/images/')
    ? `${process.env.EXPO_PUBLIC_API_ORIGIN || 'http://127.0.0.1:4000'}${url}`
    : url;
