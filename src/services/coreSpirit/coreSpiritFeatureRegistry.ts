import {
  CORE_SPIRIT_LANGUAGE_FEATURES,
  CORE_SPIRIT_LANGUAGE_REQUIREMENTS,
  type CoreSpiritLanguageConformanceStatus,
  type CoreSpiritLanguageFeatureStatus,
} from './coreSpiritLanguageDefinition';
import { CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS } from './nativeLanguageSurface';
import { CORE_SPIRIT_LIBRARY_NAMESPACE_ENTRIES, type CoreSpiritLibraryNamespaceEntry } from './standardLibraryNamespaces';

export type CoreSpiritEditorAvailability =
  | 'available'|'available_with_restrictions'|'requires_host_capability'
  | 'experimental'|'planned'|'unsupported';
export type CoreSpiritEditorFeatureKind = 'language'|'requirement'|'namespace'|'builtin'|'foreign-runtime';
export type CoreSpiritEditorFeature = Readonly<{id:string;label:string;kind:CoreSpiritEditorFeatureKind;availability:CoreSpiritEditorAvailability;summary:string;sourceStatus:string;}>;

const featureStatusMap:Readonly<Record<CoreSpiritLanguageFeatureStatus,CoreSpiritEditorAvailability>>=Object.freeze({
  implemented:'available',partial:'available_with_restrictions',planned:'planned',deferred:'unsupported',
});
const conformanceStatusMap:Readonly<Record<CoreSpiritLanguageConformanceStatus,CoreSpiritEditorAvailability>>=Object.freeze({
  not_implemented:'unsupported',catalog_only:'planned',implemented_unverified:'experimental',
  partially_conformant:'available_with_restrictions',conformant:'available',host_limited:'requires_host_capability',deprecated:'unsupported',
});
const namespaceByName=new Map(CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS.map(item=>[item.namespace,item] as const));

export function coreSpiritAvailabilityLabel(value:CoreSpiritEditorAvailability):string {
  switch(value){
    case 'available':return 'Available';
    case 'available_with_restrictions':return 'Available with restrictions';
    case 'requires_host_capability':return 'Requires host capability';
    case 'experimental':return 'Experimental';
    case 'planned':return 'Planned';
    case 'unsupported':return 'Unsupported';
  }
}
function namespaceAvailability(namespace:string):CoreSpiritEditorAvailability {
  const requirement=namespaceByName.get(namespace);
  return requirement?conformanceStatusMap[requirement.status]:'planned';
}
function entryAvailability(entry:CoreSpiritLibraryNamespaceEntry):CoreSpiritEditorAvailability {
  return entry.status==='catalog'?'planned':namespaceAvailability(entry.namespace);
}
export function getCoreSpiritEditorAvailability(name:string):CoreSpiritEditorAvailability {
  const normalized=name.trim(),separator=normalized.indexOf('.');
  if(separator>0){
    const namespace=normalized.slice(0,separator),member=normalized.slice(separator+1);
    const exact=CORE_SPIRIT_LIBRARY_NAMESPACE_ENTRIES.find(item=>item.namespace===namespace&&item.member===member);
    return exact?entryAvailability(exact):namespaceAvailability(namespace);
  }
  const languageFeature=CORE_SPIRIT_LANGUAGE_FEATURES.find(item=>item.id===normalized);
  if(languageFeature)return featureStatusMap[languageFeature.status];
  const namespace=namespaceByName.get(normalized);
  if(namespace)return conformanceStatusMap[namespace.status];
  const aliases=CORE_SPIRIT_LIBRARY_NAMESPACE_ENTRIES.filter(item=>item.status!=='catalog'&&(item.canonicalBuiltin??item.member)===normalized);
  if(aliases.length){
    const statuses=aliases.map(entry=>entryAvailability(entry));
    if(statuses.includes('available'))return 'available';
    if(statuses.includes('requires_host_capability'))return 'requires_host_capability';
    if(statuses.includes('available_with_restrictions'))return 'available_with_restrictions';
  }
  return 'planned';
}

const registry:CoreSpiritEditorFeature[]=[
  ...CORE_SPIRIT_LANGUAGE_FEATURES.map(feature=>Object.freeze({id:'language:'+feature.id,label:feature.id,kind:'language' as const,availability:featureStatusMap[feature.status],summary:feature.semantics,sourceStatus:feature.status})),
  ...CORE_SPIRIT_LANGUAGE_REQUIREMENTS.map(requirement=>Object.freeze({id:'requirement:'+requirement.id,label:requirement.domain,kind:'requirement' as const,availability:conformanceStatusMap[requirement.status],summary:requirement.knownGaps[0]??requirement.normativeBehavior,sourceStatus:requirement.status})),
  ...CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS.map(requirement=>Object.freeze({id:'namespace:'+requirement.id,label:requirement.namespace,kind:'namespace' as const,availability:conformanceStatusMap[requirement.status],summary:requirement.knownGaps[0]??requirement.purpose,sourceStatus:requirement.status})),
  ...CORE_SPIRIT_LIBRARY_NAMESPACE_ENTRIES.map(entry=>Object.freeze({id:'builtin:'+entry.qualifiedName,label:entry.qualifiedName,kind:'builtin' as const,availability:entryAvailability(entry),summary:entry.description,sourceStatus:entry.status})),
  ...[
    ['python','A deployable, authenticated Python ML service exists for pinned /predict inference and /corespirit/train jobs. The generic module package runner expected by pythonModuleServiceHost.ts at /v1/modules/* is a separate host and is not implemented here.'],
    ['wasm','A WASM compute backend and ABI adapter exist; general user-module publication and deployment remain host-integrated work.'],
    ['onnx','An ONNX ABI adapter exists; a configured ONNX inference host is required.'],
    ['rust','A native-RPC adapter contract exists; an isolated Rust runtime host is required.'],
    ['cpp','A native-RPC adapter contract exists; an isolated C++ runtime host is required.'],
    ['julia','A native-RPC adapter contract exists; an isolated Julia runtime host is required.'],
    ['r','A native-RPC adapter contract exists; an isolated R runtime host is required.'],
  ].map(([language,summary])=>Object.freeze({id:'foreign-runtime:'+language,label:language,kind:'foreign-runtime' as const,availability:'requires_host_capability' as const,summary,sourceStatus:'adapter contract; deployment not verified'})),
];
export const CORE_SPIRIT_EDITOR_FEATURE_REGISTRY:readonly CoreSpiritEditorFeature[]=Object.freeze(registry);
export function getCoreSpiritEditorFeature(id:string):CoreSpiritEditorFeature|undefined{return CORE_SPIRIT_EDITOR_FEATURE_REGISTRY.find(item=>item.id===id);}
export function getCoreSpiritEditorFeatures(kind?:CoreSpiritEditorFeatureKind):readonly CoreSpiritEditorFeature[]{return kind?CORE_SPIRIT_EDITOR_FEATURE_REGISTRY.filter(item=>item.kind===kind):CORE_SPIRIT_EDITOR_FEATURE_REGISTRY;}
