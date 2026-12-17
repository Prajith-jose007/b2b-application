'use client';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

type Currency = 'AED' | 'USD' | 'EUR' | 'GBP';
type CurrencyContextValue = {
  currency: Currency;
  setCurrency: (currency: Currency) => void;
  format: (minor: number, sourceCurrency?: string) => string;
  rateDate: string;
  rateSource: 'live' | 'cached' | 'fallback';
};
const symbols: Record<string, string> = { AED: 'د.إ.', USD: '$', EUR: '€', GBP: '£' };
// Offline reference snapshot: CBUAE USD/AED peg plus reference rates from 17 Nov 2026.
const FALLBACK_DATE = '2026-11-17';
const FALLBACK_RATES = { USD: 1, AED: 3.6725, EUR: 1 / 1.1165, GBP: 0.75516 };
const Context = createContext<CurrencyContextValue>({
  currency: 'USD',
  setCurrency: () => {},
  format: (minor, currency = 'USD') => formatMoney(minor, currency),
  rateDate: '',
  rateSource: 'fallback',
});

function localeCurrency(): Currency {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale;
  const region = locale.split('-').find((part) => /^[A-Z]{2}$/.test(part));
  if (region === 'AE') return 'AED';
  if (region === 'GB') return 'GBP';
  if (region && ['AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK'].includes(region)) return 'EUR';
  return 'USD';
}

function formatMoney(minor: number, currency: string) {
  const amount = new Intl.NumberFormat(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);
  const symbol = symbols[currency];
  return symbol ? `${symbol}\u00a0${amount}` : `${currency}\u00a0${amount}`;
}

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [currency, setCurrencyState] = useState<Currency>('USD');
  const [rates, setRates] = useState<Record<string, number>>(FALLBACK_RATES);
  const [rateDate, setRateDate] = useState(FALLBACK_DATE);
  const [rateSource, setRateSource] = useState<'live' | 'cached' | 'fallback'>('fallback');

  useEffect(() => {
    const saved = localStorage.getItem('roam-display-currency') as Currency | null;
    setCurrencyState(saved && ['AED', 'USD', 'EUR', 'GBP'].includes(saved) ? saved : localeCurrency());
    try {
      const cached = JSON.parse(localStorage.getItem('roam-exchange-rates') || 'null') as {
        rates?: Record<string, number>;
        date?: string;
      } | null;
      if (cached?.rates?.AED && cached.rates.EUR && cached.rates.GBP) {
        setRates({ USD: 1, ...cached.rates });
        setRateSource('cached');
        if (cached.date) setRateDate(cached.date);
      }
      if (cached?.date) setRateDate(cached.date);
    } catch {
      localStorage.removeItem('roam-exchange-rates');
    }
    async function loadRates() {
      try {
        let response = await fetch('/rates');
        if (!response.ok) {
          response = await fetch(
            'https://api.frankfurter.dev/v1/latest?base=USD&symbols=AED,EUR,GBP',
          );
        }
        if (!response.ok) throw new Error('Exchange rates are unavailable');
        const data = (await response.json()) as {
          rates?: Record<string, number>;
          date?: string;
        };
        if (!data.rates?.AED || !data.rates.EUR || !data.rates.GBP)
          throw new Error('Exchange rate response is incomplete');
        setRates({ USD: 1, ...data.rates });
        setRateSource('live');
        if (data.date) setRateDate(data.date);
        localStorage.setItem('roam-exchange-rates', JSON.stringify(data));
      } catch {
        // Keep the latest cached or bundled reference rates when offline.
      }
    }
    void loadRates();
  }, []);

  function setCurrency(next: Currency) {
    setCurrencyState(next);
    localStorage.setItem('roam-display-currency', next);
  }

  const value = useMemo<CurrencyContextValue>(() => ({
    currency,
    setCurrency,
    rateDate,
    rateSource,
    format: (minor, source = 'USD') => {
      if (currency === source) return formatMoney(minor, currency);
      const sourceRate = rates[source];
      const targetRate = rates[currency];
      if (!sourceRate || !targetRate) return `${symbols[currency]}\u00a0unavailable`;
      return formatMoney((minor / sourceRate) * targetRate, currency);
    },
  }), [currency, rates, rateDate, rateSource]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useCurrency() {
  return useContext(Context);
}

