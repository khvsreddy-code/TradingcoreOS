import type {CoreSpiritAuthoringLevel} from './coreSpiritExecutionModel';

/**
 * One source language, four progressively exposed authoring views.
 * Beginner is the compact edition@1.2 surface and uses the same compiler as every level.
 */
export const CORE_SPIRIT_BEGINNER_STARTER = `edition@1.2

let fast = ta.ema(close, 9)
let slow = ta.ema(close, 21)

when fast > slow:
    show signal("BUY")

show line(fast)
show line(slow)
`;

export const CORE_SPIRIT_LEVEL_STARTERS:Readonly<Record<CoreSpiritAuthoringLevel,string>>=Object.freeze({
  beginner:CORE_SPIRIT_BEGINNER_STARTER,
  trader:`edition@1.2

strategy "NIFTY Relative Strength":
    initialCapital = 100000
    commission = 0.05
    slippage = 2
    processOrdersOnClose = true
    pyramiding = 0

data nifty = market("NSE:NIFTY50", "5m")
data bank = market("NSE:BANKNIFTY", "15m")

let trend = ta.ema(nifty.close, 50)
let strength = ta.rsi(nifty.close, 14)
let relative = nifty.close / bank.close

when trend > trend[1] and strength > 55 and relative > relative[20]:
    signal("LONG")

show line(trend)`,
  quant:`edition@1.2

let returns = log(close / close[1])
let zScore = zscore(returns, 100)
let betaValue = beta(returns, market("NSE:NIFTY50").returns, 252)
let regimeFeatures = regime.detect(
    volatility = stdev(returns(close), 20),
    trend = trendStrength(close, 50)
)

model alpha {
    features:
        zScore,
        betaValue,
        regimeFeatures,
        volume.zscore(100)
    target:
        forward_return(20)
}

backtest alpha
    from "2018-01-01"
    to "2026-01-01"

evaluate {
    sharpe
    sortino
    max_drawdown
    turnover
    hit_rate
    profit_factor
    exposure
}`,
  system:`edition@1.2
requires execution.route
requires risk.evaluate
requires automation

data nifty = market("NSE:NIFTY50", "5m")
let trend = ta.ema(nifty.close, 50)
let volatility = stats.stdev(returns(nifty), 50)
let momentum = ta.rsi(nifty.close, 14)

model trendModel {
    inputs:
        trend,
        volatility,
        momentum
    predict:
        forward_return(10)
}

let prediction: prediction<float> = trendModel.predict()
let confidence: probability = trendModel.probability()
show line(prediction)

when prediction > 0.70:
    signal("LONG")

on signal("LONG") {
    if (risk.allowed()) {
        automation.notify("High-confidence bullish regime")
        automation.route("execution.long")
    }
}`,

});

export const CORE_SPIRIT_LEVEL_GUIDANCE:Readonly<Record<CoreSpiritAuthoringLevel,string>>=Object.freeze({
  beginner:'Read market series, calculate values, write readable conditions, display plots and emit deterministic signals.',
  trader:'Work with multiple symbols and timeframes, inspect strategy conditions and evaluate bar confirmation, warm-up, commission and slippage.',
  quant:'Build statistical features, structured numerical transforms and model/research workflows. Separate training, validation and holdout periods.',
  system:'Compose event handlers, declared capabilities, foreign-module contracts and deployment workflows. The view never grants permissions; host policy remains authoritative.',
});

export const CORE_SPIRIT_EDITOR_EXAMPLES:ReadonlyArray<readonly [string,string]>=Object.freeze([
  ['Trend',CORE_SPIRIT_BEGINNER_STARTER],
  ['RSI recovery',`edition@1.2

let strength = ta.rsi(close, 14)

when strength crossesAbove 30:
    show signal("RSI RECOVERY")

show line(strength)
`],
  ['Range levels',`edition@1.2

let rangeHigh = ta.highest(high, 20)
let rangeLow = ta.lowest(low, 20)

show line(rangeHigh)
show line(rangeLow)
`],
]);
