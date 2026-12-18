// Public parameter bindings only. Never forward user/account identity, field values or raw URLs.
export const fields = {
  VISIT_STARTED: 'VISIT_ID ENTRY_PAGE CLICK_ID SOURCE MEDIUM CONTENT DEVICE_TYPE BROWSER_FAMILY OS_FAMILY REFERRER_HOST',
  PAGE_VIEW: 'VISIT_ID PAGE_VIEW_ID PAGE_CODE',
  SECTION_VIEW: 'PAGE_VIEW_ID SECTION_CODE',
  ELEMENT_CLICK: 'PAGE_VIEW_ID ELEMENT_CODE CLICK_ID SECTION_CODE',
  SCROLL_DEPTH: 'PAGE_VIEW_ID DEPTH_PERCENT',
  GOAL_COMPLETED: 'GOAL_CODE RESULT_TYPE RESULT_KEY VISIT_ID PLACEMENT_CODE SOURCE MEDIUM CONTENT',
  FORM_INTERACTION: 'PAGE_VIEW_ID FORM_CODE FORM_INSTANCE_ID STAGE ATTEMPT_ID FIELD_CODE ERROR_CATEGORY HTTP_STATUS RESULT_KEY',
  CALCULATOR_USED: 'PAGE_VIEW_ID CALCULATOR_CODE EQUIPMENT_COUNT PROPERTY_COUNT COST CURRENCY FORMULA_VERSION',
  PLAN_INTERACTION: 'PAGE_VIEW_ID ACTION PRODUCT_CODE BILLING_PERIOD OPTION_CODES PACKS WEATHER_COUNT'
};
export const extra = {
  VISIT_STARTED: 'CAMPAIGN_KEY LINK_CODE TERM',
  PAGE_VIEW: 'CAMPAIGN_KEY LINK_CODE SOURCE MEDIUM CONTENT TERM',
  GOAL_COMPLETED: 'CAMPAIGN_KEY LINK_CODE PAGE_VIEW_ID TERM'
};
export const required = {
  FORM_INTERACTION: 'PAGE_VIEW_ID FORM_CODE FORM_INSTANCE_ID STAGE',
  CALCULATOR_USED: fields.CALCULATOR_USED,
  PLAN_INTERACTION: 'PAGE_VIEW_ID ACTION'
};
export const prefix = 'SERVICEWAND_SITE_';
export const host = 'https://dev-1.servicewand.com';
export const site = 'SERVICEWAND';
export const slug = '/industries/field-service/snow-removal-software';
export const demo = '/snow-removal-request-demo.html';
const corporate='CORPORATE_LANDING_JTE';
export const pages = {
  '/index.html':[corporate,'HOME'],
  '/verticals/field-service':['FIELD_SERVICE_LANDING','FIELD_SERVICE'],
  '/blogs':['TEMPLATE-FIELD_SERVICE_BLOG_INDEX_ROOT','BLOG'],
  '/post':['TEMPLATE-FIELD_SERVICE_BLOG_POST_ROOT','ARTICLE'],
  '/request-demo.html':[corporate,'REQUEST_DEMO'],
  '/partner.html':[corporate,'PARTNER'],
  '/field-service-early-access.html':[corporate,'FIELD_SERVICE_EARLY_ACCESS'],
  '/subscribe.html':[corporate,'SUBSCRIBE'],
  '/success.html':[corporate,'SUCCESS'],
  '/privacy-policy.html':[corporate,'PRIVACY'],
  '/terms-and-conditions.html':[corporate,'TERMS'],
  '/documentation/introduction.html':[corporate,'INTRODUCTION'],
  '/use-cases.html':['USECASES_JTE','USE_CASES'],
  '/industries/field-service/landscaping-software':['VERTICAL_LANDING_JTE','LANDSCAPING'],
  '/snow':['VERTICAL_LANDING_JTE','SNOW_SHORT'],
  [slug]: ['VERTICAL_LANDING_JTE','SNOW_REMOVAL_CLASSIC'],
  [slug+'-new']: ['SNOW_REMOVAL_LANDING','SNOW_REMOVAL'],
  [demo]: ['CORPORATE_LANDING_JTE','SNOW_REMOVAL_DEMO']
};
export function attribute(code, mandatory = false) {
  const numeric = /_COUNT$|^PACKS$|^HTTP_STATUS$|^COST$/.test(code);
  return {code, required:mandatory, multiselect:false, unique:false, freeValue:true,
    className:numeric?'java.lang.Integer':'java.lang.String',
    nls:{en:{NAME:code.replaceAll('_',' ')}}, options:[]};
}
