export const clickGoals=['DEMO_CLICKED','SALES_CLICKED','EARLY_ACCESS_CLICKED','PARTNER_CLICKED','ARTICLE_CLICKED','PRICING_CLICKED','SUBSCRIBE_CLICKED','CONTACT_CLICKED'];
export const sectionGoals=['ROUTING_VIEWED','SAVINGS_VIEWED','FEATURES_VIEWED','FAQ_VIEWED','ARTICLE_VIEWED','USE_CASES_VIEWED','PRICING_VIEWED'];
// No HTML, CSS selectors or code from the editor. Only allow interaction goals.
export function parseRules(sectionText, clickText) {
  const errors=[];
  function parse(raw, allowed) {
    const map=new Map();
    for(const part of String(raw||'').split(',')){
      const rule=part.trim().toUpperCase();
      if(!rule||rule==='NONE')continue;
      const [key,goal,...rest]=rule.split('=').map(s=>s.trim());
      if(rest.length||!/^[A-Z0-9_-]{1,64}$/.test(key)||!allowed.includes(goal)){
        errors.push('Invalid mapping '+rule.slice(0,90));
        continue;
      }
      if(map.has(key)){errors.push('Duplicate '+key);map.delete(key);continue;}
      map.set(key,goal);
    }
    return map;
  }
  const sections=parse(sectionText,sectionGoals);
  const clicks=parse(clickText,clickGoals);
  return {sections,clicks,errors};
}
export const defaults={
  SNOW_REMOVAL:{
    SW_SECTION_GOALS:'ROUTING=ROUTING_VIEWED, ROUTING_SAVINGS=SAVINGS_VIEWED, FAQ=FAQ_VIEWED',
    SW_CLICK_GOALS:'hero_demo=DEMO_CLICKED, routing_demo=DEMO_CLICKED, mobile_demo=DEMO_CLICKED, portal_demo=DEMO_CLICKED, quoting_demo=DEMO_CLICKED, faq_demo=DEMO_CLICKED, final_demo=DEMO_CLICKED, pricing_enterprise=SALES_CLICKED, expansion_requirements=SALES_CLICKED'
  },
  FIELD_SERVICE:{SW_SECTION_GOALS:'FEATURES=FEATURES_VIEWED, FAQ=FAQ_VIEWED',SW_CLICK_GOALS:'hero_demo=DEMO_CLICKED, final_demo=DEMO_CLICKED'},
  ARTICLE:{SW_SECTION_GOALS:'ARTICLE=ARTICLE_VIEWED'},
  BLOG:{SW_CLICK_GOALS:'read_article=ARTICLE_CLICKED'},
  USE_CASES:{SW_SECTION_GOALS:'USE_CASES=USE_CASES_VIEWED'}
};
export const landingClicks='request_demo=DEMO_CLICKED, early_access=EARLY_ACCESS_CLICKED, open_partner=PARTNER_CLICKED, open_checkout=SUBSCRIBE_CLICKED';
