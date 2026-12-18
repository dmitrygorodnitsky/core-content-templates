import assert from 'node:assert/strict';
import {fields,required,extra,attribute,prefix,site,host,slug} from './contract.mjs';

import {productionHost,siteAttribute} from './production.mjs';

export async function configure({list,call,m,ref,eq}, {apply=false,backup,only,production=false}={}) {
  const destinationUrl=production?productionHost+slug:host+slug+'-new';
  const one = async (entity,code,cols,org='SYSTEM') => {
    const rows=await list(entity,cols,[eq('code',code)],5,org);
    assert(rows.length<=1,code);
    return rows[0];
  };
  const byCode = code => one('core/organization',code,m('id','code'));
  const [system,owner] = await Promise.all([byCode('SYSTEM'),byCode(site)]);
  const id = obj => ({id:obj.id});
  const save = async (name,row) => {
    const mappings=Object.keys(row).map(k=>['organization','type','campaign','advertisement'].includes(k)?ref(k,'identifier',['id']):{name:k});
    await call('/core-ads/api/'+name+'/save.json',{entities:[row],mappings});
  };
  const cols=[...m('id','code','attributes','nls','isAbstract'),ref('organization')];
  const linkCols=[...m('code','id','queryParameters','enabled','destinationUrl','attributes'),ref('organization'),ref('campaign'),ref('type')];
  const codes=Object.keys(fields).filter(code=>!only||code===only);
  assert(codes.length,'Unknown tracking event');
  const types=[],links=[];
  for(const code of codes){
    const type=await one('core-ads/impression-type',code,cols);
    const link=await one('core-ads/short-link',prefix+code,linkCols,site);
    if(type) types.push(type);
    if(link) links.push(link);
  }
  const getCampaign=()=>one('core-ads/marketing-campaign','SERVICEWAND_SITE_TRAFFIC',[...m('id','code','enabled'),ref('organization'),ref('type')],site);
  let campaign=await getCampaign();
  if(campaign) {
    assert.equal(campaign.organization.code,site);
    assert.equal(campaign.type.code,'WEBSITE_ANALYTICS');
    assert(campaign.enabled);
  }
  if (apply) await backup('ads',{types,links,campaign});
  if(!campaign && apply){
    const code='WEBSITE_ANALYTICS';
    const read=()=>one('core-ads/marketing-campaign-type',code,cols);
    let type=await read();
    if(!type){
      await save('marketing-campaign-type',{code,organization:id(system),nls:{en:{NAME:'Website analytics'}},
        isAbstract:false,attributes:[attribute('GOAL_CODE')]});
      type=await read();
    }
    assert.equal(type.organization.code,system.code);
    await save('marketing-campaign',{code:'SERVICEWAND_SITE_TRAFFIC',organization:id(owner),type:id(type),
      nls:{en:{NAME:'ServiceWand website / technical events'}},enabled:true,
      start:Date.UTC(2026,11,10),end:Date.UTC(2036,11,10)});
    campaign=await getCampaign();
    assert(campaign?.enabled);
  }
  for (const [code,base] of Object.entries(fields)) {
    if (only && code!==only) continue;
    const getType=()=>one('core-ads/impression-type',code,cols);
    let type=types.find(x=>x.code===code);
    const keys=(base+' '+(extra[code]||'')).trim().split(' ');
    const missing=keys.filter(k=>!type?.attributes.some(a=>a.code===k));
    assert(production || type || required[code],code);
    if(type) {
      assert.equal(type.organization.code,system.code);
      assert(type.attributes.every(a=>!a.required||keys.includes(a.code)),code);
      if(production) {
        assert(!type.isAbstract);
        for(const existing of type.attributes.filter(a=>keys.includes(a.code))){
          const expected=siteAttribute(code,existing.code);
          assert.equal(existing.className,expected.className,code+' '+existing.code);
          assert(!existing.unique && !existing.multiselect,code+' '+existing.code);
          if(!existing.freeValue)assert(expected.options.length && expected.options.every(o=>
            existing.options.some(item=>String(item.value)===o.value)),code+' options '+existing.code);
        }
      } else assert(missing.every(k=>extra[code]?.split(' ').includes(k)),code+' missing '+missing);
    }
    if(missing.length){
      console.log(code,'add',missing.join(' '));
      if(!apply) {
        if(production && !type) assert(!links.some(l=>l.code===prefix+code));
        if(!production || !type) continue;
      } else {
        const additions=missing.map(k=>production?siteAttribute(code,k):attribute(k,required[code]?.split(' ').includes(k)));
        const attrs=type?.attributes||[];
        await save('impression-type',{...(type?{id:type.id,optimistic:type.optimistic}:{}),organization:id(system),code,
          nls:type?.nls||{en:{NAME:code.replaceAll('_',' ')}},isAbstract:false,attributes:[...attrs,...additions]});
        type=await getType();
        for(const attr of attrs) assert.deepEqual(type.attributes.find(a=>a.code===attr.code),attr);
      }
    }
    if(apply || !missing.length) assert(keys.every(k=>type.attributes.some(a=>a.code===k)));
    const linkCode=prefix+code;
    const bindings={[type.id]:Object.fromEntries(keys.map(k=>[k,k.toLowerCase()]))};
    let link=links.find(l=>l.code===linkCode);
    if(!link&&apply){
      const row={organization:id(owner),type:id(type),code:linkCode,nls:{en:{NAME:'Website analytics / '+code}},
        destinationUrl,enabled:true,attributes:{},queryParameters:bindings};
      if(campaign){
        assert.equal(campaign.organization.code,site);
        assert.equal(campaign.type.code,'WEBSITE_ANALYTICS');
        row.campaign=id(campaign);
      }
      await save('short-link',row);
      link=await one('core-ads/short-link',linkCode,[...m('id','code','queryParameters','enabled','destinationUrl','attributes'),ref('organization'),ref('campaign'),ref('type')],site);
    }
    if(link){
      assert.equal(link.organization.code,site);
      assert.equal(link.campaign?.id,campaign?.id);
      assert.equal(link.type.id,type.id);
      assert.equal(link.enabled,true);
      assert.equal(link.destinationUrl,destinationUrl);
      if(bindings[type.id].TERM && !Object.hasOwn(link.queryParameters?.[type.id]??{},'TERM')){
        const old=structuredClone(bindings);
        delete old[type.id].TERM;
        assert.deepEqual(link.queryParameters,old,linkCode+' unexpected bindings');
        console.log(linkCode,'bind TERM');
        if(!apply)continue;
        const before=await one('core-ads/short-link',linkCode,[...m('id','code','queryParameters','enabled','destinationUrl','attributes'),ref('organization'),ref('campaign'),ref('type')],site);
        // Updating the declaring type also increments its nested optimistic version.
        const expected=structuredClone(link);
        if(Object.hasOwn(expected.type,'optimistic'))expected.type.optimistic=type.optimistic;
        assert.deepEqual(before,expected,'Short link changed before update');
        await save('short-link',{id:link.id,queryParameters:bindings});
        const updated=await one('core-ads/short-link',linkCode,[...m('id','code','queryParameters','enabled','destinationUrl','attributes'),ref('organization'),ref('campaign'),ref('type')],site);
        const after={...before,queryParameters:bindings};
        if(Object.hasOwn(before,'optimistic'))after.optimistic=before.optimistic+1;
        assert.deepEqual(updated,after);
        link=updated;
      }
      assert.deepEqual(link.queryParameters,bindings);
    }
    console.log(linkCode,link?'verified':'missing');
  }
}
