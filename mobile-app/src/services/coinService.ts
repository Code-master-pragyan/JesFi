import { request } from './api';

export interface CoinBalanceResponse {
  balance: number;
  currency: string;
  description: string;
}

export const coinService = {
  /**
   * Fetches server-authoritative JesFi Coins balance (/api/auth/coins).
   */
  async fetchCoinBalance(token: string): Promise<CoinBalanceResponse> {
    if (!token) {
      return {
        balance: 0,
        currency: 'JesFi Coins',
        description: 'Earn coins on your eligible orders and use them to get rewards.',
      };
    }

    try {
      const res = await request('/auth/coins', { method: 'GET' }, token);
      return {
        balance: typeof res?.balance === 'number' ? res.balance : 0,
        currency: res?.currency || 'JesFi Coins',
        description: res?.description || 'Earn coins on your eligible orders and use them to get rewards.',
      };
    } catch {
      // Fallback to 0 if offline or error
      return {
        balance: 0,
        currency: 'JesFi Coins',
        description: 'Earn coins on your eligible orders and use them to get rewards.',
      };
    }
  },

  /**
   * Helper returning just the numeric coin balance.
   */
  async fetchCoins(token: string): Promise<number> {
    const res = await this.fetchCoinBalance(token);
    return res.balance;
  },
};
