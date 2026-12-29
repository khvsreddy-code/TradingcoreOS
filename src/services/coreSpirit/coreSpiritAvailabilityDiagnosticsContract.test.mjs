import assert from 'node:assert/strict';
import {getCoreSpiritAvailabilityDiagnostics,getCoreSpiritEditorPreviewSnapshot,getCoreSpiritEditorSnapshot} from './languageService.ts';

const source=[
  'let hidden = "ta.macd(close, 12)"',
  '// ta.macd(close, 12)',
  'let unsupported = ta.macd(close, 12)',
  'let external = request.security("NSE:NIFTY50-INDEX", "5m", close)',
].join('\n');
const diagnostics=getCoreSpiritAvailabilityDiagnostics(source);
const macd=diagnostics.find(item=>item.message.includes('ta.macd'));
const request=diagnostics.find(item=>item.message.includes('request.security'));
assert.ok(macd,'catalog-only builtin calls must warn');
assert.equal(macd.line,3,'comments and strings must not produce diagnostics');
assert.ok(macd.message.includes('catalog-only'));
assert.ok(request,'host-bound calls must explain their host requirement');
assert.equal(request.line,4);
assert.equal(request.severity,'warning');
assert.equal(diagnostics.length,2,'comments and string literals must be ignored');
assert.equal(getCoreSpiritEditorPreviewSnapshot(source).diagnostics.length,2);
assert.equal(getCoreSpiritEditorSnapshot(source).diagnostics.filter(item=>item.message.includes('catalog-only')||item.message.includes('host capability')).length,2);
console.log('CORESPIRIT_FEATURE_AVAILABILITY_DIAGNOSTICS_OK');
