import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildTracker} from './publish.mjs';
import {productionHost,productionPages,siteAttribute} from './production.mjs';
import {demo,slug,fields,extra} from './contract.mjs';
const source=await buildTracker({production:true});
function tab(){
  const network=[],store=new Map();
  function open(path,query='',mode='LIVE',origin=productionHost,privacy={},navigation="navigate") {
    const dataset={swAnalytics:mode,page:productionPages[path]?.[1]||'SUBSCRIBE',salesCtas:'',demo_requested:'true'};
    const listeners={};
    const ctx={performance:{getEntriesByType:()=>[{type:navigation}]},clearTimeout,crypto,URL,URLSearchParams,AbortSignal,navigator:{userAgent:'Test',...privacy},location:new URL(path+query,origin),
      sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
      document:{referrer:'',querySelector:key=>key==='[data-sw-analytics]'?{dataset}:null,querySelectorAll:()=>[],
        createElement:()=>({append(){},style:{},children:[]}),body:{append(){}},addEventListener(){}},
      addEventListener(key,fn){listeners[key]=fn;},requestAnimationFrame(){},fetch:async(url,options)=>{
        network.push([new URL(url,origin),options]);return {ok:true,json:async()=>({cid:'01234567-89ab-7def-8123-456789abcdef'})};
      }};
    ctx.top=ctx.self=ctx.window=ctx;
    vm.runInNewContext(source,ctx);
    if(ctx.swSiteAnalytics)ctx.swSiteAnalytics.dispatch=key=>listeners[key]({persisted:true});
    return ctx.swSiteAnalytics;
  }
  return {network,open};
}
test('Only public website pages in LIVE collect without a query flag',()=>{
  for(const path of Object.keys(productionPages)){
    const {open,network}=tab();
    assert.equal(open(path).mode,'live',path);
    assert.equal(network[0][0].origin,productionHost);
    assert.equal(network[0][1].method,'POST');
    assert.equal(network[0][1].credentials,'omit');
    assert.equal(network[0][1].referrerPolicy,'no-referrer');
  }
  assert.equal(productionPages[slug][1],'SNOW_REMOVAL');
  assert.equal(productionPages['/industries/field-service'][1],'FIELD_SERVICE');
});
test('Dev, QA, unknown routes, checkout, preview, DNT and GPC never send live traffic',()=>{
  const {open,network}=tab();
  for(const path of ['/subscribe.html','/checkout','/auth/login.html',slug+'-new']) assert.equal(open(path),undefined);
  for(const mode of ['QA','OFF']) assert.equal(open(slug,'',mode),undefined);
  for(const origin of ['https://dev-1.servicewand.com','https://other.invalid'])assert.equal(open(slug,'','LIVE',origin),undefined);
  for(const privacy of [{doNotTrack:'1'},{globalPrivacyControl:true}])assert.equal(open(slug,'','LIVE',productionHost,privacy),undefined);
  assert.equal(open(slug,'?sw_analytics=preview').mode,'preview');
  assert.equal(open(slug,'?sw_analytics=test'),undefined);
  assert.equal(open(slug,'?sw_analytics=off'),undefined);
  assert.equal(open(demo),undefined);
  assert.equal(network.length,0);
});
test('One visit covers A and B. Attribution is sent only to the intended lead form',async()=>{
  const {network,open}=tab();
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  open(slug,'?utm_source=partner&utm_content=A&utm_campaign=123');
  await flush();
  open(slug,'?utm_source=partner&utm_content=B&utm_campaign=123');
  await flush();
  const tracker=open(demo);
  let captured;
  const form={cfg:{formTypeCode:'SNOW_REMOVAL_REQUEST_DEMO'},_schema:{attributes:['SW_VISIT_ID','SW_CONTENT','SW_CAMPAIGN_KEY'].map(code=>({code}))},
    async _createForm(attrs){captured=attrs;return 7;}};
  tracker.attach(form);
  await form._createForm({WORK_EMAIL:'mail@example.com'});await flush();
  assert.equal(captured.SW_CONTENT,'B');
  assert.equal(captured.SW_CAMPAIGN_KEY,'123');
  const visits=network.filter(([u])=>u.pathname.endsWith('VISIT_STARTED'));
  assert.equal(visits.length,1);
  assert.equal(captured.SW_VISIT_ID,visits[0][0].searchParams.get('visit_id'));
  assert.equal(network.filter(([u])=>u.searchParams.get('goal_code')==='DEMO_REQUESTED').length,1);
  for(const [u] of network)assert.doesNotMatch(u.href,/WORK_EMAIL|example.com|dev-1/);
});
test('Only the nine defined event schemas are bound to service links',()=>{
  assert.equal(Object.keys(fields).length,9);
  for(const [type,base] of Object.entries(fields)){
    for(const k of (base+' '+(extra[type]||'')).trim().split(' ')){
      const a=siteAttribute(type,k);
      assert.equal(a.code,k);
      assert(!['ACCOUNT_ID','CLIENT_IP','USER_ID','EMAIL'].includes(k));
    }
  }
});

import {configure} from './configure.mjs';
import {publish} from './publish.mjs';
function fixture(records={}) {
  const org={id:712,code:'SERVICEWAND'},system={id:800,code:'SYSTEM'};
  const data={'core/organization':[org,system],...records};
  const calls=[];
  const m=(...keys)=>keys.map(name=>({name})),ref=name=>({name}),eq=(property,value)=>({property,value});
  const list=async(entity,_mapping,filters=[])=>structuredClone((data[entity]||[]).filter(row=>
    filters.every(f=>row[f.property]===f.value)));
  const call=async(path,{entities:[change]})=>{
    const entity=path.slice(1).replace('/api/','/').replace('/save.json','');
    const rows=data[entity]??=[];
    const row=rows.find(x=>x.id===change.id)||{id:1000+calls.length,optimistic:0};
    const updated=structuredClone(change);
    for(const k of ['organization','campaign','type','template','workflow']){
      if(updated[k]){
        const ref=Object.values(data).flat().find(r=>r.id===updated[k].id)||row[k];
        updated[k]={id:ref.id,code:ref.code};
      }
    }
    Object.assign(row,updated);
    row.optimistic++;
    if(!rows.includes(row))rows.push(row);
    calls.push([entity,row.code??row.url]);
  };
  return {api:{list,call,m,ref,eq},data,calls};
}
test('Production creates one technical campaign and nine locally bound links, repeat is a no-op',async()=>{
  const {data,api,calls}=fixture();
  const options={production:true,apply:true,backup:async()=>{}};
  await configure(api,{production:true});
  assert.equal(calls.length,0);
  await configure(api,options);
  assert.equal(data['core-ads/marketing-campaign'].length,1);
  const links=data['core-ads/short-link'];
  assert.equal(links.length,9);
  for(const link of links){
    assert.equal(link.destinationUrl,productionHost+slug);
    assert.equal(link.organization.code,'SERVICEWAND');
    assert.equal(link.campaign.code,'SERVICEWAND_SITE_TRAFFIC');
    assert(link.queryParameters[link.type.id]);
    assert(!Object.hasOwn(link.queryParameters[link.type.id],'USER_ID'));
  }
  const count=calls.length;
  await configure(api,options);
  assert.equal(calls.length,count);
});
test('Production form updates preserve fields, hide tracking and use the local owner',async()=>{
  const organization={id:712,code:'SERVICEWAND'},system={id:800,code:'SYSTEM'};
  const form={id:42,code:'REQUEST_DEMO_FORM_TYPE',optimistic:1,organization,workflow:{id:99,code:'FORM'},
    attributes:[{code:'WORK_EMAIL'}],attributeOrder:[{default:[{attributeCode:'WORK_EMAIL',visible:true}]}],
    nls:{},isAbstract:false,attributeGroups:[]};
  const block={id:56,code:'REQUEST_DEMO',organization:system,optimistic:1,
    parameters:['REQUEST_DEMO_FORM_TYPE','REQUEST_DEMO_ORGANIZATION_ID','FORM_PRESENTATION'].map(code=>({code})),
    javascript:'new DynamicForm({}).mount("#form-container");'};
  const root={id:57,code:'CORPORATE_LANDING_JTE',organization:system,optimistic:1,parameters:[],html:'</body>',javascript:''};
  const page={id:78,url:'/request-demo.html',organization,optimistic:1,enabledTemplates:[56],permissions:[],template:{id:57,code:root.code},values:{56:{existing:'keep'}}};
  const {api,calls}=fixture({'core-cms/form-type':[form],'core-cms/block-template':[block,root],'core-cms/page-context':[page]});
  const options={production:true,only:'REQUEST_DEMO',apply:true,backup:async()=>{}};
  await publish(api,options);
  assert.equal(form.attributes.length,13);
  assert(form.attributes.some(a=>a.code==='SW_TERM'&&!a.required));
  assert(form.attributeOrder[0].default.slice(1).every(a=>a.visible===false));
  assert.equal(page.values[56].REQUEST_DEMO_ORGANIZATION_ID,712);
  assert.equal(page.values[56].existing,'keep');
  assert.equal(page.values[57].SW_MODE,'LIVE');
  assert(!root.javascript.includes('dev-1.servicewand'));
  assert.equal(calls.length,4);
  await publish(api,options);
  assert.equal(calls.length,4);
});
test('Visit device options accept tracker values and Core browser classifications',()=>{
  const device=siteAttribute('VISIT_STARTED','DEVICE_TYPE');
  assert.equal(device.freeValue,false);
  for(const name of ['Desktop','Mobile','Tablet']){
    for(const value of [name.toLowerCase(),name.toUpperCase()]){
      assert.equal(device.options.find(o=>o.value===value)?.nls.en.NAME,name);
    }
  }
});

test('cached form uses the latest click and honours a later tab opt-out',async()=>{
  for(const next of ['B','other campaign','off']){
    const {open,network}=tab();
    const landing=(link,campaign)=>'?utm_source=partner&utm_content='+link+'&sl='+link+
      '&utm_campaign='+campaign+'&cid=01234567-89ab-7def-8123-456789abcde'+(link==='A'?'1':'2');
    const page=open(demo,landing('A',123));
    let saved;
    const form={cfg:{formTypeCode:'SNOW_REMOVAL_REQUEST_DEMO'},
      _schema:{attributes:['SW_VISIT_ID','SW_LINK_CODE','SW_CID','SW_CONTENT','SW_CAMPAIGN_KEY'].map(code=>({code}))},
      async _createForm(attrs){saved=attrs;return 7;}};
    page.attach(form);
    page.dispatch('pagehide');
    const campaign=next==='other campaign'?456:123;
    open(slug,next==='off'?'?sw_analytics=off':landing('B',campaign));
    await new Promise(resolve=>setImmediate(resolve));
    const before=network.length;
    page.dispatch('pageshow');
    await form._createForm({original:true});
    await new Promise(resolve=>setImmediate(resolve));
    if(next==='off'){
      assert.deepEqual(saved,{original:true});
      assert.equal(network.length,before);
      continue;
    }
    const starts=network.filter(([u])=>u.pathname.endsWith('VISIT_STARTED'));
    assert.equal(starts.length,campaign===123?1:2);
    assert.equal(saved.SW_VISIT_ID,starts.at(-1)[0].searchParams.get('visit_id'));
    assert.equal(saved.SW_CAMPAIGN_KEY,String(campaign));
    assert.equal(saved.SW_CONTENT,'B');
    assert.equal(saved.SW_LINK_CODE,'B');
    assert.equal(saved.SW_CID,'01234567-89ab-7def-8123-456789abcde2');
    assert.equal(network.at(-1)[0].searchParams.get('cid'),saved.SW_CID);
  }
});

test('Back without page cache keeps the latest visit and does not replay the old URL',async()=>{
  for(const campaign of [123,456]){
    const {open,network}=tab();
    const a='?utm_campaign=123&utm_source=partner&sl=A&cid=01234567-89ab-7def-8123-456789abcde1';
    const b='?utm_campaign='+campaign+'&utm_source=partner&sl=B&cid=01234567-89ab-7def-8123-456789abcde2';
    open(demo,a);
    open(slug,b);
    const returned=open(demo,a,'LIVE',productionHost,{},'back_forward');
    let saved;
    const form={cfg:{formTypeCode:'SNOW_REMOVAL_REQUEST_DEMO'},
      _schema:{attributes:['SW_VISIT_ID','SW_LINK_CODE','SW_CID','SW_CAMPAIGN_KEY'].map(code=>({code}))},
      async _createForm(attrs){saved=attrs;return 7;}};
    returned.attach(form);
    await form._createForm({});
    await new Promise(resolve=>setImmediate(resolve));
    const starts=network.filter(([u])=>u.pathname.endsWith('VISIT_STARTED'));
    assert.equal(starts.length,campaign===123?1:2);
    assert.equal(saved.SW_VISIT_ID,starts.at(-1)[0].searchParams.get('visit_id'));
    assert.equal(saved.SW_CAMPAIGN_KEY,String(campaign));
    assert.equal(saved.SW_LINK_CODE,'B');
    assert.equal(saved.SW_CID,new URLSearchParams(b).get('cid'));
    assert.equal(network.at(-1)[0].searchParams.get('cid'),saved.SW_CID);
    open(demo,a);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(network.at(-1)[0].searchParams.get('cid'),new URLSearchParams(a).get('cid'));
  }
});

test('Email CTA term survives navigation, changes with the latest placement and never copies ref',async()=>{
  const {open,network}=tab();
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  const query='?utm_campaign=110&utm_medium=email&utm_source=sw&utm_content=offer';
  open(slug,query+'&utm_term=header&ref=opaque_account');
  await flush();
  open(slug,query+'&utm_term=footer&ref=opaque_account');
  await flush();
  const tracker=open(demo);
  const form={cfg:{formTypeCode:'SNOW_REMOVAL_REQUEST_DEMO'},_schema:{attributes:[{code:'SW_TERM'}]},
    async _createForm(attrs){assert.equal(attrs.SW_TERM,'footer');return 71;}};
  tracker.attach(form);
  await form._createForm({});await flush();
  const terms=kind=>network.filter(([u])=>u.pathname.endsWith(kind)).map(([u])=>u.searchParams.get('term'));
  assert.deepEqual(terms('VISIT_STARTED'),['header']);
  assert.deepEqual(terms('PAGE_VIEW'),['header','footer','footer']);
  assert.equal(terms('GOAL_COMPLETED').at(-1),'footer');
  open(slug,query+'&utm_term=mail%40example.org');
  await flush();
  assert.equal(terms('PAGE_VIEW').at(-1),null);
  for(const [u] of network)assert.doesNotMatch(u.href,/opaque_account|example.org/);
});

test('Existing technical links gain only the missing term binding once',async()=>{
  const {data,api,calls}=fixture();
  const options={production:true,apply:true,backup:async()=>{}};
  await configure(api,options);
  const links=data['core-ads/short-link'];
  const type=data['core-ads/impression-type'].find(t=>t.code==='PAGE_VIEW');
  const link=links.find(l=>l.type.id===type.id);
  const params=link.queryParameters[type.id];
  assert.equal(params.TERM,'term');
  const expected=structuredClone(link.queryParameters);
  delete params.TERM;
  type.attributes=type.attributes.filter(a=>a.code!=='TERM');
  calls.length=0;
  await configure(api,{...options,apply:false});
  assert.equal(calls.length,0);
  await configure(api,options);
  assert.deepEqual(link.queryParameters,expected);
  assert(type.attributes.some(a=>a.code==='TERM'));
  await configure(api,options);
  assert.deepEqual(calls.map(([entity])=>entity),['core-ads/impression-type','core-ads/short-link']);
  delete link.queryParameters[type.id].TERM;
  link.queryParameters[type.id].CONTENT='other';
  await assert.rejects(configure(api,options),/unexpected bindings/);
  assert.equal(calls.length,2);
});

test('Internal partial tags retain the original campaign, click and visit through form submission',async()=>{
  const {open,network}=tab();
  const cid='01234567-89ab-7def-8123-456789abcde1';
  const base='?utm_campaign=110&utm_medium=email&utm_source=sw&sl=mail&cid='+cid;
  open(slug,base+'&utm_content=offer&utm_term=header');
  open(slug,'?utm_content=second');
  const page=open(demo,'?utm_term=footer');
  let saved;
  const form={cfg:{formTypeCode:'SNOW_REMOVAL_REQUEST_DEMO'},
    _schema:{attributes:['SW_VISIT_ID','SW_LINK_CODE','SW_CID','SW_CAMPAIGN_KEY','SW_MEDIUM',
      'SW_FIRST_SOURCE','SW_LAST_SOURCE','SW_CONTENT','SW_TERM'].map(code=>({code}))},
    async _createForm(attrs){saved=attrs;return 70;}};
  page.attach(form);
  await form._createForm({});
  await new Promise(resolve=>setImmediate(resolve));
  const events=kind=>network.filter(([u])=>u.pathname.endsWith(kind)).map(([u])=>u.searchParams);
  assert.equal(events('VISIT_STARTED').length,1);
  assert.deepEqual({...saved},{SW_VISIT_ID:events('VISIT_STARTED')[0].get('visit_id'),
    SW_LINK_CODE:'mail',SW_CID:cid,SW_CAMPAIGN_KEY:'110',SW_MEDIUM:'email',
    SW_FIRST_SOURCE:'sw',SW_LAST_SOURCE:'sw',SW_CONTENT:'second',SW_TERM:'footer'});
  const goal=events('GOAL_COMPLETED').at(-1);
  assert.equal(goal.get('cid'),cid);
  assert.equal(goal.get('term'),'footer');
  assert.equal(goal.get('link_code'),'mail');
});

test('A different source, campaign or medium starts a new visit without stale placement data',async()=>{
  for(const tag of ['utm_source=partner','utm_campaign=111','utm_medium=social']){
    const {open,network}=tab();
    open(slug,'?utm_campaign=110&utm_medium=email&utm_source=sw&sl=mail&utm_content=old&utm_term=old&cid=01234567-89ab-7def-8123-456789abcde1');
    await new Promise(resolve=>setImmediate(resolve));
    open(demo,'?'+tag);
    await new Promise(resolve=>setImmediate(resolve));
    const starts=network.filter(([u])=>u.pathname.endsWith('VISIT_STARTED'));
    assert.equal(starts.length,2,tag);
    const next=starts[1][0].searchParams;
    assert.notEqual(next.get('visit_id'),starts[0][0].searchParams.get('visit_id'));
    for(const field of ['link_code','term','content','cid'])assert(!next.has(field),field);
  }
});

test('Setup finds existing technical types and links beyond the first 500 rows',async()=>{
  const {data,api,calls}=fixture();
  const options={production:true,apply:true,backup:async()=>{}};
  await configure(api,options);
  calls.length=0;
  for(const entity of ['core-ads/impression-type','core-ads/short-link']){
    data[entity].unshift(...Array.from({length:501},(_,i)=>({id:9000+i,code:'OTHER_'+i})));
  }
  const list=api.list;
  api.list=async (entity,mapping,filters,size)=>(await list(entity,mapping,filters)).slice(0,size);
  await configure(api,options);
  assert.equal(calls.length,0);
});
