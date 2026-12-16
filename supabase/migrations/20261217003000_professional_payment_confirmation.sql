-- T-031: Professional-only payment confirmation on pending receipts.
-- Enforces immutable payment records, validates active business payment methods,
-- transitions receipt status to confirmado_recibido, and logs payment_recorded.

-- 1. Trigger blocking direct updates or deletions on payments while allowing
--    ON DELETE CASCADE when the parent receipt/session/business is deleted.
create or replace function public.enforce_payment_immutability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.receipts r where r.id = old.receipt_id) then
      raise exception using errcode = '23514', message = 'immutable_payment_record';
    end if;
    return old;
  end if;

  raise exception using errcode = '23514', message = 'immutable_payment_record';
end;
$$;

revoke all on function public.enforce_payment_immutability() from public, anon, authenticated;

drop trigger if exists enforce_payment_immutability on public.payments;
create trigger enforce_payment_immutability
  before update or delete on public.payments
  for each row execute function public.enforce_payment_immutability();

-- 2. RPC to confirm payment received exclusively by the owning professional.
create or replace function public.confirm_professional_payment(
  p_receipt_uuid uuid,
  p_payment_method_code text,
  p_amount_cop integer,
  p_tip_cop integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_scope record;
  v_receipt public.receipts%rowtype;
  v_method public.payment_methods%rowtype;
  v_clean_code text;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select * into v_scope from public.current_professional_scope();
  if v_scope.professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  v_clean_code := nullif(btrim(coalesce(p_payment_method_code, '')), '');

  if p_receipt_uuid is null
    or v_clean_code is null
    or p_amount_cop is null
    or p_amount_cop < 0
    or p_amount_cop > 100000000
    or p_tip_cop is null
    or p_tip_cop < 0
    or p_tip_cop > 50000000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select r.*
    into v_receipt
  from public.receipts r
  where r.uuid = p_receipt_uuid
    and r.business_id = v_scope.business_id
    and r.professional_id = v_scope.professional_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_receipt.status = 'confirmado_recibido' then
    return jsonb_build_object('ok', false, 'code', 'payment_already_confirmed');
  end if;

  select pm.*
    into v_method
  from public.payment_methods pm
  where pm.business_id = v_scope.business_id
    and pm.code = v_clean_code
    and pm.is_active = true;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'payment_method_unavailable');
  end if;

  begin
    insert into public.payments (
      receipt_id,
      business_id,
      payment_method_id,
      amount_cop,
      tip_cop,
      confirmed_by_professional_id,
      confirmed_at
    )
    values (
      v_receipt.id,
      v_scope.business_id,
      v_method.id,
      p_amount_cop,
      p_tip_cop,
      v_scope.professional_id,
      v_now
    );
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'code', 'payment_already_confirmed');
  end;

  update public.receipts
  set status = 'confirmado_recibido'
  where id = v_receipt.id;

  insert into public.usage_events (
    business_id,
    professional_id,
    event_type,
    origin,
    metadata
  )
  values (
    v_scope.business_id,
    v_scope.professional_id,
    'payment_recorded',
    'panel',
    jsonb_build_object(
      'receipt_uuid', v_receipt.uuid,
      'payment_method_code', v_method.code,
      'subtotal_cop', v_receipt.subtotal_cop,
      'amount_cop', p_amount_cop,
      'tip_cop', p_tip_cop
    )
  );

  return jsonb_build_object(
    'ok', true,
    'receipt_uuid', v_receipt.uuid,
    'status', 'confirmado_recibido',
    'payment_method_code', v_method.code,
    'amount_cop', p_amount_cop,
    'tip_cop', p_tip_cop,
    'total_paid_cop', p_amount_cop + p_tip_cop,
    'confirmed_at', v_now
  );
end;
$$;

revoke all on function public.confirm_professional_payment(uuid, text, integer, integer) from public, anon;
grant execute on function public.confirm_professional_payment(uuid, text, integer, integer) to authenticated;
