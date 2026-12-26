import Stripe from 'stripe';
import { randomToken } from './access.js';
import { billingReady, configuredPrices, tierForPrice, expectedLiveMode } from './billing-access.js';
import { queueSubscriptionNotices,queueUpcomingNotice } from './billing-operations.js';
import { PLANS } from '../../src/lib/billing-plans.mjs';

const seconds = () => Math.floor(Date.now() / 1000);
const stripeId = value => typeof value === 'string' ? value : value?.id;
const terminal = new Set(['canceled', 'incomplete_expired']);
export const LIFECYCLE_EVENTS = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed', 'checkout.session.expired', 'customer.subscription.created',
  'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.paid', 'invoice.payment_failed', 'invoice.upcoming',
  'charge.refunded', 'charge.dispute.created', 'radar.early_fraud_warning.created']);
export function getStripe(request, env) {
  if (!billingReady(request, env)) throw new Error('billing_unavailable');
  return new Stripe(env.STRIPE_SECRET_KEY, {
    apiVersion: '2026-12-16.endive',
    httpClient: Stripe.createFetchHttpClient(), maxNetworkRetries: 2, timeout: 15000,
  });
}
export async function customerFor(db, stripe, session, env) {
  const now = seconds();
  await db.prepare(`INSERT INTO billing_customers(subject, customer_key, email, created_at)
    VALUES (?1, ?2, ?3, ?4) ON CONFLICT(subject) DO NOTHING`)
    .bind(session.subject, randomToken(24), session.email || '', now).run();
  const row = await db.prepare('SELECT * FROM billing_customers WHERE subject = ?1').bind(session.subject).first();
  if (row.stripe_customer_id) return row.stripe_customer_id;
  // Stripe retains idempotency keys for at least 24h; stop for review after that
  // rather than risk creating a second customer after an unknown result.
  if (now - row.created_at > 23 * 3600) throw new Error('billing_reconciliation_required');
  const customer = await stripe.customers.create({ ...(row.email ? { email: row.email } : {}),
    metadata: { integration: 'gennytracks', account_reference: row.customer_key } },
    { idempotencyKey: 'gt-customer-' + row.customer_key });
  if (!customer.id || customer.livemode !== expectedLiveMode(env)) throw new Error('billing_mismatch');
  await db.prepare(`UPDATE billing_customers SET stripe_customer_id = ?1 WHERE subject = ?2
    AND (stripe_customer_id IS NULL OR stripe_customer_id = ?1)`).bind(customer.id, session.subject).run();
  const verified = await db.prepare('SELECT stripe_customer_id FROM billing_customers WHERE subject = ?1').bind(session.subject).first();
  if (verified.stripe_customer_id !== customer.id) throw new Error('billing_mismatch');
  return customer.id;
}
export async function startCheckout({ db, stripe, env, session, tier, origin }) {
  if (!['plus', 'pro'].includes(tier)) throw new Error('invalid_tier');
  const customer = await customerFor(db, stripe, session, env);
  const subscriptions = await db.prepare('SELECT status FROM billing_subscriptions WHERE subject = ?1').bind(session.subject).all();
  if (subscriptions.results?.some(row => !terminal.has(row.status))) throw new Error('manage_existing_subscription');
  let attempt = await db.prepare("SELECT * FROM billing_checkout_attempts WHERE subject = ?1 AND state = 'pending'").bind(session.subject).first();
  // An expired stored session must be confirmed with Stripe before retrying.
  if (attempt && attempt.expires_at <= seconds()) {
    if (!attempt.stripe_session_id) throw new Error('billing_reconciliation_required');
    const current = await stripe.checkout.sessions.retrieve(attempt.stripe_session_id);
    if (current.livemode !== expectedLiveMode(env)||current.status !== 'expired') throw new Error('billing_reconciliation_required');
    await db.prepare("UPDATE billing_checkout_attempts SET state = 'expired', session_url = NULL WHERE id = ?1 AND state = 'pending'").bind(attempt.id).run();
    attempt = null;
  }
  if (!attempt) {
    const id = randomToken(24), now = seconds(), expires = now + 3600;
    const params = { mode: 'subscription', ui_mode: 'hosted_page', customer,
      client_reference_id: id, line_items: [{ price: configuredPrices(env)[tier], quantity: 1 }],
      subscription_data: { billing_mode: { type: 'flexible' } },
      integration_identifier: 'hosted_web_kpfmznqa', origin_context: 'web',
      success_url: origin + '/?view=access&billing=return',
      cancel_url: origin + '/?view=access&billing=cancel',
      expires_at: expires, ...(expectedLiveMode(env)?{billing_address_collection:'required',consent_collection:{terms_of_service:'required'}}:{}) };
    await db.prepare(`INSERT INTO billing_checkout_attempts(id, subject, tier, params_json, state, created_at, expires_at)
      VALUES (?1, ?2, ?3, ?4, 'pending', ?5, ?6) ON CONFLICT DO NOTHING`)
      .bind(id, session.subject, tier, JSON.stringify(params), now, expires).run();
    attempt = await db.prepare("SELECT * FROM billing_checkout_attempts WHERE subject = ?1 AND state = 'pending'").bind(session.subject).first();
  }
  if (!attempt) throw new Error('billing_reconciliation_required');
  if (attempt.tier !== tier) throw new Error('checkout_already_open');
  if (attempt.stripe_session_id) {
    const current = await stripe.checkout.sessions.retrieve(attempt.stripe_session_id);
    if (current.status !== 'open') throw new Error('billing_reconciliation_required');
    if (current.url && current.livemode === expectedLiveMode(env) && stripeId(current.customer) === customer) return current.url;
    throw new Error('billing_mismatch');
  }
  // The request is persisted before Stripe sees it. A retry uses the original
  // parameters and idempotency key even after a transport timeout.
  const result = await stripe.checkout.sessions.create(JSON.parse(attempt.params_json),
    { idempotencyKey: 'gt-checkout-' + attempt.id });
  if (result.livemode !== expectedLiveMode(env) || stripeId(result.customer) !== customer || result.client_reference_id !== attempt.id
      || !result.url) throw new Error('billing_mismatch');
  const saved = await db.prepare(`UPDATE billing_checkout_attempts SET stripe_session_id = ?1, session_url = ?2
    WHERE id = ?3 AND state = 'pending' AND (stripe_session_id IS NULL OR stripe_session_id = ?1)`).bind(result.id, result.url, attempt.id).run();
  if (!saved.meta?.changes) throw new Error('manage_existing_subscription');
  return result.url;
}
export async function createPortal({ db, stripe, session, origin, configuration, env }) {
  const row = await db.prepare('SELECT stripe_customer_id FROM billing_customers WHERE subject = ?1').bind(session.subject).first();
  if (!row?.stripe_customer_id) throw new Error('billing_customer_required');
  const portal = await stripe.billingPortal.sessions.create({ customer: row.stripe_customer_id, configuration, return_url: origin + '/?view=access' });
  if (!portal.url || portal.livemode !== expectedLiveMode(env)) throw new Error('billing_mismatch');
  return portal.url;
}
function verifiedSubscription(env, sub) {
  const items = sub.items?.data || [];
  if (items.length !== 1 || items[0].quantity !== 1 || sub.livemode !== expectedLiveMode(env)) throw new Error('billing_mismatch');
  const price = items[0].price;
  const tier = tierForPrice(env, price?.id);
  const plan = PLANS[tier];
  if (!plan || price.currency !== 'gbp' || price.unit_amount !== plan.amount || price.recurring?.interval !== plan.interval
      || price.recurring?.interval_count !== 1) throw new Error('billing_mismatch');
  const invoice = sub.latest_invoice;
  // Only the current, paid invoice on an active subscription unlocks access.
  // Portal proration can change the paid amount, so compare it with amount due,
  // while separately checking the recurring price against the catalog above.
  const paid = sub.status === 'active' && invoice && typeof invoice === 'object' && invoice.status === 'paid'
    && Number.isFinite(invoice.amount_due) && invoice.amount_paid >= invoice.amount_due && invoice.currency === 'gbp';
  return { tier, status: sub.status, paidUntil: paid ? Number(items[0].current_period_end || 0) : 0 };
}
async function processed(db, eventId) {
  return !!(await db.prepare('SELECT id FROM billing_webhook_events WHERE id = ?1').bind(eventId).first());
}
async function record(db, event) {
  return db.prepare('INSERT OR IGNORE INTO billing_webhook_events(id,event_type,processed_at) VALUES (?1,?2,?3)')
    .bind(event.id, event.type, seconds()).run();
}
async function syncSubscription({ db, stripe, env, event, subscriptionId, customerId, attempt }) {
  const row = await db.prepare('SELECT subject FROM billing_customers WHERE stripe_customer_id = ?1').bind(customerId).first();
  if (!row) throw new Error('billing_reconciliation_required');
  const gen = await db.prepare('UPDATE billing_customers SET sync_generation=sync_generation+1 WHERE subject=?1 RETURNING sync_generation').bind(row.subject).first();
  const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ['latest_invoice', 'items.data.price'] });
  if (stripeId(sub.customer) !== customerId || sub.id !== subscriptionId) throw new Error('billing_mismatch');
  const state = verifiedSubscription(env, sub);
  if (attempt && (attempt.subject !== row.subject || attempt.tier !== state.tier)) throw new Error('billing_mismatch');
  // Atomic compare-and-set against the generation obtained before retrieval.
  // A slower concurrent retrieval cannot overwrite a later sync.
  const update = db.prepare(`INSERT INTO billing_subscriptions(stripe_subscription_id,subject,tier,status,paid_until,cancel_at_period_end,observed_at)
    SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE EXISTS(SELECT 1 FROM billing_customers WHERE subject=?2 AND sync_generation=?8)
    ON CONFLICT(stripe_subscription_id) DO UPDATE SET tier=excluded.tier,status=excluded.status,paid_until=excluded.paid_until,
      cancel_at_period_end=excluded.cancel_at_period_end, observed_at=excluded.observed_at WHERE billing_subscriptions.subject=excluded.subject`)
    .bind(sub.id,row.subject,state.tier,state.status,state.paidUntil,sub.cancel_at_period_end ? 1 : 0,seconds(),gen.sync_generation);
  const stm = [update];
  if (attempt) stm.push(db.prepare(`UPDATE billing_checkout_attempts SET state='complete', session_url=NULL WHERE id=?1
    AND subject=?2 AND EXISTS(SELECT 1 FROM billing_customers WHERE subject=?2 AND sync_generation=?3)`).bind(attempt.id,row.subject,gen.sync_generation));
  stm.push(db.prepare(`INSERT OR IGNORE INTO billing_webhook_events(id,event_type,processed_at)
    SELECT ?1,?2,?3 WHERE EXISTS(SELECT 1 FROM billing_customers WHERE subject=?4 AND sync_generation=?5)`)
    .bind(event.id,event.type,seconds(),row.subject,gen.sync_generation));
  const results = await db.batch(stm);
  if (!results[0]?.meta?.changes && !(await processed(db,event.id))) throw new Error('billing_sync_race');
  if(results[0]?.meta?.changes)await queueSubscriptionNotices(db,env,row.subject,sub,state);
}
export async function handleBillingEvent({ db, stripe, env, event }) {
  if (event.livemode !== expectedLiveMode(env) || !event.id || !event.type) throw new Error('billing_mismatch');
  if (!LIFECYCLE_EVENTS.has(event.type)) return;
  const seen=await processed(db,event.id);
  if(seen&&env.BILLING_OPERATIONS_ENABLED!=='true')return;
  if(seen&&!event.type.startsWith('checkout.session.')&&!event.type.startsWith('customer.subscription.')&&!['invoice.paid','invoice.payment_failed','invoice.upcoming'].includes(event.type))return;
  const obj = event.data.object;
  if(event.type==='invoice.upcoming'){await queueUpcomingNotice(db,env,obj);await record(db,event);return;}
  if (event.type.startsWith('charge.') || event.type === 'radar.early_fraud_warning.created') {
    const chargeId = event.type === 'charge.refunded' ? obj.id : stripeId(obj.charge);
    const charge = await stripe.charges.retrieve(chargeId);
    if (charge.livemode !== expectedLiveMode(env)) throw new Error('billing_mismatch');
    const customerId = stripeId(charge.customer);
    const customer = await db.prepare('SELECT subject FROM billing_customers WHERE stripe_customer_id=?1').bind(customerId).first();
    if (!customer) throw new Error('billing_reconciliation_required');
    await db.batch([db.prepare('INSERT OR IGNORE INTO billing_risk_holds(charge_id,subject,reason,created_at) VALUES(?1,?2,?3,?4)')
      .bind(charge.id,customer.subject,event.type,seconds()),
    db.prepare('INSERT OR IGNORE INTO billing_webhook_events(id,event_type,processed_at) VALUES (?1,?2,?3)').bind(event.id,event.type,seconds())]);
    return;
  }
  if (event.type.startsWith('checkout.session.')) {
    const checkout = await stripe.checkout.sessions.retrieve(obj.id);
    const attempt = await db.prepare('SELECT * FROM billing_checkout_attempts WHERE id=?1').bind(checkout.client_reference_id || '').first();
    if (!attempt || checkout.mode !== 'subscription' || checkout.livemode !== expectedLiveMode(env)
      || (attempt.stripe_session_id && attempt.stripe_session_id !== checkout.id)) throw new Error('billing_mismatch');
    const owner = await db.prepare('SELECT stripe_customer_id FROM billing_customers WHERE subject=?1').bind(attempt.subject).first();
    if (owner?.stripe_customer_id !== stripeId(checkout.customer)) throw new Error('billing_mismatch');
    await db.prepare('UPDATE billing_checkout_attempts SET stripe_session_id=?1 WHERE id=?2 AND (stripe_session_id IS NULL OR stripe_session_id=?1)').bind(checkout.id,attempt.id).run();
    if (checkout.status === 'expired') {
      await db.batch([db.prepare("UPDATE billing_checkout_attempts SET state='expired',session_url=NULL WHERE id=?1 AND state='pending'").bind(attempt.id),
        db.prepare('INSERT OR IGNORE INTO billing_webhook_events(id,event_type,processed_at) VALUES(?1,?2,?3)').bind(event.id,event.type,seconds())]);
      return;
    }
    if (!checkout.subscription || checkout.status !== 'complete') throw new Error('billing_reconciliation_required');
    return syncSubscription({ db,stripe,env,event,subscriptionId: stripeId(checkout.subscription),customerId: stripeId(checkout.customer),attempt });
  }
  if (event.type.startsWith('customer.subscription.')) {
    return syncSubscription({ db,stripe,env,event,subscriptionId: obj.id,customerId: stripeId(obj.customer) });
  }
  if (event.type.startsWith('invoice.')) {
    const invoice = await stripe.invoices.retrieve(obj.id);
    const sub = stripeId(invoice.parent?.subscription_details?.subscription);
    if (invoice.livemode !== expectedLiveMode(env))throw new Error('billing_mismatch');
    if (!sub) { await record(db,event); return; }
    return syncSubscription({ db,stripe,env,event,subscriptionId: sub,customerId: stripeId(invoice.customer) });
  }
}
export async function verifyBillingEvent(stripe, raw, signature, secret) {
  return stripe.webhooks.constructEventAsync(raw, signature, secret, undefined, Stripe.createSubtleCryptoProvider());
}
