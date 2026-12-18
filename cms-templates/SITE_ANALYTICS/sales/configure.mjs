import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Resolve every reference on the target. Existing records are never overwritten.
export async function configureSales({list,m,ref,eq,call}, {apply=false,production=false}={}) {
  const org='SERVICEWAND';
  const demo='SERVICEWAND_SALES_DEMO';
  const code='SERVICEWAND_LEAD_PROGRESS';
  const changes=[];
  async function lookup(entity, key, extra=[], scope='SYSTEM', required=true) {
    const rows=await list(entity,[...m('id','code'),...extra],[eq('code',key)],2,scope);
    assert(rows.length===1 || (!required && !rows.length), entity+' '+key+' missing or ambiguous');
    return rows[0];
  }
  const owner=await lookup('core/organization',org);
  const workflow=await lookup('core/workflow',demo,[...m('entityType'),ref('organization'),ref('initialState')],org);
  assert(workflow.organization.id===owner.id && workflow.entityType==='com.pixelnation.svc.domain.Appointment'
    && workflow.initialState.code==='SCHEDULED','Check the demo workflow first');
  const category=await lookup('core/script-category','WORKFLOW');
  // The production support project creates cases. Keep this calendar isolated.
  const projectType=production?{}:await lookup('core-svc/project-type','CUSTOMER_SERVICE',[],org);
  const taskType=production?{}:await lookup('core-svc/task-type','PROJECT_TASK_TYPE',[],org);
  const project={code:'SW_SALES_DEMOS',type:{id:projectType.id},nls:{en:{NAME:'Sales demos'}}};
  const calendar={code:'SW_SALES_DEMO_CALENDAR',type:{id:taskType.id},project:{},nls:{en:{NAME:'Product demonstrations'}}};
  function bind(entity,row){
    if(entity==='core-svc/project')calendar.project.id=row.id;
    if(entity==='core-svc/task-type'){
      calendar.type.id=row.id;
    }
    if(entity==='core-svc/project-type'){
      project.type.id=row.id;
    }
    if(production && project.type.id && calendar.type.id){
      project.attributes={[project.type.id]:{TASK_TYPES:{value:[calendar.type.id]}}};
    }
  }
  const content=await readFile(new URL('./'+code+'.java',import.meta.url),'utf8');
  const param=name=>({name,type:'java.lang.'+(name==='formId'?'Integer':'String'),required:true});
  const reference=new Set(['type','workflow','organization','project','category']);
  const plan=[
    ['core-svc/appointment-type',{code:demo,workflow:{id:workflow.id},isAbstract:false,
      nls:{en:{NAME:'Sales demo'},ru:{NAME:'Демонстрация продукта'}}}],
    ['core/script',{code,category:{id:category.id},language:'Java',executable:true,runInTx:false,content,
      nls:{en:{NAME:'ServiceWand lead decisions'}},metadata:{CAPABILITIES:['CORE','CORE-CMS'],
        FUNCTIONS:[{name:'record',parameters:['formId','action','reason'].map(param)}]}}],
    ['core-svc/project',project],
    ['core-svc/task',calendar]
  ];
  if(production)plan.unshift(['core-svc/task-type',{code:'SW_DEMO_CALENDAR_TASK',isAbstract:false,
    nls:{en:{NAME:'Sales demo calendar'}}}],
    ['core-svc/project-type',{code:'SW_DEMO_CALENDAR_PROJECT',isAbstract:false,
      nls:{en:{NAME:'Sales demo calendar project'}},
      attributes:[{code:'TASK_TYPES',required:true,multiselect:true,freeValue:true,unique:false,
        className:'com.pixelnation.svc.domain.TaskType',nls:{en:{NAME:'Task types'}},options:[]}]}]);
  if(production){
    for(const [entity,data] of plan.slice(0,2)){
      const wf=await lookup('core/workflow',data.code,[...m('entityType','onUpdate','onDelete'),
        ref('organization'),ref('initialState'),ref('script')],org);
      const domain=entity==='core-svc/project-type'?'Project':'Task';
      assert(wf.organization.id===owner.id && wf.initialState.code==='ACTIVE' &&
        wf.entityType==='com.pixelnation.svc.domain.'+domain && !wf.script && !wf.onUpdate && !wf.onDelete,
        'Verify the isolated calendar workflows before setup');
      data.workflow={id:wf.id};
    }
  }
  const pending=[];
  function verify(entity,expected,row) {
    for(const [name,value] of Object.entries(expected)){
      if(name==='nls')continue;
      const actual=row[name];
      const label=entity+' '+expected.code+' differs in '+name;
      if(name==='metadata'){
        assert(Array.isArray(actual?.CAPABILITIES) && value.CAPABILITIES.every(c=>actual.CAPABILITIES.includes(c)),label+' CAPABILITIES');
        const functions=actual.FUNCTIONS;
        assert(Array.isArray(functions) && functions.length===1 && functions[0]?.name==='record' &&
          Array.isArray(functions[0].parameters),label+' FUNCTIONS');
        assert.deepEqual(functions[0].parameters.map(({name,type,required})=>({name,type,required})),
          value.FUNCTIONS[0].parameters,label+' record parameters');
      }
      else if(reference.has(name))assert(value.id && actual?.id===value.id,label);
      else if(name==='attributes' && entity==='core-svc/project-type'){
        const types=actual?.find(a=>a.code==='TASK_TYPES');
        assert(types?.required && types.multiselect && types.className===value[0].className,label);
      }
      else if(name==='attributes')assert.deepEqual(actual?.[project.type.id]?.TASK_TYPES?.value,[calendar.type.id],label);
      else if(name==='content')assert(actual?.trim()===value.trim(),label);
      else assert(actual===value,label);
    }
  }
  for(const [entity,data] of plan){
    const scope=entity==='core/script'?'SYSTEM':org;
    data.organization={id:owner.id};
    const extra=Object.keys(data).filter(k=>!['nls','code'].includes(k))
      .map(k=>reference.has(k)?ref(k,'identifier',['id']):{name:k});
    if(production && entity==='core-svc/project' && !data.attributes)extra.push(...m('attributes'));
    const read=()=>lookup(entity,data.code,extra,scope,false);
    const existing=await read();
    if(existing){
      if(production && entity==='core-svc/project')assert(calendar.type.id,'Missing calendar type on existing project');
      verify(entity,data,existing);
      bind(entity,existing);
    }else{
      changes.push(data.code);
      pending.push({entity,data,scope,read});
    }
  }
  if(apply)for(const {entity,data,scope,read} of pending){
    assert(!await read(),'Configuration changed during setup');
    if(data.project)assert(data.project.id,'Missing calendar project');
    const mappings=Object.keys(data).map(k=>reference.has(k)?ref(k,'identifier',['id']):{name:k});
    await call('/'+entity.replace('/','/api/')+'/save.json',{entities:[data],mappings},scope);
    const saved=await read();
    assert(saved,'Could not verify '+data.code);
    verify(entity,data,saved);
    bind(entity,saved);
  }
  return {organization:org,apply,changes};
}
