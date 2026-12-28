/** CoreSpirit VM resource policy. Compatibility projection of coreSpiritPolicy.ts. */
import { CORE_SPIRIT_POLICY } from './coreSpiritPolicy';
export type CoreSpiritCapability = 'marketData' | 'alert' | 'webhook' | 'ai' | 'drawing' | 'strategySignal';
export interface CoreSpiritSandboxPolicy {maxInstructionsPerBar:number;maxOutputsPerBar:number;maxHistoryBars:number;maxStateEntries:number;maxSourceBytes:number;maxArtifactInstructions:number;allowedCapabilities:readonly CoreSpiritCapability[];}
export const CORE_SPIRIT_DEFAULT_SANDBOX:Readonly<CoreSpiritSandboxPolicy> = CORE_SPIRIT_POLICY.languageSandbox;
export function validateCoreSpiritSandboxPolicy(policy:CoreSpiritSandboxPolicy):string[] {
 const errors:string[]=[];
 if(!Number.isSafeInteger(policy.maxInstructionsPerBar)||policy.maxInstructionsPerBar<100||policy.maxInstructionsPerBar>CORE_SPIRIT_DEFAULT_SANDBOX.maxInstructionsPerBar)errors.push('maxInstructionsPerBar is outside authoritative host policy');
 if(!Number.isSafeInteger(policy.maxOutputsPerBar)||policy.maxOutputsPerBar<100||policy.maxOutputsPerBar>CORE_SPIRIT_DEFAULT_SANDBOX.maxOutputsPerBar)errors.push('maxOutputsPerBar is outside authoritative host policy');
 if(!Number.isSafeInteger(policy.maxHistoryBars)||policy.maxHistoryBars<1||policy.maxHistoryBars>CORE_SPIRIT_DEFAULT_SANDBOX.maxHistoryBars)errors.push('maxHistoryBars is outside authoritative host policy');
 if(!Number.isSafeInteger(policy.maxStateEntries)||policy.maxStateEntries<1||policy.maxStateEntries>CORE_SPIRIT_DEFAULT_SANDBOX.maxStateEntries)errors.push('maxStateEntries is outside authoritative host policy');
 if(!Number.isSafeInteger(policy.maxSourceBytes)||policy.maxSourceBytes<1024||policy.maxSourceBytes>CORE_SPIRIT_DEFAULT_SANDBOX.maxSourceBytes)errors.push('maxSourceBytes is outside authoritative host policy');
 if(!Number.isSafeInteger(policy.maxArtifactInstructions)||policy.maxArtifactInstructions<1||policy.maxArtifactInstructions>CORE_SPIRIT_DEFAULT_SANDBOX.maxArtifactInstructions)errors.push('maxArtifactInstructions is outside authoritative host policy');
 if(!Array.isArray(policy.allowedCapabilities)||policy.allowedCapabilities.some(capability=>!CORE_SPIRIT_DEFAULT_SANDBOX.allowedCapabilities.includes(capability)))errors.push('allowedCapabilities may not expand the authoritative host policy');
 return errors;
}
