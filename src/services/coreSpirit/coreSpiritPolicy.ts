/** Single, versioned authority for CoreSpirit host capability maps and resource ceilings. */
export const CORE_SPIRIT_POLICY_VERSION = 1 as const;
export const CORE_SPIRIT_POLICY = Object.freeze({
 version:CORE_SPIRIT_POLICY_VERSION,
 languageSandbox:Object.freeze({maxInstructionsPerBar:10000,maxOutputsPerBar:10000,maxHistoryBars:60000,maxStateEntries:10000,maxSourceBytes:256*1024,maxArtifactInstructions:10000,allowedCapabilities:Object.freeze(['drawing','strategySignal'] as const)}),
 capabilitySandbox:Object.freeze({
  limits:Object.freeze({maxInstructionsPerRevision:10000,maxDataRequestsPerRevision:10000,maxModelCallsPerRevision:100,maxVisualNodesPerRevision:10000,maxComputeUnitsPerRevision:10000000,maxGpuMemoryBytes:512*1024*1024}),
  targetCapabilities:Object.freeze({
   chart:Object.freeze(['series','visuals','interactive-ui','signals','models','market-data','compute-cpu','compute-wasm','compute-gpu'] as const),
   replay:Object.freeze(['series','visuals','interactive-ui','signals','models','market-data','compute-cpu','compute-wasm','compute-gpu'] as const),
   backtest:Object.freeze(['series','signals','models','strategy-events','order-intents','risk-queries','market-data','compute-cpu','compute-wasm','compute-gpu'] as const),
   scanner:Object.freeze(['series','signals','models','scanner','market-data','compute-cpu','compute-wasm','compute-gpu'] as const),
   alert:Object.freeze(['series','signals','models','webhooks','market-data','compute-cpu'] as const),
   server:Object.freeze(['series','signals','models','webhooks','market-data','compute-cpu','compute-wasm','compute-gpu','ai-invoke'] as const),
   automation:Object.freeze(['series','models','market-data','signals','automation','strategy-events','order-intents','risk-queries','policy-evaluation','webhooks','compute-cpu'] as const),
   research:Object.freeze(['series','signals','models','research-data','market-data','compute-cpu','compute-wasm','compute-gpu'] as const),
  }),
  layerCapabilities:Object.freeze({
   script:Object.freeze(['series','visuals','interactive-ui','signals','market-data','compute-cpu','compute-wasm','compute-gpu'] as const),
   model:Object.freeze(['series','models','research-data','market-data','compute-cpu','compute-wasm','compute-gpu'] as const),
   strategy:Object.freeze(['series','visuals','interactive-ui','signals','models','strategy-events','order-intents','market-data','compute-cpu','compute-wasm','compute-gpu'] as const),
   automation:Object.freeze(['series','models','market-data','signals','automation','strategy-events','order-intents','risk-queries','policy-evaluation','webhooks','compute-cpu','ai-invoke'] as const),
  }),
 }),
 coreScriptCapabilityMap:Object.freeze({'market.tick':'market-data','order.fill':'strategy-events','position.update':'strategy-events','risk.evaluate':'risk-queries','execution.route':'order-intents','webhooks':'webhooks','automation':'automation','ai.invoke':'ai-invoke'} as const),
 forbiddenCapabilities:Object.freeze(['raw-network','filesystem','arbitrary-process','native-call','broker-credentials','direct-broker-api','direct-account-mutation'] as const),
 moduleResources:Object.freeze({maximums:Object.freeze({cpuBudgetMs:30000,memoryBudgetBytes:512*1024*1024,timeoutMs:30000,maxOutputBytes:8*1024*1024,maxCollectionSize:1000000,maxRecursionDepth:128,maxDrawingObjects:10000,maxHistoricalLookback:1000000,maxCalls:100000})}),
});
