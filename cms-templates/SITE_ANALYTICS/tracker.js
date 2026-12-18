// ServiceWand site analytics. Runs only on explicitly configured pages.
(function siteAnalytics() {
  'use strict';
  const settings = document.querySelector('[data-sw-analytics]');
  const production = /* production */ false;
  const origin = /* origin */ '';
  if (!settings || window.swSiteAnalytics || location.origin !== origin) return;
  const config = settings.dataset;
  /* rule parser */
  const allowed = /* routes */ {};
  const path = location.pathname.replace(/^\/[a-z]{2}(?:-[A-Z]{2})?\//,'/');
  const blogPath=production?'/blog':'/post';
  const route=path==='/'?'/index.html':path.startsWith(blogPath+'/')?blogPath:path;
  if (config.swAnalytics !== (production?'LIVE':'QA') || !config.page || allowed[route] !== config.page) return;
  const rules=parseRules(config.sectionGoals,config.clickGoals);
  if(rules.errors.length){rules.sections.clear();rules.clicks.clear();}
  const params = new URLSearchParams(location.search);
  const modeKey = production ? 'sw:servicewand:live' : 'sw:servicewand:qa';
  const embedded = window.top !== window.self || params.has('preview');
  const requested = embedded ? 'preview' : params.get('sw_analytics');
  const read = key => { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } };
  const put = (key,value) => { try { sessionStorage.setItem(key,JSON.stringify(value)); } catch {} };
  let mode;
  if (production) {
    // Refuse tracking even on a tagged landing. Only the local preview is allowed.
    if (requested === 'off') {
      put(modeKey,'off');
      put(modeKey+':live',null);
      return;
    }
    if (requested === 'preview') mode='preview';
    else {
      if (navigator.globalPrivacyControl || navigator.doNotTrack === '1' ||
          read(modeKey) === 'off' || requested !== null) return;
      mode='live';
    }
  } else {
    if (requested !== null && !embedded) put(modeKey, ['preview','test'].includes(requested) ? requested : null);
    mode = requested || read(modeKey);
    if (!['test','preview'].includes(mode)) return;
  }
  const preview = mode === 'preview';
  let suspended=false;
  const optedOut=()=>production && !preview && (navigator.globalPrivacyControl ||
    navigator.doNotTrack==='1' || read(modeKey)==='off');
  const storage = modeKey + ':' + mode;
  const uuid = () => crypto.randomUUID();
  const validCid = v => /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
  const clean = v => /^[a-z0-9_-]{1,64}$/i.test(v || '') ? v : '';
  const token = k => clean(params.get(k));
  const safe = fn => (...args) => { try { return fn(...args); } catch { /* Analytics never blocks the page. */ } };
  const log = [];
  let panel;
  function note(type,fields,status) {
    const record = {type,fields,status};
    log.push(record);
    if (log.length>150) log.shift();
    if (preview) {
      if (!panel) {
        panel = document.createElement('details');
        panel.style.cssText='position:fixed;bottom:8px;right:8px;z-index:2147483646;width:min(460px,95vw);max-height:38vh;overflow:auto;background:#102735;color:white;padding:12px;font:13px/1.5 monospace;overflow-wrap:anywhere';
        const title = document.createElement('summary');
        title.textContent='Analytics preview · local only';
        panel.append(title);
        document.body.append(panel);
      }
      const line = document.createElement('div');
      line.textContent=type+' · '+JSON.stringify(fields);
      panel.append(line);
      if(panel.children.length>151) panel.children[1].remove();
    }
    return record;
  }

  if(preview) for(const error of rules.errors)note('CONFIG_ERROR',{error},'invalid');
  const idle = 30*60*1000;
  const referrer = safe(()=>new URL(document.referrer))();
  const external = referrer && referrer.origin!==location.origin;
  const engine = external && referrer.hostname.match(/(?:^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu)\.[a-z.]+$/i);
  // History navigation can also rebuild the document from scratch. Its original
  // URL and referrer describe an earlier touch, not another marketing click.
  const historyLoad = globalThis.performance?.getEntriesByType?.('navigation')?.[0]?.type === 'back_forward';
  const link = historyLoad ? '' : token('sl');
  const supplied = link && validCid(params.get('cid')) ? params.get('cid') : '';
  const incoming = historyLoad ? {SOURCE:'direct',MEDIUM:'none'} : {
    SOURCE:token('utm_source') || (engine ? engine[1] : external ? 'referral' : 'direct'),
    MEDIUM:token('utm_medium') || (engine ? 'organic' : external ? 'referral' : 'none'),
    CAMPAIGN_KEY:token('utm_campaign'), CONTENT:token('utm_content'), TERM:token('utm_term'), LINK_CODE:link
  };
  const explicit = !historyLoad && (external || link || ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'].some(token));
  let visit = read(storage);
  // An internal CTA can refine an existing placement without starting a new acquisition.
  const dimensions=['SOURCE','MEDIUM','CAMPAIGN_KEY'];
  const partial=explicit && !external && !link && visit?.last && Date.now()-visit.at<idle &&
    [['utm_source','SOURCE'],['utm_medium','MEDIUM'],['utm_campaign','CAMPAIGN_KEY']]
      .every(([tag,key])=>!token(tag)||token(tag)===visit.last[key]);
  if(partial) {
    const {CONTENT,TERM}=incoming;
    Object.assign(incoming,visit.last);
    if(params.has('utm_content')) incoming.CONTENT=CONTENT;
    if(params.has('utm_term')) incoming.TERM=TERM;
  }
  const newSource = explicit && dimensions.some(k=>incoming[k]!==visit?.last?.[k]);
  const page = () => ({PAGE_VIEW_ID:view, PAGE_CODE:config.page});
  const device = () => {
    const ua=navigator.userAgent;
    return {
      DEVICE_TYPE:/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)?'tablet':/Mobile|iPhone/i.test(ua)?'mobile':'desktop',
      OS_FAMILY:/iPhone|iPad/.test(ua)?'iOS':/Android|Windows|Mac OS|Linux/.exec(ua)?.[0]||'Other',
      BROWSER_FAMILY:/Edg\//.test(ua)?'Edge':/Firefox|Chrome|Safari/.exec(ua)?.[0]||'Other',
      REFERRER_HOST:external ? referrer.hostname : ''
    };
  };
  const send = async (type,fields,control) => {
    if(optedOut()) throw Error('Tracking disabled');
    const query = new URLSearchParams(control);
    for(const [k,v] of Object.entries(fields)) if(v!=='' && v!=null) query.set(k.toLowerCase(),v);
    const url='/core-ads/r/SERVICEWAND_SITE_'+type+'?'+query;
    const result = await fetch(url,{method:'POST',keepalive:true,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
    if (!result.ok) throw Error('HTTP '+result.status);
    return result;
  };
  let ready, view, seen, thresholds;
  function save() {
    if(suspended || optedOut()) return;
    const current=read(storage);
    if(current && current.id!==visit.id && current.at>visit.at) return;
    if(current?.id===visit.id && current.at>visit.at) return;
    put(storage,visit);
  }
  function emit(type,values,eventId=uuid()) {
    if(suspended || optedOut()) return;
    const record=note(type,values,preview?'preview':'pending');
    if(preview) return;
    // A fast navigation can discard the response to op=start. Keep the original
    // view and interaction IDs until Core returns a usable correlation ID.
    if(visit.pending && visit.pending.events.length<100 && type!=='VISIT_STARTED'){
      visit.pending.events.push({type,values,eventId});
      save();
    }
    ready.then(async cid=>{
      if(!validCid(cid)) throw Error('No server cid');
      const post = () => send(type,values,{cid,eventId});
      try { await post(); } catch (error) {
        if(/^HTTP 4/.test(error.message)) throw error;
        await post();
      }
      record.status='accepted';
    }).catch(()=>{ record.status='failed'; });
  }
  function start(first,touch,cid,updateTouch=explicit) {
    view=uuid(); seen=new Set(); thresholds=new Set();
    if(first) visit={id:uuid(),at:Date.now(),first:touch,last:touch,goals:[],cid};
    else {
      visit.at=Date.now();
      if (updateTouch) {
        visit.last=touch;
        if(!partial){delete visit.cta;delete visit.click;delete visit.from;}
      }
      if (cid) visit.cid=cid;
    }
    const pending=visit.pending;
    if(first || pending) {
      const fields=pending?.fields||{VISIT_ID:visit.id,ENTRY_PAGE:config.page,...touch,...device(),CLICK_ID:cid};
      const eventId=pending?.eventId||uuid();
      delete visit.pending;
      if(cid || preview) {
        ready=Promise.resolve(cid);
        emit('VISIT_STARTED',fields,eventId);
      } else {
        const record=note('VISIT_STARTED',fields,'pending');
        const current=visit;
        current.pending={fields,eventId,events:[]};
        ready=send('VISIT_STARTED',fields,{op:'start',eventId}).then(r=>r.json()).then(data=>{
          if(!validCid(data.cid)) throw Error('Invalid start');
          current.cid=data.cid;
          delete current.pending;
          if(current===visit) save();
          record.status='accepted';
          return data.cid;
        }).catch(()=>{record.status='failed';return null;});
      }
      for(const item of pending?.events||[]){
        if(/^(PAGE_VIEW|SECTION_VIEW|ELEMENT_CLICK|SCROLL_DEPTH|GOAL_COMPLETED|FORM_INTERACTION|CALCULATOR_USED|PLAN_INTERACTION)$/.test(item.type))
          emit(item.type,item.values,item.eventId);
      }
    } else ready=Promise.resolve(visit.cid);
    save();
    emit('PAGE_VIEW',{...page(),VISIT_ID:visit.id,...visit.last});
  }
  function active(){
    if(suspended || optedOut()) return;
    const now=Date.now();
    if(now-visit.at>=idle) start(true,{SOURCE:'direct',MEDIUM:'none'},'');
    else if(now-visit.at>1000) {visit.at=now;save();}
  }
  function goal(code,result,ruleMatch=false) {
    if(!code||(!ruleMatch&&config[code.toLowerCase()]!=='true')||config[code.toLowerCase()]==='false') return;
    const key=code+'|'+(result||visit.id);
    if(visit.goals.includes(key)) return;
    visit.goals.push(key); save();
    emit('GOAL_COMPLETED',{...visit.last, VISIT_ID:visit.id,PAGE_VIEW_ID:view,
      GOAL_CODE:code,RESULT_TYPE:result?'Form':'Visit',RESULT_KEY:result||visit.id,
      PLACEMENT_CODE:visit.last.CONTENT||visit.last.LINK_CODE});
  }
  const isNew=!visit||Date.now()-visit.at>=idle||newSource||(!preview&&!supplied&&!visit.pending&&!validCid(visit.cid));
  start(isNew,incoming,supplied);

  const formCode=({SNOW_REMOVAL_DEMO:'SNOW_REMOVAL_REQUEST_DEMO',FIELD_SERVICE_EARLY_ACCESS:'FIELD_SERVICE_EARLY_ACCESS',
    REQUEST_DEMO:'REQUEST_DEMO_FORM_TYPE',PARTNER:'GENERAL_PARTNERS_FORM',SUBSCRIBE:'PLAN_SUBSCRIPTION'})[config.page];
  const sectionSelector='section[id],section[data-block],section.request-demo,section.partner-form,[data-ps-section="purchase"],[data-use-cases],#route-optimization-calculator,[data-sw-section]';
  function sectionCode(el) {
    if(!el)return '';
    if(el.matches('.request-demo,.partner-form'))return 'DEMO_FORM';
    if(el.matches('[data-ps-section="purchase"]'))return 'CHECKOUT';
    if(el.matches('[data-blog-post]'))return 'ARTICLE';
    if(el.matches('[data-blog-index]'))return 'BLOG_INDEX';
    if(el.matches('[data-use-cases]'))return 'USE_CASES';
    const code=el.dataset.swSection||el.id||el.dataset.block||'';
    return clean(code.replace(/[.-]/g,'_')).toUpperCase();
  }
  const instance=uuid();
  let attempt,started=false;
  function formEvent(stage,attrs={}) {
    emit('FORM_INTERACTION',{PAGE_VIEW_ID:view,FORM_CODE:formCode,FORM_INSTANCE_ID:instance,STAGE:stage,ATTEMPT_ID:attempt,...attrs});
  }
  const timers=new Map();
  const sections=[...document.querySelectorAll(sectionSelector)];
  const excluded=new Set((config.skipSections||'').toUpperCase().split(',').map(s=>s.trim()));
  function visible(el) {
    const box=el.getBoundingClientRect();
    return !document.hidden && box.width>0 && box.height>0 && box.left<innerWidth && box.right>0 &&
      Math.min(innerHeight,box.bottom)-Math.max(0,box.top)>=Math.min(innerHeight,box.height)/2;
  }
  function measure(){
    if(!document.hidden && Date.now()-visit.at>=idle) return;
    for(const el of sections) {
      const code=sectionCode(el);
      if(!code||excluded.has(code)||seen.has(code)) continue;
      if(!visible(el)||(code==='ARTICLE'&&!el.querySelector('[data-blog-render-state="ready"]'))){ clearTimeout(timers.get(el));timers.delete(el);continue; }
      if(timers.has(el)) continue;
      const original=view;
      timers.set(el,setTimeout(safe(()=>{
        timers.delete(el);
        if(original!==view||!visible(el)||seen.has(code)||Date.now()-visit.at>=idle) return;
        seen.add(code);
        emit('SECTION_VIEW',{PAGE_VIEW_ID:view,SECTION_CODE:code});
        if(rules.sections.has(code))goal(rules.sections.get(code),null,true);
        else if(code==='PRICING') goal('PRICING_VIEWED');
        if(formCode && (code==='DEMO_FORM'||code==='CHECKOUT')) formEvent('VIEW');
      }),1000));
    }
    if(document.hidden) return;
    const depth=100*(scrollY+innerHeight+1)/document.documentElement.scrollHeight;
    for(const percent of [25,50,75,100]) if(depth>=percent&&!thresholds.has(percent)){
      thresholds.add(percent);
      emit('SCROLL_DEPTH',{PAGE_VIEW_ID:view,DEPTH_PERCENT:percent});
    }
  }
  let frame=0;
  const schedule=()=>{if(!frame) frame=requestAnimationFrame(safe(()=>{frame=0;measure();}));};
  addEventListener('scroll',safe(()=>{active();schedule();}),{passive:true});
  addEventListener('resize',schedule);
  document.addEventListener('visibilitychange',safe(()=>{if(!document.hidden) active();measure();}));
  // A restored document still holds the old visit and the old delivery promise.
  // Never replay its URL as a fresh campaign click.
  addEventListener('pagehide',event=>{
    suspended=event.persisted;
    timers.forEach(clearTimeout);timers.clear();
    clearTimeout(calcTimer);
  });
  function syncVisit(restored=false){
    const latest=read(storage);
    if(!latest?.id || !latest.last) return;
    const changed=visit.id!==latest.id;
    if(!restored && !changed && latest.pending && visit.pending) return;
    visit=latest;
    if(Date.now()-visit.at>=idle) return;
    if(changed || latest.pending){
      attempt=undefined;started=false;
      start(false,latest.last,latest.cid,false);
    }else ready=Promise.resolve(latest.cid);
  }
  addEventListener('pageshow',safe(event=>{
    if(event.persisted){
      if(optedOut()) return;
      suspended=false;
      syncVisit(true);
      active();
    }
    schedule();
  }));
  if(window.ResizeObserver) new ResizeObserver(schedule).observe(document.body);
  const article=document.querySelector('[data-blog-document]');
  if(article && window.MutationObserver)new MutationObserver(schedule).observe(article,{attributes:true,attributeFilter:['data-blog-render-state']});
  schedule();

  let calcTimer,lastCalc;
  const calculate=()=>{
    clearTimeout(calcTimer);
    calcTimer=setTimeout(safe(()=>{
      const root=document.getElementById('route-optimization-calculator');
      const units=Number(root.querySelector('#snow-routing-equipment').value);
      const sites=Number(root.querySelector('#snow-routing-properties').value);
      const cost=root.querySelector('[data-routing-estimate]').textContent.replace(/[^0-9]/g,'');
      const signature=[units,sites,cost].join('/');
      if(!cost||!Number.isSafeInteger(units)||!Number.isSafeInteger(sites)||root.querySelector('[aria-invalid=true]')||lastCalc===signature) return;
      lastCalc=signature;
      emit('CALCULATOR_USED',{PAGE_VIEW_ID:view,CALCULATOR_CODE:'ROUTING',EQUIPMENT_COUNT:units,
        PROPERTY_COUNT:sites,COST:Number(cost),CURRENCY:'USD',FORMULA_VERSION:'routing-v1'});
      goal('ROUTING_COST_CALCULATED');
    }),550);
  };
  const cta = value=>/^(hero_demo|routing_demo|quoting_demo|mobile_demo|portal_demo|onboarding_setup|pricing_enterprise|expansion_requirements|faq_demo|final_demo|pricing_subscribe)$/.test(value)?value:'';
  const product = value => /^SERVICEWAND_[A-Z0-9_]{1,48}$/.test(value)?value:'';
  document.addEventListener('click',safe(event=>{
    const el=event.target.closest('a,button,summary,[role=button]');
    if(!el||el.closest('[aria-disabled=true],:disabled')||panel?.contains(el))return;
    active();
    const url=el.matches('a[href]')?new URL(el.href,location.href):null;
    const q=url?.searchParams || new URLSearchParams();
    const block=el.closest(sectionSelector);
    const section=sectionCode(block);
    const code=cta(q.get('cta_source'));
    const plan=product(q.get('plan')||el.dataset.planCode||el.closest('a.plan-btn')?.closest('[data-plan-code]')?.dataset.planCode);
    const billing=el.matches('[data-billing-switch] button,[data-billing-option]');
    const addons=el.hasAttribute('data-continue');
    const contact=['mailto:','tel:'].includes(url?.protocol);
    const target=url?.pathname.split('/').pop();
    const destination=target==='request-demo'||target==='request-demo.html'||target==='snow-removal-request-demo.html'?
      (block?.matches('.herop')?'hero_demo':block?.matches('.final-cta-section')?'final_demo':'request_demo'):
      target==='field-service-early-access.html'?'early_access':target==='partner.html'?'open_partner':
      target==='subscribe.html'?'open_checkout':url?.pathname.includes(blogPath+'/')?'read_article':'';
    const element=clean(el.dataset.swElement)||code|| (billing?'billing_period':addons?'confirm_addons':plan?'choose_plan':
      contact?url.protocol.slice(0,-1):destination|| (el.matches('summary')?'expand':el.hasAttribute('data-routing-target')?'calculator_step':
      url?.hash?clean(url.hash.slice(1)):url?'navigation':''));
    const clickId=uuid();
    if(element && config.trackClicks==='true') emit('ELEMENT_CLICK',{PAGE_VIEW_ID:view,ELEMENT_CODE:element,SECTION_CODE:section,CLICK_ID:clickId});
    if(element && config.trackClicks==='true'){
      const mapped=rules.clicks.get(element.toUpperCase());
      if(mapped)goal(mapped,null,true);
      else if(contact)goal('CONTACT_CLICKED');
    }
    if(el.hasAttribute('data-routing-target')) calculate();
    if(url?.origin===location.origin&&destination&&destination!=='read_article'){
      visit.cta=code;visit.click=clickId;visit.from=config.page;save();
    }
    if(!billing&&!addons&&!plan)return;
    if(billing && (el.getAttribute('aria-checked')==='true'||el.getAttribute('aria-pressed')==='true')) return;
    const period=el.dataset.period||el.dataset.billingOption||q.get('period')||document.querySelector('[data-billing-switch] [aria-checked=true]')?.dataset.period;
    const values={PAGE_VIEW_ID:view,ACTION:billing?'PERIOD_CHANGED':addons?'ADDONS_CONFIRMED':'PLAN_SELECTED',
      PRODUCT_CODE:plan,BILLING_PERIOD:period==='annual'?'YEARLY':clean(period)?.toUpperCase()};
    if(addons) {
      values.PACKS=Number(q.get('packs'))||0;
      values.WEATHER_COUNT=Number(q.get('weather'))||0;
      values.OPTION_CODES=[values.PACKS?'EXPANSION':'',values.WEATHER_COUNT?'WEATHER':''].filter(Boolean).join(',');
    }
    emit('PLAN_INTERACTION',values);
    if(!billing)goal(addons?'ADDONS_CONFIGURED':'PLAN_SELECTED');
  }),true);
  function startForm(){
    if(!formCode||started)return;
    started=true;
    formEvent('START');
    goal('FORM_STARTED');
    if(config.page==='SUBSCRIBE')goal('CHECKOUT_STARTED');
  }
  document.addEventListener('click',safe(event=>{
    if(config.page==='SUBSCRIBE' && event.target.closest('.ps-form button,.ps-form input,.ps-form select'))startForm();
  }),true);
  document.addEventListener('input',safe(event=>{
    active();
    if(event.target.closest('#route-optimization-calculator')) calculate();
    if(event.target.closest('#form-container,.ps-form'))startForm();
  }),true);
  document.addEventListener('submit',safe(event=>{
    if(!event.target.closest('#form-container'))return;
    attempt=uuid();
    queueMicrotask(safe(()=>{
      const invalid=event.target.querySelectorAll('.df-field .df-input--error, .df-choice-custom--error');
      const codes=new Set([...invalid].map(el=>clean(el.name||el.closest('.df-field')?.querySelector('[name]')?.name)));
      for(const code of codes)formEvent('VALIDATION_ERROR',{FIELD_CODE:code,ERROR_CATEGORY:'VALIDATION'});
    }));
  }),true);
  document.addEventListener('invalid',safe(event=>{
    if(event.target.closest('#form-container')) formEvent('VALIDATION_ERROR',{FIELD_CODE:clean(event.target.name),ERROR_CATEGORY:'VALIDATION'});
  }),true);

  function trackingValues(){
    return {SW_VISIT_ID:visit.id,SW_CLICK_ID:visit.click,SW_PAGE_CODE:visit.from||config.page,
      SW_FIRST_SOURCE:visit.first.SOURCE,SW_LAST_SOURCE:visit.last.SOURCE,SW_CAMPAIGN_KEY:visit.last.CAMPAIGN_KEY,
      SW_CONTENT:visit.last.CONTENT,...(config.page!=='SUBSCRIBE' && visit.last.TERM ? {SW_TERM:visit.last.TERM} : {}),
      SW_CID:visit.cid,SW_MEDIUM:visit.last.MEDIUM,SW_LINK_CODE:visit.last.LINK_CODE};
  }
  function checkout(stage,value){
    if(suspended || optedOut()) return;
    if(config.page!=='SUBSCRIBE')return;
    if(stage==='SUBMIT'){
      syncVisit();active();startForm();attempt=uuid();formEvent('SUBMIT');
      if(!preview){
        const attrs=value.attributes[value.type.id];
        for(const [k,v] of Object.entries(trackingValues()))if(v)attrs[k]={value:v};
      }
    }else if(stage==='SUCCESS' && attempt && /^[1-9]\d*$/.test(String(value))){
      formEvent('SUCCESS',{RESULT_KEY:String(value)});
      attempt=undefined;
    }else if(stage==='SUBMIT_ERROR' && attempt){
      formEvent('SUBMIT_ERROR',{ERROR_CATEGORY:value?'HTTP':'NETWORK',HTTP_STATUS:value||undefined});
      attempt=undefined;
    }
  }
  function attach(form) {
    if(form.cfg.formTypeCode!==formCode||form.cfg.dryRun||typeof form._createForm!=='function')return;
    const original=form._createForm;
    form._createForm=async function(attrs,...args){
      const tracking=safe(()=>{
        if(suspended || optedOut()) return;
        syncVisit();active();attempt=attempt||uuid();formEvent('SUBMIT');
        const values=trackingValues();
        return Object.fromEntries(Object.entries(values).filter(([key,v])=>v&&this._schema?.attributes?.some(a=>a.code===key)));
      })();
      let result;
      try { result=await original.call(this,tracking&&!preview?{...attrs,...tracking}:attrs,...args); }
      catch(error) {
        safe(()=>{
          const status=Number(/^HTTP (\d{3})/.exec(error.message)?.[1]);
          formEvent('SUBMIT_ERROR',{ERROR_CATEGORY:status?'HTTP':error.name==='TimeoutError'?'TIMEOUT':'NETWORK',HTTP_STATUS:status||undefined});
        })();
        attempt=undefined;
        throw error;
      }
      safe(()=>{
        const key=String(result?.id??result);
        if(!/^[1-9]\d*$/.test(key)) return formEvent('SUBMIT_ERROR',{ERROR_CATEGORY:'UNCONFIRMED'});
        formEvent('SUCCESS',{RESULT_KEY:key});
        const sales=config.salesCtas.split(',').map(k=>k.trim()).filter(Boolean);
        const primary=config.page==='PARTNER'?'PARTNER_REQUESTED':config.page==='FIELD_SERVICE_EARLY_ACCESS'?'EARLY_ACCESS_REQUESTED':
          config.page==='SNOW_REMOVAL_DEMO'&&sales.includes(cta(token('cta_source')))?'SALES_REQUESTED':'DEMO_REQUESTED';
        goal(primary,key);
      })();
      attempt=undefined;
      return result;
    };
  }
  window.swSiteAnalytics={mode,log,attach:safe(attach),checkout:safe(checkout)};
})();
