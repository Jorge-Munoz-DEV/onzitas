begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into public.businesses (id, uuid, slug, name, is_onboarding_complete)
overriding system value values
  (983001, '55555555-eeee-4555-8555-555555555555', 'taken-slug', 'Negocio Ocupado', true),
  (983002, '66666666-ffff-4666-8666-666666666666', 'draft-slug', 'Negocio Borrador', false);

select is(
  public.is_reserved_business_slug('onboarding'),
  true,
  'reserved application route is detected in SQL'
);

select is(
  public.is_reserved_business_slug('sitemap-xml'),
  true,
  'reserved metadata route is detected in SQL'
);

select is(
  public.is_reserved_business_slug('estudio-luna'),
  false,
  'regular business slug is not reserved'
);

set local role anon;

select is(
  public.is_business_slug_available('libre-slug'),
  true,
  'anonymous visitor can confirm a free slug'
);

select is(
  public.is_business_slug_available('taken-slug'),
  false,
  'published slug collision is detected'
);

select is(
  public.is_business_slug_available('draft-slug'),
  false,
  'draft slug collision is detected despite RLS'
);

select is(
  public.is_business_slug_available('onboarding'),
  false,
  'reserved route slug is rejected by the availability probe'
);

select is(
  public.is_business_slug_available('ab'),
  false,
  'slug shorter than three characters is rejected'
);

select is(
  public.is_business_slug_available('Mal Slug'),
  false,
  'slug with spaces and uppercase is rejected'
);

reset role;

select * from finish();
rollback;
