begin;
select extensions.plan(22);
insert into public.barbershops(id,name,slug,segment) values('ec100000-0000-4000-8000-000000000001','Tester fixture','tester-fixture','Restaurante');
insert into public.saas_clients(id,name,segment,contact_name,owner_email,origin,plan,monthly_fee,status,barbershop_id) values('ec200000-0000-4000-8000-000000000001','Tester fixture','Restaurante','Fixture','tester@example.invalid','Teste','Catálogo Completo',29.90,'Ativo','ec100000-0000-4000-8000-000000000001');
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
 ('ec800000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','tester-admin@example.invalid','','{}','{}',now(),now()),
 ('ec800000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','tester-owner@example.invalid','','{}','{}',now(),now());
insert into public.profiles(id,barbershop_id,full_name,role,active) values
 ('ec800000-0000-4000-8000-000000000001','ec100000-0000-4000-8000-000000000001','Admin','admin',true),
 ('ec800000-0000-4000-8000-000000000002','ec100000-0000-4000-8000-000000000001','Owner','owner',true);
insert into public.platform_admins(user_id) values('ec800000-0000-4000-8000-000000000001');
insert into public.billing_customers(id,saas_client_id,billing_email) values('ec700000-0000-4000-8000-000000000001','ec200000-0000-4000-8000-000000000001','tester@example.invalid');
insert into public.platform_subscriptions(id,billing_customer_id,product_id,plan_id,status,base_amount,current_period_end,next_billing_on)
select 'ec900000-0000-4000-8000-000000000001','ec700000-0000-4000-8000-000000000001',p.product_id,p.id,'suspended',29.90,now()-interval '1 day',current_date-1 from public.saas_plans p where p.code='catalogo-completo';
insert into private.billing_signups(id,tax_document,business_name,responsible_name,email,phone,cycle,payment_method,base_monthly_cents,cycle_months,discount_bps,total_cents,terms_version,management_token_hash,product_code,barbershop_id,saas_client_id,status,trial_ends_at,saas_plan_id,plan_name_snapshot,plan_annual_cents)
select 'ec300000-0000-4000-8000-000000000001','00000000002481','Tester fixture','Fixture','tester@example.invalid','11987543210','monthly','pix',2990,1,0,2990,'fixture','tester-fixture-token','menu','ec100000-0000-4000-8000-000000000001','ec200000-0000-4000-8000-000000000001','past_due',now()-interval '1 day',id,name,29900 from public.saas_plans where code='catalogo-completo';
select extensions.ok(not has_function_privilege('anon','public.platform_set_tester_access(uuid,text,text)','execute'),'anonymous visitors cannot grant exemptions');
select extensions.ok(not has_function_privilege('authenticated','private.client_tester_kind(uuid)','execute'),'tester classification is not a customer API');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"ec800000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select extensions.throws_ok($$select public.platform_set_tester_access('ec900000-0000-4000-8000-000000000001','alpha','Owner request')$$,'42501',null,'owners cannot self-select a tester grant');
select set_config('request.jwt.claims','{"sub":"ec800000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select extensions.throws_ok($$select public.platform_set_tester_access('ec900000-0000-4000-8000-000000000001','free','Invalid kind')$$,'22023',null,'invalid tester kinds are rejected');
select extensions.lives_ok($$select public.platform_set_tester_access('ec900000-0000-4000-8000-000000000001','beta','Beta until administrative revocation')$$,'administrator grants Beta');
reset role;
select extensions.ok((select status='active' and base_amount=0 and current_period_end is null and next_billing_on is null from public.platform_subscriptions where id='ec900000-0000-4000-8000-000000000001'),'Beta has active indefinite zero-charge access');
select extensions.ok(private.business_product_is_active('ec100000-0000-4000-8000-000000000001','menu'),'public entitlement is restored');
select extensions.ok(not private.billing_pix_can_replace('ec300000-0000-4000-8000-000000000001'),'automatic Pix is disabled');
select extensions.is(public.backend_billing_lifecycle_prepare_pix('ec300000-0000-4000-8000-000000000001'),null::jsonb,'worker cannot prepare a tester Pix');
select extensions.ok(not exists(select 1 from jsonb_array_elements(public.backend_billing_lifecycle_expired()) s where s->>'id'='ec300000-0000-4000-8000-000000000001'),'tester is excluded from the expiry queue');
select extensions.lives_ok($$select public.backend_billing_lifecycle_suspend('ec300000-0000-4000-8000-000000000001',false,(select trial_ends_at from private.billing_signups where id='ec300000-0000-4000-8000-000000000001'))$$,'a stale expiry worker is harmless');
select extensions.ok((select status='active' and suspended_at is null from private.billing_signups where id='ec300000-0000-4000-8000-000000000001'),'stale expiry does not suspend the signup');
select extensions.throws_ok($$select public.backend_billing_payment_choice_claim('ec300000-0000-4000-8000-000000000001',(select updated_at from private.billing_signups where id='ec300000-0000-4000-8000-000000000001'))$$,'23514',null,'checkout is blocked before calling a payment provider');
select extensions.throws_ok($$insert into public.platform_invoices(billing_customer_id,status,issue_date,due_date,subtotal,total) values('ec700000-0000-4000-8000-000000000001','open',current_date,current_date,29.90,29.90)$$,'23514',null,'manual charging is also blocked');
update public.platform_subscriptions set status='suspended',base_amount=123,current_period_end=now()-interval '1 day',next_billing_on=current_date where id='ec900000-0000-4000-8000-000000000001';
select extensions.ok((select status='active' and base_amount=0 and current_period_end is null and next_billing_on is null from public.platform_subscriptions where id='ec900000-0000-4000-8000-000000000001'),'billing synchronization cannot overwrite tester access');
set local role authenticated;
select extensions.lives_ok($$select public.platform_set_tester_access('ec900000-0000-4000-8000-000000000001',null,'Explicit administrative Beta revocation')$$,'Beta can be revoked explicitly');
reset role;
select extensions.ok((select tester_kind is null and status='suspended' and next_billing_on is null from public.platform_subscriptions where id='ec900000-0000-4000-8000-000000000001'),'revocation does not begin charging automatically');
select extensions.ok(not private.business_product_is_active('ec100000-0000-4000-8000-000000000001','menu'),'revoked Beta no longer grants access');
set local role authenticated;
select extensions.lives_ok($$select public.platform_set_tester_access('ec900000-0000-4000-8000-000000000001','alpha','Permanent Alpha exemption')$$,'administrator grants permanent Alpha');
select extensions.throws_ok($$select public.platform_set_tester_access('ec900000-0000-4000-8000-000000000001',null,'Attempt to revoke Alpha')$$,'23514',null,'Alpha exemption cannot be revoked');
reset role;
select extensions.throws_ok($$update public.platform_subscriptions set tester_kind='beta' where id='ec900000-0000-4000-8000-000000000001'$$,'23514',null,'direct edits cannot turn permanent Alpha into revocable Beta');
select extensions.is((select count(*) from public.platform_billing_audit_log where entity_id='ec900000-0000-4000-8000-000000000001' and action='tester_access_changed'),3::bigint,'all successful grants and revocations have an audit trail');
select * from extensions.finish();
rollback;
