-- Public availability probe for the onboarding slug field (T-015).
-- SECURITY DEFINER so a taken slug is detected even when the owning business
-- is still a draft and hidden by RLS. Exposes only a boolean, never business data.
create or replace function public.is_business_slug_available(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_slug is null
      or char_length(p_slug) not between 3 and 40
      or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      or public.is_reserved_business_slug(p_slug) then false
    else not exists (select 1 from public.businesses b where b.slug = p_slug)
  end;
$$;

revoke all on function public.is_business_slug_available(text) from public;
grant execute on function public.is_business_slug_available(text) to anon, authenticated;
