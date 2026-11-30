-- Tester grants are administrative entitlements, never customer-selectable plans.
alter table public.platform_subscriptions
 add column tester_kind text check(tester_kind in ('alpha','beta')),
 add column tester_note text not null default '' check(length(tester_note)<=500);

create function private.client_tester_kind(target_client_id uuid) returns text
language sql stable security definer set search_path='' as $$
 select s.tester_kind from public.platform_subscriptions s
 join public.billing_customers c on c.id=s.billing_customer_id
 join public.platform_products p on p.id=s.product_id
 where c.saas_client_id=target_client_id and p.code='menu' and s.tester_kind is not null limit 1
$$;
revoke all on function private.client_tester_kind(uuid) from public,anon,authenticated;
grant execute on function private.client_tester_kind(uuid) to service_role;

create function private.guard_tester_subscription() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and old.tester_kind='alpha' and new.tester_kind is distinct from 'alpha' then
  raise exception 'A isenção Alpha é permanente.' using errcode='23514';
 end if;
 if new.tester_kind is not null then
  if not exists(select 1 from public.platform_products where id=new.product_id and code='menu') then
   raise exception 'Isenção disponível somente para Catálogo.' using errcode='23514';
  end if;
  new.status:='active'; new.base_amount:=0; new.current_period_end:=null;
  new.next_billing_on:=null; new.cancel_at_period_end:=false; new.cancelled_at:=null;
 end if;
 return new;
end $$;
revoke all on function private.guard_tester_subscription() from public,anon,authenticated;
create trigger z_guard_tester_subscription before insert or update on public.platform_subscriptions
for each row execute function private.guard_tester_subscription();

create function private.guard_tester_signup() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.product_code='menu' and private.client_tester_kind(new.saas_client_id) is not null then
  if new.payment_selection_token is not null or new.provider_subscription_id is not null
    or new.provider_payment_id is not null then
   raise exception 'Este acesso está isento de cobrança. Procure a administração.' using errcode='23514';
  end if;
  new.status:='active'; new.suspended_at:=null; new.cancelled_at:=null;
  new.payment_requested_at:=null;
 end if;
 return new;
end $$;
revoke all on function private.guard_tester_signup() from public,anon,authenticated;
create trigger z_guard_tester_signup before insert or update on private.billing_signups
for each row execute function private.guard_tester_signup();

-- Last line of defence against manual invoices and payment-intent creation.
create function private.guard_tester_charge() returns trigger
language plpgsql security definer set search_path='' as $$
declare client_id uuid;
begin
 if tg_table_name='platform_invoices' then
  select saas_client_id into client_id from public.billing_customers where id=new.billing_customer_id;
  if private.client_tester_kind(client_id) is not null and new.total>0 then
   raise exception 'Este acesso está isento de cobrança.' using errcode='23514';
  end if;
 else
  select saas_client_id into client_id from private.billing_signups where id=new.signup_id;
  if private.client_tester_kind(client_id) is not null then
   raise exception 'Este acesso está isento de cobrança.' using errcode='23514';
  end if;
 end if;
 return new;
end $$;
revoke all on function private.guard_tester_charge() from public,anon,authenticated;
create trigger guard_tester_invoice before insert or update on public.platform_invoices
for each row execute function private.guard_tester_charge();
create trigger guard_tester_payment_intent before insert or update on private.billing_payment_intents
for each row execute function private.guard_tester_charge();
create trigger guard_tester_pix_request before insert or update on private.billing_pix_requests
for each row execute function private.guard_tester_charge();

-- Patch the existing billing gates without changing their paid-customer behaviour.
do $$
declare definition text; patched text;
begin
 definition:=pg_get_functiondef('private.billing_pix_can_replace(uuid)'::regprocedure);
 patched:=replace(definition,'where s.id=target_signup_id','where s.id=target_signup_id and private.client_tester_kind(s.saas_client_id) is null');
 if patched=definition then raise exception 'billing_pix_can_replace patch anchor missing'; end if;
 execute patched;
 definition:=pg_get_functiondef('public.backend_billing_lifecycle_expired()'::regprocedure);
 patched:=replace(definition,'where status in (','where private.client_tester_kind(saas_client_id) is null and status in (');
 if patched=definition then raise exception 'billing_lifecycle_expired patch anchor missing'; end if;
 execute patched;
 definition:=pg_get_functiondef('public.backend_billing_lifecycle_suspend(uuid,boolean,timestamptz)'::regprocedure);
 patched:=replace(definition,'if coalesce(signup.access_until,signup.trial_ends_at)>now()', 'if private.client_tester_kind(signup.saas_client_id) is not null then return; end if;'||chr(10)||'  if coalesce(signup.access_until,signup.trial_ends_at)>now()');
 if patched=definition then raise exception 'billing_lifecycle_suspend patch anchor missing'; end if;
 execute patched;
end $$;

create function private.set_tester_access(target_subscription_id uuid,kind text,note text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare subscription public.platform_subscriptions; customer public.billing_customers; signup private.billing_signups;
 previous jsonb;
begin
 if auth.uid() is null or not public.is_platform_admin() then
  raise exception 'Acesso administrativo necessário' using errcode='42501';
 end if;
 if kind is not null and kind not in ('alpha','beta') or length(coalesce(note,''))>500 or length(btrim(coalesce(note,'')))<3 then
  raise exception 'Informe a classificação e uma justificativa.' using errcode='22023';
 end if;
 select s.* into strict subscription from public.platform_subscriptions s
 join public.platform_products p on p.id=s.product_id where s.id=target_subscription_id and p.code='menu' for update of s;
 select * into strict customer from public.billing_customers where id=subscription.billing_customer_id;
 select * into signup from private.billing_signups where saas_client_id=customer.saas_client_id and product_code='menu' for update;
 if subscription.tester_kind='alpha' and kind is distinct from 'alpha' then
  raise exception 'A isenção Alpha é permanente.' using errcode='23514';
 end if;
 if kind is not null and (customer.provider_subscription_id is not null or signup.provider_subscription_id is not null
  or signup.provider_payment_id is not null or signup.payment_selection_token is not null
  or exists(select 1 from private.billing_payment_intents where signup_id=signup.id and status in ('pending','approved'))
  or exists(select 1 from private.billing_pix_requests where signup_id=signup.id and expires_at>now())
  or exists(select 1 from public.platform_invoices where billing_customer_id=customer.id and status in ('open','overdue','draft') and total>paid_total)) then
  raise exception 'Concilie cobranças e recorrências existentes antes de conceder a isenção.' using errcode='55000';
 end if;
 previous:=jsonb_build_object('tester_kind',subscription.tester_kind,'status',subscription.status,'base_amount',subscription.base_amount,'current_period_end',subscription.current_period_end,'next_billing_on',subscription.next_billing_on);
 if kind is not null then
  update public.platform_subscriptions set tester_kind=kind,tester_note=btrim(note),status='active',base_amount=0,current_period_end=null,next_billing_on=null,cancel_at_period_end=false,cancelled_at=null where id=subscription.id;
  update public.saas_clients set monthly_fee=0 where id=customer.saas_client_id;
  if signup.id is not null then update private.billing_signups set status='active',suspended_at=null,cancelled_at=null,payment_requested_at=null where id=signup.id; end if;
 elsif subscription.tester_kind='beta' then
  -- Revoking Beta never silently starts billing or debits a stored payment method.
  update public.platform_subscriptions set tester_kind=null,tester_note=btrim(note),status='suspended',current_period_end=now(),next_billing_on=null where id=subscription.id;
  if signup.id is not null then update private.billing_signups set status='cancelled',cancelled_at=now(),cancel_reason='Fim da isenção Beta; nova autorização necessária.' where id=signup.id; end if;
 else
  raise exception 'Esta assinatura não possui isenção Beta para encerrar.' using errcode='22023';
 end if;
 insert into public.platform_billing_audit_log(actor_id,action,entity_type,entity_id,details)
 values(auth.uid(),'tester_access_changed','platform_subscription',subscription.id,jsonb_build_object('before',previous,'tester_kind',kind,'note',btrim(note),'billing_started',false));
 return jsonb_build_object('subscription_id',subscription.id,'tester_kind',kind,'billing_started',false);
end $$;
create function public.platform_set_tester_access(target_subscription_id uuid,kind text,note text) returns jsonb
language sql security invoker set search_path='' as $$select private.set_tester_access(target_subscription_id,kind,note)$$;
revoke all on function private.set_tester_access(uuid,text,text),public.platform_set_tester_access(uuid,text,text) from public,anon;
grant execute on function private.set_tester_access(uuid,text,text),public.platform_set_tester_access(uuid,text,text) to authenticated;
