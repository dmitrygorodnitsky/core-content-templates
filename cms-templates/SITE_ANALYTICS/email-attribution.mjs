import assert from 'node:assert/strict';

// Only the redirect receives the public account code. Website events and forms use cid.
export function recipientCatalog(content) {
  const tree=JSON.parse(content);
  const fields=tree.recipient?.children;
  assert(fields && tree.distribution?.children?.code);
  const entry={
    nls:{en:{NAME:'Recipient reference',DESCRIPTION:'Public account code for the ref parameter of an email short link.'}},
    recipientTypes:['ACCOUNT'],channels:['EMAIL'],
    expression:"entity?.code"
  };
  if(Object.hasOwn(fields,'ref')){
    assert.deepEqual(fields.ref,entry,'Existing recipient.ref has a different definition');
    return content;
  }
  fields.ref=entry;
  return JSON.stringify(tree,null,2);
}

export function recipientBindings(link, parameter) {
  assert.equal(link.type.code,'LINK_TRACKING');
  const id=link.type.id;
  assert.equal(link.attributes?.[id]?.MEDIUM?.value,'email');
  assert.equal(link.attributes?.[id]?.EVENT_KIND?.value,'REDIRECT');
  assert(!link.attributes[id].ACCOUNT_CODE?.value,'Fixed account code on shared link');
  const bindings=structuredClone(link.queryParameters??{});
  const group=bindings[id]??={};
  parameter??=group.ACCOUNT_CODE??'ref';
  assert(typeof parameter==='string' && parameter.trim()===parameter && parameter.length>0);
  for(const [type,parameters] of Object.entries(bindings)){
    for(const [key,value] of Object.entries(parameters)){
      if(type===String(id)&&key==='ACCOUNT_CODE')assert.equal(value,parameter);
      else assert.notEqual(value,parameter,'Recipient parameter is already assigned');
    }
  }
  group.ACCOUNT_CODE=parameter;
  return bindings;
}

// An existing deployment may share the type through its organization hierarchy.
// Reuse that type only after the caller has resolved visibility for the target.
export function emailCampaignType({owner, code, name, existing, visible, tracking}) {
  assert(Number.isSafeInteger(owner?.id) && owner.id>0);
  assert(typeof code==='string' && code.trim() && code===code.trim());
  assert(typeof name==='string' && name.trim());
  assert(tracking?.code==='LINK_TRACKING' && !tracking.isAbstract);
  for(const field of ['ACCOUNT_CODE','MEDIUM','EVENT_KIND','SOURCE'])
    assert(tracking.attributes.some(a=>a.code===field),'LINK_TRACKING requires '+field);
  if(existing){
    assert.equal(existing.code,code);
    assert(!existing.isAbstract && (existing.organization?.id===owner.id || visible===true),
      'Existing campaign type must be visible to the target organization');
    return null;
  }
  return {code,organization:{id:owner.id},isAbstract:false,nls:{en:{NAME:name}},attributes:[]};
}
