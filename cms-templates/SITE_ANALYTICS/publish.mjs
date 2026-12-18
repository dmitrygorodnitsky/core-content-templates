import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {host,pages,site,attribute} from './contract.mjs';
import {parseRules,defaults,landingClicks,sectionGoals,clickGoals} from './rules.mjs';
import {productionHost,productionPages} from './production.mjs';
export async function buildTracker({production=false}={}){
  const source=await readFile(new URL('tracker.js',import.meta.url),'utf8');
  const routes=Object.fromEntries(Object.entries(production?productionPages:pages).map(([path,[,page]])=>[path,page]));
  return source.replace('/* production */ false',String(production))
    .replace("/* origin */ ''",JSON.stringify(production?productionHost:host))
    .replace('/* routes */ {}',JSON.stringify(routes)).replace('/* rule parser */',()=>`const sectionGoals=${JSON.stringify(sectionGoals)},clickGoals=${JSON.stringify(clickGoals)};
  ${parseRules.toString()}`);
}
const tags=['SW_VISIT_ID','SW_CLICK_ID','SW_PAGE_CODE','SW_FIRST_SOURCE','SW_LAST_SOURCE','SW_CAMPAIGN_KEY','SW_CONTENT','SW_CID','SW_MEDIUM','SW_LINK_CODE'];
const start='/* SW analytics begin */',end='/* SW analytics end */';
function settings(form) {
  return {
    SW_MODE:['Collection mode (LIVE, QA or OFF)','OFF'],
    SW_PAGE:['Page code','OFF'],
    SW_SKIP_SECTIONS:['Skip sections (comma-separated codes)','NONE'],
    SW_SECTION_GOALS:['Block goals (BLOCK=GOAL, …)','NONE'],
    SW_CLICK_GOALS:['Button goals (element=GOAL, …)','NONE'],
    SW_TRACK_CLICKS:['Track link and button clicks',true],
    SW_CONTACT_CLICKED:['Contact link / CONTACT_CLICKED',true],
    ...(form?{
      SW_EARLY_ACCESS_REQUESTED:['Confirmed early access / EARLY_ACCESS_REQUESTED',true],
      SW_PARTNER_REQUESTED:['Confirmed partner form / PARTNER_REQUESTED',true],
      SW_CHECKOUT_STARTED:['Checkout interaction / CHECKOUT_STARTED',true],
      SW_SALES_CTAS:['Sales CTA codes','pricing_enterprise,expansion_requirements'],
      SW_SALES_REQUESTED:['Confirmed sales form / SALES_REQUESTED',true],
      SW_DEMO_REQUESTED:['Confirmed demo form / DEMO_REQUESTED',true],
      SW_FORM_STARTED:['First edit / FORM_STARTED',true]
    }:{
      SW_PRICING_VIEWED:['Pricing visibility / PRICING_VIEWED',true],
      SW_PLAN_SELECTED:['Plan selection / PLAN_SELECTED',true],
      SW_ADDONS_CONFIGURED:['Add-on confirmation / ADDONS_CONFIGURED',true],
      SW_ROUTING_COST_CALCULATED:['Routing estimate / ROUTING_COST_CALCULATED',true]
    })
  };
}
export function patchTemplate(t,tracker,{production=false}={}) {
  if(t.code==='SUBSCRIBE'){
    if(t.javascript.includes('swSiteAnalytics?.checkout'))return {};
    const inject=(script,marker,extra)=>{
      assert.equal(script.split(marker).length,2,'Unknown checkout structure: '+marker);
      return script.replace(marker,marker+'\n        '+extra);
    };
    let script=inject(t.javascript,'var body = rules.submitBody(state.typeId, organizationId, values);',
      'window.swSiteAnalytics?.checkout("SUBMIT", body);');
    script=inject(script,'state.email = values.EMAIL;', 'window.swSiteAnalytics?.checkout("SUCCESS", result.payload);');
    script=inject(script,'state.submitError = core.clip(core.messageOf(result.payload)) || copy.submitErrorBody;', 'window.swSiteAnalytics?.checkout("SUBMIT_ERROR", result.status);');
    script=inject(script,'state.submitError = copy.submitErrorBody;', 'window.swSiteAnalytics?.checkout("SUBMIT_ERROR", 0);');
    return {javascript:script};
  }
  if(['REQUEST_DEMO','PARTNER_FORM'].includes(t.code)){
    let js=t.javascript;
    if(t.code==='PARTNER_FORM' && js.includes('if (!code) return;')){
      assert(/presetAttributes:\s*\{\s*PARTNER_TYPE: code,?\s*\}/.test(js));
      const guard=production?"if (!code && location.origin+'/' + location.pathname.split('/').pop() !== 'https://servicewand.com/partner.html') return;\n  ":'';
      js=js.replace('if (!code) return;', guard+"const preset = ['IMPLEMENTATION_PARTNER','STRATEGIC_PARTNER','TECHNOLOGY_PARTNER','REFERRAL_CHANNEL_PARTNER'].includes(code);")
        .replace(/presetAttributes:\s*\{\s*PARTNER_TYPE: code,?\s*\}/,'presetAttributes: preset ? { PARTNER_TYPE: code } : {}');
    }
    if(js.includes('swSiteAnalytics?.attach'))return js===t.javascript?{}:{javascript:js};
    assert.equal(t.javascript.split('new DynamicForm({').length,2);
    assert(t.javascript.includes('}).mount("#form-container");'));
    return {javascript:js.replace('new DynamicForm({','const demoForm = new DynamicForm({')
      .replace('}).mount("#form-container");','});\n  window.swSiteAnalytics?.attach(demoForm);\n  demoForm.mount("#form-container");')};
  }
  const opts=settings(t.code==='CORPORATE_LANDING_JTE');
  const parameters=t.parameters.slice();
  const attrs=[];
  for(const [code,[name,value]] of Object.entries(opts)){
    const type=typeof value==='boolean'?'BOOLEAN':'STRING';
    const old=parameters.find(p=>p.code===code);
    if(!old) parameters.push({code,value,type,options:[],nls:{en:{NAME:'Analytics / '+name}}});
    else assert.equal(old.type,type);
    const key=({SW_MODE:'sw-analytics',SW_SECTION_GOALS:'section-goals',SW_CLICK_GOALS:'click-goals',SW_SKIP_SECTIONS:'skip-sections',SW_TRACK_CLICKS:'track-clicks',SW_SALES_CTAS:'sales-ctas'})[code]||code.slice(3).toLowerCase();
    attrs.push('data-'+key+'="$'+'{'+code+(type==='BOOLEAN'?'@BOOLEAN':'')+'}"');
  }
  const tag='<template '+attrs.join(' ')+'></template>';
  const html=t.html.replace(/<template data-sw-analytics="[^>]*><\/template>/,'');
  const javascript=(t.javascript||'').split(start)[0].trimEnd();
  assert(!t.javascript?.includes(end)||t.javascript.trimEnd().endsWith(end));
  return {parameters,html:html.includes('</body>')?html.replace('</body>',tag+'</body>'):html+tag,
    javascript:javascript+'\n'+start+'\ndocument.addEventListener("DOMContentLoaded",function(){try{\n'+tracker+'\n}catch{}},true);\n'+end};
}
export async function publish({call,list,m,ref,eq},{apply=false,backup,disable=false,only,production=false}={}){
  const tracker=await buildTracker({production});
  const mode=disable?'OFF':production?'LIVE':'QA';
  const read=async (name,key,value,org='SYSTEM')=>{
    const fields={
      'page-context':[...m('url','site','values','enabledTemplates','permissions','excludeFromSeo'),ref('template')],
      'block-template':m('code','parameters','nls','advanced','templateLanguage','html','javascript','head','css'),
      'form-type':[...m('code','nls','attributes','attributeOrder','attributeGroups','isAbstract'),ref('workflow')]
    }[name];
    const rows=await list('core-cms/'+name,[...m('id'),...fields,ref('organization')],[eq(key,value)],10,org);
    assert.equal(rows.length,1,value);
    return rows[0];
  };
  const patch=async (name,row,changes)=>{
    const keys=Object.keys(changes).filter(k=>JSON.stringify(changes[k])!==JSON.stringify(row[k]));
    if(!keys.length)return;
    console.log(row.code||row.url,keys);
    if(!apply)return;
    const org=row.organization.code;
    assert(Number.isInteger(row.optimistic));
    const data={id:row.id,optimistic:row.optimistic,organization:{id:row.organization.id}};
    if(row.code)data.code=row.code;
    if(name==='page-context')Object.assign(data,{url:row.url,template:{id:row.template.id},enabledTemplates:row.enabledTemplates,permissions:row.permissions,excludeFromSeo:row.excludeFromSeo});
    if(name==='block-template')for(const k of ['html','head','javascript','css','nls','advanced','templateLanguage','parameters']) if(row[k]!=null)data[k]=row[k];
    if(name==='form-type' && row.workflow)data.workflow={id:row.workflow.id};
    if(name==='form-type')for(const k of ['nls','attributeGroups','isAbstract'])data[k]=row[k];
    Object.assign(data,changes);
    await backup(name,row);
    await call('/core-cms/api/'+name+'/save.json',{entities:[data],mappings:Object.keys(data).map(k=>['organization','template','workflow'].includes(k)?ref(k,'identifier',['id']):{name:k})},org);
    let after=await read(name,'id',row.id,org);
    for(let wait=0;wait<10&&after.optimistic<=row.optimistic;wait++){
      await new Promise(resolve=>setTimeout(resolve,750));
      after=await read(name,'id',row.id,org);
    }
    for(const k of Object.keys(row)){
      if(k==='optimistic')continue;
      const normalize=v=>k==='enabledTemplates'?v.slice().sort():['parameters','attributes'].includes(k)?v.slice().sort((a,b)=>a.code.localeCompare(b.code)):v;
      assert.deepEqual(normalize(after[k]),normalize(changes[k]??row[k]),name+' '+(row.code||row.url)+' '+k);
    }
  };
  const targets=Object.entries(production?productionPages:pages).filter(([,v])=>!only||only===v[1]);
  assert(targets.length);
  const selected=page=>targets.some(([,v])=>v[1]===page);
  const bindings=new Map();
  for(const [page,typeCode] of [['SNOW_REMOVAL_DEMO','SNOW_REMOVAL_REQUEST_DEMO'],['FIELD_SERVICE_EARLY_ACCESS','FIELD_SERVICE_EARLY_ACCESS'],['REQUEST_DEMO','REQUEST_DEMO_FORM_TYPE'],['PARTNER','GENERAL_PARTNERS_FORM'],['SUBSCRIBE','PLAN_SUBSCRIPTION']]){
    if(disable||!selected(page))continue;
    const t=await read('form-type','code',typeCode);
    assert.equal(t.organization.code,site);
    assert.equal(t.workflow.code,page==='SUBSCRIBE'?'PLAN_SUBSCRIPTION':'FORM');
    if(page!=='SUBSCRIBE'){
      const partner=page==='PARTNER';
      const block=await read('block-template','code',partner?'PARTNER_FORM':'REQUEST_DEMO');
      const values=partner?{PARTNER_ORGANIZAITON_ID:t.organization.id,PARTNER_FORM_TYPE_CODE:typeCode}
        :{REQUEST_DEMO_ORGANIZATION_ID:t.organization.id,REQUEST_DEMO_FORM_TYPE:typeCode};
      if(page==='REQUEST_DEMO')values.FORM_PRESENTATION='single';
      for(const key of Object.keys(values))assert(block.parameters.some(x=>x.code===key),key);
      bindings.set(page,[[block.id,values]]);
    }
    const keys=page==='SUBSCRIBE'?tags:[...tags,'SW_TERM',...(production?['CTA_SOURCE']:[])];
    const missing=keys.filter(key=>!t.attributes.some(a=>a.code===key));
    if(production){
      for(const field of t.attributes.filter(a=>keys.includes(a.code))){
        assert.equal(field.className,'java.lang.String',typeCode+' '+field.code);
        assert(!field.required && !field.unique && !field.multiselect,typeCode+' '+field.code);
      }
    }
    if(missing.length){
      const attributeOrder=structuredClone(t.attributeOrder??[]);
      if((production||page==='SUBSCRIBE')&&!attributeOrder.some(g=>g.default))attributeOrder.push({default:[]});
      const hidden=attributeOrder.find(group=>group.default)?.default;
      assert(hidden && (production||page==='SUBSCRIBE'||hidden.some(a=>a.attributeCode==='CTA_SOURCE'&&!a.visible)));
      hidden.push(...missing.map(attributeCode=>({attributeCode,visible:false})));
      await patch('form-type',t,{attributes:t.attributes.concat(missing.map(k=>attribute(k))),attributeOrder});
    }
  }
  for(const [code,used] of [['REQUEST_DEMO',['SNOW_REMOVAL_DEMO','FIELD_SERVICE_EARLY_ACCESS','REQUEST_DEMO']],['PARTNER_FORM',['PARTNER']],['SUBSCRIBE',['SUBSCRIBE']]]){
    if(disable||!used.some(selected))continue;
    const form=await read('block-template','code',code);
    assert.equal(form.organization.code,'SYSTEM');
    await patch('block-template',form,patchTemplate(form,tracker,{production}));
  }
  if(!production && !disable && selected('FIELD_SERVICE')){
    const links=[];
    for(const [suffix,field] of [
      ['HEADER','SECTION_01_HEADER_CORPORATE_REFERENCE_DEMO_REQUEST_HREF'],
      ['HERO','SECTION_02_HERO_COMPOSITE_PHOTO_CTA_PRIMARY_HREF'],
      ['FINAL_CTA','SECTION_13_DECORATIVE_FINAL_CTA_PRIMARY_HREF']
    ]){
      const block=await read('block-template','code','FIELD_SERVICE_LANDING_'+suffix);
      assert(block.parameters.some(p=>p.code===field));
      links.push([block.id,{[field]:'/request-demo.html'}]);
    }
    bindings.set('FIELD_SERVICE',links);
  }
  const bindDocsHeader=async page=>{
    const matches=await list('core-cms/block-template',m('id','code'),[
      eq('code','HEADER'),{property:'id',operator:'IN',type:'ARRAY',value:page.enabledTemplates.join(',')}
    ],10,'SYSTEM');
    assert.equal(matches.length,1,'Expected one enabled documentation header');
    const header=await read('block-template','id',matches[0].id);
    assert(page.enabledTemplates.includes(header.id) && header.code==='HEADER');
    assert.equal(header.organization.code,'SYSTEM');
    const key='HEADER_DEMO_REQUEST_HREF';
    const parameter=header.parameters.find(p=>p.code===key);
    const binding='href="$'+'{'+key+'}"';
    if(!parameter){
      // Keep relative links on other sites. Only the nested docs page needs an override.
      const marker='href="request-demo.html"';
      assert.equal(header.html.split(marker).length,3,'Expected desktop and mobile demo links');
      await patch('block-template',header,{
        html:header.html.replaceAll(marker,binding),
        parameters:header.parameters.concat({code:key,type:'STRING',value:'request-demo.html',options:[],nls:{en:{NAME:'Header / Demo request URL'}}})
      });
    }else{
      assert.equal(parameter.type,'STRING');
      assert.equal(header.html.split(binding).length,3);
    }
    bindings.set('INTRODUCTION',[[header.id,{[key]:'/request-demo.html'}]]);
  };
  const templates=new Map();
  for(const [url,[code,page]] of targets){
    // Article fields are injected at render time. Saving PageContext would
    // require fake POST, AUTHOR and other mandatory values for every article.
    if(page==='ARTICLE'){
      const contexts=await list('core-cms/page-context',[...m('url','site'),ref('organization')],[eq('template.code',code)],500,'SYSTEM');
      assert(contexts.some(c=>c.url===url));
      assert(contexts.every(c=>(c.url===url || (production && c.url.startsWith(url+'/'))) && !c.site && c.organization.code===site));
      const root=await read('block-template','code',code);
      assert.equal(root.organization.code,'SYSTEM');
      const changes=disable?{parameters:structuredClone(root.parameters)}:patchTemplate(root,tracker);
      const cfg={SW_MODE:mode,SW_PAGE:page,...defaults.ARTICLE,SW_CLICK_GOALS:landingClicks};
      changes.parameters=changes.parameters.map(p=>Object.hasOwn(cfg,p.code)&&
        (p.code==='SW_MODE'||['OFF','NONE'].includes(p.value))?{...p,value:cfg[p.code]}:p);
      await patch('block-template',root,changes);
      continue;
    }
    if(!templates.has(code)){
      const root=await read('block-template','code',code);
      assert.equal(root.organization.code,production && page==='BLOG'?site:'SYSTEM');
      if(!disable)await patch('block-template',root,patchTemplate(root,tracker));
      templates.set(code,root);
    }
    const t=templates.get(code);
    const p=await read('page-context','url',url,site);
    assert.equal(p.organization.code,site);
    assert.equal(p.template.id,t.id);
    if(!disable && page==='INTRODUCTION')await bindDocsHeader(p);
    const values=structuredClone(p.values);
    for(const [id,settings] of bindings.get(page)??[]){
      assert(p.enabledTemplates.includes(id),page);
      Object.assign(values[id]??={},settings);
    }
    const params=values[t.id]??={};
    assert(!params.SW_PAGE||params.SW_PAGE==='OFF'||params.SW_PAGE===page);
    params.SW_PAGE=page;
    params.SW_MODE=mode;
    if(!disable){
      const rules=defaults[page]||{};
      params.SW_SECTION_GOALS??=rules.SW_SECTION_GOALS||'NONE';
      params.SW_CLICK_GOALS??=[rules.SW_CLICK_GOALS,landingClicks].filter(Boolean).join(', ');
      assert.deepEqual(parseRules(params.SW_SECTION_GOALS,params.SW_CLICK_GOALS).errors,[],url);
    }
    await patch('page-context',p,{values});
  }
}
