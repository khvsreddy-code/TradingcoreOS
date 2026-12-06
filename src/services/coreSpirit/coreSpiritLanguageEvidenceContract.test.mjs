import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import {
  CORE_SPIRIT_LANGUAGE_FEATURES,
  CORE_SPIRIT_LANGUAGE_REQUIREMENTS,
  validateCoreSpiritLanguageDefinition,
  validateCoreSpiritLanguageRequirements,
} from './coreSpiritLanguageDefinition.ts';

const root = process.cwd();
const requirementErrors = validateCoreSpiritLanguageRequirements();
assert.deepEqual(requirementErrors, [],
  'the normative language requirements registry must validate: ' + requirementErrors.join('; '));

const allowedStatuses = new Set([
  'not_implemented',
  'catalog_only',
  'implemented_unverified',
  'partially_conformant',
  'conformant',
  'host_limited',
  'deprecated',
]);
const seen = new Set();
for (const requirement of CORE_SPIRIT_LANGUAGE_REQUIREMENTS) {
  assert.ok(!seen.has(requirement.id), 'duplicate language requirement: ' + requirement.id);
  seen.add(requirement.id);
  assert.ok(allowedStatuses.has(requirement.status),
    requirement.id + ' uses an unsupported conformance status');
  for (const file of [
    ...requirement.implementationFiles,
    ...requirement.referenceTests,
    ...requirement.runtimeTests,
    ...requirement.documentation,
  ]) {
    assert.ok(existsSync(file), requirement.id + ' references missing evidence file: ' + file);
  }
  if (requirement.status === 'conformant') {
    assert.ok(requirement.knownGaps.length === 0,
      requirement.id + ' cannot be conformant while known gaps remain');
    assert.ok(requirement.requiredEvidence.includes('reference-vm'));
    assert.ok(requirement.requiredEvidence.includes('optimized-vm'));
  }
}

const featureIds = new Set();
for (const feature of CORE_SPIRIT_LANGUAGE_FEATURES) {
  assert.ok(!featureIds.has(feature.id), 'duplicate language feature: ' + feature.id);
  featureIds.add(feature.id);
  assert.ok(feature.semantics.trim(), feature.id + ' must have explicit semantics');
}
const definitionErrors = validateCoreSpiritLanguageDefinition();
assert.deepEqual(definitionErrors, [],
  'the public CoreSpirit language definition must validate: ' + definitionErrors.join('; '));

console.log('CORESPIRIT_LANGUAGE_EVIDENCE_CONTRACT_OK');
