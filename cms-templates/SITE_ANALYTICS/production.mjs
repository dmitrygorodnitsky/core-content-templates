// Canonical website routes. The -new Snow alias redirects without loading a landing page.
import {pages,slug,attribute,required} from './contract.mjs';

export const productionHost='https://servicewand.com';
export const productionPages=Object.fromEntries([
  '/index.html','/request-demo.html','/partner.html',
  '/field-service-early-access.html','/success.html','/privacy-policy.html',
  '/terms-and-conditions.html','/documentation/introduction.html','/snow-removal-request-demo.html'
].map(path=>[path,pages[path]]));
productionPages['/industries/field-service']=pages['/verticals/field-service'];
productionPages[slug]=pages[slug+'-new'];
productionPages['/blogs']=['FIELD_SERVICE_BLOG_INDEX_ROOT','BLOG'];
productionPages['/blog']=['FIELD_SERVICE_BLOG_POST_ROOT','ARTICLE'];

// Attribute contracts match the public site event payload. No account IDs or user IDs are accepted.
const mandatory={
  VISIT_STARTED:'VISIT_ID ENTRY_PAGE', PAGE_VIEW:'VISIT_ID PAGE_VIEW_ID PAGE_CODE',
  ELEMENT_CLICK:'PAGE_VIEW_ID ELEMENT_CODE CLICK_ID', SECTION_VIEW:'PAGE_VIEW_ID SECTION_CODE',
  SCROLL_DEPTH:'PAGE_VIEW_ID DEPTH_PERCENT', GOAL_COMPLETED:'GOAL_CODE RESULT_TYPE RESULT_KEY'
};
export function siteAttribute(type,key) {
  const definition=attribute(key,(mandatory[type]||required[type]).split(' ').includes(key));
  if(key==='DEVICE_TYPE'||key==='DEPTH_PERCENT'){
    const depth=key==='DEPTH_PERCENT';
    definition.freeValue=false;
    if(depth) definition.className='java.lang.Integer';
    // Browser tracking supplies lowercase values. Core also derives uppercase codes from the user agent.
    const devices=['desktop','mobile','tablet'];
    definition.options=(depth?['25','50','75','100']:[...devices,...devices.map(v=>v.toUpperCase())]).map(value=>({
      value,nls:{en:{NAME:depth?value+'%':value[0].toUpperCase()+value.slice(1).toLowerCase()}}
    }));
  }
  return definition;
}
