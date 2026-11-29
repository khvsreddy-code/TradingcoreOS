import assert from 'node:assert/strict';
import { CoreSpiritVisualObjectStore, updateVisualProperty } from './visualIdentity.ts';
import { CoreSpiritVisualSceneGraph } from './visualGraph.ts';

function node(id, payload = {}, extra = {}) {
  return {
    id,
    kind: 'panel',
    layer: 'ui',
    pane: 'main',
    zIndex: 0,
    visible: true,
    interactive: false,
    locked: false,
    sourceId: 'test-source',
    payload,
    ...extra,
  };
}

const nested = { grid: { values: [{ x: 1 }, { x: 2 }] }, text: 'original' };
const store = new CoreSpiritVisualObjectStore('test-source');
store.create(node('parent', nested));
nested.grid.values[0].x = 900;
assert.equal(store.get('parent').payload.grid.values[0].x, 1, 'store must detach nested producer-owned payload');

const returned = store.get('parent');
returned.payload.grid.values[0].x = 800;
assert.equal(store.get('parent').payload.grid.values[0].x, 1, 'get() must not expose retained nested payload references');

store.create(node('child', { text: 'child' }, { parentId: 'parent' }));
assert.throws(
  () => store.upsert(node('parent', {}, { kind: 'line', layer: 'structure' })),
  /cannot change kind/,
  'a stable visual id cannot silently change primitive kind',
);


store.create(node('grandchild', { text: 'grandchild' }, { parentId: 'child' }));
const hierarchyChecksum = store.checksum();
assert.throws(
  () => store.update('parent', { parentId: 'grandchild' }),
  /parent cycle/,
  'reparenting must not introduce a cycle through descendants',
);
assert.equal(store.checksum(), hierarchyChecksum, 'rejected reparenting must not mutate the retained scene');
assert.throws(
  () => store.create(node('self-parent', {}, { parentId: 'self-parent' })),
  /parent cycle/,
  'a visual object cannot parent itself',
);

const previousChecksum = store.checksum();
assert.throws(() => store.apply([
  { op: 'update', id: 'child', patch: { payload: { changed: true } } },
  { op: 'create', node: node('child') },
]), /already exists/);
assert.equal(store.checksum(), previousChecksum, 'failed batch mutation must roll back every earlier mutation');

assert.equal(store.remove('parent'), true);
assert.equal(store.get('child').parentId, undefined, 'removing a group root must detach retained children');
assert.equal(store.remove('missing'), false);
assert.throws(() => updateVisualProperty(store, 'missing', 'text', 'x'), /does not exist/);

const safeText = updateVisualProperty(store, 'child', 'text', 'new text');
assert.equal(safeText.id, 'child');
assert.equal(store.get('child').payload.text, 'new text');


const bounded = new CoreSpiritVisualObjectStore('bounded-source', 2);
bounded.create(node('root', {}, { sourceId: 'bounded-source' }));
bounded.create(node('live-child', {}, { sourceId: 'bounded-source', parentId: 'root' }));
assert.equal(bounded.size, 2);
assert.throws(
  () => bounded.create(node('overflow', {}, { sourceId: 'bounded-source' })),
  /object quota exceeded/,
  'retained visual identities must respect the same hard scene-node bound as Vela',
);
assert.equal(bounded.collectGarbage(new Set(['live-child'])), 1,
  'mark-and-sweep removes objects no longer reachable from the current script state');
assert.equal(bounded.size, 1);
assert.equal(bounded.get('live-child').parentId, undefined,
  'surviving children are detached when their parent is collected');
bounded.upsert(node('replacement', {}, { sourceId: 'bounded-source' }));
assert.equal(bounded.size, 2, 'collection releases quota for later object creation');
bounded.clear();
assert.equal(bounded.size, 0, 'disposing a visual store releases every retained identity');


const graph = new CoreSpiritVisualSceneGraph('graph-source');
const root = graph.zone({ id:'root', top:110, bottom:100, left:1, right:2 });
const child = graph.zone({ id:'child', top:90, bottom:80, left:2, right:3 });
graph.attach('child', 'root');
assert.equal(graph.size, 2);
assert.equal(graph.has('root'), true, 'the public graph API resolves source-local IDs');
assert.equal(graph.get('root').id, 'graph-source:root');
graph.setStyle('child', { opacity:0.5 });
assert.equal(graph.get('child').style.opacity, 0.5,
  'unqualified public IDs are normalized consistently for retained graph mutations');
assert.equal(graph.collectGarbage(new Set(['child'])), 1,
  'the actual retained scene graph exposes mark-and-sweep cleanup to its owner');
assert.equal(graph.size, 1);
assert.equal(graph.get('child').parentId, undefined,
  'graph collection preserves a live child while detaching its collected parent');
graph.remove('child');
assert.equal(graph.size, 0, 'remove accepts source-local IDs and releases retained graph objects');
graph.zone({ id:'temporary', top:20, bottom:10 });
graph.clear();
assert.equal(graph.size, 0, 'disposing the graph clears all retained scene objects');

console.log('CORESPIRIT_VISUAL_OBJECT_LIFECYCLE_CONTRACT_OK');
