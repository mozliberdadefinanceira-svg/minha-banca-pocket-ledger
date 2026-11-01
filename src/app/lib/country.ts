import { 
  getLocaleConfig, 
  formatCurrency as serviceFormatCurrency, 
  formatCurrencyWithSymbol as serviceFormatCurrencyWithSymbol,
  formatNumber,
  formatQty,
  roundAmount
} from '../services/localeService';

export const ADMIN_PHONE = '+258840773823';
export const ADMIN_PHONES = ['+258840000000', '+5511999999999', '+258840773823'];

export type CountryCode = 'MZ' | 'BR';

export interface CountryConfig {
  code: CountryCode;
  name: string;
  flag: string;
  phonePrefix: string;
  phoneLength: number; // excluding prefix
  currencySymbol: string;
  currencyCode: string;
  labels: {
    businessType: string;
  };
}

export const COUNTRIES: Record<CountryCode, CountryConfig> = {
  MZ: {
    code: 'MZ',
    name: 'Moçambique',
    flag: '🇲🇿',
    phonePrefix: '+258',
    phoneLength: 9,
    currencySymbol: 'MZN',
    currencyCode: 'MZN',
    labels: {
      businessType: 'banca'
    }
  },
  BR: {
    code: 'BR',
    name: 'Brasil',
    flag: '🇧🇷',
    phonePrefix: '+55',
    phoneLength: 11,
    currencySymbol: 'R$',
    currencyCode: 'BRL',
    labels: {
      businessType: 'loja'
    }
  }
};

export function getCountryConfig(countryCode?: CountryCode): CountryConfig {
  return COUNTRIES[countryCode || 'MZ']; // Default to MZ
}

export { formatNumber, roundAmount, formatQty };

export function formatCurrency(amount: number, countryCode?: string): string {
  return serviceFormatCurrency(amount, countryCode);
}

export function formatCurrencyWithSymbol(amount: number, countryCode?: string): string {
  return serviceFormatCurrencyWithSymbol(amount, countryCode);
}

export function getCurrencyLabel(countryCode?: string): string {
    return getLocaleConfig(countryCode).currencySymbol;
}

export function getBusinessLabel(countryCode?: string): string {
    return getLocaleConfig(countryCode).businessLabel;
}
