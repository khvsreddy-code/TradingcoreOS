import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {
  CORE_SPIRIT_DRAWING_NAMESPACE_REQUIREMENTS,
  CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS,
  CORE_SPIRIT_SEMANTIC_CONFORMANCE_DIMENSIONS,
  validateCoreSpiritNativeLanguageSurface,
} from './nativeLanguageSurface.ts';
import {CORE_SPIRIT_LIBRARY_NAMESPACE_ENTRIES,resolveCoreSpiritLibraryCall} from './standardLibraryNamespaces.ts';

assert.deepEqual(validateCoreSpiritNativeLanguageSurface(),[]);
const qualifiedNames=CORE_SPIRIT_LIBRARY_NAMESPACE_ENTRIES.map(entry=>entry.qualifiedName);
assert.equal(new Set(qualifiedNames).size,qualifiedNames.length,
  'namespace-qualified builtin names must be unique so later entries cannot silently shadow canonical semantics');
assert.equal(resolveCoreSpiritLibraryCall('stats','mean')?.entry.canonicalBuiltin,'stats.mean',
  'stats.mean must preserve its descriptive-statistics runtime name rather than shadowing the rolling-series mean');

const requiredNamespaces=['ta','math','array','matrix','map','str','color','input','request','time','syminfo','timeframe','barstate','strategy','log'];
assert.deepEqual(CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS.map(item=>item.namespace),requiredNamespaces,
  'every requested standard namespace must have an explicit maturity record');
assert.equal(new Set(CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS.map(item=>item.id)).size,
  CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS.length,'native namespace requirement IDs must be unique');
assert.deepEqual(CORE_SPIRIT_SEMANTIC_CONFORMANCE_DIMENSIONS,[
  'canonical-signature-and-qualifiers',
  'historical-warmup-and-first-valid-value',
  'missing-value-propagation',
  'conditional-and-nested-scope-call-identity',
  'historical-realtime-revision-parity',
  'rollback-commit-and-reload-determinism',
  'resource-bounds-and-diagnostic-behavior',
]);
for(const requirement of CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS){
  assert.notEqual(requirement.status,'conformant',
    requirement.namespace+' cannot claim namespace-wide conformance before all evidence gates pass');
  assert.ok(requirement.knownGaps.length,requirement.namespace+' must publish outstanding gaps');
  assert.ok(requirement.semanticDimensions.length,requirement.namespace+' must expose semantic test dimensions');
  const entries=CORE_SPIRIT_LIBRARY_NAMESPACE_ENTRIES.filter(entry=>entry.namespace===requirement.namespace);
  assert.ok(entries.length,requirement.namespace+' must be backed by actual namespace catalogue entries');
  for(const file of [...requirement.implementationFiles,...requirement.referenceTests,...requirement.runtimeTests,...requirement.documentation]){
    assert.ok(existsSync(resolve(process.cwd(),file)),requirement.namespace+' references missing source/evidence: '+file);
  }
}
assert.equal(CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS.find(item=>item.namespace==='input')?.status,'catalog_only');
assert.equal(CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS.find(item=>item.namespace==='request')?.status,'host_limited');
assert.equal(CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS.find(item=>item.namespace==='strategy')?.status,'partially_conformant');
assert.equal(CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS.find(item=>item.namespace==='timeframe')?.status,'partially_conformant');
assert.deepEqual(CORE_SPIRIT_DRAWING_NAMESPACE_REQUIREMENTS.map(item=>item.namespace),['line','box','label','table','polyline','linefill']);
for(const drawing of CORE_SPIRIT_DRAWING_NAMESPACE_REQUIREMENTS){
  assert.equal(drawing.owner,'Vela','drawing object lifecycle must remain owned by Vela');
  assert.equal(drawing.status,'catalog_only','catalog drawing constructors must not be advertised as implemented');
  assert.ok(drawing.knownGaps.length);
}
console.log('CORESPIRIT_NATIVE_LANGUAGE_SURFACE_OK');
