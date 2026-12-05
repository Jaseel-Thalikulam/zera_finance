/**
 * WealthOS - Market Data Provider Abstraction
 * Clean interface allowing future integration with NSE/BSE/AMFI/Yahoo/AlphaVantage
 * without coupling core holdings or ledger services to any live vendor.
 */

import { Currency, InvestmentAssetClass } from '@/types/enums';

export interface MarketQuote {
  symbol: string;
  price: string;
  currency: Currency;
  asOfDate: Date;
  source: string;
}

export interface MarketDataProvider {
  readonly providerName: string;
  getLatestQuote(
    symbol: string,
    assetClass: InvestmentAssetClass,
    exchange?: string
  ): Promise<MarketQuote | null>;
}

/**
 * Default Manual Valuation Provider (Phase 6)
 * Never invents synthetic live prices.
 */
export class ManualMarketDataProvider implements MarketDataProvider {
  public readonly providerName = 'MANUAL';

  public async getLatestQuote(): Promise<MarketQuote | null> {
    return null;
  }
}
