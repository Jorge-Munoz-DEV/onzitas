-- Public queue hardening: token-scoped leave now rate limited by token digest
-- (and optionally by IP digest), same contract as the queue day context.

drop function public.leave_queue(text);

create function public.leave_queue(
  p_access_token text,
  p_client_ip_hash text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_token_hash text;
  v_rl_allowed boolean;
  affected integer;
begin
  if p_access_token is null or p_access_token !~ '^[0-9a-f]{32,128}$' then
    return false;
  end if;

  if p_client_ip_hash is not null and p_client_ip_hash !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  v_token_hash := encode(extensions.digest(p_access_token, 'sha256'), 'hex');

  select rl.allowed into v_rl_allowed
  from public.consume_public_rate_limit('queue_leave:' || v_token_hash, 10, 600, v_now) as rl;

  if not coalesce(v_rl_allowed, false) then
    return false;
  end if;

  if p_client_ip_hash is not null then
    select rl.allowed into v_rl_allowed
    from public.consume_public_rate_limit('queue_leave_ip:' || p_client_ip_hash, 20, 600, v_now) as rl;

    if not coalesce(v_rl_allowed, false) then
      return false;
    end if;
  end if;

  update public.queue_entries set status = 'cancelado'
  where access_token = p_access_token and status in ('esperando', 'llamado');
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

revoke all on function public.leave_queue(text, text) from public;
grant execute on function public.leave_queue(text, text) to anon, authenticated;
