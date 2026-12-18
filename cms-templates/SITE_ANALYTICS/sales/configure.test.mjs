import test from 'node:test';
import assert from 'node:assert/strict';
import {configureSales} from './configure.mjs';

function fixture(){
  const data=new Map([
    ['core/organization',{code:'SERVICEWAND',id:32}],
    ['core/workflow',{code:'SERVICEWAND_SALES_DEMO',id:49,organization:{id:32},
      entityType:'com.pixelnation.svc.domain.Appointment',initialState:{code:'SCHEDULED'}}],
    ['core/script-category',{code:'WORKFLOW',id:37}],
    ['core-svc/project-type',{code:'CUSTOMER_SERVICE',id:40}],
    ['core-svc/task-type',{code:'PROJECT_TASK_TYPE',id:41}]
  ]);
  const writes=[];
  const api={
    m:(...names)=>names.map(name=>({name})),ref:name=>({name}),eq:(property,value)=>({property,value}),
    async list(key,_,[filter]){
      if(key==='core/workflow' && filter.value.startsWith('SW_DEMO_CALENDAR_')){
        const task=filter.value.endsWith('_TASK');
        return [{id:task?51:52,code:filter.value,organization:{id:32},initialState:{code:'ACTIVE'},
          entityType:'com.pixelnation.svc.domain.'+(task?'Task':'Project')}];
      }
      const row=data.get(key);
      return row?.code===filter.value?[row]:[];
    },
    async call(path,{entities:[row]},scope){
      const key=path.replace('/api/','/').slice(1,-'/save.json'.length);
      assert(!data.has(key));
      assert.equal(scope,key==='core/script'?'SYSTEM':'SERVICEWAND');
      assert.equal(row.organization.id,32);
      data.set(key,{...row,id:100+writes.length});
      writes.push(key);
    }
  };
  return {api,writes,data};
}

test('dry run, local references and repeat setup',async()=>{
  const {api,writes,data}=fixture();
  assert.equal((await configureSales(api)).changes.length,4);
  assert.deepEqual(writes,[]);
  await configureSales(api,{apply:true});
  assert.equal(data.get('core-svc/task').project.id,data.get('core-svc/project').id);
  assert.equal(data.get('core-svc/appointment-type').workflow.id,49);
  assert.deepEqual((await configureSales(api,{apply:true})).changes,[]);
  assert.equal(writes.length,4);
});
test('a calendar owned by a different organization prevents all writes',async()=>{
  const {api,writes,data}=fixture();
  data.set('core-svc/project',{id:33,code:'SW_SALES_DEMOS',organization:{id:45},type:{id:40}});
  await assert.rejects(configureSales(api,{apply:true}),/organization/);
  assert.deepEqual(writes,[]);
});

test('production isolates the calendar project and task from support workflows',async()=>{
  const {api,writes,data}=fixture();
  data.delete('core-svc/task-type');
  data.delete('core-svc/project-type');
  const options={production:true};
  assert.equal((await configureSales(api,options)).changes.length,6);
  assert.deepEqual(writes,[]);
  await configureSales(api,{...options,apply:true});
  const taskType=data.get('core-svc/task-type');
  assert.equal(taskType.code,'SW_DEMO_CALENDAR_TASK');
  assert.equal(taskType.workflow.id,51);
  assert.equal(data.get('core-svc/project-type').workflow.id,52);
  assert.deepEqual(data.get('core-svc/project').attributes[data.get('core-svc/project-type').id].TASK_TYPES.value,[taskType.id]);
  assert.equal(data.get('core-svc/task').type.id,taskType.id);
  assert.equal(data.get('core-svc/project-type').code,'SW_DEMO_CALENDAR_PROJECT');
  assert.deepEqual((await configureSales(api,{...options,apply:true})).changes,[]);
  assert.equal(writes.length,6);
});

test('repeat setup rejects missing capabilities and a changed record contract before writing',async()=>{
  for(const damage of [
    meta=>{meta.CAPABILITIES=['CORE'];},
    meta=>{meta.FUNCTIONS=[];},
    meta=>{meta.FUNCTIONS[0].parameters.reverse();},
    meta=>{meta.FUNCTIONS[0].parameters[0].type='java.lang.String';},
    meta=>{meta.FUNCTIONS[0].parameters[2].required=false;},
  ]){
    const {api,data,writes}=fixture();
    await configureSales(api,{apply:true});
    damage(data.get('core/script').metadata);
    await assert.rejects(configureSales(api),/metadata/);
    await assert.rejects(configureSales(api,{apply:true}),/metadata/);
    assert.equal(writes.length,4);
  }
});
