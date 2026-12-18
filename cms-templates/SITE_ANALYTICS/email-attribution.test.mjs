import test from 'node:test';
import assert from 'node:assert/strict';
import {recipientCatalog,recipientBindings,emailCampaignType} from './email-attribution.mjs';

test('Account email ref leaves the template catalog intact on repeat',()=>{
  const catalog={recipient:{children:{firstName:{}}},distribution:{children:{code:{}}},tracking:{children:{logoUrl:{}}}};
  const next=recipientCatalog(JSON.stringify(catalog));
  assert.equal(recipientCatalog(next),next);
  const tree=JSON.parse(next), field=tree.recipient.children.ref;
  assert.deepEqual(field.recipientTypes,['ACCOUNT']);
  assert.deepEqual(field.channels,['EMAIL']);
  delete tree.recipient.children.ref;
  assert.deepEqual(tree,catalog);
  assert.throws(()=>recipientCatalog(next.replace('entity?.code','entity?.other')));
});
test('Bind ref to account code on shared email redirects only',()=>{
  const link={type:{code:'LINK_TRACKING',id:7},attributes:{7:{MEDIUM:{value:'email'},EVENT_KIND:{value:'REDIRECT'}}},queryParameters:{7:{CONTENT:'placement'}}};
  link.queryParameters=recipientBindings(link);
  assert.deepEqual(recipientBindings(link),{7:{CONTENT:'placement',ACCOUNT_CODE:'ref'}});
  assert.throws(()=>recipientBindings({...link,queryParameters:{8:{USER_ID:'ref'}}}));
  const alternate=recipientBindings({...link,queryParameters:{}},'recipient');
  assert.deepEqual(alternate,{7:{ACCOUNT_CODE:'recipient'}});
  assert.deepEqual(recipientBindings({...link,queryParameters:alternate}),alternate);
  assert.throws(()=>recipientBindings(link,'recipient'));
  assert.throws(()=>recipientBindings(link,'placement'));
  link.attributes[7].EVENT_KIND.value='LOGO_LOADED';
  assert.throws(()=>recipientBindings(link));
});

test('Email campaign setup reuses an existing type and rejects an incomplete tracking contract',()=>{
  const input={owner:{id:12},code:'EMAIL',name:'Email campaign',
    tracking:{code:'LINK_TRACKING',attributes:['ACCOUNT_CODE','MEDIUM','EVENT_KIND','SOURCE'].map(code=>({code}))}};
  const created=emailCampaignType(input);
  assert.deepEqual(created,{organization:{id:12},code:'EMAIL',nls:{en:{NAME:'Email campaign'}},isAbstract:false,attributes:[]});
  assert.equal(emailCampaignType({...input,existing:created}),null);
  const existing={...created,organization:{id:1}};
  assert.throws(()=>emailCampaignType({...input,existing}));
  assert.equal(emailCampaignType({...input,existing,visible:true}),null);
  assert.throws(()=>emailCampaignType({...input,existing:{...created,isAbstract:true}}));
  assert.throws(()=>emailCampaignType({...input,tracking:{code:'LINK_TRACKING',attributes:[]}}));
});
