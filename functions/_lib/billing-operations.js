import { PLANS } from '../../src/lib/billing-plans.mjs';
import { randomToken } from './access.js';
import { billingMode,expectedLiveMode } from './billing-access.js';

export const operationsEnabled=(request,env)=>!!billingMode(request,env)&&env.BILLING_OPERATIONS_ENABLED==='true';
const now=()=>Math.floor(Date.now()/1000);
const stripeId=x=>typeof x==='string'?x:x?.id;
const notice=(db,id,subject,subId,kind,payload,due=now())=>db.prepare(`INSERT OR IGNORE INTO billing_notice_jobs(id,subject,subscription_id,kind,payload_json,due_at,created_at)
 VALUES(?1,?2,?3,?4,?5,?6,?7)`).bind(id,subject,subId,kind,JSON.stringify(payload),due,now());

export async function queueSubscriptionNotices(db,env,subject,subscription,state){
  if(env.BILLING_OPERATIONS_ENABLED!=='true'||!['plus','pro'].includes(state.tier))return;
  const id=subscription.id,created=Number(subscription.start_date||subscription.created);
  const invoice=subscription.latest_invoice;
  const amount=Number(invoice?.amount_paid);
  if(state.status==='active'&&state.paidUntil>now()){
    // Keep the consent version attached to the first actual paid subscription.
    // Never use a callback redirect or unpaid session to create the contract.
    if(expectedLiveMode(env)&&(!Number.isInteger(created)||created<=0||!Number.isInteger(amount)||amount<0))throw Error('contract_details_missing');
    if(Number.isInteger(created)&&created>0&&Number.isInteger(amount)&&amount>=0){
      const version=String(env.BILLING_TERMS_VERSION||'sandbox-rehearsal');
      if(expectedLiveMode(env)&&!env.BILLING_TERMS_VERSION)throw Error('terms_version_missing');
      const prior=await db.prepare('SELECT * FROM billing_contracts WHERE subscription_id=?1').bind(id).first();
      if(!prior){
        const payload={tier:state.tier,amount,startedAt:created,paidUntil:state.paidUntil,termsVersion:version,coolingUntil:created+14*86400};
        await db.batch([db.prepare(`INSERT OR IGNORE INTO billing_contracts(subscription_id,subject,initial_tier,started_at,terms_version,first_amount)
          VALUES(?1,?2,?3,?4,?5,?6)`).bind(id,subject,state.tier,created,version,amount),
          notice(db,id+':contract',subject,id,'contract',payload),
          notice(db,id+':cooling',subject,id,'cooling_off',payload)]);
      }
    }
  }
  if(subscription.cancel_at_period_end||state.status==='canceled'){
    const end=Number(subscription.cancel_at||subscription.ended_at||state.paidUntil||now());
    await db.batch([
      notice(db,id+':end:'+end,subject,id,'end',{tier:state.tier,end}),
      db.prepare(`UPDATE billing_cancellation_requests SET status='provider_confirmed',provider_confirmed_at=?1 WHERE subscription_id=?2 AND status='received' AND (kind='end_at_period' OR ?3='canceled')`).bind(now(),id,state.status),
      db.prepare(`UPDATE billing_notice_jobs SET state='obsolete' WHERE subscription_id=?1 AND kind='renewal' AND state IN ('pending','failed')`).bind(id),
    ]);
  }
}
// Stripe emits invoice.upcoming a configurable number of days before a
// renewal. It has no retrievable invoice ID. Use only the signed event and
// known mapped customer, and use the actual upcoming amount, not an estimate.
export async function queueUpcomingNotice(db,env,invoice){
  if(env.BILLING_OPERATIONS_ENABLED!=='true')return;
  if(invoice.livemode!==expectedLiveMode(env)||invoice.currency!=='gbp')throw Error('billing_mismatch');
  const id=stripeId(invoice.parent?.subscription_details?.subscription);
  if(!id)return;
  const row=await db.prepare(`SELECT s.subject,s.tier,s.status,s.paid_until,s.cancel_at_period_end FROM billing_subscriptions s JOIN billing_customers c ON c.subject=s.subject
    WHERE s.stripe_subscription_id=?1 AND c.stripe_customer_id=?2`).bind(id,stripeId(invoice.customer)).first();
  if(!row||!['plus','pro'].includes(row.tier)||row.status!=='active'||row.cancel_at_period_end)return;
  const amount=Number(invoice.amount_due);const due=Number(row.paid_until);
  if(!Number.isInteger(amount)||amount<0||!Number.isInteger(due)||due<=now())throw Error('invalid_renewal_notice');
  const old=await db.prepare('SELECT first_amount FROM billing_contracts WHERE subscription_id=?1').bind(id).first();
  // The current tier is the last recurring amount. The upcoming invoice
  // includes any scheduled change or proration; flag any difference.
  const previous=PLANS[row.tier].amount;
  const payload={tier:row.tier,amount,previousAmount:previous,due,interval:'month',minimumFuture:PLANS[row.tier].amount};
  if(!old)throw Error('contract_notice_missing');
  const job=notice(db,id+':renewal:'+due,row.subject,id,'renewal',payload);
  await job.run();
}
export async function listCancellationRequests(db,subject){
  const rows=await db.prepare(`SELECT id,kind,requested_at AS requestedAt,status,provider_confirmed_at AS providerConfirmedAt,resolved_at AS resolvedAt,resolution
    FROM billing_cancellation_requests WHERE subject=?1 ORDER BY requested_at DESC LIMIT 30`).bind(subject).all();
  return rows.results||[];
}
export async function requestCancellation({db,stripe,env,subject,kind}){
  if(!['end_at_period','cooling_off','statutory'].includes(kind))throw new RangeError('invalid_cancellation');
  const row=await db.prepare(`SELECT s.*,c.stripe_customer_id,k.started_at FROM billing_subscriptions s JOIN billing_customers c ON c.subject=s.subject
    LEFT JOIN billing_contracts k ON k.subscription_id=s.stripe_subscription_id
    WHERE s.subject=?1 AND s.tier IN ('plus','pro') AND s.status NOT IN ('canceled','incomplete_expired') ORDER BY s.observed_at DESC LIMIT 1`).bind(subject).first();
  if(!row){
    const old=await db.prepare(`SELECT id,status,requested_at AS requestedAt FROM billing_cancellation_requests WHERE subject=?1 AND kind=?2 ORDER BY requested_at DESC LIMIT 1`).bind(subject,kind).first();
    if(old)return old;
    throw new RangeError('no_subscription');
  }
  const when=now(), id=randomToken(18);
  if(kind==='cooling_off'&&(!row.started_at||row.started_at+14*86400<when))throw new RangeError('cooling_off_not_confirmed');
  await db.prepare(`INSERT OR IGNORE INTO billing_cancellation_requests(id,subject,subscription_id,kind,requested_at)
    VALUES(?1,?2,?3,?4,?5)`).bind(id,subject,row.stripe_subscription_id,kind,when).run();
  const recorded=await db.prepare(`SELECT id,status,requested_at AS requestedAt FROM billing_cancellation_requests WHERE subscription_id=?1 AND kind=?2 AND status<>'resolved'`).bind(row.stripe_subscription_id,kind).first();
  if(recorded.status==='provider_confirmed')return recorded;
  await notice(db,recorded.id+':received',subject,row.stripe_subscription_id,'cancellation_received',{kind,requestedAt:recorded.requestedAt}).run();
  try{
    const current=await stripe.subscriptions.retrieve(row.stripe_subscription_id);
    if(current.livemode!==expectedLiveMode(env)||stripeId(current.customer)!==row.stripe_customer_id)throw Error('billing_mismatch');
    let result=current;
    if(kind==='end_at_period'&&!current.cancel_at_period_end&&current.status!=='canceled'){
      result=await stripe.subscriptions.update(current.id,{cancel_at_period_end:true},{idempotencyKey:'gt-cancel-'+recorded.id});
    }else if(kind!=='end_at_period'&&current.status!=='canceled'){
      result=await stripe.subscriptions.cancel(current.id,{invoice_now:false,prorate:false},{idempotencyKey:'gt-cancel-'+recorded.id});
    }
    if(result.livemode!==expectedLiveMode(env)||stripeId(result.customer)!==row.stripe_customer_id||
      (kind==='end_at_period'?(!result.cancel_at_period_end&&result.status!=='canceled'):result.status!=='canceled'))throw Error('cancel_not_confirmed');
    const end=Number(result.cancel_at||result.ended_at||row.paid_until||when);
    await db.batch([
      db.prepare(`UPDATE billing_cancellation_requests SET status='provider_confirmed',provider_confirmed_at=?1 WHERE id=?2 AND status='received'`).bind(now(),recorded.id),
      db.prepare(`UPDATE billing_subscriptions SET cancel_at_period_end=?1,status=CASE WHEN ?2='canceled' THEN 'canceled' ELSE status END,
          paid_until=CASE WHEN ?2='canceled' THEN 0 ELSE paid_until END WHERE stripe_subscription_id=?3 AND subject=?4`).bind(result.cancel_at_period_end?1:0,result.status,row.stripe_subscription_id,subject),
      notice(db,row.stripe_subscription_id+':end:'+end,subject,row.stripe_subscription_id,'end',{tier:row.tier,end}),
      db.prepare(`UPDATE billing_notice_jobs SET state='obsolete' WHERE subscription_id=?1 AND kind='renewal' AND state IN ('pending','failed')`).bind(row.stripe_subscription_id)
    ]);
    return {...recorded,status:'provider_confirmed',end,refundReview:kind!=='end_at_period'};
  }catch{
    // Durable request remains visible for manual processing; do not tell
    // the customer the provider accepted a cancellation we could not verify.
    return {...recorded,status:'received',refundReview:kind!=='end_at_period'};
  }
}
