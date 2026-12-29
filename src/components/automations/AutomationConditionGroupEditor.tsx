import type { AutomationConditionGroupPathSegment } from '../../services/automationEngine';

export type AutomationConditionGroupView=Readonly<{
  key:string;
  id:string;
  logic:'ALL'|'ANY';
  depth:number;
  parentId?:string;
  conditionCount:number;
}>;

type Props={
  groups:readonly AutomationConditionGroupView[];
  onAddGroup:(parentGroupId?:string)=>void;
  onAddCondition:(groupId:string)=>void;
  onSetLogic:(groupId:string,logic:'ALL'|'ANY')=>void;
  onRemoveGroup:(groupId:string)=>void;
};

export function AutomationConditionGroupEditor({groups,onAddGroup,onAddCondition,onSetLogic,onRemoveGroup}:Props){
  return <div className="mt-3 space-y-2 rounded-lg border border-[var(--tco-border)] bg-[var(--tco-surface-2)] p-3">
    <div className="flex items-center justify-between gap-2">
      <div className="text-[9px] font-mono uppercase tracking-widest text-[var(--tco-dim)]">Nested condition groups</div>
      <button type="button" onClick={()=>onAddGroup()} className="text-[9px] font-mono text-[#7c5cff]">+ ADD GROUP</button>
    </div>
    {groups.length===0
      ?<p className="text-[9px] leading-4 text-[var(--tco-dim)]">Group individual conditions to build nested ALL / ANY logic. The top-level rule logic combines root-level conditions and top-level groups.</p>
      :groups.map(group=><div key={group.key} style={{marginLeft:Math.min(group.depth,6)*12}} className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--tco-border)] px-2 py-2">
        <span className="text-[9px] font-mono text-[var(--tco-muted)]">{group.depth===0?'ROOT GROUP':'NESTED GROUP'} · {group.conditionCount} condition(s)</span>
        <select aria-label={'Nested group logic '+group.id} value={group.logic} onChange={event=>onSetLogic(group.id,event.target.value as 'ALL'|'ANY')} className="premium-input !w-auto">
          <option value="ALL">ALL</option><option value="ANY">ANY</option>
        </select>
        <button type="button" onClick={()=>onAddCondition(group.id)} className="text-[9px] font-mono text-[#7c5cff]">+ CONDITION</button>
        <button type="button" onClick={()=>onAddGroup(group.id)} className="text-[9px] font-mono text-[#7c5cff]">+ CHILD GROUP</button>
        <button type="button" onClick={()=>onRemoveGroup(group.id)} className="text-[9px] font-mono text-[var(--tco-dim)]">UNGROUP</button>
      </div>)}
    <p className="text-[9px] leading-4 text-[var(--tco-dim)]">Each condition remains editable above. Group paths are saved inside the existing conditions array and evaluated recursively by the same automation engine; conflicting group definitions fail closed.</p>
  </div>;
}
