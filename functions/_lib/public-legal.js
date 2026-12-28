// Only explicitly approved public business documents are rendered. Never read
// account details or secrets from this page. Plain text is escaped before HTML.
export const PUBLIC_HOST = 'https://gennytracks.co.uk';
const clean = value => typeof value === 'string' ? value.trim() : '';
const version = value => /^[A-Za-z0-9._-]{1,80}$/.test(value);
export function legalConfiguration(env) {
  if (env?.LEGAL_PUBLISHED !== 'true') return null;
  const operator=clean(env.LEGAL_TRADER_NAME);
  const address=clean(env.LEGAL_SERVICE_ADDRESS);
  const support=clean(env.LEGAL_SUPPORT_EMAIL);
  const terms=clean(env.BILLING_TERMS_PUBLIC_TEXT);
  const privacy=clean(env.LEGAL_PRIVACY_PUBLIC_TEXT);
  const termsVersion=clean(env.BILLING_TERMS_VERSION);
  const privacyVersion=clean(env.LEGAL_PRIVACY_VERSION);
  const effective=clean(env.LEGAL_EFFECTIVE_DATE);
  if (!operator || !address || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(support) ||
      !terms || !privacy || !version(termsVersion) || !version(privacyVersion) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(effective) || [terms,privacy].some(x=>x.length>60000)) return null;
  return {operator,address,support,terms,privacy,termsVersion,privacyVersion,effective};
}
export function publicLegalReady(env) { return !!legalConfiguration(env); }
// Capture the exact approved public terms, never the buyer's address or
// any credentials. This is copied to a private contract notice only.
export function contractSnapshot(env) {
  const cfg=legalConfiguration(env);
  if(!cfg)return null;
  const phone=clean(env.LEGAL_BUSINESS_PHONE);
  return { operator:cfg.operator,serviceAddress:cfg.address,support:cfg.support,
    businessPhone:phone,termsText:cfg.terms,termsVersion:cfg.termsVersion,effective:cfg.effective };
}
const escape = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const headers = {
  'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
};
function page(title,description,body,status=200,head=false) {
  const html='<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+escape(title)+' · GennyTracks</title><meta name="description" content="'+escape(description)+'">'+
    '<meta name="robots" content="noindex">'+
    '<style>html{background:#f6f7f9;color:#15243c;font:16px/1.7 system-ui,sans-serif}body{max-width:760px;margin:0 auto;padding:24px 20px 64px}nav{display:flex;gap:16px;flex-wrap:wrap;padding:8px 0 24px;border-bottom:1px solid #d5dce5}a{color:#174b85;text-underline-offset:3px}h1{font-size:clamp(2rem,5vw,3rem);line-height:1.18;letter-spacing:-.035em;margin:30px 0 12px}h2{font-size:1.2rem}p{margin:12px 0}.document{white-space:pre-wrap;overflow-wrap:anywhere}.details{border-top:1px solid #d5dce5;padding-top:16px;margin-top:24px}.muted{color:#4e6073}a:focus-visible{outline:3px solid #174b85;outline-offset:3px}</style></head><body>'+
    '<nav aria-label="GennyTracks legal"><a href="/">GennyTracks</a><a href="/?view=pricing">Plans</a><a href="/legal/terms">Terms</a><a href="/legal/privacy">Privacy</a></nav>'+
    '<main><h1>'+escape(title)+'</h1>'+body+'</main></body></html>';
  return new Response(head?null:html,{status,headers});
}
export function renderLegal(request, env, kind) {
  if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  const head=request.method==='HEAD';
  if (new URL(request.url).origin !== PUBLIC_HOST || !['terms','privacy'].includes(kind))
    return page('Not found','Document not found','<p>This document is not available here.</p>',404,head);
  const cfg=legalConfiguration(env);
  if (!cfg) return page('Document not yet published','Legal information is not yet published','<p>The approved document has not yet been published. Paid beta checkout is not open.</p>',503,head);
  const isTerms=kind==='terms', title=isTerms?'Subscription terms':'Privacy notice';
  const text=isTerms?cfg.terms:cfg.privacy, rev=isTerms?cfg.termsVersion:cfg.privacyVersion;
  return page(title,'Official GennyTracks '+title.toLowerCase(),'<p class="muted">Version '+escape(rev)+' · Effective '+escape(cfg.effective)+'</p>'+
    '<article class="document" aria-label="'+title+'">'+escape(text)+'</article>'+
    '<section class="details"><h2>Trader and contact</h2><p>'+escape(cfg.operator)+'</p><p class="document">Business and service address:<br>'+escape(cfg.address)+'</p><p>Support: <a href="mailto:'+escape(cfg.support)+'">'+escape(cfg.support)+'</a></p>'+ (clean(env.LEGAL_BUSINESS_PHONE)?'<p>Business telephone: '+escape(clean(env.LEGAL_BUSINESS_PHONE))+'</p>':'')+'</section>',200,head);
}
